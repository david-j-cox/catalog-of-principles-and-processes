const assert = require('node:assert/strict');

module.exports = async function checkSourceLink(page) {
    const link = page.locator('.detail-source-link');
    assert.equal(await link.innerText(), 'Open article');
    const source = await link.getAttribute('href');
    assert.match(source, /^https?:\/\//);
    assert.equal(source, await page.locator('.review-map-detail-header h3 a').getAttribute('href'));
    assert.equal(await link.getAttribute('target'), '_blank');
    assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
    assert.equal(await page.locator('.detail-copy-link-btn').count(), 0);
    // Check navigation behavior without depending on publisher access or paywalls.
    const matches = url => url.href === source;
    const respond = route => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Source navigation test</title>' });
    const context = page.context();
    await context.route(matches, respond);
    try {
        const opened = page.waitForEvent('popup');
        await link.click();
        const popup = await opened;
        try {
            await popup.waitForLoadState('domcontentloaded');
            assert.equal(popup.url(), source);
            assert.equal(await popup.evaluate(() => window.opener), null);
            assert.equal(await page.locator('#article-detail-modal').isVisible(), true);
        } finally { await popup.close(); }
    } finally { await context.unroute(matches, respond); }
};
