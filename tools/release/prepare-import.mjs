import { realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, isMain, parseArgs, positiveInteger, runCli, sha256 } from './common.mjs';
import { loadData, validateData } from './validate-data.mjs';

export const MAX_IMPORT_RECORDS = 20000;
export const MAX_IMPORT_BYTES = 128 * 1024 * 1024;
export const MAX_IMPORT_RECORD_BYTES = 512 * 1024;
const IMPORT_FIELDS = new Set([
  'id', 'title', 'authors', 'url', 'journal', 'year', 'volume', 'issue', 'pages',
  'abstract', 'process', 'processes', 'principles', 'static-equation',
  'static-equation-definitions', 'recursive-equation', 'recursive-equation-definitions',
  'doi', 'topics', 'unmapped', 'equation-provenance', 'ai-reviewed', 'ai-signoffs', 'evidence-tier',
  'signoffs', 'reviewed', 'correctors', 'review-history', 'contributor', 'needs-human', 'excluded',
  'source', 'provenance', 'ai-provenance', 'ai-review-history', 'source-provenance',
]);

export function quoteJson(value) {
  const json = JSON.stringify(value);
  let suffix = '';
  let delimiter = '$catalog_seed$';
  while (json.includes(delimiter)) {
    suffix = suffix === '' ? 1 : suffix + 1;
    delimiter = `$catalog_seed_${suffix}$`;
  }
  return `${delimiter}${json}${delimiter}::jsonb`;
}

export function importSQL(records, { mode = 'rollback', format = 'psql', sourceSha256 } = {}) {
  if (!['rollback', 'commit'].includes(mode)) throw new Error('Import mode must be rollback or commit.');
  if (!['psql', 'sql'].includes(format)) throw new Error('Import format must be psql or sql.');
  if (!/^[a-f0-9]{64}$/.test(sourceSha256 || '')) throw new Error('A source SHA-256 digest is required.');
  const validation = validateData(records);
  if (!validation.valid) throw new Error('Raw source validation failed; run validate-data.mjs for row diagnostics.');
  if (records.length > MAX_IMPORT_RECORDS) throw new Error('Seed batch exceeds 20000 records.');
  for (const [row, record] of records.entries()) {
    if (Object.keys(record).some((field) => !IMPORT_FIELDS.has(field))) throw new Error(`Import row ${row} has an unsupported field; review the DB import contract.`);
    if (Buffer.byteLength(JSON.stringify(record)) > MAX_IMPORT_RECORD_BYTES) throw new Error(`Import row ${row} exceeds the 512 KiB seed limit.`);
  }
  if (Buffer.byteLength(JSON.stringify(records)) > MAX_IMPORT_BYTES) throw new Error('Seed batch exceeds the 128 MiB seed limit.');
  // The JSONB seed function enforces exact PostgreSQL text size and all DB field limits.
  return [
    ...(format === 'psql' ? [
      '\\set ON_ERROR_STOP on',
      '\\set ECHO none',
      '\\set ECHO_HIDDEN off',
      '\\set VERBOSITY terse',
      '\\set SHOW_CONTEXT never',
      '-- Generated legacy import. Run with psql -X; no browser/client role is permitted.',
    ] : ['-- Generated legacy import. Execute as the trusted database owner, not a browser/client role.']),
    `-- Source SHA-256: ${sourceSha256}`,
    'BEGIN;',
    'SET LOCAL client_min_messages = warning;',
    `SELECT jsonb_build_object('transaction_mode', '${mode}', 'source_sha256', '${sourceSha256}', 'records', ${records.length}, 'seed_result', catalog_private.seed_catalog(${quoteJson(records)}));`,
    `${mode.toUpperCase()};`,
    ...(format === 'psql' ? [mode === 'rollback' ? '\\echo Import rehearsal transaction rolled back.' : '\\echo Import transaction committed.'] : []),
    '',
  ].join('\n');
}

export async function prepareImport({ source = path.join(ROOT, 'data.json'), out, mode = 'rollback', format = 'psql', expectedCount } = {}) {
  if (!out) throw new Error('--out must name a new SQL file; SQL payloads are never printed to stdout.');
  const requested = path.resolve(out);
  const destination = path.join(await realpath(path.dirname(requested)), path.basename(requested));
  const projectRoot = await realpath(ROOT);
  const relative = path.relative(projectRoot, destination);
  if (relative === 'dist' || relative.startsWith(`dist${path.sep}`)) throw new Error('Private import artifacts must not be written into public dist.');
  const { records, bytes, validation } = await loadData(source, { expectedCount });
  if (!validation.valid) throw new Error('Raw source validation failed; run validate-data.mjs for row diagnostics.');
  const sourceHash = sha256(bytes);
  const sql = importSQL(records, { mode, format, sourceSha256: sourceHash });
  await writeFile(destination, sql, { flag: 'wx', mode: 0o600 });
  return {
    prepared: true, executed: false, transaction_mode: mode, format, out: destination,
    source_sha256: sourceHash, sql_sha256: sha256(sql), sql_bytes: Buffer.byteLength(sql),
    records: records.length, excluded: validation.inventory.excluded,
    expected_public_records: validation.inventory.published,
    legacy_signoffs: validation.inventory.legacy_signoffs, warnings: validation.warnings.length,
  };
}

if (isMain(import.meta.url)) runCli(async () => {
  const args = parseArgs(process.argv.slice(2), ['source', 'out', 'mode', 'format', 'expected-count']);
  console.log(JSON.stringify(await prepareImport({
    source: path.resolve(args.source || path.join(ROOT, 'data.json')), out: args.out,
    mode: args.mode || 'rollback',
    format: args.format || 'psql',
    expectedCount: args['expected-count'] === undefined ? undefined : positiveInteger(args['expected-count']),
  }), null, 2));
});
