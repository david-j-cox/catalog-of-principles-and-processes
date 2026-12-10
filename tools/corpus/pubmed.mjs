import { createHash } from 'node:crypto';
import { XMLParser, XMLValidator } from 'fast-xml-parser';

// NCBI guidance: https://www.ncbi.nlm.nih.gov/books/NBK25497/ (2026-09-13).
// Only PubMed record XML; no PMC, publisher, filesystem, or legacy-map access.
const API = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const clean = value => typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim() : '';
const titleKey = value => clean(value).normalize('NFKC').toLowerCase()
  .replace(/[\p{P}\p{S}]/gu, ' ').replace(/\s+/gu, ' ').trim();
const pmid = value => /^[1-9]\d{0,9}$/.test(clean(value)) ? clean(value) : null;
const pmcid = value => /^PMC[1-9]\d{0,9}$/i.test(clean(value)) ? clean(value).toUpperCase() : null;
function doi(value) {
  const text = clean(value).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');
  return text.length <= 2048 && /^10\.\d{4,9}\/[^\s"<>?#]+$/i.test(text) ? text.toLowerCase() : null;
}
const normalizers = { doi, pmid, pmcid };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

let queue = Promise.resolve();
let nextStart = 0;
function scheduleOwnRequest() {
  const ready = queue.then(async () => {
    while (performance.now() < nextStart) {
      await new Promise(resolve => setTimeout(resolve, Math.ceil(nextStart - performance.now())));
    }
    nextStart = performance.now() + 1000;
  });
  queue = ready.catch(() => {});
  return ready;
}

export function requestedIdentity(article) {
  const values = { doi: [], pmid: [], pmcid: [] };
  let invalid = false;
  const add = (kind, value) => {
    if (value === undefined || value === null || value === '') return;
    // Historical evidence/ids.json stores some PMIDs as JSON integers. A
    // positive safe integer has one exact decimal representation; admit that
    // representation without changing the original article/metadata or allowing
    // floats, unsafe numbers, numeric PMCIDs, or arbitrary string coercion.
    const input = kind === 'pmid' && typeof value === 'number'
      && Number.isSafeInteger(value) && value > 0 ? String(value) : value;
    const normalized = normalizers[kind](input);
    if (!normalized) invalid = true;
    else values[kind].push(normalized);
  };
  for (const metadata of [article, article.metadata]) {
    if (!object(metadata)) continue;
    for (const kind of Object.keys(values)) add(kind, metadata[kind]);
    // URLs are identifier leads only, never retrieval destinations.
    try {
      const url = new URL(metadata.url);
      if (!['https:', 'http:'].includes(url.protocol)) continue;
      const path = decodeURIComponent(url.pathname);
      if (['doi.org', 'dx.doi.org'].includes(url.hostname)) add('doi', path.slice(1));
      else if (url.hostname === 'pubmed.ncbi.nlm.nih.gov') add('pmid', path.replace(/^\/|\/$/g, ''));
      else if (['pmc.ncbi.nlm.nih.gov', 'www.ncbi.nlm.nih.gov'].includes(url.hostname)) {
        const match = path.match(/^\/(?:pmc\/)?articles\/([^/]+)\/?$/i);
        if (match) add('pmcid', match[1]);
        const pubmed = path.match(/^\/pubmed\/([^/]+)\/?$/i);
        if (pubmed) add('pmid', pubmed[1]);
      }
    } catch { /* A malformed/unrecognized URL provides no identity lead. */ }
  }
  return { title: clean(article.title), doi: values.doi[0] || null,
    pmid: values.pmid[0] || null, pmcid: values.pmcid[0] || null,
    invalid_identifiers: invalid,
    conflicting_identifiers: Object.values(values).some(items => new Set(items).size > 1) };
}

class RetrievalError extends Error {
  constructor(code) { super(code); this.code = code; }
}
function bound(value, fallback, maximum, name) {
  const result = value === undefined ? fallback : value;
  if (!Number.isSafeInteger(result) || result < 1 || result > maximum) throw new TypeError(`Invalid ${name}`);
  return result;
}

async function request(url, route, options, attempts) {
  // A rejected scheduler is not a fetch attempt. The parent hook replaces local
  // pacing and must serialize starts with ALL other users of the same NCBI IP.
  try { await options.scheduleRequest({ url, route }); }
  catch { return { text: null, attempt: null, error: 'scheduling_failed' }; }
  const attempt = { route, url, attempted_at: new Date().toISOString(), retrieved_at: null,
    outcome: 'pending', http_status: null, bytes: 0, content_hash: null, identity_checks: [] };
  const controller = new AbortController();
  let response;
  let reader;
  let timer;
  const digest = createHash('sha256');
  attempts.push(attempt);
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new RetrievalError('timeout'));
      }, options.timeoutMs);
    });
    const operation = (async () => {
      response = await options.fetchImpl(url, { signal: controller.signal, redirect: 'manual',
        credentials: 'omit', headers: { Accept: 'application/xml' } });
      if (controller.signal.aborted) {
        void response.body?.cancel().catch(() => {});
        throw new RetrievalError('timeout');
      }
      attempt.http_status = response.status;
      if (response.redirected || (response.url && response.url !== url)
        || (response.status >= 300 && response.status < 400)) throw new RetrievalError('redirect_refused');
      if (!response.ok) throw new RetrievalError('http_error');
      if (Number(response.headers.get('content-length')) > options.maxResponseBytes) throw new RetrievalError('response_too_large');
      if (!response.body?.getReader) throw new RetrievalError('unreadable_body');
      reader = response.body.getReader();
      const chunks = [];
      while (true) {
        const { done, value } = await reader.read();
        if (controller.signal.aborted) throw new RetrievalError('timeout');
        if (done) break;
        // Hash all observed bytes, including an over-limit chunk, without keeping
        // that chunk. A partial hash is explicitly distinct from a complete XML hash.
        attempt.bytes += value.byteLength;
        digest.update(value);
        if (attempt.bytes > options.maxResponseBytes) throw new RetrievalError('response_too_large');
        chunks.push(value);
      }
      const bytes = Buffer.concat(chunks);
      const length = response.headers.get('content-length');
      if (length !== null && !response.headers.get('content-encoding')
        && (!/^\d+$/.test(length) || Number(length) !== bytes.length)) throw new RetrievalError('truncated_response');
      attempt.content_hash = hash(bytes);
      attempt.retrieved_at = new Date().toISOString();
      try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
      catch { throw new RetrievalError('parse_error'); }
    })();
    const text = await Promise.race([operation, timeout]);
    attempt.outcome = 'retrieved';
    return { text, attempt };
  } catch (error) {
    attempt.outcome = controller.signal.aborted ? 'timeout'
      : error instanceof RetrievalError ? error.code : 'network_error';
    return { text: null, attempt };
  } finally {
    clearTimeout(timer);
    controller.abort();
    attempt.observed_content_hash = digest.digest('hex');
    if (reader) void reader.cancel().catch(() => {});
    else if (response?.body) void response.body.cancel().catch(() => {});
  }
}

const nameOf = node => Object.keys(node).find(key => key !== ':@' && !key.startsWith('#') && !key.startsWith('?'));
const content = node => node?.[nameOf(node)] || [];
const children = (nodes, name) => nodes.filter(node => nameOf(node) === name);
function one(nodes, name, required = false) {
  const matches = children(nodes, name);
  if (matches.length > 1 || (required && matches.length !== 1)) throw new RetrievalError('ambiguous_article_response');
  return matches[0];
}
function textOf(nodes, depth = 0) {
  if (depth > 64) throw new RetrievalError('parse_error');
  return nodes.map(node => Object.hasOwn(node, '#text') ? String(node['#text'])
    : Object.hasOwn(node, '#cdata') ? textOf(node['#cdata'], depth + 1)
      : textOf(content(node), depth + 1)).join('');
}
function parseXml(text, rootName) {
  // External PubMed DTD declarations are inert. Custom/internal entity declarations
  // and internal subsets are rejected before the parser sees them.
  if (/<!ENTITY\b/i.test(text) || /<!DOCTYPE[^>]*\[/i.test(text)
    || /&(?!(?:amp|lt|gt|quot|apos);)[A-Za-z_:][\w.:-]*;/.test(text)
    || XMLValidator.validate(text) !== true) throw new RetrievalError('parse_error');
  const roots = new XMLParser({ preserveOrder: true, ignoreAttributes: false,
    trimValues: false, parseTagValue: false, parseAttributeValue: false,
    // This option enables numeric references; restrict named entities to XML's five.
    processEntities: true, htmlEntities: { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" },
    cdataPropName: '#cdata' }).parse(text);
  const elements = roots.filter(node => nameOf(node));
  if (elements.length !== 1 || nameOf(elements[0]) !== rootName) throw new RetrievalError('parse_error');
  const inspect = (nodes, depth = 0) => {
    if (depth > 64) throw new RetrievalError('parse_error');
    for (const node of nodes) {
      if (nameOf(node)?.toLowerCase() === 'error' || nameOf(node) === 'ErrorList') throw new RetrievalError('service_error');
      inspect(content(node), depth + 1);
    }
  };
  inspect(roots);
  return content(elements[0]);
}

function searchPmid(xml) {
  const root = parseXml(xml, 'eSearchResult');
  const count = clean(textOf(content(one(root, 'Count', true))));
  if (!/^\d+$/.test(count)) throw new RetrievalError('parse_error');
  const ids = children(content(one(root, 'IdList', true)), 'Id').map(node => pmid(textOf(content(node))));
  if (count === '0' && ids.length === 0) throw new RetrievalError('no_results');
  if (Number(count) > 1) throw new RetrievalError('ambiguous_search_results');
  if (count !== '1' || ids.length !== 1 || !ids[0]) throw new RetrievalError('parse_error');
  return ids[0];
}

// Only narrative text and inline formatting can establish abstract prose.
// Titles, labels, captions, tables, math, references, and unknown subtrees cannot.
const proseElements = new Set(['b', 'i', 'u', 'sup', 'sub', 'em', 'strong', 'italic', 'bold', 'p', 'list', 'list-item']);
function proseText(nodes, depth = 0) {
  if (depth > 64) throw new RetrievalError('parse_error');
  return nodes.map(node => {
    if (Object.hasOwn(node, '#text')) return String(node['#text']);
    if (Object.hasOwn(node, '#cdata')) return textOf(node['#cdata']);
    const name = nameOf(node);
    if (!proseElements.has(name)) return ' ';
    const text = proseText(content(node), depth + 1);
    return ['p', 'list', 'list-item'].includes(name) ? ` ${text} ` : text;
  }).join('');
}

function extractRecord(xml, expected) {
  const root = parseXml(xml, 'PubmedArticleSet');
  if (root.filter(node => nameOf(node)).length !== 1) throw new RetrievalError('ambiguous_article_response');
  const paper = content(one(root, 'PubmedArticle', true));
  const citation = content(one(paper, 'MedlineCitation', true));
  const article = content(one(citation, 'Article', true));
  const data = content(one(paper, 'PubmedData'));
  const values = { doi: [], pmid: [], pmcid: [] };
  let invalid = false;
  const add = (kind, node) => {
    const value = normalizers[kind](textOf(content(node)));
    if (!value) invalid = true;
    else values[kind].push(value);
  };
  add('pmid', one(citation, 'PMID', true));
  for (const node of children(content(one(data, 'ArticleIdList')), 'ArticleId')) {
    const kind = { doi: 'doi', pubmed: 'pmid', pmc: 'pmcid' }[node[':@']?.['@_IdType']];
    if (kind) add(kind, node);
  }
  for (const node of children(article, 'ELocationID')) {
    if (node[':@']?.['@_EIdType'] === 'doi') {
      if (node[':@']?.['@_ValidYN'] === 'N') invalid = true;
      add('doi', node);
    }
  }
  const actual = { title: clean(textOf(content(one(article, 'ArticleTitle', true)))),
    doi: values.doi[0] || null, pmid: values.pmid[0] || null, pmcid: values.pmcid[0] || null,
    invalid_identifiers: invalid,
    conflicting_identifiers: Object.values(values).some(items => new Set(items).size > 1) };
  const checks = { title: Boolean(titleKey(expected.title)) && titleKey(expected.title) === titleKey(actual.title),
    doi: expected.doi ? expected.doi === actual.doi : null,
    pmid: expected.pmid ? expected.pmid === actual.pmid : null,
    pmcid: expected.pmcid ? expected.pmcid === actual.pmcid : null };
  const identity = { verified: checks.title && (checks.pmid === true || checks.doi === true)
    && !Object.values(checks).includes(false) && !invalid && !actual.conflicting_identifiers,
    expected, matched: actual, checks };
  const abstract = content(one(article, 'Abstract'));
  const blocks = children(abstract, 'AbstractText');
  const extractionGaps = new Set(['full_text_unavailable']);
  const inspect = nodes => {
    for (const node of nodes) {
      const name = nameOf(node);
      if (name && !proseElements.has(name)) extractionGaps.add('abstract_nonprose_content_not_extracted');
      else inspect(content(node));
    }
  };
  const text = blocks.map((node, index) => {
    inspect(content(node));
    const prose = clean(proseText(content(node)));
    if (!prose) { extractionGaps.add('abstract_block_without_prose'); return ''; }
    const label = clean(node[':@']?.['@_Label']);
    const locator = `PubmedArticleSet/PubmedArticle[1]/MedlineCitation/Article/Abstract/AbstractText[${index + 1}]`;
    return `[${locator}]\n${label ? `${label}: ` : ''}${prose}`;
  }).filter(Boolean).join('\n\n');
  return { identity, text, extraction_gaps: [...extractionGaps] };
}

/**
 * @typedef {Object} PubMedOptions
 * @property {typeof globalThis.fetch} [fetchImpl] Injectable fetch; no retries.
 * @property {number} [timeoutMs=15000] Per-request timeout, 1..60000 ms (includes body).
 * @property {number} [maxResponseBytes=4194304] Per-response bytes, 1..16777216.
 * @property {number} [maxRequests=2] Per-paper fetch attempts, 1..2.
 * @property {number} [maxTextChars=500000] Extracted text cap, 1..2000000; never slices evidence.
 * @property {(request: {url: string, route: string}) => Promise<void>} [scheduleRequest]
 * Parent pacing hook, called immediately before every fetch. Replaces the module's
 * >=350ms start spacing. Must coordinate all NCBI requests sharing the IP; hook
 * completion grants a start slot. No receipt is created until fetch is attempted.
 */
/**
 * Return the sources.mjs {schema_version,evidence_basis,sources,attempts,gaps} shape.
 * Only verified_abstract or unavailable; no scientific labels or stored fallbacks.
 * Accept string doi/pmid/pmcid on article or article.metadata, plus recognized URL
 * leads. Require the catalog title. All supplied identifiers must be consistent.
 * PMID uses EFetch directly; DOI-only uses exact DOI ESearch then one EFetch.
 * PMCID alone is insufficient. Multiple search hits fail closed. Only primary
 * MedlineCitation/Article/Abstract content is used; references and OtherAbstract
 * cannot supply identity or evidence. No full text is fetched or claimed.
 * Hashes cover exact received bytes and extracted UTF-8 text separately; failed
 * partial bodies have observed_content_hash only, never a complete content_hash.
 * Bounds exclude time waiting for the caller-owned scheduling hook. Default
 * pacing is shared within this module/process, not with other modules/processes.
 * @param {{title?: string, doi?: string, pmid?: string, pmcid?: string, url?: string,
 * metadata?: {doi?: string, pmid?: string, pmcid?: string, url?: string}}} article
 * @param {PubMedOptions} [options]
 */
export async function collectPubMedEvidence(article, options = {}) {
  if (!object(article)) throw new TypeError('Expected an article object');
  if (!object(options)) throw new TypeError('Expected an options object');
  const fetchImpl = options.fetchImpl === undefined ? globalThis.fetch : options.fetchImpl;
  const scheduleRequest = options.scheduleRequest === undefined ? scheduleOwnRequest : options.scheduleRequest;
  if (typeof fetchImpl !== 'function') throw new TypeError('Expected fetchImpl function');
  if (typeof scheduleRequest !== 'function') throw new TypeError('Expected scheduleRequest function');
  const settings = { fetchImpl, scheduleRequest,
    timeoutMs: bound(options.timeoutMs, 15000, 60000, 'timeoutMs'),
    maxResponseBytes: bound(options.maxResponseBytes, 4 * 1024 * 1024, 16 * 1024 * 1024, 'maxResponseBytes') };
  const maxRequests = bound(options.maxRequests, 2, 2, 'maxRequests');
  const maxTextChars = bound(options.maxTextChars, 500000, 2000000, 'maxTextChars');
  const result = { schema_version: 1, evidence_basis: 'unavailable', sources: [], attempts: [], gaps: [] };
  const gap = value => { if (!result.gaps.includes(value)) result.gaps.push(value); };
  const expected = requestedIdentity(article);
  if (!titleKey(expected.title)) gap('missing_title');
  if (expected.invalid_identifiers) gap('invalid_catalog_identifiers');
  if (expected.conflicting_identifiers) gap('conflicting_catalog_identifiers');
  if (!expected.pmid && !expected.doi) gap('no_supported_identifier');
  const fetchXml = async (endpoint, params, route) => {
    if (result.attempts.length >= maxRequests) { gap('request_limit_reached'); return null; }
    const url = new URL(endpoint, API);
    url.search = new URLSearchParams({ db: 'pubmed', retmode: 'xml', tool: 'behavioral_process_catalog', ...params }).toString();
    const retrieved = await request(url.href, route, settings, result.attempts);
    if (retrieved.error) gap(retrieved.error);
    return retrieved;
  };
  if (!result.gaps.length) {
    let selected = expected.pmid;
    if (!selected) {
      // PubMed's documented Article Identifier field includes publisher DOIs:
      // https://pubmed.ncbi.nlm.nih.gov/help/#article-identifier-aid
      const search = await fetchXml('esearch.fcgi', { term: `"${expected.doi}"[AID]`, retmax: '2' }, 'ncbi_eutils_pubmed_esearch');
      if (search?.text !== null && search?.text !== undefined) {
        try { selected = searchPmid(search.text); search.attempt.outcome = 'identifier_lead'; }
        catch (error) { search.attempt.outcome = error instanceof RetrievalError ? error.code : 'parse_error'; }
      }
    }
    if (selected) {
      const fetched = await fetchXml('efetch.fcgi', { id: selected }, 'ncbi_eutils_pubmed_efetch');
      if (fetched?.text !== null && fetched?.text !== undefined) {
        try {
          const record = extractRecord(fetched.text, { ...expected, pmid: selected });
          fetched.attempt.identity_checks.push(record.identity);
          if (!record.identity.verified) throw new RetrievalError('identity_mismatch');
          for (const item of record.extraction_gaps) gap(item);
          if (!record.text) throw new RetrievalError('abstract_prose_unavailable');
          if (record.text.length > maxTextChars) throw new RetrievalError('source_text_limit_exceeded');
          const basis = 'verified_abstract';
          const contentHash = hash(record.text);
          result.sources.push({ source_id: hash(`${basis}\n${fetched.attempt.url}\n${contentHash}`),
            evidence_basis: basis, origin: 'ncbi_eutils', url: fetched.attempt.url,
            retrieved_at: fetched.attempt.retrieved_at, content_hash: contentHash,
            response_content_hash: fetched.attempt.content_hash, text: record.text, identity: record.identity,
            truncated: false, extraction_gaps: record.extraction_gaps });
          result.evidence_basis = basis;
          fetched.attempt.outcome = basis;
        } catch (error) { fetched.attempt.outcome = error instanceof RetrievalError ? error.code : 'parse_error'; }
      }
    }
  }
  for (const attempt of result.attempts) {
    if (!['identifier_lead', 'verified_abstract'].includes(attempt.outcome)) gap(`${attempt.route}:${attempt.outcome}`);
  }
  if (!result.sources.length) gap('verified_evidence_unavailable');
  return result;
}

export { collectPubMedEvidence as collectEvidence };
