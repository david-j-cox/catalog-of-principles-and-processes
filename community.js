/* Same-origin community API. Authentication credentials never enter browser storage. */
window.CatalogCommunity = (() => {
    const state = { user: null, config: { mode: 'readonly', authEnabled: false, githubEnabled: false } };
    const details = new Map();
    const requestIds = new Map();
    let searchIndex;
    let codingOnly = false;
    let validationOnly = false;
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
                if (typeof value.error?.code === 'string') error.code = value.error.code;
                else if (typeof value.code === 'string') error.code = value.code;
                throw error;
            }
            return value;
        } catch (error) {
            if (error.name === 'AbortError') throw new Error(validationOnly ? 'The request timed out. Reload this article to check whether your review was saved before retrying.' : codingOnly ? 'The request timed out. Reload your assigned task to check saved assessments before retrying.' : 'The request timed out. Check My contributions before retrying.');
            throw error;
        } finally { clearTimeout(timer); }
    }

    async function initialize(options = {}) {
        codingOnly = options.codingOnly === true;
        validationOnly = options.validationOnly === true;
        // Remove credentials from the retired GitHub-token workflow, without reading them.
        try { localStorage.removeItem('github_token'); localStorage.removeItem('github_username'); localStorage.removeItem('behavioralData'); } catch (_) { /* Storage may be disabled. */ }
        const archive = new URL(location.href).searchParams.get('snapshot') === '1';
        if (archive) {
            state.config = { mode: 'readonly', authEnabled: false, githubEnabled: false };
            const notice = document.getElementById('catalog-runtime-notice');
            notice.hidden = false; notice.textContent = 'Archived snapshot. Live updates and contributions are disabled.';
        } else {
            const config = await request('/api/config');
            if (!['live', 'readonly'].includes(config?.mode) || typeof config.authEnabled !== 'boolean' || typeof config.githubEnabled !== 'boolean' || (config.mode === 'readonly' && config.authEnabled)
                || (Object.hasOwn(config, 'codingEnabled') && typeof config.codingEnabled !== 'boolean')
                || (Object.hasOwn(config, 'validationEnabled') && typeof config.validationEnabled !== 'boolean')
                || (Object.hasOwn(config, 'googleEnabled') && typeof config.googleEnabled !== 'boolean')) {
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

    async function codingRequest(path, options) {
        if (!codingOnly || !state.user || state.config.codingEnabled !== true) throw new Error('Assigned coding is not enabled for this session.');
        return request(`/api/coding/${path}`, options);
    }

    const codingBinding = task => ({ taskId: task.id, bindingKey: task.binding_key, articleVersion: task.article_version });
    async function codingSave(phase, task, assessment) {
        const payload = { ...codingBinding(task), assessment };
        const key = JSON.stringify({ phase, ...payload });
        if (!requestIds.has(key)) requestIds.set(key, crypto.randomUUID());
        return codingRequest(phase, { method: 'POST', body: JSON.stringify({ ...payload, requestId: requestIds.get(key) }) });
    }
    const coding = {
        tasks: cursor => codingRequest(`tasks?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`),
        task: id => codingRequest(`task?task_id=${encodeURIComponent(id)}`),
        baseline: (task, assessment) => codingSave('baseline', task, assessment),
        assisted: (task, assessment) => codingSave('assisted', task, assessment),
        reveal: task => codingRequest('reveal', { method: 'POST', body: JSON.stringify(codingBinding(task)) })
    };

    async function validationRequest(path, options) {
        if (!state.user || state.config.validationEnabled !== true) throw new Error('Article validation is not enabled for this session.');
        return request(`/api/validation/${path}`, options);
    }
    // Proposed vocabulary terms go to the operator for review; nothing is added to the list here.
    const terms = {
        propose(payload) {
            const key = JSON.stringify({ user: state.user?.id, termProposal: payload });
            if (!requestIds.has(key)) requestIds.set(key, crypto.randomUUID());
            return request('/api/terms/proposals', { method: 'POST', body: JSON.stringify({ ...payload, requestId: requestIds.get(key) }) });
        },
        dispute(payload) {
            const key = JSON.stringify({ user: state.user?.id, definitionDispute: payload });
            if (!requestIds.has(key)) requestIds.set(key, crypto.randomUUID());
            return request('/api/terms/disputes', { method: 'POST', body: JSON.stringify({ ...payload, requestId: requestIds.get(key) }) });
        },
        mine: () => request('/api/terms/proposals'),
        review: (status = 'pending') => request(`/api/terms/review?status=${encodeURIComponent(status)}`),
        decide: (id, decision, note) => request(`/api/terms/review/${encodeURIComponent(id)}/decision`, { method: 'POST', body: JSON.stringify({ decision, note }) }),
    };
    // Definitions from the literature: public once a moderator accepts them.
    const definitions = {
        accepted: () => request('/api/definitions/accepted'),
        lookup: ({ doi, isbn }) => request(`/api/citation?${doi ? `doi=${encodeURIComponent(doi)}` : `isbn=${encodeURIComponent(isbn)}`}`),
        contribute(payload) {
            const key = JSON.stringify({ user: state.user?.id, definition: payload });
            if (!requestIds.has(key)) requestIds.set(key, crypto.randomUUID());
            return request('/api/definitions', { method: 'POST', body: JSON.stringify({ ...payload, requestId: requestIds.get(key) }) });
        },
        mine: () => request('/api/definitions/mine'),
        review: (status = 'pending') => request(`/api/definitions/review?status=${encodeURIComponent(status)}`),
        decide: (id, decision, note) => request(`/api/definitions/review/${encodeURIComponent(id)}/decision`, { method: 'POST', body: JSON.stringify({ decision, note }) }),
    };
    // Live review map and AI label suggestions (live deployments only).
    const profiles = {
        mine: () => request('/api/profile/summary'),
        get: id => request(`/api/contributors/${encodeURIComponent(id)}`),
    };
    const reviewMap = part => request(`/api/review-map?part=${encodeURIComponent(part)}`);
    const articleAi = id => request(`/api/articles/${encodeURIComponent(id)}/ai`);
    // Signed-in people get the view that hides others' labels until they have reviewed the article.
    const articleReviews = id => request(`/api/articles/${encodeURIComponent(id)}/reviews${state.user ? '/mine' : ''}`);
    const capital = value => String(value || '').charAt(0).toUpperCase() + String(value || '').slice(1);
    const kindName = value => value === 'apparatus' ? 'Equipment or Apparatus' : capital(value);

    async function showTermReview(status = 'pending') {
        const userId = state.user?.id;
        if (!userId || !['moderator', 'admin'].includes(state.user.role)) return;
        const root = dialog('Term proposals', '<div class="term-review-content" aria-live="polite">Loading proposals…</div>');
        try {
            const result = await terms.review(status);
            if (!root.isConnected || state.user?.id !== userId) return;
            const tabs = ['pending', 'accepted', 'declined'].map(value => `<button type="button" data-term-status="${value}" ${value === status ? 'class="submit-btn" aria-pressed="true"' : 'aria-pressed="false"'}>${capital(value)}${value === 'pending' ? ` (${Number(result.pending_count) || 0})` : ''}</button>`).join('');
            root.querySelector('.term-review-content').innerHTML = `<p>New terms and definition changes from reviewers. Accepting records your decision only. It does not change the label list, the definitions or any saved review; apply accepted items in the next vocabulary revision.</p><div class="validation-actions">${tabs}</div>
                ${result.proposals.length ? result.proposals.map(item => `<article class="proposal-item">${item.proposal_type === 'definition_change' ? `<h3>Definition change: ${['process', 'principle', 'measure', 'phenomenon', 'model', 'apparatus'].includes(item.term) ? `the ${esc(kindName(item.term))} type` : `${esc(item.term)} <small>${esc(kindName(item.kind))}</small>`}</h3>
                <p><strong>Problem:</strong> ${esc(item.rationale)}</p>
                <p><strong>Suggested wording:</strong> ${item.definition ? esc(item.definition) : 'None given'}</p>` : `<h3>New term: ${esc(item.term)} <small>${esc(kindName(item.kind))}</small></h3>
                <p><strong>Definition:</strong> ${esc(item.definition)}</p>
                <p><strong>Closest existing terms:</strong> ${item.similar_terms?.length ? esc(item.similar_terms.join('; ')) : 'None given'}</p>
                <p><strong>Why it is different:</strong> ${esc(item.rationale)}</p>`}
                <p>From ${esc(item.proposer || 'a contributor')}${item.article_title ? ` while reviewing “${esc(item.article_title)}”` : ''} · ${esc(new Date(item.created_at).toLocaleDateString())}</p>
                ${item.status === 'pending' ? `<form class="community-form term-decision-form" data-id="${esc(item.id)}"><label>Note to the contributor (optional)<textarea name="note" maxlength="1000" rows="2"></textarea></label><div class="validation-actions"><button class="submit-btn" type="submit" value="accepted">Accept term</button><button type="submit" value="declined">Decline</button></div></form>` : `<p>${esc(capital(item.status))}${item.decision_note ? `: ${esc(item.decision_note)}` : ''}</p>`}
                </article>`).join('') : `<p>No ${esc(status)} proposals.</p>`}`;
            root.querySelectorAll('[data-term-status]').forEach(button => button.addEventListener('click', () => { root.close(); showTermReview(button.dataset.termStatus); }));
            root.querySelectorAll('.term-decision-form').forEach(form => form.addEventListener('submit', async event => {
                event.preventDefault();
                form.querySelectorAll('button').forEach(button => { button.disabled = true; });
                try {
                    if (state.user?.id !== userId) throw new Error('Your account changed. Reopen term proposals.');
                    await terms.decide(form.dataset.id, event.submitter?.value, new FormData(form).get('note').trim());
                    root.close(); showTermReview(status); document.dispatchEvent(new CustomEvent('catalog-terms-changed'));
                } catch (error) { errorMessage(root, error); form.querySelectorAll('button').forEach(button => { button.disabled = false; }); }
            }));
        } catch (error) { if (state.user?.id === userId) errorMessage(root, error); }
    }

    const validation = {
        next: () => validationRequest('next', { method: 'POST', body: '{}' }),
        task: id => validationRequest(`task?task_id=${encodeURIComponent(id)}`),
        stats: () => validationRequest('stats'),
        decision(task, values, decision = 'save') {
            const payload = { ...codingBinding(task), values, decision };
            const key = JSON.stringify({ user: state.user?.id, validationDecision: payload });
            if (!requestIds.has(key)) requestIds.set(key, crypto.randomUUID());
            return validationRequest('decision', { method: 'POST', body: JSON.stringify({ ...payload, requestId: requestIds.get(key) }) });
        },
        save(task, basePass, assessment) {
            const payload = { ...codingBinding(task), basePass, assessment };
            const key = JSON.stringify({ user: state.user?.id, validation: payload });
            if (!requestIds.has(key)) requestIds.set(key, crypto.randomUUID());
            return validationRequest('assessment', { method: 'POST', body: JSON.stringify({ ...payload, requestId: requestIds.get(key) }) });
        }
    };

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
        const google = state.config.googleEnabled === true && !codingOnly ? `<a class="submit-btn google-signin" href="/api/auth/google${validationOnly || new URL(location.href).searchParams.get('validate') === '1' ? '?next=validate' : ''}">Continue with Google</a><p class="signin-divider">or use your email</p>` : '';
        // Two ways to use an email address, shown one at a time: a password (default) or a one-time code.
        const root = dialog(codingOnly ? 'Sign in for assigned source review' : 'Create an account or sign in', `${google}<div class="signin-panel" data-panel="password"><form id="password-signin-form" class="community-form">
            <label>Email<input type="email" name="email" autocomplete="username" required maxlength="254"></label>
            <label>Password<input type="password" name="password" autocomplete="current-password" required minlength="8" maxlength="72"></label>
            <div class="validation-actions"><button class="submit-btn" type="submit" value="signin">Sign in</button><button type="submit" value="create">Create account</button></div>
            <p>New here? Enter your email, choose a password of at least 8 characters, then select Create account.</p></form>
            <p><button type="button" class="link-button" data-show-panel="code">Forgot your password, or don't have one? Get a sign-in code by email</button></p></div>
            <div class="signin-panel email-code-signin" data-panel="code" hidden>
            <form id="email-signin-form" class="community-form">
            <label>Email<input type="email" name="email" autocomplete="email" required maxlength="254"></label>
            <button class="submit-btn" type="submit">Email me a sign-in code</button></form>
            <form id="code-signin-form" class="community-form" hidden><label>Sign-in code<input name="token" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" required></label><button class="submit-btn" type="submit">Sign in</button></form>
            <p>We'll email you an 8-digit code. After signing in, you can set a password under My account.</p>
            <p><button type="button" class="link-button" data-show-panel="password">Sign in with a password instead</button></p></div>
            ${state.config.githubEnabled && !codingOnly && !validationOnly ? '<a class="auth-btn oauth-link" href="/api/auth/github">Continue with GitHub</a>' : ''}
            <p class="privacy-link"><a href="privacy.html" target="_blank" rel="noopener">Privacy and public contributions</a></p>`);
        root.querySelectorAll('[data-show-panel]').forEach(button => button.addEventListener('click', () => {
            const target = button.dataset.showPanel, from = root.querySelector('.signin-panel:not([hidden]) input[type=email]')?.value;
            root.querySelectorAll('.signin-panel').forEach(panel => { panel.hidden = panel.dataset.panel !== target; });
            const email = root.querySelector(`.signin-panel[data-panel="${target}"] input[type=email]`);
            if (email && from && !email.value) email.value = from;
            email?.focus();
        }));
        async function signedIn() {
            await refreshSession();
            if (!state.user) throw new Error('The sign-in could not be confirmed. Please try again.');
            root.close();
            if (!codingOnly && !state.user.displayName) showProfile();
            showSuccessMessage('Signed in.');
        }
        let email;
        root.querySelector('#password-signin-form').addEventListener('submit', async event => {
            event.preventDefault();
            const create = event.submitter?.value === 'create';
            const buttons = event.target.querySelectorAll('button'); buttons.forEach(button => { button.disabled = true; });
            const form = new FormData(event.target);
            try {
                const result = await request('/api/auth/password', { method: 'POST', body: JSON.stringify({ email: form.get('email').trim(), password: form.get('password'), create }) });
                if (result?.confirmationRequired) {
                    // The confirmation email carries an 8-digit code; ask for it here to finish creating the account.
                    email = form.get('email').trim();
                    root.querySelectorAll('.signin-panel').forEach(panel => { panel.hidden = panel.dataset.panel !== 'code'; });
                    root.querySelector('#email-signin-form [name="email"]').value = email;
                    root.querySelector('#email-signin-form button').textContent = 'Send another code';
                    root.querySelector('#code-signin-form').hidden = false;
                    root.querySelector('[name="token"]').focus();
                    root.querySelector('.form-message').textContent = `We emailed an 8-digit code to ${email}. Enter it to finish creating your account. If you don't see it, check your spam folder.`;
                    return;
                }
                await signedIn();
            } catch (error) { errorMessage(root, error); }
            finally { buttons.forEach(button => { button.disabled = false; }); }
        });
        root.querySelector('#email-signin-form').addEventListener('submit', async event => {
            event.preventDefault();
            const button = event.target.querySelector('button'); button.disabled = true;
            email = new FormData(event.target).get('email').trim();
            try {
                await request('/api/auth/email', { method: 'POST', body: JSON.stringify({ email }) });
                root.querySelector('#code-signin-form').hidden = false;
                root.querySelector('[name="token"]').focus();
                root.querySelector('.form-message').textContent = 'Check your email for the sign-in code. If you don\'t see it, check your spam folder.';
                button.textContent = 'Send another code';
            } catch (error) { errorMessage(root, error); }
            finally { button.disabled = false; }
        });
        root.querySelector('#code-signin-form').addEventListener('submit', async event => {
            event.preventDefault();
            const button = event.target.querySelector('button'); button.disabled = true;
            try {
                await request('/api/auth/verify', { method: 'POST', body: JSON.stringify({ email, token: new FormData(event.target).get('token').trim() }) });
                await signedIn();
            } catch (error) { errorMessage(root, error); }
            finally { button.disabled = false; }
        });
    }

    function renderAccount() {
        const button = document.getElementById('account-button');
        if (!button) return;
        button.textContent = state.user ? state.user.displayName || 'My account' : state.config.authEnabled ? 'Create account / Sign in' : 'Read-only release';
        button.disabled = !state.config.authEnabled;
        document.getElementById('activity-button').hidden = codingOnly || validationOnly || !state.user;
        document.getElementById('moderation-button').hidden = codingOnly || validationOnly || !['moderator', 'admin'].includes(state.user?.role);
        document.getElementById('signout-button').hidden = !state.user;
        const validationLink = document.getElementById('validation-mode-link');
        if (validationLink) validationLink.hidden = codingOnly || validationOnly;
        const validateTab = document.querySelector('.nav-btn[data-view="validate"]');
        if (validateTab) validateTab.hidden = codingOnly || validationOnly || state.config.validationEnabled !== true;
    }

    function bindAccount() {
        document.getElementById('account-button').addEventListener('click', () => state.user ? showProfile() : showAuth());
        document.querySelectorAll('.volunteer-moderator').forEach(button => button.addEventListener('click', volunteer));
        document.getElementById('activity-button').addEventListener('click', () => { if (!codingOnly && !validationOnly) showActivity(false); });
        document.getElementById('moderation-button').addEventListener('click', () => { if (!codingOnly && !validationOnly) showActivity(true); });
        document.getElementById('signout-button').addEventListener('click', async () => {
            try {
                await request('/api/auth/logout', { method: 'POST', body: '{}' });
                state.user = null; renderAccount();
                document.getElementById('community-dialog')?.close();
                document.dispatchEvent(new CustomEvent('catalog-session'));
            } catch (error) { showErrorMessage(error.message); }
        });
    }

    // Contributor profile summary (own or public). Counts only; no article-level detail.
    function profileSummary(data, own) {
        const n = value => (Number(value) || 0).toLocaleString();
        const reviews = data.reviews || {}, accepted = data.accepted || {};
        const acceptedTotal = (Number(accepted.corrections) || 0) + (Number(accepted.terms) || 0) + (Number(accepted.definitions) || 0);
        const since = data.first_review ? new Date(`${data.first_review}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
        const list = (title, items) => `<div class="profile-terms"><h4>${title}</h4>${items?.length ? `<ol>${items.map(item => `<li><span>${esc(item.term)}</span><span class="profile-count">${n(item.count)}</span></li>`).join('')}</ol>` : '<p class="profile-empty">None yet</p>'}</div>`;
        const empty = !Number(reviews.completed) && !acceptedTotal;
        return `<section class="contributor-profile" aria-label="Contributions">
            ${own ? '<h3>Your contributions</h3>' : ''}
            ${since ? `<p class="profile-since">Reviewing since ${esc(since)}</p>` : ''}
            <div class="profile-stats">
              <div><strong>${n(reviews.completed)}</strong><span>Articles reviewed</span></div>
              <div><strong>${n(data.research_grade)}</strong><span>Research Grade articles</span></div>
              <div><strong>${n(acceptedTotal)}</strong><span>Accepted additions</span></div>
            </div>
            <p class="profile-breakdown">${n(reviews.confirmed)} confirmed the AI labels · ${n(reviews.changed)} changed them · ${n(reviews.insufficient)} could not be assessed</p>
            ${empty ? `<p class="profile-empty">${own ? 'Review an article to start your profile.' : 'No saved reviews yet.'}</p>` : `<div class="profile-term-lists">${list('Processes reviewed most', data.top_processes)}${list('Principles reviewed most', data.top_principles)}</div>`}
            ${acceptedTotal ? `<p class="profile-breakdown">Accepted: ${n(accepted.corrections)} catalog corrections · ${n(accepted.terms)} terms · ${n(accepted.definitions)} definitions</p>` : ''}
            <p class="profile-note">Research Grade: two or more people saved the same labels for an article. Counts include only articles where this person's labels matched.</p>
          </section>`;
    }

    async function showContributor(id, name) {
        const root = dialog(name || 'Contributor', '<div class="contributor-profile-slot" aria-live="polite">Loading profile…</div>');
        try {
            const data = await profiles.get(id);
            if (root.isConnected) root.querySelector('.contributor-profile-slot').innerHTML = profileSummary(data, false);
        } catch (error) { if (root.isConnected) root.querySelector('.contributor-profile-slot').textContent = error.message; }
    }

    function showProfile() {
        const userId = state.user?.id;
        if (!userId) return;
        const root = dialog('My account', `${state.config.validationEnabled === true ? '<div class="account-validation-credit" role="status">Loading your contributions…</div><p><a href="?validate=1">Continue validating articles</a></p><h3 class="account-settings-heading">Account settings</h3>' : ''}<form class="community-form"><p>${esc(state.user.email)}</p>
            <label>Display name · optional unless you want public credit<input name="displayName" value="${esc(state.user.displayName || '')}" minlength="2" maxlength="80" ${state.user.publicCredit ? 'required' : ''}></label>
            <label class="checkbox-label"><input name="publicCredit" type="checkbox" ${state.user.publicCredit ? 'checked' : ''}>Show my name on public contribution records</label>
            <p>Your completed reviews stay credited to your account. Public attribution is optional; you can change this preference later.</p>
            <button class="submit-btn" type="submit">Save preferences</button></form>
            <form id="set-password-form" class="community-form"><label>New password<input type="password" name="password" autocomplete="new-password" required minlength="8" maxlength="72"></label><button type="submit">Set password</button></form>
            ${['moderator', 'admin'].includes(state.user.role) ? '<p><button type="button" id="term-review-action">Review term proposals</button></p>' : ''}
            <section class="my-term-proposals" hidden><h3>Your term proposals</h3><ul></ul></section>
            <p><button type="button" id="moderator-account-action">${state.user.role === 'admin' ? 'Manage moderators' : 'Moderator application'}</button></p>`);
        root.querySelector('#term-review-action')?.addEventListener('click', () => { root.close(); showTermReview(); });
        terms.mine().then(items => {
            if (!root.isConnected || state.user?.id !== userId || !Array.isArray(items) || !items.length) return;
            const section = root.querySelector('.my-term-proposals');
            section.querySelector('ul').innerHTML = items.map(item => `<li>${item.proposal_type === 'definition_change' ? 'Definition change for ' : ''}${esc(item.term)}: ${esc(capital(item.status))}${item.decision_note ? ` (${esc(item.decision_note)})` : ''}</li>`).join('');
            section.hidden = false;
        }).catch(() => {});
        root.querySelector('#moderator-account-action').addEventListener('click', () => {
            if (state.user?.id !== userId) return;
            if (state.user.role === 'admin') showModeratorManagement(); else showModeratorApplication();
        });
        if (state.config.validationEnabled === true) profiles.mine().then(data => {
            if (root.isConnected && state.user?.id === userId) root.querySelector('.account-validation-credit').innerHTML = profileSummary(data, true)
                + (data.public_id ? '<p class="profile-note">Your profile is public on the Contributors page because you chose public credit.</p>' : '<p class="profile-note">Only you can see this. Turn on public credit to show it on the Contributors page.</p>');
        }).catch(() => { if (root.isConnected && state.user?.id === userId) root.querySelector('.account-validation-credit').textContent = 'Your contributions could not be loaded. Reload your account to try again.'; });
        root.querySelector('#set-password-form').addEventListener('submit', async event => {
            event.preventDefault();
            const button = event.target.querySelector('button'); button.disabled = true;
            try {
                if (state.user?.id !== userId) throw new Error('Your account changed. Reopen My account before saving.');
                await request('/api/auth/password/set', { method: 'POST', body: JSON.stringify({ password: new FormData(event.target).get('password') }) });
                event.target.reset(); root.querySelector('.form-message').textContent = 'Password saved. Next time, sign in with your email and password.';
            } catch (error) { errorMessage(root, error); }
            finally { button.disabled = false; }
        });
        root.querySelector('[name="publicCredit"]').addEventListener('change', event => {
            root.querySelector('[name="displayName"]').required = event.target.checked;
        });
        root.querySelector('form').addEventListener('submit', async event => {
            event.preventDefault();
            const form = new FormData(event.target);
            const button = event.target.querySelector('button'); button.disabled = true;
            try {
                if (state.user?.id !== userId) throw new Error('Your account changed. Reopen account preferences before saving.');
                await request('/api/profile', { method: 'PATCH', body: JSON.stringify({ displayName: form.get('displayName').trim(), publicCredit: form.has('publicCredit') }) });
                await refreshSession(); root.close(); showSuccessMessage('Account preferences saved.');
            } catch (error) { errorMessage(root, error); }
            finally { button.disabled = false; }
        });
    }

    // Public entry point for the moderator application (Contributors and About pages).
    function volunteer() {
        if (!state.config?.authEnabled) { showErrorMessage('Accounts are not available on this copy of the catalog. Visit catalog-of-behavioral-principles-and-processes.org to volunteer.'); return; }
        if (!state.user) { showAuth(); return; }
        if (state.user.role === 'admin') showModeratorManagement(); else showModeratorApplication();
    }

    async function showModeratorApplication() {
        const userId = state.user?.id;
        if (!userId) return;
        const root = dialog('Apply to be a moderator', '<div class="moderator-content" aria-live="polite">Loading your application…</div>');
        try {
            const application = await request('/api/moderators/application');
            if (!root.isConnected || state.user?.id !== userId) return;
            const content = root.querySelector('.moderator-content');
            if (application) {
                content.innerHTML = `<p>Application status: <strong>${esc(application.status)}</strong></p><p>${esc(application.statement)}</p>
                    ${application.decision_note ? `<p>Operator's response: ${esc(application.decision_note)}</p>` : ''}
                    ${application.status === 'approved' ? `<p>Moderator access: ${application.active ? 'active' : 'removed'}</p>` : ''}
                    <p>For reconsideration, contact <a href="mailto:contact@bpcatalog.org">contact@bpcatalog.org</a>.</p>`;
                return;
            }
            if (state.user.role === 'moderator') { content.textContent = 'You already have moderator access.'; return; }
            content.innerHTML = `<p>Moderators assess source evidence and proposed catalog changes. David J. Cox reviews applications and appoints moderators. Applying does not grant access.</p>
                <form class="community-form" id="moderator-application-form"><label>Relevant experience and why you want to help<textarea name="statement" minlength="30" maxlength="3000" required rows="6"></textarea></label>
                <p>Your application is private to you and the operator. Do not include sensitive personal information.</p><button class="submit-btn" type="submit">Submit application</button></form>`;
            const requestId = crypto.randomUUID();
            content.querySelector('form').addEventListener('submit', async event => {
                event.preventDefault(); const button = event.target.querySelector('button'); button.disabled = true;
                try {
                    if (state.user?.id !== userId) throw new Error('Your account changed. Reopen your application.');
                    await request('/api/moderators/application', { method: 'POST', body: JSON.stringify({ statement: new FormData(event.target).get('statement').trim(), requestId }) });
                    if (state.user?.id === userId) { root.close(); showModeratorApplication(); }
                } catch (error) { errorMessage(root, error); }
                finally { button.disabled = false; }
            });
        } catch (error) { if (state.user?.id === userId) errorMessage(root, error); }
    }

    async function showModeratorManagement(after = null) {
        const userId = state.user?.id;
        if (!userId || state.user.role !== 'admin') return;
        const root = dialog('Manage moderators', '<div class="moderator-content" aria-live="polite">Loading applications…</div>');
        try {
            const result = await request('/api/moderators/applications' + (after ? `?after=${encodeURIComponent(after)}` : ''));
            if (!root.isConnected || state.user?.id !== userId || state.user.role !== 'admin') return;
            const content = root.querySelector('.moderator-content');
            content.innerHTML = `<p>Only you can appoint or remove moderators. Appointed moderators cannot appoint others or approve their own catalog contributions.</p>
                ${result.applications.length ? result.applications.map(application => `<article class="proposal-item"><h3>${esc(application.display_name || 'Contributor')}</h3>
                <p>${esc(application.statement)}</p><p>Status: ${esc(application.status)}${application.status === 'approved' ? application.active ? ' · active' : ' · access removed' : ''}</p>
                ${application.decision_note ? `<p>Decision: ${esc(application.decision_note)}</p>` : ''}
                ${application.status === 'pending' || application.active ? `<form class="community-form moderator-decision-form" data-id="${esc(application.id)}"><label>Reason<textarea name="note" minlength="10" maxlength="1000" required rows="3"></textarea></label>
                ${application.status === 'pending' ? '<button type="submit" name="decision" value="approved">Appoint moderator</button><button type="submit" name="decision" value="declined">Decline application</button>' : '<button type="submit" name="decision" value="revoke">Remove moderator access</button>'}</form>` : ''}</article>`).join('') : '<p>No applications yet.</p>'}
                ${result.next_cursor ? '<button type="button" id="more-moderator-applications">Next applications</button>' : ''}
                ${after ? '<button type="button" id="first-moderator-applications">Back to first applications</button>' : ''}`;
            content.querySelector('#more-moderator-applications')?.addEventListener('click', () => showModeratorManagement(result.next_cursor));
            content.querySelector('#first-moderator-applications')?.addEventListener('click', () => showModeratorManagement());
            content.querySelectorAll('.moderator-decision-form').forEach(form => form.addEventListener('submit', async event => {
                event.preventDefault();
                const decision = event.submitter?.value;
                form.querySelectorAll('button').forEach(button => { button.disabled = true; });
                try {
                    if (state.user?.id !== userId || state.user.role !== 'admin') throw new Error('Your account changed. Reopen moderator management.');
                    const body = { note: new FormData(form).get('note').trim(), ...(decision === 'revoke' ? {} : { decision }) };
                    await request(`/api/moderators/applications/${encodeURIComponent(form.dataset.id)}/${decision === 'revoke' ? 'revoke' : 'decision'}`, { method: 'POST', body: JSON.stringify(body) });
                    if (state.user?.id === userId) { root.close(); showModeratorManagement(after); }
                } catch (error) { errorMessage(root, error); }
                finally { form.querySelectorAll('button').forEach(button => { button.disabled = false; }); }
            }));
        } catch (error) { if (state.user?.id === userId) errorMessage(root, error); }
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
        if (!legacy && !reviews.length && !record.revisions?.length) return '';
        return `<section class="article-review-history"><h4>Catalog record history</h4>
            ${legacy ? `<p>${legacy} historical review marker${legacy === 1 ? '' : 's'} retained. These are not counted as authenticated reviews of this version.</p>` : ''}
            ${reviews.length ? reviews.map(review => `<div class="review-event"><strong>${esc(review.display_name || 'Community member')}</strong> · ${esc(review.outcome)} · Version ${esc(review.version ?? review.article_version)}${(review.version ?? review.article_version) === record._version ? ' (current)' : ' (historical)'}
                <p>${esc(review.evidence?.rationale || '')}</p><p>${esc(review.evidence?.basis || '')} · ${esc(review.evidence?.locator || '')}</p>${safeURL(review.evidence?.source_url) ? `<a href="${esc(review.evidence.source_url)}" target="_blank" rel="noopener">Review source</a>` : ''}</div>`).join('') : ''}
            ${record.revisions?.length ? `<details><summary>Revision history</summary>${record.revisions.map(revision => `<details class="revision-event"><summary>Version ${esc(revision.version)} · ${esc(revision.kind || '')} · ${esc(revision.created_at || '')}${revision.display_name ? ' · ' + esc(revision.display_name) : ''}</summary><dl class="proposal-diff">${Object.entries(revision.data || {}).map(([key, value]) => `<dt>${esc(key)}</dt><dd>${esc(formatValue(value))}</dd>`).join('')}</dl></details>`).join('')}</details>` : ''}
        </section>`;
    }

    async function contributors() {
        const container = document.getElementById('leaderboard-container');
        container.textContent = 'Loading contributor records...';
        try {
            const rows = state.config.mode === 'live' ? await request('/api/contributors') : [];
            const hasValidation = rows.some(row => Object.hasOwn(row, 'validations'));
            container.innerHTML = rows.length ? `${hasValidation ? '<p>AI-assisted review credit counts completed reviews. Approved catalog changes are listed separately.</p>' : ''}<div class="table-container"><table class="leaderboard-table"><thead><tr><th>Contributor</th><th>Accepted corrections</th><th>Accepted reviews</th><th>Accepted submissions</th>${hasValidation ? '<th>AI-assisted reviews</th>' : ''}</tr></thead><tbody>${rows.map(row => `<tr><td>${row.id ? `<button type="button" class="link-button contributor-link" data-id="${esc(row.id)}">${esc(row.display_name)}</button>` : esc(row.display_name)}</td><td>${Number(row.corrections) || 0}</td><td>${Number(row.reviews) || 0}</td><td>${Number(row.submissions) || 0}</td>${hasValidation ? `<td>${Number(row.validations) || 0}</td>` : ''}</tr>`).join('')}</tbody></table></div>` : '<p>No opted-in community contribution credits yet. Historical credit remains attached to the source records.</p>';
            container.querySelectorAll('.contributor-link').forEach(button => button.addEventListener('click', () => showContributor(button.dataset.id, button.textContent)));
        } catch (error) { container.textContent = error.message; }
    }

    return { get user() { return state.user; }, get config() { return state.config; }, initialize, refreshSession,
        index, article, search, evidenceFields, evidence, propose, showAuth, showActivity, showContributor, volunteer, history, contributors, coding, validation, terms, definitions, showTermReview, reviewMap, articleAi, articleReviews,
        clearCache() { details.clear(); searchIndex = undefined; } };
})();
