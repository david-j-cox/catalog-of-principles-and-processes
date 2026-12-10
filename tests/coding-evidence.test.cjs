const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Load the real coding and community functions without starting their UI,
// network, browser, account, or data paths. Expose only test-local lexical seams.
function fixture() {
    const fields = { basis: 'metadata', source: '', locator: 'Citation only', rationale: 'No substantive source or recorded URL is available.' };
    const sandbox = vm.createContext({ URL, escapeHtml: value => String(value ?? ''),
        document: { getElementById: id => ({ value: fields[id.replace('coding-test-', '')] }) } });
    vm.runInContext('window = globalThis;', sandbox);
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../community.js'), 'utf8'), sandbox);
    const code = fs.readFileSync(path.join(__dirname, '../coding-workspace.js'), 'utf8');
    const marker = 'return { get enabled() { return enabled; }, start, open };';
    assert.equal(code.split(marker).length, 2, 'Keep the test seam bound to the real workspace module');
    vm.runInContext(code.replace(marker, 'return { nullableSourceEvidence, codingEvidence };'), sandbox);
    const task = { source: { url: null }, citation: { url: null, doi: null } };
    const state = { article_kind: 'undetermined', disposition: 'insufficient_source', source_alignment: 'not_accessed',
        basis: 'metadata', labels: [], candidates: [], gaps: ['No substantive source or recorded source link is available.'] };
    return { fields, task, state, coding: sandbox.CatalogCoding, community: sandbox.CatalogCommunity };
}

test('coding-only missing URL uses explicit null for genuinely insufficient metadata/no-access', () => {
    const { fields, task, state, coding } = fixture();
    for (const basis of ['metadata', 'not_accessed']) {
        fields.basis = basis;
        assert.equal(coding.nullableSourceEvidence(task, { ...state, basis }), true);
        const evidence = coding.codingEvidence('coding-test', task, state);
        assert.equal(evidence.source_url, null);
        assert.equal(evidence.basis, basis);
        assert.equal(evidence.rationale, fields.rationale);
    }
});

test('a pinned source URL, citation URL, or DOI keeps the real URL requirement', () => {
    for (const [place, key, value] of [['source', 'url', 'https://example.org/article'], ['citation', 'url', 'https://example.org/article'], ['citation', 'doi', '10.0000/synthetic']]) {
        const { task, state, coding } = fixture(); task[place][key] = value;
        assert.equal(coding.nullableSourceEvidence(task, state), false);
        assert.throws(() => coding.codingEvidence('coding-test', task, state), /http\(s\) URL/);
    }
});

test('labels, candidates, asserted kind/result/access or evidence basis cannot use the null exception', () => {
    for (const change of [{ labels: [{ term: 'Shaping' }] }, { candidates: ['Shaping'] }, { article_kind: 'empirical' },
        { disposition: 'provisional' }, { disposition: 'needs_human' }, { source_alignment: 'external_source' },
        { source_alignment: 'packet_text' }, { basis: 'full_text' }, { basis: 'abstract' }]) {
        const { task, state, fields, coding } = fixture();
        const changed = { ...state, ...change }; fields.basis = changed.basis;
        assert.equal(coding.nullableSourceEvidence(task, changed), false);
        assert.throws(() => coding.codingEvidence('coding-test', task, changed), /http\(s\) URL/);
    }
});

test('real source links still use the existing evidence validator and retain their exact value', () => {
    const { task, state, fields, coding } = fixture();
    fields.source = 'https://example.org/real-source';
    const evidence = coding.codingEvidence('coding-test', task, state);
    assert.equal(evidence.source_url, fields.source);
    fields.rationale = 'too short';
    assert.throws(() => coding.codingEvidence('coding-test', task, state), /at least 20/);
});

test('missing URL does not waive explanatory reasoning', () => {
    const { task, state, fields, coding } = fixture(); fields.rationale = 'too short';
    assert.throws(() => coding.codingEvidence('coding-test', task, state), /at least 20/);
});

test('null source saves require an explicit access gap without making an absent URL required', () => {
    const { task, state, coding } = fixture();
    for (const gaps of [undefined, [], ['   ']]) {
        const incomplete = { ...state, gaps };
        assert.equal(coding.nullableSourceEvidence(task, incomplete), true, 'Honest missing-link context remains URL-optional');
        assert.throws(() => coding.codingEvidence('coding-test', task, incomplete), /source-access gap.*Gaps and unresolved criteria/);
    }
    assert.equal(coding.codingEvidence('coding-test', task, state).source_url, null);
});

test('coding evidence rejects nonweb, relative and credential-bearing source links', () => {
    const { task, state, fields, coding } = fixture();
    for (const url of ['javascript:alert(1)', 'file:///tmp/article', '/article', 'https://user:password@example.org/article', 'https://']) {
        fields.source = url;
        assert.throws(() => coding.codingEvidence('coding-test', task, state), /absolute http\(s\)/);
    }
});

test('normal community evidence remains required and has no missing-source exception', () => {
    const { community } = fixture();
    assert.match(community.evidenceFields('coding-test'), /type="url"[^>]*required/);
    assert.throws(() => community.evidence('coding-test'), /http\(s\) URL/);
});
