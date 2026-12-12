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
    const profileSaves = [], termProposals = [], disputes = [];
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
        const number = TASKS.indexOf(id) + 1, limited = number === 3, permission = ![2, 4].includes(number) && !limited;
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
            if (url.pathname === '/api/config') value = { mode, authEnabled: mode === 'live', githubEnabled: false, googleEnabled: true, codingEnabled: true, validationEnabled: feature };
            else if (url.pathname === '/api/session') value = { user: identity ? { id: identity, email: 'synthetic@example.test', displayName: identity === USER ? displayName : 'Second synthetic reviewer', publicCredit: identity === USER && publicCredit, role: 'contributor' } : null };
            else if (url.pathname === '/api/auth/email') { assert.equal(body.email, 'synthetic@example.test'); value = { sent: true }; }
            else if (url.pathname === '/api/auth/password') { assert.deepEqual(body, { email: 'synthetic@example.test', password: 'correct horse', create: true }); identity = USER; value = { user: {} }; }
            else if (url.pathname === '/api/auth/verify') { assert.equal(body.token, '123456'); identity = USER; value = { verified: true }; }
            else if (url.pathname === '/api/auth/logout') { identity = null; value = { signedOut: true }; }
            else if (url.pathname === '/api/profile') { assert.equal(request.method(), 'PATCH'); assert.deepEqual(Object.keys(body).sort(), ['displayName', 'publicCredit']); profileSaves.push(body); displayName = body.displayName; publicCredit = body.publicCredit; value = { saved: true }; }
            else if (url.pathname === '/api/catalog') value = [];
            else if (url.pathname === '/api/review-map') value = url.searchParams.get('part') === 'ai' ? [] : {};
            else if (url.pathname === '/api/contributors') value = publicCredit ? [{ display_name: displayName, corrections: 2, reviews: 3, submissions: 1, validations: credit(USER).completed }] : [];
            else if (url.pathname === '/api/terms/proposals' && request.method() === 'POST') { assert.ok(identity); assert.deepEqual(Object.keys(body).sort(), ['definition','kind','rationale','requestId','similarTerms','taskId','term']); termProposals.push(body); status = 201; value = { id: 'p1', term: body.term, status: 'pending' }; }
            else if (url.pathname === '/api/terms/disputes') { assert.ok(identity); assert.deepEqual(Object.keys(body).sort(), ['problem','requestId','subject','suggested','taskId']); disputes.push(body); status = 201; value = { id: 'd1', status: 'pending' }; }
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
        const forbidden = () => requests.filter(value => /^\/api\/(coding|proposals|moderation)/.test(value));
        const form = () => page.locator('#validation-form');
        const mobile = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'validation must fit mobile width');
        await page.goto(preview.origin + '/?validate=1', { waitUntil: 'domcontentloaded' });
        // Read-only/disabled: the main page loads and the Validate Articles tab stays hidden.
        await page.locator('.nav-bar').waitFor(); await page.waitForTimeout(300);
        assert.equal(await page.locator('.nav-btn[data-view="validate"]').isHidden(), true);
        assert.deepEqual(forbidden(), []); assert.equal(requests.some(value => value.startsWith('/api/validation/')), false);

        mode = 'live'; feature = true; await page.reload();
        await page.getByRole('button', { name: 'Create account or sign in', exact: true }).click();
        assert.equal(await page.getByRole('link',{name:'Continue with Google'}).getAttribute('href'),'/api/auth/google?next=validate','Google sign-in returns to the review page');
        await page.locator('#password-signin-form [name="email"]').fill('synthetic@example.test');
        await page.locator('#password-signin-form [name="password"]').fill('correct horse');
        await page.getByRole('button', { name: 'Create account', exact: true }).click();
        await page.getByRole('heading', { name: 'My account', exact: true }).waitFor();
        assert.equal(await page.locator('#community-dialog [name="displayName"]').inputValue(), '');
        assert.equal(await page.locator('#community-dialog [name="displayName"]').getAttribute('required'), null);
        await page.getByRole('button', { name: 'Save preferences', exact: true }).click();
        await page.waitForFunction(() => !document.getElementById('community-dialog'));
        assert.deepEqual(profileSaves, [{ displayName: '', publicCredit: false }]);
        await page.getByRole('heading', { name: /^Fixture validation 1/ }).waitFor();
        assert.equal(await page.locator('.nav-btn[data-view="validate"]').getAttribute('aria-selected'), 'true', 'validation opens as a tab on the main page'); assert.equal(await page.locator('#article-detail-modal').isVisible(), false);
        assert.equal(await page.locator('#validation-next').count(), 0); assert.equal(await page.locator('#validation-form').count(), 1);
        assert.equal(await page.getByRole('button', { name: /^Start with AI/ }).count(), 0);
        assert.equal(await page.getByRole('heading',{name:'Article labels',exact:true}).count(),1);
        assert.equal(await page.getByRole('link',{name:'Open article in a new tab'}).getAttribute('href'),'https://example.test/paper');
        assert.ok((await page.locator('.validation-source-text').innerText()).endsWith('END_OF_SOURCE'));
        assert.equal(await page.locator('#validation-save').innerText(),'Confirm');
        assert.deepEqual(await page.locator('#validation-labels [data-remove]').allInnerTexts(),['Shaping ×']);
        assert.equal(await page.locator('.label-group[data-kind="process"] [data-remove="Shaping"]').count(),1,'labels appear under their type');
        assert.deepEqual((await page.locator('.label-group-name').allInnerTexts()).map(t=>t.replace(/^i\s*/,'')),['Processes','Principles','Measures','Phenomena','Models','Equipment or Apparatus']);
        await page.locator('[data-kind-info="measure"]').click();assert.ok((await page.locator('#validation-term-info').innerText()).startsWith('Measures'));await page.locator('#validation-term-info-close').click();
        for(const name of ['coverage','reasoning','source-access','canonical-exposure','feedback-A','feedback-B'])assert.equal(await form().locator(`[name="${name}"]`).count(),0);
        assert.ok(!(await page.locator('#validation-article').innerText()).includes('AI source support and limits'));
        assert.equal(await page.locator('#validation-article img').count(),0);await mobile();
        await page.screenshot({path:path.join(output,'validation-mobile.png'),fullPage:true});
        await page.setViewportSize({width:1440,height:1000});
        const left=await page.locator('.validation-reader').boundingBox(),right=await page.locator('.validation-decision').boundingBox();assert.ok(right.x>left.x+left.width);
        await page.screenshot({path:path.join(output,'validation-desktop.png'),fullPage:true});
        await page.locator('#validation-propose-term summary').click();
        await page.locator('#term-name').fill('shaping');await page.locator('#term-submit').click();
        assert.ok((await page.locator('#validation-status').innerText()).includes('already in the list'));assert.equal(termProposals.length,0);
        await page.locator('#term-name').fill('Response Latency Drift');await page.locator('#term-name').press('Enter');assert.equal(saves.length,0,'Enter in a proposal must not save the review');
        await page.locator('#term-similar-search').fill('Not a term');await page.locator('#term-similar-search').press('Enter');assert.ok((await page.locator('#validation-status').innerText()).includes('existing list'));
        await page.locator('#term-similar-search').fill('Response Rate');await page.locator('#term-similar-search').press('Enter');
        await page.locator('#term-definition').fill('Change in response latency across trials in a session.');await page.locator('#term-rationale').fill('Response Rate counts responses; this tracks a latency trend.');
        await page.locator('#term-kind').selectOption('measure');await page.locator('#term-submit').click();
        await page.waitForFunction(()=>document.getElementById('validation-status').textContent.includes('sent for review'));
        assert.deepEqual({...termProposals[0],requestId:'x'},{term:'Response Latency Drift',kind:'measure',definition:'Change in response latency across trials in a session.',rationale:'Response Rate counts responses; this tracks a latency trend.',similarTerms:['Response Rate'],taskId:TASKS[0],requestId:'x'});
        assert.deepEqual(await page.locator('#validation-labels [data-remove]').allInnerTexts(),['Shaping ×'],'a proposal never adds a label to the review');
        await page.locator('[data-info="Shaping"]').hover();assert.ok((await page.locator('#validation-term-info').innerText()).includes('Listed as a process'),'hover shows the definition pop-up');
        assert.equal(await page.locator('#validation-term-kind').count(),0,'hover preview has no controls');
        await page.locator('#validation-title').hover();assert.equal(await page.locator('#validation-term-info').isHidden(),true,'pop-up closes when the pointer leaves');
        await page.locator('[data-info="Shaping"]').click();assert.ok((await page.locator('#validation-term-info').innerText()).includes('Listed as a process'));
        await page.locator('#validation-term-kind').selectOption('principle');assert.equal(await page.locator('.label-group[data-kind="principle"] [data-remove="Shaping"]').count(),1,'moved term shows under the new type');
        assert.equal(await page.locator('#validation-save').innerText(),'Save changes');
        await page.locator('#validation-term-kind').selectOption('process');assert.equal(await page.locator('#validation-save').innerText(),'Confirm','moving back restores the original');
        await page.locator('.definition-dispute summary').click();await page.locator('#dispute-problem').fill('too short');await page.locator('#dispute-submit').click();
        assert.ok((await page.locator('#validation-status').innerText()).includes('at least 20 characters'));assert.equal(disputes.length,0);
        await page.locator('#dispute-problem').fill('The rule omits shaping by fading prompts.');await page.locator('#dispute-submit').click();
        await page.waitForFunction(()=>document.getElementById('validation-status').textContent.includes('sent for review'));
        assert.deepEqual({...disputes[0],requestId:'x'},{subject:'Shaping',problem:'The rule omits shaping by fading prompts.',suggested:'',taskId:TASKS[0],requestId:'x'});
        assert.equal(await page.locator('#validation-term-info').isHidden(),true,'pop-up closes after sending');
        await page.evaluate(()=>{document.getElementById('validation-save').click();document.getElementById('validation-save').click();});
        // Confirm moves straight to the next article.
        await page.getByRole('heading',{name:'Fixture validation 2',exact:true}).waitFor();assert.ok((await page.locator('#validation-status').innerText()).includes('Saved and credited'));assert.equal(saves.length,1);assert.equal(saves[0].values.notes,'');assert.equal(credit(USER).completed,1);
        await page.waitForFunction(()=>document.getElementById('validation-stats').textContent.includes('1 saved review'));
        await page.reload();await page.locator('#validation-form').waitFor();
        // The mock next() advances to the second item. The live DB similarly resumes only unfinished tasks.
        await page.getByRole('heading',{name:'Fixture validation 2',exact:true}).waitFor();
        assert.equal(await page.locator('.validation-source-text').count(),0);assert.ok(!(await page.locator('#validation-article').innerText()).includes('DENIED_SOURCE_TEXT'));
        assert.equal(await page.locator('#validation-source-frame').count(),0);
        assert.equal(await page.getByRole('button',{name:'Beside this form',exact:true}).getAttribute('data-href'),'https://pubmed.ncbi.nlm.nih.gov/32165180/');
        for(const host of ['https://pubmed.ncbi.nlm.nih.gov/**','https://example.test/**'])await page.context().route(host,route=>route.fulfill({status:200,contentType:'text/html',body:'<title>Publisher fixture</title>'}));
        const [reader]=await Promise.all([page.waitForEvent('popup'),page.getByRole('button',{name:'Beside this form',exact:true}).click()]);
        await reader.waitForURL('https://pubmed.ncbi.nlm.nih.gov/32165180/');
        assert.equal(await page.evaluate(()=>localStorage.getItem('catalog-article-reader')),'window');
        assert.ok((await page.locator('#validation-reader-status').innerText()).includes('side window'));
        assert.equal(await page.locator('#validation-form').count(),1);await page.screenshot({path:path.join(output,'validation-external-desktop.png')});
        for(const term of ['Response Rate','Matching Law','Habituation','Positive Reinforcement']){await page.locator('#validation-label-search').fill(term);await page.locator('#validation-label-search').press('Enter');}
        await page.locator('#validation-label-search').fill('Stimulus Control');await page.locator('#validation-label-add').click();
        assert.equal(await page.locator('[data-remove="Stimulus Control"]').count(),1,'held terms can be chosen');
        assert.ok(!(await page.locator('[data-remove="Stimulus Control"]').innerText()).includes('hold'),'held terms are not flagged');
        await page.locator('summary').filter({hasText:'Add a note'}).click();await form().locator('[name="notes"]').fill('<img src=x onerror="window.__validationXSS=3"> My optional note.');
        await page.evaluate(()=>CatalogCommunity.refreshSession());assert.ok((await form().locator('[name="notes"]').inputValue()).includes('optional note'));
        await page.locator('#validation-save').click();await page.getByRole('heading',{name:'Fixture validation 3',exact:true}).waitFor();assert.equal(saves[1].values.labels.length,6);assert.ok(saves[1].values.labels.includes('Stimulus Control'));assert.equal(credit(USER).changed,1);
        assert.equal(await page.locator('#validation-article img').count(),0);
        assert.equal(await page.locator('#validation-source-frame').count(),0);await page.locator('#validation-unavailable').click();await page.getByRole('heading',{name:'Fixture validation 4',exact:true}).waitFor();
        assert.deepEqual(saves[2].values,{labels:[],article_kind:'undetermined',notes:''});assert.equal(saves[2].decision,'insufficient');assert.equal(credit(USER).insufficient,1);
        states.get(TASKS[2]).withdrawn=true;assigned=TASKS[2];
        await page.evaluate(id=>CatalogCommunity.validation.task(id),TASKS[2]);
        // The side window left open earlier now shows the next links-only article automatically.
        await reader.waitForURL('https://example.test/paper');assert.ok((await page.locator('#validation-reader-status').innerText()).includes('side window'));await reader.close();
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
        // Only the reader-window preference may be stored; no drafts, labels or account data.
        assert.deepEqual(await page.evaluate(()=>({local:Object.entries(localStorage),session:Object.keys(sessionStorage)})),{local:[['catalog-article-reader','window']],session:[]});
        emptyQueue=true;await page.reload();await page.getByRole('heading',{name:'You’re caught up',exact:true}).waitFor();
        feature=false;const beforeDisabled=requests.length;await page.reload();await page.locator('.nav-bar').waitFor();await page.waitForTimeout(300);assert.equal(await page.locator('.nav-btn[data-view="validate"]').isHidden(),true);
        assert.equal(requests.slice(beforeDisabled).some(p=>p.startsWith('/api/validation/')),false);assert.deepEqual(forbidden(),[]);assert.deepEqual(pageErrors,[]);
        console.log('Validation browser: one-click confirm, edits/five kinds, embedded reader/rights, optional notes, credit, stale/withdrawn history, duplicate saves, account race, XSS/mobile passed.');
    } finally { if (browser) await browser.close(); await preview.close(); }
}

module.exports = { runValidationBrowser };
if (require.main === module) runValidationBrowser({ directory: process.argv[2] }).catch(error => { console.error(error); process.exitCode = 1; });
