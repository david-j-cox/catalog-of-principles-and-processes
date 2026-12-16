const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const checkSourceLink = require('./source-link.cjs');

async function run() {
    const { startPreview } = await import('../tools/preview.mjs');
    const preview = await startPreview();
    let browser;
    const errors = [];
    const output = path.resolve('test-results/browser');
    await fs.mkdir(output, { recursive: true });
    const manifest = JSON.parse(await fs.readFile('dist/manifest.json', 'utf8'));
    const index = JSON.parse(await fs.readFile('dist/catalog-index.json', 'utf8'));
    const watch = page => page.on('pageerror', error => errors.push(error.message));
    const ready = page => page.waitForFunction(() => typeof reviewMapState !== 'undefined' && reviewMapState.lastCells.length > 0);
    const openFirst = async page => {
        if (await page.locator('.nav-btn[data-view="review-map"]').getAttribute('aria-selected') !== 'true') await page.locator('.nav-btn[data-view="review-map"]').click();
        await page.locator('#map-reset').click();
        await page.locator('#review-map-canvas').focus();
        await page.keyboard.press('Enter');
        await page.locator('.detail-review-btn').waitFor();
    };
    try {
        browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}) });
        const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
        watch(page);
        await page.addInitScript(() => {
            window.policyViolations = [];
            document.addEventListener('securitypolicyviolation', event => window.policyViolations.push(event.violatedDirective));
        });
        const requests = [];
        page.on('request', req => requests.push(new URL(req.url()).pathname));
        const response = await page.goto(preview.origin, { waitUntil: 'domcontentloaded' });
        assert.match(response.headers()['content-security-policy'], /script-src-attr 'none'/);
        await ready(page);
        assert.equal(await page.locator('[role=tab]').first().innerText(), 'About Project');
        assert.equal(await page.locator('[role=tab]').first().getAttribute('aria-selected'), 'true');
        assert.equal(await page.locator('#about-view').isVisible(), true);
        await page.locator('.nav-btn[data-view="review-map"]').click();
        assert.equal(await page.locator('.nav-btn[data-view="review-map"]').getAttribute('aria-selected'), 'true');
        assert.equal(await page.evaluate(() => reviewMapState.lastCells.length), manifest.counts.published);
        assert.equal(await page.evaluate(() => behavioralData.length), manifest.counts.published);
        assert.ok(!requests.includes('/data.json'));
        assert.ok(!requests.includes('/catalog-search.json'));
        assert.ok(!requests.some(p => p.startsWith('/articles/')), 'No article detail payload on initial map');
        assert.equal(await page.locator('#account-button').isDisabled(), true);
        const grid = await page.evaluate(() => {
            const c = document.querySelector('#review-map-canvas');
            const cells = reviewMapState.lastCells;
            const a = cells[0];
            const pixel = [...c.getContext('2d').getImageData(a.x + 2, a.y + 2, 1, 1).data];
            return { pixel, cursor: getComputedStyle(c).cursor, width: c.clientWidth,
                stage: c.parentElement.clientWidth, lastX: Math.max(...cells.map(x => x.x)) };
        });
        assert.equal(grid.pixel[3], 255);
        assert.notDeepEqual(grid.pixel.slice(0, 3), [13, 17, 23], 'Article cells render, not only background');
        assert.equal(grid.cursor, 'grab');
        assert.ok(grid.lastX > grid.stage * 0.9, 'Year columns span available width');
        const stage = page.locator('#review-map-stage');
        await stage.scrollIntoViewIfNeeded();
        let box = await stage.boundingBox();
        await page.mouse.move(box.x + 180, box.y + 150);
        const oldSize = await page.evaluate(() => reviewMapState.cellSize);
        await page.mouse.wheel(0, -180);
        await page.waitForFunction(old => reviewMapState.cellSize > old, oldSize);
        const beforePan = await stage.evaluate(el => el.scrollTop);
        await page.mouse.down();
        await page.mouse.move(box.x + 180, box.y + 60, { steps: 8 });
        await page.mouse.up();
        assert.ok(await stage.evaluate(el => el.scrollTop) > beforePan, 'Drag pans the map');
        assert.equal(await page.locator('#article-detail-modal').isVisible(), false, 'Pan does not open an article');
        await page.locator('#map-reset').click();
        await page.screenshot({ path: path.join(output, 'desktop-map.png'), fullPage: true });
        await openFirst(page);
        await checkSourceLink(page);
        assert.equal(await page.locator('.detail-edit-btn').isDisabled(), true);
        assert.equal(await page.locator('#article-detail-edit-form').count(), 0);
        await page.locator('.detail-review-btn').click();
        await page.getByText('This deployment is read-only.', { exact: false }).waitFor();
        await page.keyboard.press('Escape');
        await page.getByRole('tab', { name: 'Catalog Database', exact: true }).click();
        await page.waitForFunction(() => document.querySelector('.abstract-cell')?.textContent !== 'Loading details...');
        const more = page.locator('.read-more-btn').first();
        await more.waitFor();
        await more.click();
        assert.equal(await more.innerText(), 'Read Less', 'Expand works under CSP');
        await page.waitForFunction(() => typeof window.MathJax?.typesetPromise === 'function', null, { timeout: 20000 });
        const math = await page.evaluate(async () => {
            const node = document.createElement('div'); node.textContent = '\\(R = k r / (r + r_e)\\)'; document.body.append(node);
            await MathJax.typesetPromise([node]);
            const rendered = !!node.querySelector('mjx-container'); node.remove(); return rendered;
        });
        assert.equal(math, true, 'Pinned MathJax asset loads and renders');
        assert.deepEqual(await page.evaluate(() => policyViolations), [], 'No security policy violations');
        await page.locator('#search-input').fill(index[0].title);
        await page.waitForFunction(title => currentFilteredData.some(row => row.title === title) && currentFilteredData.length < 20, index[0].title);
        assert.ok(requests.includes('/catalog-search.json'));
        const downloadPromise = page.waitForEvent('download');
        await page.locator('#export-csv-btn').click();
        const download = await downloadPromise;
        const csv = await fs.readFile(await download.path(), 'utf8');
        assert.ok(csv.includes(index[0].id));
        assert.ok(csv.includes('"_version"'));
        const health = await page.request.get(preview.origin + '/api/health');
        assert.equal(health.status(), 200);
        assert.equal((await page.request.get(preview.origin + '/.dev.vars')).status(), 404);
        await page.close();

        for (const failure of ['unavailable', 'invalid-json', 'network']) {
            const failed = await browser.newPage(); watch(failed);
            const fetched = [];
            failed.on('request', req => fetched.push(new URL(req.url()).pathname));
            await failed.route('**/api/config', route => failure === 'network' ? route.abort() : route.fulfill({
                status: failure === 'unavailable' ? 503 : 200, contentType: 'application/json',
                body: failure === 'invalid-json' ? '{broken' : JSON.stringify({ error: { message: 'Service unavailable.' } })
            }));
            await failed.goto(preview.origin, { waitUntil: 'domcontentloaded' });
            await failed.locator('#catalog-load-status').waitFor({ state: 'visible' });
            assert.ok(!fetched.includes('/catalog-index.json'), `${failure} must not silently fall back to old data`);
            assert.equal(await failed.locator('#account-button').innerText(), 'Service unavailable');
            await failed.close();
        }
        const archive = await browser.newPage(); watch(archive);
        const archiveRequests = []; archive.on('request', req => archiveRequests.push(new URL(req.url()).pathname));
        await archive.goto(preview.origin + '/?snapshot=1', { waitUntil: 'domcontentloaded' }); await ready(archive);
        assert.equal(await archive.locator('#catalog-runtime-notice').isVisible(), true);
        assert.ok(!archiveRequests.includes('/api/config'));
        await archive.close();

        for (const width of [390, 768]) {
            const mobile = await browser.newPage({ viewport: { width, height: 844 }, deviceScaleFactor: 1 });
            watch(mobile);
            await mobile.goto(preview.origin, { waitUntil: 'domcontentloaded' });
            await ready(mobile);
            const firstTab = await mobile.locator('[role=tab]').first().boundingBox();
            assert.ok(firstTab.x >= 0 && firstTab.x + firstTab.width <= width + 1, `${width}px default tab is visible`);
            assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${width}px page fits viewport`);
            await mobile.locator('.nav-btn[data-view="review-map"]').click();
            await mobile.locator('#review-map-stage').scrollIntoViewIfNeeded();
            await mobile.screenshot({ path: path.join(output, `map-${width}.png`), fullPage: true });
            await openFirst(mobile);
            await checkSourceLink(mobile);
            const bounds = await mobile.locator('.article-detail-modal-content').boundingBox();
            assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1);
            await mobile.screenshot({ path: path.join(output, `article-${width}.png`) });
            await mobile.keyboard.press('Escape');
            await mobile.close();
        }

        // UI contract checks use mocked API responses, separate from actual SQL tests.
        const live = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
        watch(live);
        const article = JSON.parse(await fs.readFile(`dist/articles/${index[0].id}.json`, 'utf8'));
        article.title = '<img src=x onerror=alert(1)> A test record';
        article.authors = 'Smith, A.';
        article.journal = 'Journal of the Experimental Analysis of Behavior';
        article.issue = '1-2';
        article.url = 'https://doi.org/10.1901/jeab.test';
        article.processes = ['Legacy uncommon procedure'];
        article.principles = ['Positive Reinforcement'];
        let signedIn = false; const passwordAttempts = [];
        let moderator = false;
        let failOnce = true;
        const sent = [];
        let decisions = 0;
        const receipt = { id: 'aa62c421-15e1-4194-a81a-7aa0a30b6dc5', status: 'pending' };
        await live.route('**/api/**', async route => {
            const req = route.request(); const url = new URL(req.url());
            let body;
            let status = 200;
            if (url.pathname === '/api/config') body = { mode: 'live', authEnabled: true, githubEnabled: false };
            else if (url.pathname === '/api/session') body = { user: signedIn ? { id: 'test-user', email: 'reader@example.org', displayName: 'Test reader', publicCredit: false, role: moderator ? 'moderator' : 'contributor' } : null };
            else if (url.pathname === '/api/catalog') body = [article];
            else if (url.pathname === '/api/review-map') body = url.searchParams.get('part') === 'ai' ? [article.id] : { [article.id]: 2 };
            else if (url.pathname === `/api/articles/${article.id}/ai`) body = { A: { labels: [{ term: 'Shaping', kind: 'process' }, { term: 'Delay', kind: 'measure' }], article_kind: 'empirical' }, B: { labels: [{ term: 'Shaping', kind: 'process' }], article_kind: 'empirical' } };
            else if (url.pathname === `/api/articles/${article.id}/reviews/mine` || url.pathname === `/api/articles/${article.id}/reviews`) body = { count: 2, reviewers: 2, class_reviews: 0, research_grade: false, agreed_labels: null, hidden: false, reviewed_by_me: true,
                ai: { A: { labels: [{ term: 'Shaping', kind: 'process' }, { term: 'Delay', kind: 'measure' }], article_kind: 'empirical' }, B: { labels: [{ term: 'Shaping', kind: 'process' }], article_kind: 'empirical' } },
                reviews: [{ reviewer: '<img src=x onerror=alert(1)>', public_id: null, month: '2026-12', outcome: 'changed', labels: [{ term: 'Shaping', kind: 'process' }], added: [], removed: ['Delay'], agrees: false },
                  { reviewer: null, public_id: null, month: '2026-12', outcome: 'confirmed', labels: [{ term: 'Shaping', kind: 'process' }, { term: 'Delay', kind: 'measure' }], added: [], removed: [], agrees: false }] };
            else if (url.pathname.startsWith('/api/articles/')) body = article;
            else if (url.pathname === '/api/auth/email') { assert.equal(req.postDataJSON().email, 'reader@example.org'); body = { ok: true }; }
            else if (url.pathname === '/api/auth/verify') { assert.equal(req.postDataJSON().token, '123456'); signedIn = true; body = { ok: true }; }
            else if (url.pathname === '/api/auth/password') { const input = req.postDataJSON(); assert.deepEqual(Object.keys(input).sort(), ['create', 'email', 'password']); passwordAttempts.push(input); if (input.password === 'correct horse') { signedIn = true; body = { user: {} }; } else if (input.create && input.password === 'new account pass') { body = { user: null, confirmationRequired: true }; } else { status = 400; body = { error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' } }; } }
            else if (url.pathname === '/api/auth/logout') { signedIn = false; body = { ok: true }; }
            else if (url.pathname === '/api/proposals' && req.method() === 'POST') {
                sent.push(req.postDataJSON());
                if (failOnce) { status = 409; body = { error: { message: 'This record changed. Reload before submitting.' } }; failOnce = false; }
                else { status = 201; body = receipt; }
            } else if (url.pathname === '/api/proposals' || url.pathname === '/api/moderation') body = [{ ...receipt, kind: 'edit', title: article.title, article_id: article.id, base_version: 1, current_version: 1, base_data: article, can_decide: true, evidence: { basis: 'full_text', source_url: article.url, locator: 'p. 2', rationale: 'Checked the methods against the recorded classification.' }, patch: { title: 'Corrected title' } }];
            else if (/\/decision$/.test(url.pathname)) { decisions++; assert.equal(req.postDataJSON().decision, 'accept'); body = { ...receipt, status: 'accepted' }; }
            else throw new Error('Unexpected UI request: ' + url.pathname);
            await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
        });
        await live.goto(preview.origin, { waitUntil: 'domcontentloaded' }); await ready(live);
        await live.waitForFunction(() => /2 human reviews\s*1/.test(document.getElementById('review-map-legend')?.textContent || ''));
        await openFirst(live);
        await live.locator('.detail-ai-labels .detail-ai-chip').first().waitFor();
        assert.ok((await live.locator('.detail-ai-labels').innerText()).includes('Both AI reviews: Shaping'), 'AI labels shown in the article details');
        assert.ok((await live.locator('.detail-ai-labels').innerText()).includes('AI A'));
        assert.equal(await live.locator('.detail-human-reviews .human-review').count(), 2, 'each human review listed');
        assert.ok((await live.locator('.detail-human-reviews').innerText()).includes('Community reviewer') && (await live.locator('.detail-human-reviews').innerText()).includes('Removed: Delay'), 'unnamed reviewer and removed labels shown');
        assert.ok((await live.locator('.review-map-detail-status').innerText()).includes('2 human reviews'), 'live reviewer count drives the status');
        assert.equal(await live.locator('#article-detail-content img').count(), 0, 'Record text is escaped');
        await live.locator('.detail-review-btn').click();
        await live.locator('#password-signin-form [name=email]').fill('reader@example.org');
        await live.locator('#password-signin-form [name=password]').fill('wrong password');
        await live.getByRole('button', { name: 'Sign in', exact: true }).first().click();
        await live.getByText('Email or password is incorrect.').waitFor();
        assert.equal(passwordAttempts.at(-1).create, false);
        assert.equal(await live.locator('#email-signin-form').isVisible(), false, 'code view starts hidden');
        await live.locator('#password-signin-form [name=password]').fill('new account pass');
        await live.getByRole('button', { name: 'Create account', exact: true }).click();
        await live.locator('#code-signin-form').waitFor({ state: 'visible' });
        assert.equal(await live.locator('#password-signin-form').isVisible(), false, 'confirmation asks for the code in place');
        assert.ok((await live.locator('.form-message').innerText()).includes('reader@example.org'), 'confirmation names the address');
        await live.locator('[data-show-panel="password"]').click();
        await live.locator('[data-show-panel="code"]').click();
        assert.equal(await live.locator('#password-signin-form').isVisible(), false, 'password view hides when the code view opens');
        assert.equal(await live.locator('#email-signin-form [name=email]').inputValue(), 'reader@example.org', 'email carries over');
        await live.locator('#email-signin-form button').click();
        await live.locator('[name=token]').fill('123456');
        await live.locator('#code-signin-form button').click();
        await live.waitForFunction(() => !!CatalogCommunity.user);
        await live.locator('.detail-edit-btn').click();
        assert.equal(await live.getByRole('button', { name: 'Remove Legacy uncommon procedure', exact: true }).count(), 1,
            'Existing labels outside the vocabulary remain editable chips');
        await live.locator('#detail-process-search').fill('Shaping');
        await live.locator('[data-label-picker="process"] .article-label-add').click();
        assert.equal(await live.locator('#detail-process').inputValue(), 'Legacy uncommon procedure, Shaping');
        await live.getByRole('button', { name: 'Remove Shaping', exact: true }).click();
        assert.equal(await live.locator('#detail-process').inputValue(), 'Legacy uncommon procedure',
            'Adding then removing a chip preserves unknown original labels and no-op submission');
        await live.locator('#detail-basis').selectOption('full_text');
        await live.locator('#detail-locator').fill('Methods, p. 2');
        await live.locator('#detail-rationale').fill('The source article supports this correction to the recorded title.');
        await live.getByRole('button', { name: 'Submit correction', exact: true }).click();
        await live.getByText('There are no changes', { exact: false }).waitFor();
        assert.equal(sent.length, 0, 'No-op forms cannot change unrelated legacy data');
        await live.locator('#detail-title').fill('Corrected title');
        await live.getByRole('button', { name: 'Submit correction', exact: true }).click();
        await live.getByText('This record changed.', { exact: false }).waitFor();
        assert.deepEqual(sent[0].patch, { title: 'Corrected title' });
        assert.equal(sent[0].baseVersion, 1);
        await live.getByRole('button', { name: 'Submit correction', exact: true }).click();
        await live.locator('#article-detail-modal').waitFor({ state: 'hidden' });
        assert.equal(sent[0].requestId, sent[1].requestId, 'Retry carries identical idempotency key');
        assert.equal(await live.evaluate(() => behavioralData[0].title), article.title, 'Pending changes do not rewrite public data');
        await live.locator('#activity-button').click();
        await live.locator('.proposal-item').waitFor();
        assert.match(await live.locator('.proposal-meta').innerText(), /pending/);
        await live.locator('.dialog-close').click();
        await openFirst(live); await live.locator('.detail-review-btn').click();
        await live.locator('#review-outcome').selectOption('agree');
        await live.locator('#review-basis').selectOption('abstract');
        await live.locator('#review-rationale').fill('The abstract describes the relevant behavioral arrangement.');
        await live.getByRole('button', { name: 'Submit review', exact: true }).click();
        await live.getByText('An agreement requires checking the full text.', { exact: false }).waitFor();
        assert.equal(sent.length, 2);
        await live.locator('#review-basis').selectOption('full_text');
        await live.locator('#review-locator').fill('Methods, pp. 2-3');
        await live.setViewportSize({ width: 390, height: 844 });
        const reviewBounds = await live.locator('.article-detail-modal-content').boundingBox();
        assert.ok(reviewBounds.x >= 0 && reviewBounds.x + reviewBounds.width <= 391);
        assert.ok(await live.locator('.toast').count() <= 1, 'Rapid feedback replaces, rather than overlaps, notifications');
        await live.screenshot({ path: path.join(output, 'review-mobile.png'), animations: 'disabled' });
        await live.getByRole('button', { name: 'Submit review', exact: true }).click();
        await live.locator('#article-detail-modal').waitFor({ state: 'hidden' });
        assert.equal(sent[2].kind, 'review'); assert.equal(sent[2].outcome, 'agree');
        moderator = true;
        await live.setViewportSize({ width: 1440, height: 1000 });
        await live.reload({ waitUntil: 'domcontentloaded' }); await ready(live);
        await live.locator('#moderation-button').click();
        await live.locator('.decision-form').waitFor();
        assert.match(await live.locator('.prior-value').innerText(), /Before:/);
        await live.locator('.decision-form [name=note]').fill('Confirmed against the original source record.');
        await live.screenshot({ path: path.join(output, 'moderation-desktop.png') });
        await live.getByRole('button', { name: 'Accept', exact: true }).click();
        await live.waitForFunction(() => !!document.querySelector('.decision-form'));
        assert.equal(decisions, 1);
        await live.locator('.dialog-close').click();
        await live.locator('#signout-button').click();
        await live.waitForFunction(() => !CatalogCommunity.user);
        await openFirst(live);
        assert.equal(await live.locator('.detail-edit-btn').isDisabled(), true);
        assert.equal(await live.locator('#article-detail-edit-form').count(), 0);
        await live.close();
        assert.deepEqual(errors, [], 'No uncaught browser errors');
        console.log('Browser checks passed: real read-only Worker handler, full-corpus map, zoom/pan, desktop/mobile, keyboard, CSP, lazy loading, search/export, and mocked signed-in contribution/moderation flows.');
        console.log(`Screenshots: ${output}`);
    } finally {
        if (browser) await browser.close();
        await preview.close();
    }
}
run().then(() => require('./coding-browser.cjs').runCodingBrowser())
    .then(() => require('./validation-browser.cjs').runValidationBrowser())
    .then(() => require('./moderator-browser.cjs').runModeratorBrowser())
    .catch(error => { console.error(error); process.exitCode = 1; });
