import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCookieHeader, serializeCookieHeader } from '@supabase/ssr';
import { createWorker } from '../../worker/index.mjs';

const ORIGIN = 'https://catalog.example';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const ARTICLE_ID = '11111111-1111-4111-8111-111111111111';
const USER = { id: USER_ID, email: 'reader@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const PROFILE = { display_name: 'Verified Reader', public_credit: false, role: 'contributor' };
const env = {
  ENVIRONMENT: 'production', APP_ORIGIN: ORIGIN, PRIVACY_READY: 'true',
  SUPABASE_URL: 'https://project.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_only',
  AUTH_LIMITER: { limit: async () => ({ success: true }) }, ENABLE_GITHUB_AUTH: 'true',
};

function token(expiresIn = 3600) {
  const encode = data => Buffer.from(JSON.stringify(data)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: USER_ID, aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + expiresIn })}.mock-signature`;
}

function session(accessToken = token()) {
  return { access_token: accessToken, refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600, user: USER };
}

function cookieHeader(response) {
  return response.headers.getSetCookie().filter(value => !value.includes('Max-Age=0')).map(value => value.split(';')[0]).join('; ');
}

function sessionCookie(value = session()) {
  return `__Host-catalog-auth=base64-${Buffer.from(JSON.stringify({ ...value, expires_at: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}`;
}

function applyResponseCookies(current, response) {
  const jar = new Map(parseCookieHeader(current).map(({ name, value }) => [name, value]));
  for (const header of response.headers.getSetCookie()) {
    const [{ name, value }] = parseCookieHeader(header.split(';', 1)[0]);
    if (/Max-Age=0(?:;|$)/.test(header)) jar.delete(name);
    else jar.set(name, value);
  }
  return [...jar].map(([name, value]) => serializeCookieHeader(name, value)).join('; ');
}

async function pkceChallenge(verifier) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return Buffer.from(digest).toString('base64url');
}

function post(path, body, cookie = '') {
  return new Request(`${ORIGIN}${path}`, {
    method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(body),
  });
}

test('installed official SDKs round-trip OTP cookies and authenticate RPCs using the verified session', async () => {
  const calls = [];
  const accessToken = token();
  const worker = createWorker({ fetch: async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const headers = new Headers(init.headers);
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path: url.pathname, search: url.search, headers, body });
    assert.equal(url.origin, env.SUPABASE_URL);
    if (url.pathname === '/auth/v1/verify') {
      assert.equal(body.email, USER.email);
      assert.equal(body.token, '123456');
      assert.equal(body.type, 'email');
      return Response.json(session(accessToken));
    }
    if (url.pathname === '/auth/v1/user') {
      assert.equal(headers.get('Authorization'), `Bearer ${accessToken}`);
      return Response.json(USER);
    }
    if (url.pathname === '/rest/v1/rpc/catalog_session_profile') {
      assert.equal(headers.get('Authorization'), `Bearer ${accessToken}`);
      assert.equal(headers.get('apikey'), env.SUPABASE_PUBLISHABLE_KEY);
      return Response.json(PROFILE);
    }
    if (url.pathname === '/rest/v1/rpc/my_proposals') {
      assert.equal(headers.get('Authorization'), `Bearer ${accessToken}`);
      return Response.json([{ id: ARTICLE_ID, status: 'pending' }]);
    }
    if (url.pathname === '/auth/v1/logout') {
      assert.equal(headers.get('Authorization'), `Bearer ${accessToken}`);
      assert.equal(url.searchParams.get('scope'), 'local');
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected mock path: ${url.pathname}`);
  } });
  const verify = await worker.fetch(post('/api/auth/verify', { email: USER.email, token: '123456' }), env);
  assert.equal(verify.status, 200);
  const result = await verify.json();
  assert.deepEqual(result, { user: { id: USER_ID, email: USER.email, displayName: PROFILE.display_name, publicCredit: false, role: 'contributor' } });
  assert.doesNotMatch(JSON.stringify(result), /access_token|refresh_token|test-refresh/);
  assert.ok(verify.headers.getSetCookie().length > 0);
  assert.ok(verify.headers.getSetCookie().every(value => /HttpOnly/.test(value) && /Secure/.test(value) && /SameSite=Lax/.test(value)));
  const cookies = cookieHeader(verify);
  const read = await worker.fetch(new Request(`${ORIGIN}/api/proposals`, { headers: { Cookie: cookies } }), env);
  assert.equal(read.status, 200);
  assert.deepEqual(await read.json(), [{ id: ARTICLE_ID, status: 'pending' }]);
  const logout = await worker.fetch(post('/api/auth/logout', {}, cookies), env);
  assert.equal(logout.status, 200);
  assert.ok(logout.headers.getSetCookie().every(value => value.includes('Max-Age=0')));
  assert.ok(calls.filter(call => call.path === '/auth/v1/user').length >= 3);
});

test('installed SSR SDK issues an OAuth PKCE challenge and exchanges its HttpOnly verifier', async () => {
  const accessToken = token();
  let exchanged;
  const worker = createWorker({ fetch: async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (url.pathname === '/auth/v1/token') {
      assert.equal(url.searchParams.get('grant_type'), 'pkce');
      exchanged = JSON.parse(init.body);
      return Response.json(session(accessToken));
    }
    if (url.pathname === '/auth/v1/user') return Response.json(USER);
    if (url.pathname === '/rest/v1/rpc/catalog_session_profile') return Response.json(PROFILE);
    throw new Error(`Unexpected mock path: ${url.pathname}`);
  } });
  const start = await worker.fetch(new Request(`${ORIGIN}/api/auth/github`, { headers: { 'Sec-Fetch-Site': 'same-origin' } }), env);
  assert.equal(start.status, 303);
  const location = new URL(start.headers.get('Location'));
  assert.equal(location.searchParams.get('provider'), 'github');
  assert.equal(location.searchParams.get('code_challenge_method'), 's256');
  assert.ok(location.searchParams.get('code_challenge'));
  assert.equal(location.searchParams.get('redirect_to'), `${ORIGIN}/api/auth/callback`);
  const finish = await worker.fetch(new Request(`${ORIGIN}/api/auth/callback?code=mock-code`, { headers: { Cookie: cookieHeader(start) } }), env);
  assert.equal(finish.status, 303);
  assert.equal(finish.headers.get('Location'), `${ORIGIN}/`);
  assert.equal(exchanged.auth_code, 'mock-code');
  assert.ok(exchanged.code_verifier);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(exchanged.code_verifier));
  assert.equal(Buffer.from(digest).toString('base64url'), location.searchParams.get('code_challenge'));
});

test('installed SDK handles provider rejection of a mismatched verifier without changing the established session', async () => {
  const originalToken = token();
  const originalCookie = sessionCookie(session(originalToken));
  const paths = [];
  let expectedChallenge;
  let rejected = false;
  const worker = createWorker({ fetch: async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    paths.push(url.pathname);
    if (url.pathname === '/auth/v1/token') {
      assert.equal(url.searchParams.get('grant_type'), 'pkce');
      const body = JSON.parse(init.body);
      assert.equal(body.auth_code, 'code-for-first-flow');
      rejected = await pkceChallenge(body.code_verifier) !== expectedChallenge;
      assert.equal(rejected, true);
      return Response.json({ code: 'bad_code_verifier', message: 'private provider diagnostic: verifier mismatch' }, { status: 400 });
    }
    if (url.pathname === '/auth/v1/user') {
      assert.equal(new Headers(init.headers).get('Authorization'), `Bearer ${originalToken}`);
      return Response.json(USER);
    }
    if (url.pathname === '/rest/v1/rpc/catalog_session_profile') return Response.json(PROFILE);
    throw new Error(`Unexpected mock path: ${url.pathname}`);
  } });
  const start = () => worker.fetch(new Request(`${ORIGIN}/api/auth/github`, {
    headers: { 'Sec-Fetch-Site': 'same-origin' },
  }), env);
  const first = await start();
  const otherBrowser = await start();
  expectedChallenge = new URL(first.headers.get('Location')).searchParams.get('code_challenge');
  assert.notEqual(expectedChallenge, new URL(otherBrowser.headers.get('Location')).searchParams.get('code_challenge'));
  const response = await worker.fetch(new Request(`${ORIGIN}/api/auth/callback?code=code-for-first-flow`, {
    headers: { Cookie: `${originalCookie}; ${cookieHeader(otherBrowser)}`, 'Sec-Fetch-Site': 'cross-site' },
  }), env);
  assert.equal(response.status, 400);
  assert.equal(rejected, true);
  assert.deepEqual(paths, ['/auth/v1/token']);
  assert.doesNotMatch(await response.text(), /private provider diagnostic/);
  assert.ok(response.headers.getSetCookie().every(value => value.includes('-code-verifier') && value.includes('Max-Age=0')));
  const remaining = applyResponseCookies(`${originalCookie}; ${cookieHeader(otherBrowser)}`, response);
  assert.equal(remaining, originalCookie);
  const stillSignedIn = await worker.fetch(new Request(`${ORIGIN}/api/session`, { headers: { Cookie: remaining } }), env);
  assert.equal(stillSignedIn.status, 200);
  assert.equal((await stillSignedIn.json()).user.id, USER_ID);
});

test('installed SDK handles provider rejection of a replayed code and preserves the successful session', async () => {
  let expectedChallenge;
  let consumed = false;
  let exchanges = 0;
  let rejections = 0;
  let userLookups = 0;
  const accessToken = token();
  const worker = createWorker({ fetch: async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (url.pathname === '/auth/v1/token') {
      const body = JSON.parse(init.body);
      assert.equal(body.auth_code, 'one-use-code');
      assert.equal(await pkceChallenge(body.code_verifier), expectedChallenge);
      exchanges++;
      if (consumed) {
        rejections++;
        return Response.json({ code: 'flow_state_not_found', message: 'private provider diagnostic: code was already consumed' }, { status: 400 });
      }
      consumed = true;
      return Response.json(session(accessToken));
    }
    if (url.pathname === '/auth/v1/user') { userLookups++; return Response.json(USER); }
    if (url.pathname === '/rest/v1/rpc/catalog_session_profile') return Response.json(PROFILE);
    throw new Error(`Unexpected mock path: ${url.pathname}`);
  } });
  const start = await worker.fetch(new Request(`${ORIGIN}/api/auth/github`, { headers: { 'Sec-Fetch-Site': 'same-origin' } }), env);
  expectedChallenge = new URL(start.headers.get('Location')).searchParams.get('code_challenge');
  const verifierCookie = cookieHeader(start);
  const callback = cookies => worker.fetch(new Request(`${ORIGIN}/api/auth/callback?code=one-use-code`, {
    headers: { Cookie: cookies, 'Sec-Fetch-Site': 'cross-site' },
  }), env);
  const first = await callback(verifierCookie);
  assert.equal(first.status, 303);
  const established = applyResponseCookies(verifierCookie, first);
  assert.doesNotMatch(established, /-code-verifier/);
  assert.equal(userLookups, 1);
  // A stale callback can still carry its original verifier; the provider must reject the consumed code.
  const replay = await callback(`${established}; ${verifierCookie}`);
  assert.equal(replay.status, 400);
  assert.equal(exchanges, 2);
  assert.equal(rejections, 1);
  assert.equal(userLookups, 1);
  assert.doesNotMatch(await replay.text(), /private provider diagnostic/);
  assert.equal(applyResponseCookies(`${established}; ${verifierCookie}`, replay), established);
  const withoutVerifier = await callback(established);
  assert.equal(withoutVerifier.status, 400);
  assert.equal(withoutVerifier.headers.get('Set-Cookie'), null);
  assert.equal(exchanges, 2);
  const sessionResponse = await worker.fetch(new Request(`${ORIGIN}/api/session`, { headers: { Cookie: established } }), env);
  assert.equal(sessionResponse.status, 200);
  assert.equal((await sessionResponse.json()).user.id, USER_ID);
});

test('installed SDK rejects a forged JWT through getUser before any profile or proposal RPC', async () => {
  const forgedToken = token();
  const forgedCookie = sessionCookie({ ...session(forgedToken), user: { ...USER, role: 'admin' } });
  const calls = [];
  const worker = createWorker({ fetch: async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    calls.push(url.pathname);
    assert.equal(url.pathname, '/auth/v1/user');
    assert.equal(new Headers(init.headers).get('Authorization'), `Bearer ${forgedToken}`);
    return Response.json({ code: 'bad_jwt', message: 'private signing-key diagnostic' }, { status: 401 });
  } });
  const current = await worker.fetch(new Request(`${ORIGIN}/api/session`, { headers: { Cookie: forgedCookie } }), env);
  assert.equal(current.status, 200);
  assert.deepEqual(await current.json(), { user: null });
  for (const req of [post('/api/proposals', {}, forgedCookie), new Request(`${ORIGIN}/api/profile`, {
    method: 'PATCH', headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: forgedCookie },
    body: JSON.stringify({ displayName: 'Forged', publicCredit: true }),
  })]) {
    const response = await worker.fetch(req, env);
    assert.equal(response.status, 401);
    assert.doesNotMatch(await response.text(), /private signing-key diagnostic/);
  }
  assert.deepEqual(calls, ['/auth/v1/user', '/auth/v1/user', '/auth/v1/user']);
});

test('installed SDK anonymous getUser responses cannot authorize profile or proposal RPCs', async () => {
  // Even a cookie claiming a permanent user cannot override the provider's fresh anonymous status.
  const cookie = sessionCookie();
  const calls = [];
  const worker = createWorker({ fetch: async input => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    calls.push(url.pathname);
    assert.equal(url.pathname, '/auth/v1/user');
    return Response.json({ ...USER, is_anonymous: true });
  } });
  const current = await worker.fetch(new Request(`${ORIGIN}/api/session`, { headers: { Cookie: cookie } }), env);
  assert.equal(current.status, 200);
  assert.deepEqual(await current.json(), { user: null });
  const proposal = await worker.fetch(post('/api/proposals', {}, cookie), env);
  assert.equal(proposal.status, 401);
  const profile = await worker.fetch(new Request(`${ORIGIN}/api/profile`, {
    method: 'PATCH', headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ displayName: 'Anonymous', publicCredit: true }),
  }), env);
  assert.equal(profile.status, 401);
  assert.deepEqual(calls, ['/auth/v1/user', '/auth/v1/user', '/auth/v1/user']);
});

test('installed SDK performs anonymous public RPCs without browser cookies or authorization', async () => {
  let headers;
  const worker = createWorker({ fetch: async (_input, init) => {
    headers = new Headers(init.headers);
    return Response.json([{ id: ARTICLE_ID, title: 'Public' }]);
  } });
  const response = await worker.fetch(new Request(`${ORIGIN}/api/catalog`, { headers: { Cookie: '__Host-catalog-auth=forged', Authorization: 'Bearer forged' } }), env);
  assert.equal(response.status, 200);
  assert.equal(headers.get('Cookie'), null);
  assert.notEqual(headers.get('Authorization'), 'Bearer forged');
  assert.equal(headers.get('apikey'), env.SUPABASE_PUBLISHABLE_KEY);
});

test('real SDK refreshes an expired cookie through the bounded transport', async () => {
  const freshToken = token();
  let refreshes = 0;
  const expired = { ...session(token(-60)), expires_at: Math.floor(Date.now() / 1000) - 60 };
  const cookie = `__Host-catalog-auth=base64-${Buffer.from(JSON.stringify(expired)).toString('base64url')}`;
  const worker = createWorker({ fetch: async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (url.pathname === '/auth/v1/token') {
      assert.equal(url.searchParams.get('grant_type'), 'refresh_token');
      assert.equal(JSON.parse(init.body).refresh_token, 'test-refresh-token');
      refreshes++;
      return Response.json(session(freshToken));
    }
    if (url.pathname === '/auth/v1/user') return Response.json(USER);
    if (url.pathname === '/rest/v1/rpc/catalog_session_profile') return Response.json(PROFILE);
    throw new Error(`Unexpected mock path: ${url.pathname}`);
  } });
  const response = await worker.fetch(new Request(`${ORIGIN}/api/session`, { headers: { Cookie: cookie } }), env);
  assert.equal(response.status, 200);
  assert.equal(refreshes, 1);
  assert.match(response.headers.get('Set-Cookie'), /HttpOnly/);
  assert.match(response.headers.get('Cache-Control'), /no-store/);
});

test('SDK transport and overall deadline abort stalled requests and never leak upstream errors', async () => {
  let signal;
  const worker = createWorker({ timeoutMs: 30, upstreamTimeoutMs: 10, fetch: async (_input, init) => {
    signal = init.signal;
    return new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('private network diagnostic')), { once: true }));
  } });
  const response = await worker.fetch(new Request(`${ORIGIN}/api/catalog`), env);
  assert.ok([503, 504].includes(response.status));
  assert.equal(signal.aborted, true);
  assert.doesNotMatch(await response.text(), /private network diagnostic/);
});
