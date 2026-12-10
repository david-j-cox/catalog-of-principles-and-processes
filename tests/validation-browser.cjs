/* Real built validation portal with same-origin mocks; no emails, DB, or hosted calls. */
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const ROOT = process.env.VALIDATION_BROWSER_ROOT || path.resolve(__dirname, '..');
const { chromium } = require(require.resolve('@playwright/test', { paths: [ROOT] }));

async function runValidationBrowser(options = {}) {
    const output = path.resolve(ROOT, 'test-results/validation');
    await fs.mkdir(output, { recursive: true });
    const directory = typeof options === 'string' ? options : options.directory || process.env.VALIDATION_BROWSER_DIRECTORY;
    const startPreview = options.startPreview || (await import(pathToFileURL(path.join(ROOT, 'tools/preview.mjs')).href)).startPreview;
    const preview = await startPreview(directory ? { directory: pathToFileURL(path.resolve(directory) + path.sep) } : {});
    const USER = '20000000-0000-4000-8000-000000000001', OTHER = '20000000-0000-4000-8000-000000000002';
    const TASKS = Array.from({ length: 6 }, (_, index) => `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`);
    const H = char => char.repeat(64), at = '2026-12-04T12:00:00Z';
    const vocabulary = { Shaping: 'process', 'Response Rate': 'measure', 'Matching Law': 'model', Habituation: 'phenomenon', 'Positive Reinforcement': 'principle', 'Stimulus Control': 'principle' };
    const codebook = { labels: Object.fromEntries(Object.keys(vocabulary).map(term => [term, { unresolved_boundary: term === 'Stimulus Control' }])) };
    const ownCoverage = 'I examined the supplied synthetic methods and results; figures are absent.';
    const ownReason = 'The synthetic operations and measured outcomes support these judgments, with the listed source limits.';
    const source = 'Synthetic methods and results only. '.repeat(900) + '\n<script>window.__validationXSS=1</script>\nEND_OF_SOURCE';
    const states = new Map(TASKS.map(id => [id, { stale: false, saved: new Map() }]));
    let mode = 'readonly', feature = false, identity = null, assigned = null, emptyQueue = false, duplicateNext = false, delayed = null, serial = 0, displayName = '', publicCredit = false, publicMode = false;
    const profileSaves = [];
    const requests = [], saves = [], pageErrors = [], forbiddenExternal = [];
    const ordered = value => Array.isArray(value) ? value.map(ordered) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])])) : value;
    const scientific = value => Object.fromEntries(['labels', 'candidates', 'article_kind', 'disposition', 'empty_reasons', 'gaps'].map(key => [key, value[key]]));
    function ai(number, pass) {
        const limited = number === 3;
        const labels = limited ? [] : [{ term: 'Shaping', kind: 'process', role: 'focal', finding: 'implemented', locator: pass === 'A' ? ' Methods ' : 'Methods', support: pass === 'A' ? ' Synthetic successive approximations were reinforced. ' : 'Synthetic successive approximations were reinforced.' }];
        if (pass === 'B' && !limited) labels.push({ term: 'Response Rate', kind: 'measure', role: 'focal', finding: 'observed', locator: 'Results', support: 'Synthetic responses per minute were measured.' });
        return { pass, review_hash: H(pass.toLowerCase()), review: { article_kind: limited ? 'undetermined' : 'empirical', disposition: limited ? 'insufficient_source' : 'supported', labels: labels.map(label => pass === 'A' ? Object.fromEntries(Object.entries(label).reverse()) : label), candidates: [], empty_reasons: { processes: limited ? 'No article text.' : '', principles: 'No qualifying observed principle comparison.', other_tags: limited || pass === 'A' ? 'No qualifying other tag.' : '' }, gaps: [limited ? 'No article URL or text is available.' : 'Figures are absent.'], inspected_coverage: 'AI_COVERAGE_MUST_NOT_BECOME_HUMAN_READING' } };
    }
    function task(id, owner = identity) {
        const number = TASKS.indexOf(id) + 1, limited = number === 3, permission = number !== 2 && !limited;
        if (states.get(id).withdrawn) return { id, article_id: `10000000-0000-4000-8000-${String(number).padStart(12, '0')}`, article_version: number, binding_key: H(String(number)), exposed_at: at, stale: true, access_withdrawn: true, saved: states.get(id).saved.get(owner) || null };
        return { id, article_id: `10000000-0000-4000-8000-${String(number).padStart(12, '0')}`, article_version: number, binding_key: H(String(number)), exposed_at: at, stale: states.get(id).stale,
            citation: { title: `Fixture validation ${number}${number === 1 ? ' <img src=x onerror="window.__validationXSS=2">' : ''}`, authors: ['Synthetic Author'], year: 2026, journal: 'Synthetic test', url: limited || number === 2 ? null : 'https://example.test/paper', doi: null },
            source: { url: limited ? null : number <= 2 ? 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&retmode=xml&id=32165180' : 'https://example.test/paper', tier: limited ? 'title_only' : 'full_text', coverage: limited ? 'Citation only.' : 'Synthetic extraction; figures absent.', redistribution: { allowed: permission, license: permission ? 'Synthetic test material' : null }, text: permission ? source : 'DENIED_SOURCE_TEXT_MUST_NOT_DISPLAY' },
            method: { protocol: 'Synthetic source-based criteria. No real research data.', vocabulary, codebook }, bindings: {}, ai_assessments: ['A', 'B'].map(pass => ai(number, pass)), saved: states.get(id).saved.get(owner) || null };
    }
    function credit(owner) {
        const rows = [...states.values()].map(state => state.saved.get(owner)).filter(Boolean);
        return { completed: rows.length, confirmed: rows.filter(row => row.outcome === 'confirmed').length, changed: rows.filter(row => row.outcome === 'changed').length, insufficient: rows.filter(row => row.outcome === 'insufficient').length, articles: new Set(rows.map(row => row.task_id)).size };
    }
    function next() {
        if (emptyQueue) return null;
        if (identity === OTHER) return task(TASKS[5]);
        if (assigned && !states.get(assigned).saved.has(identity) && !states.get(assigned).stale) return task(assigned);
        assigned = TASKS.find(id => !states.get(id).saved.has(identity) && !states.get(id).stale) || null;
        return assigned ? task(assigned) : null;
    }
    let browser;
    try {
        browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}) });
        const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
        page.on('pageerror', error => pageErrors.push(error.message));
        await page.route('**/*', async route => {
            const request = route.request(), url = new URL(request.url());
            if (url.origin !== preview.origin) { forbiddenExternal.push(url.origin); return route.abort(); }
            requests.push(url.pathname + url.search);
            if (!url.pathname.startsWith('/api/')) return route.continue();
            const body = request.postData() ? request.postDataJSON() : null;
            let status = 200, value;
            if (url.pathname === '/api/config') value = { mode, authEnabled: mode === 'live', githubEnabled: false, codingEnabled: true, validationEnabled: feature };
            else if (url.pathname === '/api/session') value = { user: identity ? { id: identity, email: 'synthetic@example.test', displayName: identity === USER ? displayName : 'Second synthetic reviewer', publicCredit: identity === USER && publicCredit, role: 'contributor' } : null };
            else if (url.pathname === '/api/auth/email') { assert.equal(body.email, 'synthetic@example.test'); value = { sent: true }; }
            else if (url.pathname === '/api/auth/verify') { assert.equal(body.token, '123456'); identity = USER; value = { verified: true }; }
            else if (url.pathname === '/api/auth/logout') { identity = null; value = { signedOut: true }; }
            else if (url.pathname === '/api/profile') { assert.equal(request.method(), 'PATCH'); assert.deepEqual(Object.keys(body).sort(), ['displayName', 'publicCredit']); profileSaves.push(body); displayName = body.displayName; publicCredit = body.publicCredit; value = { saved: true }; }
            else if (url.pathname === '/api/catalog' && publicMode) value = [];
            else if (url.pathname === '/api/contributors' && publicMode) value = publicCredit ? [{ display_name: displayName, corrections: 2, reviews: 3, submissions: 1, validations: credit(USER).completed }] : [];
            else if (url.pathname === '/api/validation/stats') { assert.ok(identity); value = credit(identity); }
            else if (url.pathname === '/api/validation/next') { assert.equal(request.method(), 'POST'); assert.deepEqual(body, {}); assert.ok(identity); value = { task: next() }; }
            else if (url.pathname === '/api/validation/task') { assert.ok(identity); value = task(url.searchParams.get('task_id')); }
            else if (url.pathname === '/api/validation/decision') {
                assert.ok(identity); saves.push(structuredClone(body));
                assert.deepEqual(Object.keys(body).sort(), ['articleVersion','bindingKey','decision','requestId','taskId','values']);
                assert.deepEqual(Object.keys(body.values).sort(), ['article_kind','labels','notes']);
                const current = task(body.taskId), state = states.get(body.taskId), initial = current.ai_assessments[0].review;
                assert.equal(body.bindingKey,current.binding_key); assert.equal(body.articleVersion,current.article_version);
                if(state.stale){status=409;value={error:{code:'STALE_VALIDATION_TASK',message:'This version changed. Reload it.'}};}
                else if(state.saved.has(identity)){status=409;value={error:{code:'VALIDATION_ALREADY_SAVED',message:'A review is already saved.'}};}
                else {
                    const outcome=body.decision==='insufficient'||initial.disposition==='insufficient_source'?'insufficient':JSON.stringify(body.values.labels)===JSON.stringify(initial.labels.map(l=>l.term).sort())&&body.values.article_kind===initial.article_kind?'confirmed':'changed';
                    const receipt={id:`30000000-0000-4000-8000-${String(++serial).padStart(12,'0')}`,task_id:body.taskId,phase:'ai_assisted_first',base_pass:'A',outcome,created_at:at,workflow:'quick_validation_v1'};
                    const assessment={...body.values,labels:body.values.labels.map(term=>({term,kind:vocabulary[term]})),workflow:'quick_validation_v1',source_access:body.decision==='insufficient'?'not_accessed':'not_reported'};
                    state.saved.set(identity,{...receipt,assessment});
                    if(duplicateNext){duplicateNext=false;status=409;value={error:{code:'VALIDATION_ALREADY_SAVED',message:'Another tab saved. Reload its receipt.'}};}
                    else {status=201;value=receipt;}
                }
            } else { status = 500; value = { error: { message: `Unexpected API: ${url.pathname}` } }; }
            if (delayed && delayed.path === url.pathname) { const wait = delayed; delayed = null; wait.reached(); await wait.gate; }
            await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
        });
        const forbidden = () => requests.filter(value => /^\/api\/(catalog|articles|search|coding|proposals|moderation)|^\/(catalog-index|catalog-search|articles\/)/.test(value));
        const form = () => page.locator('#validation-form');
        const mobile = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'validation must fit mobile width');
        await page.goto(preview.origin + '/?validate=1', { waitUntil: 'domcontentloaded' });
        await page.getByText('AI-assisted validation is not enabled on this deployment. This page is read-only.').waitFor();
        assert.deepEqual(forbidden(), []); assert.equal(requests.some(value => value.startsWith('/api/validation/')), false);

        mode = 'live'; feature = true; await page.reload();
        await page.getByRole('button', { name: 'Create account or sign in', exact: true }).click();
        await page.locator('#email-signin-form [name="email"]').fill('synthetic@example.test');
        await page.locator('#email-signin-form button').click();
        await page.locator('#code-signin-form [name="token"]').fill('123456');
        await page.locator('#code-signin-form button').click();
        await page.getByRole('heading', { name: 'My account', exact: true }).waitFor();
        assert.equal(await page.locator('#community-dialog [name="displayName"]').inputValue(), '');
        assert.equal(await page.locator('#community-dialog [name="displayName"]').getAttribute('required'), null);
        await page.getByRole('button', { name: 'Save preferences', exact: true }).click();
        await page.waitForFunction(() => !document.getElementById('community-dialog'));
        assert.deepEqual(profileSaves, [{ displayName: '', publicCredit: false }]);
        await page.getByRole('heading', { name: /^Fixture validation 1/ }).waitFor();
        assert.equal(await page.locator('.nav-bar').count(), 0); assert.equal(await page.locator('#article-detail-modal').isVisible(), false);
        assert.equal(await page.locator('#validation-next').count(), 0); assert.equal(await page.locator('#validation-form').count(), 1);
        assert.equal(await page.getByRole('button', { name: /^Start with AI/ }).count(), 0);
        assert.equal(await page.getByRole('heading',{name:'Article labels',exact:true}).count(),1);
        assert.equal(await page.getByRole('link',{name:'Open article in a new tab'}).getAttribute('href'),'https://example.test/paper');
        assert.ok((await page.locator('.validation-source-text').innerText()).endsWith('END_OF_SOURCE'));
        assert.equal(await page.locator('#validation-save').innerText(),'Confirm');
        assert.equal(await page.locator('#validation-labels').innerText(),'Shaping ×');
        for(const name of ['coverage','reasoning','source-access','canonical-exposure','feedback-A','feedback-B'])assert.equal(await form().locator(`[name="${name}"]`).count(),0);
        assert.ok(!(await page.locator('#validation-article').innerText()).includes('AI source support and limits'));
        assert.equal(await page.locator('#validation-article img').count(),0);await mobile();
        await page.screenshot({path:path.join(output,'validation-mobile.png'),fullPage:true});
        await page.setViewportSize({width:1440,height:1000});
        const left=await page.locator('.validation-reader').boundingBox(),right=await page.locator('.validation-decision').boundingBox();assert.ok(right.x>left.x+left.width);
        await page.screenshot({path:path.join(output,'validation-desktop.png'),fullPage:true});
        await page.evaluate(()=>{document.getElementById('validation-save').click();document.getElementById('validation-save').click();});
        await page.locator('#validation-saved').waitFor();assert.equal(saves.length,1);assert.equal(saves[0].values.notes,'');assert.equal(credit(USER).completed,1);
        await page.waitForFunction(()=>document.getElementById('validation-stats').textContent.includes('1 saved reviews'));
        await page.reload();await page.locator('#validation-form').waitFor();
        // The mock next() advances to the second item. The live DB similarly resumes only unfinished tasks.
        await page.getByRole('heading',{name:'Fixture validation 2',exact:true}).waitFor();
        assert.equal(await page.locator('.validation-source-text').count(),0);assert.ok(!(await page.locator('#validation-article').innerText()).includes('DENIED_SOURCE_TEXT'));
        assert.equal(await page.locator('#validation-source-frame').getAttribute('src'),'https://pubmed.ncbi.nlm.nih.gov/32165180/');
        assert.equal(await page.locator('#validation-source-frame').getAttribute('referrerpolicy'),'no-referrer');
        assert.ok(!(await page.locator('#validation-source-frame').getAttribute('sandbox')).includes('allow-top-navigation'));
        for(const term of ['Response Rate','Matching Law','Habituation','Positive Reinforcement']){await page.locator('#validation-label-search').fill(term);await page.locator('#validation-label-search').press('Enter');}
        await page.locator('#validation-label-search').fill('Stimulus Control');await page.locator('#validation-label-add').click();
        assert.ok((await page.locator('#validation-status').innerText()).includes('further scientific review'));
        assert.equal(await page.locator('[data-remove="Stimulus Control"]').count(),0);
        await page.locator('summary').filter({hasText:'Add a note'}).click();await form().locator('[name="notes"]').fill('<img src=x onerror="window.__validationXSS=3"> My optional note.');
        await page.evaluate(()=>CatalogCommunity.refreshSession());assert.ok((await form().locator('[name="notes"]').inputValue()).includes('optional note'));
        await page.locator('#validation-save').click();await page.locator('#validation-saved').waitFor();assert.equal(saves[1].values.labels.length,5);assert.equal(credit(USER).changed,1);
        assert.equal(await page.locator('#validation-saved img').count(),0);
        await page.locator('#validation-next').click();await page.getByRole('heading',{name:'Fixture validation 3',exact:true}).waitFor();
        assert.equal(await page.locator('#validation-source-frame').count(),0);await page.locator('#validation-unavailable').click();await page.locator('#validation-saved').waitFor();
        assert.deepEqual(saves[2].values,{labels:[],article_kind:'undetermined',notes:''});assert.equal(saves[2].decision,'insufficient');assert.equal(credit(USER).insufficient,1);
        states.get(TASKS[2]).withdrawn=true;assigned=TASKS[2];
        await page.evaluate(id=>CatalogCommunity.validation.task(id),TASKS[2]);
        await page.locator('#validation-next').click();await page.getByRole('heading',{name:'Fixture validation 4',exact:true}).waitFor();
        duplicateNext=true;await page.locator('#validation-save').click();await page.locator('#validation-check-save').waitFor();
        assert.equal(await page.locator('#validation-save').isDisabled(),true);
        await page.locator('#validation-check-save').click();await page.locator('#validation-saved').waitFor();assert.equal(credit(USER).completed,4);
        states.get(TASKS[3]).withdrawn=true;await page.locator('#validation-reload').click();await page.getByRole('heading',{name:'Article access withdrawn'}).waitFor();
        assert.equal(await page.locator('.validation-reader').count(),0);assert.equal(await page.locator('#validation-saved').count(),1);
        await page.locator('#validation-next').click();await page.getByRole('heading',{name:'Fixture validation 5',exact:true}).waitFor();
        let reached,release;const waiting=new Promise(r=>{reached=r;}),gate=new Promise(r=>{release=r;});delayed={path:'/api/validation/decision',reached,gate};
        await page.locator('#validation-save').click();await waiting;
        await page.locator('#signout-button').click();await page.getByRole('button',{name:'Create account or sign in',exact:true}).waitFor();assert.equal(await page.locator('#validation-vocabulary').count(),0);
        identity=OTHER;await page.evaluate(()=>CatalogCommunity.refreshSession());await page.getByRole('heading',{name:'Fixture validation 6',exact:true}).waitFor();release();await page.waitForTimeout(80);
        assert.equal(await page.locator('#validation-saved').count(),0);assert.ok(!(await page.locator('#validation-article').innerText()).includes('Fixture validation 5'));
        states.get(TASKS[5]).stale=true;await page.locator('#validation-save').click();await page.locator('#validation-check-save').waitFor();assert.equal(states.get(TASKS[5]).saved.has(OTHER),false);
        await page.locator('#validation-check-save').click();await page.getByText('This version is read-only.',{exact:false}).waitFor();assert.equal(await page.locator('#validation-form').count(),0);
        await page.setViewportSize({width:390,height:844});await mobile();
        assert.equal(await page.evaluate(()=>window.__validationXSS),undefined);
        assert.deepEqual(await page.evaluate(()=>({local:Object.keys(localStorage),session:Object.keys(sessionStorage)})),{local:[],session:[]});
        emptyQueue=true;await page.reload();await page.getByRole('heading',{name:'You’re caught up',exact:true}).waitFor();
        feature=false;const beforeDisabled=requests.length;await page.reload();await page.getByText('AI-assisted validation is not enabled on this deployment. This page is read-only.').waitFor();
        assert.equal(requests.slice(beforeDisabled).some(p=>p.startsWith('/api/validation/')),false);assert.deepEqual(forbidden(),[]);assert.deepEqual(pageErrors,[]);
        console.log('Validation browser: one-click confirm, edits/five kinds, embedded reader/rights, optional notes, credit, stale/withdrawn history, duplicate saves, account race, XSS/mobile passed.');
    } finally { if (browser) await browser.close(); await preview.close(); }
}

module.exports = { runValidationBrowser };
if (require.main === module) runValidationBrowser({ directory: process.argv[2] }).catch(error => { console.error(error); process.exitCode = 1; });
