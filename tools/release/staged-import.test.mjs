import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { stagedImportSQL, prepareStagedImport } from './prepare-staged-import.mjs';
import { sha256 } from './common.mjs';

const records = [{ id: '61b7b6ed-2cbd-42fa-86e6-d5229ebc46b2', title: 'A source title',
  authors: ['Author'], year: 1982, journal: 'JEAB', url: '', signoffs: ['Legacy Name'],
  abstract: '\u00e9'.repeat(2000) + "'; DROP TABLE public.data; --", excluded: 'false' }];
const bytes = Buffer.from(JSON.stringify(records, null, 2).replaceAll('\n', '\r\n'));

test('staging transfers original bytes without executing source text or changing UTF-8', () => {
  const plan = stagedImportSQL(bytes, { chunkBytes: 1024 });
  assert.ok(plan.chunks.length > 1);
  const decoded = plan.chunks.map(sql => Buffer.from(sql.match(/decode\('([A-Za-z0-9+/=]+)'/)[1], 'base64'));
  assert.deepEqual(Buffer.concat(decoded), bytes);
  assert.equal(plan.sourceHash, sha256(bytes));
  assert.match(plan.table, /^catalog_private\.seed_upload_[a-f0-9]{32}$/);
  assert.match(plan.setup, /ENABLE ROW LEVEL SECURITY/);
  assert.match(plan.setup, /REVOKE ALL.*FROM public, anon, authenticated/);
  for (const sql of plan.chunks) {
    assert.doesNotMatch(sql, /DROP TABLE public/);
    assert.match(sql, /ON CONFLICT \(part\) DO NOTHING/);
    assert.match(sql, /Conflicting import chunk/);
    assert.doesNotMatch(sql, /seed_catalog/);
  }
});

test('finalization verifies upload, full records, exclusions and reviews before an atomic commit', () => {
  const plan = stagedImportSQL(bytes);
  assert.match(plan.commit, /LOCK TABLE .* IN EXCLUSIVE MODE/);
  assert.ok(plan.commit.indexOf('sha256(raw_source)') < plan.commit.indexOf('seed_catalog(input_records)'));
  assert.match(plan.commit, /Imported content differs from source/);
  assert.match(plan.commit, /Exclusion or legacy review counts differ/);
  assert.match(plan.commit, /Unexpected imported revision or authenticated review state/);
  assert.match(plan.commit, /DROP TABLE catalog_private\.seed_upload_/);
  assert.ok(plan.commit.endsWith('COMMIT;\n'));
  assert.equal(plan.rehearsal.replaceAll("'rollback'", "'commit'").replace(/ROLLBACK;\n$/, 'COMMIT;\n'), plan.commit);
});

test('invalid source and chunk limits fail before preparation', () => {
  assert.throws(() => stagedImportSQL(bytes, { chunkBytes: 0 }), /Chunk bytes/);
  assert.throws(() => stagedImportSQL(bytes, { chunkBytes: 524289 }), /Chunk bytes/);
  assert.throws(() => stagedImportSQL(Buffer.from('[{}]')), /validation failed/);
});

test('prepared artifacts are exclusive, private, hashed and do not execute uploads', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'catalog-staged-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const source = path.join(directory, 'source.json');
  const out = path.join(directory, 'upload');
  await writeFile(source, bytes);
  const result = await prepareStagedImport({ source, out, expectedCount: 1 });
  assert.equal(result.executed, false);
  assert.equal(result.source_sha256, sha256(bytes));
  assert.equal((await stat(out)).mode & 0o777, 0o700);
  for (const [name, hash] of Object.entries(result.files)) {
    assert.equal(sha256(await readFile(path.join(out, name))), hash);
    assert.equal((await stat(path.join(out, name))).mode & 0o777, 0o600);
  }
  await assert.rejects(prepareStagedImport({ source, out }), /EEXIST/);
  await assert.rejects(prepareStagedImport({ source, out: path.join(directory, 'bad'), expectedCount: 2 }), /validation failed/);
  assert.deepEqual(await readFile(source), bytes);
});
