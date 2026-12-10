const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const checkSourceLink = require('./source-link.cjs');

async function run() {
    const origin = process.argv[2];
    assert.ok(origin && new URL(origin).origin === origin && origin.startsWith('https://'), 'Pass the exact HTTPS preview origin');
    const indexBytes = await fs.readFile('dist/catalog-index.json');
    const index = JSON.parse(indexBytes);
    const source = JSON.parse(await fs.readFile('data.json', 'utf8'));
    const manifest = JSON.parse(await fs.readFile('dist/manifest.json', 'utf8'));
    const visibleIds = source.filter(article => !article.excluded).map(article => article.id).sort();
    assert.equal(manifest.counts.source, source.length);
    assert.equal(manifest.counts.published, visibleIds.length);
    assert.equal(manifest.counts.excluded, source.length - visibleIds.length);
    assert.deepEqual(index.map(article => article.id).sort(), visibleIds);
    const excluded = source.find(article => article.excluded);
    const output = path.resolve('test-results/hosted-preview');
    await fs.mkdir(output, { recursive: true });
    async function get(resource, options = {}) {
        const response = await fetch(origin + resource, { ...options, signal: AbortSignal.timeout(30000) });
        assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow, noarchive', resource);
        assert.ok(response.headers.get('content-security-policy'), resource);
        return response;
    }
    // Check the preview gate before probing any account or contribution routes.
    const config = await get('/api/config');
    assert.equal(config.status, 200);
    const configuration = await config.json();
    assert.equal(configuration.mode, 'readonly'); assert.equal(configuration.authEnabled, false); assert.equal(configuration.githubEnabled, false);
    assert.ok(Object.keys(configuration).every(key => ['mode', 'authEnabled', 'githubEnabled', 'codingEnabled', 'validationEnabled'].includes(key)));
    for (const feature of ['codingEnabled', 'validationEnabled']) if (Object.hasOwn(configuration, feature)) assert.equal(configuration[feature], false);
    assert.deepEqual(await (await get('/api/session')).json(), { user: null });
    const servedIndex = await get('/catalog-index.json');
    assert.equal(servedIndex.status, 200);
    assert.deepEqual(Buffer.from(await servedIndex.arrayBuffer()), indexBytes);
    assert.equal(index.length, visibleIds.length);
    const articlePath = `/articles/${index[0].id}.json`;
    assert.deepEqual(Buffer.from(await (await get(articlePath)).arrayBuffer()), await fs.readFile('dist' + articlePath));
    for (const resource of [`/articles/${excluded.id}.json`, `/api/articles/${excluded.id}`, '/data.json', '/.dev.vars', '/wrangler.jsonc', '/docs/launch/restart-handoff.md', '/supabase/.temp/linked-project.json']) {
        assert.equal((await get(resource)).status, 404, resource);
    }
    for (const [resource, method] of [
        ['/api/auth/email', 'POST'], ['/api/auth/verify', 'POST'], ['/api/auth/github', 'GET'],
        ['/api/auth/callback?code=preview-probe', 'GET'], ['/api/proposals', 'POST'], ['/api/profile', 'PATCH'],
        ['/api/moderation', 'GET'], [`/api/proposals/${index[0].id}/decision`, 'POST'],
        ['/api/validation/next', 'POST'], ['/api/validation/assessment', 'POST'], ['/api/validation/stats', 'GET'],
    ]) {
        const response = await get(resource, { method, ...(method === 'GET' ? {} : {
            headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{}',
        }) });
        assert.equal(response.status, 503, resource);
        assert.equal((await response.json()).error.code, 'READ_ONLY', resource);
        assert.equal(response.headers.get('set-cookie'), null);
    }
    console.log('Hosted API checks passed: source-matched index/detail, excluded/private files unavailable, account and contribution routes blocked.');

    const errors = [];
    const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}) });
    try {
        for (const width of [1440, 390]) {
            const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 1000 }, deviceScaleFactor: 1, isMobile: width === 390, hasTouch: width === 390 });
            const page = await context.newPage();
            page.on('pageerror', error => errors.push(error.message));
            const requests = [];
            page.on('request', request => requests.push(new URL(request.url()).pathname));
            await page.goto(origin, { waitUntil: 'domcontentloaded' });
            await page.waitForFunction(expected => typeof reviewMapState !== 'undefined' && reviewMapState.lastCells.length === expected, index.length, { timeout: 45000 });
            const expectedAI = index.filter(article => article['ai-reviewed'] === true || article['ai-signoffs'] > 0).length;
            const statusCounts = await page.evaluate(() => behavioralData.reduce((counts, article) => {
                const status = getReviewMapStatus(article); counts[status] = (counts[status] || 0) + 1; return counts;
            }, {}));
            assert.deepEqual(statusCounts, { none: index.length - expectedAI, ai: expectedAI });
            const examples = await page.evaluate(() => [
                { processes: ['Extinction'], signoffs: [] },
                { 'ai-reviewed': true, 'ai-signoffs': 0, 'needs-human': true, signoffs: [] },
                { 'ai-signoffs': 1, signoffs: [] },
                { legacy_signoffs: ['historical'], signoffs: [] },
                { 'ai-reviewed': true, signoffs: ['review-1'] },
                { 'ai-reviewed': true, signoffs: ['review-1', 'review-2', 'review-3'] },
            ].map(getReviewMapStatus));
            assert.deepEqual(examples, ['none', 'ai', 'ai', 'none', 'human1', 'human3']);
            assert.equal(await page.locator('[role=tab]').first().innerText(), 'Map of Articles');
            assert.equal(await page.locator('[role=tab]').first().getAttribute('aria-selected'), 'true');
            const firstTab = await page.locator('[role=tab]').first().boundingBox();
            assert.ok(firstTab.x >= 0 && firstTab.x + firstTab.width <= width + 1, 'Default tab is not clipped');
            if (width === 390) {
                await page.locator('[role=tab]').last().scrollIntoViewIfNeeded();
                const lastTab = await page.locator('[role=tab]').last().boundingBox();
                assert.ok(lastTab.x >= 0 && lastTab.x + lastTab.width <= width + 1, 'Last tab is reachable');
                await page.locator('.nav-content').evaluate(el => { el.scrollLeft = 0; });
            }
            assert.equal(await page.locator('#account-button').isDisabled(), true);
            assert.ok(!requests.includes('/catalog-search.json'), 'Search remains lazy');
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Page fits viewport');
            const stage = page.locator('#review-map-stage');
            await stage.scrollIntoViewIfNeeded();
            const grid = await page.evaluate(() => {
                const canvas = document.querySelector('#review-map-canvas');
                const cell = reviewMapState.lastCells[0];
                return { pixel: [...canvas.getContext('2d').getImageData(cell.x + 2, cell.y + 2, 1, 1).data], cursor: getComputedStyle(canvas).cursor };
            });
            assert.equal(grid.pixel[3], 255);
            assert.notDeepEqual(grid.pixel.slice(0, 3), [13, 17, 23]);
            assert.equal(grid.cursor, 'grab');
            if (width === 1440) {
                const box = await stage.boundingBox();
                await page.mouse.move(box.x + 180, box.y + 150);
                const size = await page.evaluate(() => reviewMapState.cellSize);
                await page.mouse.wheel(0, -180);
                await page.waitForFunction(old => reviewMapState.cellSize > old, size);
                const scroll = await stage.evaluate(el => el.scrollTop);
                await page.mouse.down();
                await page.mouse.move(box.x + 180, box.y + 60, { steps: 8 });
                await page.mouse.up();
                assert.ok(await stage.evaluate(el => el.scrollTop) > scroll);
                assert.equal(await page.locator('#article-detail-modal').isVisible(), false);
            }
            await page.locator('#map-reset').click();
            await stage.scrollIntoViewIfNeeded();
            await page.screenshot({ path: path.join(output, `map-${width}.png`), fullPage: true });
            const point = await page.evaluate(() => {
                const box = document.querySelector('#review-map-canvas').getBoundingClientRect();
                const cell = reviewMapState.lastCells[0];
                return { x: box.x + cell.x + cell.width / 2, y: box.y + cell.y + cell.height / 2 };
            });
            if (width === 390) await page.touchscreen.tap(point.x, point.y);
            else await page.mouse.click(point.x, point.y);
            await page.locator('.detail-review-btn').waitFor();
            await checkSourceLink(page);
            assert.equal(await page.locator('.detail-edit-btn').isDisabled(), true);
            assert.equal(await page.locator('#article-detail-edit-form').count(), 0);
            const popup = await page.locator('.article-detail-modal-content').boundingBox();
            assert.ok(popup.x >= 0 && popup.x + popup.width <= width + 1);
            await page.screenshot({ path: path.join(output, `article-${width}.png`) });
            await page.locator('.detail-review-btn').click();
            await page.getByText('This deployment is read-only.', { exact: false }).waitFor();
            await page.keyboard.press('Escape');
            await page.getByRole('tab', { name: 'Catalog Database', exact: true }).click();
            await page.locator('#search-input').fill(index[0].title);
            await page.waitForFunction(title => currentFilteredData.some(row => row.title === title) && currentFilteredData.length < 20, index[0].title, { timeout: 45000 });
            assert.ok(requests.includes('/catalog-search.json'));
            const priorRequests = requests.length;
            await page.goto(origin + '/?validate=1', { waitUntil: 'domcontentloaded' });
            await page.getByText('AI-assisted validation is not enabled on this deployment. This page is read-only.', { exact: true }).waitFor();
            assert.equal(await page.locator('#account-button').isDisabled(), true);
            assert.equal(await page.locator('#validation-form').count(), 0);
            assert.equal(requests.slice(priorRequests).some(url => /^\/api\/(validation|coding|catalog|articles|search)|^\/(catalog-index|catalog-search|articles\/)/.test(url)), false);
            await page.screenshot({ path: path.join(output, `validation-closed-${width}.png`), fullPage: true });
            await context.close();
        }
        assert.deepEqual(errors, []);
        console.log('Hosted browser checks passed: desktop and touch-phone map, nonblank canvas, zoom/pan, article popup, readonly controls, search, no page overflow or JavaScript errors.');
    } finally { await browser.close(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
