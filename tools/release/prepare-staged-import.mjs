import { mkdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, isMain, parseArgs, positiveInteger, runCli, sha256 } from './common.mjs';
import { importSQL, quoteJson } from './prepare-import.mjs';
import { loadData, validateData } from './validate-data.mjs';

export function stagedImportSQL(bytes, { chunkBytes = 512 * 1024 } = {}) {
  if (!Buffer.isBuffer(bytes)) throw new Error('Source must be a Buffer of original file bytes.');
  if (!Number.isSafeInteger(chunkBytes) || chunkBytes < 1024 || chunkBytes > 512 * 1024) {
    throw new Error('Chunk bytes must be an integer from 1024 to 524288.');
  }
  const records = JSON.parse(bytes.toString('utf8'));
  const sourceHash = sha256(bytes);
  // Reuse the complete seed contract, including field and record-size limits.
  importSQL(records, { sourceSha256: sourceHash });
  const { inventory } = validateData(records);
  const table = `catalog_private.seed_upload_${sourceHash.slice(0, 32)}`;
  const parts = Math.ceil(bytes.length / chunkBytes);
  const setup = `BEGIN;
CREATE TABLE ${table} (
  part integer PRIMARY KEY CHECK (part >= 0 AND part < ${parts}),
  payload bytea NOT NULL CHECK (octet_length(payload) BETWEEN 1 AND ${chunkBytes}),
  chunk_sha256 text NOT NULL CHECK (chunk_sha256 = encode(sha256(payload),'hex'))
);
ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ${table} FROM public, anon, authenticated;
COMMENT ON TABLE ${table} IS 'Transient owner-only import; source SHA-256 ${sourceHash}';
COMMIT;
`;
  const chunks = [];
  for (let part = 0; part < parts; part++) {
    const payload = bytes.subarray(part * chunkBytes, (part + 1) * chunkBytes);
    const digest = sha256(payload);
    chunks.push(`BEGIN;
INSERT INTO ${table}(part,payload,chunk_sha256)
VALUES (${part},decode('${payload.toString('base64')}','base64'),'${digest}')
ON CONFLICT (part) DO NOTHING;
DO $check_chunk$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM ${table} WHERE part=${part} AND chunk_sha256='${digest}') THEN
    RAISE EXCEPTION 'Conflicting import chunk ${part}' USING ERRCODE='23505';
  END IF;
END $check_chunk$;
COMMIT;
`);
  }
  const verify = `SELECT count(*) AS chunks, sum(octet_length(payload)) AS source_bytes,
  encode(sha256(string_agg(payload,''::bytea ORDER BY part)),'hex') AS source_sha256
FROM ${table};
`;
  const validationSQL = `DO $finish_import$
DECLARE raw_source bytea; part_count integer; input_records jsonb; receipt jsonb;
BEGIN
  SELECT string_agg(payload,''::bytea ORDER BY part),count(*) INTO raw_source,part_count FROM ${table};
  IF part_count <> ${parts} OR octet_length(raw_source) IS DISTINCT FROM ${bytes.length}
    OR encode(sha256(raw_source),'hex') IS DISTINCT FROM '${sourceHash}' THEN
    RAISE EXCEPTION 'Incomplete or mismatched source upload' USING ERRCODE='22023';
  END IF;
  input_records := convert_from(raw_source,'UTF8')::jsonb;
  IF jsonb_array_length(input_records) <> ${records.length} THEN
    RAISE EXCEPTION 'Source record count mismatch' USING ERRCODE='22023';
  END IF;
  receipt := catalog_private.seed_catalog(input_records);
  IF (receipt->>'inserted')::integer + (receipt->>'skipped')::integer <> ${records.length} THEN
    RAISE EXCEPTION 'Seed receipt mismatch';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(input_records) rec
    LEFT JOIN catalog_private.articles a ON a.id=(rec->>'id')::uuid
    WHERE rec IS DISTINCT FROM (jsonb_build_object('id',a.id)||a.data||a.legacy_provenance)) THEN
    RAISE EXCEPTION 'Imported content differs from source';
  END IF;
  IF (SELECT count(*) FROM catalog_private.articles a JOIN jsonb_array_elements(input_records) rec
      ON a.id=(rec->>'id')::uuid WHERE a.excluded) <> ${inventory.excluded}
    OR (SELECT sum(a.legacy_review_count) FROM catalog_private.articles a JOIN jsonb_array_elements(input_records) rec
      ON a.id=(rec->>'id')::uuid) <> ${inventory.legacy_signoffs} THEN
    RAISE EXCEPTION 'Exclusion or legacy review counts differ';
  END IF;
  IF (SELECT count(*) FROM catalog_private.revisions r JOIN jsonb_array_elements(input_records) rec
      ON r.article_id=(rec->>'id')::uuid WHERE r.version=1 AND r.kind='import') <> ${records.length}
    OR EXISTS (SELECT 1 FROM catalog_private.reviews r JOIN jsonb_array_elements(input_records) rec
      ON r.article_id=(rec->>'id')::uuid) THEN
    RAISE EXCEPTION 'Unexpected imported revision or authenticated review state';
  END IF;
END $finish_import$;`;
  const finalize = (mode) => `BEGIN;
SET LOCAL client_min_messages = warning;
LOCK TABLE ${table} IN EXCLUSIVE MODE;
${validationSQL}
DROP TABLE ${table};
SELECT jsonb_build_object('transaction_mode','${mode}','source_sha256','${sourceHash}',
  'verified_records',${records.length},'public_records',${inventory.published},'legacy_signoffs',${inventory.legacy_signoffs});
${mode.toUpperCase()};
`;
  return { table, sourceHash, parts, records: records.length, inventory, setup, chunks, validationSQL,
    verify, rehearsal: finalize('rollback'), commit: finalize('commit') };
}

export async function prepareStagedImport({ source = path.join(ROOT, 'data.json'), out, expectedCount, chunkBytes } = {}) {
  if (!out) throw new Error('--out must name a new private directory.');
  const { bytes, validation } = await loadData(source, { expectedCount });
  if (!validation.valid) throw new Error('Raw source validation failed.');
  const plan = stagedImportSQL(bytes, { chunkBytes });
  const requested = path.resolve(out);
  const destination = path.join(await realpath(path.dirname(requested)), path.basename(requested));
  const relative = path.relative(await realpath(ROOT), destination);
  if (relative === 'dist' || relative.startsWith(`dist${path.sep}`)) throw new Error('Import artifacts must not be public.');
  await mkdir(destination, { mode: 0o700 });
  const files = { 'setup.sql': plan.setup, 'verify.sql': plan.verify,
    'rehearsal.sql': plan.rehearsal, 'commit.sql': plan.commit };
  plan.chunks.forEach((sql, i) => { files[`chunk-${String(i).padStart(4, '0')}.sql`] = sql; });
  const expectFailure = (sql, code, label) => `DO $test_guard$ BEGIN
  BEGIN
    EXECUTE (${quoteJson(sql)} #>> '{}');
    RAISE EXCEPTION 'Expected failure: ${label}';
  EXCEPTION WHEN SQLSTATE '${code}' THEN RAISE NOTICE 'PASS: ${label}';
  END;
END $test_guard$;`;
  // psql resolves these fixed filenames relative to the containing rehearsal file.
  files['rehearsal-psql.sql'] = ['\\set ON_ERROR_STOP on', '\\ir setup.sql',
    expectFailure(plan.validationSQL, '22023', 'missing chunks prevent seeding'),
    `DO $test_grants$ BEGIN
      IF has_table_privilege('anon','${plan.table}','SELECT')
        OR has_table_privilege('authenticated','${plan.table}','SELECT,INSERT,UPDATE,DELETE')
        OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='${plan.table}'::regclass) THEN
        RAISE EXCEPTION 'Staging table exposed to client roles';
      END IF;
      RAISE NOTICE 'PASS: staging table has RLS and no client access';
    END $test_grants$;`,
    ...plan.chunks.map((_, i) => `\\ir chunk-${String(i).padStart(4, '0')}.sql`),
    '\\ir chunk-0000.sql',
    expectFailure(`UPDATE ${plan.table} SET payload=decode('AA==','base64') WHERE part=0`,
      '23514', 'chunk checksum rejects corruption'),
    'BEGIN;',
    `UPDATE ${plan.table} SET payload=decode('AA==','base64'),chunk_sha256=encode(sha256(decode('AA==','base64')),'hex') WHERE part=0;`,
    expectFailure(plan.validationSQL, '22023', 'full-file checksum rejects changed chunks'),
    'ROLLBACK;',
    '\\ir rehearsal.sql', '\\ir verify.sql', `DROP TABLE ${plan.table};`, ''].join('\n');
  const manifest = { prepared: true, executed: false, source_sha256: plan.sourceHash,
    source_bytes: bytes.length, records: plan.records, chunks: plan.parts, table: plan.table,
    public_records: plan.inventory.published, excluded: plan.inventory.excluded,
    legacy_signoffs: plan.inventory.legacy_signoffs,
    files: Object.fromEntries(Object.entries(files).map(([name, sql]) => [name, sha256(sql)])) };
  files['manifest.json'] = `${JSON.stringify(manifest, null, 2)}\n`;
  for (const [name, content] of Object.entries(files)) {
    await writeFile(path.join(destination, name), content, { flag: 'wx', mode: 0o600 });
  }
  return { ...manifest, out: destination };
}

if (isMain(import.meta.url)) runCli(async () => {
  const args = parseArgs(process.argv.slice(2), ['source', 'out', 'expected-count', 'chunk-bytes']);
  console.log(JSON.stringify(await prepareStagedImport({ source: args.source, out: args.out,
    expectedCount: positiveInteger(args['expected-count']), chunkBytes: positiveInteger(args['chunk-bytes']) }), null, 2));
});
