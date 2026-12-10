// Isolated fixture only: no real reviewer records, auth, hosted services or model calls.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import http from 'node:http';
import { chromium } from '@playwright/test';

const fixture = spawn('python3', ['-u', 'tools/dual-review/test_local_review.py', '--serve-fixture'], { stdio: ['ignore', 'pipe', 'pipe'] });
let fixtureErrors = '';
fixture.stderr.on('data', chunk => { fixtureErrors = (fixtureErrors + chunk).slice(-8000); });
const lines = createInterface({ input: fixture.stdout });
const ready = Promise.race([
    once(lines, 'line').then(([line]) => JSON.parse(line)),
    once(fixture, 'exit').then(([code]) => { throw Error(`Fixture exited ${code}: ${fixtureErrors}`); }),
    new Promise((_, reject) => { const timer = setTimeout(() => reject(Error('Fixture startup timed out')), 10000); timer.unref(); })
]);
let browser;
try {
    const { origin, root } = await ready;
    browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}) });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [], requests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => requests.push(new URL(request.url()).pathname));
    await page.goto(origin, { waitUntil: 'domcontentloaded' });
    assert.equal(await page.locator('#account-button').count(), 0);
    await page.locator('#local-reviewer').fill('Actual Local Reviewer');
    await page.getByRole('button', { name: 'Load review queue' }).click();
    await page.locator('.local-article-button').click();
    await page.locator('#local-baseline-form').waitFor();
    assert.ok((await page.locator('#local-source').innerText()).endsWith('END_OF_SOURCE'));
    assert.ok(!(await page.locator('body').innerText()).includes('SECRET_CANONICAL_LABEL'));
    assert.ok(!(await page.locator('body').innerText()).includes('SECRET_STORED_SUMMARY'));
    assert.equal(await page.locator('#local-reveal').count(), 0);
    assert.equal(await page.locator('.local-ai-column').count(), 0);
    assert.ok(!requests.some(x => /catalog-index|catalog-search|\/articles\//.test(x)));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    const denied = await page.evaluate(async () => (await fetch('/catalog-index.json')).status);
    assert.equal(denied, 404);
    const hostDenied = await new Promise((resolve, reject) => {
        const request = http.get(origin + '/', { headers: { Host: 'attacker.example' } }, response => {
            response.resume(); resolve(response.statusCode);
        });
        request.once('error', reject);
    });
    assert.equal(hostDenied, 400);
    const crossOrigin = await fetch(origin + '/local-review/article', { method: 'POST', headers: { Origin: 'https://attacker.example', 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(crossOrigin.status, 400);
    await page.locator('#local-kind').selectOption('empirical');
    await page.locator('#detail-labels-search').fill('Shaping');
    await page.locator('.article-label-add').click();
    assert.equal(await page.locator('.article-label-chip').count(), 1);
    await page.locator('#local-outcome').selectOption('coded');
    await page.locator('#local-rationale').fill('The methods explicitly reinforced successive approximations.');
    await page.locator('#local-coverage').fill('Complete supplied methods and final source sentinel.');
    await page.locator('#local-exposure').selectOption('not_seen');
    await page.getByRole('button', { name: 'Save initial draft before reveal' }).click();
    await page.locator('#local-reveal').waitFor();
    const human = path.join(root, 'evidence/dual-review/human');
    const reviewerFolder = path.join(human, (await fs.readdir(human))[0]);
    const versionFolder = path.join(reviewerFolder, (await fs.readdir(reviewerFolder))[0]);
    const baseline = await fs.readFile(path.join(versionFolder, 'baseline.json'), 'utf8');
    assert.equal(JSON.parse(baseline).authenticated, false);
    await assert.rejects(fs.access(path.join(versionFolder, 'reveal.json')));
    await page.locator('#local-reveal').click();
    await page.locator('#local-notes-form').waitFor();
    assert.equal(await page.locator('.local-ai-column').count(), 2);
    assert.ok((await page.locator('#local-comparison').innerText()).includes('actual-fresh-A'));
    assert.ok((await page.locator('#local-comparison').innerText()).includes('Successive approximations were reinforced.'));
    await fs.access(path.join(versionFolder, 'reveal.json'));
    await page.locator('#local-notes').fill('The source supports these labels; this note follows AI exposure.');
    await page.getByRole('button', { name: 'Save separate comparison notes' }).click();
    await page.waitForFunction(() => document.getElementById('local-article-status').textContent.includes('Comparison notes saved separately'));
    await page.locator('#local-next-article').waitFor();
    assert.equal((await fs.readdir(path.join(versionFolder, 'notes'))).length, 1);
    assert.equal(await fs.readFile(path.join(versionFolder, 'baseline.json'), 'utf8'), baseline);
    await page.keyboard.press('Escape');
    assert.ok((await page.locator('#local-status').innerText()).includes('1 of 1 initial drafts saved'));
    await page.locator('.local-article-button').click();
    await page.locator('#local-reveal').waitFor();
    assert.equal(await page.locator('#local-baseline-form').count(), 0);
    await page.keyboard.press('Escape');

    const chooseReviewer = async name => {
        await page.locator('#local-reviewer').fill(name);
        await page.getByRole('button', { name: 'Load review queue' }).click();
        await page.locator('.local-article-button').click();
        await page.locator('#local-draft-area').waitFor();
    };
    const fillBaseline = async () => {
        await page.locator('#local-kind').selectOption('empirical');
        await page.locator('#local-outcome').selectOption('coded');
        await page.locator('#local-rationale').fill('This is a valid human draft before this workflow reveals AI labels.');
        await page.locator('#local-coverage').fill('Complete supplied source; no figures.');
        await page.locator('#local-exposure').selectOption('not_seen');
    };
    const holdResponse = async routePath => {
        let reached, release, finished;
        const waiting = new Promise(resolve => { reached = resolve; });
        const gate = new Promise(resolve => { release = resolve; });
        const done = new Promise(resolve => { finished = resolve; });
        const pattern = `**/local-review/${routePath}`;
        const handler = async route => {
            try {
                const response = await route.fetch(); reached(); await gate;
                await route.fulfill({ response });
            } finally { finished(); }
        };
        await page.route(pattern, handler);
        return { waiting, release: async () => { release(); await done; await page.unroute(pattern, handler); } };
    };
    const assertUnexposed = async () => {
        await page.locator('#local-baseline-form').waitFor();
        assert.equal(await page.locator('.local-ai-column').count(), 0);
        assert.equal(await page.locator('#local-reveal').count(), 0);
        assert.ok((await page.locator('.local-notice').last().innerText()).includes('Unexposed reviewer'));
    };

    // The server commits old operations, but delayed responses cannot mutate a
    // closed/reopened modal or a different reviewer's current draft.
    await chooseReviewer('Delayed baseline reviewer'); await fillBaseline();
    const delayedBaseline = await holdResponse('baseline');
    await page.getByRole('button', { name: 'Save initial draft before reveal' }).click();
    await delayedBaseline.waiting;
    await page.keyboard.press('Escape'); await chooseReviewer('Unexposed reviewer');
    await delayedBaseline.release(); await assertUnexposed();
    await page.keyboard.press('Escape'); await chooseReviewer('Delayed baseline reviewer');
    const delayedReveal = await holdResponse('reveal');
    await page.locator('#local-reveal').click(); await delayedReveal.waiting;
    await page.keyboard.press('Escape'); await chooseReviewer('Unexposed reviewer');
    await delayedReveal.release(); await assertUnexposed();
    await page.keyboard.press('Escape'); await chooseReviewer('Actual Local Reviewer');
    await page.locator('#local-reveal').click(); await page.locator('#local-notes-form').waitFor();
    await page.locator('#local-notes').fill('Delayed comparison notes still belong to the original local reviewer.');
    const delayedNotes = await holdResponse('notes');
    await page.getByRole('button', { name: 'Save separate comparison notes' }).click(); await delayedNotes.waiting;
    await page.keyboard.press('Escape'); await chooseReviewer('Unexposed reviewer');
    await delayedNotes.release(); await assertUnexposed();
    assert.ok(!(await page.locator('#local-article-status').innerText()).includes('Comparison notes saved'));
    assert.deepEqual(errors, []);
    console.log('Local review browser checks passed: source-only isolation, mobile layout, immutable initial draft, delayed A/B reveal, separate notes, own progress, origin/host checks, resume, and stale baseline/reveal/notes response isolation.');
} finally {
    await browser?.close();
    lines.close(); fixture.kill('SIGTERM');
    if (fixture.exitCode === null) await once(fixture, 'exit');
}
