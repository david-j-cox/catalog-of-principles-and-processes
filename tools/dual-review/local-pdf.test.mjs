import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { collectLocalPdfEvidence, localCitationHash } from './local-pdf.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const PDF = 'a'.repeat(64), ARTICLE = { id: 'one', title: 'Choice and responding', doi: '10.1234/choice', pages: '1–2', year: 1958 };
function metadata({ title = ARTICLE.title, doi = ARTICLE.doi } = {}) {
  const raw_xml = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:pdfx="http://ns.adobe.com/pdfx/1.3/" xmlns:dc="http://purl.org/dc/elements/1.1/"><pdfx:WPS-ARTICLEDOI>${doi}</pdfx:WPS-ARTICLEDOI><dc:title>${title}</dc:title></rdf:Description></rdf:RDF></x:xmpmeta>`;
  return { article_dois: [doi], titles: [title], raw_xml, metadata_sha256: sha(raw_xml) };
}
function extraction(pages = ['Choice and responding\nFirst page complete paragraph.', 'Last full page paragraph.']) {
  const text = pages.join('\f') + '\f';
  return { text, text_sha256: sha(text), pages: pages.map((text, i) => ({ page: i + 1, text })), extraction_scope: 'all_pdf_pages_text_layer', warnings: '' };
}
function options(article = ARTICLE, extra = {}) {
  const extracted = extraction();
  return { inventory: { root: '/authorized/pdfs', entries: [{ sha256: PDF, paths: ['one.pdf'], candidates: [{ id: article.id }] }] },
    inspections: [{ uuid: article.id, citation_hash: localCitationHash(article), pdf_sha256: PDF, extraction_text_sha256: extracted.text_sha256,
      body_readable: true, inspector_id: 'actual-source-inspector', inspected_pages: [1, 2], evidence_tier: 'full_text',
      extraction_method: 'publisher_pdf_text_layer', ocr_errors_observed: false, method: 'Actual complete-page source inspection.' }],
    hashFile: async () => ({ sha256: PDF }), metadata: async () => metadata(), extract: async () => extracted, countPages: async () => 2, ...extra };
}
function unavailable(result, gap) { assert.equal(result.evidence_basis, 'unavailable'); assert.deepEqual(result.sources, []); if (gap) assert.ok(result.gaps.some(value => value.includes(gap)), JSON.stringify(result.gaps)); }

test('complete inspected publisher PDF preserves original pages, exact metadata and source bindings without filesystem source URL', async () => {
  const before = structuredClone(ARTICLE), result = await collectLocalPdfEvidence(ARTICLE, options());
  assert.deepEqual(ARTICLE, before); assert.equal(result.evidence_basis, 'full_text');
  const source = result.sources[0]; assert.equal(source.origin, 'user_supplied_local_pdf');
  assert.equal(source.url, 'https://doi.org/10.1234/choice'); assert.equal(source.identity.verified, true); assert.equal(source.truncated, false);
  assert.match(source.text, /\[pdf\/page1\]\nChoice and responding\nFirst page complete paragraph\./);
  assert.match(source.text, /\[pdf\/page2\]\nLast full page paragraph\./); assert.doesNotMatch(source.text, /\/authorized|one\.pdf/);
  assert.ok(source.text.includes('pdf_figures_tables_equations_not_supplied_as_images_to_reviewers'));
  assert.equal(source.content_hash, sha(source.text)); assert.equal(source.response_content_hash, PDF);
  assert.deepEqual(source.redistribution, { allowed: false, license: null });
  assert.equal(result.attempts[0].publisher_metadata.raw_xml, metadata().raw_xml);
});

test('known NLM IDs require unchanged primary XML proof, never silent dropping or receipt-only identity claims', async () => {
  const article = { ...ARTICLE, metadata: { pmid: 12345, pmcid: 'PMC54321' } };
  unavailable(await collectLocalPdfEvidence(article, options(article)), 'verified_primary_receipt_required');
  const xml = `<pmc-articleset><article><front><article-meta><article-id pub-id-type="doi">10.1234/choice</article-id><article-id pub-id-type="pmid">12345</article-id><article-id pub-id-type="pmc">54321</article-id><title-group><article-title>${ARTICLE.title}</article-title></title-group></article-meta></front></article></pmc-articleset>`;
  const receipt = { provider: 'pmc', uuid: article.id, captures: [{ complete: true, sha256: sha(xml), path: 'unchanged.xml' }] };
  const result = await collectLocalPdfEvidence(article, options(article, { primaryReceipt: receipt, captureReader: async () => Buffer.from(xml) }));
  assert.equal(result.evidence_basis, 'full_text'); assert.equal(result.sources[0].identity.matched.pmid, '12345');
  assert.equal(result.sources[0].identity.matched.pmcid, 'PMC54321'); assert.equal(article.metadata.pmid, 12345);
  unavailable(await collectLocalPdfEvidence(article, options(article, { primaryReceipt: receipt, captureReader: async () => Buffer.from(xml.replace('12345', '99999')) })), 'primary_capture_changed');
  const mismatched = xml.replace(ARTICLE.title, 'Different title');
  unavailable(await collectLocalPdfEvidence(article, options(article, { primaryReceipt: { ...receipt, captures: [{ ...receipt.captures[0], sha256: sha(mismatched) }] }, captureReader: async () => Buffer.from(mismatched) })), 'primary_identity_not_verified');
});

for (const [name, extra, gap] of [
  ['changed file', { hashFile: async () => ({ sha256: 'b'.repeat(64) }) }, 'pdf_changed_since_inventory'],
  ['wrong primary DOI', { metadata: async () => metadata({ doi: '10.1234/other' }) }, 'publisher_identity_mismatch'],
  ['wrong primary title', { metadata: async () => metadata({ title: 'Different title' }) }, 'publisher_identity_mismatch'],
  ['unbound raw metadata', { metadata: async () => ({ ...metadata(), raw_xml: '<wrong/>' }) }, 'raw_publisher_metadata_required'],
  ['forged parsed metadata', { metadata: async () => ({ ...metadata(), titles: ['Different title'] }) }, 'publisher_metadata_receipt_mismatch'],
  ['wrong page extent', { countPages: async () => 3 }, 'citation_page_extent_mismatch'],
  ['no actual body inspection', { inspections: [] }, 'complete_body_inspection_required'],
  ['first-page-only extraction', { extract: async () => ({ ...extraction(), extraction_scope: 'first_2_pages_only' }) }, 'incomplete_or_changed_pdf_extraction'],
  ['sliced extraction', { extract: async () => ({ ...extraction(), text: 'Shortened' }) }, 'incomplete_or_changed_pdf_extraction'],
  ['silently changed page text', { extract: async () => ({ ...extraction(), pages: [{ page: 1, text: 'Altered' }, extraction().pages[1]] }) }, 'extraction_page_text_mismatch'],
  ['image-only page', { extract: async () => extraction(['Choice and responding\nFirst page.', '']) }, 'ocr_or_image_page_review_required'],
  ['metadata XML failure', { metadata: async () => { throw Error('Invalid PDF metadata XML'); } }, 'Invalid PDF metadata XML'],
  ['text limit', { maxTextChars: 10 }, 'source_text_limit_exceeded'],
]) test(`${name} remains source-limited with original failed attempt retained`, async () => unavailable(await collectLocalPdfEvidence(ARTICLE, options(ARTICLE, extra)), gap));

test('inspection binds every distinct page, current citation and exact extraction; a claimed inspector name is insufficient', async () => {
  const base = options(), inspection = base.inspections[0];
  for (const change of [{ inspected_pages: [1, 1] }, { inspected_pages: [1] }, { citation_hash: 'b'.repeat(64) }, { extraction_text_sha256: 'b'.repeat(64) }, { body_readable: false }, { inspector_id: '' }]) unavailable(await collectLocalPdfEvidence(ARTICLE, { ...base, inspections: [{ ...inspection, ...change }] }), 'complete_body_inspection_required');
});

test('explicit OCR-layer inspection admits only ocr_text while preserving all original extraction errors and coverage gaps', async () => {
  const base = options(), inspection = { ...base.inspections[0], evidence_tier: 'ocr_text', extraction_method: 'publisher_pdf_ocr_layer', ocr_errors_observed: true };
  const result = await collectLocalPdfEvidence(ARTICLE, { ...base, inspections: [inspection] });
  assert.equal(result.evidence_basis, 'ocr_text'); const source = result.sources[0];
  assert.equal(source.evidence_basis, 'ocr_text'); assert.equal(source.extraction_method, 'publisher_pdf_ocr_layer');
  assert.ok(source.text.includes('publisher_ocr_errors_observed')); assert.ok(source.text.includes('ocr_text_not_silently_corrected'));
  assert.equal(result.attempts[0].extraction.text, extraction().text);
  assert.equal(result.attempts[0].body_inspection, inspection);
});

test('missing or inconsistent inspection tier/method cannot silently upgrade OCR errors to full_text', async () => {
  const base = options();
  for (const change of [{ evidence_tier: undefined }, { method: '' }, { extraction_method: 'tesseract_uninspected_output' },
    { ocr_errors_observed: true }, { evidence_tier: 'ocr_text' }, { extraction_method: 'publisher_pdf_ocr_layer' }]) {
    const result = await collectLocalPdfEvidence(ARTICLE, { ...base, inspections: [{ ...base.inspections[0], ...change }] });
    unavailable(result, 'inspection_tier');
  }
});

test('specific figure/OCR inspection limits reach reviewers as metadata without changing original page text', async () => {
  const base = options();
  const note = 'All pages read; page 2 is figure-heavy. The OCR omits response-curve geometry; no image is supplied to text-only reviewers.';
  const inspection = { ...base.inspections[0], coverage_note: note };
  const result = await collectLocalPdfEvidence(ARTICLE, { ...base, inspections: [inspection] });
  assert.equal(result.evidence_basis, 'full_text');
  assert.ok(result.sources[0].text.includes(`Source-access inspection coverage (metadata, not a scientific judgment):\n${note}`));
  assert.equal(result.attempts[0].extraction.text, extraction().text);
  assert.deepEqual(result.attempts[0].extraction.pages, extraction().pages);
  assert.equal(result.attempts[0].body_inspection, inspection);
  assert.equal(result.sources[0].content_hash, sha(result.sources[0].text));
  for (const coverage_note of ['', '  ', 3, {}]) {
    unavailable(await collectLocalPdfEvidence(ARTICLE, { ...base, inspections: [{ ...inspection, coverage_note }] }), 'invalid_inspection_coverage_note');
  }
});

test('changed bytes during extraction cannot reuse an otherwise valid body inspection', async () => {
  let hashes = 0;
  unavailable(await collectLocalPdfEvidence(ARTICLE, options(ARTICLE, { hashFile: async () => ({ sha256: ++hashes === 1 ? PDF : 'b'.repeat(64) }) })), 'pdf_changed_during_inspection');
});

test('catalog identity conflicts, missing DOI and traversal candidates fail closed before source admission', async () => {
  unavailable(await collectLocalPdfEvidence({ ...ARTICLE, metadata: { doi: '10.1234/other' } }, options()), 'conflicting_catalog_identity');
  const missing = { ...ARTICLE, doi: null }; unavailable(await collectLocalPdfEvidence(missing, options(missing)), 'primary_publisher_doi_required');
  const bad = options(); bad.inventory.entries[0].paths = ['../outside.pdf'];
  unavailable(await collectLocalPdfEvidence(ARTICLE, bad), 'invalid_pdf_path');
});

test('physical inspection binding follows exact citation, independent of JSON key order or unrelated scientific labels', () => {
  assert.equal(localCitationHash(ARTICLE), localCitationHash({ pages: ARTICLE.pages, doi: ARTICLE.doi, title: ARTICLE.title, year: ARTICLE.year, id: ARTICLE.id }));
  assert.equal(localCitationHash(ARTICLE), localCitationHash({ ...ARTICLE, processes: ['Unrelated old judgment'] }));
  assert.notEqual(localCitationHash(ARTICLE), localCitationHash({ ...ARTICLE, title: 'Different title' }));
});
