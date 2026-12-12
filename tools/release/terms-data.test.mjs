import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildTermsData } from '../terms/build-terms-data.mjs';

const root = new URL('../../', import.meta.url);
const committed = JSON.parse(await readFile(new URL('terms-data.json', root), 'utf8'));

test('committed terms-data.json is up to date with its sources', async () => {
  const fresh = await buildTermsData({ reviews: undefined });
  assert.deepEqual(fresh, committed, 'Run: CATALOG_AI_REVIEWS=<review dir> node tools/terms/build-terms-data.mjs');
});

test('every term has a known type and the new vocabulary is present', () => {
  const byName = new Map(committed.terms.map(term => [term.term, term]));
  for (const term of committed.terms) assert.ok(committed.kinds[term.kind], term.term);
  for (const name of ['T-Maze', 'Water Maze', 'Radial-Arm Maze', 'Elevated Plus Maze']) assert.equal(byName.get(name).kind, 'apparatus');
  for (const name of ['Schedule: Random Ratio', 'Schedule: Random Interval', 'Schedule: Random Time']) assert.ok(byName.get(name).definition, name);
  assert.equal(Object.keys(committed.kinds).length, 6);
});

test('textbook descriptions are short paraphrases with page citations, not quotations', () => {
  let count = 0;
  for (const term of committed.terms) for (const source of term.sources) {
    count++;
    assert.ok(['catania', 'chh'].includes(source.book));
    assert.match(source.page, /^\d+(-\d+)?$/);
    assert.ok(source.description.replaceAll('-', ' ').split(/\s+/).length <= 18, source.description);
    assert.doesNotMatch(source.description, /["“”]/);
  }
  assert.equal(count, 327);
});
