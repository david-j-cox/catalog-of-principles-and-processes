/* Opt-in AI-assisted-first validation. No credentials, drafts, or private exports. */
window.CatalogValidation = (() => {
    'use strict';
    const esc = value => escapeHtml(value ?? '');
    const kinds = ['empirical', 'simulation', 'mixed', 'review', 'biographical', 'other', 'undetermined'];
    const labelKinds = ['process', 'principle', 'measure', 'phenomenon', 'model', 'apparatus'];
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
            document.getElementById('validation-stats').innerHTML = `<span><strong>${stats.completed}</strong> saved review${stats.completed === 1 ? '' : 's'}</span><span><strong>${stats.articles}</strong> article${stats.articles === 1 ? '' : 's'}</span><span>${stats.confirmed} confirmed · ${stats.changed} changed · ${stats.insufficient} insufficient</span>`;
        } catch (_) { if (current(captured) && number === statsSequence) statsEmpty('Saved totals are unavailable. Your individual save receipt remains the record of your contribution.'); }
    }
    function landing() {
        stopEditor(); active = null; basePass = null;
        if (!enabled()) {
            area().innerHTML = '<p class="coding-notice">AI-assisted validation is not enabled on this deployment. This page is read-only.</p>';
            document.getElementById('validation-reload').hidden = true; statsEmpty('Validation credit is unavailable while this workspace is disabled.');
        } else if (!user()) {
            area().innerHTML = '<h3>Help review the articles</h3><p>Sign in with Google, or create an account with your email and a password, then review one article at a time. Your saved reviews receive contribution credit.</p><button id="validation-signin" class="submit-btn" type="button">Create account or sign in</button>';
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
    async function load(taskId, notice = '') {
        if (busy || !enabled() || !user()) return;
        stopEditor(); ++sequence; active = null; basePass = null; busy = true;
        const captured = capture(); controls(); area().innerHTML = '<p role="status">Loading your article…</p>'; message(notice);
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
        if (!link) return `<section class="validation-reader"><h3>Article</h3><p>${external}</p></section>`;
        // PubMed/PMC, Europe PMC, Elsevier and APA all refuse to be framed (checked Dec 2026), so an
        // embedded frame would show only an error. Open the publisher page in its own window instead;
        // never proxy or strip publisher headers.
        const mode = readerMode();
        const button = (value, label) => `<button type="button" class="${mode === value || !mode && value === 'window' ? 'submit-btn' : 'article-label-add'}" data-reader="${value}" data-href="${esc(link)}">${label}</button>`;
        return `<section class="validation-reader validation-reader-external" aria-label="Article"><span id="validation-reader-status">Open the article:</span>${button('window', 'Beside this form')}${button('tab', 'In a new tab')}</section>`;
    }
    // The reviewer's choice (side window or tab) is remembered, and the same window is reused so each
    // new article appears there automatically. The opened page gets no reference back to this page.
    let closeInfo = () => {};
    function infoPop() {
        let pop = document.getElementById('validation-term-info');
        if (!pop) {
            pop = document.createElement('div'); pop.id = 'validation-term-info'; pop.className = 'validation-term-info validation-term-pop'; pop.setAttribute('role', 'dialog'); pop.hidden = true;
            document.body.append(pop);
            document.addEventListener('keydown', event => { if (event.key === 'Escape' && !pop.hidden) closeInfo(); });
            document.addEventListener('click', event => { if (!pop.hidden && !pop.contains(event.target) && !event.target.closest?.('.label-info')) closeInfo(); });
        }
        return pop;
    }
    const readerKey = 'catalog-article-reader';
    let readerWindow = null, readerWindowMode = null, readerLink = null;
    // These hosts send Cross-Origin-Opener-Policy: same-origin (checked Dec 2026). Chrome then cuts the
    // window off from this page, so it can be neither reused nor closed from here.
    const detaches = link => { try { const url = new URL(link); return ['pmc.ncbi.nlm.nih.gov', 'europepmc.org'].includes(url.hostname) || url.hostname === 'www.ncbi.nlm.nih.gov' && url.pathname.startsWith('/pmc/'); } catch (_) { return false; } };
    function readerMode() { try { const value = localStorage.getItem(readerKey); return ['window', 'tab'].includes(value) ? value : null; } catch (_) { return null; } }
    function readerOpen() { return readerWindow && !readerWindow.closed; }
    // Must run during a click. The fixed window name lets a refreshed page find the same window again.
    function acquireReader(mode) {
        if (readerOpen() && readerWindowMode !== mode) readerWindow.close();
        if (readerOpen()) return true;
        const left = screen.availLeft ?? 0, top = screen.availTop ?? 0;
        const width = Math.max(480, Math.floor(screen.availWidth / 2)), height = screen.availHeight;
        // Side window: left half of the screen, so the form stays on the right.
        const features = mode === 'window' ? `popup=yes,left=${left},top=${top},width=${width},height=${height}` : '';
        const opened = window.open('', `catalog-article-${mode}`, features);
        if (!opened) return false;
        // Keep the reference so later articles load in the same window. Nulling opener makes
        // Chrome detach the window on the publisher navigation, which breaks reuse.
        readerWindow = opened; readerWindowMode = mode;
        return true;
    }
    function openReader(link, mode) {
        try { localStorage.setItem(readerKey, mode); } catch (_) { /* Storage may be disabled. */ }
        if (!acquireReader(mode)) return false;
        readerWindow.location.href = link; readerLink = link;
        try { readerWindow.focus(); } catch (_) { /* Focus is best effort. */ }
        return true;
    }
    function readerStatus(mode) {
        const status = document.getElementById('validation-reader-status');
        if (!status) return;
        const where = mode === 'window' ? 'the side window' : 'the other tab';
        status.textContent = detaches(readerLink) ? `Article open in ${where}. PubMed Central pages can’t be reused by this site, so close that ${mode === 'window' ? 'window' : 'tab'} when you finish. Reopen:` : `Article open in ${where}. Reopen:`;
    }
    function renderTask() {
        closeInfo();
        const task = active, captured = capture(); document.getElementById('validation-reload').textContent = 'Reload my article';
        if (task.access_withdrawn) {
            area().innerHTML = `<h2 id="validation-title" tabindex="-1">Article access withdrawn</h2><p>This article is no longer available for review.</p>${task.saved ? savedView(task.saved) : ''}<button id="validation-next" class="submit-btn" type="button">Next article</button>`;
        } else {
            const cite = task.citation;
            area().innerHTML = `<article><h2 id="validation-title" tabindex="-1">${esc(cite.title)}</h2><p>${esc(Array.isArray(cite.authors) ? cite.authors.join('; ') : cite.authors)} · ${esc(cite.year)} · ${esc(cite.journal)}</p>${task.stale ? '<p class="coding-notice">This version is read-only. Load a current article to continue.</p>' : ''}<div class="validation-review-layout">${reader(task)}<section class="validation-decision">${task.saved ? savedView(task.saved) : ''}<div id="validation-editor"></div>${task.saved || task.stale ? '<button id="validation-next" class="submit-btn" type="button">Next article</button>' : ''}</section></div></article>`;
            if (!task.saved && !task.stale) editor();
        }
        document.querySelectorAll('[data-reader]').forEach(button => { button.onclick = () => { if (openReader(button.dataset.href, button.dataset.reader)) readerStatus(button.dataset.reader); else message('Your browser blocked the article window. Allow pop-ups for this site, then try again.', true); }; });
        const auto = document.querySelector('[data-reader]');
        if (auto && readerOpen() && readerMode() === readerWindowMode && openReader(auto.dataset.href, readerWindowMode)) { readerStatus(readerWindowMode); window.focus(); }
        else if (auto && readerMode() && detaches(readerLink) && document.getElementById('validation-reader-status')) document.getElementById('validation-reader-status').textContent = `The last article was on PubMed Central, which this site can’t reuse or close. Close that ${readerMode() === 'window' ? 'window' : 'tab'}, then open this article:`;
        const next = document.getElementById('validation-next'); if (next) next.onclick = () => { if (current(captured, true)) load(); };
        document.getElementById('validation-title').focus();
    }
    const termKinds = ['process', 'principle', 'measure', 'phenomenon', 'model', 'apparatus'];
    const capital = value => value.charAt(0).toUpperCase() + value.slice(1);
    const kindLabel = value => value === 'apparatus' ? 'Equipment or apparatus' : capital(value);
    const labelGroups = { process: 'Processes', principle: 'Principles', measure: 'Measures', phenomenon: 'Phenomena', model: 'Models', apparatus: 'Equipment or Apparatus' };
    function proposalForm() {
        return `<details id="validation-propose-term" class="validation-propose-term"><summary>Term not in the list? Propose a new term</summary>
            <p>Proposals go to the catalog operator for review. The term is not added to the list or to this review unless it is approved later.</p>
            <label>Proposed term<input id="term-name" maxlength="120" autocomplete="off"></label>
            <label>Type<select id="term-kind">${termKinds.map(kind => `<option value="${kind}">${kindLabel(kind)}</option>`).join('')}</select></label>
            <label>Definition<textarea id="term-definition" rows="2" maxlength="2000" placeholder="What the term refers to, in one or two sentences."></textarea></label>
            <label>Closest existing terms</label><div id="term-similar" class="article-label-chips"></div>
            <div class="article-label-entry"><input id="term-similar-search" list="validation-vocabulary" placeholder="Find an existing term" aria-label="Find a closest existing term"><button id="term-similar-add" type="button" class="article-label-add">Add</button></div>
            <label>Why is it different from those terms?<textarea id="term-rationale" rows="3" maxlength="3000" placeholder="Explain what the existing terms miss."></textarea></label>
            <button id="term-submit" type="button" class="article-label-add">Send for review</button></details>`;
    }
    function wireProposal(task, captured) {
        const similar = new Set(), root = document.getElementById('validation-propose-term');
        const field = id => document.getElementById(id);
        const drawSimilar = () => {
            field('term-similar').innerHTML = [...similar].map(term => `<button type="button" class="article-label-chip" data-similar="${esc(term)}" aria-label="Remove ${esc(term)}">${esc(term)} <span aria-hidden="true">×</span></button>`).join('');
            root.querySelectorAll('[data-similar]').forEach(button => { button.onclick = () => { similar.delete(button.dataset.similar); drawSimilar(); }; });
        };
        const addSimilar = () => {
            const term = field('term-similar-search').value.trim();
            if (!Object.hasOwn(task.method.vocabulary, term)) { message('Choose closest terms from the existing list.', true); return; }
            if (similar.size >= 10) { message('List up to 10 closest terms.', true); return; }
            similar.add(term); field('term-similar-search').value = ''; message(''); drawSimilar();
        };
        field('term-similar-add').onclick = addSimilar;
        // Enter inside the proposal must never submit (confirm) the article review.
        root.querySelectorAll('input').forEach(input => { input.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); if (input.id === 'term-similar-search') addSimilar(); } }; });
        field('term-submit').onclick = async () => {
            const term = field('term-name').value.trim(), definition = field('term-definition').value.trim(), rationale = field('term-rationale').value.trim();
            const existing = Object.keys(task.method.vocabulary).find(name => name.toLowerCase() === term.toLowerCase());
            if (existing) { message(`“${existing}” is already in the list. Add it with Find a label.`, true); return; }
            if (term.length < 2) { message('Enter the proposed term.', true); return; }
            if (definition.length < 20) { message('Define the term in at least 20 characters.', true); return; }
            if (rationale.length < 30) { message('Explain in at least 30 characters how it differs from the existing terms.', true); return; }
            field('term-submit').disabled = true; message('Sending your term proposal…');
            try {
                await CatalogCommunity.terms.propose({ term, kind: field('term-kind').value, definition, rationale, similarTerms: [...similar].sort(), taskId: task.id });
                if (!current(captured, true)) return;
                root.querySelectorAll('input,textarea').forEach(node => { node.value = ''; }); similar.clear(); drawSimilar(); root.open = false;
                message(`Proposal for “${term}” sent for review. Finish this article as usual.`);
            } catch (error) { if (current(captured, true)) message(error.message, true); }
            finally { field('term-submit').disabled = false; }
        };
    }
    function editor() {
        const task = active, captured = capture(), seed = task.ai_assessments.find(entry => entry.pass === 'A').review;
        const other = task.ai_assessments.find(entry => entry.pass === 'B').review;
        const selected = new Set(seed.labels.map(label => label.term));
        const suggestions = [...new Set([...seed.labels, ...other.labels].map(label => label.term))];
        document.getElementById('validation-editor').innerHTML = `<h3>Article labels</h3><p>AI suggestions are prefilled. Make any changes, then confirm.</p><form id="validation-form" class="validation-form"><div id="validation-labels" class="article-label-chips" aria-label="Selected article labels"></div><div class="article-label-entry"><input id="validation-label-search" list="validation-vocabulary" placeholder="Find a label" aria-label="Find a label"><button id="validation-label-add" type="button" class="article-label-add">Add</button></div><datalist id="validation-vocabulary">${Object.keys(task.method.vocabulary).sort().map(term => `<option value="${esc(term)}" label="${esc(kindLabel(task.method.vocabulary[term]))}"></option>`).join('')}</datalist><div id="validation-other-suggestions"></div>${proposalForm()}<label for="validation-kind">Article type</label><select id="validation-kind" name="kind">${kinds.map(kind => `<option value="${kind}"${kind === seed.article_kind ? ' selected' : ''}>${kind.charAt(0).toUpperCase() + kind.slice(1).replaceAll('_', ' ')}</option>`).join('')}</select><details><summary>Add a note (optional)</summary><textarea name="notes" rows="3" maxlength="4000" aria-label="Optional note"></textarea></details><div class="validation-actions"><button id="validation-save" class="submit-btn" type="submit">Confirm</button><button id="validation-unavailable" type="button" class="coding-copy-evidence">Can’t assess this article</button></div></form>`;
        const form = document.getElementById('validation-form'), input = document.getElementById('validation-label-search');
        // Reviewer type choices for selected terms; only differences from the vocabulary are kept.
        const overrides = {};
        const kindOf = term => overrides[term] || task.method.vocabulary[term];
        const values = () => ({ labels: [...selected].sort(), article_kind: form.elements.kind.value, notes: form.elements.notes.value.trim(),
            ...(Object.keys(overrides).length ? { kind_overrides: Object.fromEntries(Object.keys(overrides).sort().map(term => [term, overrides[term]])) } : {}) });
        const changed = () => values().article_kind !== seed.article_kind || JSON.stringify([...selected].sort()) !== JSON.stringify(seed.labels.map(label => label.term).sort()) || !!values().notes || Object.keys(overrides).length > 0;
        // Definitions appear as a pop-up next to the "i": hover or focus previews it; a click pins it
        // (pinned pop-ups for selected terms also offer the type change). Escape or Close dismisses.
        let infoTerm = null;
        const pop = infoPop();
        function infoHtml(term, pinned) {
            const close = pinned ? `<details class="definition-dispute"><summary>Suggest a change to this definition</summary>
                <label>What is wrong or missing?<textarea id="dispute-problem" rows="3" maxlength="3000"></textarea></label>
                <label>Suggested wording (optional)<textarea id="dispute-suggested" rows="2" maxlength="2000"></textarea></label>
                <button type="button" class="article-label-add" id="dispute-submit">Send for review</button></details>
                <button type="button" class="article-label-add" id="validation-term-info-close">Close</button>` : '';
            if (term.startsWith('kind:')) {
                const kind = term.slice(5), rule = task.method.codebook?.kind_rules?.[kind];
                return `<h4>${esc(labelGroups[kind])}</h4><p>${rule ? esc(rule) : 'No definition has been written for this category yet.'}</p>${close}`;
            }
            const entry = task.method.codebook?.labels?.[term] || {}, listed = task.method.vocabulary[term];
            const list = (title, items) => items?.length ? `<p><strong>${title}</strong></p><ul>${items.map(item => `<li>${esc(item)}</li>`).join('')}</ul>` : '';
            const rules = list('Use when', entry.inclusion_criteria) + list('Not when', entry.exclusions) + list('Don’t confuse with', (entry.nearest_confusions || []).map(item => `${item.label}: ${item.distinction}`));
            const move = pinned && selected.has(term) ? `<label>Put this term under<select id="validation-term-kind">${termKinds.map(kind => `<option value="${kind}"${kind === kindOf(term) ? ' selected' : ''}>${esc(labelGroups[kind])}</option>`).join('')}</select></label>${overrides[term] ? '<p>You moved this term. Your choice is saved with your review; the list itself is not changed.</p>' : ''}`
                : !pinned && selected.has(term) ? '<p class="term-pop-hint">Click the i to move this term to a different type.</p>' : '';
            return `<h4>${esc(term)}</h4><p>Listed as a ${esc(listed)}.</p>${rules || '<p>No definition has been written for this term yet.</p>'}${move}${close}`;
        }
        function anchorFor(term) {
            return term.startsWith('kind:') ? form.querySelector(`[data-kind-info="${CSS.escape(term.slice(5))}"]`) : form.querySelector(`[data-info="${CSS.escape(term)}"]`);
        }
        function place(anchor) {
            if (!anchor) return;
            const box = anchor.getBoundingClientRect(), width = Math.min(420, document.documentElement.clientWidth - 16);
            pop.style.width = `${width}px`;
            pop.style.left = `${Math.max(8, Math.min(box.left + scrollX, scrollX + document.documentElement.clientWidth - width - 8))}px`;
            pop.style.top = `${box.bottom + scrollY + 6}px`;
        }
        function hideInfo() { infoTerm = null; pop.hidden = true; pop.innerHTML = ''; pop.dataset.term = ''; form.querySelectorAll('.label-info').forEach(button => button.setAttribute('aria-expanded', 'false')); }
        function preview(term, anchor) { if (infoTerm) return; pop.innerHTML = infoHtml(term, false); pop.dataset.term = term; pop.hidden = false; place(anchor); }
        function showInfo(term) {
            if (!term || infoTerm === term) { hideInfo(); return; }
            infoTerm = term; update();
            const listed = task.method.vocabulary[term];
            pop.innerHTML = infoHtml(term, true); pop.dataset.term = term; pop.hidden = false; place(anchorFor(term));
            pop.querySelector('.definition-dispute').ontoggle = () => place(anchorFor(term));
            pop.querySelector('#validation-term-info-close').onclick = () => { const anchor = anchorFor(term); hideInfo(); anchor?.focus(); };
            pop.querySelector('#dispute-submit').onclick = async () => {
                const subject = term.startsWith('kind:') ? term.slice(5) : term, name = term.startsWith('kind:') ? labelGroups[subject] : term;
                const problem = pop.querySelector('#dispute-problem').value.trim(), suggested = pop.querySelector('#dispute-suggested').value.trim();
                if (problem.length < 20) { message('Describe what is wrong with the definition in at least 20 characters.', true); return; }
                pop.querySelector('#dispute-submit').disabled = true;
                try {
                    await CatalogCommunity.terms.dispute({ subject, problem, suggested, taskId: task.id });
                    if (!current(captured, true)) return;
                    hideInfo(); message(`Your suggested change to the “${name}” definition was sent for review. Finish this article as usual.`);
                    document.dispatchEvent(new CustomEvent('catalog-terms-changed'));
                } catch (error) { if (current(captured, true)) { message(error.message, true); pop.querySelector('#dispute-submit').disabled = false; } }
            };
            const select = pop.querySelector('#validation-term-kind');
            if (select) select.onchange = () => { if (select.value === listed) delete overrides[term]; else overrides[term] = select.value; infoTerm = null; showInfo(term); };
        }
        closeInfo = hideInfo;
        function update() {
            // One row per label type, so every type is considered explicitly.
            document.getElementById('validation-labels').innerHTML = Object.entries(labelGroups).map(([kind, heading]) => {
                const terms = [...selected].filter(term => kindOf(term) === kind).sort();
                return `<div class="label-group" data-kind="${kind}"><span class="label-group-name"><button type="button" class="label-info" data-kind-info="${kind}" aria-label="What counts as ${heading.toLowerCase()}" aria-expanded="${infoTerm === 'kind:' + kind}">i</button>${heading}</span>${terms.length ? terms.map(term => `<span class="label-pill${overrides[term] ? ' label-moved' : ''}"><button type="button" class="label-info" data-info="${esc(term)}" aria-label="About ${esc(term)}" aria-expanded="${infoTerm === term}">i</button><button type="button" class="label-pill-remove" data-remove="${esc(term)}" aria-label="Remove ${esc(term)}">${esc(term)} <span aria-hidden="true">×</span></button></span>`).join('') : '<span class="label-group-empty">None</span>'}</div>`;
            }).join('');
            const alternatives = suggestions.filter(term => !selected.has(term));
            document.getElementById('validation-other-suggestions').innerHTML = (alternatives.length ? '<p>Other AI suggestions</p>' : '') + alternatives.map(term => `<span class="label-pill label-suggestion"><button type="button" class="label-info" data-info="${esc(term)}" aria-label="About ${esc(term)}" aria-expanded="${infoTerm === term}">i</button><button type="button" class="label-pill-remove" data-suggest="${esc(term)}">+ ${esc(term)} <small>${esc(kindLabel(task.method.vocabulary[term] || ''))}</small></button></span>`).join('');
            form.querySelectorAll('[data-remove]').forEach(button => { button.onclick = () => { selected.delete(button.dataset.remove); delete overrides[button.dataset.remove]; if (infoTerm === button.dataset.remove) showInfo(null); else update(); }; });
            form.querySelectorAll('[data-info], [data-kind-info]').forEach(button => {
                const term = button.dataset.info ?? 'kind:' + button.dataset.kindInfo;
                button.setAttribute('aria-expanded', String(infoTerm === term));
                button.onclick = () => showInfo(term);
                button.onmouseenter = button.onfocus = () => preview(term, button);
                button.onmouseleave = button.onblur = () => { if (!infoTerm && pop.dataset.term === term) hideInfo(); };
            });
            if (infoTerm) place(anchorFor(infoTerm));
            form.querySelectorAll('[data-suggest]').forEach(button => { button.onclick = () => add(button.dataset.suggest); });
            document.getElementById('validation-save').textContent = changed() ? 'Save changes' : 'Confirm';
        }
        function add(term) {
            if (!Object.hasOwn(task.method.vocabulary, term)) { message('Choose a label from the list.', true); return; }
            selected.add(term); input.value = ''; message(''); update();
        }
        document.getElementById('validation-label-add').onclick = () => add(input.value.trim());
        input.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); add(input.value.trim()); } };
        form.oninput = () => { document.getElementById('validation-save').textContent = changed() ? 'Save changes' : 'Confirm'; };
        async function save(decision) {
            if (!current(captured, true) || busy || task.requiresReload || task.stale) return;
            const value = decision === 'insufficient' ? { labels: [], article_kind: 'undetermined', notes: values().notes } : values();
            let advance = false;
            if (readerMode() && document.querySelector('[data-reader]') && (readerOpen() || !detaches(readerLink))) acquireReader(readerMode());
            busy = true; controls(); form.querySelectorAll('input,select,textarea,button').forEach(node => { node.disabled = true; }); message('Saving…');
            try {
                const receipt = await CatalogCommunity.validation.decision(task, value, decision);
                if (!current(captured, true)) return;
                validReceipt(receipt, task); if (receipt.workflow !== 'quick_validation_v1') throw new Error('The save workflow could not be verified.');
                task.saved = { ...receipt, assessment: { ...value, labels: value.labels.map(term => ({ term, kind: task.method.vocabulary[term] })) } }; advance = true;
            } catch (error) {
                if (!current(captured, true)) return;
                if ([400, 422].includes(error.status)) message(error.message, true);
                else {
                    task.requiresReload = true; message(`${error.message} Check your saved review before retrying.`, true);
                    const check = document.createElement('button'); check.type = 'button'; check.id = 'validation-check-save'; check.className = 'submit-btn'; check.textContent = 'Check my saved review'; check.onclick = () => { if (current(captured, true)) load(task.id); }; form.after(check);
                }
            } finally { if (current(captured, true)) { busy = false; controls(); if (form.isConnected && !task.requiresReload) form.querySelectorAll('input,select,textarea,button').forEach(node => { node.disabled = false; }); } if (advance && current(captured, true)) void load(undefined, 'Saved and credited. Here is your next article.'); }
        }
        form.onsubmit = event => { event.preventDefault(); void save('save'); };
        document.getElementById('validation-unavailable').onclick = () => { void save('insufficient'); };
        wireProposal(task, captured);
        update();
    }
    // embedded: render inside the main page's "Validate Articles" tab (the page has already
    // initialized the account session). Otherwise take over the page (?validate=1 standalone).
    async function start({ container = null } = {}) {
        if (started) return; started = true;
        const embedded = !!container;
        if (!embedded) { document.body.classList.add('validation-mode'); document.querySelector('.nav-bar')?.remove(); }
        (container || document.querySelector('.main-content')).innerHTML = '<section class="validation-workspace coding-workspace"><div class="validation-header"><h1>Label articles</h1><button id="validation-term-flag" class="submit-btn" type="button" hidden>Term proposals</button><a id="validation-back" class="auth-btn" href="./">Back to catalog</a><button id="validation-reload" class="submit-btn" type="button" hidden>Reload my article</button></div><div id="validation-stats" class="validation-stats" aria-label="Your saved contribution credit" aria-live="polite"></div><p id="validation-status" role="status" aria-live="polite">Checking validation availability…</p><div id="validation-article"></div></section>';
        if (embedded) document.getElementById('validation-back')?.remove();
        else if (new URL(location.href).searchParams.get('snapshot') === '1') document.getElementById('validation-back').href = '?snapshot=1';
        document.getElementById('validation-reload').onclick = () => load(active?.id);
        // Operator flag: pending term proposals waiting for review.
        const flag = document.getElementById('validation-term-flag');
        flag.onclick = () => CatalogCommunity.showTermReview();
        async function refreshTermFlag() {
            if (!['moderator', 'admin'].includes(CatalogCommunity.user?.role)) { flag.hidden = true; return; }
            try {
                const count = Number((await CatalogCommunity.terms.review()).pending_count) || 0;
                flag.textContent = count ? `Term proposals to review (${count})` : 'Term proposals';
                flag.hidden = false;
            } catch (_) { flag.hidden = true; }
        }
        document.addEventListener('catalog-session', () => { void refreshTermFlag(); });
        document.addEventListener('catalog-terms-changed', () => { void refreshTermFlag(); });
        document.addEventListener('catalog-session', () => {
            const nextUser = user() || null;
            if (initialized && nextUser === knownUser) return;
            knownUser = nextUser;
            ++epoch; ++sequence; ++statsSequence; busy = false; stopEditor(); active = null; basePass = null; area().replaceChildren(); document.getElementById('validation-vocabulary')?.remove(); statsEmpty(); message('');
            if (initialized) { landing(); if (enabled() && user()) void load(); }
        });
        try {
            if (!embedded) await CatalogCommunity.initialize({ validationOnly: true });
            knownUser = user() || null; initialized = true; landing(); void refreshTermFlag();
            if (enabled() && user()) await load(); else message('');
        } catch (error) { initialized = true; area().textContent = 'Validation could not be initialized. Reload this page to try again.'; message(error.message, true); }
    }
    return { start, get enabled() { return started; } };
})();
