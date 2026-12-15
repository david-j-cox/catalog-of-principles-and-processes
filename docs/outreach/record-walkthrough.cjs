const { chromium } = require(require.resolve('@playwright/test', { paths: ['/Users/davidjcox/Documents/campus-worktrees/aa041c1b'] }));
const BASE = 'http://127.0.0.1:54198';
(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: '/tmp/catalog-video/raw', size: { width: 1280, height: 720 } } });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  // Show the site as an ordinary signed-in contributor (not the preview's operator account).
  // Start signed out, as a first-time visitor sees the live site (Google sign-in on, as in production).
  // Sign-up, code confirmation and profile calls are answered here; nothing reaches a real account.
  let user = null;
  const newUser = { id: '90000000-0000-4000-8000-000000000002', email: 'jordan.reviewer@example.org', displayName: '', publicCredit: false, role: 'contributor' };
  const ok = (r, body) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/config', r => ok(r, { mode: 'live', authEnabled: true, githubEnabled: false, googleEnabled: true, codingEnabled: false, validationEnabled: true }));
  await page.route('**/api/session', r => ok(r, { user }));
  await page.route('**/api/auth/password', r => ok(r, { confirmationRequired: true }));
  await page.route('**/api/auth/verify', r => { user = { ...newUser }; ok(r, {}); });
  await page.route('**/api/profile', r => { const b = JSON.parse(r.request().postData() || '{}'); user = { ...user, displayName: b.displayName, publicCredit: b.publicCredit }; ok(r, {}); });
  await page.route('**/api/terms/proposals', r => ok(r, []));
  await page.route('**/api/moderators/application', r => r.request().method() === 'GET' ? r.fulfill({ status: 200, contentType: 'application/json', body: 'null' }) : r.continue());
  // The preview has no search server; answer searches from the catalog file, as the live site does.
  const records = JSON.parse(require('fs').readFileSync('/Users/davidjcox/Documents/campus-worktrees/aa041c1b/data.json', 'utf8')).filter(r => !r.excluded);
  await page.route('**/api/search*', r => { const q = new URL(r.request().url()).searchParams.get('q').toLowerCase();
    const ids = records.filter(x => [x.title, x.abstract, ...(x.processes || []), ...(x.principles || []), ...(x.process || [])].join(' ').toLowerCase().includes(q)).map(x => x.id);
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ids) }); });
  const wait = ms => page.waitForTimeout(ms);
  const T0 = Date.now();
  const caption = async (text, sub = '') => (console.log('CAP', ((Date.now()-T0)/1000).toFixed(1), text), page.evaluate(([t, s]) => {
    let el = document.getElementById('vid-caption');
    if (!el) { el = document.createElement('div'); el.id = 'vid-caption';
      Object.assign(el.style, { position: 'fixed', left: '50%', bottom: '28px', transform: 'translateX(-50%)', zIndex: 99999, maxWidth: '1040px', width: 'calc(100% - 120px)',
        background: 'rgba(8,12,18,0.92)', color: '#fff', border: '1px solid #4a9eba', borderRadius: '10px', padding: '14px 22px', font: '600 24px/1.35 Inter, system-ui, sans-serif', textAlign: 'center', textWrap: 'balance', boxShadow: '0 6px 24px rgba(0,0,0,.5)' }); }
    const host = document.querySelector('dialog[open]') || document.body; if (el.parentElement !== host) { host.appendChild(el); if (host.tagName === 'DIALOG') host.style.overflow = 'visible'; }
    el.innerHTML = t + (s ? `<div style="font-weight:400;font-size:18px;color:#c9d1d9;margin-top:4px">${s}</div>` : '');
  }, [text, sub]));
  const clean = async () => page.evaluate(() => { document.querySelector('.coding-notice')?.remove(); if (!document.getElementById('vid-style')) { const st = document.createElement('style'); st.id = 'vid-style'; st.textContent = '.coding-notice{display:none!important}'; document.head.appendChild(st); } });
  const tab = async v => { await page.click(`.nav-btn[data-view="${v}"]`); await clean(); };
  const type = async (sel, text) => { const el = page.locator(sel).first(); await el.click(); await el.pressSequentially(text, { delay: 55 }); };

  // 1. What it is and why
  await page.goto(BASE + '/'); await page.waitForLoadState('networkidle'); await clean();
  await caption('Catalog of Behavioral Principles and Processes', 'About 11,000 articles from JEAB, Behavioural Processes, and JEP: Animal Learning &amp; Cognition, 1958 to 2026');
  await wait(6900);
  await page.mouse.wheel(0, 420); await wait(700);
  await caption('What behavioral processes and principles did each experiment study?', 'And which ones combine to make up a behavioral system?');
  await wait(6400);

  // 2. What anyone can do without an account
  await tab('review-map'); await wait(1000);
  await page.evaluate(() => { const el = document.querySelector('#review-map-stage'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 170); }); await wait(300);
  await caption('Every article was labeled by two independent AI reviews', 'Each square is an article, by year. Colors show how many people have checked it.');
  await wait(6400);
  await tab('catalog'); await wait(700);
  await caption('Anyone can search the catalog', 'by process, principle, author, or equation');
  const search = page.locator('#search-input, input[type="search"]').first();
  await search.click(); await search.pressSequentially('delay discounting', { delay: 60 }); await search.press('Enter'); await wait(700); await page.mouse.wheel(0, 430); await wait(3300);
  await tab('terms'); await wait(1000);
  await caption('The Terms page defines every label', 'beside how Catania (2013) and Cooper, Heron &amp; Heward (2020) treat the same term');
  await page.fill('#terms-search', 'shaping'); await wait(700);
  await page.click('.term-card[data-term="Shaping"] > summary'); await wait(1000);
  await page.mouse.wheel(0, 360); await wait(3500);
  await page.mouse.wheel(0, -360);

  // 3. Sign up
  await tab('validate'); await page.evaluate(() => window.scrollTo(0, 0)); await wait(1200);
  await caption('The AI labels need checking by people who know this literature', 'To help, create a free account');
  await wait(4800);
  await page.click('#validation-signin'); await page.waitForSelector('dialog[open] #password-signin-form'); await wait(300);
  await caption('Sign up with Google, or with your email and a password');
  await wait(1500);
  await type('dialog[open] #password-signin-form [name="email"]', 'jordan.reviewer@example.org');
  await type('dialog[open] #password-signin-form [name="password"]', 'example-password');
  await wait(500);
  await page.click('dialog[open] #password-signin-form button[value="create"]'); await page.waitForSelector('dialog[open] #code-signin-form:not([hidden])'); await wait(300);
  await caption('Enter the 8-digit code we email you', 'Check your spam folder if it does not arrive');
  await wait(2200);
  await type('dialog[open] [name="token"]', '48213907'); await wait(400);
  await page.click('dialog[open] #code-signin-form button[type="submit"]');
  await page.waitForSelector('dialog[open] [name="displayName"]'); await wait(300);
  await caption('Add your name, and choose whether to be credited publicly');
  await wait(1200);
  await type('dialog[open] [name="displayName"]', 'Jordan Reviewer');
  await page.check('dialog[open] [name="publicCredit"]'); await wait(1200);
  await page.click('dialog[open] form.community-form button[type="submit"]'); await wait(300);

  // 4. Get started: review an article
  await page.waitForSelector('#validation-save', { timeout: 15000 }); await wait(400);
  await page.evaluate(() => { const el = document.querySelector('#validation-save')?.closest('form') || document.querySelector('#validation-save'); const h = [...document.querySelectorAll('h3,h4,strong')].find(x => /Article labels/i.test(x.textContent)); const t = h || el; window.scrollTo(0, t.getBoundingClientRect().top + scrollY - 200); }); await wait(300);
  await caption('Start reviewing: each article opens beside the AI labels', 'Read the article, then add or remove labels');
  await wait(4900);
  await page.locator('#validation-save').scrollIntoViewIfNeeded(); await page.mouse.wheel(0, 120); await wait(600);
  await caption('Select Confirm to save your review', 'When two people save the same labels, the article becomes Research Grade');
  await wait(5500);

  // 5. Do more
  await tab('contributors'); await wait(900);
  await page.evaluate(() => { const el = document.querySelector('#contributors-view .volunteer-panel'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 140); }); await wait(400);
  await caption('Want to do more? Volunteer as a moderator', 'Moderators review suggested terms, definitions from the literature, and catalog corrections');
  await wait(4000);
  await page.locator('#contributors-view .volunteer-moderator').click(); await page.waitForSelector('dialog[open] .moderator-content textarea'); await wait(200);
  await caption('Tell us about your experience and submit', 'David J. Cox reviews each application');
  await type('dialog[open] .moderator-content textarea', 'Graduate student in behavior analysis; I have read widely in the choice literature.');
  await wait(1500);
  await page.evaluate(() => { const c = document.getElementById('vid-caption'); if (c) document.body.appendChild(c); document.querySelectorAll('dialog[open]').forEach(d => d.close()); });

  await caption('bpcatalog.org', 'Create a free account and start reviewing');
  await tab('about'); await page.evaluate(() => window.scrollTo(0, 0));
  await caption('bpcatalog.org', 'Create a free account and start reviewing');
  await wait(5000);
  await context.close(); await browser.close();
  console.log('errors', errors);
})();
