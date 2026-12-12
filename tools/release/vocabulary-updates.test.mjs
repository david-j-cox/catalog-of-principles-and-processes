import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const sql = await readFile(new URL('supabase/vocabulary-updates.sql', root), 'utf8');
const json = JSON.parse(await readFile(new URL('supabase/vocabulary-updates.json', root), 'utf8'));

test('migration and source copy are identical', async () => {
  assert.equal(await readFile(new URL('supabase/migrations/20261212100000_add_vocabulary_updates.sql', root), 'utf8'), sql);
});

test('preview copy of the vocabulary updates matches the migration', () => {
  const rows = [...sql.matchAll(/^ \('((?:[^']|'')*)','(\w+)',(null|'((?:[^']|'')*)'),'(?:[^']|'')*'\)[,;]$/gm)];
  const fromSql = Object.fromEntries(rows.map(([, term, kind, raw, entry]) => [term.replaceAll("''", "'"), { kind, entry: raw === 'null' ? null : JSON.parse(entry.replaceAll("''", "'")) }]));
  assert.equal(rows.length, 7);
  assert.deepEqual(fromSql, json.terms);
  assert.ok(sql.includes(`values('apparatus','${json.kind_rules.apparatus.replaceAll("'", "''")}')`));
});
