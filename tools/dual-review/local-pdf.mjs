import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify, parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { hashPdf, readPdfMetadata, parsePdfMetadata, extractPdf } from '../corpus/local-pdfs.mjs';
import { requestedIdentity } from '../corpus/pubmed.mjs';
import { collectPmcEvidence } from './pmc.mjs';

// Read-only preparation. This file has no promotion, network, OCR execution or
// index-writing path. Inventory filenames/old coding are discovery leads only.
const rootDefault = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const execute = promisify(execFile);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const titleKey = value => typeof value === 'string' ? value.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim() : '';
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const CITATION = ['id', 'title', 'authors', 'year', 'journal', 'volume', 'issue', 'pages', 'url', 'doi'];
export const localCitationHash = article => sha(JSON.stringify(canonical(Object.fromEntries(CITATION.map(key => [key, article[key] ?? null])))));
const rank = { title_only: 0, unavailable: 0, stored_abstract: 1, verified_abstract: 2, ocr_text: 3, full_text: 4 };
async function json(file, fallback) { try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch (error) { if (error.code === 'ENOENT' && fallback !== undefined) return fallback; throw error; } }
function assert(ok, message) { if (!ok) throw Error(message); }
function expectedPages(value) {
  const text = String(value || '').trim(), match = text.match(/^([1-9]\d*)\s*[-\u2013\u2014]\s*([1-9]\d*)$/);
  if (match) { const n = Number(match[2]) - Number(match[1]) + 1; return n > 0 && n <= 1000 ? n : null; }
  return /^[1-9]\d*$/.test(text) ? 1 : null;
}
async function pageCount(file) {
  const { stdout } = await execute('pdfinfo', [file], { timeout: 30000, maxBuffer: 128 * 1024, encoding: 'utf8' });
  const matches = [...stdout.matchAll(/^Pages:\s+([1-9]\d*)\s*$/gm)];
  assert(matches.length === 1, 'pdf_page_count_unavailable');
  return Number(matches[0][1]);
}
async function readCapture(root, capture) {
  assert(capture.complete === true && typeof capture.path === 'string' && !path.isAbsolute(capture.path), 'incomplete_primary_capture');
  const file = path.resolve(root, capture.path), actual = await fs.realpath(file), stat = await fs.lstat(file);
  assert(actual.startsWith(`${path.resolve(root)}${path.sep}`) && stat.isFile() && !stat.isSymbolicLink() && stat.size <= 4 * 1024 * 1024, 'invalid_primary_capture_path');
  const bytes = await fs.readFile(file); assert(sha(bytes) === capture.sha256, 'primary_capture_changed'); return bytes;
}

export async function collectLocalPdfEvidence(article, { root = rootDefault, inventory, inspections = [], primaryReceipt = null,
  hashFile = hashPdf, metadata = file => readPdfMetadata(file, { includeRaw: true }), extract = extractPdf, countPages = pageCount,
  captureReader = readCapture, catalogRecord = article, maxTextChars = 500000 } = {}) {
  const result = { schema_version: 1, evidence_basis: 'unavailable', sources: [], attempts: [], gaps: [] };
  const expected = requestedIdentity(article), citationHash = localCitationHash(article);
  assert(Number.isSafeInteger(maxTextChars) && maxTextChars > 0 && maxTextChars <= 2000000, 'invalid_text_limit');
  assert(catalogRecord.id === article.id && localCitationHash(catalogRecord) === citationHash, 'catalog_citation_binding_mismatch');
  if (!titleKey(article.title) || expected.invalid_identifiers || expected.conflicting_identifiers) {
    result.gaps.push('invalid_or_conflicting_catalog_identity'); return result;
  }
  assert(inventory && path.isAbsolute(inventory.root) && Array.isArray(inventory.entries), 'Explicit local PDF inventory required');
  let primary = null;
  if (expected.pmid || expected.pmcid) {
    try {
      assert(primaryReceipt?.provider === 'pmc' && primaryReceipt.uuid === article.id && primaryReceipt.captures?.length === 1, 'verified_primary_receipt_required');
      assert(primaryReceipt.captures[0].complete === true, 'incomplete_primary_capture');
      const bytes = await captureReader(root, primaryReceipt.captures[0]);
      assert(sha(bytes) === primaryReceipt.captures[0].sha256, 'primary_capture_changed');
      // Replay unchanged raw primary XML through the strict parser with a local
      // in-memory transport. This never retrieves the receipt URL or any link.
      const checked = await collectPmcEvidence(article, { fetchImpl: async () => new Response(bytes), scheduleRequest: async () => {} });
      primary = checked.attempts[0]?.identity_checks.find(check => check.verified === true);
      assert(primary, 'primary_identity_not_verified');
    } catch (error) { result.gaps.push(error.message); return result; }
  }
  const requiredDoi = expected.doi || primary?.matched.doi;
  if (!requiredDoi) { result.gaps.push('primary_publisher_doi_required'); return result; }
  const candidates = inventory.entries.filter(entry => entry.candidates?.some(candidate => candidate.id === article.id));
  if (candidates.length > 3) result.gaps.push('additional_pdf_candidates_not_inspected');
  for (const candidate of candidates.slice(0, 3)) {
    const attempt = { route: 'user_supplied_local_pdf', pdf_sha256: candidate.sha256, outcome: 'pending', citation_hash: citationHash, checks: {} };
    result.attempts.push(attempt);
    try {
      const relative = candidate.paths?.[0];
      assert(typeof relative === 'string' && !path.isAbsolute(relative) && !relative.split(/[\\/]/).includes('..'), 'invalid_pdf_path');
      const file = path.join(inventory.root, relative), before = await hashFile(file, inventory.root);
      attempt.pdf_input = { root: inventory.root, relative_path: relative, sha256: before.sha256, bytes: before.bytes ?? null };
      assert(before.sha256 === candidate.sha256, 'pdf_changed_since_inventory');
      const details = await metadata(file);
      // Preserve exact publisher XMP and its independent hash in the private
      // preparation receipt; it is never an online source path or public asset.
      attempt.publisher_metadata = details;
      assert(typeof details.raw_xml === 'string' && sha(details.raw_xml) === details.metadata_sha256, 'raw_publisher_metadata_required');
      assert(!/<!DOCTYPE|<!ENTITY/i.test(details.raw_xml)
        && !/&(?!(?:amp|lt|gt|quot|apos);|#\d+;|#x[\da-fA-F]+;)[A-Za-z_:][\w.:-]*;/u.test(details.raw_xml), 'unsafe_publisher_metadata');
      const parsed = parsePdfMetadata(details.raw_xml);
      assert(JSON.stringify(parsed.article_dois) === JSON.stringify(details.article_dois) && JSON.stringify(parsed.titles) === JSON.stringify(details.titles), 'publisher_metadata_receipt_mismatch');
      attempt.checks.publisher_doi = details.article_dois.length === 1 && details.article_dois[0] === requiredDoi;
      attempt.checks.publisher_title = details.titles.length === 1 && titleKey(details.titles[0]) === titleKey(article.title);
      assert(attempt.checks.publisher_doi && attempt.checks.publisher_title, 'publisher_identity_mismatch');
      const pages = await countPages(file), extent = expectedPages(article.pages);
      attempt.pdf_pages = pages; attempt.citation_pages = extent;
      attempt.checks.citation_page_extent = Number.isSafeInteger(pages) && pages > 0 && extent === pages;
      assert(attempt.checks.citation_page_extent, 'citation_page_extent_mismatch');
      const extracted = await extract(file);
      attempt.extraction = extracted; // Exact original text retained, never sliced/repaired.
      assert(extracted.extraction_scope === 'all_pdf_pages_text_layer' && extracted.pages?.length === pages
        && extracted.text_sha256 === sha(extracted.text), 'incomplete_or_changed_pdf_extraction');
      const originalPages = extracted.text.split('\f'); if (originalPages.at(-1)?.trim() === '') originalPages.pop();
      assert(originalPages.length === pages && extracted.pages.every((page, i) => page.text === originalPages[i]), 'extraction_page_text_mismatch');
      assert(extracted.pages.every((page, i) => page.page === i + 1 && typeof page.text === 'string' && page.text.trim()), 'ocr_or_image_page_review_required');
      const inspection = inspections.find(row => (row.uuid || row.id) === article.id && row.pdf_sha256 === before.sha256
        && row.extraction_text_sha256 === extracted.text_sha256 && row.body_readable === true && typeof row.inspector_id === 'string' && row.inspector_id.trim()
        && (row.citation_hash === citationHash || (row.citation_hash === undefined && row.source_hash === sha(JSON.stringify(catalogRecord))))
        && Array.isArray(row.inspected_pages) && row.inspected_pages.length === pages && new Set(row.inspected_pages).size === pages
        && extracted.pages.every(page => row.inspected_pages.includes(page.page)));
      attempt.checks.all_pages_inspected = Boolean(inspection);
      assert(inspection, 'complete_body_inspection_required');
      attempt.body_inspection = inspection;
      assert(['full_text', 'ocr_text'].includes(inspection.evidence_tier) && typeof inspection.ocr_errors_observed === 'boolean'
        && typeof inspection.method === 'string' && inspection.method.trim(), 'inspection_tier_or_method_required');
      assert((inspection.evidence_tier === 'ocr_text' && inspection.extraction_method === 'publisher_pdf_ocr_layer')
        || (inspection.evidence_tier === 'full_text' && inspection.extraction_method === 'publisher_pdf_text_layer' && !inspection.ocr_errors_observed), 'inspection_tier_method_conflict');
      const titleInPage = titleKey(extracted.pages[0].text.slice(0, 2000)).includes(titleKey(article.title));
      const visual = inspection.first_page_title;
      const visualTitle = visual?.method === 'rendered_original_page' && visual.page === 1 && titleKey(visual.transcription) === titleKey(article.title)
        && typeof visual.reason === 'string' && visual.reason.trim();
      attempt.checks.first_page_title = Boolean(titleInPage || visualTitle);
      assert(titleInPage || visualTitle, 'first_page_title_requires_inspection');
      const after = await hashFile(file, inventory.root); assert(after.sha256 === before.sha256, 'pdf_changed_during_inspection');
      attempt.pdf_input.after_sha256 = after.sha256;
      attempt.checks.stable_pdf_hash = true;
      const tier = inspection.evidence_tier;
      attempt.outcome = tier; attempt.primary_identity = primary;
      const gaps = ['pdf_text_layer_may_be_incomplete_or_misordered', 'pdf_figures_tables_equations_not_supplied_as_images_to_reviewers', 'other_pdf_versions_not_compared'];
      if (tier === 'ocr_text') gaps.push('publisher_embedded_ocr_layer', 'ocr_text_not_silently_corrected');
      if (inspection.ocr_errors_observed) gaps.push('publisher_ocr_errors_observed');
      if (extracted.warnings) gaps.push('pdf_extractor_reported_warnings');
      assert(inspection.coverage_note === undefined || (typeof inspection.coverage_note === 'string' && inspection.coverage_note.trim()), 'invalid_inspection_coverage_note');
      const coverage = inspection.coverage_note === undefined ? '' : `\nSource-access inspection coverage (metadata, not a scientific judgment):\n${inspection.coverage_note}\n`;
      const text = `[Local publisher PDF extraction coverage; metadata, not article prose]\nEvidence tier: ${tier}\nExtraction method: ${inspection.extraction_method}\n${gaps.join('\n')}${coverage}\n\n${extracted.pages.map(page => `[pdf/page${page.page}]\n${page.text}`).join('\n\n')}`;
      assert(text.length <= maxTextChars, 'source_text_limit_exceeded');
      const contentHash = sha(text);
      result.sources.push({ source_id: sha(`local_pdf\n${before.sha256}\n${contentHash}`), evidence_basis: tier, origin: 'user_supplied_local_pdf', extraction_method: inspection.extraction_method,
        url: `https://doi.org/${requiredDoi}`, text, content_hash: contentHash, response_content_hash: before.sha256, truncated: false, extraction_gaps: gaps,
        redistribution: { allowed: false, license: null },
        identity: { verified: true, expected, matched: { title: details.titles[0], doi: requiredDoi, pmid: primary?.matched.pmid || null, pmcid: primary?.matched.pmcid || null },
          checks: attempt.checks, pdf_sha256: before.sha256, publisher_metadata_hash: details.metadata_sha256, body_inspection_hash: sha(JSON.stringify(inspection)),
          primary_response_hash: primaryReceipt?.captures[0]?.sha256 || null } });
      result.evidence_basis = tier; result.gaps.push(...gaps); break;
    } catch (error) {
      if (typeof error.raw_xml === 'string') attempt.publisher_metadata = { raw_xml: error.raw_xml, metadata_sha256: error.metadata_sha256, parse_error: error.message };
      attempt.outcome = error.message; result.gaps.push(`user_supplied_local_pdf:${error.message}`);
    }
  }
  if (!result.sources.length) result.gaps.push('verified_evidence_unavailable');
  return result;
}

export async function localPdfPlan({ root = rootDefault, inventory: inventoryFile, inspections: inspectionsFile, limit = 5, ids } = {}) {
  assert(Number.isInteger(limit) && limit >= 1 && limit <= 100, '--limit must be 1..100');
  assert(inventoryFile, '--inventory is required');
  root = path.resolve(root);
  const [data, index, known, inventory, inspections] = await Promise.all([json(path.join(root, 'data.json')), json(path.join(root, 'evidence/index.json'), {}),
    json(path.join(root, 'evidence/ids.json'), {}), json(path.resolve(inventoryFile)), inspectionsFile ? json(path.resolve(inspectionsFile)) : []]);
  const requested = ids ? new Set(ids) : null;
  const selected = data.filter(row => !['duplicate', 'front-matter'].includes(row.excluded) && (rank[index[row.id]?.tier] ?? -1) < 2
    && (!requested || requested.has(row.id)) && inventory.entries.some(entry => entry.candidates?.some(candidate => candidate.id === row.id)))
    .sort((a, b) => a.id.localeCompare(b.id)).slice(0, limit);
  if (requested) assert([...requested].every(id => data.some(row => row.id === id)), 'Unknown requested UUID');
  const latest = new Map(), directory = path.join(root, 'evidence/dual-review/sources');
  for (const name of (await fs.readdir(directory).catch(error => { if (error.code === 'ENOENT') return []; throw error; })).filter(name => name.endsWith('.json') && !/-response-\d+\.json$/.test(name))) {
    const receipt = await json(path.join(directory, name));
    if (receipt.provider === 'pmc' && selected.some(row => row.id === receipt.uuid) && (!latest.has(receipt.uuid) || receipt.finished_at > latest.get(receipt.uuid).finished_at)) latest.set(receipt.uuid, receipt);
  }
  const results = [];
  for (const article of selected) {
    const evidence = await collectLocalPdfEvidence({ ...article, metadata: known[article.id] || {} }, { root, inventory, inspections, primaryReceipt: latest.get(article.id), catalogRecord: article });
    results.push({ uuid: article.id, title: article.title, evidence_tier: evidence.evidence_basis, eligible: ['full_text', 'ocr_text'].includes(evidence.evidence_basis), gaps: evidence.gaps,
      attempts: evidence.attempts.map(attempt => ({ pdf_sha256: attempt.pdf_sha256, outcome: attempt.outcome, checks: attempt.checks, pdf_pages: attempt.pdf_pages, citation_pages: attempt.citation_pages })) });
  }
  return { execute: false, source: 'authorized_local_publisher_pdfs', selected: results.length, eligible: results.filter(row => row.eligible).length, results };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { root: { type: 'string' }, inventory: { type: 'string' }, inspections: { type: 'string' }, limit: { type: 'string', default: '5' }, ids: { type: 'string' } } });
  localPdfPlan({ root: values.root, inventory: values.inventory, inspections: values.inspections, limit: Number(values.limit), ids: values.ids?.split(',') })
    .then(result => console.log(JSON.stringify(result, null, 2))).catch(error => { console.error(error.message); process.exitCode = 1; });
}
