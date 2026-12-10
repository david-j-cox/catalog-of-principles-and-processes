/* Optional authenticated research coding. No private data is bundled here. */
window.CatalogCoding = (() => {
    'use strict';
    const esc = value => escapeHtml(value ?? '');
    const kinds = ['empirical', 'simulation', 'mixed', 'review', 'biographical', 'other', 'undetermined'];
    const options = values => '<option value="">Choose…</option>' + values.map(([value, text]) => `<option value="${esc(value)}">${esc(text)}</option>`).join('');
    const safeURL = value => { try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : ''; } catch { return ''; } };
    const absentLink = value => value === null || value === undefined || value === '';
    const noPinnedSourceLink = task => absentLink(task.source?.url) && absentLink(task.citation?.url) && absentLink(task.citation?.doi);
    function nullableSourceEvidence(task, state) {
        return noPinnedSourceLink(task) && state.article_kind === 'undetermined' && state.disposition === 'insufficient_source'
            && state.source_alignment === 'not_accessed' && ['metadata', 'not_accessed'].includes(state.basis)
            && Array.isArray(state.labels) && state.labels.length === 0 && Array.isArray(state.candidates) && state.candidates.length === 0;
    }
    function codingEvidence(prefix, task, state) {
        const get = key => document.getElementById(`${prefix}-${key}`).value.trim();
        const evidence = { basis: get('basis'), locator: get('locator'), source_url: get('source'), rationale: get('rationale') };
        if (evidence.source_url && !safeURL(evidence.source_url)) throw new Error('Use an absolute http(s) source URL without embedded credentials.');
        if (evidence.source_url || !nullableSourceEvidence(task, { ...state, basis: evidence.basis })) return CatalogCommunity.evidence(prefix);
        if (evidence.rationale.length < 20) throw new Error('Please explain the evidence and reasoning in at least 20 characters.');
        if (!Array.isArray(state.gaps) || !state.gaps.some(gap => typeof gap === 'string' && gap.trim())) throw new Error('Describe the source-access gap in Gaps and unresolved criteria before saving without a source URL.');
        return { ...evidence, source_url: null };
    }
    let enabled = false, initialized = false, sequence = 0, sessionEpoch = 0, queueSequence = 0, tasks = [], active = null, nextCursor = null, pageRequest = null, taskTotal = 0;
    const modal = () => document.getElementById('article-detail-modal');
    const detail = () => document.getElementById('article-detail-content');
    const status = () => document.getElementById('coding-status');
    const identity = () => CatalogCommunity.user?.id;
    const context = () => ({ task: active, sequence, epoch: sessionEpoch, user: identity() });
    const current = value => value.task && value.task === active && value.sequence === sequence && value.epoch === sessionEpoch && value.user === identity();
    const history = task => task.human_assessments || [];
    const baseline = task => history(task).find(row => row.phase === 'baseline');
    const terms = (form, field) => [].concat(parseProcessInput(form.querySelector(`#detail-${field}`).value) || []).filter(Boolean);

    function close() {
        ++sequence; active = null;
        if (modal()) closeModal(modal());
        detail()?.replaceChildren();
    }
    function message(text, error = false) {
        const target = detail()?.querySelector('#coding-task-status') || status();
        if (target) { target.textContent = text; target.classList.toggle('coding-error', error); }
    }
    function failed(error, captured) {
        if (captured && !current(captured)) return;
        message(error.message, true);
        if (error.status === 409 && active) {
            const task = active, stale = error.code === 'STALE_CODING_TASK';
            task.requiresReload = true;
            if (stale) {
                task.stale = true;
                const row = tasks.find(item => item.id === task.id); if (row) row.stale = true; queue();
                detail().querySelector('#coding-comparison')?.replaceChildren();
            }
            detail().querySelectorAll('form input, form select, form textarea, form button, #coding-reveal').forEach(node => { node.disabled = true; });
            let reload = detail().querySelector('#coding-conflict-reload');
            if (!reload) {
                reload = document.createElement('button'); reload.id = 'coding-conflict-reload'; reload.type = 'button'; reload.className = 'submit-btn';
                detail().querySelector('#coding-task-status').after(reload);
            }
            reload.textContent = stale ? 'Reload assigned tasks' : 'Reload my saved task';
            reload.onclick = stale ? refreshQueue : () => openArticleDetailModal(task);
            if (!stale) message(`${error.message} This conflict does not establish a source change. Reload your saved task/history to check whether another tab or an earlier request already saved this phase. AI labels will not be revealed automatically.`, true);
        }
    }
    function queue() {
        const value = document.getElementById('coding-search').value.trim().toLowerCase();
        const rows = tasks.filter(task => `${task.citation.title} ${task.citation.year || ''} ${task.citation.journal || ''}`.toLowerCase().includes(value));
        const target = document.getElementById('coding-queue'); target.replaceChildren();
        const currentTasks = tasks.filter(task => !task.stale), archived = tasks.length - currentTasks.length;
        status().textContent = `${currentTasks.filter(task => task.baseline_saved).length} initial assessments saved among ${currentTasks.length} loaded current tasks; ${archived} historical tasks also loaded. ${taskTotal} assignments total at the last page check; ${rows.length} loaded tasks match the search.${nextCursor ? ' More assigned tasks are available.' : ' All assigned-task pages are loaded.'}`;
        document.getElementById('coding-more').hidden = !nextCursor;
        for (const task of rows) {
            const button = document.createElement('button'); button.type = 'button'; button.className = 'coding-task-button';
            button.textContent = `${task.citation.title} · ${task.citation.year || 'year unavailable'} · ${task.citation.journal || ''} · ${task.stale ? 'source/version changed' : task.baseline_saved ? 'initial assessment saved' : 'awaiting initial assessment'}`;
            button.onclick = () => openArticleDetailModal(task); target.append(button);
        }
    }
    async function refreshQueue() {
        close(); const number = ++queueSequence, epoch = sessionEpoch, user = identity();
        tasks = []; nextCursor = null; pageRequest = null; taskTotal = 0; document.getElementById('coding-more').hidden = true; document.getElementById('coding-queue')?.replaceChildren();
        if (CatalogCommunity.config.codingEnabled !== true || !CatalogCommunity.config.authEnabled) {
            status().textContent = 'Assigned coding is not enabled on this site. Accounts and launch readiness have not been changed.'; return;
        }
        if (!user) { status().textContent = 'Sign in with the existing account controls to see your assigned source-review tasks.'; return; }
        status().textContent = 'Loading assigned source-review tasks…';
        try {
            const result = await CatalogCommunity.coding.tasks();
            if (number !== queueSequence || epoch !== sessionEpoch || user !== identity()) return;
            if (!Array.isArray(result.tasks) || !Object.hasOwn(result, 'next_cursor') || !Number.isInteger(result.total) || result.total < result.tasks.length || (!result.next_cursor && result.total !== result.tasks.length)) throw new Error('The paged coding task list is invalid or incomplete.');
            tasks = result.tasks; nextCursor = result.next_cursor; taskTotal = result.total; queue();
        } catch (error) { if (number === queueSequence && epoch === sessionEpoch && user === identity()) status().textContent = error.message; }
    }
    function loadMore() {
        if (pageRequest) return pageRequest;
        if (!nextCursor) return Promise.resolve(false);
        const number = queueSequence, epoch = sessionEpoch, user = identity(), cursor = nextCursor;
        const button = document.getElementById('coding-more'); button.disabled = true;
        const promise = (async () => {
            try {
                const result = await CatalogCommunity.coding.tasks(cursor);
                if (number !== queueSequence || epoch !== sessionEpoch || user !== identity()) return false;
                if (!Array.isArray(result.tasks) || !Object.hasOwn(result, 'next_cursor') || !Number.isInteger(result.total) || result.total < tasks.length + result.tasks.length || (!result.next_cursor && result.total !== tasks.length + result.tasks.length) || result.next_cursor === cursor) throw new Error('The assigned-task page cursor did not advance or its total is invalid.');
                const ids = new Set(tasks.map(task => task.id));
                if (result.tasks.some(task => ids.has(task.id))) throw new Error('The assigned-task page overlaps an earlier page. Reload before continuing.');
                tasks.push(...result.tasks); nextCursor = result.next_cursor; taskTotal = result.total; queue(); return true;
            } catch (error) { if (number === queueSequence && epoch === sessionEpoch && user === identity()) message(error.message, true); return false; }
            finally { if (pageRequest === promise) pageRequest = null; if (number === queueSequence) button.disabled = false; }
        })();
        pageRequest = promise; return promise;
    }
    async function nextAssignment() {
        const captured = context();
        const button = detail().querySelector('#coding-next'); if (button) button.disabled = true;
        try {
            while (current(captured)) {
                const pending = tasks.find(item => !item.baseline_saved && !item.stale);
                if (pending) return openArticleDetailModal(pending);
                if (!nextCursor) { close(); status().textContent = 'All current assigned initial assessments are saved; historical versions remain available in the queue. Reload for newly assigned articles.'; return; }
                if (!await loadMore()) return;
            }
        } finally { if (button?.isConnected) button.disabled = false; }
    }
    async function start() {
        if (enabled) return; enabled = true;
        document.querySelector('.nav-bar')?.remove();
        document.querySelector('.main-content').innerHTML = `<section class="coding-workspace"><h2>Assigned source review</h2>
            <p class="coding-notice">These private research assessments are separate from public catalog corrections, community approvals, and moderation.</p>
            <p>Save your own source-based assessment before this workflow reveals AI labels. Prior exposure must still be declared; this sequence does not establish participant-wide blinding.</p>
            <div class="coding-actions"><button id="coding-refresh" class="submit-btn" type="button">Reload assigned tasks</button></div>
            <p id="coding-status" role="status" aria-live="polite">Checking coding availability…</p>
            <label>Find a loaded assigned article<input id="coding-search" type="search" maxlength="200"></label><div id="coding-queue"></div><button id="coding-more" class="submit-btn" type="button" hidden>Load more assigned tasks</button></section>`;
        document.getElementById('coding-refresh').onclick = refreshQueue;
        document.getElementById('coding-search').oninput = queue;
        document.getElementById('coding-more').onclick = loadMore;
        document.querySelector('.close-article-detail-modal').onclick = close;
        modal().addEventListener('click', event => { if (event.target === modal()) close(); });
        document.addEventListener('keydown', event => { if (event.key === 'Escape' && modal().style.display === 'block') close(); });
        document.addEventListener('catalog-session', () => { ++sessionEpoch; if (initialized) refreshQueue(); });
        try { await CatalogCommunity.initialize({ codingOnly: true }); initialized = true; await refreshQueue(); }
        catch (error) { status().textContent = error.message; }
    }

    function picker(label, id, values = []) {
        return `<div class="article-label-picker" data-label-picker="${id}"><label for="detail-${id}-search">${label}</label>
            <input type="hidden" id="detail-${id}" value="${esc(formatProcessForInput(values))}">
            <div class="article-label-chips" aria-label="Selected ${label.toLowerCase()}"></div>
            <div class="article-label-entry"><input id="detail-${id}-search" list="coding-vocabulary" placeholder="Find or add a label"><button class="article-label-add" type="button">Add</button></div></div>`;
    }
    function summary(record) {
        const value = record.assessment;
        return `<section class="coding-human-history"><h4>${record.phase === 'baseline' ? 'Initial human assessment saved before AI reveal in this workflow' : 'Separate assisted assessment'}</h4>
            <p>${esc(record.created_at)} · ${esc(value.article_kind)} · ${esc(value.disposition)}</p>
            <p><strong>Labels:</strong> ${esc(value.labels.map(label => `${label.term} (${label.kind})`).join('; ') || 'None')}</p>
            <p><strong>Held candidates:</strong> ${esc(value.candidates.join('; ') || 'None')}</p><p>${esc(value.evidence.rationale)}</p>
            <p><strong>Inspected:</strong> ${esc(value.inspected_coverage)} · ${esc(value.source_alignment)}</p>
            <p><strong>Prior exposure:</strong> catalog ${value.prior_exposure.canonical ? 'yes/unsure' : 'no'}; AI ${value.prior_exposure.ai ? 'yes/unsure' : 'no'}. Record ${esc(record.id)}.</p>
            <details><summary>Exact saved human assessment</summary><pre class="coding-source">${esc(JSON.stringify(value, null, 2))}</pre></details></section>`;
    }
    async function open(item) {
        if (!identity() || CatalogCommunity.config.codingEnabled !== true) return;
        const number = ++sequence, epoch = sessionEpoch, user = identity(); active = null;
        detail().innerHTML = '<p role="status">Loading assigned source and your own saved assessments…</p>';
        if (modal().style.display !== 'block') openModal(modal());
        try {
            const task = await CatalogCommunity.coding.task(item.id);
            if (number !== sequence || epoch !== sessionEpoch || user !== identity()) return;
            if (task.id !== item.id || !task.source || !task.method || !Array.isArray(task.human_assessments)) throw new Error('The assigned source response is invalid.');
            active = task;
            const summaryRow = tasks.find(row => row.id === task.id);
            if (summaryRow) { Object.assign(summaryRow, { baseline_saved: task.baseline_saved, revealed_at: task.revealed_at, stale: task.stale }); queue(); }
            const cite = task.citation, link = safeURL(task.source.url || cite.url);
            detail().innerHTML = `<h3>${esc(cite.title)}</h3><p>${esc(Array.isArray(cite.authors) ? cite.authors.join('; ') : cite.authors)} · ${esc(cite.year)} · ${esc(cite.journal)} · Article version ${esc(task.article_version)}</p>
                <p class="coding-notice">Private coding assignment for your authenticated account. Saving does not publish labels or count as a public catalog approval.</p>
                ${task.stale ? '<p class="coding-notice">Historical source/version: read-only. This task does not count as a current completed assessment. Its source and saved human records are retained; AI reveal and new assessments are disabled.</p>' : ''}
                <p><strong>AI packet source tier:</strong> ${esc(task.source.tier)}. ${link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">Open original source</a>` : 'No source link is recorded.'}</p>
                <p><strong>Source coverage:</strong> ${esc(task.source.coverage)}</p>
                <p>Full-text extraction completeness, figures, tables, and supplements must be checked separately. Abstract-only evidence cannot establish full-text support.</p>
                ${typeof task.source.text === 'string' ? `<p>Source text is displayed under the recorded permission: ${esc(task.source.redistribution.license)}. No characters are shortened here.</p><div class="coding-source" tabindex="0">${esc(task.source.text)}</div>` : '<p class="coding-notice">Source text is not served because redistribution permission was not recorded. Open the original source and truthfully record external-source access or unavailable evidence.</p>'}
                <details><summary>Exact task, version, source, and method bindings</summary><pre class="coding-bindings">${esc(JSON.stringify({ task_id: task.id, article_version: task.article_version, binding_key: task.binding_key, bindings: task.bindings || null }, null, 2))}</pre></details>
                <details><summary>Working protocol and label criteria</summary><pre class="coding-source">${esc(task.method.protocol)}\n${esc(JSON.stringify(task.method.codebook, null, 2))}</pre></details>
                <p id="coding-task-status" role="status" aria-live="polite"></p><div id="coding-human-area"></div><div id="coding-comparison"></div>`;
            let vocabulary = document.getElementById('coding-vocabulary');
            if (!vocabulary) { vocabulary = document.createElement('datalist'); vocabulary.id = 'coding-vocabulary'; document.body.append(vocabulary); }
            vocabulary.innerHTML = Object.keys(task.method.vocabulary).sort().map(term => `<option value="${esc(term)}">${esc(task.method.vocabulary[term])}</option>`).join('');
            renderHumanArea();
            const heading = detail().querySelector('h3'); heading.tabIndex = -1; heading.focus();
        } catch (error) { if (number === sequence && epoch === sessionEpoch && user === identity()) detail().textContent = error.message; }
    }
    function renderHumanArea() {
        const area = detail().querySelector('#coding-human-area'), initial = baseline(active);
        if (active.stale) { area.innerHTML = history(active).map(summary).join('') || '<p>No human assessment was saved for this historical task.</p>'; return; }
        if (!active.baseline_saved) { area.innerHTML = ''; assessmentForm(area, 'baseline'); return; }
        if (!initial) { area.textContent = 'Your initial assessment is saved, but its immutable record could not be loaded. Reload this task before continuing.'; return; }
        area.innerHTML = `<div id="coding-own-history">${history(active).map(summary).join('')}</div>` + '<button id="coding-reveal" class="submit-btn" type="button">' + (active.revealed_at ? 'View AI comparisons again' : 'Reveal AI comparisons') + '</button>';
        area.querySelector('#coding-reveal').onclick = reveal;
    }

    function assessmentForm(target, phase, initial) {
        const task = active, captured = context(), prefix = `coding-${phase}`, assisted = phase === 'assisted';
        const value = initial || { labels: [], candidates: [], gaps: [], empty_reasons: {}, evidence: {}, prior_exposure: {} };
        target.insertAdjacentHTML('beforeend', `<form id="${prefix}-form" class="article-detail-edit-form coding-assessment-form">
            <h4>${assisted ? 'Separate assessment after AI comparison' : 'Your initial source-based assessment'}</h4>
            <label>Article kind<select name="kind" required>${options(kinds.map(kind => [kind, kind]))}</select></label>
            ${picker('Affirmative labels · all kinds', `${phase}-labels`, value.labels.map(label => label.term))}
            <button type="button" class="coding-copy-evidence">Apply my evidence locator and reasoning to empty label support fields</button>
            <div class="coding-label-cards"></div>${picker('Held candidates or unresolved terms', `${phase}-candidates`, value.candidates)}
            <label>Assessment disposition<select name="disposition" required>${options([['supported', 'Supported by inspected full text'], ['provisional', 'Provisional; source or criteria are limited'], ['insufficient_source', 'Insufficient source evidence'], ['needs_human', 'Needs further human adjudication']])}</select></label>
            <label>Source actually examined<select name="alignment" required>${options([...(typeof task.source.text === 'string' ? [['packet_text', 'The supplied source text above']] : []), ['external_source', 'An original source opened separately'], ['not_accessed', 'Source unavailable / not accessed']])}</select></label>
            ${CatalogCommunity.evidenceFields(prefix, task.source.url || task.citation.url)}
            ${noPinnedSourceLink(task) ? '<p class="coding-notice">No source URL or DOI is recorded for this task. Leave Source URL blank only when no substantive source was accessed, article kind is undetermined, disposition is insufficient source, and both labels and candidates are empty. Describe the source-access gap in Gaps and unresolved criteria. Do not invent a link.</p>' : ''}
            <label>Actual sections read and missing material<textarea name="coverage" rows="2" maxlength="20000" required>${esc(value.inspected_coverage || '')}</textarea></label>
            <label>Gaps and unresolved criteria · one per line<textarea name="gaps" rows="2" maxlength="20000">${esc(value.gaps.join('\n'))}</textarea></label>
            <label>Explain any label categories left empty · applies to each unfilled category<textarea name="empty" rows="2" maxlength="10000"></textarea></label>
            <details><summary>Use different explanations for empty categories</summary>${['processes', 'principles', 'other_tags'].map(key => `<label>${esc(key)}<textarea name="empty-${key}" rows="2" maxlength="10000">${esc(value.empty_reasons[key] || '')}</textarea></label>`).join('')}</details>
            <label>Previously seen this article’s canonical catalog labels?<select name="canonical-exposure" required>${options([['no', 'No'], ['yes', 'Yes, or unsure']])}</select></label>
            ${assisted ? '<p>AI labels have been revealed. This assessment is recorded as assisted; the initial assessment remains unchanged.</p>' : `${task.known_ai_exposure ? '<p class="coding-notice">AI results were previously released to your account for this article. This source assessment must record that prior exposure; it is not an independent blind rating.</p>' : ''}<label>Previously seen AI labels for this article?<select name="ai-exposure" required>${options([['no', 'No'], ['yes', 'Yes, or unsure']])}</select></label>`}
            ${assisted ? active.reveal.assessments.map(entry => `<fieldset class="coding-feedback" data-pass="${entry.pass}"><legend>Your evaluation of AI ${entry.pass}</legend><label>Outcome<select name="feedback-${entry.pass}" required>${options([['agree', 'Agree with these source-based proposals'], ['disagree', 'Disagree; explain the relevant labels'], ['insufficient', 'Insufficient evidence to judge']])}</select></label><label>Reasoning and source evidence<textarea name="feedback-reason-${entry.pass}" rows="3" minlength="20" maxlength="20000" required></textarea></label></fieldset>`).join('') : ''}
            <p>No minimum label count. Held codebook terms belong in candidates; source access and prior exposure determine which comparisons are meaningful.</p>
            <button class="submit-btn" type="submit">${assisted ? 'Save separate assisted assessment' : 'Save initial assessment before AI reveal'}</button></form>`);
        const form = target.querySelector(`#${prefix}-form`), labelData = new Map(value.labels.map(label => [label.term, { ...label }]));
        function updateSourceRequirement() {
            const get = name => form.elements.namedItem(name).value;
            form.querySelector(`#${prefix}-source`).required = !nullableSourceEvidence(task, {
                article_kind: get('kind'), disposition: get('disposition'), source_alignment: get('alignment'),
                basis: form.querySelector(`#${prefix}-basis`).value,
                labels: terms(form, `${phase}-labels`), candidates: terms(form, `${phase}-candidates`)
            });
        }
        form.addEventListener('change', updateSourceRequirement);
        for (const id of [`${phase}-labels`, `${phase}-candidates`]) initializeArticleLabelPicker(form, id, 'coding-vocabulary');
        for (const [name, item] of Object.entries({ kind: value.article_kind, disposition: value.disposition, alignment: value.source_alignment, 'canonical-exposure': typeof value.prior_exposure.canonical === 'boolean' ? value.prior_exposure.canonical ? 'yes' : 'no' : '', 'ai-exposure': typeof value.prior_exposure.ai === 'boolean' ? value.prior_exposure.ai ? 'yes' : 'no' : '' })) {
            const node = form.elements.namedItem(name); if (node && item) node.value = item;
        }
        if (!assisted && task.known_ai_exposure) {
            form.elements.namedItem('ai-exposure').value = 'yes';
            form.elements.namedItem('ai-exposure').disabled = true;
        }
        for (const [key, entry] of Object.entries(value.evidence)) {
            const suffix = { basis: 'basis', source_url: 'source', locator: 'locator', rationale: 'rationale' }[key];
            if (suffix) form.querySelector(`#${prefix}-${suffix}`).value = entry ?? '';
        }
        function cards() {
            const rows = terms(form, `${phase}-labels`), parent = form.querySelector('.coding-label-cards');
            const previous = new Map([...parent.querySelectorAll('.coding-label-card')].map(card => [card.dataset.term, {
                term: card.dataset.term, kind: task.method.vocabulary[card.dataset.term], role: card.querySelector('[name="role"]').value,
                finding: card.querySelector('[name="finding"]').value, locator: card.querySelector('[name="locator"]').value, support: card.querySelector('[name="support"]').value }]));
            previous.forEach((entry, term) => labelData.set(term, entry)); parent.replaceChildren();
            for (const term of rows) {
                const kind = task.method.vocabulary[term], entry = labelData.get(term) || { role: 'focal', finding: kind === 'process' ? 'implemented' : 'observed', locator: '', support: '' };
                const card = document.createElement('fieldset'); card.className = 'coding-label-card'; card.dataset.term = term;
                card.innerHTML = `<legend>${esc(term)} · ${esc(kind || 'unknown term')}</legend><label>Role<select name="role">${['focal', 'comparison', 'training'].map(role => `<option>${role}</option>`).join('')}</select></label><label>Finding<select name="finding">${['implemented', 'observed'].map(finding => `<option>${finding}</option>`).join('')}</select></label><label>Source locator<input name="locator" maxlength="4000" required></label><label>Operations and, where needed, observed comparison/result<textarea name="support" rows="2" maxlength="20000" required></textarea></label>`;
                for (const field of ['role', 'finding', 'locator', 'support']) card.querySelector(`[name="${field}"]`).value = entry[field];
                parent.append(card);
            }
            updateSourceRequirement();
        }
        cards();
        const observer = new MutationObserver(cards);
        observer.observe(form.querySelector(`[data-label-picker="${phase}-labels"] .article-label-chips`), { childList: true });
        observer.observe(form.querySelector(`[data-label-picker="${phase}-candidates"] .article-label-chips`), { childList: true });
        form.querySelector('.coding-copy-evidence').onclick = () => {
            const locator = form.querySelector(`#${prefix}-locator`).value, support = form.querySelector(`#${prefix}-rationale`).value;
            form.querySelectorAll('.coding-label-card').forEach(card => {
                if (!card.querySelector('[name="locator"]').value) card.querySelector('[name="locator"]').value = locator;
                if (!card.querySelector('[name="support"]').value) card.querySelector('[name="support"]').value = support;
            });
        };
        form.onsubmit = async event => {
            event.preventDefault(); if (!current(captured) || task.stale || task.requiresReload || form.dataset.submitting) return;
            form.dataset.submitting = 'true';
            const button = form.querySelector('button[type="submit"]'); button.disabled = true;
            try {
                const get = name => form.elements.namedItem(name).value.trim();
                const labels = [...form.querySelectorAll('.coding-label-card')].map(card => ({ term: card.dataset.term, kind: task.method.vocabulary[card.dataset.term],
                    ...Object.fromEntries(['role', 'finding', 'locator', 'support'].map(key => [key, card.querySelector(`[name="${key}"]`).value.trim()])) }));
                const candidates = terms(form, `${phase}-candidates`), gaps = get('gaps').split('\n').map(line => line.trim()).filter(Boolean);
                const disposition = get('disposition'), articleKind = get('kind'), alignment = get('alignment');
                const evidence = codingEvidence(prefix, task, { disposition, article_kind: articleKind, source_alignment: alignment, labels, candidates, gaps });
                for (const label of labels) {
                    const criteria = task.method.codebook.labels?.[label.term];
                    if (!label.kind) throw new Error(`Use a vocabulary term for ${label.term}, or record it as a candidate.`);
                    if (criteria?.unresolved_boundary) throw new Error(`${label.term} is held by the codebook. Record it as a candidate with a gap.`);
                    if (!criteria && (disposition === 'supported' || !gaps.length)) throw new Error(`${label.term} has no individual criteria. Add a gap and use a provisional assessment.`);
                    if (['principle', 'phenomenon'].includes(label.kind) && label.finding !== 'observed') throw new Error('Principles and phenomena require an observed result and comparison.');
                }
                if (candidates.some(term => labels.some(label => label.term === term))) throw new Error('A term cannot be both affirmative and a held candidate.');
                if (candidates.length && (disposition !== 'needs_human' || !gaps.length)) throw new Error('Held candidates require needs-human disposition and explicit gaps.');
                if (labels.length && (!['empirical', 'simulation', 'mixed'].includes(articleKind) || ['metadata', 'not_accessed'].includes(evidence.basis) || alignment === 'not_accessed' || disposition === 'insufficient_source')) throw new Error('These source/kind selections cannot support affirmative labels.');
                if (alignment === 'packet_text' && ['stored_abstract', 'title_only', 'unavailable'].includes(task.source.tier) && labels.length) throw new Error('The supplied unverified or missing source cannot support affirmative labels.');
                if (disposition === 'supported' && (evidence.basis !== 'full_text' || (alignment === 'packet_text' && !['full_text', 'ocr_text'].includes(task.source.tier)))) throw new Error('Supported assessments require actual full-text access; supplied abstracts remain provisional.');
                const has = { processes: labels.some(label => label.kind === 'process'), principles: labels.some(label => label.kind === 'principle'), other_tags: labels.some(label => ['measure', 'model', 'phenomenon'].includes(label.kind)) };
                const empty = Object.fromEntries(Object.keys(has).map(key => [key, get(`empty-${key}`) || (has[key] ? '' : get('empty'))]));
                if (Object.keys(has).some(key => !has[key] && !empty[key])) throw new Error('Explain the categories left empty, using the shared explanation or category-specific fields.');
                const assessment = { labels, candidates, article_kind: articleKind, disposition, empty_reasons: empty, gaps,
                    inspected_coverage: get('coverage'), evidence, prior_exposure: { canonical: get('canonical-exposure') === 'yes', ai: assisted || get('ai-exposure') === 'yes' }, source_alignment: alignment,
                    ai_feedback: assisted ? task.reveal.assessments.map(entry => ({ pass: entry.pass, review_hash: entry.review_hash, outcome: get(`feedback-${entry.pass}`), rationale: get(`feedback-reason-${entry.pass}`) })) : [] };
                const receipt = await CatalogCommunity.coding[phase](task, assessment);
                if (!current(captured)) return;
                if (!task.human_assessments.some(row => row.id === receipt.id)) task.human_assessments.push({ ...receipt, assessment });
                if (!assisted) {
                    task.baseline_saved = true; const row = tasks.find(item => item.id === task.id); if (row) row.baseline_saved = true;
                    renderHumanArea(); queue(); message('Initial assessment saved unchanged. AI labels have not been revealed by this workflow.');
                } else {
                    form.remove(); detail().querySelector('#coding-human-area').insertAdjacentHTML('beforeend', summary({ ...receipt, assessment }));
                    appendNext(); message('Separate assisted assessment saved. Your initial judgment remains unchanged.');
                }
                observer.disconnect();
            } catch (error) { failed(error, captured); }
            finally { delete form.dataset.submitting; if (button.isConnected && !task.stale && !task.requiresReload) button.disabled = false; }
        };
    }

    async function reveal() {
        if (!active || active.stale || active.requiresReload) return;
        const captured = context(), task = active, button = detail().querySelector('#coding-reveal'); button.disabled = true;
        try {
            const result = await CatalogCommunity.coding.reveal(task);
            if (!current(captured)) return;
            if (result.task_id !== task.id || result.binding_key !== task.binding_key || result.article_version !== task.article_version) throw new Error('The AI comparison does not match this task. Reload it.');
            task.reveal = result; task.revealed_at = result.revealed_at;
            const column = entry => `<section class="coding-ai-column"><h4>AI ${entry.pass}</h4><p>${esc(entry.review.article_kind)} · ${esc(entry.review.disposition)}</p><p>Actual reviewer ${esc(entry.reviewer_id)}<br>Assignment ${esc(entry.assignment_id)}<br>Review hash <span class="coding-bindings">${esc(entry.review_hash)}</span></p>
                ${entry.review.labels.map(label => `<div class="coding-ai-label"><strong>${esc(label.term)}</strong> · ${esc(label.kind)} · ${esc(label.role)} · ${esc(label.finding)}<p>${esc(label.support)}</p><p><strong>Locator:</strong> ${esc(label.locator)}</p></div>`).join('') || '<p>No affirmative labels.</p>'}
                <p><strong>Held candidates:</strong> ${esc(entry.review.candidates.join('; ') || 'None')}</p><p><strong>Gaps:</strong></p><ul>${entry.review.gaps.map(gap => `<li>${esc(gap)}</li>`).join('')}</ul><p><strong>Actual inspected coverage:</strong> ${esc(entry.review.inspected_coverage)}</p></section>`;
            const [a, b] = ['A', 'B'].map(stage => new Set(result.assessments.find(entry => entry.pass === stage).review.labels.map(label => label.term)));
            const shared = [...a].filter(term => b.has(term)), onlyA = [...a].filter(term => !b.has(term)), onlyB = [...b].filter(term => !a.has(term));
            const target = detail().querySelector('#coding-comparison');
            target.innerHTML = `<h4>AI comparison after your saved initial assessment</h4><p>Agreement measures reproducibility, not scientific accuracy. Abstract proposals and held terms retain their limits.</p><p><strong>Shared:</strong> ${esc(shared.join('; ') || 'None')}<br><strong>A only:</strong> ${esc(onlyA.join('; ') || 'None')}<br><strong>B only:</strong> ${esc(onlyB.join('; ') || 'None')}</p><div class="coding-ai-columns">${result.assessments.map(column).join('')}</div>`;
            if (history(task).some(row => row.phase === 'assisted')) {
                target.insertAdjacentHTML('beforeend', '<p>Your separate assisted assessment is already saved unchanged. A new source/method version requires a new assigned task.</p>'); appendNext();
            } else assessmentForm(target, 'assisted', baseline(task).assessment);
            button.remove(); // This view already contains the pinned AI comparison.
            message('AI exposure recorded. Further judgments are saved separately as assisted assessments.');
        } catch (error) { failed(error, captured); }
        finally { if (button.isConnected && !task.stale && !task.requiresReload) button.disabled = false; }
    }
    function appendNext() {
        const target = detail().querySelector('#coding-comparison');
        if (target.querySelector('#coding-next')) return;
        const next = document.createElement('button'); next.type = 'button'; next.className = 'submit-btn'; next.id = 'coding-next'; next.textContent = 'Next unreviewed assignment';
        next.onclick = nextAssignment; target.append(next);
    }
    return { get enabled() { return enabled; }, start, open };
})();
