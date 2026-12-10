import test from 'node:test';
import assert from 'node:assert/strict';
import { summarize, batchSql } from './prepare-ai-labels.mjs';

const H = 'a'.repeat(64), ID = '11111111-1111-4111-8111-111111111111';
const file = labels => ({ review_hash: H, review: { uuid: ID, article_kind: 'empirical', labels, support: 'quoted article text must not be kept' } });

test('AI label summaries keep only terms, types and article kind', () => {
  const row = summarize(file([{ term: 'Shaping', kind: 'process', support: 'secret quote', locator: 'p.3' }, { term: 'Delay', kind: 'measure' }, { term: 'Shaping', kind: 'process' }]), 'A');
  assert.deepEqual(row, { article_id: ID, pass: 'A', labels: [{ term: 'Delay', kind: 'measure' }, { term: 'Shaping', kind: 'process' }], article_kind: 'empirical', review_hash: H });
  assert.ok(!JSON.stringify(row).includes('quote'));
});

test('invalid reviews are rejected rather than imported', () => {
  for (const bad of [{ review_hash: H, review: { uuid: 'x', labels: [] } }, { review_hash: 'nope', review: { uuid: ID, labels: [] } },
    file([{ term: 'Shaping', kind: 'widget' }]), file([{ term: '', kind: 'process' }]), { review_hash: H }]) assert.throws(() => summarize(bad, 'A'));
});

test('generated SQL escapes quotes and only inserts articles that exist', () => {
  const sql = batchSql([summarize(file([{ term: "Herrnstein's Law", kind: 'model' }]), 'B')]);
  assert.ok(sql.includes("Herrnstein''s Law"));
  assert.ok(sql.includes('where exists(select 1 from catalog_private.articles'));
  assert.ok(sql.includes('on conflict (article_id,pass) do nothing'));
});
