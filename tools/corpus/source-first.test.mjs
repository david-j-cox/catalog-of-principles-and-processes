import test from 'node:test';
import assert from 'node:assert/strict';
import { collectLocalPdfEvidence, collectSourceFirstEvidence } from './source-first.mjs';
import { sha256, sourceHash } from './ledger.mjs';

const article = { id: 'test', title: 'A full title', year: 1958, pages: '15-16', url: 'https://doi.org/10.1901/example' };
const inventory = { root: '/authorized', entries: [{ sha256: 'abc', paths: ['paper.pdf'], candidates: [{ id: 'test' }] }] };
const extractedText = 'A full title\nMethods: actual operations.\fResults: observed relations.\f';
const deps = { hashFile: async () => ({ sha256: 'abc' }), metadata: async () => ({ article_dois: ['10.1901/example'], titles: ['A full title'], metadata_sha256: 'meta' }),
    extract: async () => ({ text: extractedText, pages: [{ page: 1, text: 'A full title\nMethods: actual operations.' }, { page: 2, text: 'Results: observed relations.' }], warnings: '' }),
    bodyInspections: [{ id: article.id, pdf_sha256: 'abc', source_hash: sourceHash(article), extraction_text_sha256: sha256(extractedText), body_readable: true, inspector_id: 'fixture-inspector', inspected_pages: [1, 2] }] };
const response = basis => ({ schema_version: 1, evidence_basis: basis, sources: [{ source_id: basis, evidence_basis: basis,
    identity: { verified: ['full_text', 'verified_abstract'].includes(basis), matched: { title: article.title, doi: '10.1901/example' } } }], attempts: [], gaps: [] });

test('local full PDF requires publisher DOI, title, first-page and page-extent checks', async () => {
    const result = await collectLocalPdfEvidence(article, inventory, deps);
    assert.equal(result.evidence_basis, 'full_text'); assert.equal(result.sources[0].identity.verified, true);
    assert.match(result.sources[0].text, /\[pdf\/page2\]/);
    assert.ok(result.gaps.includes('pdf_figures_tables_equations_not_supplied_as_images_to_reviewers'));
});

test('wrong DOI/title, missing pages, changed bytes, and missing first-page title fail closed', async () => {
    for (const overrides of [
        { metadata: async () => ({ article_dois: ['10.1901/wrong'], titles: [article.title] }) },
        { metadata: async () => ({ article_dois: ['10.1901/example'], titles: ['Wrong'] }) },
        { hashFile: async () => ({ sha256: 'changed' }) },
        { extract: async () => ({ pages: [{ page: 1, text: article.title }] }) },
        { extract: async () => ({ pages: [{ page: 1, text: 'Wrong title' }, { page: 2, text: article.title }] }) },
    ]) {
        const result = await collectLocalPdfEvidence(article, inventory, { ...deps, ...overrides });
        assert.equal(result.evidence_basis, 'unavailable'); assert.equal(result.sources.length, 0);
    }
});

test('source-bound visual title transcription reconciles OCR without replacing publisher identity', async () => {
    const text = 'A full 112 title\nMethods: actual operations.\fResults: observed relations.\f';
    const extract = async () => ({ text, pages: [{ page: 1, text: text.split('\f')[0] }, { page: 2, text: text.split('\f')[1] }], warnings: '' });
    const receipt = { ...deps.bodyInspections[0], extraction_text_sha256: sha256(text),
        first_page_title: { method: 'rendered_original_page', page: 1, transcription: article.title, reason: 'Inspected title markers misplaced by OCR.' } };
    const options = { ...deps, extract, bodyInspections: [receipt] };
    const result = await collectLocalPdfEvidence(article, inventory, options);
    assert.equal(result.evidence_basis, 'full_text');
    assert.equal(result.sources[0].identity.first_page_title_basis, 'source_bound_visual_transcription');
    assert.equal(result.sources[0].identity.body_inspection_hash, sha256(JSON.stringify(receipt)));
    assert.ok(result.sources[0].text.includes('A full 112 title'), 'Original extraction must not be corrected in place');
    for (const overrides of [
        { metadata: async () => ({ article_dois: ['10.1901/wrong'], titles: [article.title] }) },
        { metadata: async () => ({ article_dois: ['10.1901/example'], titles: ['Wrong title'] }) },
        { bodyInspections: [] },
        { bodyInspections: [{ ...receipt, source_hash: 'stale' }] },
        { bodyInspections: [{ ...receipt, extraction_text_sha256: 'stale' }] },
        { bodyInspections: [{ ...receipt, pdf_sha256: 'stale' }] },
        { bodyInspections: [{ ...receipt, body_readable: false }] },
        { bodyInspections: [{ ...receipt, inspected_pages: [1] }] },
        ...[undefined, { ...receipt.first_page_title, transcription: 'Wrong title' },
            { ...receipt.first_page_title, transcription: 42 }, { ...receipt.first_page_title, page: 2 },
            { ...receipt.first_page_title, reason: ' ' }, { ...receipt.first_page_title, method: 'filename' }]
            .map(first_page_title => ({ bodyInspections: [{ ...receipt, first_page_title }] })),
    ]) {
        assert.equal((await collectLocalPdfEvidence(article, inventory, { ...options, ...overrides })).evidence_basis, 'unavailable');
    }
});

test('conflicting DOI and unknown extent cannot use filename candidate as proof', async () => {
    assert.equal((await collectLocalPdfEvidence({ ...article, doi: '10.1901/other' }, inventory, deps)).evidence_basis, 'unavailable');
    assert.equal((await collectLocalPdfEvidence({ ...article, pages: '' }, inventory, deps)).evidence_basis, 'unavailable');
    assert.equal((await collectLocalPdfEvidence({ ...article, metadata: { doi: '10.1901/other' } }, inventory, deps)).evidence_basis, 'unavailable');
});

test('no body inspection, stale receipt, and title/page-only extraction cannot become full text', async () => {
    for (const overrides of [{ bodyInspections: [] }, { bodyInspections: [{ ...deps.bodyInspections[0], source_hash: 'stale' }] },
        { extract: async () => ({ text: 'A full title\f16\f', pages: [{ page: 1, text: 'A full title' }, { page: 2, text: '16' }] }) }]) {
        const result = await collectLocalPdfEvidence(article, inventory, { ...deps, ...overrides });
        assert.equal(result.evidence_basis, 'unavailable'); assert.equal(result.attempts[0].outcome, 'body_inspection_required');
    }
});

test('verified retrieval leads do not replace supplied metadata identifiers', async () => {
    const primary = response('title_only');
    primary.attempts = [{ identity_checks: [{ verified: true, matched: { doi: '10.1901/new-lead' } }] }];
    let called = false;
    await collectSourceFirstEvidence({ ...article, url: undefined, metadata: { doi: '10.1901/existing' } }, {
        localCollector: async () => ({ ...response('unavailable'), sources: [] }), primaryCollector: async () => primary,
        pubmedCollector: async received => { called = true; assert.equal(received.metadata.doi, '10.1901/existing'); return response('unavailable'); },
    });
    assert.ok(called);
});

test('source-first conflicts stop all routes and readable-body holds cannot fall through', async () => {
    const fail = () => { throw new Error('Unexpected collection'); };
    const conflict = await collectSourceFirstEvidence({ ...article, metadata: { doi: '10.1901/wrong' } }, { localCollector: fail, primaryCollector: fail, pubmedCollector: fail });
    assert.ok(conflict.gaps.includes('conflicting_catalog_identifiers'));
    const hold = await collectSourceFirstEvidence(article, { localCollector: async () => ({ ...response('unavailable'), sources: [], attempts: [{ outcome: 'body_inspection_required' }] }), primaryCollector: fail, pubmedCollector: fail });
    assert.equal(hold.evidence_basis, 'unavailable');
});

test('primary evidence must match every supplied identifier, including metadata PMID', async () => {
    const input = { ...article, metadata: { pmid: '111' } };
    let pubmedCalled = false;
    const result = await collectSourceFirstEvidence(input, { localCollector: async () => ({ ...response('unavailable'), sources: [] }),
        primaryCollector: async received => {
            assert.equal(received.pmid, '111'); assert.equal(received.doi, '10.1901/example');
            const primary = response('verified_abstract'); primary.sources[0].identity.matched.pmid = '222'; return primary;
        }, pubmedCollector: async () => { pubmedCalled = true; return { ...response('unavailable'), sources: [] }; } });
    assert.ok(pubmedCalled); assert.equal(result.evidence_basis, 'unavailable'); assert.equal(result.sources.length, 0);
    assert.equal(result.source_identity_checks[0].checks.pmid, false);
});

test('rejected primary identities cannot inject conflicting identifiers into PubMed fallback', async () => {
    const primary = response('verified_abstract');
    primary.sources[0].identity.matched.pmid = '222';
    primary.attempts = [{ identity_checks: [primary.sources[0].identity] }];
    let called = false;
    const result = await collectSourceFirstEvidence({ ...article, pmid: '111' }, {
        localCollector: async () => ({ ...response('unavailable'), sources: [] }), primaryCollector: async () => primary,
        pubmedCollector: async received => { called = true; assert.equal(received.pmid, '111');
            assert.equal(received.metadata.pmid, undefined); return response('verified_abstract'); },
    });
    assert.ok(called); assert.equal(result.evidence_basis, 'verified_abstract');
});

test('local primary evidence skips network collectors', async () => {
    const result = await collectSourceFirstEvidence(article, { localCollector: async () => response('full_text'),
        primaryCollector: () => { throw new Error('Unexpected primary call'); }, pubmedCollector: () => { throw new Error('Unexpected PubMed call'); } });
    assert.equal(result.evidence_basis, 'full_text');
});

test('PubMed can replace unverified fallback but not an existing verified source', async () => {
    let calls = 0;
    const options = { localCollector: async () => ({ ...response('unavailable'), sources: [] }),
        primaryCollector: async () => response('stored_abstract'), pubmedCollector: async (_article, settings) => {
            calls++; assert.equal(typeof settings.scheduleRequest, 'function'); return response('verified_abstract'); } };
    assert.equal((await collectSourceFirstEvidence(article, options)).evidence_basis, 'verified_abstract');
    assert.equal(calls, 1);
    assert.equal((await collectSourceFirstEvidence(article, { ...options, primaryCollector: async () => response('full_text') })).evidence_basis, 'full_text');
    assert.equal(calls, 1);
});
