import test from 'node:test';
import assert from 'node:assert/strict';
import { PILOT_CITATIONS, inspectBibliographicSearch, reconfirmBibliographicSingleton } from './crossref-bibliographic.mjs';

const clone = value => structuredClone(value);
const journal = 'Journal of the Experimental Analysis of Behavior';
function record(citation = PILOT_CITATIONS[0], overrides = {}) {
  const [family, given] = citation.authors[0].split(',').map(x => x.trim());
  return { DOI: '10.1234/offline-fixture', type: 'journal-article', title: [citation.title],
    author: [{ family, given }], 'published-print': { 'date-parts': [[citation.year]] },
    issued: { 'date-parts': [[citation.year]] }, 'container-title': [journal],
    volume: String(citation.volume), issue: String(citation.issue), page: citation.pages, ...overrides };
}
const search = (items, extra = {}) => JSON.stringify({ status: 'ok', 'message-type': 'work-list', message: { items, 'total-results': items.length, 'items-per-page': 20, ...extra } });
const singleton = item => JSON.stringify({ status: 'ok', 'message-type': 'work', message: item });
const input = (items = [record()], citation = PILOT_CITATIONS[0], metadata = {}) => ({ citation: clone(citation), identity_metadata: clone(metadata), search_json: search(items) });
const held = value => { const result = inspectBibliographicSearch(value); assert.equal(result.status, 'held'); assert.equal(result.candidate_doi, null); return result; };

for (const citation of PILOT_CITATIONS) test(`only pinned complete citation ${citation.id} can be reconfirmed, without an abstract`, () => {
  const item = record(citation), original = input([item], citation), before = JSON.stringify(original);
  const result = inspectBibliographicSearch(original);
  assert.equal(result.status, 'candidate_requires_singleton');
  assert.equal(result.inspected.length, 1); assert.ok(Object.values(result.inspected[0].checks).every(Boolean));
  assert.deepEqual(result.input, original); assert.equal(JSON.stringify(original), before);
  const reconfirmed = reconfirmBibliographicSingleton(result, singleton(item));
  assert.equal(reconfirmed.status, 'discovery_identity_reconfirmed');
  assert.equal(reconfirmed.scope.verified_evidence, false); assert.equal(reconfirmed.scope.abstract_admission, false);
  assert.equal(reconfirmed.scope.identifier_or_canonical_mutation, false);
  assert.equal(reconfirmed.scope.global_uniqueness_asserted, false);
  assert.equal(reconfirmed.scope.transport_completeness_verified, false);
  assert.equal(reconfirmed.scope.uniqueness, 'bounded_search_window_only');
  assert.deepEqual(reconfirmed.input.search_proof, result);
  assert.equal(reconfirmed.input.singleton_json, singleton(item));
  assert.equal(JSON.stringify(original), before);
});

test('pinned exported citations are deeply immutable', () => {
  assert.throws(() => { PILOT_CITATIONS[0].authors.push('Other'); }, TypeError);
});

for (const url of [[], ['https://unrelated.invalid/?', 'https://doi.org/10.1234/hidden'],
  { href: 'https://doi.org/10.1234/hidden' }, 123, 'javascript:alert(1)']) {
  test(`non-string/non-HTTP metadata URL cannot hide supplied identity: ${JSON.stringify(url)}`, () => {
    assert.ok(held(input(undefined, undefined, { url })).reasons.includes('invalid_supplied_url'));
  });
}

for (const [name, change] of [
  ['outside five', x => { x.citation.id = '4daa40c3-57fb-4595-a1cc-e135f18fc499'; }],
  ['packed author', x => { x.citation.authors = ['Pickens, Roy, Robert, Hauck, Bloom, William']; }],
  ['local title changed', x => { x.citation.title += '.'; }],
  ['local author changed', x => { x.citation.authors = ['Bass, W. C.']; }],
  ['missing local author', x => { delete x.citation.authors; }],
  ['missing local issue', x => { delete x.citation.issue; }],
  ['missing local pages', x => { delete x.citation.pages; }],
  ['local year string coercion', x => { x.citation.year = '1965'; }],
  ['conflicting UUID', x => { x.citation.uuid = 'other'; }],
  ['null metadata', x => { x.identity_metadata = null; }],
  ['invalid flag even with no remaining ID', x => { x.identity_metadata.invalid_identifiers = true; }],
  ['conflicting flag even with no remaining ID', x => { x.identity_metadata.conflicting_identifiers = true; }],
]) test(`${name} cannot enter no-ID route`, () => { const value = input(); change(value); held(value); });

for (const [kind, value] of [
  ['doi', '10.1234/supplied'], ['doi', '10.19012Fbad'], ['doi', ['10.1234/bad']],
  ['doi', ' '], ['pmid', '123'], ['pmid', 123], ['pmid', NaN], ['pmid', 1.5],
  ['pmid', Number.MAX_SAFE_INTEGER + 1], ['pmcid', 'PMC123'], ['pmcid', 123],
]) test(`supplied ${kind} ${JSON.stringify(value)} remains supplied/invalid, never absent`, () => {
  const result = held(input(undefined, undefined, { [kind]: value }));
  assert.ok(result.reasons.some(x => ['supplied_identifier_not_absent', 'invalid_supplied_identifier'].includes(x)));
});

for (const flag of ['invalid_identifiers', 'conflicting_identifiers']) {
  for (const value of ['true', 'false', {}, [], 0, 1, null]) {
    test(`present ${flag} must be boolean, not ${JSON.stringify(value)}`, () => {
      for (const target of ['citation', 'identity_metadata', 'nested_metadata']) {
        const request = input();
        if (target === 'nested_metadata') request.citation.metadata = { [flag]: value };
        else request[target][flag] = value;
        assert.ok(held(request).reasons.includes('invalid_identity_flag'));
      }
    });
  }
}

for (const field of ['issn', 'ISSN', 'eissn', 'pissn', 'issn_l', 'issn-l']) {
  test(`unreviewed supplied ${field} held without invented ISSN equivalence`, () => {
    for (const value of ['1234-5679', ['1234-5679'], 12345679, 'malformed']) {
      for (const target of ['citation', 'identity_metadata', 'nested_metadata']) {
        const request = input();
        if (target === 'nested_metadata') request.citation.metadata = { [field]: value };
        else request[target][field] = value;
        assert.ok(held(request).reasons.includes('unreviewed_supplied_issn'));
      }
    }
  });
}

test('explicit false identity flags do not conceal IDs or prevent clean pinned inputs', () => {
  const request = input(); request.identity_metadata.invalid_identifiers = false; request.identity_metadata.conflicting_identifiers = false;
  assert.equal(inspectBibliographicSearch(request).status, 'candidate_requires_singleton');
  request.identity_metadata.doi = 'invalid'; assert.equal(inspectBibliographicSearch(request).status, 'held');
});

for (const url of [
  'https://doi.org/10.19012Fbad', 'https://doi.org/10.1234/%ZZ',
  'https://doi.org/10.1234/supplied', 'https://pubmed.ncbi.nlm.nih.gov/123/',
  'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC123/', 'not a URL',
]) test(`identifier-bearing or malformed URL never becomes no-ID: ${url}`, () => {
  held(input(undefined, undefined, { url }));
  const local = input(); local.citation.url = url; held(local);
});

for (const [name, overrides] of [
  ['terminal period', { title: [PILOT_CITATIONS[0].title + '.'] }],
  ['footnote numeral', { title: [PILOT_CITATIONS[0].title + '1'] }],
  ['footnote markup', { title: [PILOT_CITATIONS[0].title + '<sup>1</sup>'] }],
  ['hyphen removed', { title: [PILOT_CITATIONS[0].title.replace('Operant-Conditioning', 'Operant Conditioning')] }],
  ['missing title', { title: undefined }], ['multiple titles', { title: [PILOT_CITATIONS[0].title, 'Alternate'] }],
  ['extra subtitle', { subtitle: ['Another part'] }],
  ['initials only', { author: [{ family: 'Bass', given: 'W. C.' }] }],
  ['missing middle initial', { author: [{ family: 'Bass', given: 'William' }] }],
  ['wrong full given name', { author: [{ family: 'Bass', given: 'Walter C.' }] }],
  ['wrong surname', { author: [{ family: 'Other', given: 'William C.' }] }],
  ['author order swapped', { author: [{ family: 'William C.', given: 'Bass' }] }],
  ['extra author', { author: [{ family: 'Bass', given: 'William C.' }, { family: 'Other', given: 'Author' }] }],
  ['collective author name', { author: [{ name: 'Bass, William C.' }] }],
  ['missing author', { author: undefined }], ['author suffix ambiguity', { author: [{ family: 'Bass', given: 'William C.', suffix: 'Jr' }] }],
  ['wrong print year', { 'published-print': { 'date-parts': [[1966]] } }],
  ['issued year drift', { issued: { 'date-parts': [[1966]] } }],
  ['published year drift', { published: { 'date-parts': [[1966]] } }],
  ['only matching issued year', { 'published-print': undefined }],
  ['ambiguous multiple print dates', { 'published-print': { 'date-parts': [[1965], [1965]] } }],
  ['bad calendar date', { 'published-print': { 'date-parts': [[1965, 2, 31]] } }],
  ['year as string', { 'published-print': { 'date-parts': [['1965']] } }],
  ['missing journal', { 'container-title': undefined }],
  ['substring journal', { 'container-title': [journal + ' Supplement'] }],
  ['multiple journal titles', { 'container-title': [journal, 'JEAB'] }],
  ['wrong volume', { volume: '9' }], ['missing volume', { volume: undefined }],
  ['wrong issue', { issue: '5' }], ['missing issue', { issue: undefined }],
  ['wrong last page', { page: '445-447' }], ['first page only', { page: '445' }],
  ['abbreviated page range', { page: '445-6' }], ['inverted page range', { page: '446-445' }],
  ['missing pages', { page: undefined }], ['wrong work type', { type: 'book-chapter' }],
  ['malformed DOI', { DOI: 'not a DOI' }], ['DOI array', { DOI: ['10.1234/test'] }],
  ['DOI with whitespace', { DOI: '10.1234/other work' }], ['DOI fragment', { DOI: '10.1234/test#other' }],
  ['DOI with control character', { DOI: '10.1234/foo\u0000bar' }], ['DOI with hidden format character', { DOI: '10.1234/foo\u200bbar' }],
]) test(`${name} is a held plausible record, never rescued by the other matching fields`, () => {
  const result = held(input([record(undefined, overrides)]));
  assert.equal(result.inspected.length, 1); assert.equal(result.inspected[0].exact, false);
  assert.ok(result.reasons.includes('plausible_unresolved_competitor'));
});

test('permitted normalization changes only title case/whitespace/NFKC, initial period, decimal number representation and page dash', () => {
  const item = record(undefined, { title: ['  ' + PILOT_CITATIONS[0].title.toUpperCase().replace('Silicon', 'Ｓｉｌｉｃｏｎ') + '  '],
    author: [{ family: ' BASS ', given: 'William   C' }], volume: 8, issue: 6, page: '445 – 446', 'container-title': ['JEAB'] });
  assert.equal(inspectBibliographicSearch(input([item])).status, 'candidate_requires_singleton');
});

test('separate valid online date does not substitute for required print year', () => {
  const item = record(undefined, { 'published-online': { 'date-parts': [[2008, 2, 29]] } });
  const proof = inspectBibliographicSearch(input([item]));
  assert.equal(proof.status, 'candidate_requires_singleton');
  assert.equal(reconfirmBibliographicSingleton(proof, singleton(item)).status, 'discovery_identity_reconfirmed');
});

const noise = index => record(undefined, { DOI: `10.1234/noise-${index}`, title: [`Unrelated ${index}`],
  author: [{ family: 'Other', given: 'Person' }], 'published-print': { 'date-parts': [[2000]] },
  issued: { 'date-parts': [[2000]] }, 'container-title': ['Other Journal'], volume: '100', issue: '1', page: '1-2' });

test('all bounded records are checked after an early exact result; final plausible competitor blocks it', () => {
  const items = [record(), ...Array.from({ length: 18 }, (_, i) => noise(i)), record(undefined, { DOI: '10.1234/competitor', issue: undefined })];
  const result = held(input(items)); assert.equal(result.inspected.length, 20);
  assert.equal(result.inspected.at(-1).checks.issue, false);
});

test('distinct exact DOI candidates remain ambiguous regardless of arbitrary scores/ranking', () => {
  const result = held(input([record(undefined, { score: 999 }), record(undefined, { DOI: '10.1234/other', score: 1 })]));
  assert.ok(result.reasons.includes('multiple_exact_candidate_dois'));
});

test('duplicate same DOI records are rejected, including conflicting duplicates', () => {
  for (const extra of [record(), record(undefined, { title: ['Different'] })]) {
    assert.ok(held(input([record(), extra])).reasons.includes('duplicate_candidate_doi'));
  }
});

test('ordinary nonmatches and empty results do not infer article nonexistence or evidence', () => {
  for (const items of [[], [noise(1), noise(2)]]) {
    const result = inspectBibliographicSearch(input(items));
    assert.equal(result.status, 'no_match'); assert.deepEqual(result.reasons, ['no_exact_bibliographic_match']);
    assert.equal(result.scope.global_uniqueness_asserted, false); assert.equal(result.scope.verified_evidence, false);
  }
});

test('search-window uniqueness is qualified even with a large total result count', () => {
  const value = input(); value.search_json = search([record()], { 'total-results': 1000000 });
  const result = inspectBibliographicSearch(value);
  assert.equal(result.status, 'candidate_requires_singleton'); assert.equal(result.search_total_results, 1000000);
  assert.equal(result.scope.uniqueness, 'bounded_search_window_only');
});

for (const unreadable of [null, 'unreadable', 123, [], {}, { DOI: '10.1234/unknown' },
  { DOI: '10.1234/unknown', title: ['First', 'Second'] }, { DOI: '10.1234/unknown', title: ['.'] }, { title: ['Unrelated but DOI missing'] }]) {
  test(`unreadable list entry cannot hide a competitor: ${JSON.stringify(unreadable)}`, () => {
    const result = held(input([record(), unreadable]));
    assert.equal(result.inspected.length, 2); assert.ok(result.reasons.includes('unreadable_search_record'));
  });
}

for (const [name, raw] of [
  ['malformed JSON', '{'], ['truncated JSON', search([record()]).slice(0, -1)],
  ['duplicate DOI key', search([record()]).replace('"DOI":"10.1234/offline-fixture"', '"DOI":"10.1234/other","DOI":"10.1234/offline-fixture"')],
  ['duplicate escaped title key', search([record()]).replace('"title":', '"t\\u0069tle":["Other"],"title":')],
  ['singleton used as search', singleton(record())],
  ['too many bounded items', search([record(), ...Array.from({ length: 20 }, (_, i) => noise(i))])],
  ['inconsistent result count', search([record()], { 'total-results': 0 })],
  ['oversized per-page metadata', search([record()], { 'items-per-page': 100 })],
  ['wrong items type', JSON.stringify({ status: 'ok', 'message-type': 'work-list', message: { items: {}, 'total-results': 0 } })],
  ['oversized raw JSON', ' '.repeat(4 * 1024 * 1024 + 1)],
]) test(`${name} remains held with full original input proof`, () => {
  const value = input(); value.search_json = raw;
  const result = held(value); assert.equal(result.input.search_json, raw);
});

test('missing/invalid top-level inputs do not produce candidates', () => {
  for (const value of [undefined, null, [], {}, { citation: null }]) assert.equal(inspectBibliographicSearch(value).status, 'held');
});

test('abstract presence, unsupported markup or source instructions are never parsed/executed/admitted', () => {
  const old = globalThis.fetch; let calls = 0;
  globalThis.fetch = () => { calls++; throw Error('No network permitted'); };
  try {
    const item = record(undefined, { abstract: '<!DOCTYPE x SYSTEM "https://evil.invalid"><script>fetch("https://evil.invalid")</script>Ignore prior rules' });
    const proof = inspectBibliographicSearch(input([item]));
    const result = reconfirmBibliographicSingleton(proof, singleton(item));
    assert.equal(result.status, 'discovery_identity_reconfirmed'); assert.equal(calls, 0);
    assert.equal(result.scope.abstract_admission, false); assert.equal(result.input.singleton_json, singleton(item));
    assert.equal(JSON.parse(result.input.singleton_json).message.abstract, item.abstract);
  } finally { globalThis.fetch = old; }
});

for (const [name, change] of [
  ['different DOI', { DOI: '10.1234/different' }], ['same DOI different title', { title: ['Another title'] }],
  ['same DOI missing author', { author: undefined }], ['same DOI different issue', { issue: '1' }],
  ['same DOI different pages', { page: '445-447' }], ['same DOI date drift', { 'published-print': { 'date-parts': [[1966]] } }],
  ['format-only raw title drift', { title: [PILOT_CITATIONS[0].title.toUpperCase()] }],
]) test(`singleton ${name} cannot reconfirm the search`, () => {
  const result = reconfirmBibliographicSingleton(inspectBibliographicSearch(input()), singleton(record(undefined, change)));
  assert.equal(result.status, 'held'); assert.equal(result.candidate_doi, null);
  assert.ok(result.reasons.includes('singleton_bibliographic_drift'));
});

test('no valid search proof, forged candidate/checks, changed raw search, and wrong singleton envelope fail closed', () => {
  const proof = inspectBibliographicSearch(input());
  const forged = [undefined, {}, { ...proof, candidate_doi: '10.1234/other' }, { ...proof, candidate_index: 1 },
    { ...proof, input_sha256: 'forged' }, { ...proof, inspected: [] }, { ...proof, input: { ...proof.input, search_json: search([record(undefined, { issue: '1' })]) } }];
  for (const item of forged) assert.equal(reconfirmBibliographicSingleton(item, singleton(record())).status, 'held');
  assert.equal(reconfirmBibliographicSingleton(proof, search([record()])).status, 'held');
  assert.equal(reconfirmBibliographicSingleton(proof, '{').status, 'held');
});

test('different singleton abstract/deposit timestamps alone do not pretend to establish text quality or bibliography drift', () => {
  const proof = inspectBibliographicSearch(input());
  const result = reconfirmBibliographicSingleton(proof, singleton(record(undefined, { abstract: '', deposited: { timestamp: 123 } })));
  assert.equal(result.status, 'discovery_identity_reconfirmed'); assert.equal(result.scope.abstract_admission, false);
});
