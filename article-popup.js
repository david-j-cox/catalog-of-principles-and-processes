let articleOpenRequest = 0;

function initializeArticleLabelPicker(container, id, vocabularyId) {
    const stored = container.querySelector(`#detail-${id}`);
    const picker = container.querySelector(`[data-label-picker="${id}"]`);
    const input = picker.querySelector('.article-label-entry input');
    const chips = picker.querySelector('.article-label-chips');
    let values = [].concat(parseProcessInput(stored.value) || []).filter(Boolean);
    const render = () => {
        chips.replaceChildren();
        for (const value of values) {
            const button = document.createElement('button');
            button.type = 'button'; button.className = 'article-label-chip';
            button.textContent = `${value} ×`;
            button.setAttribute('aria-label', `Remove ${value}`);
            button.addEventListener('click', () => {
                values = values.filter(label => label !== value);
                stored.value = formatProcessForInput(values); render();
            });
            chips.append(button);
        }
    };
    const add = () => {
        const value = input.value.trim();
        if (!value) return;
        const options = [...document.getElementById(vocabularyId).options].map(option => option.value);
        const canonical = options.find(option => option.toLowerCase() === value.toLowerCase()) || value;
        if (!values.includes(canonical)) {
            values.push(canonical); stored.value = formatProcessForInput(values); render();
        }
        input.value = ''; input.focus();
    };
    picker.querySelector('.article-label-add').addEventListener('click', add);
    input.addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); add(); }
    });
    render();
}

// AI A/B label suggestions for the open article (terms and types only).
async function showAiLabels(article, requestId) {
    if (CatalogCommunity.config.mode !== 'live') return;
    const detail = document.getElementById('article-detail-content');
    const anchor = detail?.querySelector('.review-map-detail-actions');
    if (!anchor) return;
    anchor.insertAdjacentHTML('afterend', '<section class="detail-ai-labels" aria-live="polite"><h4>AI suggested labels</h4><p>Loading…</p></section>');
    const section = detail.querySelector('.detail-ai-labels');
    let value;
    try { value = await CatalogCommunity.articleAi(article.id); } catch (_) { value = undefined; }
    if (requestId !== articleOpenRequest || !section.isConnected) return;
    if (!value || (!value.A && !value.B)) { section.querySelector('p').textContent = value === undefined ? 'AI suggestions could not be loaded.' : 'No AI review recorded for this article.'; return; }
    const terms = pass => new Map((value[pass]?.labels || []).map(label => [label.term, label.kind]));
    const a = terms('A'), b = terms('B');
    const chip = (term, kind, note = '') => `<span class="detail-ai-chip">${escapeHtml(term)} <small>${escapeHtml(kind.charAt(0).toUpperCase() + kind.slice(1))}${note}</small></span>`;
    const both = [...a].filter(([term]) => b.has(term)).sort(([x], [y]) => x.localeCompare(y));
    const one = [...[...a].filter(([term]) => !b.has(term)).map(([term, kind]) => [term, kind, ' · AI A']), ...[...b].filter(([term]) => !a.has(term)).map(([term, kind]) => [term, kind, ' · AI B'])].sort(([x], [y]) => x.localeCompare(y));
    const reviewers = reviewMapLive.reviewers?.get(String(article.id)) || 0, classReview = reviewMapLive.classReviews?.has(String(article.id));
    const grade = reviewMapLive.grade?.has(String(article.id)) ? ' · <strong class="research-grade-badge">Research Grade</strong> (two or more people saved identical labels)' : '';
    const humans = reviewers ? `<p class="detail-ai-note">Human reviews: ${reviewers}${classReview ? ` (including 1 class review from 2025)` : ''}${grade}</p>` : '';
    section.innerHTML = `<h4>AI suggested labels</h4><p class="detail-ai-note">Suggestions from two independent AI reviews. Human reviewers confirm or change them.</p>${humans}
        <p><strong>Both AI reviews:</strong> ${both.length ? both.map(([term, kind]) => chip(term, kind)).join(' ') : 'None'}</p>
        ${one.length ? `<p><strong>One AI review:</strong> ${one.map(([term, kind, note]) => chip(term, kind, note)).join(' ')}</p>` : ''}`;
}

async function openArticleDetailModal(summary, mode) {
    if (window.CatalogLocalReview?.enabled) return window.CatalogLocalReview.open(summary);
    if (window.CatalogCoding?.enabled) return window.CatalogCoding.open(summary);
    const requestId = ++articleOpenRequest;
    const modal = document.getElementById('article-detail-modal');
    const detail = document.getElementById('article-detail-content');
    if (!modal || !detail || !summary) return;
    reviewMapState.selectedArticle = summary;
    detail.innerHTML = '<p role="status">Loading article...</p>';
    if (modal.style.display !== 'block') openModal(modal);
    let article;
    try { article = await CatalogCommunity.article(summary); }
    catch (error) { if (requestId === articleOpenRequest) detail.textContent = error.message; return; }
    if (requestId !== articleOpenRequest || modal.style.display !== 'block') return;
    const connected = isSignedIn();
    const status = REVIEW_MAP_STATUSES[getReviewMapStatus(article)];
    const sourceUrl = CatalogIntegrity.articleLandingUrl(article);
    const field = (label, id, value, attributes = '') => `<label>${label}<input id="detail-${id}" value="${escapeHtml(value ?? '')}" ${attributes}></label>`;
    const labelPicker = (label, id, values, vocabularyId) => `<div class="article-label-picker" data-label-picker="${id}">
        <label for="detail-${id}-search">${label}</label>
        <input type="hidden" id="detail-${id}" value="${escapeHtml(formatProcessForInput(values))}">
        <div class="article-label-chips" aria-label="Selected ${label.toLowerCase()}"></div>
        <div class="article-label-entry"><input id="detail-${id}-search" list="${vocabularyId}" placeholder="Find or add a label"><button class="article-label-add" type="button">Add</button></div>
    </div>`;
    detail.innerHTML = `
        <div class="review-map-detail-header"><div>
            <span class="review-map-detail-status" style="--status-color:${status.color}">${escapeHtml(status.label)}</span>
            <h3>${createTitleContent(article.title, article.url)}</h3>
            <p>${escapeHtml(article.year)} · ${escapeHtml(normalizeJournalKey(article.journal))} · Vol. ${escapeHtml(article.volume)} · Issue ${escapeHtml(article.issue)} · ${escapeHtml(article.pages || '')} · Version ${escapeHtml(article._version)}</p>
        </div></div>
        <div class="review-map-detail-actions">
            <button class="detail-edit-btn" ${connected ? '' : 'disabled'}>Suggest a correction</button>
            <button class="detail-review-btn">${connected ? 'Review this version' : 'Sign in to contribute'}</button>
            ${sourceUrl ? `<a class="detail-source-link article-link" href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer" title="Open the source article in a new tab">Open article</a>` : '<button disabled title="No source URL is recorded">Article link unavailable</button>'}
        </div>
        ${connected ? `<form id="article-detail-edit-form" class="article-detail-edit-form" hidden>
            <div class="article-detail-form-grid">
                ${field('Title', 'title', article.title, 'required maxlength="2000"')}
                ${field('Authors', 'authors', formatAuthorsForInput(article.authors), 'required')}
                ${field('Source URL', 'url', article.url, 'type="url"')}
                ${field('Year', 'year', article.year, 'type="number" required min="1800" max="2100"')}
                <label>Journal<select id="detail-journal">${['JEAB','BP','JEP:ALC'].map(j => `<option ${normalizeJournalKey(article.journal) === j ? 'selected' : ''}>${j}</option>`).join('')}</select></label>
                ${field('Volume', 'volume', article.volume, 'maxlength="100"')}
                ${field('Issue', 'issue', article.issue, 'maxlength="100"')}
                ${field('Pages', 'pages', article.pages)}
                ${labelPicker('Processes', 'process', getProcesses(article), 'process-vocabulary')}
                ${labelPicker('Principles', 'principle', getPrinciples(article), 'principle-vocabulary')}
            </div>
            <label>Abstract or stored summary<textarea id="detail-abstract" rows="4">${escapeHtml(article.abstract || '')}</textarea></label>
            ${CatalogCommunity.evidenceFields('detail', article.url)}
            <div class="article-detail-form-actions"><button type="submit" class="submit-btn">Submit correction</button><button type="button" class="detail-cancel-edit-btn">Cancel</button></div>
        </form>
        <form id="article-detail-review-form" class="article-detail-edit-form" hidden>
            <p>Check the labels against the source. To change individual labels, use “Suggest a correction”; your changes and evidence will be submitted for moderation.</p>
            <label>Review outcome<select id="review-outcome" required><option value="">Select an outcome</option><option value="agree">Supported by the full text</option><option value="disagree">Disagree with this classification</option><option value="insufficient">Insufficient evidence</option></select></label>
            ${CatalogCommunity.evidenceFields('review', article.url)}
            <div class="article-detail-form-actions"><button type="submit" class="submit-btn">Submit review</button><button type="button" class="detail-cancel-review-btn">Cancel</button></div>
        </form>` : ''}
        <div class="review-map-detail-grid">
            <div><h4>Authors</h4><p>${createAuthorsContent(article.authors)}</p></div>
            <div><h4>Review status</h4><p>${humanSignoffs(article).length} source-based agreements on this version${article['ai-reviewed'] === true || article['ai-signoffs'] > 0 ? ' · AI review recorded' : ''}</p></div>
            <div><h4>Processes</h4><p>${createProcessContent(getProcesses(article))}</p></div>
            <div><h4>Principles</h4><p>${createProcessContent(getPrinciples(article))}</p></div>
        </div>
        <div class="review-map-detail-abstract"><h4>Abstract or stored summary</h4><p>${escapeHtml(article.abstract || 'No abstract or summary is available.')}</p></div>
        ${article['static-equation'] ? '<h4>Static equation</h4>' + createEquationContent(normalizeEqGlobal(article['static-equation']), article['static-equation-definitions'] || '') : ''}
        ${article['recursive-equation'] ? '<h4>Recursive equation</h4>' + createEquationContent(normalizeEqGlobal(article['recursive-equation']), article['recursive-equation-definitions'] || '') : ''}
        ${CatalogCommunity.history(article)}
        ${createEntryCreditContent(article)}
    `;
    void showAiLabels(article, requestId);
    const edit = detail.querySelector('#article-detail-edit-form');
    const review = detail.querySelector('#article-detail-review-form');
    detail.querySelector('.detail-edit-btn').addEventListener('click', () => {
        if (!requireSignIn() || !edit) return;
        edit.hidden = false; review.hidden = true; edit.querySelector('input').focus();
    });
    detail.querySelector('.detail-review-btn').addEventListener('click', () => {
        if (!requireSignIn() || !review) return;
        review.hidden = false; edit.hidden = true; review.querySelector('select').focus();
    });
    if (edit) {
        initializeArticleLabelPicker(detail, 'process', 'process-vocabulary');
        initializeArticleLabelPicker(detail, 'principle', 'principle-vocabulary');
        const baseline = readArticleDetailForm(article);
        detail.querySelector('.detail-cancel-edit-btn').onclick = () => { edit.hidden = true; };
        detail.querySelector('.detail-cancel-review-btn').onclick = () => { review.hidden = true; };
        edit.addEventListener('submit', async event => {
            event.preventDefault(); const button = edit.querySelector('.submit-btn'); button.disabled = true;
            try {
                const edited = CatalogIntegrity.applyFormChanges(article, baseline, readArticleDetailForm(article));
                await submitArticleEdit(article, edited, 'detail'); closeArticleDetailModal();
            }
            catch (error) { showErrorMessage(error.message); }
            finally { button.disabled = false; }
        });
        review.addEventListener('submit', async event => {
            event.preventDefault(); const button = review.querySelector('.submit-btn'); button.disabled = true;
            try {
                const outcome = detail.querySelector('#review-outcome').value;
                const evidence = CatalogCommunity.evidence('review');
                if (outcome === 'agree' && evidence.basis !== 'full_text') throw new Error('An agreement requires checking the full text. Choose insufficient evidence if the source cannot be assessed.');
                await CatalogCommunity.propose({ kind: 'review', articleId: article.id, baseVersion: article._version, patch: {}, evidence, outcome });
                closeArticleDetailModal();
            } catch (error) { showErrorMessage(error.message); }
            finally { button.disabled = false; }
        });
        if (mode === 'review') { review.hidden = false; review.querySelector('select').focus(); }
    }
    if (window.MathJax?.typesetPromise) MathJax.typesetPromise([detail]).catch(() => {});
    if (!mode) detail.querySelector('.detail-review-btn').focus();
}

function readArticleDetailForm(original) {
    const get = id => document.getElementById(`detail-${id}`).value.trim();
    const processes = [].concat(parseProcessInput(get('process')) || []).filter(Boolean);
    const principles = [].concat(parseProcessInput(get('principle')) || []).filter(Boolean);
    return {
        ...original, title: get('title'), authors: parseAuthorsInput(get('authors')),
        journal: get('journal'), url: get('url'), year: Number(get('year')),
        volume: get('volume') || null,
        issue: get('issue') || null,
        pages: get('pages'), abstract: get('abstract'), processes, principles,
        process: [...new Set([...processes, ...principles])]
    };
}
