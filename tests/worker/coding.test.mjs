import test from 'node:test';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { createWorker } from '../../worker/index.mjs';

const ORIGIN = 'https://catalog.example';
const TASK = '11111111-1111-4111-8111-111111111111';
const ARTICLE = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const REQUEST = '44444444-4444-4444-8444-444444444444';
const OTHER = '55555555-5555-4555-8555-555555555555';
const A = '66666666-6666-4666-8666-666666666666';
const B = '77777777-7777-4777-8777-777777777777';
const HASH = 'a'.repeat(64), REVIEW_HASH = 'b'.repeat(64), NOW = '2026-11-14T18:00:00.000Z';
const USER = { id: USER_ID, email: 'student@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: { role: 'admin' }, created_at: NOW };
const TOKEN = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: USER_ID, aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.mock-signature`;
const COOKIE = `__Host-catalog-auth=base64-${Buffer.from(JSON.stringify({ access_token: TOKEN, refresh_token: 'private-refresh', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER })).toString('base64url')}`;
const PAIR = ['A', 'B'].map((pass, i) => ({ pass, assignment_id: i ? B : A, reviewer_id: `independent-${pass}`,
  review_hash: i ? REVIEW_HASH : HASH, review: { uuid: ARTICLE, pass, assignment_id: i ? B : A, reviewer_id: `independent-${pass}`,
    labels: [{ term: 'Private AI label', kind: 'process', role: 'focal', finding: 'implemented', locator: 'p. 2', support: 'Private supporting prose' }],
    article_kind: 'empirical', disposition: 'provisional', candidates: [], empty_reasons: { processes: '', principles: 'No evidence', other_tags: 'No evidence' }, gaps: ['Abstract only'], inspected_coverage: 'Abstract' } }));
const ASSESSMENT = { labels: [], candidates: [], article_kind: 'undetermined', disposition: 'insufficient_source',
  empty_reasons: { processes: 'No qualifying evidence.', principles: 'No qualifying evidence.', other_tags: 'No qualifying evidence.' }, gaps: ['Need full text.'],
  inspected_coverage: 'Primary abstract inspected.', evidence: { basis: 'abstract', locator: 'Abstract', source_url: 'https://journal.example/article', rationale: 'Source is limited.' },
  prior_exposure: { canonical: false, ai: false }, source_alignment: 'packet_text', ai_feedback: [] };
const BINDINGS = { uuid: ARTICLE, title: 'Assigned article', evidence_hash: HASH, citation_hash: HASH, vocabulary_hash: HASH, protocol_hash: HASH,
  codebook_hash: HASH, evidence_tier: 'verified_abstract', article_version: 3 };
const input = (phase = 'baseline', overrides = {}) => ({ taskId: TASK, bindingKey: HASH, articleVersion: 3,
  ...(phase === 'reveal' ? {} : { requestId: phase === 'assisted' ? OTHER : REQUEST, assessment: phase === 'assisted'
    ? { ...structuredClone(ASSESSMENT), prior_exposure: { canonical: false, ai: true }, ai_feedback: PAIR.map(row => ({ pass: row.pass, review_hash: row.review_hash, outcome: 'insufficient', rationale: 'Need the full text.' })) }
    : structuredClone(ASSESSMENT) }), ...overrides });

function harness(options = {}) {
  const calls = [], limits = [];
  const state = { baseline: false, revealed: null, history: [], ...options.state };
  const env = { ENVIRONMENT: 'production', APP_ORIGIN: ORIGIN, PRIVACY_READY: 'true', ENABLE_CODING: 'true',
    SUPABASE_URL: 'https://project.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_only',
    SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_never_use',
    AUTH_LIMITER: { limit: async value => { limits.push(value); return { success: options.rateLimited !== true || !value.key.startsWith('catalog:user:') }; } }, ...options.env };
  function task() {
    return { id: TASK, article_id: ARTICLE, article_version: 3, binding_key: HASH,
      citation: { id: ARTICLE, title: 'Assigned article', authors: 'Author, A.', year: 2025, journal: 'Journal', volume: null, issue: null, pages: '1–4', url: 'https://journal.example/article', doi: '10.1234/article' },
      source: { url: 'https://journal.example/article', tier: 'verified_abstract', coverage: 'Primary abstract; full text unavailable.', text: 'Manifest-authorized primary abstract.',
        redistribution: { allowed: true, license: 'CC BY 4.0' }, path: '/Users/private/source.txt' },
      method: { protocol: 'Read the source independently.', codebook: { labels: {} }, vocabulary: { Process: 'process' } },
      baseline_saved: state.baseline, revealed_at: state.revealed, stale: false,
      ...(state.history.length ? { human_assessments: state.history } : {}),
      // Upstream private keys are never part of the pre-reveal projection.
      assessments: PAIR, labels: ['Private AI label'], user_id: OTHER, ...structuredClone(options.task || {}) };
  }
  const worker = createWorker({ upstreamTimeoutMs: options.upstreamTimeoutMs ?? 8000, fetch: async (url, init) => {
    const parsed = new URL(typeof url === 'string' ? url : url.url), headers = new Headers(init.headers), args = init.body ? JSON.parse(init.body) : null;
    const path = parsed.pathname;
    calls.push({ path, args, headers });
    assert.equal(parsed.origin, env.SUPABASE_URL);
    assert.equal(headers.get('Authorization'), `Bearer ${TOKEN}`);
    assert.equal(headers.get('apikey'), env.SUPABASE_PUBLISHABLE_KEY);
    assert.doesNotMatch([...headers.values()].join(' '), /sb_secret|private-refresh/);
    if (path === '/auth/v1/user') return options.forged
      ? Response.json({ code: 'bad_jwt', message: 'Private signing diagnostic' }, { status: 401 })
      : Response.json({ ...USER, ...(options.anonymous ? { is_anonymous: true } : {}) });
    const name = path.split('/').at(-1);
    if (name === 'catalog_session_profile') return Response.json({ id: USER_ID, role: 'contributor', display_name: 'Student', public_credit: false });
    if (options.rpc) {
      const response = await options.rpc(name, args);
      if (response !== undefined) return response;
    }
    if (name === 'coding_tasks') {
      const rows = options.tasks || [task()], found = args.p_after_task_id === null ? -1 : rows.findIndex(row => row.id === args.p_after_task_id);
      if (args.p_after_task_id !== null && found === -1) return Response.json({ code: '42501', message: 'Private cursor belongs to other user' }, { status: 403 });
      const page = rows.slice(found + 1, found + 1 + args.p_limit);
      return Response.json({ tasks: page, next_cursor: found + 1 + args.p_limit < rows.length ? page.at(-1).id : null, total: rows.length });
    }
    if (name === 'coding_task') return args.p_task_id === TASK ? Response.json(task()) : Response.json({ code: 'P0002', message: 'Other user private assignment' }, { status: 404 });
    if (name === 'save_coding_baseline' || name === 'save_coding_assisted') {
      const phase = name.endsWith('baseline') ? 'baseline' : 'assisted';
      const prior = state.history.find(row => row.request_id === args.p_request_id);
      if (prior) {
        if (prior.phase !== phase || !isDeepStrictEqual(prior.assessment, args.p_assessment)) return Response.json({ code: '22023', message: 'Conflicting saved request' }, { status: 400 });
        return Response.json({ id: prior.id, task_id: TASK, phase, created_at: prior.created_at });
      }
      if (state.history.some(row => row.phase === phase)) return Response.json({ code: '23505', message: 'Immutable phase exists' }, { status: 409 });
      const row = { id: phase === 'baseline' ? REQUEST : OTHER, request_id: args.p_request_id, phase, assessment: structuredClone(args.p_assessment), created_at: NOW };
      state.history.push(row);
      if (phase === 'baseline') state.baseline = true;
      if (options.lostSaveResponse && state.history.length === 1) return Response.json({ code: 'XX000', message: 'Committed response lost' }, { status: 500 });
      return Response.json({ id: row.id, task_id: TASK, phase, created_at: NOW, user_id: USER_ID });
    }
    if (name === 'reveal_coding_ai') {
      state.revealed = NOW;
      return Response.json({ task_id: TASK, binding_key: HASH, article_version: 3, revealed_at: NOW, assessments: PAIR, user_id: USER_ID });
    }
    throw Error(`Unexpected mocked RPC ${name}`);
  } });
  return { calls, limits, state, env, fetch: (path, { method = 'GET', body, headers = {}, cookie = COOKIE, origin = ORIGIN } = {}) => worker.fetch(new Request(`${origin}${path}`, {
    method, headers: { Cookie: cookie, Authorization: 'Bearer ignored-client-token', 'CF-Connecting-IP': '192.0.2.1',
      ...(method === 'POST' ? { Origin: origin, 'Content-Type': 'application/json' } : {}), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), env) };
}
async function error(response, status, code) {
  assert.equal(response.status, status); assert.match(response.headers.get('Cache-Control'), /no-store/);
  assert.equal(response.headers.get('CDN-Cache-Control'), 'no-store'); assert.equal(response.headers.get('Cloudflare-CDN-Cache-Control'), 'no-store');
  const body = await response.json(); if (code) assert.equal(body.error.code, code);
  assert.doesNotMatch(JSON.stringify(body), /Private AI label|Private signing|private assignment|sb_secret|private-refresh|\/Users\//);
  return body;
}

test('validation exposure blocks a new false-blind baseline while preserving exact original receipt replays', async () => {
  const task = { known_ai_exposure: false };
  const app = harness({ task });
  const original = await app.fetch('/api/coding/baseline', { method: 'POST', body: input() });
  assert.equal(original.status, 201);
  const receipt = await original.json();
  task.known_ai_exposure = true;
  const replay = await app.fetch('/api/coding/baseline', { method: 'POST', body: input() });
  assert.equal(replay.status, 201); assert.deepEqual(await replay.json(), receipt);
  assert.equal(app.state.history[0].assessment.prior_exposure.ai, false);
  await error(await app.fetch('/api/coding/baseline', { method: 'POST', body: input('baseline', { requestId: OTHER }) }), 409, 'KNOWN_AI_EXPOSURE');
  const fresh = harness({ task: { known_ai_exposure: true } });
  const value = input(); value.assessment.prior_exposure.ai = true;
  assert.equal((await fresh.fetch('/api/coding/baseline', { method: 'POST', body: value })).status, 201);
  assert.equal((await (await fresh.fetch('/api/coding/task?task_id=' + TASK)).json()).known_ai_exposure, true);
  await error(await harness({ task: { known_ai_exposure: 'yes' } }).fetch('/api/coding/tasks'), 503, 'INVALID_CODING_RESPONSE');
});

test('coding stays disabled by default and preserves preview/privacy launch gates without making hosted calls', async () => {
  for (const [env, status, code] of [[{ ENABLE_CODING: undefined }, 404, 'CODING_DISABLED'], [{ ENABLE_CODING: 'false' }, 404, 'CODING_DISABLED'],
    [{ READONLY_PREVIEW: 'true' }, 503, 'READ_ONLY'], [{ PRIVACY_READY: 'false' }, 503, 'PRIVACY_NOT_READY'], [{ ENABLE_CODING: 'yes' }, 503, 'CONFIGURATION_ERROR']]) {
    const app = harness({ env }); await error(await app.fetch('/api/coding/tasks'), status, code); assert.deepEqual(app.calls, []);
  }
});

test('coding config signal is explicit and never overrides existing privacy/read-only gates', async () => {
  assert.equal((await (await harness().fetch('/api/config')).json()).codingEnabled, true);
  assert.equal((await (await harness({ env: { ENABLE_CODING: 'false' } }).fetch('/api/config')).json()).codingEnabled, false);
  assert.equal((await (await harness({ env: { PRIVACY_READY: 'false' } }).fetch('/api/config')).json()).codingEnabled, false);
  assert.equal((await (await harness({ env: { READONLY_PREVIEW: 'true' } }).fetch('/api/config')).json()).codingEnabled, false);
  assert.equal((await (await harness({ env: { ENABLE_CODING: undefined } }).fetch('/api/config')).json()).codingEnabled, undefined);
});

test('private coding reads verify cookie user and forward only that token; lists/tasks never expose private AI or local pointers', async () => {
  const app = harness();
  for (const path of ['/api/coding/tasks', `/api/coding/task?task_id=${TASK}`]) {
    const response = await app.fetch(path); assert.equal(response.status, 200); assert.match(response.headers.get('Vary'), /Cookie/);
    assert.match(response.headers.get('Cache-Control'), /no-store/); assert.equal(response.headers.get('ETag'), null);
    const data = await response.json(), row = path.endsWith('tasks') ? data.tasks[0] : data;
    assert.equal(row.id, TASK); assert.doesNotMatch(JSON.stringify(data), /Private AI label|private\/source|user_id|assessments|reviewer_id/);
    if (path.endsWith('tasks')) { assert.equal(row.source, undefined); assert.equal(row.method, undefined); }
    else assert.equal(row.source.text, 'Manifest-authorized primary abstract.');
  }
  assert.equal(app.calls.filter(row => row.path === '/auth/v1/user').length, 2);
  assert.equal(app.calls.filter(row => row.path.endsWith('catalog_session_profile')).length, 2);
  assert.ok(app.limits.some(row => row.key.startsWith('catalog:user:')));
});

test('preserved blank author placeholders cannot break an assigned task page or detail', async () => {
  // Canonical183017fd-4775-4524-8851-a926a0fac846 has this legacy metadata.
  const citation = { id: ARTICLE, title: 'Assigned article', authors: [''] };
  const app = harness({ task: { citation } });
  for (const path of ['/api/coding/tasks', `/api/coding/task?task_id=${TASK}`]) {
    const response = await app.fetch(path); assert.equal(response.status, 200);
    const value = await response.json(), row = path.endsWith('tasks') ? value.tasks[0] : value;
    assert.deepEqual(row.citation.authors, ['']);
  }
  assert.deepEqual(citation.authors, ['']);
  await error(await harness({ task: { citation: { ...citation, authors: [1] } } }).fetch('/api/coding/tasks'), 503, 'INVALID_CODING_RESPONSE');
});

test('anonymous, missing-session, forged-token and forged identity fields cannot reach coding RPCs', async () => {
  for (const options of [{ anonymous: true }, { forged: true }, {}]) {
    const app = harness(options);
    await error(await app.fetch('/api/coding/tasks', options.anonymous || options.forged ? {} : { cookie: '' }), 401);
    assert.equal(app.calls.filter(row => row.path.includes('/rpc/')).length, 0);
  }
  const app = harness();
  await error(await app.fetch('/api/coding/baseline', { method: 'POST', body: input('baseline', { user_id: OTHER }) }), 400);
  assert.equal(app.calls.filter(row => row.path.endsWith('coding_task')).length, 0);
});

test('Origin/host checks and rate limiting protect coding reads and mutations', async () => {
  const app = harness();
  await error(await app.fetch('/api/coding/reveal', { method: 'POST', body: input('reveal'), headers: { Origin: 'https://attacker.example' } }), 403, 'ORIGIN_MISMATCH');
  await error(await app.fetch('/api/coding/tasks', { headers: { 'Sec-Fetch-Site': 'cross-site' } }), 403, 'ORIGIN_MISMATCH');
  await error(await app.fetch('/api/coding/tasks', { origin: 'https://alias.example' }), 403, 'ORIGIN_MISMATCH');
  assert.deepEqual(app.calls, []);
  const limited = harness({ rateLimited: true }); await error(await limited.fetch('/api/coding/tasks'), 429, 'RATE_LIMITED');
  assert.equal(limited.calls.some(row => row.path.endsWith('/coding_tasks')), false);
});

test('AI reveal and assisted saves cannot run before a committed baseline; assisted requires actual reveal', async () => {
  const app = harness();
  await error(await app.fetch('/api/coding/reveal', { method: 'POST', body: input('reveal') }), 409, 'BASELINE_REQUIRED');
  await error(await app.fetch('/api/coding/assisted', { method: 'POST', body: input('assisted') }), 409, 'BASELINE_REQUIRED');
  assert.equal(app.calls.some(row => /reveal_coding_ai|save_coding_/.test(row.path)), false);
  const baseline = harness({ state: { baseline: true } });
  await error(await baseline.fetch('/api/coding/assisted', { method: 'POST', body: input('assisted') }), 409, 'REVEAL_REQUIRED');
});

test('saved baseline → pinned A/B reveal → separate assisted save preserves original reviews and freezes baseline', async () => {
  const app = harness();
  const baseline = await app.fetch('/api/coding/baseline', { method: 'POST', body: input() });
  assert.equal(baseline.status, 201); assert.deepEqual(await baseline.json(), { id: REQUEST, task_id: TASK, phase: 'baseline', created_at: NOW });
  const revealed = await app.fetch('/api/coding/reveal', { method: 'POST', body: input('reveal') });
  assert.equal(revealed.status, 200); const data = await revealed.json(); assert.deepEqual(data.assessments, PAIR); assert.equal(data.user_id, undefined);
  const assisted = await app.fetch('/api/coding/assisted', { method: 'POST', body: input('assisted') });
  assert.equal(assisted.status, 201); assert.equal((await assisted.json()).phase, 'assisted');
  await error(await app.fetch('/api/coding/baseline', { method: 'POST', body: input('baseline', { requestId: OTHER }) }), 409, 'BASELINE_FROZEN');
  const save = app.calls.find(row => row.path.endsWith('/save_coding_baseline'));
  assert.deepEqual(Object.keys(save.args).sort(), ['p_article_version', 'p_assessment', 'p_binding_key', 'p_request_id', 'p_task_id']);
  assert.deepEqual(save.args.p_assessment, ASSESSMENT);
});

test('cross-user, stale task/binding/version and atomic backend conflicts cannot save or reveal', async () => {
  const app = harness(); await error(await app.fetch(`/api/coding/task?task_id=${OTHER}`), 404);
  for (const changes of [{ bindingKey: REVIEW_HASH }, { articleVersion: 4 }]) await error(await app.fetch('/api/coding/baseline', { method: 'POST', body: input('baseline', changes) }), 409, 'STALE_CODING_TASK');
  assert.equal(app.calls.some(row => row.path.endsWith('/save_coding_baseline')), false);
  const stale = harness({ task: { stale: true } });
  const archived = await stale.fetch(`/api/coding/task?task_id=${TASK}`); assert.equal(archived.status, 200); assert.equal((await archived.json()).stale, true);
  for (const phase of ['baseline', 'reveal', 'assisted']) await error(await stale.fetch(`/api/coding/${phase}`, { method: 'POST', body: input(phase) }), 409, 'STALE_CODING_TASK');
  assert.equal(stale.calls.some(row => /reveal_coding_ai|save_coding_/.test(row.path)), false);
  const race = harness({ rpc: async name => name === 'save_coding_baseline' ? Response.json({ code: 'PT409', message: 'Private source changed diagnostic' }, { status: 409 }) : undefined });
  await error(await race.fetch('/api/coding/baseline', { method: 'POST', body: input() }), 409, 'PT409');
  const forbidden = harness({ rpc: async name => name === 'coding_task' ? Response.json({ code: '42501', message: 'Private assignment' }, { status: 403 }) : undefined });
  await error(await forbidden.fetch(`/api/coding/task?task_id=${TASK}`), 403, '42501');
});

test('source text requires pinned explicit redistribution permission and license; private URLs/pointers never escape', async () => {
  const app = harness({ task: { source: { url: null, tier: 'title_only', coverage: 'Primary source unavailable; use a primary article link.', text: 'DO NOT DISCLOSE PRIVATE TEXT', redistribution: { allowed: false, license: null }, path: '/Users/private/source.txt' } } });
  const response = await app.fetch(`/api/coding/task?task_id=${TASK}`); assert.equal(response.status, 200);
  const data = await response.json(); assert.equal(data.source.text, undefined); assert.equal(data.source.path, undefined);
  await error(await app.fetch('/api/coding/baseline', { method: 'POST', body: input() }), 400, 'INVALID_INPUT');
  for (const source of [
    { url: 'file:///Users/private/source.txt', tier: 'full_text', coverage: 'Primary text', redistribution: { allowed: false, license: null } },
    { url: 'http://127.0.0.1/article', tier: 'full_text', coverage: 'Primary text', redistribution: { allowed: false, license: null } },
    { url: null, tier: 'full_text', coverage: 'Read /Users/private/source.txt', redistribution: { allowed: false, license: null } },
    { url: null, tier: 'full_text', coverage: 'Text', text: 'Unlicensed', redistribution: { allowed: true, license: null } },
  ]) await error(await harness({ task: { source } }).fetch(`/api/coding/task?task_id=${TASK}`), 503, 'INVALID_CODING_RESPONSE');
});

test('own immutable human history and authoritative bindings support resume without leaking another actor or AI', async () => {
  const own = { id: REQUEST, phase: 'baseline', assessment: structuredClone(ASSESSMENT), created_at: NOW, user_id: USER_ID, request_id: OTHER };
  const app = harness({ state: { baseline: true }, task: { bindings: { ...BINDINGS, local_path: '/Users/private/packet.json' }, human_assessments: [own] } });
  const response = await app.fetch(`/api/coding/task?task_id=${TASK}`); assert.equal(response.status, 200);
  const data = await response.json(); assert.deepEqual(data.bindings, BINDINGS);
  assert.deepEqual(data.human_assessments, [{ id: REQUEST, request_id: OTHER, phase: 'baseline', assessment: ASSESSMENT, created_at: NOW }]);
  assert.doesNotMatch(JSON.stringify(data), /user_id|\/Users\/|Private AI label/);
  for (const bad of [
    { bindings: { ...BINDINGS, article_version: 99 } },
    { human_assessments: [{ ...own, phase: 'assisted', assessment: input('assisted').assessment }] },
    { human_assessments: [{ ...own, assessment: { ...ASSESSMENT, reviewer_id: OTHER } }] },
    { human_assessments: [own, own] },
    { human_assessments: [own, own, own] },
  ]) await error(await harness({ state: { baseline: true }, task: bad }).fetch(`/api/coding/task?task_id=${TASK}`), 503, 'INVALID_CODING_RESPONSE');
});

test('cursor pages reach every assigned task beyond 1000 with bounded payloads and no private AI leakage', async () => {
  const rows = Array.from({ length: 1005 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    article_id: ARTICLE, article_version: 3, binding_key: HASH, citation: { id: ARTICLE, title: `Assigned article ${i + 1}` },
    baseline_saved: i % 2 === 0, revealed_at: null, stale: false, assessments: PAIR }));
  const app = harness({ tasks: rows }), ids = []; let cursor = null;
  do {
    const response = await app.fetch(`/api/coding/tasks?limit=100${cursor ? `&cursor=${cursor}` : ''}`);
    assert.equal(response.status, 200); assert.match(response.headers.get('Cache-Control'), /no-store/);
    const page = await response.json(); assert.ok(page.tasks.length <= 100); assert.equal(page.total, rows.length);
    assert.doesNotMatch(JSON.stringify(page), /Private AI label|assessments|reviewer_id/);
    ids.push(...page.tasks.map(row => row.id)); cursor = page.next_cursor;
  } while (cursor);
  assert.deepEqual(ids, rows.map(row => row.id)); assert.equal(new Set(ids).size, 1005);
  const calls = app.calls.filter(row => row.path.endsWith('/coding_tasks'));
  assert.equal(calls.length, 11); assert.deepEqual(calls[0].args, { p_after_task_id: null, p_limit: 100 });
  await error(await app.fetch(`/api/coding/tasks?cursor=${OTHER}`), 403, '42501');
});

test('paging rejects invalid cursors/limits and malformed or looping backend pages', async () => {
  const app = harness();
  for (const query of ['limit=0', 'limit=101', 'limit=1.5', 'limit=', 'limit=01', 'cursor=not-a-uuid', `cursor=${TASK}&cursor=${OTHER}`]) await error(await app.fetch(`/api/coding/tasks?${query}`), 400);
  assert.equal(app.calls.some(row => row.path.endsWith('/coding_tasks')), false);
  const base = { id: TASK, article_id: ARTICLE, article_version: 3, binding_key: HASH, citation: { id: ARTICLE, title: 'Assigned article' }, baseline_saved: false, revealed_at: null, stale: false };
  for (const page of [
    { tasks: [], next_cursor: TASK, total: 1 },
    { tasks: [base], next_cursor: OTHER, total: 2 },
    { tasks: [base, base], next_cursor: null, total: 2 },
    { tasks: [base], next_cursor: null, total: 0 },
    [base],
  ]) await error(await harness({ rpc: async name => name === 'coding_tasks' ? Response.json(page) : undefined }).fetch('/api/coding/tasks'), 503, 'INVALID_CODING_RESPONSE');
  await error(await harness({ rpc: async name => name === 'coding_tasks' ? Response.json({ tasks: [base], next_cursor: TASK, total: 2 }) : undefined }).fetch(`/api/coding/tasks?cursor=${TASK}`), 503, 'INVALID_CODING_RESPONSE');
});

test('malformed/cross-task AI pairs fail closed after baseline instead of disclosing private payloads', async () => {
  for (const bad of [
    { task_id: OTHER }, { binding_key: REVIEW_HASH }, { article_version: 99 },
    { assessments: [PAIR[0], PAIR[0]] },
    { assessments: [{ ...PAIR[0], review: { ...PAIR[0].review, uuid: OTHER } }, PAIR[1]] },
  ]) {
    const app = harness({ state: { baseline: true }, rpc: async name => name === 'reveal_coding_ai'
      ? Response.json({ task_id: TASK, binding_key: HASH, article_version: 3, revealed_at: NOW, assessments: PAIR, ...bad }) : undefined });
    await error(await app.fetch('/api/coding/reveal', { method: 'POST', body: input('reveal') }), 503, 'INVALID_CODING_RESPONSE');
  }
});

test('transport rejects assessment/identity smuggling, dishonest assisted exposure and ambiguous query parameters', async () => {
  const app = harness({ state: { baseline: true, revealed: NOW } });
  for (const assessment of [
    { ...input('assisted').assessment, reviewer_id: OTHER },
    { ...input('assisted').assessment, prior_exposure: { canonical: false, ai: false } },
    { ...input('assisted').assessment, ai_feedback: [] },
    { ...input('assisted').assessment, evidence: { ...ASSESSMENT.evidence, source_url: null } },
  ]) await error(await app.fetch('/api/coding/assisted', { method: 'POST', body: input('assisted', { assessment }) }), 400);
  for (const path of [`/api/coding/task?task_id=${TASK}&task_id=${OTHER}`, `/api/coding/task?task_id=${TASK}&user_id=${OTHER}`, '/api/coding/tasks?user_id=forged']) await error(await app.fetch(path), 400);
  assert.equal(app.calls.some(row => row.path.endsWith('/save_coding_assisted')), false);
  const method = await app.fetch('/api/coding/reveal'); await error(method, 405, 'METHOD_NOT_ALLOWED'); assert.equal(method.headers.get('Allow'), 'POST');
});


test('lost baseline response plus another-tab reveal permits only exact saved request replay', async () => {
  const app = harness({ lostSaveResponse: true });
  await error(await app.fetch('/api/coding/baseline', { method: 'POST', body: input() }), 503, 'DATABASE_UNAVAILABLE');
  assert.equal(app.state.history.length, 1); const saved = structuredClone(app.state.history[0]);
  assert.equal((await app.fetch('/api/coding/reveal', { method: 'POST', body: input('reveal') })).status, 200);
  // JSON object ordering must not turn the same saved judgment into a conflict.
  const reordered = Object.fromEntries(Object.entries(input().assessment).reverse());
  const replay = await app.fetch('/api/coding/baseline', { method: 'POST', body: input('baseline', { assessment: reordered }) });
  assert.equal(replay.status, 201); assert.deepEqual(await replay.json(), { id: saved.id, task_id: TASK, phase: 'baseline', created_at: saved.created_at });
  for (const body of [input('baseline', { requestId: OTHER }), input('baseline', { assessment: { ...ASSESSMENT, gaps: ['Changed judgment'] } }), input('baseline', { articleVersion: 4 }), input('baseline', { bindingKey: REVIEW_HASH })]) {
    const before = app.calls.filter(row => row.path.endsWith('/save_coding_baseline')).length;
    await error(await app.fetch('/api/coding/baseline', { method: 'POST', body }), 409);
    assert.equal(app.calls.filter(row => row.path.endsWith('/save_coding_baseline')).length, before);
  }
  assert.deepEqual(app.state.history, [saved]);
});

test('superseded task admits an exact own saved receipt replay and no new writes or archive reveal', async () => {
  const saved = { id: REQUEST, request_id: REQUEST, phase: 'baseline', assessment: structuredClone(ASSESSMENT), created_at: NOW };
  const app = harness({ state: { baseline: true, revealed: NOW, history: [saved] }, task: { stale: true } });
  const replay = await app.fetch('/api/coding/baseline', { method: 'POST', body: input() });
  assert.equal(replay.status, 201); assert.equal((await replay.json()).id, saved.id);
  for (const body of [input('baseline', { requestId: OTHER }), input('baseline', { assessment: { ...ASSESSMENT, gaps: ['Changed'] } }), input('baseline', { bindingKey: REVIEW_HASH }), input('baseline', { articleVersion: 4 })]) {
    const count = app.calls.filter(row => row.path.endsWith('/save_coding_baseline')).length;
    await error(await app.fetch('/api/coding/baseline', { method: 'POST', body }), 409, 'STALE_CODING_TASK');
    assert.equal(app.calls.filter(row => row.path.endsWith('/save_coding_baseline')).length, count);
  }
  await error(await app.fetch('/api/coding/reveal', { method: 'POST', body: input('reveal') }), 409, 'STALE_CODING_TASK');
  await error(await app.fetch('/api/coding/assisted', { method: 'POST', body: input('assisted') }), 409, 'STALE_CODING_TASK');
  assert.equal(app.calls.some(row => row.path.endsWith('/reveal_coding_ai')), false);
  assert.deepEqual(app.state.history, [saved]);
  const forbidden = harness({ state: { baseline: true, revealed: NOW, history: [saved] }, rpc: async name => name === 'coding_task' ? Response.json({ code: '42501', message: 'Other actor assignment' }, { status: 403 }) : undefined });
  await error(await forbidden.fetch('/api/coding/baseline', { method: 'POST', body: input() }), 403, '42501');
  assert.equal(forbidden.calls.some(row => row.path.endsWith('/save_coding_baseline')), false);
});


test('only the matching assisted phase/request can replay after source supersession', async () => {
  const assisted = input('assisted');
  const baseline = { id: REQUEST, request_id: REQUEST, phase: 'baseline', assessment: structuredClone(ASSESSMENT), created_at: NOW };
  const saved = { id: OTHER, request_id: OTHER, phase: 'assisted', assessment: structuredClone(assisted.assessment), created_at: NOW };
  const app = harness({ state: { baseline: true, revealed: NOW, history: [baseline, saved] }, task: { stale: true } });
  const replay = await app.fetch('/api/coding/assisted', { method: 'POST', body: assisted });
  assert.equal(replay.status, 201); assert.deepEqual(await replay.json(), { id: OTHER, task_id: TASK, phase: 'assisted', created_at: NOW });
  for (const body of [input('assisted', { requestId: REQUEST }), input('assisted', { assessment: { ...assisted.assessment, ai_feedback: [...assisted.assessment.ai_feedback].reverse() } })]) {
    const before = app.calls.filter(row => row.path.endsWith('/save_coding_assisted')).length;
    await error(await app.fetch('/api/coding/assisted', { method: 'POST', body }), 409, 'STALE_CODING_TASK');
    assert.equal(app.calls.filter(row => row.path.endsWith('/save_coding_assisted')).length, before);
  }
  assert.deepEqual(app.state.history, [baseline, saved]);
});

const unlinkedTask = {
  citation: { id: ARTICLE, title: 'Source link unavailable', url: '', doi: null },
  source: { url: null, tier: 'title_only', coverage: 'Citation metadata only; no source link recorded.', redistribution: { allowed: false, license: null } },
};
function missingURLInput(phase='baseline') {
  const body=input(phase);
  Object.assign(body.assessment,{ labels:[],candidates:[],article_kind:'undetermined',disposition:'insufficient_source',source_alignment:'not_accessed',gaps:['No source URL or DOI was recorded.'] });
  Object.assign(body.assessment.evidence,{ basis:'not_accessed',locator:'',source_url:null,rationale:'No actual source URL was recorded; the source was not accessed.' });
  for(const entry of body.assessment.ai_feedback)entry.rationale='No source URL was recorded; I cannot assess these proposals.';
  return body;
}

test('an unlinked missing-source task saves explicit null without inventing a URL, including own history and assisted phase',async()=>{
  const app=harness({task:unlinkedTask});
  const first=await app.fetch('/api/coding/baseline',{method:'POST',body:missingURLInput()});assert.equal(first.status,201);
  const save=app.calls.find(row=>row.path.endsWith('/save_coding_baseline'));assert.equal(save.args.p_assessment.evidence.source_url,null);
  const own=await(await app.fetch(`/api/coding/task?task_id=${TASK}`)).json();assert.equal(own.human_assessments[0].assessment.evidence.source_url,null);
  assert.equal((await app.fetch('/api/coding/reveal',{method:'POST',body:input('reveal')})).status,200);
  assert.equal((await app.fetch('/api/coding/assisted',{method:'POST',body:missingURLInput('assisted')})).status,201);
  assert.equal((await app.fetch('/api/coding/baseline',{method:'POST',body:missingURLInput()})).status,201,'Exact original null-bearing receipt can be recovered');
  const metadata=missingURLInput();metadata.assessment.evidence.basis='metadata';
  assert.equal((await harness({task:unlinkedTask}).fetch('/api/coding/baseline',{method:'POST',body:metadata})).status,201);
});

test('null is rejected for known pinned links/DOIs and for every substantive-access claim',async()=>{
  const tasks=[{}, { ...unlinkedTask,source:{...unlinkedTask.source,url:'https://primary.example/paper'} },
    { ...unlinkedTask,citation:{...unlinkedTask.citation,url:'https://journal.example/paper'} },
    { ...unlinkedTask,citation:{...unlinkedTask.citation,doi:'10.1234/known'} }];
  for(const task of tasks){const app=harness({task});await error(await app.fetch('/api/coding/baseline',{method:'POST',body:missingURLInput()}),400);assert.equal(app.calls.some(row=>row.path.endsWith('/save_coding_baseline')),false);}
  const mutations=[p=>p.evidence.source_url='',p=>p.evidence.source_url='null',p=>p.evidence.source_url='file:///private/paper',p=>p.evidence.source_url='http://127.0.0.1/paper',
    p=>p.evidence.basis='full_text',p=>p.evidence.basis='abstract',p=>p.source_alignment='external_source',p=>p.source_alignment='packet_text',
    p=>p.labels=[{term:'Process',kind:'process',role:'focal',finding:'implemented',locator:'Invented',support:'No source accessed'}],
    p=>p.evidence.rationale='界'.repeat(9000),p=>p.candidates=['Process'],p=>p.article_kind='empirical',p=>p.disposition='provisional',p=>p.gaps=[]];
  for(const mutate of mutations){const body=missingURLInput();mutate(body.assessment);const app=harness({task:unlinkedTask});await error(await app.fetch('/api/coding/baseline',{method:'POST',body}),400);assert.equal(app.calls.some(row=>row.path.endsWith('/save_coding_baseline')),false);}
  const supplied=missingURLInput();supplied.assessment.evidence.source_url='https://primary.example/found-source';
  assert.equal((await harness({task:unlinkedTask}).fetch('/api/coding/baseline',{method:'POST',body:supplied})).status,201,'An actual safe user-supplied URL remains accepted');
});
