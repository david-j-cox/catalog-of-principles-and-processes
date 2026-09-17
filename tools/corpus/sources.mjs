import { createHash } from 'node:crypto';
import { XMLParser, XMLValidator } from 'fast-xml-parser';

// Public API: https://europepmc.org/RestfulWebService (consulted 2026-09-12).
// No filesystem access, credentials, redirects, retries, or legacy index mappings.
const API = 'https://www.ebi.ac.uk/europepmc/webservices/rest';
// Approved PMC service: https://pmc.ncbi.nlm.nih.gov/tools/textmining/.
// EFetch syntax: https://www.ncbi.nlm.nih.gov/books/NBK25499/ (2026-09-13).
const EFETCH = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi';
const NCBI_ROUTE = 'ncbi_eutils_pmc_efetch';
let ncbiStartQueue = Promise.resolve();
let nextNcbiStart = 0;

export function scheduleNcbiStart() {
  const ready = ncbiStartQueue.then(async () => {
    while (performance.now() < nextNcbiStart) {
      await new Promise(resolve => setTimeout(resolve, Math.ceil(nextNcbiStart - performance.now())));
    }
    nextNcbiStart = performance.now() + 1000;
  });
  ncbiStartQueue = ready.catch(() => {});
  return ready;
}
const sha256 = text => createHash('sha256').update(text).digest('hex');
const clean = value => typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim() : '';
const titleKey = value => clean(value).normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}]/gu, ' ').replace(/\s+/gu, ' ').trim();
const pmcid = value => /^PMC\d+$/i.test(clean(value)) ? clean(value).toUpperCase() : null;

function doi(value) {
  const text = clean(value).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');
  return /^10\.\d{4,9}\/[^\s"<>?#]+$/i.test(text) ? text.toLowerCase() : null;
}

function requestedIdentity(article) {
  let urlDoi = null;
  let urlPmcid = null;
  try {
    const url = new URL(article.url);
    if (['https:', 'http:'].includes(url.protocol)) {
      const pathname = decodeURIComponent(url.pathname);
      urlDoi = doi(pathname.match(/10\.\d{4,9}\/[^\s"<>]+/i)?.[0]);
      if (['pmc.ncbi.nlm.nih.gov', 'www.ncbi.nlm.nih.gov', 'europepmc.org', 'www.europepmc.org'].includes(url.hostname)) {
        urlPmcid = pmcid(pathname.match(/\bPMC\d+\b/i)?.[0]);
      }
    }
  } catch { /* Missing or malformed catalog URL is not a retrieval route. */ }
  const explicitDoi = doi(article.doi);
  const explicitPmcid = pmcid(article.pmcid);
  return { title: clean(article.title), doi: explicitDoi || urlDoi, pmcid: explicitPmcid || urlPmcid,
    conflicting_identifiers: Boolean((explicitDoi && urlDoi && explicitDoi !== urlDoi)
      || (explicitPmcid && urlPmcid && explicitPmcid !== urlPmcid)) };
}

function checkIdentity(expected, actual) {
  const checks = { title: Boolean(titleKey(expected.title)) && titleKey(expected.title) === titleKey(actual.title),
    doi: expected.doi ? expected.doi === actual.doi : null,
    pmcid: expected.pmcid ? expected.pmcid === actual.pmcid : null };
  return { verified: checks.title && (checks.doi === true || checks.pmcid === true)
      && checks.doi !== false && checks.pmcid !== false,
    expected, matched: actual, checks };
}

class RetrievalError extends Error {
  constructor(code) { super(code); this.code = code; }
}

function bound(value, fallback, maximum, name) {
  const result = value ?? fallback;
  if (!Number.isSafeInteger(result) || result < 1 || result > maximum) throw new TypeError(`Invalid ${name}`);
  return result;
}

async function request(url, route, options, attempts) {
  if (route === NCBI_ROUTE) await scheduleNcbiStart();
  const attempt = { route, url, attempted_at: new Date().toISOString(), retrieved_at: null,
    outcome: 'pending', http_status: null, bytes: 0, content_hash: null, identity_checks: [] };
  const controller = new AbortController();
  let reader;
  let response;
  let timer;
  attempts.push(attempt);
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new RetrievalError('timeout'));
        controller.abort();
        if (reader) void reader.cancel().catch(() => {});
      }, options.timeoutMs);
    });
    const operation = (async () => {
      response = await options.fetchImpl(url, { signal: controller.signal, redirect: 'manual',
        credentials: 'omit', headers: { Accept: route === 'europe_pmc_search' ? 'application/json' : 'application/xml' } });
      if (controller.signal.aborted) {
        if (response.body) void response.body.cancel().catch(() => {});
        throw new RetrievalError('timeout');
      }
      attempt.http_status = response.status;
      if (response.status >= 300 && response.status < 400) throw new RetrievalError('redirect_refused');
      if (!response.ok) throw new RetrievalError('http_error');
      if (Number(response.headers.get('content-length')) > options.maxResponseBytes) throw new RetrievalError('response_too_large');
      if (!response.body?.getReader) throw new RetrievalError('unreadable_body');
      reader = response.body.getReader();
      const chunks = [];
      while (true) {
        const { done, value } = await reader.read();
        if (controller.signal.aborted) throw new RetrievalError('timeout');
        if (done) break;
        attempt.bytes += value.byteLength;
        if (attempt.bytes > options.maxResponseBytes) throw new RetrievalError('response_too_large');
        chunks.push(value);
      }
      const bytes = Buffer.concat(chunks);
      attempt.retrieved_at = new Date().toISOString();
      attempt.content_hash = sha256(bytes);
      try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
      catch { throw new RetrievalError('parse_error'); }
    })();
    const text = await Promise.race([operation, timeout]);
    attempt.outcome = 'retrieved';
    return { text, attempt };
  } catch (error) {
    attempt.outcome = error instanceof RetrievalError ? error.code : 'network_error';
    return { text: null, attempt };
  } finally {
    clearTimeout(timer);
    controller.abort();
    if (reader) void reader.cancel().catch(() => {});
    else if (response?.body) void response.body.cancel().catch(() => {});
  }
}

function parseXml(text) {
  // Ignore external DTDs; never expand document-defined entities.
  if (text.includes('<!ENTITY') || XMLValidator.validate(text) !== true) throw new RetrievalError('parse_error');
  return new XMLParser({ preserveOrder: true, ignoreAttributes: false, trimValues: false,
    parseTagValue: false, parseAttributeValue: false, processEntities: true }).parse(text);
}

const elementName = node => Object.keys(node).find(key => key !== ':@' && !key.startsWith('#') && !key.startsWith('?'));
const localName = name => name?.split(':').at(-1);
function children(nodes, name) { return (nodes || []).filter(node => localName(elementName(node)) === name); }
function content(node) { return node?.[elementName(node)] || []; }
function child(nodes, name) { return children(nodes, name)[0]; }
function textOf(nodes, { omitFootnoteRefs = false } = {}, depth = 0) {
  if (depth > 128) throw new RetrievalError('parse_error');
  return (nodes || []).map(node => {
    if (Object.hasOwn(node, '#text')) return String(node['#text']);
    const name = localName(elementName(node));
    // Only title extraction opts out of explicitly typed footnote references.
    if (omitFootnoteRefs && name === 'xref' && node[':@']?.['@_ref-type'] === 'fn') return '';
    const text = textOf(content(node), { omitFootnoteRefs }, depth + 1);
    return ['p', 'sec', 'title', 'table', 'tr', 'td', 'list-item', 'abstract'].includes(name) ? ` ${text} ` : text;
  }).join('');
}
// Tier eligibility is separate from extraction: these subtrees cannot establish
// prose, but existing extracted text is preserved in qualifying sources.
// Accept text (including short prose and list items) outside them without a
// vocabulary/length heuristic. XML structure cannot detect mislabeled prose,
// recover image text, or establish that a paper's extracted body is complete.
const nonProseElements = new Set(['title', 'subtitle', 'label', 'caption',
  'fig', 'fig-group', 'table', 'table-wrap', 'table-wrap-group', 'table-wrap-foot',
  'graphic', 'inline-graphic', 'media', 'supplementary-material', 'floats-group',
  'alt-text', 'long-desc', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
function hasProseText(nodes, depth = 0) {
  if (depth > 128) throw new RetrievalError('parse_error');
  return (nodes || []).some(node => {
    if (Object.hasOwn(node, '#text')) return Boolean(clean(node['#text']));
    if (nonProseElements.has(localName(elementName(node)))) return false;
    return hasProseText(content(node), depth + 1);
  });
}

function markupText(text, { requireProse = false } = {}) {
  if (!text) return '';
  if (!text.includes('<') && !/&(?:#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos);/i.test(text)) return clean(text);
  const nodes = parseXml(`<fragment>${text}</fragment>`);
  return requireProse && !hasProseText(nodes) ? '' : clean(textOf(nodes));
}

function walkXml(nodes, visit, depth = 0) {
  if (depth > 128) throw new RetrievalError('parse_error');
  for (const node of nodes || []) {
    visit(node, localName(elementName(node)));
    walkXml(content(node), visit, depth + 1);
  }
}

function extractionGaps(nodes) {
  const gaps = new Set();
  const figures = new Set();
  const tables = new Set();
  const references = [];
  walkXml(nodes, (node, name) => {
    const attributes = node[':@'] || {};
    if (name === 'fig') {
      figures.add(attributes['@_id']);
      gaps.add('figure_images_not_extracted');
    }
    if (['graphic', 'inline-graphic', 'media'].includes(name)) gaps.add('graphic_content_not_extracted');
    if (name === 'table-wrap') {
      tables.add(attributes['@_id']);
      let hasTable = false;
      walkXml(content(node), (_, childName) => { if (childName === 'table') hasTable = true; });
      if (!hasTable) gaps.add('table_data_not_extracted');
    }
    if (name === 'table') gaps.add('table_layout_not_preserved');
    if (name === 'math') gaps.add('math_layout_not_preserved');
    if (name === 'supplementary-material') gaps.add('supplementary_material_not_extracted');
    if (name === 'xref' && ['fig', 'table'].includes(attributes['@_ref-type'])) references.push(attributes);
  });
  for (const reference of references) {
    const kind = reference['@_ref-type'];
    const ids = clean(reference['@_rid']).split(' ');
    if (ids.some(id => !(kind === 'fig' ? figures : tables).has(id))) {
      gaps.add(kind === 'fig' ? 'referenced_figure_not_extracted' : 'referenced_table_not_extracted');
    }
  }
  return [...gaps];
}

function blockText(nodes, path, depth = 0) {
  if (depth > 128) throw new RetrievalError('parse_error');
  const blocks = [];
  const counts = new Map();
  for (const node of nodes || []) {
    const name = localName(elementName(node));
    if (!name) {
      const text = clean(node['#text']);
      if (text) blocks.push(`[${path}/text()]\n${text}`);
      continue;
    }
    const index = (counts.get(name) || 0) + 1;
    counts.set(name, index);
    const locator = `${path}/${name}[${index}]`;
    const id = clean(node[':@']?.['@_id']);
    const label = `[${locator}${id ? ` id=${id}` : ''}]`;
    if (['graphic', 'inline-graphic', 'media', 'supplementary-material'].includes(name)) continue;
    if (['title', 'label', 'p', 'disp-formula', 'tr'].includes(name)) {
      const text = name === 'tr'
        ? content(node).filter(cell => ['td', 'th'].includes(localName(elementName(cell))))
          .map(cell => clean(textOf(content(cell)))).join(' | ')
        : clean(textOf(content(node)));
      if (text) blocks.push(`${label}\n${name === 'title' ? '## ' : ''}${text}`);
    } else blocks.push(blockText(content(node), locator, depth + 1));
  }
  return blocks.filter(Boolean).join('\n\n');
}

function extractXml(xml) {
  const roots = parseXml(xml);
  const articles = [...children(roots, 'article'), ...children(content(child(roots, 'pmc-articleset')), 'article')];
  if (articles.length !== 1) {
    let serviceError = false;
    walkXml(roots, (_, name) => { if (name?.toLowerCase() === 'error') serviceError = true; });
    throw new RetrievalError(serviceError ? 'service_error' : articles.length ? 'ambiguous_article_response' : 'parse_error');
  }
  const article = articles[0];
  const front = content(child(content(article), 'front'));
  const metadata = content(child(front, 'article-meta'));
  const ids = children(metadata, 'article-id').map(node => ({
    type: node[':@']?.['@_pub-id-type'], value: clean(textOf(content(node))) }));
  const xmlDoi = ids.find(item => item.type === 'doi')?.value;
  const xmlPmcid = ids.find(item => ['pmc', 'pmcid'].includes(item.type))?.value;
  const title = clean(textOf(content(child(content(child(metadata, 'title-group')), 'article-title')),
    { omitFootnoteRefs: true }));
  const abstractNodes = children(metadata, 'abstract');
  const bodyNodes = content(child(content(article), 'body'));
  const floats = children(content(article), 'floats-group');
  const extractedNodes = [...abstractNodes, ...bodyNodes, ...floats];
  return { identity: { title, doi: doi(xmlDoi),
    pmcid: pmcid(xmlPmcid) || (xmlPmcid && /^\d+$/.test(xmlPmcid) ? `PMC${xmlPmcid}` : null) },
    abstract: blockText(abstractNodes, 'front/article-meta'),
    body: blockText(bodyNodes, 'body'), floats: blockText(floats, 'article'),
    has_abstract_prose: hasProseText(abstractNodes), has_body_prose: hasProseText(bodyNodes),
    extraction_gaps: extractionGaps(extractedNodes) };
}

function makeSource(basis, text, identity, url, retrievedAt, attempt = null) {
  const contentHash = sha256(text);
  return { source_id: sha256(`${basis}\n${url || 'catalog'}\n${contentHash}`), evidence_basis: basis,
    origin: attempt?.route === NCBI_ROUTE ? 'ncbi_eutils' : url ? 'europe_pmc' : 'catalog_stored', url, retrieved_at: retrievedAt,
    content_hash: contentHash, response_content_hash: attempt?.content_hash || null, text, identity };
}

/**
 * Returns {schema_version, evidence_basis, sources, attempts, gaps} without writes.
 * Sources carry {source_id, evidence_basis, text, identity:{verified,...}, url,
 * retrieved_at, content_hash}; content_hash is SHA-256 of UTF-8 source text.
 * attempts contains only actual fetch calls, including rejected identities.
 * Bounds apply per response/request; maxRequests caps total network requests.
 * NCBI request starts are spaced >=350ms across calls in this module/process.
 * The parent must coordinate other processes sharing the same IP address.
 * XML tiers require text outside headings and figure/table/media metadata.
 * Qualifying sources retain those textual blocks and report extraction gaps;
 * full_text indicates body prose was extracted, not lossless paper coverage.
 * Plain search abstracts have no structural metadata to distinguish captions.
 */
export async function collectEvidence(article, {
  fetchImpl = globalThis.fetch, timeoutMs = 15000, maxResponseBytes = 4 * 1024 * 1024,
  maxRequests = 3, maxCandidates = 3, maxTextChars = 500000,
} = {}) {
  if (!article || typeof article !== 'object' || Array.isArray(article)) throw new TypeError('Expected an article object');
  if (typeof fetchImpl !== 'function') throw new TypeError('Expected fetchImpl function');
  const options = { fetchImpl, timeoutMs: bound(timeoutMs, 15000, 60000, 'timeoutMs'),
    maxResponseBytes: bound(maxResponseBytes, 4 * 1024 * 1024, 16 * 1024 * 1024, 'maxResponseBytes') };
  maxRequests = bound(maxRequests, 3, 6, 'maxRequests');
  maxCandidates = bound(maxCandidates, 3, 10, 'maxCandidates');
  maxTextChars = bound(maxTextChars, 500000, 2000000, 'maxTextChars');
  const expected = requestedIdentity(article);
  const result = { schema_version: 1, evidence_basis: 'unavailable', sources: [], attempts: [], gaps: [] };
  const gap = value => { if (!result.gaps.includes(value)) result.gaps.push(value); };
  const addSource = (basis, text, identity, url, retrievedAt, attempt, extraction = []) => {
    if (!text) return;
    const source = makeSource(basis, text.slice(0, maxTextChars), identity, url, retrievedAt, attempt);
    source.truncated = text.length > maxTextChars;
    source.extraction_gaps = extraction;
    for (const item of extraction) gap(item);
    if (source.truncated) gap('source_text_truncated');
    if (!result.sources.some(existing => existing.source_id === source.source_id)) result.sources.push(source);
  };
  if (!expected.doi) gap('missing_doi');
  if (!expected.title) gap('missing_title');
  if (expected.conflicting_identifiers) gap('conflicting_catalog_identifiers');
  if (!expected.doi && !expected.pmcid) gap('no_supported_identifier');

  if (expected.title && !expected.conflicting_identifiers && (expected.doi || expected.pmcid)) {
    const url = new URL(`${API}/search`);
    url.search = new URLSearchParams({ query: expected.doi ? `DOI:"${expected.doi}"` : `PMCID:${expected.pmcid}`,
      format: 'json', resultType: 'core', pageSize: String(maxCandidates) }).toString();
    const search = await request(url.href, 'europe_pmc_search', options, result.attempts);
    if (search.text !== null) {
      let candidates = [];
      try {
        const json = JSON.parse(search.text);
        if (!Array.isArray(json?.resultList?.result)) throw new RetrievalError('parse_error');
        candidates = json.resultList.result.slice(0, maxCandidates);
        search.attempt.outcome = candidates.length ? 'no_identity_match' : 'no_results';
      } catch { search.attempt.outcome = 'parse_error'; }
      const triedPmcids = new Set();
      for (const candidate of candidates) {
        let actual;
        try {
          actual = { title: markupText(clean(candidate.title)), doi: doi(candidate.doi), pmcid: pmcid(candidate.pmcid),
            pmid: clean(candidate.pmid), year: clean(String(candidate.pubYear || '')) };
        } catch { gap('candidate_metadata_parse_error'); continue; }
        const identity = checkIdentity(expected, actual);
        search.attempt.identity_checks.push(identity);
        if (!identity.verified) { gap('identity_mismatch'); continue; }
        search.attempt.outcome = 'identity_verified';
        try {
          addSource('verified_abstract', markupText(clean(candidate.abstractText), { requireProse: true }), identity, url.href, search.attempt.retrieved_at, search.attempt);
        } catch { gap('abstract_parse_error'); }
        if (!actual.pmcid) { gap('no_pmc_full_text_identifier'); continue; }
        if (triedPmcids.has(actual.pmcid)) continue;
        if (result.attempts.length >= maxRequests) { gap('request_limit_reached'); break; }
        triedPmcids.add(actual.pmcid);
        const ncbiUrl = new URL(EFETCH);
        ncbiUrl.search = new URLSearchParams({ db: 'pmc', id: actual.pmcid.slice(3), retmode: 'xml',
          tool: 'behavioral_process_catalog' }).toString();
        for (const [route, sourceUrl] of [['europe_pmc_full_text_xml', `${API}/${actual.pmcid}/fullTextXML`],
          [NCBI_ROUTE, ncbiUrl.href]]) {
          if (result.attempts.length >= maxRequests) { gap('request_limit_reached'); break; }
          const full = await request(sourceUrl, route, options, result.attempts);
          if (full.text === null) continue;
          try {
            const xml = extractXml(full.text);
            // NCBI must return the verified PMCID as well as title and any known DOI.
            // Europe PMC may omit PMCID if DOI + title independently match.
            const requirePmcid = route === NCBI_ROUTE || xml.identity.pmcid || !(expected.doi || actual.doi);
            const xmlExpected = { title: expected.title, doi: expected.doi || actual.doi,
              pmcid: requirePmcid ? actual.pmcid : null };
            const xmlIdentity = checkIdentity(xmlExpected, xml.identity);
            full.attempt.identity_checks.push(xmlIdentity);
            if (!xmlIdentity.verified) { full.attempt.outcome = 'identity_mismatch'; gap('identity_mismatch'); continue; }
            for (const item of xml.extraction_gaps) gap(item);
            if (!xml.has_abstract_prose) gap('abstract_prose_unavailable');
            full.attempt.outcome = xml.has_body_prose ? 'full_text' : 'no_body_text';
            if (xml.has_body_prose) {
              addSource('full_text', [xml.abstract, xml.body, xml.floats].filter(Boolean).join('\n\n'), xmlIdentity,
                full.attempt.url, full.attempt.retrieved_at, full.attempt, xml.extraction_gaps);
              break;
            }
            if (xml.has_abstract_prose) {
              addSource('verified_abstract', xml.abstract, xmlIdentity, full.attempt.url, full.attempt.retrieved_at,
                full.attempt, xml.extraction_gaps);
            }
            gap('full_text_body_unavailable');
          } catch (error) {
            full.attempt.outcome = error instanceof RetrievalError ? error.code : 'parse_error';
          }
        }
        if (result.sources.some(source => source.evidence_basis === 'full_text')) break;
      }
    }
  }
  for (const attempt of result.attempts) {
    if (!['identity_verified', 'full_text'].includes(attempt.outcome)) gap(`${attempt.route}:${attempt.outcome}`);
  }
  const full = result.sources.some(source => source.evidence_basis === 'full_text');
  const abstract = result.sources.some(source => source.evidence_basis === 'verified_abstract');
  if (full) result.evidence_basis = 'full_text';
  else if (abstract) { result.evidence_basis = 'verified_abstract'; gap('full_text_unavailable'); }
  else {
    gap('verified_evidence_unavailable');
    const stored = clean(article.abstract);
    const text = stored || expected.title;
    if (text) {
      result.evidence_basis = stored ? 'stored_abstract' : 'title_only';
      addSource(result.evidence_basis, text, { verified: false, expected, matched: null,
        reason: stored ? 'catalog_stored_abstract_unverified' : 'catalog_title_only_unverified' }, null, null);
      gap(stored ? 'catalog_stored_abstract_unverified' : 'title_only_no_article_content');
    }
  }
  return result;
}
