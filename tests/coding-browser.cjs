/* Mocked private coding contract in the real built portal. No hosted calls. */
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { chromium } = require('@playwright/test');

const TASKS = [1, 2, 3, 4].map(n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`);
const ARTICLE = '10000000-0000-4000-8000-000000000001';
const USER = '20000000-0000-4000-8000-000000000001';
const HASH = character => character.repeat(64);
const at = '2026-11-14T20:00:00Z';
const vocabulary = { Shaping: 'process', 'Response Rate': 'measure', 'Matching Law': 'model', Habituation: 'phenomenon', 'Positive Reinforcement': 'principle', 'Stimulus Control': 'principle' };
const codebook = { labels: Object.fromEntries(Object.keys(vocabulary).map(term => [term, { unresolved_boundary: term === 'Stimulus Control' }])) };
const sourceText = 'Methods: successive approximations were reinforced; responses per minute were measured.\n' + 'Complete permitted source. '.repeat(4000) + '\nEND_OF_SOURCE';
const states = new Map(TASKS.map(id => [id, { baseline: null, assisted: null, revealed: null, stale: false }]));
let nextReceipt = 10;
const receipt = (id, phase, assessment) => ({ id: `30000000-0000-4000-8000-${String(nextReceipt++).padStart(12, '0')}`, task_id: id, phase, assessment, created_at: at });

function task(id, detailed = false) {
    const state = states.get(id), number = TASKS.indexOf(id) + 1;
    const noLink = number === 4;
    const citation = { id: ARTICLE, title: `Fixture source ${number}`, authors: ['Fixture Author'], year: 2026, journal: 'JEAB', volume: '1', issue: '1', pages: '1–5', url: noLink ? null : 'https://example.org/primary-source', doi: null };
    const result = { id, article_id: ARTICLE, article_version: number, binding_key: HASH(String(number)), citation,
        baseline_saved: Boolean(state.baseline), revealed_at: state.revealed, stale: state.stale, known_ai_exposure: number === 4 };
    if (detailed) Object.assign(result, {
        bindings: { uuid: ARTICLE, title: citation.title, article_version: number, evidence_hash: HASH('a'), citation_hash: HASH('b'), vocabulary_hash: HASH('c'), protocol_hash: HASH('d'), codebook_hash: HASH('e'), evidence_tier: noLink ? 'title_only' : 'full_text' },
        source: { url: citation.url, tier: noLink ? 'title_only' : 'full_text', coverage: noLink ? 'Citation only; no substantive text or source URL/DOI is recorded.' : 'Complete stored packet text; original figure/table completeness must be checked separately.',
            redistribution: { allowed: number !== 2 && !noLink, license: number === 2 || noLink ? null : 'Synthetic test text: CC0' }, ...(number === 2 || noLink ? {} : { text: sourceText }) },
        method: { protocol: 'Use the supplied operational criteria and actual inspected source.', vocabulary, codebook },
        human_assessments: [state.baseline, state.assisted].filter(Boolean)
    });
    return result;
}
function ai(id, pass) {
    const current = task(id, true);
    const limited = current.source.tier === 'title_only';
    const { article_version, ...sourceBindings } = current.bindings;
    const labels = limited ? [] : [{ term: 'Shaping', kind: 'process', role: 'focal', finding: 'implemented', locator: 'Methods', support: 'Successive approximations were reinforced.' }];
    if (pass === 'B' && !limited) labels.push({ term: 'Response Rate', kind: 'measure', role: 'focal', finding: 'observed', locator: 'Methods/results', support: 'Responses per minute were measured.' });
    const assignment = pass === 'A' ? '40000000-0000-4000-8000-000000000001' : '40000000-0000-4000-8000-000000000002';
    const reviewer = `private-original-AI-${pass}`;
    return { pass, assignment_id: assignment, reviewer_id: reviewer, review_hash: HASH(pass.toLowerCase()),
        review: { ...sourceBindings, pass, assignment_id: assignment, reviewer_id: reviewer, labels, candidates: [],
            article_kind: limited ? 'undetermined' : 'empirical', disposition: limited ? 'insufficient_source' : 'supported', empty_reasons: { processes: limited ? 'No substantive source available.' : '', principles: 'No observed principle comparison.', other_tags: pass === 'A' || limited ? 'No selected other tags.' : '' },
            gaps: [limited ? 'Only citation metadata is available.' : 'Original figures are not supplied.'], inspected_coverage: limited ? 'Citation only; no article text or URL available.' : 'Entire supplied methods and results extraction.' } };
}

async function run() {
    const { startPreview } = await import('../tools/preview.mjs');
    const directory = process.env.CODING_BROWSER_DIRECTORY || process.argv[2];
    const preview = await startPreview(directory ? { directory: pathToFileURL(path.resolve(directory) + path.sep) } : {});
    let browser;
    const errors = [], requests = [], bodies = [];
    let delay, phaseConflictNext = false, serializationConflictNext = false;
    try {
        browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}) });
        const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
        page.on('pageerror', error => errors.push(error.message));
        page.on('request', request => requests.push(new URL(request.url()).pathname + new URL(request.url()).search));
        await page.route('**/*', async route => {
            const url = new URL(route.request().url());
            if (url.origin !== preview.origin) return route.abort();
            if (!url.pathname.startsWith('/api/')) return route.continue();
            const body = route.request().postDataJSON();
            let status = 200, value;
            if (url.pathname === '/api/config') value = { mode: 'live', authEnabled: true, githubEnabled: false, codingEnabled: true };
            else if (url.pathname === '/api/session') value = { user: { id: USER, email: 'fixture@example.org', displayName: 'Fixture reviewer', publicCredit: false, role: 'contributor' } };
            else if (url.pathname === '/api/coding/tasks') {
                assert.equal(url.searchParams.get('limit'), '100');
                const cursor = url.searchParams.get('cursor');
                value = { tasks: cursor ? TASKS.slice(1).map(id => task(id)) : [task(TASKS[0])], next_cursor: cursor ? null : TASKS[0], total: 4 };
            } else if (url.pathname === '/api/coding/task') {
                const id = url.searchParams.get('task_id');
                value = task(id, true);
            } else if (['/api/coding/baseline', '/api/coding/reveal', '/api/coding/assisted'].includes(url.pathname)) {
                bodies.push({ path: url.pathname, body });
                assert.ok(!Object.hasOwn(body, 'user_id'));
                assert.ok(!Object.hasOwn(body, 'source'));
                const state = states.get(body.taskId), current = task(body.taskId);
                if (body.assessment?.evidence.source_url === null) {
                    assert.equal(current.citation.url, null); assert.equal(current.citation.doi, null);
                    assert.equal(body.assessment.article_kind, 'undetermined');
                    assert.equal(body.assessment.disposition, 'insufficient_source');
                    assert.equal(body.assessment.source_alignment, 'not_accessed');
                    assert.deepEqual(body.assessment.labels, []); assert.deepEqual(body.assessment.candidates, []);
                    assert.ok(['metadata', 'not_accessed'].includes(body.assessment.evidence.basis));
                }
                if (state.stale || body.bindingKey !== current.binding_key || body.articleVersion !== current.article_version) { status = 409; value = { error: { code: 'STALE_CODING_TASK', message: 'This source/version changed. Reload the assigned task.' } }; }
                else if (serializationConflictNext && url.pathname.endsWith('/reveal')) {
                    serializationConflictNext = false; status = 409;
                    value = { error: { code: '40001', message: 'A concurrent operation conflicted. Reload before continuing.' } };
                } else if (phaseConflictNext && url.pathname.endsWith('/baseline')) {
                    phaseConflictNext = false;
                    state.baseline = { ...receipt(body.taskId, 'baseline', body.assessment), request_id: 'f0000000-0000-4000-8000-000000000001' };
                    state.revealed = at; status = 409;
                    value = { error: { code: 'BASELINE_FROZEN', message: 'Another tab already saved and revealed this initial assessment.' } };
                }
                else if (url.pathname.endsWith('/reveal')) {
                    if (!state.baseline) { status = 409; value = { error: { code: 'BASELINE_REQUIRED', message: 'Save an immutable baseline first.' } }; }
                    else { state.revealed = at; value = { task_id: body.taskId, binding_key: current.binding_key, article_version: current.article_version, revealed_at: at, assessments: ['A', 'B'].map(pass => ai(body.taskId, pass)) }; }
                } else {
                    const phase = url.pathname.endsWith('/baseline') ? 'baseline' : 'assisted';
                    if (state[phase]) { status = 409; value = { error: { code: '23505', message: 'An immutable assessment for this phase already exists.' } }; }
                    else {
                        if (phase === 'assisted') assert.ok(state.revealed);
                        state[phase] = receipt(body.taskId, phase, body.assessment);
                        const { assessment, ...saved } = state[phase]; value = saved; status = 201;
                    }
                }
            } else { status = 500; value = { error: { message: 'Unexpected canonical or community API request.' } }; }
            if (delay && delay.path === url.pathname && delay.task === body?.taskId) { const currentDelay = delay; delay = null; currentDelay.reached(); await currentDelay.gate; }
            await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
        });
        const forbidden = () => requests.filter(path => /^\/api\/(catalog|articles|search|proposals|moderation)|^\/(catalog-index|catalog-search|articles\/)/.test(path));
        await page.goto(preview.origin + '/?coding=1', { waitUntil: 'domcontentloaded' });
        await page.locator('.coding-task-button').first().waitFor();
        assert.equal(await page.locator('#activity-button').isVisible(), false);
        assert.equal(await page.locator('.nav-bar').count(), 0);
        assert.equal(await page.locator('.coding-task-button').count(), 1);
        assert.ok(await page.locator('#coding-more').isVisible());
        assert.deepEqual(forbidden(), []);

        const openTask = async number => { await page.getByRole('button', { name: new RegExp(`^Fixture source ${number} ·`) }).click(); await page.locator('#coding-human-area').waitFor(); };
        const fillAssessment = async (phase, withLabels = true, alignment = 'packet_text') => {
            const form = page.locator(`#coding-${phase}-form`);
            await form.locator('[name="kind"]').selectOption(withLabels ? 'empirical' : 'undetermined');
            if (withLabels) {
                for (const term of ['Shaping', 'Response Rate']) {
                    await form.locator(`#detail-${phase}-labels-search`).fill(term);
                    await form.locator(`[data-label-picker="${phase}-labels"] .article-label-add`).click();
                }
            }
            await form.locator('[name="disposition"]').selectOption(withLabels ? 'supported' : 'insufficient_source');
            await form.locator('[name="alignment"]').selectOption(alignment);
            await form.locator(`#coding-${phase}-basis`).selectOption(withLabels ? 'full_text' : 'not_accessed');
            await form.locator(`#coding-${phase}-locator`).fill('Methods and results');
            await form.locator(`#coding-${phase}-rationale`).fill('Successive approximations were reinforced and responses per minute were recorded.');
            if (withLabels) await form.locator('.coding-copy-evidence').click();
            await form.locator('[name="coverage"]').fill('Complete supplied source extraction; figures are absent.');
            await form.locator('[name="empty"]').fill('No qualifying observations for the remaining label categories in this source.');
            await form.locator('[name="canonical-exposure"]').selectOption('no');
            if (phase === 'baseline' && !(await form.locator('[name="ai-exposure"]').isDisabled())) await form.locator('[name="ai-exposure"]').selectOption('no');
            return form;
        };
        await openTask(1);
        assert.ok((await page.locator('.coding-source').first().innerText()).endsWith('END_OF_SOURCE'));
        assert.ok(!(await page.locator('body').innerText()).includes('private-original-AI-A'));
        assert.equal(await page.locator('#coding-reveal').count(), 0);
        assert.equal(bodies.length, 0);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        let form = await fillAssessment('baseline');
        await form.getByRole('button', { name: 'Save initial assessment before AI reveal' }).click();
        await page.locator('#coding-reveal').waitFor();
        const initial = structuredClone(states.get(TASKS[0]).baseline);
        assert.equal(initial.assessment.labels.length, 2);
        assert.equal(initial.assessment.prior_exposure.ai, false);
        assert.equal(initial.assessment.source_alignment, 'packet_text');
        assert.equal(initial.assessment.evidence.basis, 'full_text');
        assert.equal(bodies.filter(row => row.path.endsWith('/reveal')).length, 0);
        await page.locator('#coding-reveal').click();
        await page.locator('#coding-assisted-form').waitFor();
        assert.equal(await page.locator('.coding-ai-column').count(), 2);
        assert.ok((await page.locator('#coding-comparison').innerText()).includes('private-original-AI-A'));
        form = page.locator('#coding-assisted-form');
        for (const pass of ['A', 'B']) {
            await form.locator(`[name="feedback-${pass}"]`).selectOption('agree');
            await form.locator(`[name="feedback-reason-${pass}"]`).fill('The located methods and rate data support the proposed labels, within extraction limits.');
        }
        await form.getByRole('button', { name: 'Save separate assisted assessment' }).click();
        await page.locator('#coding-next').waitFor();
        assert.deepEqual(states.get(TASKS[0]).baseline, initial);
        assert.equal(states.get(TASKS[0]).assisted.assessment.prior_exposure.ai, true);
        assert.equal(states.get(TASKS[0]).assisted.assessment.ai_feedback.length, 2);
        await page.locator('#coding-next').click();
        await page.getByRole('heading', { name: 'Fixture source 2', exact: true }).waitFor();
        assert.ok(requests.some(path => path.includes('/api/coding/tasks?limit=100&cursor=')));
        assert.equal(await page.locator('#coding-baseline-form [name="alignment"] option[value="packet_text"]').count(), 0);
        assert.ok((await page.locator('#article-detail-content').innerText()).includes('redistribution permission was not recorded'));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

        // A stale source cannot be submitted under the old task/version/hash.
        form = await fillAssessment('baseline', false, 'not_accessed');
        states.get(TASKS[1]).stale = true;
        await form.getByRole('button', { name: 'Save initial assessment before AI reveal' }).click();
        await page.waitForFunction(() => document.getElementById('coding-task-status').textContent.includes('source/version changed'));
        await page.getByRole('button', { name: 'Reload assigned tasks', exact: true }).last().waitFor();
        assert.equal(states.get(TASKS[1]).baseline, null);
        assert.equal(await form.locator('button[type="submit"]').isDisabled(), true);
        await page.keyboard.press('Escape'); await openTask(2);
        assert.ok((await page.locator('#article-detail-content').innerText()).includes('Historical source/version: read-only'));
        assert.equal(await page.locator('#coding-baseline-form').count(), 0);
        assert.equal(await page.locator('#coding-reveal').count(), 0);
        states.get(TASKS[1]).stale = false;
        await page.keyboard.press('Escape');

        // A delayed baseline reply cannot attach itself to a different task.
        await openTask(3); form = await fillAssessment('baseline', false, 'not_accessed');
        let reached, release;
        const waiting = new Promise(resolve => { reached = resolve; });
        const gate = new Promise(resolve => { release = resolve; });
        delay = { path: '/api/coding/baseline', task: TASKS[2], reached, gate };
        await form.getByRole('button', { name: 'Save initial assessment before AI reveal' }).click();
        await waiting; await page.keyboard.press('Escape'); await openTask(2); release();
        await page.locator('#coding-baseline-form').waitFor();
        assert.equal(await page.locator('#coding-reveal').count(), 0);
        assert.ok((await page.locator('#article-detail-content h3').innerText()).includes('Fixture source 2'));
        assert.equal(states.get(TASKS[2]).baseline.assessment.labels.length, 0);
        await page.keyboard.press('Escape'); await openTask(1);
        await page.locator('#coding-reveal').click(); await page.locator('.coding-ai-column').first().waitFor();
        assert.equal(await page.locator('#coding-assisted-form').count(), 0);
        assert.equal(await page.locator('.coding-human-history').count(), 2);
        assert.equal(await page.locator('#coding-next').count(), 1);
        await page.keyboard.press('Tab');
        assert.ok(await page.evaluate(() => document.getElementById('article-detail-modal').contains(document.activeElement)));
        await page.keyboard.press('Escape');

        // Phase/duplicate and serialization conflicts do not establish a source
        // change. Reload only our own saved task/history, with no AI auto-reveal.
        await openTask(2); form = await fillAssessment('baseline', false, 'not_accessed');
        phaseConflictNext = true;
        const revealCallsBeforeConflict = bodies.filter(row => row.path.endsWith('/reveal')).length;
        await form.getByRole('button', { name: 'Save initial assessment before AI reveal' }).click();
        await page.getByRole('button', { name: 'Reload my saved task', exact: true }).waitFor();
        assert.ok((await page.locator('#coding-task-status').innerText()).includes('does not establish a source change'));
        assert.ok(!(await page.locator('#article-detail-content').innerText()).includes('Historical source/version: read-only'));
        assert.ok(!(await page.getByRole('button', { name: /^Fixture source 2 ·/ }).innerText()).includes('source/version changed'));
        const otherTabBaseline = structuredClone(states.get(TASKS[1]).baseline);
        await page.getByRole('button', { name: 'Reload my saved task', exact: true }).click();
        await page.locator('#coding-reveal').waitFor();
        assert.equal(await page.locator('#coding-baseline-form').count(), 0);
        assert.equal(await page.locator('.coding-human-history').count(), 1);
        assert.equal(await page.locator('.coding-ai-column').count(), 0);
        assert.equal(bodies.filter(row => row.path.endsWith('/reveal')).length, revealCallsBeforeConflict);
        assert.deepEqual(states.get(TASKS[1]).baseline, otherTabBaseline);
        serializationConflictNext = true;
        await page.locator('#coding-reveal').click();
        await page.getByRole('button', { name: 'Reload my saved task', exact: true }).waitFor();
        assert.ok((await page.locator('#coding-task-status').innerText()).includes('does not establish a source change'));
        assert.ok(!(await page.getByRole('button', { name: /^Fixture source 2 ·/ }).innerText()).includes('source/version changed'));
        await page.getByRole('button', { name: 'Reload my saved task', exact: true }).click();
        await page.locator('#coding-reveal').waitFor();
        assert.equal(await page.locator('.coding-ai-column').count(), 0);
        assert.deepEqual(states.get(TASKS[1]).baseline, otherTabBaseline);
        await page.keyboard.press('Escape');

        // A genuinely absent pinned URL/DOI must not force a fabricated link.
        // The coding-only null is limited to empty insufficient-source records.
        await openTask(4);
        assert.equal(await page.locator('#coding-baseline-form [name="ai-exposure"]').inputValue(), 'yes');
        assert.equal(await page.locator('#coding-baseline-form [name="ai-exposure"]').isDisabled(), true);
        assert.match(await page.locator('#coding-human-area').innerText(), /AI results were previously released/);
        assert.ok((await page.locator('#article-detail-content').innerText()).includes('Do not invent a link'));
        form = await fillAssessment('baseline', false, 'not_accessed');
        await form.locator('#coding-baseline-locator').fill('Citation only');
        await form.locator('#coding-baseline-rationale').fill('No substantive article source or source URL/DOI is recorded for this citation.');
        await form.locator('[name="coverage"]').fill('Citation metadata only; no article text was accessed.');
        await form.locator('[name="gaps"]').fill('No article text or source URL/DOI is recorded; substantive evidence cannot be examined.');
        assert.equal(await form.locator('#coding-baseline-source').inputValue(), '');
        assert.equal(await form.locator('#coding-baseline-source').evaluate(node => node.required), false);
        await form.locator('[name="alignment"]').selectOption('external_source');
        assert.equal(await form.locator('#coding-baseline-source').evaluate(node => node.required), true);
        await form.locator('[name="alignment"]').selectOption('not_accessed');
        assert.equal(await form.locator('#coding-baseline-source').evaluate(node => node.required), false);
        await form.getByRole('button', { name: 'Save initial assessment before AI reveal' }).click();
        await page.locator('#coding-reveal').waitFor();
        const noURLBaseline = structuredClone(states.get(TASKS[3]).baseline);
        assert.equal(noURLBaseline.assessment.evidence.source_url, null);
        assert.equal(await page.locator('.coding-ai-column').count(), 0);
        await page.locator('#coding-reveal').click();
        await page.locator('#coding-assisted-form').waitFor();
        form = page.locator('#coding-assisted-form');
        assert.equal(await form.locator('#coding-assisted-source').inputValue(), '');
        assert.equal(await form.locator('#coding-assisted-source').evaluate(node => node.required), false);
        for (const pass of ['A', 'B']) {
            await form.locator(`[name="feedback-${pass}"]`).selectOption('insufficient');
            await form.locator(`[name="feedback-reason-${pass}"]`).fill('Citation-only evidence cannot establish substantive labels for this record.');
        }
        await form.getByRole('button', { name: 'Save separate assisted assessment' }).click();
        await page.locator('#coding-next').waitFor();
        assert.equal(states.get(TASKS[3]).assisted.assessment.evidence.source_url, null);
        assert.deepEqual(states.get(TASKS[3]).baseline, noURLBaseline);
        await page.keyboard.press('Escape');
        assert.deepEqual(forbidden(), []);
        assert.deepEqual(errors, []);

        // Readiness is default-off: no catalog fallback or coding reads.
        for (const codingEnabled of [undefined, false]) {
            const off = await browser.newPage(); const seen = [];
            off.on('request', request => seen.push(new URL(request.url()).pathname));
            await off.route('**/*', route => {
                const url = new URL(route.request().url());
                if (url.origin !== preview.origin) return route.abort();
                if (url.pathname === '/api/config') return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ mode: 'readonly', authEnabled: false, githubEnabled: false, ...(codingEnabled === undefined ? {} : { codingEnabled }) }) });
                if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
                return route.continue();
            });
            await off.goto(preview.origin + '/?coding=1', { waitUntil: 'domcontentloaded' });
            await off.waitForFunction(() => document.getElementById('coding-status').textContent.includes('not enabled'));
            assert.ok(!seen.some(path => path.startsWith('/api/coding/') || path === '/catalog-index.json' || path === '/api/catalog'));
            assert.equal(await off.locator('#account-button').isDisabled(), true);
            await off.close();
        }
        const signin = await browser.newPage(); const signinRequests = []; let signedIn = false;
        signin.on('request', request => signinRequests.push(new URL(request.url()).pathname));
        await signin.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.origin !== preview.origin) return route.abort();
            let result;
            if (url.pathname === '/api/config') result = { mode: 'live', authEnabled: true, githubEnabled: true, codingEnabled: true };
            else if (url.pathname === '/api/session') result = { user: signedIn ? { id: USER, email: 'fixture@example.org', displayName: 'Fixture reviewer', publicCredit: false, role: 'contributor' } : null };
            else if (url.pathname === '/api/auth/email') result = { ok: true };
            else if (url.pathname === '/api/auth/verify') { signedIn = true; result = { ok: true }; }
            else if (url.pathname === '/api/coding/tasks') result = { tasks: [], next_cursor: null, total: 0 };
            else if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
            else return route.continue();
            return route.fulfill({ contentType: 'application/json', body: JSON.stringify(result) });
        });
        await signin.goto(preview.origin + '/?coding=1', { waitUntil: 'domcontentloaded' });
        await signin.waitForFunction(() => document.getElementById('coding-status').textContent.includes('Sign in'));
        assert.ok(!signinRequests.some(url => url.startsWith('/api/coding/')));
        await signin.locator('#account-button').click();
        assert.equal(await signin.locator('.oauth-link').count(), 0, 'OAuth must not navigate into the normal catalog from coding mode');
        await signin.locator('.email-code-signin summary').click();
        await signin.locator('#email-signin-form [name="email"]').fill('fixture@example.org');
        await signin.locator('#email-signin-form button').click();
        await signin.locator('#code-signin-form [name="token"]').fill('123456');
        await signin.locator('#code-signin-form button').click();
        await signin.waitForFunction(() => document.getElementById('coding-status').textContent.includes('0 assignments total'));
        assert.ok(!signinRequests.some(url => /^\/api\/(catalog|articles|search|proposals)/.test(url) || url === '/catalog-index.json'));
        assert.ok(signin.url().endsWith('/?coding=1'));
        await signin.close();
        console.log('Online coding browser contract passed: source-only startup, cookie session reuse, default-off readiness, paging/next, immutable initial/assisted assessments, delayed-response isolation, source-change rejection, non-stale phase/serialization conflict recovery without automatic AI reveal, mobile/keyboard, and no canonical responses.');
    } finally { await browser?.close(); await preview.close(); }
}
module.exports = { runCodingBrowser: run };
if (require.main === module) run().catch(error => { console.error(error); process.exitCode = 1; });
