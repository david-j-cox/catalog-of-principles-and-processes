import { createServerClient, parseCookieHeader, serializeCookieHeader } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { handleCoding } from './coding.mjs';
import { handleValidation } from './validation.mjs';

const MAX_BODY_BYTES = 128 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EDITABLE_FIELDS = new Set([
  'title', 'authors', 'url', 'journal', 'year', 'volume', 'issue', 'pages',
  'abstract', 'process', 'processes', 'principles', 'static-equation',
  'static-equation-definitions', 'recursive-equation', 'recursive-equation-definitions',
]);
const COOKIE_NAMES = ['__Host-catalog-auth', 'catalog-auth'];
const CSP = [
  "default-src 'self'", "base-uri 'none'", "object-src 'none'", "frame-ancestors 'none'",
  "form-action 'self'", "script-src 'self' https://cdn.jsdelivr.net/npm/mathjax@3.2.2/es5/",
  "script-src-attr 'none'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com https://cdn.jsdelivr.net/npm/mathjax@3.2.2/es5/ data:",
  "img-src 'self' data: https:", "connect-src 'self'", "worker-src 'none'", "frame-src https:",
].join('; ');

class HttpError extends Error {
  constructor(status, code, message, headers = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

function fail(status, code, message, headers) {
  throw new HttpError(status, code, message, headers);
}

function configurationError() {
  fail(503, 'CONFIGURATION_ERROR', 'The authentication service is not configured safely.');
}

function isLoopback(hostname) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
}

function configuredOrigin(value, development) {
  if (typeof value !== 'string') configurationError();
  let url;
  try { url = new URL(value); } catch { configurationError(); }
  if (url.origin !== value || url.username || url.password || url.search || url.hash ||
      (url.protocol !== 'https:' && !(development && isLoopback(url.hostname) && url.protocol === 'http:')) ||
      (isLoopback(url.hostname) && !development)) configurationError();
  return url;
}

// Also used by the deployment preflight; no secret values appear in its errors.
export function validateConfiguration(env = {}, { rateLimiter } = {}) {
  const development = env.ENVIRONMENT === 'development';
  if (env.ENVIRONMENT && !['development', 'production'].includes(env.ENVIRONMENT)) configurationError();
  if (env.PRIVACY_READY !== undefined && !['true', 'false', ''].includes(env.PRIVACY_READY)) configurationError();
  if (env.ENABLE_CODING !== undefined && !['true', 'false', true, false, ''].includes(env.ENABLE_CODING)) configurationError();
  if (env.ENABLE_VALIDATION !== undefined && !['true', 'false', true, false, ''].includes(env.ENABLE_VALIDATION)) configurationError();
  if (env.ENABLE_GITHUB_AUTH !== undefined && !['true', 'false', true, false, ''].includes(env.ENABLE_GITHUB_AUTH)) {
    configurationError();
  }
  const githubEnabled = env.ENABLE_GITHUB_AUTH === 'true' || env.ENABLE_GITHUB_AUTH === true;
  if (env.ENABLE_GOOGLE_AUTH !== undefined && !['true', 'false', true, false, ''].includes(env.ENABLE_GOOGLE_AUTH)) configurationError();
  const googleEnabled = env.ENABLE_GOOGLE_AUTH === 'true' || env.ENABLE_GOOGLE_AUTH === true;
  const origin = env.APP_ORIGIN ? configuredOrigin(env.APP_ORIGIN, development).origin : null;
  if (env.READONLY_PREVIEW !== undefined && !['true', 'false', ''].includes(env.READONLY_PREVIEW)) configurationError();
  // Preview deployments cannot enable accounts, even if live bindings are added accidentally.
  if (env.READONLY_PREVIEW === 'true') {
    return { mode: 'readonly', authEnabled: false, githubEnabled: false, googleEnabled: false, origin, development };
  }
  const hasUrl = Boolean(env.SUPABASE_URL);
  const hasKey = Boolean(env.SUPABASE_PUBLISHABLE_KEY);
  if (!hasUrl && !hasKey) {
    if (githubEnabled || googleEnabled) configurationError();
    return { mode: 'readonly', authEnabled: false, githubEnabled: false, googleEnabled: false, origin, development };
  }
  if (!hasUrl || !hasKey || !origin) configurationError();
  const supabaseUrl = configuredOrigin(env.SUPABASE_URL, development).origin;
  // Accept only the modern public key. Legacy JWT keys could accidentally be service-role keys.
  if (typeof env.SUPABASE_PUBLISHABLE_KEY !== 'string' ||
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(env.SUPABASE_PUBLISHABLE_KEY)) configurationError();
  const limiter = env.AUTH_LIMITER || (development ? rateLimiter : null);
  if (!limiter || typeof limiter.limit !== 'function') configurationError();
  const localDevelopment = development && isLoopback(new URL(origin).hostname);
  if (!localDevelopment && env.PRIVACY_READY !== 'true') {
    return { mode: 'readonly', authEnabled: false, githubEnabled: false, googleEnabled: false, origin, development, privacyPending: true };
  }
  return { mode: 'live', authEnabled: true, githubEnabled, googleEnabled, origin, development, supabaseUrl, limiter };
}

function json(value, status = 200, headers = {}) {
  return new Response(JSON.stringify(value), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

function errorResponse(error) {
  if (error instanceof HttpError) {
    return json({ error: { code: error.code, message: error.message } }, error.status, error.headers);
  }
  return json({ error: { code: 'INTERNAL_ERROR', message: 'The request could not be completed.' } }, 500);
}

// Video needs byte-range responses (Safari and iOS will not play an MP4 without them).
// Static assets come back whole, so answer a single "bytes=start-end" range from the body.
async function byteRange(request, response) {
  if (response.status !== 200 || !(response.headers.get('Content-Type') || '').startsWith('video/')) return response;
  const headers = new Headers(response.headers);
  headers.set('Accept-Ranges', 'bytes');
  const range = request.headers.get('Range');
  if (!range) return new Response(response.body, { status: 200, headers });
  const bytes = new Uint8Array(await response.arrayBuffer());
  const size = bytes.length;
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  let start, end;
  if (match && (match[1] !== '' || match[2] !== '')) {
    if (match[1] === '') { const suffix = Number(match[2]); start = Math.max(0, size - suffix); end = size - 1; }
    else { start = Number(match[1]); end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1); }
  }
  if (start === undefined || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) {
    headers.set('Content-Range', `bytes */${size}`); headers.delete('Content-Length');
    return new Response(null, { status: 416, headers });
  }
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(end - start + 1));
  return new Response(bytes.slice(start, end + 1), { status: 206, headers });
}

// Images other sites may show: the email preview (webmail clients load it from their own
// origin) and the link-preview poster. Everything else stays same-origin.
const CROSS_ORIGIN_ASSETS = new Set(['/walkthrough-email.png', '/walkthrough-poster.jpg']);

function secureResponse(response, request, cookies = [], env = {}) {
  const headers = new Headers(response.headers);
  if (env.READONLY_PREVIEW === 'true') headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  headers.set('Content-Security-Policy', CSP);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  headers.set('Cross-Origin-Resource-Policy', CROSS_ORIGIN_ASSETS.has(new URL(request.url).pathname) ? 'cross-origin' : 'same-origin');
  if (new URL(request.url).protocol === 'https:') headers.set('Strict-Transport-Security', 'max-age=31536000');
  if (isApiPath(new URL(request.url).pathname) || cookies.length || response.status >= 400) {
    headers.set('Cache-Control', 'private, no-store');
    headers.set('CDN-Cache-Control', 'no-store');
    headers.set('Cloudflare-CDN-Cache-Control', 'no-store');
    headers.set('Pragma', 'no-cache');
    headers.set('Expires', '0');
    headers.append('Vary', 'Cookie');
    headers.delete('ETag');
    headers.delete('Last-Modified');
  } else if (headers.get('Content-Type')?.includes('text/html')) {
    headers.set('Cache-Control', 'no-cache');
  }
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(request.method === 'HEAD' ? null : response.body, { status: response.status, headers });
}

function isApiPath(path) {
  // Include case and encoded variants so a static SPA fallback never swallows an API request.
  let decoded;
  try { decoded = decodeURIComponent(path); } catch { return true; }
  return /^\/api(?:[\/\\]|$)/i.test(decoded);
}

function cookieBelongsTo(name, base) {
  return name === base || name === `${base}-code-verifier` ||
    (name.startsWith(`${base}.`) && /^\d+$/.test(name.slice(base.length + 1))) ||
    (name.startsWith(`${base}-code-verifier.`) && /^\d+$/.test(name.slice(base.length + 15)));
}

function isVerifierCookie(key) {
  return COOKIE_NAMES.some(base => cookieBelongsTo(key, base) && key.startsWith(`${base}-code-verifier`));
}

function createCookieStore(request, { deferSessionWrites = false } = {}) {
  const secure = new URL(request.url).protocol === 'https:';
  const name = secure ? COOKIE_NAMES[0] : COOKIE_NAMES[1];
  const values = new Map();
  const pending = new Map();
  let closed = false;
  let sessionCommitted = !deferSessionWrites;
  const header = request.headers.get('Cookie') || '';
  if (header.length > 32768) fail(431, 'HEADERS_TOO_LARGE', 'The cookie header is too large.');
  for (const { name: key, value } of parseCookieHeader(header)) {
    if (!COOKIE_NAMES.some(base => cookieBelongsTo(key, base))) continue;
    values.set(key, value);
  }
  function set(key, value, options = {}) {
    if (closed || !COOKIE_NAMES.some(base => cookieBelongsTo(key, base))) return;
    const removing = options.maxAge === 0 || (options.expires && new Date(options.expires).getTime() <= Date.now());
    if (removing) values.delete(key);
    else values.set(key, value);
    const maxAge = removing ? 0 : Math.min(Math.max(Number(options.maxAge) || 2592000, 1), 34560000);
    pending.set(key, serializeCookieHeader(key, removing ? '' : value, {
      path: '/', httpOnly: true, sameSite: 'lax', secure, maxAge: Math.floor(maxAge),
      ...(removing ? { expires: new Date(0) } : {}),
    }));
  }
  return {
    name,
    options: { name, path: '/', httpOnly: true, sameSite: 'lax', secure },
    getAll: () => [...values].filter(([key]) => cookieBelongsTo(key, name)).map(([key, value]) => ({ name: key, value })),
    setAll: cookies => { for (const cookie of cookies) set(cookie.name, cookie.value, cookie.options); },
    hasVerifier: () => [...values.keys()].some(key => key === `${name}-code-verifier` || key.startsWith(`${name}-code-verifier.`)),
    clear() {
      for (const key of new Set([...values.keys(), ...pending.keys(), ...COOKIE_NAMES,
        ...COOKIE_NAMES.map(base => `${base}-code-verifier`)])) set(key, '', { maxAge: 0 });
    },
    clearVerifier() {
      for (const key of new Set([...values.keys(), ...pending.keys()])) {
        if (isVerifierCookie(key)) set(key, '', { maxAge: 0 });
      }
    },
    commitSession() { if (!closed) sessionCommitted = true; },
    finish() {
      closed = true;
      // Failed OAuth exchanges must not overwrite or delete the browser's established session.
      return [...pending].filter(([key]) => sessionCommitted || isVerifierCookie(key)).map(([, value]) => value);
    },
  };
}

async function bounded(operation, milliseconds, controller, timeoutStatus = 504) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(operation),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller?.abort();
          reject(new HttpError(timeoutStatus, 'TIMEOUT', 'The request timed out. Please try again.'));
        }, milliseconds);
      }),
    ]);
  } finally { clearTimeout(timer); }
}

async function readJson(request, timeoutMs) {
  if (!/^application\/json(?:\s*;\s*charset\s*=\s*"?utf-8"?)?\s*$/i.test(request.headers.get('Content-Type') || '') ||
      (request.headers.get('Content-Encoding') && request.headers.get('Content-Encoding') !== 'identity')) {
    fail(415, 'JSON_REQUIRED', 'Send an application/json request body.');
  }
  const declared = request.headers.get('Content-Length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > MAX_BODY_BYTES)) {
    fail(413, 'BODY_TOO_LARGE', 'The request body exceeds 128 KB.');
  }
  if (!request.body) fail(400, 'INVALID_JSON', 'A JSON object is required.');
  const reader = request.body.getReader();
  try {
    const text = await bounded(async () => {
      const decoder = new TextDecoder('utf-8', { fatal: true });
      let result = '';
      let bytes = 0;
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > MAX_BODY_BYTES) fail(413, 'BODY_TOO_LARGE', 'The request body exceeds 128 KB.');
        result += decoder.decode(part.value, { stream: true });
      }
      return result + decoder.decode();
    }, timeoutMs, null, 408);
    const result = JSON.parse(text);
    if (!isObject(result)) fail(400, 'INVALID_JSON', 'A JSON object is required.');
    return result;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    fail(400, 'INVALID_JSON', 'A valid UTF-8 JSON object is required.');
  } finally {
    // Do not await a potentially uncooperative upload stream on the error path.
    reader.cancel().catch(() => {});
  }
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function fields(value, allowed) {
  if (!isObject(value) || Object.keys(value).some(key => !allowed.includes(key))) {
    fail(400, 'INVALID_INPUT', 'The request contains unsupported fields.');
  }
}

function string(value, maximum, { empty = false } = {}) {
  if (typeof value !== 'string' || value.length > maximum || (!empty && !value.trim()) || value.includes('\u0000')) {
    fail(400, 'INVALID_INPUT', 'A field has an invalid value.');
  }
  return value.trim();
}

function uuid(value) {
  if (typeof value !== 'string' || !UUID.test(value)) fail(400, 'INVALID_ID', 'A valid UUID is required.');
  return value.toLowerCase();
}

function email(value) {
  const result = string(value, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) fail(400, 'INVALID_EMAIL', 'Enter a valid email address.');
  return result;
}

function password(value) {
  // Supabase hashes with bcrypt, which ignores bytes after 72.
  if (typeof value !== 'string' || value.length < 8 || new TextEncoder().encode(value).length > 72 || value.includes('\u0000')) {
    fail(400, 'INVALID_PASSWORD', 'Use a password of 8 to 72 characters.');
  }
  return value;
}

function proposalInput(body) {
  fields(body, ['articleId', 'baseVersion', 'kind', 'patch', 'evidence', 'outcome', 'requestId']);
  if (!['edit', 'review', 'new'].includes(body.kind)) fail(400, 'INVALID_INPUT', 'Choose a valid proposal kind.');
  fields(body.patch, [...EDITABLE_FIELDS]);
  fields(body.evidence, ['basis', 'locator', 'source_url', 'rationale']);
  if (!['full_text', 'abstract', 'metadata', 'not_accessed'].includes(body.evidence.basis)) {
    fail(400, 'INVALID_INPUT', 'Choose a valid evidence basis.');
  }
  string(body.evidence.locator, 2000, { empty: true });
  string(body.evidence.rationale, 10000);
  {
    const source = string(body.evidence.source_url, 2048);
    let parsed;
    try { parsed = new URL(source); } catch { fail(400, 'INVALID_INPUT', 'The evidence URL is invalid.'); }
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) {
      fail(400, 'INVALID_INPUT', 'The evidence URL is invalid.');
    }
  }
  if (body.kind === 'new') {
    if (body.articleId !== null || body.baseVersion !== null) fail(400, 'INVALID_INPUT', 'New proposals require null articleId and baseVersion.');
  } else {
    uuid(body.articleId);
    if (!Number.isSafeInteger(body.baseVersion) || body.baseVersion < 1) fail(400, 'INVALID_INPUT', 'A positive baseVersion is required.');
  }
  if (body.kind === 'review') {
    if (!['agree', 'disagree', 'insufficient'].includes(body.outcome) || Object.keys(body.patch).length) {
      fail(400, 'INVALID_INPUT', 'Reviews require an outcome and an empty patch.');
    }
  } else if (body.outcome !== null || !Object.keys(body.patch).length) {
    fail(400, 'INVALID_INPUT', 'Edits and new entries require a patch and a null outcome.');
  }
  return {
    p_article_id: body.articleId === null ? null : uuid(body.articleId),
    p_base_version: body.baseVersion, p_kind: body.kind, p_patch: body.patch,
    p_evidence: body.evidence, p_outcome: body.outcome, p_request_id: uuid(body.requestId),
  };
}

function databaseError(error) {
  const code = typeof error?.code === 'string' ? error.code : '';
  if (['42501', 'PT403'].includes(code)) fail(403, code, 'You do not have permission to perform this action.');
  if (['28000', '28P01', 'PGRST301', 'PGRST302', 'PGRST303', 'PT401'].includes(code)) {
    fail(401, code, 'Sign in to continue.');
  }
  if (['23505', '23P01', '40001', '40P01', '55000', 'PT409'].includes(code)) {
    fail(409, code, 'This action conflicts with the current record or an earlier submission. Reload before trying again.');
  }
  if (['P0002', 'PT404'].includes(code)) fail(404, code, 'The requested record was not found.');
  if (code.startsWith('22') || ['23502', '23503', '23514', 'P0001', 'PT400', 'PT422'].includes(code)) {
    fail(code === 'PT422' ? 422 : 400, code, 'The submitted values did not pass validation.');
  }
  if (code === '57014') fail(504, code, 'The database request timed out. Please try again.');
  if (code === 'P0429') fail(429, code, 'The contribution limit has been reached. Please try again later.', { 'Retry-After': '3600' });
  if (code === 'PT429') fail(429, code, 'Too many requests. Try again shortly.', { 'Retry-After': '60' });
  fail(503, 'DATABASE_UNAVAILABLE', 'The catalog service is temporarily unavailable.');
}

function authError(error, credentialStatus = 400) {
  if (error?.status === 429) fail(429, 'RATE_LIMITED', 'Too many requests. Try again shortly.', { 'Retry-After': '60' });
  if (!error?.status || error.status >= 500 || error.name === 'AuthRetryableFetchError') {
    fail(503, 'AUTH_UNAVAILABLE', 'The authentication service is temporarily unavailable.');
  }
  fail(credentialStatus, 'AUTH_FAILED', 'Authentication failed. Request a new code or sign in again.');
}

// Public RPCs must project public data in SQL. This removes accidental identity metadata as defense in depth.
function publicData(value) {
  if (Array.isArray(value)) return value.map(publicData);
  if (!isObject(value)) return value;
  const forbidden = /(?:email|token|secret|password|user_metadata|app_metadata)/i;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !forbidden.test(key)).map(([key, item]) => [key, publicData(item)]));
}

// Human reviews for the catalog article page: pass through only known fields.
function articleReviews(value) {
  const count = item => Number.isSafeInteger(item) && item >= 0;
  const label = item => isObject(item) && typeof item.term === 'string' && typeof item.kind === 'string';
  const labels = list => Array.isArray(list) && list.length <= 300 && list.every(label);
  const terms = list => Array.isArray(list) && list.length <= 300 && list.every(item => typeof item === 'string');
  const review = item => isObject(item) && (item.reviewer === null || typeof item.reviewer === 'string') && (item.public_id === null || (typeof item.public_id === 'string' && UUID.test(item.public_id)))
    && /^\d{4}-\d{2}$/.test(item.month) && ['confirmed', 'changed', 'insufficient'].includes(item.outcome) && labels(item.labels) && terms(item.added) && terms(item.removed) && typeof item.agrees === 'boolean';
  const pass = item => isObject(item) && labels(item.labels);
  if (!isObject(value) || !count(value.count) || !count(value.reviewers) || !count(value.class_reviews) || typeof value.research_grade !== 'boolean'
    || !(value.agreed_labels === null || labels(value.agreed_labels)) || !isObject(value.ai) || Object.keys(value.ai).some(key => !['A', 'B'].includes(key)) || !Object.values(value.ai).every(pass)
    || !Array.isArray(value.reviews) || value.reviews.length > 500 || !value.reviews.every(review)) {
    fail(503, 'INVALID_CATALOG_RESPONSE', 'The catalog service returned an invalid response.');
  }
  const pick = list => list.map(({ term, kind }) => ({ term, kind }));
  return {
    count: value.count, reviewers: value.reviewers, class_reviews: value.class_reviews, research_grade: value.research_grade,
    agreed_labels: value.agreed_labels ? pick(value.agreed_labels) : null,
    ai: Object.fromEntries(Object.entries(value.ai).map(([key, item]) => [key, { labels: pick(item.labels), article_kind: item.article_kind ?? null }])),
    reviews: value.reviews.map(item => ({ reviewer: item.reviewer, public_id: item.public_id, month: item.month, outcome: item.outcome, labels: pick(item.labels), added: [...item.added], removed: [...item.removed], agrees: item.agrees })),
    hidden: value.hidden === true, reviewed_by_me: value.reviewed_by_me === true,
  };
}

// Contributor profile summaries: pass through only the known, counted fields.
function contributorProfile(value, own) {
  const count = item => Number.isSafeInteger(item) && item >= 0;
  const terms = list => Array.isArray(list) && list.length <= 10 && list.every(item => isObject(item) && typeof item.term === 'string' && count(item.count));
  const reviews = value?.reviews, accepted = value?.accepted;
  if (!isObject(value) || !isObject(reviews) || !['completed', 'confirmed', 'changed', 'insufficient', 'articles'].every(key => count(reviews[key]))
    || !count(value.research_grade) || !isObject(accepted) || !['corrections', 'terms', 'definitions'].every(key => count(accepted[key]))
    || !terms(value.top_processes) || !terms(value.top_principles) || !isObject(value.label_types) || !Object.values(value.label_types).every(count)
    || (value.first_review !== null && !/^\d{4}-\d{2}$/.test(value.first_review)) || typeof value.display_name !== 'string'
    || (value.public_id !== null && value.public_id !== undefined && !UUID.test(value.public_id))) {
    fail(503, 'INVALID_CATALOG_RESPONSE', 'The catalog service returned an invalid response.');
  }
  const pick = list => list.map(({ term, count: n }) => ({ term, count: n }));
  return {
    display_name: value.display_name, public_id: value.public_id ?? null, first_review: value.first_review ?? null,
    reviews: Object.fromEntries(['completed', 'confirmed', 'changed', 'insufficient', 'articles'].map(key => [key, reviews[key]])),
    research_grade: value.research_grade, label_types: { ...value.label_types },
    top_processes: pick(value.top_processes), top_principles: pick(value.top_principles),
    accepted: { corrections: accepted.corrections, terms: accepted.terms, definitions: accepted.definitions },
    ...(own ? { public_credit: value.public_credit === true } : {}),
  };
}

function oneRecord(value) {
  return Array.isArray(value) ? (value.length === 1 ? value[0] : null) : value;
}

// Citation lookup for contributed definitions: a DOI (Crossref) or ISBN (Open Library)
// returns bibliographic fields only. The definition itself is always typed by the person.
export async function lookupCitation(url, fetchImpl = globalThis.fetch) {
  const doi = url.searchParams.get('doi'), isbn = url.searchParams.get('isbn');
  if ((doi == null) === (isbn == null) || [...url.searchParams.keys()].length !== 1) fail(400, 'INVALID_INPUT', 'Enter a DOI or an ISBN.');
  const headers = { Accept: 'application/json', 'User-Agent': 'BehavioralProcessCatalog/1.0 (citation lookup)' };
  const get = async target => {
    const response = await fetchImpl(target, { headers, signal: AbortSignal.timeout(8000) }).catch(() => null);
    if (!response) fail(502, 'LOOKUP_FAILED', 'The citation service did not respond. Enter the details by hand.');
    if (response.status === 404) fail(404, 'NOT_FOUND', 'No record was found for that identifier.');
    if (!response.ok) fail(502, 'LOOKUP_FAILED', 'The citation service did not respond. Enter the details by hand.');
    const text = await response.text();
    if (text.length > 2_000_000) fail(502, 'LOOKUP_FAILED', 'The citation record was too large.');
    try { return JSON.parse(text); } catch { fail(502, 'LOOKUP_FAILED', 'The citation service returned an unreadable record.'); }
  };
  const clip = value => typeof value === 'string' ? value.replace(/<[^>]*>/g, '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600) : '';
  const join = names => names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')}, & ${names.at(-1)}`;
  if (doi != null) {
    const value = doi.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');
    if (!/^10\.\d{4,9}\/\S+$/.test(value) || value.length > 300) fail(400, 'INVALID_INPUT', 'A DOI looks like 10.1037/h0054367.');
    const record = (await get(`https://api.crossref.org/works/${encodeURIComponent(value)}`))?.message;
    if (!isObject(record)) fail(502, 'LOOKUP_FAILED', 'The citation service returned an unreadable record.');
    const initials = given => clip(given).split(/[\s-]+/).filter(Boolean).map(part => `${part[0].toUpperCase()}.`).join(' ');
    const authors = (Array.isArray(record.author) ? record.author : []).slice(0, 20).map(a => a.family ? `${clip(a.family)}${a.given ? `, ${initials(a.given)}` : ''}` : clip(a.name)).filter(Boolean);
    const year = [record.issued, record['published-print'], record['published-online'], record.created].map(d => d?.['date-parts']?.[0]?.[0]).find(Number.isInteger);
    const type = { 'journal-article': 'article', book: 'book', monograph: 'book', 'edited-book': 'book', 'book-chapter': 'chapter' }[record.type] || 'other';
    return { type, authors: join(authors), year: year ? String(year) : '', title: clip(record.title?.[0]), container: clip(record['container-title']?.[0]), publisher: clip(record.publisher),
      volume: clip(record.volume), issue: clip(record.issue), pages: clip(record.page), doi: value, isbn: '', url: `https://doi.org/${value}` };
  }
  const value = isbn.replace(/[\s-]/g, '').toUpperCase();
  if (!/^(\d{9}[\dX]|\d{13})$/.test(value)) fail(400, 'INVALID_INPUT', 'An ISBN has 10 or 13 digits.');
  const record = (await get(`https://openlibrary.org/api/books?bibkeys=ISBN:${value}&format=json&jscmd=data`))?.[`ISBN:${value}`];
  if (!isObject(record)) fail(404, 'NOT_FOUND', 'No record was found for that identifier.');
  const year = /\b(1[5-9]|20)\d{2}\b/.exec(clip(record.publish_date))?.[0] || '';
  return { type: 'book', authors: join((Array.isArray(record.authors) ? record.authors : []).slice(0, 20).map(a => clip(a.name)).filter(Boolean)), year, title: clip(record.title),
    container: '', publisher: clip(record.publishers?.[0]?.name), volume: '', issue: '', pages: '', doi: '', isbn: value, url: '' };
}

export function redirectTarget(url, env = {}) {
  const from = String(env.REDIRECT_FROM_HOSTS || '').split(',').map(host => host.trim().toLowerCase()).filter(Boolean);
  if (!from.length || !env.APP_ORIGIN) return null;
  const target = new URL(env.APP_ORIGIN);
  if (target.protocol !== 'https:' || !from.includes(url.hostname.toLowerCase()) || url.hostname.toLowerCase() === target.hostname) return null;
  return `${target.origin}${url.pathname}${url.search}`;
}

export function createWorker(dependencies = {}) {
  const timeoutMs = dependencies.timeoutMs ?? 15000;
  const bodyTimeoutMs = dependencies.bodyTimeoutMs ?? 5000;
  const upstreamTimeoutMs = dependencies.upstreamTimeoutMs ?? 8000;

  return {
    async fetch(request, env = {}) {
      let cookies;
      const controller = new AbortController();
      try {
        const url = new URL(request.url);
        // Old addresses listed in REDIRECT_FROM_HOSTS move permanently to APP_ORIGIN (same path and query).
        const moved = redirectTarget(url, env);
        if (moved) return new Response(null, { status: 301, headers: { Location: moved, 'Cache-Control': 'public, max-age=3600' } });
        if (!isApiPath(url.pathname)) {
          if (!['GET', 'HEAD'].includes(request.method)) fail(405, 'METHOD_NOT_ALLOWED', 'This method is not allowed.', { Allow: 'GET, HEAD' });
          if (!env.ASSETS?.fetch) fail(503, 'ASSETS_UNAVAILABLE', 'The catalog assets are unavailable.');
          const response = await bounded(() => env.ASSETS.fetch(request), timeoutMs, controller);
          return secureResponse(await byteRange(request, response), request, [], env);
        }
        const route = matchRoute(url.pathname);
        if (!route) fail(404, 'NOT_FOUND', 'API route not found.');
        if (!route.methods.includes(request.method)) fail(405, 'METHOD_NOT_ALLOWED', 'This method is not allowed.', { Allow: route.methods.join(', ') });
        const config = validateConfiguration(env, dependencies);
        // Do not serve authenticated APIs on preview aliases or an untrusted Host header.
        if (config.authEnabled && url.origin !== config.origin) fail(403, 'ORIGIN_MISMATCH', 'Use the configured application origin.');
        cookies = createCookieStore(request, { deferSessionWrites: route.name === 'callback' });
        const response = await bounded(() => handle(route, request, env, config, cookies, controller), timeoutMs, controller);
        return secureResponse(response, request, cookies.finish(), env);
      } catch (error) {
        return secureResponse(errorResponse(error), request, cookies?.finish() || [], env);
      } finally { controller.abort(); }
    },
  };

  async function handle(route, request, env, config, cookies, controller) {
    const { name, id } = route;
    const url = new URL(request.url);
    if (name === 'config') return json({ mode: config.mode, authEnabled: config.authEnabled, githubEnabled: config.githubEnabled, googleEnabled: config.googleEnabled,
      ...(env.ENABLE_CODING === undefined ? {} : { codingEnabled: config.authEnabled && (env.ENABLE_CODING === 'true' || env.ENABLE_CODING === true) }),
      ...(env.ENABLE_VALIDATION === undefined ? {} : { validationEnabled: config.authEnabled && (env.ENABLE_VALIDATION === 'true' || env.ENABLE_VALIDATION === true) }) });
    if (name === 'health') return json({ status: 'ok', mode: config.mode });
    if (config.mode === 'readonly') {
      if (name === 'logout' && config.origin) {
        if (request.headers.get('Origin') !== config.origin || url.origin !== config.origin) {
          fail(403, 'ORIGIN_MISMATCH', 'The request origin is not allowed.');
        }
        fields(await readJson(request, bodyTimeoutMs), []);
        cookies.clear();
        return json({ ok: true });
      }
      if (name === 'session') return json({ user: null });
      if (name === 'contributors') return json([]);
      if (name === 'contributor_profile') fail(404, 'NOT_FOUND', 'Contributor not found.');
      if (name === 'review_map' || name === 'article_ai' || name === 'article_reviews') return json({ available: false });
      if (name === 'accepted_definitions') return json([]);
      if (name === 'catalog' || name === 'article') return staticCatalog(name, id, env, url, controller);
      if (config.privacyPending) {
        fail(503, 'PRIVACY_NOT_READY', 'Account registration and contributions are unavailable until the privacy notice is finalized.');
      }
      fail(503, 'READ_ONLY', 'Contributions and authentication are unavailable in read-only mode.');
    }
    const mutation = ['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method);
    if (mutation && request.headers.get('Origin') !== config.origin) fail(403, 'ORIGIN_MISMATCH', 'The request origin is not allowed.');
    if (name.startsWith('coding_') || name.startsWith('validation_')) {
      if (name.startsWith('coding_') && env.ENABLE_CODING !== 'true' && env.ENABLE_CODING !== true) fail(404, 'CODING_DISABLED', 'Article coding is unavailable.');
      if (name.startsWith('validation_') && env.ENABLE_VALIDATION !== 'true' && env.ENABLE_VALIDATION !== true) fail(404, 'VALIDATION_DISABLED', 'Article validation is unavailable.');
      if ((request.headers.has('Origin') && request.headers.get('Origin') !== config.origin)
        || request.headers.get('Sec-Fetch-Site') === 'cross-site') fail(403, 'ORIGIN_MISMATCH', 'The request origin is not allowed.');
    }
    if (name === 'github' && !config.githubEnabled) fail(404, 'AUTH_DISABLED', 'GitHub sign-in is disabled.');
    if (name === 'google' && !config.googleEnabled) fail(404, 'AUTH_DISABLED', 'Google sign-in is disabled.');
    if (name === 'callback' && !config.githubEnabled && !config.googleEnabled) fail(404, 'AUTH_DISABLED', 'Provider sign-in is disabled.');
    if (name === 'github' || name === 'google') {
      const site = request.headers.get('Sec-Fetch-Site');
      let refererOrigin;
      try { refererOrigin = new URL(request.headers.get('Referer')).origin; } catch { /* Legacy clients need a same-origin Referer. */ }
      if (site !== 'same-origin' && (site || refererOrigin !== config.origin)) {
        fail(403, 'ORIGIN_MISMATCH', 'Start sign-in from this application.');
      }
    }
    const publicRead = ['catalog', 'article', 'article_reviews', 'contributors', 'contributor_profile', 'search', 'review_map', 'article_ai', 'accepted_definitions'].includes(name);
    if (!publicRead) await rateLimit(config, 'ip', request.headers.get('CF-Connecting-IP') || 'unknown', controller);
    const body = mutation ? await readJson(request, bodyTimeoutMs) : null;
    let server;
    async function client() {
      if (!server) {
        const factory = dependencies.createServerClient || createServerClient;
        server = factory(config.supabaseUrl, env.SUPABASE_PUBLISHABLE_KEY, {
          cookieOptions: cookies.options,
          cookies: { getAll: cookies.getAll, setAll: cookies.setAll },
          auth: { flowType: 'pkce', autoRefreshToken: false, detectSessionInUrl: false },
          global: { fetch: upstreamFetch(controller) },
        });
      }
      return server;
    }
    async function rpc(name, args, sdk = server) {
      if (controller.signal.aborted) fail(504, 'TIMEOUT', 'The request timed out. Please try again.');
      const { data, error } = await sdk.rpc(name, args);
      if (error) databaseError(error);
      return data;
    }
    async function identity(required = true) {
      const sdk = await client();
      const { data, error } = await sdk.auth.getUser();
      if (error) {
        if (error.name === 'AuthSessionMissingError' || ['session_not_found', 'refresh_token_not_found', 'refresh_token_already_used', 'bad_jwt'].includes(error.code) || [401, 403].includes(error.status)) {
          cookies.clear();
          if (!required) return null;
          fail(401, 'UNAUTHENTICATED', 'Sign in to continue.');
        }
        authError(error, 401);
      }
      if (!data?.user?.id) {
        if (!required) return null;
        fail(401, 'UNAUTHENTICATED', 'Sign in to continue.');
      }
      if (data.user.is_anonymous === true) {
        cookies.clear();
        if (!required) return null;
        fail(401, 'UNAUTHENTICATED', 'Sign in with email or GitHub to continue.');
      }
      const profile = oneRecord(await rpc('catalog_session_profile'));
      if (!profile || (profile.id && profile.id !== data.user.id)) {
        fail(403, 'PROFILE_UNAVAILABLE', 'An authorized catalog profile is required.');
      }
      // No role, name or credit is accepted from request input or Auth user_metadata.
      return {
        id: data.user.id, email: data.user.email || null,
        displayName: profile.displayName ?? profile.display_name ?? '',
        publicCredit: (profile.publicCredit ?? profile.public_credit) === true,
        role: profile.role,
      };
    }
    if (publicRead) {
      const query = name === 'search' ? string(url.searchParams.get('q'), 200) : null;
      const factory = dependencies.createClient || createClient;
      const anon = factory(config.supabaseUrl, env.SUPABASE_PUBLISHABLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: { fetch: upstreamFetch(controller) },
      });
      if (name === 'review_map') {
        // ai: articles with both AI passes (load once); reviewers: people who saved a review (poll).
        const part = url.searchParams.get('part');
        if (!['ai', 'reviewers', 'class', 'grade'].includes(part)) fail(400, 'INVALID_INPUT', 'Choose part=ai, reviewers, class or grade.');
        const value = await rpc({ ai: 'review_map_ai', class: 'review_map_class_reviews', grade: 'review_map_research_grade', reviewers: 'review_map_reviewers' }[part], undefined, anon);
        if (part !== 'reviewers' && (!Array.isArray(value) || value.some(item => typeof item !== 'string' || !UUID.test(item)))) fail(503, 'INVALID_CATALOG_RESPONSE', 'The catalog service returned an invalid response.');
        if (part === 'reviewers' && (!isObject(value) || Object.entries(value).some(([key, count]) => !UUID.test(key) || !Number.isSafeInteger(count) || count < 1))) fail(503, 'INVALID_CATALOG_RESPONSE', 'The catalog service returned an invalid response.');
        return json(value);
      }
      if (name === 'accepted_definitions') {
        const value = await rpc('accepted_definitions', undefined, anon);
        if (!Array.isArray(value) || !value.every(item => isObject(item) && typeof item.term === 'string' && typeof item.body === 'string' && isObject(item.citation))) fail(503, 'INVALID_CATALOG_RESPONSE', 'The catalog service returned an invalid response.');
        return json(value.map(({ id, term, form, body, page, citation, contributor, decided_at }) => ({ id, term, form, body, page: page ?? null, citation, contributor: contributor ?? null, decided_at })));
      }
      if (name === 'article_reviews') {
        const value = await rpc('article_reviews', { p_id: uuid(id) }, anon);
        if (value === null) fail(404, 'NOT_FOUND', 'Article not found.');
        return json(articleReviews(value));
      }
      if (name === 'contributor_profile') {
        const value = await rpc('contributor_profile', { p_id: uuid(id) }, anon);
        if (value === null) fail(404, 'NOT_FOUND', 'Contributor not found.');
        return json(contributorProfile(value, false));
      }
      if (name === 'article_ai') {
        const value = await rpc('article_ai_labels', { p_id: uuid(id) }, anon);
        const pass = entry => isObject(entry) && Array.isArray(entry.labels) && entry.labels.every(label => isObject(label) && typeof label.term === 'string' && typeof label.kind === 'string');
        if (value !== null && (!isObject(value) || Object.keys(value).some(key => !['A', 'B'].includes(key)) || !Object.values(value).every(pass))) fail(503, 'INVALID_CATALOG_RESPONSE', 'The catalog service returned an invalid response.');
        return json(value ? { A: value.A ? { labels: value.A.labels.map(({ term, kind }) => ({ term, kind })), article_kind: value.A.article_kind ?? null } : null, B: value.B ? { labels: value.B.labels.map(({ term, kind }) => ({ term, kind })), article_kind: value.B.article_kind ?? null } : null } : null);
      }
      const data = await rpc(name === 'catalog' ? 'catalog_index' : name === 'article' ? 'catalog_article' :
        name === 'search' ? 'catalog_search' : 'catalog_contributors',
        name === 'article' ? { p_id: uuid(id) } : name === 'search' ? { p_query: query } : undefined, anon);
      if (name === 'article') {
        const article = oneRecord(data);
        if (!article) fail(404, 'NOT_FOUND', 'Article not found.');
        return json(publicData(article));
      }
      if (!Array.isArray(data)) fail(503, 'INVALID_CATALOG_RESPONSE', 'The catalog service returned an invalid response.');
      if (name === 'search') {
        const ids = data.map(item => typeof item === 'string' ? item : item?.id);
        if (ids.some(id => typeof id !== 'string' || !UUID.test(id))) {
          fail(503, 'INVALID_CATALOG_RESPONSE', 'The catalog service returned an invalid response.');
        }
        return json(ids);
      }
      return json(publicData(data));
    }
    if (name === 'session') return json({ user: await identity(false) });
    if (name === 'email' || name === 'verify') {
      fields(body, name === 'email' ? ['email'] : ['email', 'token']);
      const address = email(body.email);
      await rateLimit(config, 'email', address, controller);
      const sdk = await client();
      if (name === 'email') {
        const { error } = await sdk.auth.signInWithOtp({ email: address, options: { shouldCreateUser: true } });
        if (error) {
          // Match the success response for account-specific rejections to avoid account enumeration.
          if (![400, 401, 403, 422].includes(error.status)) authError(error);
        }
        return json({ ok: true });
      }
      const token = string(body.token, 10);
      if (!/^\d{6,10}$/.test(token)) fail(400, 'INVALID_TOKEN', 'Enter the email verification code.');
      try {
        const { error } = await sdk.auth.verifyOtp({ email: address, token, type: 'email' });
        if (error) authError(error);
        return json({ user: await identity() });
      } catch (error) { cookies.clear(); throw error; }
    }
    if (name === 'password') {
      fields(body, ['email', 'password', 'create']);
      const address = email(body.email);
      const secret = password(body.password);
      if (typeof body.create !== 'boolean') fail(400, 'INVALID_INPUT', 'A field has an invalid value.');
      await rateLimit(config, 'email', address, controller);
      const sdk = await client();
      if (body.create) {
        const { data, error } = await sdk.auth.signUp({ email: address, password: secret });
        if (error) {
          if (error.code === 'weak_password') fail(400, 'WEAK_PASSWORD', 'Choose a longer or less common password.');
          if (error.code === 'user_already_exists') fail(409, 'ACCOUNT_EXISTS', 'An account already uses this email. Sign in instead.');
          authError(error);
        }
        // With email confirmation on, the provider returns no session (and hides existing accounts).
        if (!data?.session) return json({ user: null, confirmationRequired: true });
        return json({ user: await identity() });
      }
      const { error } = await sdk.auth.signInWithPassword({ email: address, password: secret });
      if (error) {
        if (error.code === 'email_not_confirmed') fail(403, 'EMAIL_NOT_CONFIRMED', 'Confirm your email address first, or sign in with an email code.');
        if (error.status === 400 || error.code === 'invalid_credentials') fail(400, 'INVALID_CREDENTIALS', 'Email or password is incorrect. If you have only signed in with email codes, your account has no password yet.');
        authError(error);
      }
      return json({ user: await identity() });
    }
    if (name === 'set_password') {
      fields(body, ['password']);
      const secret = password(body.password);
      await identity();
      const { error } = await server.auth.updateUser({ password: secret });
      if (error) {
        if (error.code === 'weak_password') fail(400, 'WEAK_PASSWORD', 'Choose a longer or less common password.');
        if (error.code === 'same_password') return json({ saved: true });
        authError(error);
      }
      return json({ saved: true });
    }
    if (name === 'github' || name === 'google') {
      const label = name === 'google' ? 'Google' : 'GitHub';
      // Only one fixed return destination is accepted: the review page.
      const next = url.searchParams.get('next') === 'validate'; // anything else is ignored
      const sdk = await client();
      const { data, error } = await sdk.auth.signInWithOAuth({
        provider: name, options: { redirectTo: `${config.origin}/api/auth/callback${next ? '?next=validate' : ''}`, skipBrowserRedirect: true },
      });
      if (error) authError(error);
      let redirect;
      try { redirect = new URL(data?.url); } catch { fail(503, 'AUTH_UNAVAILABLE', `${label} sign-in is unavailable.`); }
      if (redirect.origin !== config.supabaseUrl || redirect.pathname !== '/auth/v1/authorize') {
        fail(503, 'AUTH_UNAVAILABLE', `${label} sign-in is unavailable.`);
      }
      return new Response(null, { status: 303, headers: { Location: redirect.href } });
    }
    if (name === 'callback') {
      const codes = url.searchParams.getAll('code');
      if (url.searchParams.has('error') || codes.length !== 1 || !/^[A-Za-z0-9._~-]{1,2048}$/.test(codes[0]) || !cookies.hasVerifier()) {
        fail(400, 'AUTH_FAILED', 'Sign-in could not be verified. Start sign-in again.');
      }
      try {
        const sdk = await client();
        const { error } = await sdk.auth.exchangeCodeForSession(codes[0]);
        if (error) authError(error);
        await identity();
        cookies.commitSession();
        return new Response(null, { status: 303, headers: { Location: `${config.origin}/${url.searchParams.get('next') === 'validate' ? '?validate=1' : ''}` } });
      } finally { cookies.clearVerifier(); }
    }
    if (name === 'logout') {
      fields(body, []);
      try {
        const user = await identity(false);
        if (user) {
          const { error } = await server.auth.signOut({ scope: 'local' });
          if (error) authError(error);
        }
        return json({ ok: true });
      } finally { cookies.clear(); }
    }
    const user = await identity();
    await rateLimit(config, 'user', user.id, controller);
    if (name.startsWith('validation_')) {
      const result = await handleValidation({ name, url, body, rpc, fail, uuid, string, fields });
      return json(result.data, result.status);
    }
    if (name.startsWith('coding_')) {
      const result = await handleCoding({ name, url, body, rpc, fail, uuid, string, fields });
      return json(result.data, result.status);
    }
    if (name === 'article_reviews_mine') {
      const value = await rpc('article_reviews_for_me', { p_id: uuid(id) });
      if (value === null) fail(404, 'NOT_FOUND', 'Article not found.');
      return json(articleReviews(value));
    }
    if (name === 'my_profile') return json(contributorProfile(await rpc('my_contributor_profile'), true));
    if (name === 'proposals' && request.method === 'GET') return json(await rpc('my_proposals'));
    if (name === 'proposals') return json(await rpc('submit_proposal', proposalInput(body)), 201);
    if (name === 'moderation' || name === 'decision') {
      if (user.role !== 'moderator' && user.role !== 'admin') fail(403, 'FORBIDDEN', 'Moderator access is required.');
      if (name === 'moderation') return json(await rpc('moderation_queue'));
      fields(body, ['decision', 'note']);
      if (!['accept', 'reject'].includes(body.decision)) fail(400, 'INVALID_INPUT', 'Choose accept or reject.');
      return json(await rpc('decide_proposal', { p_id: uuid(id), p_decision: body.decision, p_note: string(body.note, 4000, { empty: true }) }));
    }
    if (name === 'term_proposals') {
      if (request.method === 'GET') return json(await rpc('my_term_proposals'));
      fields(body, ['term', 'kind', 'definition', 'rationale', 'similarTerms', 'taskId', 'requestId']);
      const term = string(body.term, 120), definition = string(body.definition, 2000), rationale = string(body.rationale, 3000);
      if (term.length < 2) fail(400, 'INVALID_TERM', 'Enter the proposed term.');
      if (!['process', 'principle', 'measure', 'phenomenon', 'model', 'apparatus'].includes(body.kind)) fail(400, 'INVALID_TERM', 'Choose a term type.');
      if (definition.length < 20) fail(400, 'INVALID_TERM', 'Define the term in at least 20 characters.');
      if (rationale.length < 30) fail(400, 'INVALID_TERM', 'Explain in at least 30 characters how it differs from existing terms.');
      if (!Array.isArray(body.similarTerms) || body.similarTerms.length > 10) fail(400, 'INVALID_TERM', 'List up to 10 similar existing terms.');
      const similar = body.similarTerms.map(value => string(value, 120));
      return json(await rpc('propose_term', { p_term: term, p_kind: body.kind, p_definition: definition, p_rationale: rationale,
        p_similar_terms: similar, p_task_id: body.taskId == null ? null : uuid(body.taskId), p_request_id: uuid(body.requestId) }), 201);
    }
    if (name === 'definition_dispute') {
      fields(body, ['subject', 'problem', 'suggested', 'taskId', 'requestId']);
      const subject = string(body.subject, 120), problem = string(body.problem, 3000);
      const suggested = body.suggested == null ? '' : string(body.suggested, 2000, { empty: true });
      if (problem.length < 20) fail(400, 'INVALID_DISPUTE', 'Describe the problem with this definition in at least 20 characters.');
      return json(await rpc('propose_definition_change', { p_subject: subject, p_problem: problem, p_suggested: suggested, p_task_id: body.taskId == null ? null : uuid(body.taskId), p_request_id: uuid(body.requestId) }), 201);
    }
    if (name === 'citation_lookup') return json(await lookupCitation(url, dependencies.fetch || globalThis.fetch));
    if (name === 'definitions') {
      fields(body, ['term', 'form', 'body', 'page', 'citation', 'requestId']);
      if (!['quote', 'paraphrase'].includes(body.form)) fail(400, 'INVALID_DEFINITION', 'Choose quotation or paraphrase.');
      const text = string(body.body, 1500), words = text.split(/\s+/).filter(Boolean).length;
      if (text.length < 20) fail(400, 'INVALID_DEFINITION', 'Enter the definition (at least 20 characters).');
      if (body.form === 'quote' && words > 50) fail(400, 'INVALID_DEFINITION', 'Quotations are limited to 50 words; paraphrase longer definitions.');
      if (body.form === 'paraphrase' && words > 150) fail(400, 'INVALID_DEFINITION', 'Paraphrases are limited to 150 words.');
      const page = body.page == null ? '' : string(body.page, 40, { empty: true });
      if (body.form === 'quote' && !page) fail(400, 'INVALID_DEFINITION', 'A quotation needs a page number.');
      if (!isObject(body.citation) || Object.values(body.citation).some(value => typeof value !== 'string' || value.length > 600)) fail(400, 'INVALID_DEFINITION', 'Enter the citation.');
      return json(await rpc('contribute_definition', { p_term: string(body.term, 500), p_form: body.form, p_body: text, p_page: page || null, p_citation: body.citation, p_request_id: uuid(body.requestId) }), 201);
    }
    if (name === 'my_definitions') return json(await rpc('my_contributed_definitions'));
    if (name === 'definition_review' || name === 'definition_decision') {
      if (user.role !== 'moderator' && user.role !== 'admin') fail(403, 'FORBIDDEN', 'Moderator access is required.');
      if (name === 'definition_review') {
        const status = url.searchParams.get('status') || 'pending';
        if (!['pending', 'accepted', 'declined'].includes(status)) fail(400, 'INVALID_INPUT', 'Unknown status.');
        return json(await rpc('contributed_definitions_review', { p_status: status }));
      }
      fields(body, ['decision', 'note']);
      if (!['accepted', 'declined'].includes(body.decision)) fail(400, 'INVALID_INPUT', 'Choose accept or decline.');
      return json(await rpc('decide_contributed_definition', { p_id: uuid(id), p_decision: body.decision, p_note: body.note == null ? null : string(body.note, 2000, { empty: true }) }));
    }
    if (name === 'term_review' || name === 'term_decision') {
      if (user.role !== 'moderator' && user.role !== 'admin') fail(403, 'FORBIDDEN', 'Moderator access is required to review term proposals.');
      if (name === 'term_review') {
        const status = url.searchParams.get('status') || 'pending';
        if (!['pending', 'accepted', 'declined'].includes(status)) fail(400, 'INVALID_INPUT', 'Unknown status.');
        return json(await rpc('term_proposals', { p_status: status }));
      }
      fields(body, ['decision', 'note']);
      if (!['accepted', 'declined'].includes(body.decision)) fail(400, 'INVALID_DECISION', 'Choose accept or decline.');
      const note = body.note == null ? '' : string(body.note, 1000, { empty: true });
      return json(await rpc('decide_term_proposal', { p_id: uuid(id), p_decision: body.decision, p_note: note }));
    }
    if (name === 'moderator_application') {
      if (request.method === 'GET') return json(await rpc('my_moderator_application'));
      fields(body, ['statement', 'requestId']);
      const statement = string(body.statement, 3000);
      if (statement.trim().length < 30) fail(400, 'INVALID_APPLICATION', 'Describe your relevant experience in at least 30 characters.');
      return json(await rpc('apply_to_moderate', { p_statement: statement, p_request_id: uuid(body.requestId) }));
    }
    if (['moderator_applications', 'moderator_decision', 'moderator_revoke'].includes(name)) {
      if (user.role !== 'admin') fail(403, 'FORBIDDEN', 'Only the operator can appoint or remove moderators.');
      if (name === 'moderator_applications') {
        const cursor = url.searchParams.get('after');
        return json(await rpc('moderator_applications', { p_after_id: cursor ? uuid(cursor) : null }));
      }
      fields(body, name === 'moderator_decision' ? ['decision', 'note'] : ['note']);
      const note = string(body.note, 1000);
      if (note.trim().length < 10) fail(400, 'INVALID_DECISION', 'Explain the decision in at least 10 characters.');
      if (name === 'moderator_revoke') return json(await rpc('revoke_catalog_moderator', { p_application_id: uuid(id), p_note: note }));
      if (!['approved', 'declined'].includes(body.decision)) fail(400, 'INVALID_DECISION', 'Choose appoint or decline.');
      return json(await rpc('decide_moderator_application', { p_application_id: uuid(id), p_decision: body.decision, p_note: note }));
    }
    if (name === 'profile') {
      fields(body, ['displayName', 'publicCredit']);
      if (typeof body.publicCredit !== 'boolean') fail(400, 'INVALID_INPUT', 'publicCredit must be a boolean.');
      await rpc('update_catalog_profile', {
        p_display_name: string(body.displayName, 100, { empty: !body.publicCredit }), p_public_credit: body.publicCredit,
      });
      return json({ user: await identity() });
    }
    fail(404, 'NOT_FOUND', 'API route not found.');
  }

  function upstreamFetch(controller) {
    return (input, init = {}) => {
      if (controller.signal.aborted) return Promise.reject(new HttpError(504, 'TIMEOUT', 'The request timed out. Please try again.'));
      const upstream = new AbortController();
      const signals = [controller.signal, init.signal, input instanceof Request ? input.signal : null].filter(Boolean);
      const listeners = signals.map(signal => {
        const abort = () => upstream.abort();
        if (signal.aborted) abort();
        else signal.addEventListener('abort', abort, { once: true });
        return [signal, abort];
      });
      // Keep cancellation connected until the whole handler finishes, including response-body reads.
      upstream.signal.addEventListener('abort', () => {
        for (const [signal, listener] of listeners) signal.removeEventListener('abort', listener);
      }, { once: true });
      return bounded(() => (dependencies.fetch || globalThis.fetch)(input, { ...init, signal: upstream.signal }), upstreamTimeoutMs, upstream);
    };
  }

  async function rateLimit(config, group, identity, controller) {
    if (controller.signal.aborted) fail(504, 'TIMEOUT', 'The request timed out. Please try again.');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity));
    const key = `catalog:${group}:${[...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')}`;
    let result;
    try { result = await bounded(() => config.limiter.limit({ key }), 1000, null); }
    catch { fail(503, 'RATE_LIMIT_UNAVAILABLE', 'The request cannot be processed safely right now.'); }
    if (result?.success === false) fail(429, 'RATE_LIMITED', 'Too many requests. Try again shortly.', { 'Retry-After': '60' });
    if (result?.success !== true) fail(503, 'RATE_LIMIT_UNAVAILABLE', 'The request cannot be processed safely right now.');
  }

  async function staticCatalog(name, id, env, url, controller) {
    const path = name === 'catalog' ? '/catalog-index.json' : `/articles/${uuid(id)}.json`;
    if (!env.ASSETS?.fetch) fail(503, 'ASSETS_UNAVAILABLE', 'The catalog assets are unavailable.');
    const response = await bounded(() => env.ASSETS.fetch(new Request(new URL(path, url.origin))), upstreamTimeoutMs, controller);
    if (response.status === 404 && name === 'article') fail(404, 'NOT_FOUND', 'Article not found.');
    if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json')) {
      fail(503, 'ASSETS_UNAVAILABLE', 'The catalog assets are unavailable.');
    }
    let data;
    try { data = await response.json(); } catch { fail(503, 'ASSETS_UNAVAILABLE', 'The catalog assets are unavailable.'); }
    if (name === 'catalog' ? !Array.isArray(data) : !isObject(data) || data.id !== id.toLowerCase()) {
      fail(503, 'ASSETS_UNAVAILABLE', 'The catalog assets are invalid.');
    }
    return json(publicData(data));
  }
}

function matchRoute(path) {
  const routes = {
    '/api/config': ['config', ['GET']], '/api/health': ['health', ['GET']],
    '/api/session': ['session', ['GET']], '/api/auth/email': ['email', ['POST']],
    '/api/auth/verify': ['verify', ['POST']], '/api/auth/password': ['password', ['POST']], '/api/auth/password/set': ['set_password', ['POST']], '/api/auth/github': ['github', ['GET']], '/api/auth/google': ['google', ['GET']],
    '/api/auth/callback': ['callback', ['GET']], '/api/auth/logout': ['logout', ['POST']],
    '/api/catalog': ['catalog', ['GET']], '/api/review-map': ['review_map', ['GET']], '/api/contributors': ['contributors', ['GET']], '/api/search': ['search', ['GET']],
    '/api/proposals': ['proposals', ['GET', 'POST']], '/api/moderation': ['moderation', ['GET']],
    '/api/profile': ['profile', ['PATCH']], '/api/profile/summary': ['my_profile', ['GET']],
    '/api/moderators/application': ['moderator_application', ['GET', 'POST']],
    '/api/moderators/applications': ['moderator_applications', ['GET']],
    '/api/definitions': ['definitions', ['POST']], '/api/definitions/accepted': ['accepted_definitions', ['GET']], '/api/definitions/mine': ['my_definitions', ['GET']],
    '/api/definitions/review': ['definition_review', ['GET']], '/api/citation': ['citation_lookup', ['GET']],
    '/api/terms/proposals': ['term_proposals', ['GET', 'POST']], '/api/terms/review': ['term_review', ['GET']], '/api/terms/disputes': ['definition_dispute', ['POST']],
    '/api/coding/tasks': ['coding_tasks', ['GET']], '/api/coding/task': ['coding_task', ['GET']],
    '/api/coding/baseline': ['coding_baseline', ['POST']], '/api/coding/reveal': ['coding_reveal', ['POST']],
    '/api/coding/assisted': ['coding_assisted', ['POST']],
    '/api/validation/next': ['validation_next', ['POST']], '/api/validation/task': ['validation_task', ['GET']],
    '/api/validation/assessment': ['validation_assessment', ['POST']], '/api/validation/stats': ['validation_stats', ['GET']],
    '/api/validation/decision': ['validation_decision', ['POST']],
  };
  if (Object.hasOwn(routes, path)) return { name: routes[path][0], methods: routes[path][1] };
  const contributor = /^\/api\/contributors\/([^/]+)$/.exec(path);
  if (contributor) return { name: 'contributor_profile', methods: ['GET'], id: contributor[1] };
  const articleReviewsMine = /^\/api\/articles\/([^/]+)\/reviews\/mine$/.exec(path);
  if (articleReviewsMine) return { name: 'article_reviews_mine', methods: ['GET'], id: articleReviewsMine[1] };
  const articleReviews = /^\/api\/articles\/([^/]+)\/reviews$/.exec(path);
  if (articleReviews) return { name: 'article_reviews', methods: ['GET'], id: articleReviews[1] };
  const articleAi = /^\/api\/articles\/([^/]+)\/ai$/.exec(path);
  if (articleAi) return { name: 'article_ai', methods: ['GET'], id: articleAi[1] };
  const article = /^\/api\/articles\/([^/]+)$/.exec(path);
  if (article) return { name: 'article', methods: ['GET'], id: article[1] };
  const decision = /^\/api\/proposals\/([^/]+)\/decision$/.exec(path);
  if (decision) return { name: 'decision', methods: ['POST'], id: decision[1] };
  const definitionAction = /^\/api\/definitions\/review\/([^/]+)\/decision$/.exec(path);
  if (definitionAction) return { name: 'definition_decision', methods: ['POST'], id: definitionAction[1] };
  const termAction = /^\/api\/terms\/review\/([^/]+)\/decision$/.exec(path);
  if (termAction) return { name: 'term_decision', methods: ['POST'], id: termAction[1] };
  const moderatorAction = /^\/api\/moderators\/applications\/([^/]+)\/(decision|revoke)$/.exec(path);
  if (moderatorAction) return { name: `moderator_${moderatorAction[2]}`, methods: ['POST'], id: moderatorAction[1] };
  return null;
}

export const fetch = (request, env, context) => defaultWorker.fetch(request, env, context);
const defaultWorker = createWorker();
export default { fetch };
