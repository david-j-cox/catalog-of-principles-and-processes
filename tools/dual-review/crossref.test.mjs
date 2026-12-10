import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { collectCrossrefEvidence } from './crossref.mjs';

const article = { title: 'Choice and responding', doi: '10.1234/choice', abstract: 'Never use this stored text' };
const sha = value => createHash('sha256').update(value).digest('hex');
const deposit = (overrides = {}) => JSON.stringify({ status: 'ok', 'message-type': 'work', message: {
  DOI: article.doi, title: [article.title], abstract: '<jats:abstract><jats:sec><jats:title>Results</jats:title><jats:p>Responding <jats:italic>increased</jats:italic> &amp; persisted.</jats:p></jats:sec><jats:p>Second paragraph: &#946; = 2.</jats:p></jats:abstract>', ...overrides } });
async function collect(body = deposit(), options = {}, input = article) {
  return collectCrossrefEvidence(input, { scheduleRequest: async () => {}, fetchImpl: async () => new Response(body), ...options });
}

test('exact DOI singleton retains complete deposited abstract and provenance, with independent hashes', async () => {
  const body = deposit();
  const result = await collect(body, { fetchImpl: async (url, init) => {
    assert.equal(url, 'https://api.crossref.org/works/10.1234%2Fchoice');
    assert.equal(init.redirect, 'manual'); assert.equal(init.credentials, 'omit');
    return new Response(body);
  } });
  assert.equal(result.evidence_basis, 'verified_abstract');
  assert.equal(result.sources.length, 1);
  const source = result.sources[0];
  assert.equal(source.origin, 'crossref'); assert.equal(source.identity.verified, true);
  assert.equal(source.text, '[Crossref/message/abstract]\nResults\n\nResponding increased & persisted.\n\nSecond paragraph: β = 2.');
  assert.equal(source.response_content_hash, sha(body)); assert.equal(source.content_hash, sha(source.text));
  assert.equal(source.truncated, false); assert.doesNotMatch(source.text, /Never use/);
});

for (const [name, body, outcome] of [
  ['absent abstract', deposit({ abstract: undefined }), 'abstract_prose_unavailable'],
  ['empty abstract', deposit({ abstract: '  ' }), 'abstract_prose_unavailable'],
  ['title-only abstract', deposit({ abstract: article.title }), 'abstract_prose_unavailable'],
  ['title-only paragraph with heading', deposit({ abstract: `<abstract><title>Abstract</title><p>${article.title}</p></abstract>` }), 'abstract_prose_unavailable'],
  ['heading-only abstract', deposit({ abstract: '<abstract><title>Abstract</title></abstract>' }), 'abstract_prose_unavailable'],
  ['different DOI', deposit({ DOI: '10.1234/other' }), 'identity_mismatch'],
  ['different title', deposit({ title: ['Choice and responding in other subjects'] }), 'identity_mismatch'],
  ['punctuation changed title', deposit({ title: ['Choice & responding'] }), 'identity_mismatch'],
  ['multiple titles', deposit({ title: [article.title, 'Other'] }), 'invalid_singleton_response'],
  ['invalid DOI', deposit({ DOI: ['10.1234/choice'] }), 'invalid_singleton_response'],
  ['result list', JSON.stringify({ status: 'ok', 'message-type': 'work-list', message: { items: [] } }), 'invalid_singleton_response'],
  ['malformed JSON', '{', 'parse_error'],
  ['duplicate DOI keys', deposit().replace('"DOI":"10.1234/choice"', '"DOI":"10.1234/other","DOI":"10.1234/choice"'), 'parse_error'],
  ['malformed JATS', deposit({ abstract: '<abstract><p>Incomplete</abstract>' }), 'abstract_parse_error'],
  ['foreign root', deposit({ abstract: '<article><p>Full article body</p></article>' }), 'abstract_unsupported_markup'],
  ['entity declaration', deposit({ abstract: '<!DOCTYPE abstract [<!ENTITY x SYSTEM "file:///etc/passwd">]><abstract><p>&x;</p></abstract>' }), 'abstract_parse_error'],
  ['unknown entity', deposit({ abstract: '<abstract><p>&nbsp;Unknown</p></abstract>' }), 'abstract_parse_error'],
  ['unsupported math', deposit({ abstract: '<abstract><p>Result <mml:math>2</mml:math>.</p></abstract>' }), 'abstract_unsupported_markup'],
  ['script', deposit({ abstract: '<abstract><p>Result</p><script>fetch("https://evil")</script></abstract>' }), 'abstract_unsupported_markup'],
]) test(`${name} fails closed without stored-text fallback`, async () => {
  const result = await collect(body);
  assert.equal(result.evidence_basis, 'unavailable'); assert.deepEqual(result.sources, []);
  assert.equal(result.attempts[0].outcome, outcome);
});

test('case/Unicode/whitespace normalized title and DOI casing match; plain deposited abstract works', async () => {
  const result = await collect(deposit({ DOI: '10.1234/CHOICE', title: ['  CHOICE   and responding '], abstract: 'Treatment increased responding.' }));
  assert.equal(result.sources[0].identity.verified, true);
  assert.match(result.sources[0].text, /Treatment increased responding\./);
});

test('deposited JATS paragraph snippets preserve every sibling paragraph', async () => {
  const result = await collect(deposit({ abstract: '<jats:title>Abstract</jats:title><jats:p>First paragraph.</jats:p><jats:p>Last paragraph.</jats:p>' }));
  assert.equal(result.sources[0].text, '[Crossref/message/abstract]\nAbstract\n\nFirst paragraph.\n\nLast paragraph.');
});

test('late fetch completion after timeout cancels the body without changing the receipt', async () => {
  let finish, cancelled = false;
  const pending = new Promise(resolve => { finish = resolve; });
  const result = await collect(undefined, { timeoutMs: 5, fetchImpl: async () => pending });
  const before = JSON.stringify(result);
  finish({ body: { cancel: async () => { cancelled = true; } } });
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(cancelled, true); assert.equal(JSON.stringify(result), before);
});

test('conflicting catalog IDs and PMID-only inputs dispatch no request', async () => {
  let calls = 0;
  for (const input of [{ ...article, metadata: { doi: '10.1234/other' } }, { title: article.title, pmid: '123' }]) {
    const result = await collect(undefined, { fetchImpl: async () => { calls++; throw Error('unexpected'); } }, input);
    assert.deepEqual(result.attempts, []); assert.deepEqual(result.sources, []);
  }
  assert.equal(calls, 0);
});

for (const [name, options, outcome] of [
  ['HTTP 429', { fetchImpl: async () => new Response('rate limited', { status: 429 }) }, 'http_error'],
  ['redirect', { fetchImpl: async () => new Response('', { status: 302 }) }, 'redirect_refused'],
  ['network error', { fetchImpl: async () => { throw Error('offline'); } }, 'network_error'],
  ['timeout', { fetchImpl: async () => new Promise(() => {}), timeoutMs: 5 }, 'timeout'],
  ['body too large', { maxResponseBytes: 10 }, 'response_too_large'],
  ['text too large', { maxTextChars: 10 }, 'source_text_limit_exceeded'],
  ['truncated body', { fetchImpl: async () => new Response(deposit(), { headers: { 'content-length': '1' } }) }, 'truncated_response'],
]) test(`${name} remains unavailable and never truncates promoted evidence`, async () => {
  const result = await collect(deposit(), options);
  assert.equal(result.evidence_basis, 'unavailable'); assert.deepEqual(result.sources, []);
  assert.equal(result.attempts[0].outcome, outcome);
});

test('scheduler failure prevents fetch and records no attempted request', async () => {
  const result = await collect(undefined, { scheduleRequest: async () => { throw Error('stopped'); }, fetchImpl: async () => { throw Error('unexpected fetch'); } });
  assert.deepEqual(result.attempts, []); assert.ok(result.gaps.includes('scheduling_failed'));
});
