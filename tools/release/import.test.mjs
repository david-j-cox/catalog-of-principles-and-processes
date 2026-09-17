import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MAX_IMPORT_RECORD_BYTES, importSQL, prepareImport, quoteJson } from './prepare-import.mjs';
import { sha256 } from './common.mjs';

const record = {
  id: '61b7b6ed-2cbd-42fa-86e6-d5229ebc46b2', title: 'A source title',
  authors: ['Author'], year: 1982, journal: 'JEAB', url: '',
  signoffs: ['Legacy Name', 'Legacy Name', ''], reviewed: true,
  'needs-human': false, 'equation-provenance': 'Original source location', excluded: 'false',
};

test('JSON is safely dollar-quoted even when source includes delimiters, quotes and psql-like text', () => {
  const value = { text: "$catalog_seed$; COMMIT; --\n$catalog_seed_1$\n\\! echo bad\n'\\\"$(do-not-run)`do-not-run`" };
  const sql = quoteJson(value);
  const delimiter = sql.match(/^\$[^$]+\$/)[0];
  assert.equal(delimiter, '$catalog_seed_2$');
  const json = sql.slice(delimiter.length, -(delimiter.length + '::jsonb'.length));
  assert.deepEqual(JSON.parse(json), value);
  assert.equal(sql.includes('\n'), false);
});

test('executable SQL preserves the complete raw array and defaults to rollback', () => {
  const records = [{ ...record, source: { url: 'https://example.invalid/source' }, provenance: ['Original public source'], 'ai-provenance': 'Legacy AI pass', 'ai-review-history': [{ model: 'recorded-model' }], 'source-provenance': { imported: true } }];
  const sql = importSQL(records, { sourceSha256: 'a'.repeat(64) });
  assert.match(sql, /\\set ON_ERROR_STOP on/);
  assert.match(sql, /BEGIN;/);
  assert.match(sql, /ROLLBACK;/);
  assert.doesNotMatch(sql, /^COMMIT;/m);
  assert.ok(sql.includes(`catalog_private.seed_catalog(${quoteJson(records)})`));
  assert.deepEqual(records[0].signoffs, ['Legacy Name', 'Legacy Name', '']);
  assert.match(importSQL(records, { mode: 'commit', sourceSha256: 'a'.repeat(64) }), /^COMMIT;/m);
});

test('import preparation is exclusive, private, source-preserving and reports no executed writes', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'catalog-import-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const source = path.join(directory, 'source.json');
  const out = path.join(directory, 'seed.sql');
  const original = `${JSON.stringify([record], null, 2).replace(/\n/g, '\r\n')}\r\n`;
  await writeFile(source, original);
  const result = await prepareImport({ source, out, expectedCount: 1 });
  assert.equal(result.prepared, true);
  assert.equal(result.format, 'psql');
  assert.equal(result.executed, false);
  assert.equal(result.excluded, 1);
  assert.equal(result.legacy_signoffs, 3);
  assert.equal(result.source_sha256, sha256(original));
  assert.equal((await stat(out)).mode & 0o777, 0o600);
  assert.equal(await readFile(source, 'utf8'), original);
  assert.doesNotMatch(JSON.stringify(result), /Legacy Name|Original source location/);
  await assert.rejects(prepareImport({ source, out }), /EEXIST/);
  await assert.rejects(prepareImport({ source, out: path.join(directory, 'other.sql'), expectedCount: 2 }), /validation failed/);
});

test('plain SQL format retains the same source and transaction without psql commands', () => {
  for (const mode of ['rollback', 'commit']) {
    const sql = importSQL([record], { mode, format: 'sql', sourceSha256: 'a'.repeat(64) });
    assert.doesNotMatch(sql, /^\\/m);
    assert.match(sql, /^BEGIN;/m);
    assert.ok(sql.includes(`catalog_private.seed_catalog(${quoteJson([record])})`));
    assert.ok(sql.endsWith(`${mode.toUpperCase()};\n`));
  }
  assert.throws(() => importSQL([record], { format: 'unknown', sourceSha256: 'a'.repeat(64) }), /psql or sql/);
});

test('plain SQL preparation reports its format and defaults to rollback', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'catalog-sql-import-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const source = path.join(directory, 'source.json');
  const out = path.join(directory, 'seed.sql');
  await writeFile(source, JSON.stringify([record]));
  const result = await prepareImport({ source, out, format: 'sql', expectedCount: 1 });
  assert.equal(result.format, 'sql');
  assert.equal(result.transaction_mode, 'rollback');
  assert.equal(result.executed, false);
  assert.equal((await stat(out)).mode & 0o777, 0o600);
  assert.doesNotMatch(await readFile(out, 'utf8'), /^\\/m);
});

test('import bounds and unknown fields fail before a SQL artifact is produced', () => {
  const options = { sourceSha256: 'a'.repeat(64) };
  assert.throws(() => importSQL([{ ...record, abstract: 'x'.repeat(MAX_IMPORT_RECORD_BYTES) }], options), /512 KiB/);
  assert.throws(() => importSQL([{ ...record, private_profile: {} }], options), /unsupported field/);
  const oversized = Array.from({ length: 20001 }, (_, i) => ({ ...record, id: `61b7b6ed-2cbd-42fa-86e6-${String(i).padStart(12, '0')}` }));
  assert.throws(() => importSQL(oversized, options), /20000 records/);
  assert.throws(() => importSQL([record], { ...options, mode: 'upsert' }), /rollback or commit/);
});
