import { createHash } from 'node:crypto';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { requestedIdentity } from '../corpus/pubmed.mjs';

// One primary XML request for an exact catalog/metadata PMCID; no search or
// secondary retrieval. E-Utilities is an approved PMC automated-content route:
// https://pmc.ncbi.nlm.nih.gov/tools/textmining/
// https://www.ncbi.nlm.nih.gov/books/NBK25499/
const API = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi';
const route = 'ncbi_eutils_pmc_efetch';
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
const local = node => nameOf(node)?.split(':').at(-1);
const content = node => node?.[nameOf(node)] || [];
const children = (nodes, name) => nodes.filter(node => local(node) === name);
function one(nodes, name, required = false) {
  const matches = children(nodes, name);
  if (matches.length > 1 || (required && matches.length !== 1)) throw new RetrievalError('ambiguous_primary_metadata');
  return matches[0];
}
function walk(nodes, visit, depth = 0) {
  if (depth > 64) throw new RetrievalError('parse_error');
  for (const node of nodes) { visit(node, local(node)); walk(content(node), visit, depth + 1); }
}

function stripKnownDoctype(xml) {
  if (/<!ENTITY\b/i.test(xml) || /<!DOCTYPE[^>]*\[/i.test(xml)) throw new RetrievalError('parse_error');
  const declarations = xml.match(/<!DOCTYPE[\s\S]*?>/gi) || [];
  if (declarations.length > 1 || (xml.match(/<!DOCTYPE\b/gi) || []).length !== declarations.length) throw new RetrievalError('parse_error');
  if (!declarations.length) return { xml, root: null };
  const declaration = declarations[0];
  const prefix = xml.slice(0, xml.indexOf(declaration)).replace(/<\?xml\s[\s\S]*?\?>|<!--[\s\S]*?-->/g, '').trim();
  // A declaration-looking string inside CDATA or article prose is not a
  // removable document declaration. Reject instead of altering source text.
  if (prefix) throw new RetrievalError('parse_error');
  const match = declaration.match(/^<!DOCTYPE\s+(article|pmc-articleset)\s+(?:PUBLIC\s+(["'])([^"'<>\[\]]+)\2\s+|SYSTEM\s+)(["'])([^"'<>\[\]]+)\4\s*>$/);
  if (!match) throw new RetrievalError('parse_error');
  const [, root, , publicId, , systemId] = match;
  let url;
  try { url = new URL(systemId); } catch { throw new RetrievalError('parse_error'); }
  const articleSet = root === 'pmc-articleset' && url.hostname === 'dtd.nlm.nih.gov'
    && /^\/ncbi\/pmc\/articleset\/nlm-articleset-\d+(?:\.\d+)*\.dtd$/.test(url.pathname)
    && (!publicId || /^-\/\/NLM\/\/DTD ARTICLE SET \d+(?:\.\d+)*\/\/EN$/.test(publicId));
  const jats = root === 'article' && ['jats.nlm.nih.gov', 'dtd.nlm.nih.gov'].includes(url.hostname)
    && /\/(?:JATS-archivearticle|archivearticle)[\w.-]*\.dtd$/.test(url.pathname)
    && (!publicId || /^-\/\/NLM\/\/DTD (?:JATS|Journal Archiving and Interchange)\b[^<>]*\/\/EN$/.test(publicId));
  if ((!articleSet && !jats) || !['http:', 'https:'].includes(url.protocol)
    || url.username || url.password || url.port || url.search || url.hash) throw new RetrievalError('parse_error');
  // The declaration is checked then REMOVED before validation/parsing. It cannot
  // supply entities, defaults, identity, network requests, or source instructions.
  return { xml: xml.replace(declaration, ''), root };
}

function parseXml(xml) {
  if (/^\s*error\b/i.test(xml)) throw new RetrievalError('service_error');
  const stripped = stripKnownDoctype(xml);
  const entityText = stripped.xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  const withoutEntities = entityText.replace(/&(?:amp|lt|gt|quot|apos);|&#(?:\d+|x[\da-fA-F]+);/g, reference => {
    if (!reference.startsWith('&#')) return '';
    const n = reference.startsWith('&#x') ? Number.parseInt(reference.slice(3, -1), 16) : Number(reference.slice(2, -1));
    if (![9, 10, 13].includes(n) && !(n >= 0x20 && n <= 0xd7ff)
      && !(n >= 0xe000 && n <= 0xfffd) && !(n >= 0x10000 && n <= 0x10ffff)) throw new RetrievalError('parse_error');
    return '';
  });
  if (withoutEntities.includes('&') || XMLValidator.validate(stripped.xml) !== true) throw new RetrievalError('parse_error');
  let nodes;
  try {
    nodes = new XMLParser({ preserveOrder: true, ignoreAttributes: false, trimValues: false,
      parseTagValue: false, parseAttributeValue: false, processEntities: true,
      htmlEntities: { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }, cdataPropName: '#cdata' }).parse(stripped.xml);
  } catch { throw new RetrievalError('parse_error'); }
  let articleCount = 0;
  walk(nodes, (_, name) => {
    if (name?.toLowerCase() === 'error' || name === 'ErrorList') throw new RetrievalError('service_error');
    if (name === 'article') articleCount++;
  });
  const roots = nodes.filter(node => nameOf(node));
  if (roots.length !== 1 || !['article', 'pmc-articleset'].includes(local(roots[0]))
    || (stripped.root && stripped.root !== local(roots[0]))) throw new RetrievalError('parse_error');
  const papers = local(roots[0]) === 'article' ? roots : content(roots[0]).filter(node => nameOf(node));
  if (articleCount !== 1 || papers.length !== 1 || local(papers[0]) !== 'article') throw new RetrievalError('ambiguous_article_response');
  return papers[0];
}

const omittedTextBranches = new Set(['graphic', 'inline-graphic', 'media', 'supplementary-material', 'script', 'style', 'ref-list', 'ref', 'sub-article', 'response']);
function renderedWalk(nodes, visit, depth = 0) {
  if (depth > 64) throw new RetrievalError('parse_error');
  for (const node of nodes) {
    const name = local(node); if (omittedTextBranches.has(name)) continue;
    visit(node, name); renderedWalk(content(node), visit, depth + 1);
  }
}
function textOf(nodes, { title = false } = {}, depth = 0) {
  if (depth > 64) throw new RetrievalError('parse_error');
  return nodes.map(node => {
    if (Object.hasOwn(node, '#text')) return String(node['#text']);
    if (Object.hasOwn(node, '#cdata')) return textOf(node['#cdata'], { title }, depth + 1);
    if (title && local(node) === 'xref' && node[':@']?.['@_ref-type'] === 'fn') return '';
    if (omittedTextBranches.has(local(node))) return ' ';
    const value = textOf(content(node), { title }, depth + 1);
    return ['p', 'sec', 'title', 'table', 'tr', 'td', 'th', 'list-item', 'abstract', 'break'].includes(local(node)) ? ` ${value} ` : value;
  }).join('');
}

const nonProse = new Set(['title', 'subtitle', 'label', 'caption', 'fig', 'fig-group',
  'table', 'table-wrap', 'table-wrap-group', 'table-wrap-foot', 'graphic', 'inline-graphic',
  'media', 'supplementary-material', 'floats-group', 'alt-text', 'long-desc', 'disp-formula',
  'inline-formula', 'math', 'tex-math', 'script', 'style', 'ref-list', 'ref', 'sub-article', 'response']);
function hasProse(nodes, depth = 0) {
  if (depth > 64) throw new RetrievalError('parse_error');
  return nodes.some(node => {
    if (Object.hasOwn(node, '#text')) return Boolean(clean(String(node['#text'])));
    if (Object.hasOwn(node, '#cdata')) return hasProse(node['#cdata'], depth + 1);
    return !nonProse.has(local(node)) && hasProse(content(node), depth + 1);
  });
}
function blocks(nodes, locator, depth = 0) {
  if (depth > 64) throw new RetrievalError('parse_error');
  const result = [], counts = new Map();
  for (const node of nodes) {
    const name = local(node);
    if (!name) {
      const text = clean(Object.hasOwn(node, '#cdata') ? textOf(node['#cdata']) : String(node['#text'] || ''));
      if (text) result.push(`[${locator}/text()]\n${text}`);
      continue;
    }
    const nth = (counts.get(name) || 0) + 1; counts.set(name, nth);
    const location = `${locator}/${name}[${nth}]`;
    if (omittedTextBranches.has(name)) continue;
    if (['p', 'title', 'subtitle', 'label', 'disp-formula', 'tr'].includes(name)) {
      const text = name === 'tr' ? content(node).filter(cell => ['td', 'th'].includes(local(cell))).map(cell => clean(textOf(content(cell)))).join(' | ')
        : clean(textOf(content(node)));
      if (text) result.push(`[${location}]\n${text}`);
    } else result.push(blocks(content(node), location, depth + 1));
  }
  return result.filter(Boolean).join('\n\n');
}

function extract(xml, expected) {
  const paper = parseXml(xml), article = content(paper);
  const front = content(one(article, 'front', true)), metadata = content(one(front, 'article-meta', true));
  const titleGroup = content(one(metadata, 'title-group', true));
  const actual = { title: clean(textOf(content(one(titleGroup, 'article-title', true)), { title: true })),
    doi: null, pmid: null, pmcid: null, invalid_identifiers: false, conflicting_identifiers: false };
  const values = { doi: [], pmid: [], pmcid: [] };
  for (const node of children(metadata, 'article-id')) {
    const kind = { doi: 'doi', pmid: 'pmid', pmc: 'pmcid', pmcid: 'pmcid' }[node[':@']?.['@_pub-id-type']];
    if (!kind) continue;
    const raw = clean(textOf(content(node))), value = kind === 'pmcid' && /^[1-9]\d{0,9}$/.test(raw) ? `PMC${raw}` : raw;
    const checked = requestedIdentity({ [kind]: value });
    if (!checked[kind] || checked.invalid_identifiers) actual.invalid_identifiers = true;
    else values[kind].push(checked[kind]);
  }
  for (const kind of Object.keys(values)) {
    actual[kind] = values[kind][0] || null;
    if (new Set(values[kind]).size > 1) actual.conflicting_identifiers = true;
  }
  const checks = { title: Boolean(titleKey(expected.title)) && titleKey(expected.title) === titleKey(actual.title),
    pmcid: expected.pmcid === actual.pmcid, doi: expected.doi ? expected.doi === actual.doi : null,
    pmid: expected.pmid ? expected.pmid === actual.pmid : null };
  const identity = { verified: checks.title && checks.pmcid && !Object.values(checks).includes(false)
    && !actual.invalid_identifiers && !actual.conflicting_identifiers, expected, matched: actual, checks, primary_identifier_values: values };
  if (!identity.verified) return { identity };
  const abstract = children(metadata, 'abstract'), body = content(one(article, 'body'));
  const back = content(one(article, 'back'));
  const floats = children(article, 'floats-group'), gaps = new Set(['structured_text_not_lossless_paper_coverage']);
  const fullBody = hasProse(body), figures = new Set(), tables = new Set(), appendices = new Map(), footnotes = new Map(), references = [];
  // Scan only material admitted by the renderer. Bibliographies and external
  // supplements cannot supply apparent figure/table/appendix/footnote targets.
  function coverage(nodes, depth = 0) {
   if (depth > 64) throw new RetrievalError('parse_error');
   for (const node of nodes) {
    const name = local(node);
    if (['ref-list', 'ref'].includes(name)) { gaps.add('reference_lists_not_extracted'); continue; }
    if (['script', 'style', 'sub-article', 'response'].includes(name)) { gaps.add('non_primary_content_not_extracted'); continue; }
    if (['fig', 'graphic', 'inline-graphic', 'media'].includes(name)) gaps.add('figure_images_not_extracted');
    if (['graphic', 'inline-graphic', 'media'].includes(name)) continue;
    if (name === 'fig') figures.add(node[':@']?.['@_id']);
    if (['app', 'fn'].includes(name)) {
      const id = node[':@']?.['@_id'], targets = name === 'app' ? appendices : footnotes;
      if (id) targets.set(id, (targets.get(id) || 0) + 1);
    }
    if (name === 'table-wrap') {
      tables.add(node[':@']?.['@_id']);
      let found = false; renderedWalk(content(node), (_, child) => { if (child === 'table') found = true; });
      if (!found) gaps.add('table_data_not_extracted');
    }
    if (['table', 'table-wrap'].includes(name)) gaps.add('table_layout_not_preserved');
    if (['math', 'tex-math', 'disp-formula', 'inline-formula'].includes(name)) gaps.add('math_layout_not_preserved');
    if (name === 'supplementary-material') { gaps.add('supplementary_material_not_extracted'); continue; }
    if (name === 'xref' && ['fig', 'table', 'app', 'fn'].includes(node[':@']?.['@_ref-type'])) references.push(node[':@']);
    coverage(content(node), depth + 1);
   }
  }
  coverage([...abstract, ...body, ...floats, ...(fullBody ? back : [])]);
  for (const ref of references) {
    const kind = ref['@_ref-type'];
    const names = { fig: 'figure', table: 'table', app: 'appendix', fn: 'footnote' };
    const targets = { fig: figures, table: tables, app: appendices, fn: footnotes }[kind];
    const ids = clean(ref['@_rid']).split(' ');
    if (ids.some(id => !targets.has(id))) gaps.add(`referenced_${names[kind]}_not_extracted`);
    if (['app', 'fn'].includes(kind) && ids.some(id => (targets.get(id) || 0) > 1)) gaps.add(`referenced_${names[kind]}_ambiguous`);
  }
  if (back.length && !fullBody) gaps.add('back_matter_not_extracted_without_body_prose');
  const abstractText = blocks(abstract, 'front/article-meta'), bodyText = blocks(body, 'body');
  if (fullBody) {
    let floatIndex = 0;
    const tail = article.filter(node => ['floats-group', 'back'].includes(local(node))).map(node =>
      blocks(content(node), local(node) === 'back' ? 'back' : `article/floats-group[${++floatIndex}]`));
    return { identity, basis: 'full_text', text: [abstractText, bodyText, ...tail].filter(Boolean).join('\n\n'), gaps: [...gaps] };
  }
  gaps.add('full_text_body_prose_unavailable');
  if (hasProse(abstract)) return { identity, basis: 'verified_abstract', text: abstractText, gaps: [...gaps] };
  return { identity, gaps: [...gaps, 'abstract_prose_unavailable'] };
}

/** One direct PMCID EFetch, no retries/search/stored fallbacks or text slicing.
 * Caller scheduling replaces local pacing and must coordinate other NCBI users.
 */
export async function collectPmcEvidence(article, options = {}) {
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
  if (!expected.pmcid) result.gaps.push('no_supported_identifier');
  if (expected.invalid_identifiers) result.gaps.push('invalid_catalog_identifiers');
  if (expected.conflicting_identifiers) result.gaps.push('conflicting_catalog_identifiers');
  if (result.gaps.length) { result.gaps.push('verified_evidence_unavailable'); return result; }
  const url = new URL(API);
  url.search = new URLSearchParams({ db: 'pmc', id: expected.pmcid.slice(3), retmode: 'xml', tool: 'behavioral_process_catalog' }).toString();
  try { await scheduleRequest({ url: url.href, route }); }
  catch { result.gaps.push('scheduling_failed', 'verified_evidence_unavailable'); return result; }
  const attempt = { route, url: url.href, attempted_at: new Date().toISOString(), retrieved_at: null,
    outcome: 'pending', http_status: null, bytes: 0, content_hash: null, identity_checks: [] };
  result.attempts.push(attempt);
  const controller = new AbortController(), digest = createHash('sha256');
  let timer, response, reader;
  try {
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new RetrievalError('timeout')); }, timeoutMs); });
    const operation = (async () => {
      response = await fetchImpl(url.href, { signal: controller.signal, redirect: 'manual', credentials: 'omit', headers: { Accept: 'application/xml' } });
      if (controller.signal.aborted) { void response.body?.cancel().catch(() => {}); throw new RetrievalError('timeout'); }
      attempt.http_status = response.status;
      if (response.redirected || (response.url && response.url !== url.href) || (response.status >= 300 && response.status < 400)) throw new RetrievalError('redirect_refused');
      if (!response.ok) throw new RetrievalError('http_error');
      if (Number(response.headers.get('content-length')) > maxResponseBytes) throw new RetrievalError('response_too_large');
      if (!response.body?.getReader) throw new RetrievalError('unreadable_body');
      reader = response.body.getReader(); const chunks = [];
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
      try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw new RetrievalError('parse_error'); }
    })();
    const record = extract(await Promise.race([operation, timeout]), expected);
    attempt.identity_checks.push(record.identity);
    if (!record.identity.verified) throw new RetrievalError('identity_mismatch');
    result.gaps.push(...record.gaps);
    if (!record.basis || !record.text?.trim()) throw new RetrievalError('primary_prose_unavailable');
    // Review packets expose source text, not structured receipt metadata. Carry
    // the extraction limits into that text so reviewers can qualify judgments.
    const text = `[PMC extraction coverage; metadata, not article prose]\n${record.gaps.join('\n')}\n\n${record.text}`;
    if (text.length > maxTextChars) throw new RetrievalError('source_text_limit_exceeded');
    const contentHash = hash(text);
    result.sources.push({ source_id: hash(`${record.basis}\n${url.href}\n${contentHash}`), evidence_basis: record.basis,
      origin: 'ncbi_eutils', url: url.href, retrieved_at: attempt.retrieved_at, content_hash: contentHash,
      response_content_hash: attempt.content_hash, text, identity: record.identity, truncated: false, extraction_gaps: record.gaps });
    result.evidence_basis = record.basis; attempt.outcome = record.basis;
  } catch (error) {
    attempt.outcome = controller.signal.aborted ? 'timeout' : error instanceof RetrievalError ? error.code : 'parse_error';
    // A failed fetch has no complete response hash; a parsed failure retains it.
    if (!(error instanceof RetrievalError) && attempt.content_hash === null) attempt.outcome = 'network_error';
    result.gaps.push(`${route}:${attempt.outcome}`, 'verified_evidence_unavailable');
  } finally {
    clearTimeout(timer); controller.abort(); attempt.observed_content_hash = digest.digest('hex');
    if (reader) void reader.cancel().catch(() => {}); else if (response?.body) void response.body.cancel().catch(() => {});
  }
  return result;
}
