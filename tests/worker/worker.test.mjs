import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorker, validateConfiguration } from '../../worker/index.mjs';

const ORIGIN = 'https://catalog.example';
const ID = '11111111-1111-4111-8111-111111111111';
const REQUEST_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const USER = { id: USER_ID, email: 'reader@example.com', user_metadata: { role: 'admin', displayName: 'Untrusted' } };
const PROFILE = { display_name: 'Reader', public_credit: false, role: 'contributor' };
const PROPOSAL = {
  articleId: ID, baseVersion: 3, kind: 'edit', patch: { title: 'Corrected title' },
  evidence: { basis: 'full_text', locator: 'p. 3', source_url: 'https://journal.example/article', rationale: 'The published title differs.' },
  outcome: null, requestId: REQUEST_ID,
};

function request(path, { method = 'GET', body, headers = {}, origin = ORIGIN, raw } = {}) {
  return new Request(`${origin}${path}`, {
    method,
    headers: {
      'CF-Connecting-IP': '192.0.2.8',
      ...(['POST', 'PATCH', 'DELETE', 'PUT'].includes(method) ? { Origin: origin, 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(raw !== undefined ? { body: raw, duplex: 'half' } : body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function harness(options = {}) {
  const calls = [];
  const configs = [];
  const limits = [];
  let profile = options.profile || { ...PROFILE };
  const user = Object.hasOwn(options, 'user') ? options.user : USER;
  const env = {
    ENVIRONMENT: 'production', APP_ORIGIN: ORIGIN, PRIVACY_READY: 'true',
    SUPABASE_URL: 'https://project.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_only',
    ENABLE_GITHUB_AUTH: 'false',
    AUTH_LIMITER: { async limit(value) { limits.push(value); return { success: true }; } },
    ...options.env,
  };
  const factory = kind => (url, key, config) => {
    configs.push({ kind, url, key, config });
    function record(name, args) { calls.push({ kind, name, args }); }
    function setCookies(value = 'private-access-and-refresh', extra = {}) {
      config.cookies.setAll([{ name: `${config.cookieOptions.name}.0`, value, options: { path: '/unsafe', domain: 'bad.example', httpOnly: false, sameSite: 'none', secure: false, ...extra } }]);
    }
    return {
      auth: {
        async getUser() {
          record('getUser');
          if (options.getUser) return options.getUser(config);
          if (options.refresh) setCookies();
          return { data: { user }, error: options.authError || null };
        },
        async signInWithOtp(args) {
          record('signInWithOtp', args);
          config.cookies.setAll([{ name: `${config.cookieOptions.name}-code-verifier`, value: 'verifier', options: {} }]);
          return { data: { access_token: 'do-not-return' }, error: options.emailError || null };
        },
        async verifyOtp(args) {
          record('verifyOtp', args);
          setCookies();
          return { data: { session: { access_token: 'do-not-return', refresh_token: 'do-not-return' } }, error: options.verifyError || null };
        },
        async signInWithPassword(args) {
          record('signInWithPassword', args);
          if (!options.passwordError) setCookies();
          return { data: options.passwordError ? {} : { session: { access_token: 'do-not-return' } }, error: options.passwordError || null };
        },
        async signUp(args) {
          record('signUp', args);
          if (options.signUpNoSession) return { data: { user: { id: 'hidden' }, session: null }, error: null };
          setCookies();
          return { data: { session: { access_token: 'do-not-return' } }, error: options.signUpError || null };
        },
        async updateUser(args) { record('updateUser', args); return { data: {}, error: options.updateError || null }; },
        async signInWithOAuth(args) {
          record('signInWithOAuth', args);
          config.cookies.setAll([{ name: `${config.cookieOptions.name}-code-verifier`, value: 'verifier', options: {} }]);
          return { data: { url: options.oauthUrl || `${env.SUPABASE_URL}/auth/v1/authorize?provider=github&code_challenge=challenge` }, error: null };
        },
        async exchangeCodeForSession(args) {
          record('exchangeCodeForSession', args);
          setCookies();
          return { data: { session: { provider_token: 'private-provider-token' } }, error: options.exchangeError || null };
        },
        async signOut(args) { record('signOut', args); return { error: options.logoutError || null }; },
      },
      async rpc(name, args) {
        record(name, args);
        if (options.rpc) {
          const result = await options.rpc(name, args, kind);
          if (result !== undefined) return result;
        }
        if (name === 'catalog_session_profile') return { data: profile, error: null };
        if (name === 'update_catalog_profile') {
          profile = { ...profile, display_name: args.p_display_name, public_credit: args.p_public_credit };
          return { data: profile, error: null };
        }
        if (name === 'catalog_article') return { data: { id: ID, title: 'An article', version: 3 }, error: null };
        if (name === 'submit_proposal') return { data: { id: REQUEST_ID, status: 'pending' }, error: null };
        if (name === 'decide_proposal') return { data: { id: REQUEST_ID, status: 'accepted' }, error: null };
        return { data: [], error: null };
      },
    };
  };
  const worker = createWorker({ createServerClient: factory('server'), createClient: factory('anon'), ...options.dependencies });
  return { worker, env, calls, configs, limits, fetch: req => worker.fetch(req, env) };
}

test('moderator applications preserve verified ownership and operator-only role management', async () => {
  const statement = 'I have experience reading scientific sources and reviewing behavioral research.';
  const applicant = harness();
  assert.equal((await applicant.fetch(request('/api/moderators/application'))).status, 200);
  assert.equal((await applicant.fetch(request('/api/moderators/application', { method: 'POST', body: { statement, requestId: REQUEST_ID } }))).status, 200);
  assert.deepEqual(applicant.calls.find(call => call.name === 'apply_to_moderate').args, { p_statement: statement, p_request_id: REQUEST_ID });
  assert.ok(!applicant.calls.find(call => call.name === 'apply_to_moderate').args.p_user_id);
  await expectError(await applicant.fetch(request('/api/moderators/application', { method: 'POST', body: { statement, requestId: REQUEST_ID, role: 'admin' } })), 400);
  await expectError(await applicant.fetch(request('/api/moderators/application', { method: 'POST', body: { statement: 'short', requestId: REQUEST_ID } })), 400);
  for (const role of ['contributor', 'moderator']) {
    const app = harness({ profile: { ...PROFILE, role } });
    await expectError(await app.fetch(request('/api/moderators/applications')), 403, 'FORBIDDEN');
    await expectError(await app.fetch(request(`/api/moderators/applications/${ID}/decision`, { method: 'POST', body: { decision: 'approved', note: 'Source-based experience checked.' } })), 403, 'FORBIDDEN');
    await expectError(await app.fetch(request(`/api/moderators/applications/${ID}/revoke`, { method: 'POST', body: { note: 'Access removed after review.' } })), 403, 'FORBIDDEN');
    assert.ok(!app.calls.some(call => ['moderator_applications', 'decide_moderator_application', 'revoke_catalog_moderator'].includes(call.name)));
  }
  const operator = harness({ profile: { ...PROFILE, role: 'admin' } });
  assert.equal((await operator.fetch(request('/api/moderators/applications?after=' + ID))).status, 200);
  assert.deepEqual(operator.calls.find(call => call.name === 'moderator_applications').args, { p_after_id: ID });
  assert.equal((await operator.fetch(request(`/api/moderators/applications/${ID}/decision`, { method: 'POST', body: { decision: 'approved', note: 'Source-based experience checked.' } }))).status, 200);
  assert.equal((await operator.fetch(request(`/api/moderators/applications/${ID}/revoke`, { method: 'POST', body: { note: 'Access removed after review.' } }))).status, 200);
  await expectError(await operator.fetch(request(`/api/moderators/applications/${ID}/decision`, { method: 'POST', body: { decision: 'approved', note: 'Valid rationale.', userId: USER_ID } })), 400);
  await expectError(await operator.fetch(request(`/api/moderators/applications/${ID}/decision`, { method: 'POST', body: { decision: 'approved', note: 'Valid rationale.' }, headers: { Origin: 'https://other.example' } })), 403, 'ORIGIN_MISMATCH');
  await expectError(await harness({ user: null }).fetch(request('/api/moderators/application')), 401);
  for (const path of ['/api/moderators/application', '/api/moderators/applications']) {
    await expectError(await harness({ env: { READONLY_PREVIEW: 'true' } }).fetch(request(path)), 503, 'READ_ONLY');
  }
});

test('validation remains separately gated and private routes use verified account RPCs', async () => {
  for (const [env, status, code] of [
    [{}, 404, 'VALIDATION_DISABLED'], [{ ENABLE_VALIDATION: 'false' }, 404, 'VALIDATION_DISABLED'],
    [{ ENABLE_VALIDATION: 'true', PRIVACY_READY: 'false' }, 503, 'PRIVACY_NOT_READY'],
    [{ ENABLE_VALIDATION: 'true', READONLY_PREVIEW: 'true' }, 503, 'READ_ONLY'],
    [{ ENABLE_VALIDATION: 'yes' }, 503, 'CONFIGURATION_ERROR'],
  ]) {
    const app = harness({ env });
    await expectError(await app.fetch(request('/api/validation/stats')), status, code);
    await expectError(await app.fetch(request('/api/validation/decision', { method: 'POST', body: {} })), status, code);
    assert.deepEqual(app.calls, []);
  }
  const totals = { completed: 2, confirmed: 1, changed: 1, insufficient: 0, articles: 2 };
  const app = harness({ env: { ENABLE_VALIDATION: 'true' }, rpc: async name =>
    name === 'validation_stats' ? { data: totals, error: null } : name === 'claim_validation_task' ? { data: null, error: null } : undefined });
  assert.equal((await (await app.fetch(request('/api/config'))).json()).validationEnabled, true);
  assert.deepEqual(await (await app.fetch(request('/api/validation/stats'))).json(), totals);
  assert.deepEqual(await (await app.fetch(request('/api/validation/next', { method: 'POST', body: {} }))).json(), { task: null });
  assert.equal(app.calls.filter(call => call.name === 'getUser').length, 2);
  assert.ok(app.calls.filter(call => ['validation_stats', 'claim_validation_task'].includes(call.name)).every(call => call.kind === 'server'));
  const before = app.calls.length;
  await expectError(await app.fetch(request('/api/validation/next', { method: 'POST', body: {}, headers: { Origin: 'https://other.example' } })), 403, 'ORIGIN_MISMATCH');
  await expectError(await app.fetch(request('/api/validation/task?task_id=' + ID, { headers: { 'Sec-Fetch-Site': 'cross-site' } })), 403, 'ORIGIN_MISMATCH');
  await expectError(await app.fetch(request('/api/validation/decision', { method: 'POST', body: {}, headers: { Origin: 'https://other.example' } })), 403, 'ORIGIN_MISMATCH');
  assert.equal(app.calls.length, before);
  const missing = harness({ env: { ENABLE_VALIDATION: 'true' }, user: null });
  await expectError(await missing.fetch(request('/api/validation/stats')), 401, 'UNAUTHENTICATED');
  assert.equal(missing.calls.some(call => call.name === 'validation_stats'), false);
});

async function expectError(response, status, code) {
  assert.equal(response.status, status);
  assert.match(response.headers.get('Content-Type'), /application\/json/);
  assert.match(response.headers.get('Cache-Control'), /no-store/);
  const body = await response.json();
  if (code) assert.equal(body.error.code, code);
  assert.equal(typeof body.error.message, 'string');
  return body;
}

test('readonly config, session, contributors and health never pretend to authenticate', async () => {
  const app = harness({ env: { SUPABASE_URL: undefined, SUPABASE_PUBLISHABLE_KEY: undefined, AUTH_LIMITER: undefined } });
  assert.deepEqual(await (await app.fetch(request('/api/config'))).json(), { mode: 'readonly', authEnabled: false, githubEnabled: false, googleEnabled: false });
  assert.deepEqual(await (await app.fetch(request('/api/session'))).json(), { user: null });
  assert.deepEqual(await (await app.fetch(request('/api/contributors'))).json(), []);
  assert.deepEqual(await (await app.fetch(request('/api/health'))).json(), { status: 'ok', mode: 'readonly' });
  for (const path of ['/api/auth/email', '/api/proposals']) {
    await expectError(await app.fetch(request(path, { method: 'POST', body: {} })), 503, 'READ_ONLY');
  }
  await expectError(await app.fetch(request('/api/search?q=reinforcement')), 503, 'READ_ONLY');
  assert.equal(app.configs.length, 0);
});

test('readonly preview blocks accounts even with live bindings and marks every response noindex', async () => {
  const app = harness({ env: { READONLY_PREVIEW: 'true', ENABLE_GITHUB_AUTH: 'true',
    ASSETS: { fetch: async () => new Response('preview', { headers: { 'Content-Type': 'text/html' } }) } } });
  const config = await app.fetch(request('/api/config'));
  assert.deepEqual(await config.json(), { mode: 'readonly', authEnabled: false, githubEnabled: false, googleEnabled: false });
  assert.deepEqual(await (await app.fetch(request('/api/session'))).json(), { user: null });
  for (const [path, method] of [
    ['/api/auth/email', 'POST'], ['/api/auth/verify', 'POST'], ['/api/auth/github', 'GET'],
    ['/api/auth/callback?code=example', 'GET'], ['/api/proposals', 'POST'], ['/api/profile', 'PATCH'],
    ['/api/moderation', 'GET'], [`/api/proposals/${REQUEST_ID}/decision`, 'POST'],
  ]) {
    const response = await app.fetch(request(path, { method, ...(method === 'GET' ? {} : { body: {} }) }));
    assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow, noarchive');
    assert.equal(response.headers.get('Set-Cookie'), null);
    await expectError(response, 503, 'READ_ONLY');
  }
  for (const path of ['/', '/api/health', '/api/unknown']) {
    assert.equal((await app.fetch(request(path))).headers.get('X-Robots-Tag'), 'noindex, nofollow, noarchive');
  }
  assert.equal(app.configs.length, 0);
  assert.equal(app.calls.length, 0);
  assert.equal((await harness().fetch(request('/api/config'))).headers.get('X-Robots-Tag'), null);
});

test('configuration rejects partial auth, privileged keys, missing limiters and unsafe origins', async () => {
  const cases = [
    { SUPABASE_URL: undefined }, { SUPABASE_PUBLISHABLE_KEY: undefined }, { APP_ORIGIN: undefined },
    { READONLY_PREVIEW: true }, { READONLY_PREVIEW: 'yes' },
    { AUTH_LIMITER: undefined }, { AUTH_LIMITER: { limit: true } },
    { SUPABASE_PUBLISHABLE_KEY: 'sb_secret_never-use' }, { SUPABASE_PUBLISHABLE_KEY: 'eyJ.legacy.jwt' },
    { APP_ORIGIN: 'http://catalog.example' }, { APP_ORIGIN: `${ORIGIN}/` },
    { APP_ORIGIN: 'https://user:password@catalog.example' }, { APP_ORIGIN: 'https://localhost' },
    { APP_ORIGIN: 'http://localhost:8787' }, { SUPABASE_URL: 'http://project.supabase.co' },
    { SUPABASE_URL: 'https://project.supabase.co/path' }, { ENVIRONMENT: 'dev' }, { ENABLE_GITHUB_AUTH: 'yes' },
    { SUPABASE_URL: undefined, SUPABASE_PUBLISHABLE_KEY: undefined, ENABLE_GITHUB_AUTH: 'true' },
  ];
  for (const env of cases) {
    const app = harness({ env });
    await expectError(await app.fetch(request('/api/config')), 503, 'CONFIGURATION_ERROR');
    assert.equal(app.configs.length, 0);
  }
});

test('production registration stays disabled until the privacy notice launch gate is explicitly ready', async () => {
  for (const readiness of [undefined, '', 'false']) {
    const app = harness({ env: { PRIVACY_READY: readiness, ENABLE_GITHUB_AUTH: 'true' } });
    assert.deepEqual(await (await app.fetch(request('/api/config'))).json(), { mode: 'readonly', authEnabled: false, githubEnabled: false, googleEnabled: false });
    assert.deepEqual(await (await app.fetch(request('/api/session'))).json(), { user: null });
    for (const path of ['/api/auth/email', '/api/auth/verify', '/api/proposals']) {
      await expectError(await app.fetch(request(path, { method: 'POST', body: {} })), 503, 'PRIVACY_NOT_READY');
    }
    await expectError(await app.fetch(request('/api/auth/github', { headers: { 'Sec-Fetch-Site': 'same-origin' } })), 503, 'PRIVACY_NOT_READY');
    await expectError(await app.fetch(request('/api/auth/callback?code=example')), 503, 'PRIVACY_NOT_READY');
    assert.equal(app.configs.length, 0);
  }
  const invalid = harness({ env: { PRIVACY_READY: true } });
  await expectError(await invalid.fetch(request('/api/config')), 503, 'CONFIGURATION_ERROR');
});

test('privacy gate exemption is restricted to explicit loopback development', () => {
  const base = { ...harness().env, PRIVACY_READY: undefined };
  assert.equal(validateConfiguration({ ...base, ENVIRONMENT: 'development', APP_ORIGIN: 'http://localhost:8787' }).authEnabled, true);
  assert.equal(validateConfiguration({ ...base, ENVIRONMENT: 'development' }).authEnabled, false);
  assert.equal(validateConfiguration({ ...base, ENVIRONMENT: undefined }).authEnabled, false);
});

test('privacy-gated logout can still clear local cookies with exact Origin and JSON checks', async () => {
  const app = harness({ env: { PRIVACY_READY: undefined } });
  const response = await app.fetch(request('/api/auth/logout', { method: 'POST', body: {}, headers: { Cookie: '__Host-catalog-auth.0=old-session' } }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.ok(response.headers.getSetCookie().some(cookie => cookie.startsWith('__Host-catalog-auth.0=') && cookie.includes('Max-Age=0')));
  assert.equal(app.calls.length, 0);
  await expectError(await app.fetch(request('/api/auth/logout', { method: 'POST', body: {}, headers: { Origin: 'https://evil.example' } })), 403);
  await expectError(await app.fetch(request('/api/auth/logout', { method: 'POST', raw: '{}', headers: { 'Content-Type': 'text/plain' } })), 415);
});

test('development is explicit and local limiter injection cannot bypass production requirements', () => {
  const limiter = { limit: async () => ({ success: true }) };
  const base = harness().env;
  assert.equal(validateConfiguration({ ...base, ENVIRONMENT: 'development', APP_ORIGIN: 'http://localhost:8787', AUTH_LIMITER: undefined }, { rateLimiter: limiter }).mode, 'live');
  assert.throws(() => validateConfiguration({ ...base, AUTH_LIMITER: undefined }, { rateLimiter: limiter }), /configured safely/);
});

test('all mutation routes require an exact Origin before reaching auth or the database', async () => {
  for (const path of ['/api/auth/email', '/api/auth/verify', '/api/auth/logout', '/api/proposals', `/api/proposals/${ID}/decision`, '/api/profile']) {
    for (const origin of ['', 'null', 'https://evil.example', `${ORIGIN}/`, `${ORIGIN}.evil.example`]) {
      const app = harness();
      await expectError(await app.fetch(request(path, { method: path === '/api/profile' ? 'PATCH' : 'POST', body: {}, headers: { Origin: origin } })), 403, 'ORIGIN_MISMATCH');
      assert.equal(app.calls.length, 0);
    }
  }
});

test('live API cannot be used through an alternate host', async () => {
  const app = harness();
  await expectError(await app.fetch(request('/api/session', { origin: 'https://preview.example' })), 403, 'ORIGIN_MISMATCH');
  assert.equal(app.calls.length, 0);
});

test('mutations accept only bounded UTF-8 JSON objects', async () => {
  const cases = [
    { raw: '{}', headers: { 'Content-Type': 'text/plain' }, status: 415 },
    { raw: '{}', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, status: 415 },
    { raw: '{}', headers: { 'Content-Encoding': 'gzip' }, status: 415 },
    { raw: '{', status: 400 }, { raw: '[]', status: 400 }, { raw: 'null', status: 400 },
    { raw: new Uint8Array([0xff]), status: 400 },
    { raw: '{}', headers: { 'Content-Length': '131073' }, status: 413 },
    { raw: JSON.stringify({ email: 'x'.repeat(131072) }), status: 413 },
    { raw: JSON.stringify({ email: '\u00e9'.repeat(70000) }), status: 413 },
  ];
  for (const { status, ...input } of cases) {
    const app = harness();
    await expectError(await app.fetch(request('/api/auth/email', { method: 'POST', ...input })), status);
    assert.equal(app.calls.length, 0);
  }
});

test('streamed bodies cannot evade the size limit and slow bodies time out', async () => {
  let cancelled = false;
  const large = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(70000)); controller.enqueue(new Uint8Array(70000)); }, cancel() { cancelled = true; } });
  await expectError(await harness().fetch(request('/api/auth/email', { method: 'POST', raw: large })), 413);
  assert.equal(cancelled, true);
  cancelled = false;
  const slow = new ReadableStream({ cancel() { cancelled = true; } });
  const app = harness({ dependencies: { bodyTimeoutMs: 15 } });
  await expectError(await app.fetch(request('/api/auth/email', { method: 'POST', raw: slow })), 408, 'TIMEOUT');
  assert.equal(cancelled, true);
});

test('auth rate limits fail closed, run before authentication and conceal identifiers', async () => {
  for (const result of [{ success: false }, {}, null]) {
    const app = harness({ env: { AUTH_LIMITER: { limit: async () => result } } });
    const response = await app.fetch(request('/api/auth/verify', { method: 'POST', body: { email: USER.email, token: '123456' } }));
    await expectError(response, result?.success === false ? 429 : 503);
    if (result?.success === false) assert.equal(response.headers.get('Retry-After'), '60');
    assert.equal(app.calls.length, 0);
  }
  const failed = harness({ env: { AUTH_LIMITER: { limit: async () => { throw new Error('secret provider error'); } } } });
  const error = await expectError(await failed.fetch(request('/api/session')), 503, 'RATE_LIMIT_UNAVAILABLE');
  assert.ok(!JSON.stringify(error).includes('secret'));
  const app = harness();
  await app.fetch(request('/api/auth/email', { method: 'POST', body: { email: USER.email } }));
  assert.equal(app.limits.length, 2);
  for (const { key } of app.limits) assert.match(key, /^catalog:(ip|email):[a-f0-9]{64}$/);
});

test('email OTP request sends only the normalized address and returns no auth data', async () => {
  const app = harness();
  const response = await app.fetch(request('/api/auth/email', { method: 'POST', body: { email: ' Reader@Example.com ' } }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.deepEqual(app.calls[0], { kind: 'server', name: 'signInWithOtp', args: { email: USER.email, options: { shouldCreateUser: true } } });
  assert.match(response.headers.get('Set-Cookie'), /HttpOnly/);
  assert.match(response.headers.get('Set-Cookie'), /SameSite=Lax/);
  assert.match(response.headers.get('Set-Cookie'), /Secure/);
});

test('email account-specific rejections are indistinguishable and provider outages are generic', async () => {
  for (const status of [400, 401, 403, 422]) {
    const app = harness({ emailError: { status, message: 'This account is banned' } });
    assert.deepEqual(await (await app.fetch(request('/api/auth/email', { method: 'POST', body: { email: USER.email } }))).json(), { ok: true });
  }
  const app = harness({ emailError: { status: 500, message: 'SMTP password secret' } });
  const body = await expectError(await app.fetch(request('/api/auth/email', { method: 'POST', body: { email: USER.email } })), 503, 'AUTH_UNAVAILABLE');
  assert.ok(!JSON.stringify(body).includes('secret'));
});

test('OTP verification uses getUser and database profile, hardens every cookie and never returns tokens', async () => {
  const app = harness();
  const response = await app.fetch(request('/api/auth/verify', { method: 'POST', body: { email: USER.email, token: '123456' } }));
  assert.deepEqual(await response.json(), { user: { id: USER_ID, email: USER.email, displayName: 'Reader', publicCredit: false, role: 'contributor' } });
  assert.deepEqual(app.calls.map(call => call.name), ['verifyOtp', 'getUser', 'catalog_session_profile']);
  assert.deepEqual(app.calls[0].args, { email: USER.email, token: '123456', type: 'email' });
  for (const cookie of response.headers.getSetCookie()) {
    assert.match(cookie, /^__Host-catalog-auth\.0=/);
    assert.match(cookie, /; Path=\//);
    assert.match(cookie, /; HttpOnly/);
    assert.match(cookie, /; Secure/);
    assert.match(cookie, /; SameSite=Lax/);
    assert.doesNotMatch(cookie, /Domain|unsafe|SameSite=None/);
  }
  assert.equal(app.configs[0].config.auth.flowType, 'pkce');
  assert.equal(app.configs[0].config.auth.detectSessionInUrl, false);
});

test('cookies omit Secure only for explicit localhost development', async () => {
  const origin = 'http://localhost:8787';
  const app = harness({ env: { ENVIRONMENT: 'development', APP_ORIGIN: origin } });
  const response = await app.fetch(request('/api/auth/verify', { origin, method: 'POST', body: { email: USER.email, token: '123456' } }));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Set-Cookie'), /^catalog-auth\.0=/);
  assert.match(response.headers.get('Set-Cookie'), /HttpOnly/);
  assert.doesNotMatch(response.headers.get('Set-Cookie'), /; Secure/);
});

test('session refresh cookies survive successful and rejected requests without caching', async () => {
  for (const path of ['/api/session', '/api/moderation']) {
    const app = harness({ refresh: true });
    const response = await app.fetch(request(path));
    assert.equal(response.status, path === '/api/session' ? 200 : 403);
    assert.match(response.headers.get('Set-Cookie'), /private-access-and-refresh/);
    assert.match(response.headers.get('Cache-Control'), /private, no-store/);
    assert.equal(response.headers.get('Cloudflare-CDN-Cache-Control'), 'no-store');
  }
});

test('invalid sessions return user:null; private requests require authenticated identity', async () => {
  const app = harness({ user: null });
  assert.deepEqual(await (await app.fetch(request('/api/session'))).json(), { user: null });
  for (const [path, method, body] of [
    ['/api/proposals', 'GET'], ['/api/proposals', 'POST', PROPOSAL], ['/api/moderation', 'GET'],
    ['/api/profile', 'PATCH', { displayName: 'Reader', publicCredit: true }],
    [`/api/proposals/${ID}/decision`, 'POST', { decision: 'accept', note: '' }],
  ]) await expectError(await app.fetch(request(path, { method, body })), 401, 'UNAUTHENTICATED');
  assert.ok(app.calls.every(call => call.name === 'getUser'));
  const expired = harness({ authError: { name: 'AuthSessionMissingError', status: 400 } });
  assert.deepEqual(await (await expired.fetch(request('/api/session'))).json(), { user: null });
});

test('identity is never taken from headers, request fields, cookies or user_metadata', async () => {
  const app = harness({ user: null });
  const response = await app.fetch(request('/api/proposals', {
    method: 'POST', body: { ...PROPOSAL, userId: USER_ID, role: 'admin' },
    headers: { Cookie: '__Host-catalog-auth=forged', Authorization: 'Bearer forged', 'X-User-ID': USER_ID },
  }));
  await expectError(response, 401);
  assert.equal(app.calls.filter(call => call.name === 'submit_proposal').length, 0);
  const contributor = harness();
  await expectError(await contributor.fetch(request('/api/moderation')), 403, 'FORBIDDEN');
  assert.ok(!contributor.calls.some(call => call.name === 'moderation_queue'));
});

test('provider anonymous users cannot access profiles or authenticated catalog routes', async () => {
  const app = harness({ user: { ...USER, is_anonymous: true }, profile: { ...PROFILE, role: 'moderator' } });
  assert.deepEqual(await (await app.fetch(request('/api/session'))).json(), { user: null });
  for (const [path, method, body] of [
    ['/api/proposals', 'GET'], ['/api/proposals', 'POST', PROPOSAL], ['/api/moderation', 'GET'],
    ['/api/profile', 'PATCH', { displayName: 'Anonymous', publicCredit: true }],
    [`/api/proposals/${ID}/decision`, 'POST', { decision: 'accept', note: '' }],
  ]) await expectError(await app.fetch(request(path, { method, body })), 401, 'UNAUTHENTICATED');
  assert.ok(app.calls.every(call => call.name === 'getUser'));
});

test('auth exchanges cannot establish anonymous provider identities', async () => {
  const app = harness({ user: { ...USER, is_anonymous: true }, env: { ENABLE_GITHUB_AUTH: 'true' } });
  const verify = await app.fetch(request('/api/auth/verify', { method: 'POST', body: { email: USER.email, token: '123456' } }));
  await expectError(verify, 401, 'UNAUTHENTICATED');
  assert.ok(verify.headers.getSetCookie().every(cookie => cookie.includes('Max-Age=0')));
  const callback = await app.fetch(request('/api/auth/callback?code=mock-code', { headers: {
    Cookie: '__Host-catalog-auth=established; __Host-catalog-auth-code-verifier=verifier',
  } }));
  await expectError(callback, 401, 'UNAUTHENTICATED');
  assert.ok(callback.headers.getSetCookie().every(cookie => cookie.includes('-code-verifier')));
  assert.ok(!app.calls.some(call => call.name === 'catalog_session_profile'));
});

test('successful auth without an authorized database profile clears issued cookies', async () => {
  const app = harness({ rpc: async name => name === 'catalog_session_profile' ? { data: null, error: null } : undefined });
  const response = await app.fetch(request('/api/auth/verify', { method: 'POST', body: { email: USER.email, token: '123456' } }));
  await expectError(response, 403, 'PROFILE_UNAVAILABLE');
  assert.ok(response.headers.getSetCookie().every(cookie => cookie.includes('Max-Age=0')));
});

test('logout is POST-only and clears chunked session and verifier cookies even when revocation fails', async () => {
  const app = harness({ logoutError: { status: 503, message: 'secret upstream failure' } });
  await expectError(await app.fetch(request('/api/auth/logout')), 405, 'METHOD_NOT_ALLOWED');
  const response = await app.fetch(request('/api/auth/logout', { method: 'POST', body: {}, headers: {
    Cookie: '__Host-catalog-auth.0=old; __Host-catalog-auth.1=old2; __Host-catalog-auth-code-verifier.0=old3; unrelated=keep',
  } }));
  await expectError(response, 503, 'AUTH_UNAVAILABLE');
  for (const name of ['__Host-catalog-auth.0', '__Host-catalog-auth.1', '__Host-catalog-auth-code-verifier.0']) {
    const cookie = response.headers.getSetCookie().find(value => value.startsWith(`${name}=`));
    assert.ok(cookie);
    assert.match(cookie, /Max-Age=0/);
  }
  assert.doesNotMatch(response.headers.get('Set-Cookie'), /unrelated/);
  assert.deepEqual(app.calls.find(call => call.name === 'signOut').args, { scope: 'local' });
});

test('GitHub start requires same-origin navigation, uses PKCE and a fixed callback', async () => {
  const app = harness({ env: { ENABLE_GITHUB_AUTH: 'true' } });
  await expectError(await app.fetch(request('/api/auth/github')), 403);
  await expectError(await app.fetch(request('/api/auth/github', { headers: { 'Sec-Fetch-Site': 'cross-site', Referer: `${ORIGIN}/` } })), 403);
  const response = await app.fetch(request('/api/auth/github?next=https://evil.example', { headers: { 'Sec-Fetch-Site': 'same-origin' } }));
  assert.equal(response.status, 303);
  assert.equal(new URL(response.headers.get('Location')).origin, app.env.SUPABASE_URL);
  assert.deepEqual(app.calls.find(call => call.name === 'signInWithOAuth').args, {
    provider: 'github', options: { redirectTo: `${ORIGIN}/api/auth/callback`, skipBrowserRedirect: true },
  });
  assert.match(response.headers.get('Set-Cookie'), /-code-verifier=/);
  assert.match(response.headers.get('Set-Cookie'), /HttpOnly/);
  const malicious = harness({ env: { ENABLE_GITHUB_AUTH: 'true' }, oauthUrl: 'https://evil.example/steal' });
  await expectError(await malicious.fetch(request('/api/auth/github', { headers: { 'Sec-Fetch-Site': 'same-origin' } })), 503);
});

test('OAuth callback is bound to the browser verifier, rechecks identity and never redirects offsite', async () => {
  const app = harness({ env: { ENABLE_GITHUB_AUTH: 'true' } });
  for (const path of ['/api/auth/callback', '/api/auth/callback?code=a', '/api/auth/callback?code=a&code=b', '/api/auth/callback?error=secret']) {
    await expectError(await app.fetch(request(path)), 400, 'AUTH_FAILED');
  }
  assert.equal(app.calls.length, 0);
  const response = await app.fetch(request('/api/auth/callback?code=test-code&next=https://evil.example', { headers: {
    Cookie: '__Host-catalog-auth-code-verifier=verifier', 'Sec-Fetch-Site': 'cross-site',
  } }));
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('Location'), `${ORIGIN}/`);
  assert.deepEqual(app.calls.map(call => call.name), ['exchangeCodeForSession', 'getUser', 'catalog_session_profile']);
  assert.equal(await response.text(), '');
});

test('unsolicited and malformed cross-site callbacks preserve established sessions and pending verifiers', async () => {
  for (const cookie of ['__Host-catalog-auth=established',
    '__Host-catalog-auth.0=first; __Host-catalog-auth.1=second; __Host-catalog-auth-code-verifier.0=pending']) {
    for (const path of ['/api/auth/callback', '/api/auth/callback?code=', '/api/auth/callback?code=a&code=b',
      '/api/auth/callback?code=%2Fmalformed', '/api/auth/callback?error=access_denied']) {
      const app = harness({ env: { ENABLE_GITHUB_AUTH: 'true' } });
      const response = await app.fetch(request(path, { headers: { Cookie: cookie, 'Sec-Fetch-Site': 'cross-site' } }));
      await expectError(response, 400, 'AUTH_FAILED');
      assert.equal(response.headers.get('Set-Cookie'), null);
      assert.equal(app.calls.length, 0);
    }
  }
  const app = harness({ env: { ENABLE_GITHUB_AUTH: 'true' } });
  const missingVerifier = await app.fetch(request('/api/auth/callback?code=unsolicited', { headers: {
    Cookie: '__Host-catalog-auth.0=established', 'Sec-Fetch-Site': 'cross-site',
  } }));
  await expectError(missingVerifier, 400, 'AUTH_FAILED');
  assert.equal(missingVerifier.headers.get('Set-Cookie'), null);
  assert.equal(app.calls.length, 0);
});

test('failed OAuth exchanges discard session replacements and deletions but clean up the pending verifier', async () => {
  const cases = [
    { exchangeError: { status: 400, message: 'Rejected code' }, status: 400 },
    { authError: { status: 401, code: 'bad_jwt' }, status: 401 },
    { rpc: async name => name === 'catalog_session_profile' ? { data: null, error: null } : undefined, status: 403 },
    { rpc: async name => name === 'catalog_session_profile' ? { data: null, error: { code: 'XX000' } } : undefined, status: 503 },
  ];
  for (const { status, ...options } of cases) {
    const app = harness({ ...options, env: { ENABLE_GITHUB_AUTH: 'true' } });
    const response = await app.fetch(request('/api/auth/callback?code=mock-code', { headers: {
      Cookie: '__Host-catalog-auth.0=original-first; __Host-catalog-auth.1=original-second; __Host-catalog-auth-code-verifier.0=verifier',
      'Sec-Fetch-Site': 'cross-site',
    } }));
    await expectError(response, status);
    const updates = response.headers.getSetCookie();
    assert.ok(updates.length > 0);
    assert.ok(updates.every(cookie => cookie.includes('-code-verifier') && cookie.includes('Max-Age=0')));
  }
});

test('OAuth deadlines cannot commit a partially verified replacement session', async () => {
  let finish;
  const app = harness({ env: { ENABLE_GITHUB_AUTH: 'true' }, dependencies: { timeoutMs: 20 },
    rpc: async name => name === 'catalog_session_profile' ? new Promise(resolve => {
      finish = () => resolve({ data: PROFILE, error: null });
    }) : undefined,
  });
  const response = await app.fetch(request('/api/auth/callback?code=mock-code', { headers: {
    Cookie: '__Host-catalog-auth=established; __Host-catalog-auth-code-verifier=verifier',
  } }));
  await expectError(response, 504, 'TIMEOUT');
  assert.ok(response.headers.getSetCookie().every(cookie => cookie.includes('-code-verifier')));
  finish();
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(response.headers.getSetCookie().every(cookie => cookie.includes('-code-verifier')));
});

test('public reads use an isolated anon SDK and omit private identity metadata', async () => {
  const app = harness({ rpc: async (name, _args, kind) => {
    assert.equal(kind, 'anon');
    if (name === 'catalog_index') return { data: [{ id: ID, title: 'Public', email: 'private@example.com', nested: { access_token: 'secret', public_credit: true } }], error: null };
    if (name === 'catalog_contributors') return { data: [{ display_name: 'Public', email: 'private@example.com' }], error: null };
  } });
  const response = await app.fetch(request('/api/catalog', { headers: { Cookie: '__Host-catalog-auth=untrusted', Authorization: 'Bearer forged' } }));
  assert.deepEqual(await response.json(), [{ id: ID, title: 'Public', nested: { public_credit: true } }]);
  assert.equal(response.headers.get('Set-Cookie'), null);
  assert.equal(app.configs[0].config.auth.persistSession, false);
  assert.equal(app.configs[0].config.global.headers, undefined);
  assert.deepEqual(await (await app.fetch(request('/api/contributors'))).json(), [{ display_name: 'Public' }]);
  assert.ok(app.calls.every(call => call.kind === 'anon'));
});

test('article returns a flat record or a real JSON 404', async () => {
  const app = harness();
  assert.deepEqual(await (await app.fetch(request(`/api/articles/${ID}`))).json(), { id: ID, title: 'An article', version: 3 });
  assert.deepEqual(app.calls[0].args, { p_id: ID });
  const absent = harness({ rpc: async name => name === 'catalog_article' ? { data: null, error: null } : undefined });
  await expectError(await absent.fetch(request(`/api/articles/${ID}`)), 404);
  await expectError(await app.fetch(request('/api/articles/not-a-uuid')), 400, 'INVALID_ID');
});

test('search enforces the 200-character limit and calls catalog_search with only the query', async () => {
  const app = harness({ rpc: async name => name === 'catalog_search' ? { data: [ID], error: null } : undefined });
  assert.deepEqual(await (await app.fetch(request('/api/search?q=reinforcement'))).json(), [ID]);
  assert.deepEqual(app.calls[0], { kind: 'anon', name: 'catalog_search', args: { p_query: 'reinforcement' } });
  await expectError(await app.fetch(request(`/api/search?q=${'a'.repeat(201)}`)), 400);
  await expectError(await app.fetch(request('/api/search')), 400);
});

test('proposal endpoints preserve the RPC contract and authenticated session', async () => {
  const app = harness();
  const response = await app.fetch(request('/api/proposals', { method: 'POST', body: PROPOSAL }));
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { id: REQUEST_ID, status: 'pending' });
  assert.deepEqual(app.calls.find(call => call.name === 'submit_proposal'), { kind: 'server', name: 'submit_proposal', args: {
    p_article_id: ID, p_base_version: 3, p_kind: 'edit', p_patch: PROPOSAL.patch, p_evidence: PROPOSAL.evidence, p_outcome: null, p_request_id: REQUEST_ID,
  } });
  await app.fetch(request('/api/proposals'));
  assert.ok(app.calls.some(call => call.name === 'my_proposals' && call.kind === 'server'));
  assert.ok(app.limits.some(({ key }) => key.startsWith('catalog:user:')));
});

test('new and review proposal contracts preserve nulls and review outcomes', async () => {
  const app = harness();
  for (const body of [
    { ...PROPOSAL, kind: 'new', articleId: null, baseVersion: null },
    { ...PROPOSAL, kind: 'review', outcome: 'agree', patch: {} },
    { ...PROPOSAL, kind: 'review', outcome: 'insufficient', patch: {}, evidence: { ...PROPOSAL.evidence, basis: 'not_accessed', locator: '' } },
  ]) assert.equal((await app.fetch(request('/api/proposals', { method: 'POST', body }))).status, 201);
});

test('malformed proposals and client-owned identity fields never reach submit_proposal', async () => {
  for (const change of [
    { role: 'moderator' }, { userId: USER_ID }, { baseVersion: 0 }, { baseVersion: '3' },
    { kind: 'delete' }, { articleId: '../file' }, { requestId: 'missing' }, { outcome: 'agree' },
    { patch: { reviewed: true } }, { patch: { signoffs: [USER_ID] } }, { patch: {} },
    { patch: { version: 100 } }, { evidence: { ...PROPOSAL.evidence, source_url: 'javascript:alert(1)' } },
    { evidence: { ...PROPOSAL.evidence, basis: 'invented' } },
  ]) {
    const app = harness();
    await expectError(await app.fetch(request('/api/proposals', { method: 'POST', body: { ...PROPOSAL, ...change } })), 400);
    assert.ok(!app.calls.some(call => call.name === 'submit_proposal'));
  }
});

test('moderation and decisions require the database-derived moderator role', async () => {
  const app = harness({ profile: { ...PROFILE, role: 'moderator' } });
  assert.equal((await app.fetch(request('/api/moderation'))).status, 200);
  assert.equal((await app.fetch(request(`/api/proposals/${REQUEST_ID}/decision`, { method: 'POST', body: { decision: 'accept', note: 'Checked against full text.' } }))).status, 200);
  assert.deepEqual(app.calls.find(call => call.name === 'decide_proposal').args, { p_id: REQUEST_ID, p_decision: 'accept', p_note: 'Checked against full text.' });
});

test('profile updates reject roles and return a freshly verified session profile', async () => {
  const app = harness();
  const response = await app.fetch(request('/api/profile', { method: 'PATCH', body: { displayName: 'New Name', publicCredit: true } }));
  assert.deepEqual(await response.json(), { user: { id: USER_ID, email: USER.email, displayName: 'New Name', publicCredit: true, role: 'contributor' } });
  assert.deepEqual(app.calls.find(call => call.name === 'update_catalog_profile').args, { p_display_name: 'New Name', p_public_credit: true });
  await expectError(await app.fetch(request('/api/profile', { method: 'PATCH', body: { displayName: 'New Name', publicCredit: true, role: 'moderator' } })), 400);
  assert.equal((await app.fetch(request('/api/profile', { method: 'PATCH', body: { displayName: '', publicCredit: false } }))).status, 200);
});

test('SQLSTATEs retain useful HTTP meanings without leaking database details', async () => {
  const mappings = [['42501', 403], ['23505', 409], ['40001', 409], ['55000', 409], ['22023', 400], ['23514', 400], ['23503', 400], ['P0002', 404], ['P0001', 400], ['57014', 504], ['PT401', 401], ['PT409', 409], ['PT422', 422], ['PT429', 429], ['XX000', 503]];
  for (const [code, status] of mappings) {
    const app = harness({ rpc: async name => name === 'submit_proposal' ? { data: null, error: { code, message: 'secret@example.com private SQL', details: 'refresh_token', hint: 'password' } } : undefined });
    const result = await expectError(await app.fetch(request('/api/proposals', { method: 'POST', body: PROPOSAL })), status, status === 503 ? 'DATABASE_UNAVAILABLE' : code);
    assert.doesNotMatch(JSON.stringify(result), /secret|private SQL|refresh_token|password/);
  }
});

test('database contribution quota errors return a generic 429 with a one-hour retry delay', async () => {
  const app = harness({ rpc: async name => name === 'submit_proposal' ? {
    data: null,
    error: { code: 'P0429', message: 'private user quota details', details: 'private SQL', hint: 'private account metadata' },
  } : undefined });
  const response = await app.fetch(request('/api/proposals', { method: 'POST', body: PROPOSAL }));
  const result = await expectError(response, 429, 'P0429');
  assert.equal(response.headers.get('Retry-After'), '3600');
  assert.deepEqual(result, { error: { code: 'P0429', message: 'The contribution limit has been reached. Please try again later.' } });
});

test('unknown and encoded API paths never fall through to HTML, including unsafe methods', async () => {
  let assets = 0;
  const app = harness({ env: { ASSETS: { fetch: async () => { assets++; return new Response('<html>SPA</html>'); } } } });
  for (const path of ['/api', '/api/unknown', '/api/unknown/route', '/API/session', '/%61pi/session', '/api%2funknown', '/api%5cunknown', '/api/articles/%2e%2e%2fprivate']) {
    const response = await app.fetch(request(path));
    assert.ok([400, 404].includes(response.status));
    assert.match(response.headers.get('Content-Type'), /application\/json/);
  }
  await expectError(await app.fetch(request('/api/session', { method: 'OPTIONS' })), 405);
  const head = await app.fetch(request('/api/config', { method: 'HEAD' }));
  assert.equal(head.status, 405);
  assert.equal(await head.text(), '');
  assert.equal(assets, 0);
});

test('readonly catalog fallback uses only fixed bundle paths and strips identity metadata', async () => {
  const paths = [];
  const app = harness({ env: {
    SUPABASE_URL: undefined, SUPABASE_PUBLISHABLE_KEY: undefined,
    ASSETS: { async fetch(req) {
      paths.push(new URL(req.url).pathname);
      assert.equal(req.headers.get('Cookie'), null);
      const data = paths.at(-1) === '/catalog-index.json' ? [{ id: ID, title: 'Bundle', email: 'private' }] : { id: ID, abstract: 'Full article', email: 'private' };
      return Response.json(data);
    } },
  } });
  assert.deepEqual(await (await app.fetch(request('/api/catalog'))).json(), [{ id: ID, title: 'Bundle' }]);
  assert.deepEqual(await (await app.fetch(request(`/api/articles/${ID}`))).json(), { id: ID, abstract: 'Full article' });
  await expectError(await app.fetch(request('/api/articles/%2e%2e%2fsecret')), 400, 'INVALID_ID');
  assert.deepEqual(paths, ['/catalog-index.json', `/articles/${ID}.json`]);
});

test('missing and HTML fallback assets produce JSON errors', async () => {
  for (const response of [new Response('not found', { status: 404 }), new Response('<html>fallback</html>', { headers: { 'Content-Type': 'text/html' } })]) {
    const app = harness({ env: { SUPABASE_URL: undefined, SUPABASE_PUBLISHABLE_KEY: undefined, ASSETS: { fetch: async () => response } } });
    await expectError(await app.fetch(request(`/api/articles/${ID}`)), response.status === 404 ? 404 : 503);
  }
});

test('assets receive CSP/security headers without allowing inline scripts or blanket CDN scripts', async () => {
  const app = harness({ env: { ASSETS: { fetch: async () => new Response('<html>UI</html>', { headers: { 'Content-Type': 'text/html' } }) } } });
  const response = await app.fetch(request('/'));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), '<html>UI</html>');
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(response.headers.get('Cache-Control'), 'no-cache');
  assert.match(response.headers.get('Content-Security-Policy'), /script-src-attr 'none'/);
  assert.match(response.headers.get('Content-Security-Policy'), /connect-src 'self'/);
  assert.match(response.headers.get('Content-Security-Policy'), /mathjax@3\.2\.2/);
  assert.doesNotMatch(response.headers.get('Content-Security-Policy').split(';').find(value => value.trim().startsWith('script-src ')), /unsafe-inline|unsafe-eval/);
  assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
});

test('request deadline returns a generic timeout and cannot write response cookies afterward', async () => {
  let finish;
  const app = harness({ dependencies: { timeoutMs: 20 }, getUser: config => new Promise(resolve => {
    finish = () => {
      config.cookies.setAll([{ name: '__Host-catalog-auth', value: 'late-secret', options: {} }]);
      resolve({ data: { user: USER }, error: null });
    };
  }) });
  const response = await app.fetch(request('/api/session'));
  await expectError(response, 504, 'TIMEOUT');
  assert.equal(response.headers.get('Set-Cookie'), null);
  finish();
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(!app.calls.some(call => call.name === 'catalog_session_profile'));
});

test('password sign-in and signup return the profile, never tokens, and validate input', async () => {
  let app = harness();
  let response = await app.fetch(request('/api/auth/password', { method: 'POST', body: { email: ' Reader@Example.com ', password: 'correct horse', create: false } }));
  assert.deepEqual(await response.json(), { user: { id: USER_ID, email: USER.email, displayName: 'Reader', publicCredit: false, role: 'contributor' } });
  assert.deepEqual(app.calls[0], { kind: 'server', name: 'signInWithPassword', args: { email: USER.email, password: 'correct horse' } });
  for (const cookie of response.headers.getSetCookie()) { assert.match(cookie, /HttpOnly/); assert.ok(!cookie.includes('do-not-return') || cookie.startsWith('__Host-')); }
  app = harness();
  response = await app.fetch(request('/api/auth/password', { method: 'POST', body: { email: USER.email, password: 'correct horse', create: true } }));
  assert.equal((await response.json()).user.id, USER_ID);
  assert.equal(app.calls[0].name, 'signUp');
  app = harness({ signUpNoSession: true });
  response = await app.fetch(request('/api/auth/password', { method: 'POST', body: { email: USER.email, password: 'correct horse', create: true } }));
  assert.deepEqual(await response.json(), { user: null, confirmationRequired: true });
  app = harness({ passwordError: { status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' } });
  await expectError(await app.fetch(request('/api/auth/password', { method: 'POST', body: { email: USER.email, password: 'wrong password', create: false } })), 400, 'INVALID_CREDENTIALS');
  for (const password of ['short', 'x'.repeat(73), 12345678]) {
    app = harness();
    await expectError(await app.fetch(request('/api/auth/password', { method: 'POST', body: { email: USER.email, password, create: false } })), 400, 'INVALID_PASSWORD');
    assert.equal(app.calls.length, 0);
  }
  app = harness();
  await expectError(await app.fetch(request('/api/auth/password', { method: 'POST', body: { email: USER.email, password: 'correct horse' } })), 400);
});

test('setting a password requires a signed-in user', async () => {
  let app = harness();
  let response = await app.fetch(request('/api/auth/password/set', { method: 'POST', body: { password: 'a new password' } }));
  assert.deepEqual(await response.json(), { saved: true });
  assert.deepEqual(app.calls.map(call => call.name), ['getUser', 'catalog_session_profile', 'updateUser']);
  app = harness({ user: null });
  await expectError(await app.fetch(request('/api/auth/password/set', { method: 'POST', body: { password: 'a new password' } })), 401);
  assert.ok(!app.calls.some(call => call.name === 'updateUser'));
});

test('term proposals validate input, never grant vocabulary changes, and only moderators or the operator can review', async () => {
  const valid = { term: 'Response Latency Drift', kind: 'measure', definition: 'Change in response latency across trials.', rationale: 'Existing latency terms describe one measurement, not a trend.', similarTerms: ['Latency'], taskId: ID, requestId: REQUEST_ID };
  let app = harness();
  let response = await app.fetch(request('/api/terms/proposals', { method: 'POST', body: valid }));
  assert.equal(response.status, 201);
  const call = app.calls.find(entry => entry.name === 'propose_term');
  assert.deepEqual(call.args, { p_term: valid.term, p_kind: 'measure', p_definition: valid.definition, p_rationale: valid.rationale, p_similar_terms: ['Latency'], p_task_id: ID, p_request_id: REQUEST_ID });
  for (const change of [{ kind: 'widget' }, { rationale: 'too short' }, { definition: 'short' }, { similarTerms: 'Latency' }, { extra: true }]) {
    app = harness();
    await expectError(await app.fetch(request('/api/terms/proposals', { method: 'POST', body: { ...valid, ...change } })), 400);
    assert.ok(!app.calls.some(entry => entry.name === 'propose_term'));
  }
  for (const role of ['contributor']) {
    app = harness({ profile: { ...PROFILE, role } });
    await expectError(await app.fetch(request('/api/terms/review')), 403, 'FORBIDDEN');
    await expectError(await app.fetch(request(`/api/terms/review/${ID}/decision`, { method: 'POST', body: { decision: 'accepted' } })), 403, 'FORBIDDEN');
    assert.ok(!app.calls.some(entry => ['term_proposals', 'decide_term_proposal'].includes(entry.name)));
  }
  app = harness({ profile: { ...PROFILE, role: 'moderator' } });
  await app.fetch(request('/api/terms/review'));
  assert.deepEqual(app.calls.find(entry => entry.name === 'term_proposals').args, { p_status: 'pending' }, 'moderators can open the queue');
  app = harness({ profile: { ...PROFILE, role: 'admin' } });
  await app.fetch(request('/api/terms/review'));
  assert.deepEqual(app.calls.find(entry => entry.name === 'term_proposals').args, { p_status: 'pending' });
  await app.fetch(request(`/api/terms/review/${ID}/decision`, { method: 'POST', body: { decision: 'accepted', note: 'Distinct; add next revision.' } }));
  assert.deepEqual(app.calls.find(entry => entry.name === 'decide_term_proposal').args, { p_id: ID, p_decision: 'accepted', p_note: 'Distinct; add next revision.' });
  await expectError(await app.fetch(request(`/api/terms/review/${ID}/decision`, { method: 'POST', body: { decision: 'approve' } })), 400);
});

test('definition disputes require a problem description and an owned task', async () => {
  const valid = { subject: 'Stimulus Discriminability', problem: 'Thresholds are not the only accepted estimate.', suggested: '', taskId: ID, requestId: REQUEST_ID };
  let app = harness();
  const response = await app.fetch(request('/api/terms/disputes', { method: 'POST', body: valid }));
  assert.equal(response.status, 201);
  assert.deepEqual(app.calls.find(entry => entry.name === 'propose_definition_change').args, { p_subject: valid.subject, p_problem: valid.problem, p_suggested: '', p_task_id: ID, p_request_id: REQUEST_ID });
  for (const change of [{ problem: 'too short' }, { taskId: 'nope' }, { extra: 1 }, { subject: '' }]) {
    app = harness();
    await expectError(await app.fetch(request('/api/terms/disputes', { method: 'POST', body: { ...valid, ...change } })), 400);
    assert.ok(!app.calls.some(entry => entry.name === 'propose_definition_change'));
  }
});

test('Google sign-in reuses the PKCE provider flow and can return to the review page', async () => {
  let app = harness();
  await expectError(await app.fetch(request('/api/auth/google', { headers: { 'Sec-Fetch-Site': 'same-origin' } })), 404);
  app = harness({ env: { ENABLE_GOOGLE_AUTH: 'true' } });
  assert.equal((await (await app.fetch(request('/api/config'))).json()).googleEnabled, true);
  await expectError(await app.fetch(request('/api/auth/google', { headers: { 'Sec-Fetch-Site': 'cross-site' } })), 403);
  await expectError(await app.fetch(request('/api/auth/github', { headers: { 'Sec-Fetch-Site': 'same-origin' } })), 404);
  let response = await app.fetch(request('/api/auth/google?next=validate', { headers: { 'Sec-Fetch-Site': 'same-origin' } }));
  assert.equal(response.status, 303);
  assert.equal(new URL(response.headers.get('Location')).origin, app.env.SUPABASE_URL);
  assert.deepEqual(app.calls.find(call => call.name === 'signInWithOAuth').args, {
    provider: 'google', options: { redirectTo: `${ORIGIN}/api/auth/callback?next=validate`, skipBrowserRedirect: true },
  });
  app = harness({ env: { ENABLE_GOOGLE_AUTH: 'true' } });
  await app.fetch(request('/api/auth/google?next=https://evil.example', { headers: { 'Sec-Fetch-Site': 'same-origin' } }));
  assert.equal(app.calls.find(call => call.name === 'signInWithOAuth').args.options.redirectTo, `${ORIGIN}/api/auth/callback`);
  app = harness({ env: { ENABLE_GOOGLE_AUTH: 'true' } });
  response = await app.fetch(request('/api/auth/callback?code=abc123&next=validate', { headers: { Cookie: '__Host-catalog-auth-code-verifier=verifier' } }));
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('Location'), `${ORIGIN}/?validate=1`);
  app = harness({ env: { ENABLE_GOOGLE_AUTH: 'true' } });
  response = await app.fetch(request('/api/auth/callback?code=abc123&next=https://evil.example', { headers: { Cookie: '__Host-catalog-auth-code-verifier=verifier' } }));
  assert.equal(response.headers.get('Location'), `${ORIGIN}/`);
});

test('review map and AI labels are public, validated and contain no identities', async () => {
  const responses = { review_map_ai: [ID], review_map_class_reviews: [ID], review_map_research_grade: [ID], review_map_reviewers: { [ID]: 2 }, article_ai_labels: { A: { labels: [{ term: 'Shaping', kind: 'process', support: 'secret' }], article_kind: 'empirical' }, B: { labels: [], article_kind: 'empirical' } } };
  const app = harness({ rpc: name => responses[name] !== undefined ? { data: responses[name], error: null } : undefined });
  assert.deepEqual(await (await app.fetch(request('/api/review-map?part=ai'))).json(), [ID]);
  assert.deepEqual(await (await app.fetch(request('/api/review-map?part=reviewers'))).json(), { [ID]: 2 });
  assert.deepEqual(await (await app.fetch(request('/api/review-map?part=class'))).json(), [ID]);
  assert.deepEqual(await (await app.fetch(request('/api/review-map?part=grade'))).json(), [ID]);
  assert.deepEqual(await (await app.fetch(request(`/api/articles/${ID}/ai`))).json(), { A: { labels: [{ term: 'Shaping', kind: 'process' }], article_kind: 'empirical' }, B: { labels: [], article_kind: 'empirical' } });
  assert.ok(app.calls.filter(call => call.name.startsWith('review_map') || call.name === 'article_ai_labels').every(call => call.kind === 'anon'), 'public reads use the anonymous client');
  await expectError(await app.fetch(request('/api/review-map')), 400);
  await expectError(await app.fetch(request('/api/articles/not-a-uuid/ai')), 400);
  const bad = harness({ rpc: name => name === 'review_map_reviewers' ? { data: { 'not-a-uuid': 1 }, error: null } : undefined });
  await expectError(await bad.fetch(request('/api/review-map?part=reviewers')), 503);
  const readonly = harness({ env: { READONLY_PREVIEW: 'true' } });
  assert.deepEqual(await (await readonly.fetch(request('/api/review-map?part=ai'))).json(), { available: false });
});

test('contributor profiles: own profile needs sign-in, public profile is validated and stripped', async () => {
  const summary = { display_name: 'Pat Reviewer', public_id: ID, public_credit: true, first_review: '2026-12', research_grade: 1,
    reviews: { completed: 3, confirmed: 2, changed: 1, insufficient: 0, articles: 3 }, label_types: { process: 4, principle: 2 },
    top_processes: [{ term: 'Shaping', count: 2, extra: 'x' }], top_principles: [{ term: 'Reinforcement', count: 2 }],
    accepted: { corrections: 0, terms: 1, definitions: 0 }, email: 'pat@example.org', user_id: 'secret' };
  const app = harness({ rpc: name => ['my_contributor_profile', 'contributor_profile'].includes(name) ? { data: summary, error: null } : undefined });
  const own = await (await app.fetch(request('/api/profile/summary'))).json();
  assert.equal(own.public_credit, true);
  assert.equal(own.research_grade, 1);
  assert.deepEqual(own.top_processes, [{ term: 'Shaping', count: 2 }]);
  assert.ok(!('email' in own) && !('user_id' in own));
  assert.ok(app.calls.filter(call => call.name === 'my_contributor_profile').every(call => call.kind === 'server'));
  const pub = await (await app.fetch(request(`/api/contributors/${ID}`))).json();
  assert.ok(!('public_credit' in pub) && !('email' in pub) && !('user_id' in pub));
  assert.equal(pub.display_name, 'Pat Reviewer');
  assert.ok(app.calls.filter(call => call.name === 'contributor_profile').every(call => call.kind === 'anon'), 'public profiles use the anonymous client');
  await expectError(await app.fetch(request('/api/contributors/not-a-uuid')), 400);
  const none = harness({ rpc: name => name === 'contributor_profile' ? { data: null, error: null } : undefined });
  await expectError(await none.fetch(request(`/api/contributors/${ID}`)), 404, 'NOT_FOUND');
  const bad = harness({ rpc: name => name === 'contributor_profile' ? { data: { ...summary, research_grade: -1 }, error: null } : undefined });
  await expectError(await bad.fetch(request(`/api/contributors/${ID}`)), 503);
  const missing = harness({ user: null });
  await expectError(await missing.fetch(request('/api/profile/summary')), 401, 'UNAUTHENTICATED');
  assert.equal(missing.calls.some(call => call.name === 'my_contributor_profile'), false);
  const readonly = harness({ env: { READONLY_PREVIEW: 'true' } });
  await expectError(await readonly.fetch(request(`/api/contributors/${ID}`)), 404, 'NOT_FOUND');
});

test('article human reviews: public list for visitors, signed-in view via account, fields stripped', async () => {
  const record = { count: 1, reviewers: 1, class_reviews: 1, research_grade: false, agreed_labels: null,
    ai: { A: { labels: [{ term: 'Radial-Arm Maze', kind: 'apparatus', support: 'x' }], article_kind: 'empirical' } },
    reviews: [{ reviewer: 'Pat', public_id: ID, month: '2026-12', outcome: 'changed', labels: [{ term: 'Shaping', kind: 'process' }], added: ['Shaping'], removed: ['Radial-Arm Maze'], agrees: false, notes: 'private', user_id: 'secret' }] };
  const app = harness({ rpc: name => ['article_reviews', 'article_reviews_for_me'].includes(name) ? { data: { ...record, hidden: false, reviewed_by_me: name === 'article_reviews_for_me' }, error: null } : undefined });
  const pub = await (await app.fetch(request(`/api/articles/${ID}/reviews`))).json();
  assert.equal(pub.reviews[0].reviewer, 'Pat');
  assert.ok(!('notes' in pub.reviews[0]) && !('user_id' in pub.reviews[0]) && !('support' in pub.ai.A.labels[0]));
  assert.ok(app.calls.filter(call => call.name === 'article_reviews').every(call => call.kind === 'anon'), 'public list uses the anonymous client');
  const mine = await (await app.fetch(request(`/api/articles/${ID}/reviews/mine`))).json();
  assert.equal(mine.reviewed_by_me, true);
  assert.ok(app.calls.filter(call => call.name === 'article_reviews_for_me').every(call => call.kind === 'server'));
  await expectError(await app.fetch(request('/api/articles/not-a-uuid/reviews')), 400);
  const missing = harness({ user: null });
  await expectError(await missing.fetch(request(`/api/articles/${ID}/reviews/mine`)), 401, 'UNAUTHENTICATED');
  const none = harness({ rpc: name => name === 'article_reviews' ? { data: null, error: null } : undefined });
  await expectError(await none.fetch(request(`/api/articles/${ID}/reviews`)), 404, 'NOT_FOUND');
  const bad = harness({ rpc: name => name === 'article_reviews' ? { data: { ...record, reviews: [{ ...record.reviews[0], outcome: 'hacked' }] }, error: null } : undefined });
  await expectError(await bad.fetch(request(`/api/articles/${ID}/reviews`)), 503);
  const readonly = harness({ env: { READONLY_PREVIEW: 'true' } });
  assert.deepEqual(await (await readonly.fetch(request(`/api/articles/${ID}/reviews`))).json(), { available: false });
});

test('walkthrough video answers byte ranges; email image may be shown cross-origin', async () => {
  const video = new Uint8Array(1000).map((_, i) => i % 256);
  const assets = { fetch: async req => new URL(req.url).pathname === '/walkthrough.mp4'
    ? new Response(video, { headers: { 'Content-Type': 'video/mp4' } })
    : new Response('png', { headers: { 'Content-Type': 'image/png' } }) };
  const app = harness({ env: { ASSETS: assets } });
  let response = await app.fetch(request('/walkthrough.mp4', { headers: { Range: 'bytes=0-99' } }));
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('Content-Range'), 'bytes 0-99/1000');
  assert.equal(response.headers.get('Accept-Ranges'), 'bytes');
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [...video.slice(0, 100)]);
  response = await app.fetch(request('/walkthrough.mp4', { headers: { Range: 'bytes=900-' } }));
  assert.equal(response.headers.get('Content-Range'), 'bytes 900-999/1000');
  response = await app.fetch(request('/walkthrough.mp4', { headers: { Range: 'bytes=-10' } }));
  assert.equal(response.headers.get('Content-Range'), 'bytes 990-999/1000');
  response = await app.fetch(request('/walkthrough.mp4', { headers: { Range: 'bytes=5000-' } }));
  assert.equal(response.status, 416);
  assert.equal(response.headers.get('Content-Range'), 'bytes */1000');
  response = await app.fetch(request('/walkthrough.mp4'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Accept-Ranges'), 'bytes');
  assert.equal((await response.arrayBuffer()).byteLength, 1000);
  assert.equal((await app.fetch(request('/walkthrough-email.png'))).headers.get('Cross-Origin-Resource-Policy'), 'cross-origin');
  assert.equal((await app.fetch(request('/index.html'))).headers.get('Cross-Origin-Resource-Policy'), 'same-origin');
});
