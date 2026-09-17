/* Same-origin community API. Authentication credentials never enter browser storage. */
window.CatalogCommunity = (() => {
    const state = { user: null, config: { mode: 'readonly', authEnabled: false, githubEnabled: false } };
    const details = new Map();
    const requestIds = new Map();
    let searchIndex;
    const esc = value => escapeHtml(value);
    const safeURL = value => /^https?:\/\//i.test(value || '') ? value : '';

    async function request(path, options = {}) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 30000);
        try {
            const response = await fetch(path, {
                ...options, credentials: 'same-origin', signal: controller.signal,
                headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers }
            });
            if (!(response.headers.get('content-type') || '').includes('application/json')) {
                throw new Error('The catalog service is unavailable. Please try again.');
            }
            const value = await response.json();
            if (!response.ok) {
                const error = new Error(typeof value.error === 'string' ? value.error : value.error?.message || value.message || 'The request could not be completed.');
                error.status = response.status;
                throw error;
            }
            return value;
        } catch (error) {
            if (error.name === 'AbortError') throw new Error('The request timed out. Check My contributions before retrying.');
            throw error;
        } finally { clearTimeout(timer); }
    }

    async function initialize() {
        // Remove credentials from the retired GitHub-token workflow, without reading them.
        try { localStorage.removeItem('github_token'); localStorage.removeItem('github_username'); localStorage.removeItem('behavioralData'); } catch (_) { /* Storage may be disabled. */ }
        const archive = new URL(location.href).searchParams.get('snapshot') === '1';
        if (archive) {
            state.config = { mode: 'readonly', authEnabled: false, githubEnabled: false };
            const notice = document.getElementById('catalog-runtime-notice');
            notice.hidden = false; notice.textContent = 'Archived snapshot. Live updates and contributions are disabled.';
        } else {
            const config = await request('/api/config');
            if (!['live', 'readonly'].includes(config?.mode) || typeof config.authEnabled !== 'boolean' || typeof config.githubEnabled !== 'boolean' || (config.mode === 'readonly' && config.authEnabled)) {
                throw new Error('The catalog service returned an invalid configuration.');
            }
            state.config = config;
        }
        if (state.config.authEnabled) await refreshSession();
        bindAccount();
        renderAccount();
    }

    async function refreshSession() {
        try { state.user = (await request('/api/session')).user; }
        catch (_) { state.user = null; }
        renderAccount();
        document.dispatchEvent(new CustomEvent('catalog-session'));
    }

    async function index() {
        const value = await request(state.config.mode === 'live' ? '/api/catalog' : 'catalog-index.json');
        if (!Array.isArray(value)) throw new Error('The catalog index is invalid.');
        return value;
    }

    async function article(summary, fresh = false) {
        const id = typeof summary === 'string' ? summary : summary.id;
        const cached = details.get(id);
        if (!fresh && cached && (typeof summary === 'string' || cached._version === summary._version)) return structuredClone(cached);
        const value = await request(state.config.mode === 'live' ? `/api/articles/${encodeURIComponent(id)}` : `articles/${encodeURIComponent(id)}.json`);
        if (!value || value.id !== id) throw new Error('The article could not be found.');
        value._detailLoaded = true;
        details.set(id, value);
        return structuredClone(value);
    }

    async function search(query) {
        if (state.config.mode === 'live') return new Set(await request(`/api/search?q=${encodeURIComponent(query)}`));
        if (!searchIndex) searchIndex = await request('catalog-search.json');
        return new Set(searchIndex.filter(row => row.text.includes(query.toLowerCase())).map(row => row.id));
    }

    function evidenceFields(prefix, sourceURL = '') {
        return `<fieldset class="evidence-fields"><legend>Evidence for this contribution</legend>
            <label>Source examined<select id="${prefix}-basis" required>
                <option value="">Select evidence basis</option><option value="full_text">Full text</option>
                <option value="abstract">Abstract only</option><option value="metadata">Citation metadata only</option>
                <option value="not_accessed">Source unavailable</option></select></label>
            <label>Source URL<input id="${prefix}-source" type="url" maxlength="2048" required value="${esc(safeURL(sourceURL))}"></label>
            <label>Pages, section, or figure<input id="${prefix}-locator" maxlength="1000"></label>
            <label>Reasoning and remaining uncertainty<textarea id="${prefix}-rationale" rows="3" minlength="20" maxlength="10000" required></textarea></label>
        </fieldset>`;
    }

    function evidence(prefix) {
        const get = key => document.getElementById(`${prefix}-${key}`).value.trim();
        const value = { basis: get('basis'), locator: get('locator'), source_url: get('source'), rationale: get('rationale') };
        if (!safeURL(value.source_url)) throw new Error('Add an http(s) URL identifying the source article.');
        if (value.rationale.length < 20) throw new Error('Please explain the evidence and reasoning in at least 20 characters.');
        if (value.basis === 'full_text' && !value.locator) throw new Error('Add the pages, section, or figure you examined.');
        return value;
    }

    async function propose(payload) {
        if (!state.user) throw new Error('Sign in before contributing.');
        const key = JSON.stringify(payload);
        if (!requestIds.has(key)) requestIds.set(key, crypto.randomUUID());
        const receipt = await request('/api/proposals', { method: 'POST', body: JSON.stringify({ ...payload, requestId: requestIds.get(key) }) });
        showToast(`Contribution ${receipt.id.slice(0, 8)} received. Status: ${receipt.status}.`, 'success', 7000);
        const link = document.getElementById('activity-button');
        if (link) link.hidden = false;
        return receipt;
    }

    function dialog(title, content) {
        document.getElementById('community-dialog')?.remove();
        const element = document.createElement('dialog');
        element.id = 'community-dialog';
        element.className = 'community-dialog';
        element.setAttribute('aria-labelledby', 'community-dialog-title');
        element.innerHTML = `<div class="community-dialog-header"><h2 id="community-dialog-title">${esc(title)}</h2><button type="button" class="dialog-close" aria-label="Close">\u00d7</button></div>${content}<p class="form-message" role="status" aria-live="polite"></p>`;
        document.body.appendChild(element);
        element.querySelector('.dialog-close').addEventListener('click', () => element.close());
        element.addEventListener('close', () => element.remove());
        element.showModal();
        return element;
    }

    function errorMessage(root, error) {
        root.querySelector('.form-message').textContent = error.message;
    }

    function showAuth() {
        if (!state.config.authEnabled) {
            showErrorMessage('This deployment is read-only. Account access has not been configured.');
            return;
        }
        const root = dialog('Sign in to contribute', `<form id="email-signin-form" class="community-form">
            <label>Email<input type="email" name="email" autocomplete="email" required maxlength="254"></label>
            <button class="submit-btn" type="submit">Email a sign-in code</button></form>
            <form id="code-signin-form" class="community-form" hidden><label>Sign-in code<input name="token" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" required></label><button class="submit-btn" type="submit">Sign in</button></form>
            ${state.config.githubEnabled ? '<a class="auth-btn oauth-link" href="/api/auth/github">Continue with GitHub</a>' : ''}
            <p class="privacy-link"><a href="privacy.html" target="_blank" rel="noopener">Privacy and public contributions</a></p>`);
        let email;
        root.querySelector('#email-signin-form').addEventListener('submit', async event => {
            event.preventDefault();
            const button = event.target.querySelector('button'); button.disabled = true;
            email = new FormData(event.target).get('email').trim();
            try {
                await request('/api/auth/email', { method: 'POST', body: JSON.stringify({ email }) });
                root.querySelector('#code-signin-form').hidden = false;
                root.querySelector('[name="token"]').focus();
                root.querySelector('.form-message').textContent = 'Check your email for the sign-in code.';
                button.textContent = 'Send another code';
            } catch (error) { errorMessage(root, error); }
            finally { button.disabled = false; }
        });
        root.querySelector('#code-signin-form').addEventListener('submit', async event => {
            event.preventDefault();
            const button = event.target.querySelector('button'); button.disabled = true;
            try {
                await request('/api/auth/verify', { method: 'POST', body: JSON.stringify({ email, token: new FormData(event.target).get('token').trim() }) });
                await refreshSession();
                if (!state.user) throw new Error('The sign-in could not be confirmed. Please try again.');
                root.close();
                showSuccessMessage('Signed in. Your contributions will be submitted for review.');
            } catch (error) { errorMessage(root, error); }
            finally { button.disabled = false; }
        });
    }

    function renderAccount() {
        const button = document.getElementById('account-button');
        if (!button) return;
        button.textContent = state.user ? state.user.displayName || 'My account' : state.config.authEnabled ? 'Sign in' : 'Read-only release';
        button.disabled = !state.config.authEnabled;
        document.getElementById('activity-button').hidden = !state.user;
        document.getElementById('moderation-button').hidden = state.user?.role !== 'moderator';
        document.getElementById('signout-button').hidden = !state.user;
    }

    function bindAccount() {
        document.getElementById('account-button').addEventListener('click', () => state.user ? showProfile() : showAuth());
        document.getElementById('activity-button').addEventListener('click', () => showActivity(false));
        document.getElementById('moderation-button').addEventListener('click', () => showActivity(true));
        document.getElementById('signout-button').addEventListener('click', async () => {
            try {
                await request('/api/auth/logout', { method: 'POST', body: '{}' });
                state.user = null; renderAccount();
                document.getElementById('community-dialog')?.close();
                document.dispatchEvent(new CustomEvent('catalog-session'));
            } catch (error) { showErrorMessage(error.message); }
        });
    }

    function showProfile() {
        const root = dialog('My account', `<form class="community-form"><p>${esc(state.user.email)}</p>
            <label>Display name<input name="displayName" value="${esc(state.user.displayName || '')}" minlength="2" maxlength="80" required></label>
            <label class="checkbox-label"><input name="publicCredit" type="checkbox" ${state.user.publicCredit ? 'checked' : ''}>Show my name on public contribution records</label>
            <button class="submit-btn" type="submit">Save preferences</button></form>`);
        root.querySelector('form').addEventListener('submit', async event => {
            event.preventDefault();
            const form = new FormData(event.target);
            const button = event.target.querySelector('button'); button.disabled = true;
            try {
                await request('/api/profile', { method: 'PATCH', body: JSON.stringify({ displayName: form.get('displayName').trim(), publicCredit: form.has('publicCredit') }) });
                await refreshSession(); root.close(); showSuccessMessage('Account preferences saved.');
            } catch (error) { errorMessage(root, error); }
            finally { button.disabled = false; }
        });
    }

    async function showActivity(moderation) {
        const root = dialog(moderation ? 'Moderation queue' : 'My contributions', '<div class="proposal-list" aria-live="polite">Loading contributions...</div>');
        try {
            const rows = await request(moderation ? '/api/moderation' : '/api/proposals');
            if (!root.isConnected) return;
            const list = root.querySelector('.proposal-list');
            list.innerHTML = rows.length ? rows.map(row => `<article class="proposal-item" data-id="${esc(row.id)}">
                <h3>${esc(row.title || row.article_title || row.patch?.title || 'Article contribution')}</h3>
                <p class="proposal-meta">${esc(row.kind)} · ${esc(row.status)} · Version ${esc(row.base_version ?? 'new')} · ${esc(row.id.slice(0, 8))}</p>
                ${row.current_version && row.base_version !== row.current_version ? `<p class="form-message">This proposal concerns an older version. Current version: ${esc(row.current_version)}.</p>` : ''}
                ${row.outcome ? `<p>Review: ${esc(row.outcome)}</p>` : ''}
                <p>${esc(row.evidence?.rationale || '')}</p>
                <p>${esc(row.evidence?.basis || '')} · ${esc(row.evidence?.locator || '')}</p>
                ${safeURL(row.evidence?.source_url) ? `<p><a href="${esc(row.evidence.source_url)}" target="_blank" rel="noopener">Evidence source</a></p>` : ''}
                ${Object.keys(row.patch || {}).length ? `<dl class="proposal-diff">${Object.entries(row.patch).map(([key, value]) => `<dt>${esc(key)}</dt><dd>${row.base_data ? `<div class="prior-value"><strong>Before:</strong> ${esc(formatValue(row.base_data[key]))}</div>` : ''}<div><strong>Proposed:</strong> ${esc(formatValue(value))}</div></dd>`).join('')}</dl>` : ''}
                ${row.decision_note || row.moderator_note ? `<p>Decision: ${esc(row.decision_note || row.moderator_note)}</p>` : ''}
                ${moderation && row.can_decide === false ? '<p>A different moderator must decide your contribution.</p>' : moderation ? `<form class="decision-form"><label>Decision rationale<textarea name="note" minlength="10" maxlength="4000" required rows="2"></textarea></label><div class="article-detail-form-actions"><button class="submit-btn" value="accept" type="submit" ${row.current_version && row.base_version !== row.current_version ? 'disabled' : ''}>Accept</button><button value="reject" type="submit">Reject</button></div></form>` : ''}
            </article>`).join('') : '<p>No contributions in this queue.</p>';
            list.querySelectorAll('.decision-form').forEach(form => form.addEventListener('submit', async event => {
                event.preventDefault();
                const id = form.closest('[data-id]').dataset.id;
                const decision = event.submitter.value;
                form.querySelectorAll('button').forEach(button => { button.disabled = true; });
                try {
                    await request(`/api/proposals/${id}/decision`, { method: 'POST', body: JSON.stringify({ decision, note: new FormData(form).get('note') }) });
                    details.clear();
                    document.dispatchEvent(new CustomEvent('catalog-change'));
                    root.close(); await showActivity(true);
                } catch (error) { errorMessage(root, error); }
                finally { form.querySelectorAll('button').forEach(button => { button.disabled = false; }); }
            }));
        } catch (error) { errorMessage(root, error); root.querySelector('.proposal-list').textContent = ''; }
    }

    function formatValue(value) {
        return value == null || value === '' ? 'Not recorded' : Array.isArray(value) ? value.join('; ') : typeof value === 'object' ? JSON.stringify(value) : String(value);
    }

    function history(record) {
        const reviews = record.reviews || [];
        const legacy = Number(record.legacy_review_count || 0);
        return `<section class="article-review-history"><h4>Review record</h4>
            ${legacy ? `<p>${legacy} historical review marker${legacy === 1 ? '' : 's'} retained. These are not counted as authenticated reviews of this version.</p>` : ''}
            ${reviews.length ? reviews.map(review => `<div class="review-event"><strong>${esc(review.display_name || 'Community member')}</strong> · ${esc(review.outcome)} · Version ${esc(review.version ?? review.article_version)}${(review.version ?? review.article_version) === record._version ? ' (current)' : ' (historical)'}
                <p>${esc(review.evidence?.rationale || '')}</p><p>${esc(review.evidence?.basis || '')} · ${esc(review.evidence?.locator || '')}</p>${safeURL(review.evidence?.source_url) ? `<a href="${esc(review.evidence.source_url)}" target="_blank" rel="noopener">Review source</a>` : ''}</div>`).join('') : '<p>No source-based community reviews recorded yet.</p>'}
            ${record.revisions?.length ? `<details><summary>Revision history</summary>${record.revisions.map(revision => `<details class="revision-event"><summary>Version ${esc(revision.version)} · ${esc(revision.kind || '')} · ${esc(revision.created_at || '')}${revision.display_name ? ' · ' + esc(revision.display_name) : ''}</summary><dl class="proposal-diff">${Object.entries(revision.data || {}).map(([key, value]) => `<dt>${esc(key)}</dt><dd>${esc(formatValue(value))}</dd>`).join('')}</dl></details>`).join('')}</details>` : ''}
        </section>`;
    }

    async function contributors() {
        const container = document.getElementById('leaderboard-container');
        container.textContent = 'Loading contributor records...';
        try {
            const rows = state.config.mode === 'live' ? await request('/api/contributors') : [];
            container.innerHTML = rows.length ? `<div class="table-container"><table class="leaderboard-table"><thead><tr><th>Contributor</th><th>Accepted corrections</th><th>Accepted reviews</th><th>Accepted submissions</th></tr></thead><tbody>${rows.map(row => `<tr><td>${esc(row.display_name)}</td><td>${Number(row.corrections) || 0}</td><td>${Number(row.reviews) || 0}</td><td>${Number(row.submissions) || 0}</td></tr>`).join('')}</tbody></table></div>` : '<p>No opted-in, accepted community contributions yet. Historical credit remains attached to the source records.</p>';
        } catch (error) { container.textContent = error.message; }
    }

    return { get user() { return state.user; }, get config() { return state.config; }, initialize, refreshSession,
        index, article, search, evidenceFields, evidence, propose, showAuth, showActivity, history, contributors,
        clearCache() { details.clear(); searchIndex = undefined; } };
})();
