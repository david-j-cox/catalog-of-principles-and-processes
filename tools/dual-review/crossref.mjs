import { createHash } from 'node:crypto';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { requestedIdentity } from '../corpus/pubmed.mjs';

// Crossref member-deposited metadata, DOI singleton only. No search, publisher
// redirects, stored abstracts, generated summaries, or follow-up URLs are used.
// https://www.crossref.org/documentation/retrieve-metadata/rest-api/
const API = 'https://api.crossref.org/works/';
const hash = value => createHash('sha256').update(value).digest('hex');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const clean = value => typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim() : '';
const titleKey = value => clean(value).normalize('NFKC').toLowerCase();
class RetrievalError extends Error { constructor(code) { super(code); this.code = code; } }
function bound(value, fallback, maximum, name) {
  const n = value === undefined ? fallback : value;
  if (!Number.isSafeInteger(n) || n < 1 || n > maximum) throw new TypeError(`Invalid ${name}`);
  return n;
}
let queue = Promise.resolve(), nextStart = 0;
function scheduleOwnRequest() {
  const ready = queue.then(async () => {
    const wait = Math.max(0, nextStart - performance.now());
    if (wait) await new Promise(resolve => setTimeout(resolve, Math.ceil(wait)));
    nextStart = performance.now() + 1000;
  });
  queue = ready.catch(() => {});
  return ready;
}

const nameOf = node => Object.keys(node).find(key => key !== ':@' && !key.startsWith('#') && !key.startsWith('?'));
const localName = node => nameOf(node)?.split(':').at(-1);
const content = node => node[nameOf(node)] || [];
const inline = new Set(['italic', 'bold', 'underline', 'overline', 'monospace', 'sup', 'sub', 'sc', 'roman', 'sans-serif', 'styled-content', 'named-content', 'ext-link', 'uri', 'email', 'xref', 'break']);
const blocks = new Set(['abstract', 'sec', 'title', 'label', 'p', 'list', 'list-item', 'def-list', 'def-item', 'term', 'def', 'disp-quote']);

function abstractText(deposit) {
  if (typeof deposit !== 'string' || !deposit.trim()) throw new RetrievalError('abstract_prose_unavailable');
  // Reject DTDs, entities, PIs and comments instead of interpreting them. Permit
  // only XML predefined/numeric references; the parser never resolves a URL.
  if (/<!|<\?/u.test(deposit) || /&(?!(?:amp|lt|gt|quot|apos);|#\d+;|#x[\da-f]+;)[^\s<&;]+;/iu.test(deposit)) throw new RetrievalError('abstract_parse_error');
  // The API documents both plain strings and JATS snippets. An inert wrapper
  // retains all supplied sibling paragraphs/sections without inventing prose.
  const markup = `<crossref-deposit>${deposit}</crossref-deposit>`;
  if (XMLValidator.validate(markup) !== true) throw new RetrievalError('abstract_parse_error');
  let roots;
  try {
    roots = new XMLParser({ preserveOrder: true, ignoreAttributes: false,
      trimValues: false, parseTagValue: false, parseAttributeValue: false,
      processEntities: true, htmlEntities: { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" },
      cdataPropName: '#cdata' }).parse(markup);
  } catch { throw new RetrievalError('abstract_parse_error'); }
  const elements = roots.filter(node => nameOf(node));
  if (elements.length !== 1 || localName(elements[0]) !== 'crossref-deposit'
    || roots.some(node => Object.hasOwn(node, '#text') && clean(node['#text']))) throw new RetrievalError('abstract_parse_error');
  let narrative = '';
  const render = (nodes, heading = false, depth = 0) => {
    if (depth > 64) throw new RetrievalError('abstract_parse_error');
    return nodes.map(node => {
      if (Object.hasOwn(node, '#text')) {
        const value = String(node['#text']);
        if (!heading) narrative += value;
        return value;
      }
      const name = localName(node);
      // Unknown markup could contain omitted narrative, mathematics or tables.
      // Fail closed rather than claim a complete abstract after dropping it.
      if (!inline.has(name) && !blocks.has(name)) throw new RetrievalError('abstract_unsupported_markup');
      if (!heading && blocks.has(name)) narrative += ' ';
      const value = render(content(node), heading || name === 'title' || name === 'label', depth + 1);
      if (!heading && blocks.has(name)) narrative += ' ';
      return blocks.has(name) || name === 'break' ? `\n${value}\n` : value;
    }).join('');
  };
  const rendered = render(content(elements[0]));
  if (!clean(narrative)) throw new RetrievalError('abstract_prose_unavailable');
  return { text: rendered.split('\n').map(clean).filter(Boolean).join('\n\n'), narrative: clean(narrative) };
}

function parseSingletonJson(text) {
  // JSON.parse accepts duplicate keys with last-write-wins semantics. Reject
  // these before accepting an identifier or abstract from an ambiguous deposit.
  const containers = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '{' || ch === '[') {
      containers.push(ch === '{' ? new Set() : null);
      if (containers.length > 64) throw new RetrievalError('parse_error');
    } else if (ch === '}' || ch === ']') containers.pop();
    else if (ch === '"') {
      const start = i++;
      for (; i < text.length; i++) {
        if (text[i] === '\\') i++;
        else if (text[i] === '"') break;
      }
      let next = i + 1;
      while (/\s/u.test(text[next] || '') && next < text.length) next++;
      if (text[next] === ':') {
        let key;
        try { key = JSON.parse(text.slice(start, i + 1)); } catch { throw new RetrievalError('parse_error'); }
        const keys = containers.at(-1);
        if (!keys || keys.has(key)) throw new RetrievalError('parse_error');
        keys.add(key);
      }
    }
  }
  try { return JSON.parse(text); } catch { throw new RetrievalError('parse_error'); }
}

function extract(text, expected) {
  const envelope = parseSingletonJson(text);
  if (!object(envelope) || envelope.status !== 'ok' || envelope['message-type'] !== 'work'
    || !object(envelope.message)) throw new RetrievalError('invalid_singleton_response');
  const record = envelope.message;
  if (typeof record.DOI !== 'string' || !Array.isArray(record.title) || record.title.length !== 1
    || typeof record.title[0] !== 'string') throw new RetrievalError('invalid_singleton_response');
  const actual = requestedIdentity({ doi: record.DOI, title: record.title[0] });
  const checks = { doi: expected.doi === actual.doi,
    title: Boolean(titleKey(expected.title)) && titleKey(expected.title) === titleKey(actual.title) };
  const identity = { verified: checks.doi && checks.title && !actual.invalid_identifiers, expected, matched: actual, checks };
  if (!identity.verified) return { identity, text: null };
  const prose = abstractText(record.abstract);
  if (titleKey(prose.narrative) === titleKey(actual.title)) throw new RetrievalError('abstract_prose_unavailable');
  return { identity, text: `[Crossref/message/abstract]\n${prose.text}` };
}

/** Same evidence shape as the PubMed collector; one exact DOI request, no retry.
 * A supplied scheduler replaces process-local 1-second pacing. The acquisition
 * wrapper coordinates starts and stores immutable raw JSON separately.
 */
export async function collectCrossrefEvidence(article, options = {}) {
  if (!object(article) || !object(options)) throw new TypeError('Expected article/options objects');
  const fetchImpl = options.fetchImpl === undefined ? globalThis.fetch : options.fetchImpl;
  const scheduleRequest = options.scheduleRequest === undefined ? scheduleOwnRequest : options.scheduleRequest;
  if (typeof fetchImpl !== 'function' || typeof scheduleRequest !== 'function') throw new TypeError('Expected fetch/scheduler functions');
  const timeoutMs = bound(options.timeoutMs, 15000, 60000, 'timeoutMs');
  const maxResponseBytes = bound(options.maxResponseBytes, 4 * 1024 * 1024, 16 * 1024 * 1024, 'maxResponseBytes');
  const maxTextChars = bound(options.maxTextChars, 500000, 2000000, 'maxTextChars');
  const result = { schema_version: 1, evidence_basis: 'unavailable', sources: [], attempts: [], gaps: [] };
  const expected = requestedIdentity(article);
  if (!titleKey(expected.title)) result.gaps.push('missing_title');
  if (!expected.doi) result.gaps.push('no_supported_identifier');
  if (expected.invalid_identifiers) result.gaps.push('invalid_catalog_identifiers');
  if (expected.conflicting_identifiers) result.gaps.push('conflicting_catalog_identifiers');
  if (result.gaps.length) { result.gaps.push('verified_evidence_unavailable'); return result; }
  const url = API + encodeURIComponent(expected.doi), route = 'crossref_doi_singleton';
  try { await scheduleRequest({ url, route }); }
  catch { result.gaps.push('scheduling_failed', 'verified_evidence_unavailable'); return result; }
  const attempt = { route, url, attempted_at: new Date().toISOString(), retrieved_at: null,
    outcome: 'pending', http_status: null, bytes: 0, content_hash: null, identity_checks: [] };
  result.attempts.push(attempt);
  const controller = new AbortController(), digest = createHash('sha256');
  let timer, response, reader;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new RetrievalError('timeout')); }, timeoutMs);
    });
    const operation = (async () => {
      response = await fetchImpl(url, { signal: controller.signal, redirect: 'manual', credentials: 'omit',
        headers: { Accept: 'application/json', 'User-Agent': 'behavioral_process_catalog/dual-review' } });
      if (controller.signal.aborted) {
        void response.body?.cancel().catch(() => {});
        throw new RetrievalError('timeout');
      }
      attempt.http_status = response.status;
      if (response.redirected || (response.url && response.url !== url) || (response.status >= 300 && response.status < 400)) throw new RetrievalError('redirect_refused');
      if (!response.ok) throw new RetrievalError('http_error');
      if (Number(response.headers.get('content-length')) > maxResponseBytes) throw new RetrievalError('response_too_large');
      if (!response.body?.getReader) throw new RetrievalError('unreadable_body');
      reader = response.body.getReader();
      const chunks = [];
      while (true) {
        const { done, value } = await reader.read();
        if (controller.signal.aborted) throw new RetrievalError('timeout');
        if (done) break;
        attempt.bytes += value.byteLength; digest.update(value);
        if (attempt.bytes > maxResponseBytes) throw new RetrievalError('response_too_large');
        chunks.push(value);
      }
      const bytes = Buffer.concat(chunks), length = response.headers.get('content-length');
      if (length !== null && !response.headers.get('content-encoding') && (!/^\d+$/.test(length) || Number(length) !== bytes.length)) throw new RetrievalError('truncated_response');
      attempt.content_hash = hash(bytes); attempt.retrieved_at = new Date().toISOString();
      try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
      catch { throw new RetrievalError('parse_error'); }
    })();
    const record = extract(await Promise.race([operation, timeout]), expected);
    attempt.identity_checks.push(record.identity);
    if (!record.identity.verified) throw new RetrievalError('identity_mismatch');
    if (record.text.length > maxTextChars) throw new RetrievalError('source_text_limit_exceeded');
    const contentHash = hash(record.text);
    result.sources.push({ source_id: hash(`verified_abstract\n${url}\n${contentHash}`), evidence_basis: 'verified_abstract',
      origin: 'crossref', url, retrieved_at: attempt.retrieved_at, content_hash: contentHash,
      response_content_hash: attempt.content_hash, text: record.text, identity: record.identity,
      truncated: false, extraction_gaps: ['full_text_unavailable'] });
    result.evidence_basis = 'verified_abstract'; result.gaps.push('full_text_unavailable'); attempt.outcome = 'verified_abstract';
  } catch (error) {
    attempt.outcome = controller.signal.aborted ? 'timeout' : error instanceof RetrievalError ? error.code : 'network_error';
    result.gaps.push(`${route}:${attempt.outcome}`, 'verified_evidence_unavailable');
  } finally {
    clearTimeout(timer); controller.abort(); attempt.observed_content_hash = digest.digest('hex');
    if (reader) void reader.cancel().catch(() => {});
    else if (response?.body) void response.body.cancel().catch(() => {});
  }
  return result;
}
