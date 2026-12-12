import test from 'node:test';
import assert from 'node:assert/strict';
import { lookupCitation } from '../../worker/index.mjs';

const respond = (status, body) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const url = query => new URL(`https://example.test/api/citation?${query}`);

test('DOI lookup returns citation fields only, cleaned', async () => {
  let requested;
  const fetchImpl = async (target, init) => { requested = { target, init }; return respond(200, { message: { type: 'journal-article', author: [{ given: 'Burrhus Frederic', family: 'Skinner' }, { name: 'Lab <b>Group</b>' }], issued: { 'date-parts': [[1950]] },
    title: ['Are theories of learning necessary?'], 'container-title': ['Psychological Review'], volume: '57', issue: '4', page: '193-216', publisher: 'APA', abstract: 'must not be returned' } })(); };
  const value = await lookupCitation(url('doi=https://doi.org/10.1037/h0054367'), fetchImpl);
  assert.equal(requested.target, 'https://api.crossref.org/works/10.1037%2Fh0054367');
  assert.doesNotMatch(JSON.stringify(requested.init.headers), /@/);
  assert.deepEqual(value, { type: 'article', authors: 'Skinner, B. F., & Lab Group', year: '1950', title: 'Are theories of learning necessary?', container: 'Psychological Review', publisher: 'APA',
    volume: '57', issue: '4', pages: '193-216', doi: '10.1037/h0054367', isbn: '', url: 'https://doi.org/10.1037/h0054367' });
});

test('ISBN lookup uses Open Library and normalizes the ISBN', async () => {
  const fetchImpl = respond(200, { 'ISBN:9780134752556': { title: 'Applied Behavior Analysis', authors: [{ name: 'John O. Cooper' }, { name: 'William L. Heward' }], publish_date: 'Jan 2019', publishers: [{ name: 'Pearson' }] } });
  const value = await lookupCitation(url('isbn=978-0-13-475255-6'), fetchImpl);
  assert.equal(value.type, 'book'); assert.equal(value.isbn, '9780134752556'); assert.equal(value.year, '2019'); assert.equal(value.authors, 'John O. Cooper, & William L. Heward');
});

test('bad identifiers and upstream failures give clear errors', async () => {
  const never = async () => { throw new Error('should not fetch'); };
  await assert.rejects(lookupCitation(url('doi=nope'), never), error => error.status === 400);
  await assert.rejects(lookupCitation(url('isbn=123'), never), error => error.status === 400);
  await assert.rejects(lookupCitation(url('doi=10.1/x&isbn=1234567890'), never), error => error.status === 400);
  await assert.rejects(lookupCitation(url('doi=10.1037/missing'), respond(404, {})), error => error.status === 404);
  await assert.rejects(lookupCitation(url('doi=10.1037/broken'), respond(200, 'not json')), error => error.status === 502);
  await assert.rejects(lookupCitation(url('doi=10.1037/down'), async () => { throw new Error('network'); }), error => error.status === 502);
});
