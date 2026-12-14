/* Built portal, synthetic accounts and mocked APIs only; never sends email. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('@playwright/test');

async function runModeratorBrowser() {
    const { startPreview } = await import('../tools/preview.mjs');
    const preview = await startPreview();
    const output = path.resolve('test-results/moderators');
    await fs.mkdir(output, { recursive: true });
    const browser = await chromium.launch({ headless: true });
    try {
        for (const width of [1440, 390]) {
            let role = 'contributor', application = null;
            const writes = [], errors = [];
            const context = await browser.newContext({ viewport: { width, height: 900 } });
            const page = await context.newPage();
            page.on('pageerror', error => errors.push(error.message));
            await page.route('**/*', async route => {
                const url = new URL(route.request().url());
                if (url.origin !== preview.origin) return route.abort();
                if (!url.pathname.startsWith('/api/')) return route.continue();
                const method = route.request().method();
                const body = route.request().postData() ? route.request().postDataJSON() : null;
                let data;
                if (url.pathname === '/api/config') data = { mode: 'live', authEnabled: true, githubEnabled: false, validationEnabled: false };
                else if (url.pathname === '/api/session') data = { user: { id: role === 'admin' ? '10000000-0000-4000-8000-000000000001' : '10000000-0000-4000-8000-000000000002', email: 'fixture@example.test', displayName: role === 'admin' ? 'Operator' : 'Reviewer', publicCredit: false, role } };
                else if (url.pathname === '/api/terms/proposals' && method === 'GET') data = [];
                else if (url.pathname === '/api/catalog' || url.pathname === '/api/contributors') data = [];
                else if (url.pathname === '/api/review-map') data = url.searchParams.get('part') === 'ai' ? [] : {};
                else if (url.pathname === '/api/terms/review' && method === 'GET') data = { pending_count: 0, proposals: [] };
                else if (url.pathname === '/api/moderators/application') {
                    if (method === 'POST') {
                        assert.deepEqual(Object.keys(body).sort(), ['requestId', 'statement']);
                        writes.push(body);
                        application = { id: '20000000-0000-4000-8000-000000000001', statement: body.statement, status: 'pending', active: false, display_name: '<img src=x onerror="window.__moderatorXSS=2">' };
                    }
                    data = application;
                } else if (url.pathname === '/api/moderators/applications') {
                    assert.equal(role, 'admin');
                    data = { applications: [application], next_cursor: null };
                } else if (url.pathname.endsWith('/decision')) {
                    assert.equal(role, 'admin'); assert.equal(body.decision, 'approved');
                    assert.deepEqual(Object.keys(body).sort(), ['decision', 'note']);
                    writes.push(body); application = { ...application, status: 'approved', active: true, decision_note: body.note }; data = application;
                } else if (url.pathname.endsWith('/revoke')) {
                    assert.equal(role, 'admin'); assert.deepEqual(Object.keys(body), ['note']);
                    writes.push(body); application = { ...application, active: false }; data = application;
                } else throw new Error('Unexpected moderator browser request: ' + url.pathname);
                return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
            });
            async function account() {
                await page.goto(preview.origin + '/?validate=1');
                await page.locator('#account-button').click();
            }
            await page.goto(preview.origin + '/');
            await page.locator('.nav-btn[data-view="contributors"]').click();
            await page.locator('#contributors-view .volunteer-moderator').click();
            await page.getByText('Apply to be a moderator', { exact: true }).waitFor();
            assert.equal(await page.locator('#about-view .volunteer-moderator').count(), 1, 'About page also links to the application');
            await page.keyboard.press('Escape');
            await account();
            await page.getByRole('button', { name: 'Moderator application', exact: true }).click();
            const statement = 'I have experience checking scientific evidence. <img src=x onerror="window.__moderatorXSS=1">';
            await page.locator('#moderator-application-form [name=statement]').fill(statement);
            await page.getByRole('button', { name: 'Submit application', exact: true }).click();
            await page.getByText('pending', { exact: true }).waitFor();
            assert.equal(await page.locator('#moderator-application-form').count(), 0);
            assert.equal(writes.length, 1);
            role = 'admin'; await account();
            await page.getByRole('button', { name: 'Manage moderators', exact: true }).click();
            await page.locator('.moderator-decision-form [name=note]').fill('Experience checked against the moderation criteria.');
            await page.getByRole('button', { name: 'Appoint moderator', exact: true }).click();
            await page.getByRole('button', { name: 'Remove moderator access', exact: true }).waitFor();
            assert.equal(await page.locator('#community-dialog img').count(), 0);
            assert.equal(await page.evaluate(() => window.__moderatorXSS), undefined);
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
            await page.screenshot({ path: path.join(output, `operator-${width}.png`) });
            await page.locator('.moderator-decision-form [name=note]').fill('Access removed by the operator after review.');
            await page.getByRole('button', { name: 'Remove moderator access', exact: true }).click();
            await page.getByText('Status: approved · access removed', { exact: true }).waitFor();
            role = 'moderator'; await account();
            assert.equal(await page.getByRole('button', { name: 'Manage moderators', exact: true }).count(), 0);
            await page.getByRole('button', { name: 'Moderator application', exact: true }).click();
            await page.getByText('Moderator access: removed', { exact: true }).waitFor();
            assert.equal(writes.length, 3);
            assert.deepEqual(errors, []);
            await context.close();
        }
        console.log('Moderator browser checks passed: desktop/mobile application, operator appointment/revocation, role controls, escaped statements/names and no page errors.');
    } finally { await browser.close(); await preview.close(); }
}

module.exports = { runModeratorBrowser };
if (require.main === module) runModeratorBrowser().catch(error => { console.error(error); process.exitCode = 1; });
