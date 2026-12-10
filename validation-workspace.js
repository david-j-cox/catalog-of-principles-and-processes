/* Opt-in AI-assisted-first validation. No credentials, drafts, or private exports. */
window.CatalogValidation = (() => {
    'use strict';
    const esc = value => escapeHtml(value ?? '');
    const kinds = ['empirical', 'simulation', 'mixed', 'review', 'biographical', 'other', 'undetermined'];
    const labelKinds = ['process', 'principle', 'measure', 'phenomenon', 'model'];
    const categories = ['processes', 'principles', 'other_tags'];
    const outcomes = { confirmed: 'AI proposal confirmed', changed: 'AI proposal changed', insufficient: 'Insufficient source evidence' };
    const options = values => '<option value="">Choose…</option>' + values.map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join('');
    const clone = value => JSON.parse(JSON.stringify(value));
    const ordered = value => Array.isArray(value) ? value.map(ordered) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])])) : value;
    const scientific = value => Object.fromEntries(['labels', 'candidates', 'article_kind', 'disposition', 'empty_reasons', 'gaps'].map(key => [key, value[key]]));
    const safeURL = value => { try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : ''; } catch { return ''; } };
    const absent = value => value === undefined || value === null || typeof value === 'string' && !value.trim();
    const noLink = task => [task.source?.url, task.citation?.url, task.citation?.doi].every(absent);
    const permittedText = task => task.source?.redistribution?.allowed === true && typeof task.source.redistribution.license === 'string' && task.source.redistribution.license.trim() && typeof task.source.text === 'string' && task.source.text.trim();
    const sourceURL = task => CatalogIntegrity.articleLandingUrl(task.citation, task.source.url) || '';
    const access = { packet_full: ['packet_text', 'full_text'], packet_abstract: ['packet_text', 'abstract'], external_full: ['external_source', 'full_text'], external_abstract: ['external_source', 'abstract'], metadata: ['not_accessed', 'metadata'], not_accessed: ['not_accessed', 'not_accessed'] };
    let started = false, initialized = false, epoch = 0, sequence = 0, statsSequence = 0, active = null, basePass = null, busy = false, observer = null, knownUser = null;
    const user = () => CatalogCommunity.user?.id;
    const area = () => document.getElementById('validation-article');
    const capture = () => ({ epoch, sequence, user: user(), task: active });
    const current = (value, task = false) => value.epoch === epoch && value.sequence === sequence && value.user === user() && (!task || value.task === active);
    const enabled = () => CatalogCommunity.config.mode === 'live' && CatalogCommunity.config.authEnabled === true && CatalogCommunity.config.validationEnabled === true;
    function message(text, error = false) {
        const target = document.getElementById('validation-status');
        if (target) { target.textContent = text; target.classList.toggle('coding-error', error); }
    }
    function stopEditor() { observer?.disconnect(); observer = null; }
    function controls() {
        document.querySelectorAll('#validation-reload, #validation-next').forEach(node => { node.disabled = busy; });
    }
    function statsEmpty(text = 'Your saved contribution totals appear here after sign-in.') { document.getElementById('validation-stats').textContent = text; }
    async function refreshStats(captured = capture()) {
        const number = ++statsSequence;
        try {
            const stats = await CatalogCommunity.validation.stats();
            if (!current(captured) || number !== statsSequence) return;
            if (!['completed', 'confirmed', 'changed', 'insufficient', 'articles'].every(key => Number.isSafeInteger(stats[key]) && stats[key] >= 0) || stats.completed !== stats.confirmed + stats.changed + stats.insufficient || stats.articles > stats.completed) throw new Error('Contribution totals could not be verified.');
            document.getElementById('validation-stats').innerHTML = `<span><strong>${stats.completed}</strong> saved reviews</span><span><strong>${stats.articles}</strong> articles</span><span>${stats.confirmed} confirmed · ${stats.changed} changed · ${stats.insufficient} insufficient</span>`;
        } catch (_) { if (current(captured) && number === statsSequence) statsEmpty('Saved totals are unavailable. Your individual save receipt remains the record of your contribution.'); }
    }
    function landing() {
        stopEditor(); active = null; basePass = null;
        if (!enabled()) {
            area().innerHTML = '<p class="coding-notice">AI-assisted validation is not enabled on this deployment. This page is read-only.</p>';
            document.getElementById('validation-reload').hidden = true; statsEmpty('Validation credit is unavailable while this workspace is disabled.');
        } else if (!user()) {
            area().innerHTML = '<h3>Help review the articles</h3><p>Create an account or sign in with an email code, then review one article at a time. Your saved reviews receive contribution credit.</p><button id="validation-signin" class="submit-btn" type="button">Create account or sign in</button>';
            document.getElementById('validation-signin').onclick = () => CatalogCommunity.showAuth();
            document.getElementById('validation-reload').hidden = true; statsEmpty();
        }
    }
    function validTask(task) {
        if (task?.access_withdrawn === true) {
            if (typeof task.id !== 'string' || typeof task.article_id !== 'string' || !Number.isSafeInteger(task.article_version) || !/^[a-f0-9]{64}$/.test(task.binding_key || '') || task.stale !== true) throw new Error('Your saved task could not be verified. Reload it.');
            if (task.saved) validReceipt(task.saved, task);
            return task;
        }
        if (!task || typeof task.id !== 'string' || typeof task.article_id !== 'string' || !Number.isSafeInteger(task.article_version) || !/^[a-f0-9]{64}$/.test(task.binding_key || '') || typeof task.citation?.title !== 'string' || !task.source || typeof task.source.redistribution?.allowed !== 'boolean' || !task.method || typeof task.method.protocol !== 'string' || !task.method.codebook || !task.method.vocabulary || Array.isArray(task.method.vocabulary) || !Object.values(task.method.vocabulary).every(kind => labelKinds.includes(kind)) || !Array.isArray(task.ai_assessments) || task.ai_assessments.length !== 2) throw new Error('This validation task is incomplete. Reload your article.');
        const passes = new Set();
        for (const entry of task.ai_assessments) {
            if (!['A', 'B'].includes(entry.pass) || passes.has(entry.pass) || !/^[a-f0-9]{64}$/.test(entry.review_hash || '') || !entry.review || !Array.isArray(entry.review.labels) || !Array.isArray(entry.review.candidates) || !Array.isArray(entry.review.gaps) || !entry.review.empty_reasons) throw new Error('The A/B comparison does not match the expected task. Reload it.');
            passes.add(entry.pass);
        }
        if (task.saved) validReceipt(task.saved, task);
        return task;
    }
    function validReceipt(receipt, task, pass) {
        if (!receipt || typeof receipt.id !== 'string' || receipt.task_id !== task.id || receipt.phase !== 'ai_assisted_first' || !['A', 'B'].includes(receipt.base_pass) || pass && receipt.base_pass !== pass || !Object.hasOwn(outcomes, receipt.outcome) || !Number.isFinite(Date.parse(receipt.created_at))) throw new Error('The save receipt could not be verified. Reload this article to check your saved review.');
    }
    async function load(taskId) {
        if (busy || !enabled() || !user()) return;
        stopEditor(); ++sequence; active = null; basePass = null; busy = true;
        const captured = capture(); controls(); area().innerHTML = '<p role="status">Loading your article…</p>'; message('');
        document.getElementById('validation-reload').hidden = false;
        void refreshStats(captured);
        try {
            const response = taskId ? await CatalogCommunity.validation.task(taskId) : await CatalogCommunity.validation.next();
            if (!current(captured)) return;
            const task = taskId ? response : response?.task;
            if (taskId && task?.id !== taskId) throw new Error('The returned article does not match your request.');
            if (!task) {
                area().innerHTML = '<h3>You’re caught up</h3><p>No articles are available for your account right now. Your saved reviews remain credited.</p>';
                document.getElementById('validation-reload').textContent = 'Check for another article'; return;
            }
            active = validTask(task); busy = false; renderTask();
        } catch (error) {
            if (!current(captured)) return;
            area().textContent = error.message; message('Your article was not loaded. Retry using Reload my article.', true);
        } finally { if (current(captured)) { busy = false; controls(); } }
    }
    function savedView(saved) {
        return `<section id="validation-saved" class="coding-human-history"><h3>Review saved</h3><p>Your contribution has been credited.</p><p>${esc(saved.assessment?.labels?.map(label => label.term).join('; ') || 'No labels')}</p>${saved.assessment?.notes ? `<p>${esc(saved.assessment.notes)}</p>` : ''}</section>`;
    }
    function reader(task) {
        const link = sourceURL(task);
        const external = link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">Open article in a new tab</a>` : 'No article link is available.';
        if (permittedText(task)) return `<section class="validation-reader"><h3>Article</h3><p>${external}</p><div class="validation-source-text" tabindex="0">${esc(task.source.text)}</div></section>`;
        // Publisher frame policies are enforced by the browser. Never proxy around them.
        const frame = link.startsWith('https:') && new URL(link).origin !== location.origin ? `<iframe id="validation-source-frame" title="Article source" src="${esc(link)}" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" referrerpolicy="no-referrer"></iframe>` : '';
        return `<section class="validation-reader"><h3>Article</h3><p>${frame ? 'Some publishers block the embedded reader. ' : ''}${external}</p>${frame}</section>`;
    }
    function renderTask() {
        const task = active, captured = capture(); document.getElementById('validation-reload').textContent = 'Reload my article';
        if (task.access_withdrawn) {
            area().innerHTML = `<h2 id="validation-title" tabindex="-1">Article access withdrawn</h2><p>This article is no longer available for review.</p>${task.saved ? savedView(task.saved) : ''}<button id="validation-next" class="submit-btn" type="button">Next article</button>`;
        } else {
            const cite = task.citation;
            area().innerHTML = `<article><h2 id="validation-title" tabindex="-1">${esc(cite.title)}</h2><p>${esc(Array.isArray(cite.authors) ? cite.authors.join('; ') : cite.authors)} · ${esc(cite.year)} · ${esc(cite.journal)}</p>${task.stale ? '<p class="coding-notice">This version is read-only. Load a current article to continue.</p>' : ''}<div class="validation-review-layout">${reader(task)}<section class="validation-decision">${task.saved ? savedView(task.saved) : ''}<div id="validation-editor"></div>${task.saved || task.stale ? '<button id="validation-next" class="submit-btn" type="button">Next article</button>' : ''}</section></div></article>`;
            if (!task.saved && !task.stale) editor();
        }
        const next = document.getElementById('validation-next'); if (next) next.onclick = () => { if (current(captured, true)) load(); };
        document.getElementById('validation-title').focus();
    }
    function editor() {
        const task = active, captured = capture(), seed = task.ai_assessments.find(entry => entry.pass === 'A').review;
        const other = task.ai_assessments.find(entry => entry.pass === 'B').review;
        const selected = new Set(seed.labels.map(label => label.term));
        const suggestions = [...new Set([...seed.labels, ...other.labels].map(label => label.term))];
        document.getElementById('validation-editor').innerHTML = `<h3>Article labels</h3><p>AI suggestions are prefilled. Make any changes, then confirm.</p><form id="validation-form" class="validation-form"><div id="validation-labels" class="article-label-chips" aria-label="Selected article labels"></div><div class="article-label-entry"><input id="validation-label-search" list="validation-vocabulary" placeholder="Find a label" aria-label="Find a label"><button id="validation-label-add" type="button" class="article-label-add">Add</button></div><datalist id="validation-vocabulary">${Object.keys(task.method.vocabulary).sort().map(term => `<option value="${esc(term)}"></option>`).join('')}</datalist><div id="validation-other-suggestions"></div><label for="validation-kind">Article type</label><select id="validation-kind" name="kind">${kinds.map(kind => `<option value="${kind}"${kind === seed.article_kind ? ' selected' : ''}>${kind.replaceAll('_', ' ')}</option>`).join('')}</select><details><summary>Add a note (optional)</summary><textarea name="notes" rows="3" maxlength="4000" aria-label="Optional note"></textarea></details><div class="validation-actions"><button id="validation-save" class="submit-btn" type="submit">Confirm</button><button id="validation-unavailable" type="button" class="coding-copy-evidence">Can’t assess this article</button></div></form>`;
        const form = document.getElementById('validation-form'), input = document.getElementById('validation-label-search');
        const values = () => ({ labels: [...selected].sort(), article_kind: form.elements.kind.value, notes: form.elements.notes.value.trim() });
        const changed = () => values().article_kind !== seed.article_kind || JSON.stringify([...selected].sort()) !== JSON.stringify(seed.labels.map(label => label.term).sort()) || !!values().notes;
        function update() {
            document.getElementById('validation-labels').innerHTML = [...selected].map(term => `<button type="button" class="article-label-chip" data-remove="${esc(term)}" aria-label="Remove ${esc(term)}">${esc(term)} <span aria-hidden="true">×</span></button>`).join('') || '<p>No labels selected.</p>';
            const alternatives = suggestions.filter(term => !selected.has(term));
            document.getElementById('validation-other-suggestions').innerHTML = (alternatives.length ? '<p>Other AI suggestions</p>' : '') + alternatives.map(term => `<button type="button" class="coding-copy-evidence" data-suggest="${esc(term)}">+ ${esc(term)}</button>`).join('');
            form.querySelectorAll('[data-remove]').forEach(button => { button.onclick = () => { selected.delete(button.dataset.remove); update(); }; });
            form.querySelectorAll('[data-suggest]').forEach(button => { button.onclick = () => add(button.dataset.suggest); });
            document.getElementById('validation-save').textContent = changed() ? 'Save changes' : 'Confirm';
        }
        function add(term) {
            if (!Object.hasOwn(task.method.vocabulary, term)) { message('Choose a label from the list.', true); return; }
            if (task.method.codebook?.labels?.[term]?.unresolved_boundary) { message('This label needs further scientific review.', true); return; }
            selected.add(term); input.value = ''; message(''); update();
        }
        document.getElementById('validation-label-add').onclick = () => add(input.value.trim());
        input.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); add(input.value.trim()); } };
        form.oninput = () => { document.getElementById('validation-save').textContent = changed() ? 'Save changes' : 'Confirm'; };
        async function save(decision) {
            if (!current(captured, true) || busy || task.requiresReload || task.stale) return;
            const value = decision === 'insufficient' ? { labels: [], article_kind: 'undetermined', notes: values().notes } : values();
            busy = true; controls(); form.querySelectorAll('input,select,textarea,button').forEach(node => { node.disabled = true; }); message('Saving…');
            try {
                const receipt = await CatalogCommunity.validation.decision(task, value, decision);
                if (!current(captured, true)) return;
                validReceipt(receipt, task); if (receipt.workflow !== 'quick_validation_v1') throw new Error('The save workflow could not be verified.');
                task.saved = { ...receipt, assessment: { ...value, labels: value.labels.map(term => ({ term, kind: task.method.vocabulary[term] })) } }; renderTask(); message('Saved. Your contribution has been credited.'); void refreshStats(capture());
            } catch (error) {
                if (!current(captured, true)) return;
                if ([400, 422].includes(error.status)) message(error.message, true);
                else {
                    task.requiresReload = true; message(`${error.message} Check your saved review before retrying.`, true);
                    const check = document.createElement('button'); check.type = 'button'; check.id = 'validation-check-save'; check.className = 'submit-btn'; check.textContent = 'Check my saved review'; check.onclick = () => { if (current(captured, true)) load(task.id); }; form.after(check);
                }
            } finally { if (current(captured, true)) { busy = false; controls(); if (form.isConnected && !task.requiresReload) form.querySelectorAll('input,select,textarea,button').forEach(node => { node.disabled = false; }); } }
        }
        form.onsubmit = event => { event.preventDefault(); void save('save'); };
        document.getElementById('validation-unavailable').onclick = () => { void save('insufficient'); };
        update();
    }
    async function start() {
        if (started) return; started = true; document.body.classList.add('validation-mode');
        document.querySelector('.nav-bar')?.remove();
        document.querySelector('.main-content').innerHTML = '<section class="validation-workspace coding-workspace"><div class="validation-header"><h1>Label articles</h1><a id="validation-back" class="auth-btn" href="./">Back to catalog</a><button id="validation-reload" class="submit-btn" type="button" hidden>Reload my article</button></div><div id="validation-stats" class="validation-stats" aria-label="Your saved contribution credit" aria-live="polite"></div><p id="validation-status" role="status" aria-live="polite">Checking validation availability…</p><div id="validation-article"></div></section>';
        if (new URL(location.href).searchParams.get('snapshot') === '1') document.getElementById('validation-back').href = '?snapshot=1';
        document.getElementById('validation-reload').onclick = () => load(active?.id);
        document.addEventListener('catalog-session', () => {
            const nextUser = user() || null;
            if (initialized && nextUser === knownUser) return;
            knownUser = nextUser;
            ++epoch; ++sequence; ++statsSequence; busy = false; stopEditor(); active = null; basePass = null; area().replaceChildren(); document.getElementById('validation-vocabulary')?.remove(); statsEmpty(); message('');
            if (initialized) { landing(); if (enabled() && user()) void load(); }
        });
        try {
            await CatalogCommunity.initialize({ validationOnly: true }); knownUser = user() || null; initialized = true; landing();
            if (enabled() && user()) await load(); else message('');
        } catch (error) { initialized = true; area().textContent = 'Validation could not be initialized. Reload this page to try again.'; message(error.message, true); }
    }
    return { start, get enabled() { return started; } };
})();
