const { chromium } = require(require.resolve('@playwright/test', { paths: ['/Users/davidjcox/Documents/campus-worktrees/aa041c1b'] }));
const BASE = 'http://127.0.0.1:54198';
(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: '/tmp/catalog-video/raw', size: { width: 1280, height: 720 } } });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  // Show the site as an ordinary signed-in contributor (not the preview's operator account).
  await page.route('**/api/session', r => r.fulfill({ json: { user: { id: '90000000-0000-4000-8000-000000000002', email: 'reviewer@example.org', displayName: 'Jordan Reviewer', publicCredit: false, role: 'contributor' } } }));
  await page.route('**/api/moderators/application', r => r.request().method() === 'GET' ? r.fulfill({ status: 200, contentType: 'application/json', body: 'null' }) : r.continue());
  // The preview has no search server; answer searches from the catalog file, as the live site does.
  const records = JSON.parse(require('fs').readFileSync('/Users/davidjcox/Documents/campus-worktrees/aa041c1b/data.json', 'utf8')).filter(r => !r.excluded);
  await page.route('**/api/search*', r => { const q = new URL(r.request().url()).searchParams.get('q').toLowerCase();
    const ids = records.filter(x => [x.title, x.abstract, ...(x.processes || []), ...(x.principles || []), ...(x.process || [])].join(' ').toLowerCase().includes(q)).map(x => x.id);
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ids) }); });
  const wait = ms => page.waitForTimeout(ms);
  const caption = async (text, sub = '') => page.evaluate(([t, s]) => {
    let el = document.getElementById('vid-caption');
    if (!el) { el = document.createElement('div'); el.id = 'vid-caption'; document.body.appendChild(el);
      Object.assign(el.style, { position: 'fixed', left: '50%', bottom: '28px', transform: 'translateX(-50%)', zIndex: 99999, maxWidth: '1040px', width: 'calc(100% - 120px)',
        background: 'rgba(8,12,18,0.92)', color: '#fff', border: '1px solid #4a9eba', borderRadius: '10px', padding: '14px 22px', font: '600 24px/1.35 Inter, system-ui, sans-serif', textAlign: 'center', boxShadow: '0 6px 24px rgba(0,0,0,.5)' }); }
    el.innerHTML = t + (s ? `<div style="font-weight:400;font-size:18px;color:#c9d1d9;margin-top:4px">${s}</div>` : '');
  }, [text, sub]);
  const clean = async () => page.evaluate(() => { document.querySelector('.coding-notice')?.remove(); const st = document.createElement('style'); st.textContent = '.coding-notice{display:none!important}'; document.head.appendChild(st); });
  const tab = async v => { await page.click(`.nav-btn[data-view="${v}"]`); await clean(); };

  await page.goto(BASE + '/'); await page.waitForLoadState('networkidle'); await clean();
  await caption('Catalog of Behavioral Principles and Processes', 'About 11,000 articles from JEAB, Behavioural Processes, and JEP: Animal Learning &amp; Cognition, 1958 to 2026');
  await wait(6000);
  await page.mouse.wheel(0, 420); await wait(800);
  await caption('The question: what behavioral processes and principles has each experiment studied?', 'And which ones combine to make up a behavioral system?');
  await wait(6000);

  await tab('review-map'); await wait(1200);
  await page.evaluate(() => { const el = document.querySelector('#review-map-stage'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 170); }); await wait(400);
  await caption('Every article was labeled by two independent AI reviews', 'Each square is an article, by year. Colors show how many people have checked it.');
  await wait(7000);

  await tab('catalog'); await wait(800);
  await caption('Search the catalog by process, principle, author, or equation');
  const search = page.locator('#search-input, input[type="search"]').first();
  await search.click(); await search.pressSequentially('delay discounting', { delay: 70 }); await search.press('Enter'); await wait(800); await page.mouse.wheel(0, 430); await wait(3800);

  await tab('terms'); await wait(1200);
  await caption('The Terms page shows each catalog definition', 'beside how Catania (2013) and Cooper, Heron &amp; Heward (2020) treat the same term, with page numbers');
  await page.fill('#terms-search', 'shaping'); await wait(900);
  await page.click('.term-card[data-term="Shaping"] > summary'); await wait(1200);
  await page.mouse.wheel(0, 360); await wait(4200);
  await page.mouse.wheel(0, -360);

  await tab('validate'); await wait(2500);
  await caption('Help by reviewing articles: confirm or correct the AI labels', 'When two or more people agree on all labels, the article becomes Research Grade');
  await wait(4000);
  await page.mouse.wheel(0, 300); await wait(4000);

  await tab('contributors'); await wait(1000);
  await page.evaluate(() => { const el = document.querySelector('#contributors-view .volunteer-panel'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 140); }); await wait(500);
  await caption('Want to do more? Volunteer as a moderator', 'Moderators review suggested terms, definitions from the literature, and catalog corrections');
  await wait(2500);
  await page.locator('#contributors-view .volunteer-moderator').click(); await page.waitForSelector('dialog[open] .moderator-content textarea'); await wait(200);
  console.log('moved', await page.evaluate(() => { const d = document.querySelector('dialog[open]'); const c = document.getElementById('vid-caption'); if (d && c) { d.appendChild(c); d.style.overflow = 'visible'; } return !!(d && c && c.parentElement === d) && getComputedStyle(d).transform; }));
  await caption('Apply from the Contributors page or your account menu', 'David J. Cox reviews each application');
  await wait(3100);
  await page.evaluate(() => { const c = document.getElementById('vid-caption'); if (c) document.body.appendChild(c); });
  await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach(d => d.close()));

  await caption('bpcatalog.org', 'Create a free account and start reviewing');
  await tab('about'); await page.evaluate(() => window.scrollTo(0, 0));
  await caption('bpcatalog.org', 'Create a free account and start reviewing');
  await wait(5000);
  await context.close(); await browser.close();
  console.log('errors', errors);
})();
