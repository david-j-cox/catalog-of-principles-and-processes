/* Loaded only by the opt-in loopback adapter, never by a release build. */
'use strict';
function parseProcessInput(value) { return JSON.parse(value || '[]'); }
function formatProcessForInput(value) { return JSON.stringify(value || []); }

window.CatalogLocalReview = (() => {
    const bindingKeys = ['uuid', 'title', 'evidence_hash', 'citation_hash', 'vocabulary_hash', 'protocol_hash', 'codebook_hash', 'evidence_tier'];
    const esc = value => String(value ?? '').replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]));
    let reviewer, articles = [], active, requestNumber = 0, queueRequestNumber = 0, previousFocus;
    const modal = document.getElementById('article-detail-modal');
    const detail = document.getElementById('article-detail-content');
    const status = document.getElementById('local-status');
    const bindings = source => Object.fromEntries(bindingKeys.map(k => [k, source[k]]));
    const safeSourceURL = value => {
        try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : ''; }
        catch { return ''; }
    };
    const capture = () => ({ record: active, sequence: requestNumber });
    const stillCurrent = context => context.record && context.record === active && context.sequence === requestNumber && context.record.reviewer === reviewer;
    const updateOwnProgress = (record, notes = false) => {
        const article = articles.find(item => item.uuid === record.source.uuid);
        if (article) { article.own_baseline_saved = true; if (notes) article.own_comparison_notes_saved = true; }
        renderQueue();
    };

    async function request(route, body) {
        const response = await fetch(`/local-review/${route}`, body ? {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body), credentials: 'omit'
        } : { credentials: 'omit' });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'The local request failed.');
        return result;
    }

    function close() {
        ++requestNumber; modal.style.display = 'none'; detail.replaceChildren(); active = null;
        (previousFocus?.isConnected ? previousFocus : document.querySelector('.local-article-button') || document.getElementById('local-reviewer')).focus();
    }

    function message(text, error = false) {
        const target = detail.querySelector('#local-article-status') || status;
        target.textContent = text; target.classList.toggle('local-status-error', error);
    }

    function renderQueue() {
        const query = document.getElementById('local-search').value.trim().toLowerCase();
        const rows = articles.filter(a => `${a.title} ${a.year || ''} ${a.journal || ''}`.toLowerCase().includes(query));
        const queue = document.getElementById('local-queue'); queue.replaceChildren();
        const saved = articles.filter(item => item.own_baseline_saved).length;
        status.textContent = `${saved} of ${articles.length} initial drafts saved for ${reviewer || 'this local reviewer'}. ${rows.length} articles shown. No AI or catalog labels are loaded in this queue.`;
        for (const article of rows) {
            const button = document.createElement('button'); button.type = 'button'; button.className = 'local-article-button';
            const progress = article.own_comparison_notes_saved ? ' · comparison notes saved' : article.own_baseline_saved ? ' · initial draft saved' : '';
            button.textContent = `${article.title} · ${article.year || 'year unavailable'} · ${article.journal || ''}${progress}`;
            button.addEventListener('click', () => openArticleDetailModal(article)); queue.append(button);
        }
    }

    const options = values => '<option value="">Choose…</option>' + values.map(([v, text]) => `<option value="${v}">${text}</option>`).join('');
    function baselineForm() {
        return `<form id="local-baseline-form" class="local-review-form">
            <h4>Your initial source-based labels</h4>
            <p>Use only the source you actually examined. A label is not required. Stored summaries and missing sources cannot support affirmative labels.</p>
            <label>Article kind<select id="local-kind" required>${options(['empirical', 'simulation', 'mixed', 'review', 'biographical', 'other', 'undetermined'].map(v => [v, v]))}</select></label>
            <div class="article-label-picker" data-label-picker="labels"><label for="detail-labels-search">Labels (all kinds)</label>
            <input type="hidden" id="detail-labels" value="[]"><div class="article-label-chips" aria-label="Your selected labels"></div>
            <div class="article-label-entry"><input id="detail-labels-search" list="local-label-vocabulary" placeholder="Find a label"><button class="article-label-add" type="button">Add</button></div></div>
            <label>Coding outcome<select id="local-outcome" required>${options([['coded', 'Initial coding complete; source scope still applies'], ['needs_human', 'Unresolved labels or criteria'], ['insufficient_source', 'Insufficient source evidence']])}</select></label>
            <label>Reasoning, empty-label explanation, and uncertainty<textarea id="local-rationale" rows="3" minlength="20" maxlength="10000" required></textarea></label>
            <label>Sections actually read and missing material<textarea id="local-coverage" rows="2" minlength="5" maxlength="10000" required></textarea></label>
            <label>Have you previously seen this article’s catalog or AI labels?<select id="local-exposure" required>${options([['not_seen', 'I have not seen them'], ['seen_or_unsure', 'Yes, or I am unsure']])}</select></label>
            <p>The initial draft is immutable. Previously seen labels must be reported; saving here does not establish scientific independence by itself.</p>
            <button class="submit-btn" type="submit">Save initial draft before reveal</button>
        </form>`;
    }

    function savedDraft(record, revealed) {
        const draft = record.draft;
        return `<section class="local-draft-summary"><h4>Initial human draft saved unchanged</h4>
            <p>Saved before AI reveal in this workflow. Prior exposure remains recorded below.</p>
            <p>${esc(draft.reviewer)} · ${esc(record.saved_at)} · ${esc(draft.article_kind)} · ${esc(draft.outcome)}</p>
            <p><strong>Labels:</strong> ${esc(draft.labels.map(x => `${x.term} (${x.kind})`).join('; ') || 'None')}</p>
            <p>${esc(draft.rationale)}</p><p><strong>Inspected:</strong> ${esc(draft.inspected_coverage)}</p>
            <p><strong>Prior label exposure:</strong> ${esc(draft.prior_label_exposure)}</p>
            <p>Local record ${esc(record.id)}. Not an authenticated community review.</p></section>
            <div class="local-review-actions"><button id="local-reveal" class="submit-btn" type="button">${revealed ? 'View AI comparisons again' : 'Reveal AI comparisons'}</button></div>
            <div id="local-comparison"></div>`;
    }

    async function open(summary) {
        if (!reviewer) return;
        const sequence = ++requestNumber; previousFocus = document.activeElement;
        const chosenReviewer = reviewer; active = null;
        modal.style.display = 'block'; detail.innerHTML = '<p role="status">Loading source only…</p>';
        try {
            const record = await request('article', { uuid: summary.uuid, reviewer: chosenReviewer });
            if (sequence !== requestNumber || chosenReviewer !== reviewer) return;
            active = { ...record, reviewer: chosenReviewer };
            const source = record.source;
            document.getElementById('local-label-vocabulary').innerHTML = Object.keys(record.vocabulary).sort().map(term => `<option value="${esc(term)}">${esc(record.vocabulary[term])}</option>`).join('');
            const sourceURL = safeSourceURL(record.provenance.source_url || record.provenance.url || source.citation.url);
            const link = sourceURL ? `<a href="${esc(sourceURL)}" target="_blank" rel="noopener noreferrer">Open original source</a>` : '';
            detail.innerHTML = `<h3>${esc(source.title)}</h3><p>${esc(source.citation.authors?.join?.('; ') || source.citation.authors || '')} · ${esc(source.citation.year)} · ${esc(source.citation.journal)}</p>
                <p class="local-notice">Local draft for ${esc(reviewer)}. Not an authenticated contribution. AI answers remain hidden until the initial draft is saved.</p>
                <p><strong>Supplied evidence:</strong> ${esc(source.evidence_tier)} · ${esc(source.source)}. ${link}</p>
                <p><strong>Source limits:</strong> ${esc(record.source_limits)}</p>
                <p>Abstract evidence supports provisional interpretations only. Missing or unverified summaries do not establish labels. No source text is shortened here.</p>
                <details><summary>Source provenance and exact comparison bindings</summary><pre class="local-bindings">${esc(JSON.stringify({ ...record.provenance, bindings: bindings(source) }, null, 2))}</pre></details>
                <div id="local-source" class="local-source" tabindex="0">${esc(source.evidence || 'No source text is available.')}</div>
                <details><summary>Working label criteria</summary><pre class="local-source">${esc(JSON.stringify(record.codebook, null, 2))}</pre></details>
                <p id="local-article-status" role="status" aria-live="polite"></p>
                <div id="local-draft-area">${record.baseline ? savedDraft(record.baseline, record.revealed) : baselineForm()}</div>`;
            if (record.baseline) bindReveal();
            else {
                initializeArticleLabelPicker(detail, 'labels', 'local-label-vocabulary');
                detail.querySelector('#local-baseline-form').addEventListener('submit', saveBaseline);
            }
            detail.querySelector('h3').tabIndex = -1; detail.querySelector('h3').focus();
        } catch (error) { if (sequence === requestNumber) { detail.textContent = error.message; } }
    }

    async function saveBaseline(event) {
        event.preventDefault(); const button = event.target.querySelector('button[type="submit"]'); button.disabled = true;
        const context = capture(), recordBeingSaved = context.record;
        if (!stillCurrent(context)) return;
        const get = id => detail.querySelector(id).value.trim();
        try {
            const record = await request('baseline', { reviewer: recordBeingSaved.reviewer, uuid: recordBeingSaved.source.uuid,
                bindings: bindings(recordBeingSaved.source), labels: parseProcessInput(get('#detail-labels')),
                article_kind: get('#local-kind'), outcome: get('#local-outcome'), rationale: get('#local-rationale'),
                inspected_coverage: get('#local-coverage'), prior_label_exposure: get('#local-exposure') });
            if (!stillCurrent(context)) return;
            recordBeingSaved.baseline = record; updateOwnProgress(recordBeingSaved);
            detail.querySelector('#local-draft-area').innerHTML = savedDraft(record, false); bindReveal();
            message('Initial draft saved. AI answers have not been revealed.');
        } catch (error) { if (stillCurrent(context)) message(error.message, true); }
        finally { if (button.isConnected) button.disabled = false; }
    }

    function bindReveal() {
        detail.querySelector('#local-reveal').addEventListener('click', async event => {
            event.target.disabled = true;
            const context = capture(), recordBeingRevealed = context.record;
            if (!stillCurrent(context)) return;
            try {
                const result = await request('reveal', { reviewer: recordBeingRevealed.reviewer, uuid: recordBeingRevealed.source.uuid,
                    bindings: bindings(recordBeingRevealed.source), baseline_id: recordBeingRevealed.baseline.id });
                if (!stillCurrent(context)) return;
                recordBeingRevealed.reveal = result.reveal;
                const column = stage => {
                    const row = result.assessments[stage];
                    return `<section class="local-ai-column"><h4>AI ${stage}</h4><p>${esc(row.article_kind)} · ${esc(row.disposition)}</p>
                        <p>Reviewer: ${esc(row.reviewer_id)}<br>Assignment: ${esc(row.assignment_id)}</p>
                        ${row.labels.length ? row.labels.map(label => `<div class="local-ai-label"><strong>${esc(label.term)}</strong> · ${esc(label.kind)} · ${esc(label.role)} · ${esc(label.finding)}<p>${esc(label.support)}</p><p><strong>Locator:</strong> ${esc(label.locator)}</p></div>`).join('') : '<p>No affirmative labels.</p>'}
                        <p><strong>Held candidates:</strong> ${esc(row.candidates.join('; ') || 'None')}</p>
                        <p><strong>Empty categories:</strong> ${esc(Object.entries(row.empty_reasons).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('; '))}</p>
                        <p><strong>Gaps:</strong></p><ul>${row.gaps.map(gap => `<li>${esc(gap)}</li>`).join('')}</ul>
                        <p><strong>Actual inspected coverage:</strong> ${esc(row.inspected_coverage)}</p></section>`;
                };
                detail.querySelector('#local-comparison').innerHTML = `<h4>AI comparison · the initial draft stays unchanged</h4>
                    <p>AI agreement measures reproducibility, not accuracy. Check the source and operational criteria.</p>
                    <p><strong>Shared:</strong> ${esc(result.comparison.shared.join('; ') || 'None')}<br><strong>A only:</strong> ${esc(result.comparison.A_only.join('; ') || 'None')}<br><strong>B only:</strong> ${esc(result.comparison.B_only.join('; ') || 'None')}</p>
                    <div class="local-ai-columns">${column('A')}${column('B')}</div>
                    <form id="local-notes-form" class="local-review-form"><label>Post-reveal corrections, disagreements, and reasoning<textarea id="local-notes" rows="4" minlength="10" maxlength="10000" required></textarea></label>
                    <button class="submit-btn" type="submit">Save separate comparison notes</button></form>`;
                detail.querySelector('#local-notes-form').addEventListener('submit', saveNotes);
                message('AI exposure recorded after the saved initial draft. Comparison notes are a separate record.');
            } catch (error) { if (stillCurrent(context)) message(error.message, true); }
            finally { if (event.target.isConnected) event.target.disabled = false; }
        });
    }

    async function saveNotes(event) {
        event.preventDefault(); const button = event.target.querySelector('button'); button.disabled = true;
        const context = capture(), recordBeingNoted = context.record;
        if (!stillCurrent(context)) return;
        try {
            const input = detail.querySelector('#local-notes');
            const requestId = event.target.dataset.requestId || (event.target.dataset.requestId = crypto.randomUUID());
            const result = await request('notes', { reviewer: recordBeingNoted.reviewer, uuid: recordBeingNoted.source.uuid,
                bindings: bindings(recordBeingNoted.source), baseline_id: recordBeingNoted.baseline.id, reveal_id: recordBeingNoted.reveal.id,
                request_id: requestId, notes: input.value.trim() });
            if (!stillCurrent(context)) return;
            delete event.target.dataset.requestId; input.value = '';
            updateOwnProgress(recordBeingNoted, true);
            message(`Comparison notes saved separately as local record ${result.id}. Initial labels remain unchanged.`);
            let next = detail.querySelector('#local-next-article');
            if (!next) {
                next = document.createElement('button'); next.type = 'button'; next.id = 'local-next-article'; next.className = 'submit-btn';
                next.textContent = 'Next unreviewed article';
                next.addEventListener('click', () => {
                    const pending = articles.find(item => !item.own_baseline_saved);
                    if (pending) openArticleDetailModal(pending);
                    else { close(); status.textContent = 'All articles in this queue have an initial draft for this local reviewer. Reload the queue as new AI pairs become available.'; }
                });
                event.target.after(next);
            }
        } catch (error) { if (stillCurrent(context)) message(error.message, true); }
        finally { if (button.isConnected) button.disabled = false; }
    }

    document.getElementById('local-reviewer-form').addEventListener('submit', async event => {
        event.preventDefault(); const button = event.target.querySelector('button'); button.disabled = true;
        const sequence = ++queueRequestNumber;
        close(); reviewer = null; articles = []; document.getElementById('local-queue').replaceChildren();
        try {
            const name = document.getElementById('local-reviewer').value.trim();
            if (name.length < 2) throw new Error('Enter your actual local reviewer name.');
            const result = await request('queue', { reviewer: name });
            if (sequence !== queueRequestNumber || name !== document.getElementById('local-reviewer').value.trim()) return;
            articles = result.articles; reviewer = name;
            document.getElementById('local-search-label').hidden = false; renderQueue();
        } catch (error) { if (sequence === queueRequestNumber) status.textContent = error.message; }
        finally { button.disabled = false; }
    });
    document.getElementById('local-reviewer').addEventListener('input', () => {
        if (reviewer && document.getElementById('local-reviewer').value.trim() !== reviewer) {
            ++queueRequestNumber; close(); reviewer = null; articles = [];
            document.getElementById('local-queue').replaceChildren(); status.textContent = 'Load the queue for the changed local reviewer name.';
        }
    });
    document.getElementById('local-search').addEventListener('input', renderQueue);
    document.querySelector('.close-article-detail-modal').addEventListener('click', close);
    modal.addEventListener('click', event => { if (event.target === modal) close(); });
    document.addEventListener('keydown', event => {
        if (modal.style.display !== 'block') return;
        if (event.key === 'Escape') { event.preventDefault(); close(); }
        if (event.key === 'Tab') {
            const nodes = [...modal.querySelectorAll('button, input, select, textarea, a, [tabindex="0"]')].filter(n => !n.disabled && n.offsetParent !== null);
            const first = nodes[0], last = nodes.at(-1);
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
    });
    return { enabled: true, open };
})();
