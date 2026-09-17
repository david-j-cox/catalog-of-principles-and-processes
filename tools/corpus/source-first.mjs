import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { sha256, sourceHash } from './ledger.mjs';
import { hashPdf, extractPdf, readPdfMetadata } from './local-pdfs.mjs';
import { collectEvidence, scheduleNcbiStart } from './sources.mjs';
import { collectPubMedEvidence, requestedIdentity } from './pubmed.mjs';

const key = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const empty = () => ({ schema_version: 1, evidence_basis: 'unavailable', sources: [], attempts: [], gaps: [] });
function requestedDoi(article) {
    const expected = requestedIdentity(article);
    // This local route cannot independently corroborate additional NLM IDs.
    return expected.invalid_identifiers || expected.conflicting_identifiers || expected.pmid || expected.pmcid ? null : expected.doi;
}

// Candidate discovery never verifies identity. Admission separately checks the
// immutable file bytes, publisher DOI/title, first page, and citation page count.
export async function collectLocalPdfEvidence(article, inventory, {
    hashFile = hashPdf, extract = extractPdf, metadata = readPdfMetadata, bodyInspections = [],
} = {}) {
    const result = empty();
    if (!inventory) return result;
    const doi = requestedDoi(article);
    const span = String(article.pages || '').match(/^(\d+)\s*[-\u2013]\s*(\d+)$/);
    const expectedPages = span ? Number(span[2]) - Number(span[1]) + 1 : /^\d+$/.test(String(article.pages)) ? 1 : null;
    if (!doi || !key(article.title) || !expectedPages || expectedPages < 1) {
        result.gaps.push('local_pdf_requires_verified_identifier_and_page_extent'); return result;
    }
    const candidates = inventory.entries.filter(entry => entry.candidates.some(item => item.id === article.id));
    for (const candidate of candidates.slice(0, 3)) {
        const relative = candidate.paths[0];
        assert.ok(typeof relative === 'string' && !path.isAbsolute(relative) && !relative.split(path.sep).includes('..'), 'Invalid local PDF path');
        const file = path.join(inventory.root, relative);
        const attempt = { route: 'user_supplied_local_pdf', url: pathToFileURL(file).href,
            attempted_at: new Date().toISOString(), outcome: 'pending', content_hash: null };
        result.attempts.push(attempt);
        try {
            const before = await hashFile(file, inventory.root);
            attempt.content_hash = before.sha256;
            assert.equal(before.sha256, candidate.sha256, 'Local PDF changed since inventory');
            const details = await metadata(file);
            const checks = { publisher_article_doi: details.article_dois.length === 1 && details.article_dois[0] === doi,
                publisher_title: details.titles.length === 1 && key(details.titles[0]) === key(article.title) };
            if (!checks.publisher_article_doi || !checks.publisher_title) { attempt.outcome = 'identity_mismatch'; attempt.checks = checks; continue; }
            const extraction = await extract(file);
            const inspection = bodyInspections.find(item => item.id === article.id && item.pdf_sha256 === candidate.sha256
                && item.source_hash === sourceHash(article) && item.extraction_text_sha256 === sha256(extraction.text)
                && item.body_readable === true && typeof item.inspector_id === 'string' && item.inspector_id.trim()
                && Array.isArray(item.inspected_pages) && item.inspected_pages.length === extraction.pages.length
                && extraction.pages.every(page => item.inspected_pages.includes(page.page)));
            if (!inspection) { attempt.outcome = 'body_inspection_required'; continue; }
            const textTitleMatches = key(extraction.pages[0]?.text.slice(0, 2000)).includes(key(article.title));
            // A source-bound visual transcription can reconcile title OCR only;
            // it cannot replace the independent publisher DOI/title checks above.
            const visualTitle = inspection.first_page_title;
            const visualTitleMatches = Boolean(visualTitle?.method === 'rendered_original_page' && visualTitle.page === 1
                && typeof visualTitle.transcription === 'string' && key(visualTitle.transcription) === key(article.title)
                && typeof visualTitle.reason === 'string' && visualTitle.reason.trim());
            checks.first_page_title = textTitleMatches || visualTitleMatches;
            checks.citation_page_extent = extraction.pages.length === expectedPages;
            checks.all_pages_have_text = extraction.pages.every(page => page.text.trim());
            attempt.checks = checks;
            if (!Object.values(checks).every(Boolean)) { attempt.outcome = 'identity_or_extraction_requires_page_check'; continue; }
            assert.equal((await hashFile(file, inventory.root)).sha256, candidate.sha256, 'Local PDF changed during extraction');
            const text = extraction.pages.map(page => `[pdf/page${page.page}]\n${page.text}`).join('\n\n');
            const gaps = ['pdf_figures_tables_equations_not_supplied_as_images_to_reviewers', 'pdf_text_layer_may_be_incomplete_or_misordered',
                ...(candidates.length > 1 ? ['other_local_pdf_versions_not_compared'] : []),
                ...(extraction.warnings ? ['pdf_extractor_reported_warnings'] : [])];
            attempt.outcome = 'full_text'; attempt.retrieved_at = new Date().toISOString();
            result.sources.push({ source_id: sha256(`local_pdf\n${candidate.sha256}\n${sha256(text)}`), evidence_basis: 'full_text',
                origin: 'user_supplied_local_pdf', url: attempt.url, retrieved_at: attempt.retrieved_at,
                content_hash: sha256(text), response_content_hash: candidate.sha256, text, truncated: false, extraction_gaps: gaps,
                identity: { verified: true, expected: { title: article.title, doi }, matched: { title: details.titles[0], doi },
                    checks, first_page_title_basis: textTitleMatches ? 'text_layer' : 'source_bound_visual_transcription',
                    metadata_hash: details.metadata_sha256, body_inspection_hash: sha256(JSON.stringify(inspection)) } });
            result.gaps.push(...gaps); result.evidence_basis = 'full_text'; break;
        } catch (error) { attempt.outcome = 'local_pdf_error'; attempt.error = error.message; }
    }
    for (const attempt of result.attempts) if (attempt.outcome !== 'full_text') result.gaps.push(`user_supplied_local_pdf:${attempt.outcome}`);
    if (candidates.length > 3) result.gaps.push('additional_local_candidates_not_inspected');
    return result;
}

export async function collectSourceFirstEvidence(article, { inventory, bodyInspections = [],
    localCollector = collectLocalPdfEvidence, primaryCollector = collectEvidence,
    pubmedCollector = collectPubMedEvidence,
} = {}) {
    const expected = requestedIdentity(article);
    if (expected.invalid_identifiers || expected.conflicting_identifiers) return { ...empty(),
        gaps: [expected.invalid_identifiers ? 'invalid_catalog_identifiers' : 'conflicting_catalog_identifiers'] };
    const local = await localCollector(article, inventory, { bodyInspections });
    if (local.evidence_basis === 'full_text') return local;
    if (local.attempts.some(attempt => attempt.outcome === 'body_inspection_required')) return local;
    const collected = await primaryCollector({ ...article, doi: expected.doi, pmid: expected.pmid, pmcid: expected.pmcid });
    const sourceChecks = [];
    const primary = { ...collected, sources: collected.sources.filter(source => {
        if (!['full_text', 'verified_abstract'].includes(source.evidence_basis)) return true;
        const actual = requestedIdentity(source.identity?.matched || {});
        const checks = Object.fromEntries(['doi', 'pmid', 'pmcid'].map(field => [field, expected[field] ? expected[field] === actual[field] : null]));
        const verified = source.identity?.verified === true && !actual.invalid_identifiers && !actual.conflicting_identifiers
            && !Object.values(checks).includes(false);
        sourceChecks.push({ source_id: source.source_id, expected, matched: source.identity?.matched || null, checks, verified });
        return verified;
    }), gaps: [...collected.gaps] };
    if (sourceChecks.some(check => !check.verified)) primary.gaps.push('primary_source_did_not_verify_all_supplied_identifiers');
    primary.evidence_basis = ['full_text', 'verified_abstract', 'stored_abstract', 'title_only']
        .find(basis => primary.sources.some(source => source.evidence_basis === basis)) || 'unavailable';
    const identities = [...primary.sources.map(source => source.identity),
        ...primary.attempts.flatMap(attempt => attempt.identity_checks || [])]
        .filter(identity => {
            if (identity?.verified !== true) return false;
            const actual = requestedIdentity(identity.matched || {});
            return !actual.invalid_identifiers && !actual.conflicting_identifiers
                && ['doi', 'pmid', 'pmcid'].every(field => !expected[field] || actual[field] === expected[field]);
        });
    const leads = {};
    for (const field of ['doi', 'pmid', 'pmcid']) {
        const values = [...new Set(identities.map(identity => identity.matched?.[field]).filter(Boolean))];
        if (values.length === 1 && (!expected[field] || expected[field] === values[0])) leads[field] = values[0];
    }
    const metadata = { ...article.metadata };
    for (const [field, value] of Object.entries(leads)) if (metadata[field] === undefined || metadata[field] === null || metadata[field] === '') metadata[field] = value;
    const additional = ['full_text', 'verified_abstract'].includes(primary.evidence_basis)
        ? empty() : await pubmedCollector({ ...article, metadata }, { scheduleRequest: scheduleNcbiStart });
    const basis = additional.evidence_basis === 'verified_abstract' ? additional.evidence_basis : primary.evidence_basis;
    const promoted = additional.evidence_basis === 'verified_abstract';
    return { schema_version: 1, evidence_basis: basis,
        source_identity_checks: sourceChecks,
        sources: promoted ? additional.sources : primary.sources,
        attempts: [...local.attempts, ...primary.attempts, ...additional.attempts],
        gaps: [...new Set([...local.gaps, ...primary.gaps.filter(gap => !promoted || !['verified_evidence_unavailable', 'catalog_stored_abstract_unverified', 'title_only_no_article_content'].includes(gap)), ...additional.gaps])] };
}
