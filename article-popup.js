let articleOpenRequest = 0;

async function openArticleDetailModal(summary, mode) {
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
    const sourceUrl = CatalogIntegrity.articleSourceUrl(article.url);
    const field = (label, id, value, attributes = '') => `<label>${label}<input id="detail-${id}" value="${escapeHtml(value ?? '')}" ${attributes}></label>`;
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
                ${field('Processes', 'process', formatProcessForInput(getProcesses(article)), 'list="process-vocabulary"')}
                ${field('Principles', 'principle', formatProcessForInput(getPrinciples(article)), 'list="principle-vocabulary"')}
            </div>
            <label>Abstract or stored summary<textarea id="detail-abstract" rows="4">${escapeHtml(article.abstract || '')}</textarea></label>
            ${CatalogCommunity.evidenceFields('detail', article.url)}
            <div class="article-detail-form-actions"><button type="submit" class="submit-btn">Submit correction</button><button type="button" class="detail-cancel-edit-btn">Cancel</button></div>
        </form>
        <form id="article-detail-review-form" class="article-detail-edit-form" hidden>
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
