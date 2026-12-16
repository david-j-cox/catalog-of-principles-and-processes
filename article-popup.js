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

// Human reviews and AI label suggestions for the open article. Label types are shown as
// currently defined. Signed-in people see others' reviews once they have reviewed it.
const KIND_NAMES = { process: 'Process', principle: 'Principle', measure: 'Measure', phenomenon: 'Phenomenon', model: 'Model', apparatus: 'Equipment or Apparatus' };
const kindName = kind => KIND_NAMES[kind] || (kind ? kind.charAt(0).toUpperCase() + kind.slice(1) : 'Other');
function reviewChip(term, kind, note = '') {
    return `<span class="detail-ai-chip">${escapeHtml(term)} <small>${escapeHtml(kindName(kind))}${note}</small></span>`;
}
function fillLabelCell(selector, labels, note) {
    const cell = document.querySelector(selector);
    if (!cell || !labels.length) return;
    cell.innerHTML = labels.map(term => `<span class="process-tag">${escapeHtml(term)}</span>`).join(' ') + `<br><small class="detail-label-source">${escapeHtml(note)}</small>`;
}
async function showAiLabels(article, requestId) {
    if (CatalogCommunity.config.mode !== 'live') return;
    const detail = document.getElementById('article-detail-content');
    const anchor = detail?.querySelector('.review-map-detail-actions');
    if (!anchor) return;
    anchor.insertAdjacentHTML('afterend', '<section class="detail-human-reviews" aria-live="polite"><h4>Human reviews</h4><p>Loading…</p></section><section class="detail-ai-labels"><h4>AI suggested labels</h4><p>Loading…</p></section>');
    const humanSection = detail.querySelector('.detail-human-reviews'), aiSection = detail.querySelector('.detail-ai-labels');
    let record;
    try { record = await CatalogCommunity.articleReviews(article.id); } catch (_) { record = undefined; }
    if (requestId !== articleOpenRequest || !aiSection.isConnected) return;
    const status = detail.querySelector('#detail-human-status');
    if (!record) {
        humanSection.querySelector('p').textContent = 'Reviews could not be loaded.';
        aiSection.querySelector('p').textContent = 'AI suggestions could not be loaded.';
        if (status) status.textContent = 'Could not be loaded';
        return;
    }
    // Human reviews
    const people = record.count, grade = record.research_grade;
    const badge = grade ? ' <strong class="research-grade-badge">Research Grade</strong>' : '';
    if (status) status.innerHTML = `${people} ${people === 1 ? 'person' : 'people'} reviewed${badge}${record.class_reviews ? `<br><small>Plus ${record.class_reviews} class review${record.class_reviews === 1 ? '' : 's'} from 2025</small>` : ''}`;
    const reviewItem = review => {
        const name = review.reviewer
            ? `<button type="button" class="link-button contributor-link" data-id="${escapeHtml(review.public_id)}">${escapeHtml(review.reviewer)}</button>`
            : '<span>Community reviewer</span>';
        const month = new Date(`${review.month}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' });
        const body = review.outcome === 'insufficient' ? '<p class="detail-ai-note">Could not assess this article from the available source.</p>'
            : `<p>${review.labels.length ? review.labels.map(label => reviewChip(label.term, label.kind)).join(' ') : 'No labels'}</p>
               ${review.outcome === 'confirmed' ? '<p class="detail-ai-note">Confirmed the AI labels.</p>' : ''}
               ${review.added.length ? `<p class="detail-ai-note">Added: ${review.added.map(escapeHtml).join(', ')}</p>` : ''}
               ${review.removed.length ? `<p class="detail-ai-note">Removed: ${review.removed.map(escapeHtml).join(', ')}</p>` : ''}`;
        return `<li class="human-review${review.agrees ? ' human-review-agrees' : ''}"><div class="human-review-head"><strong>${name}</strong> · ${escapeHtml(month)}${review.agrees ? ' · <span class="research-grade-badge">Agrees</span>' : ''}</div>${body}</li>`;
    };
    let humanBody;
    if (record.hidden) humanBody = `<p class="detail-ai-note">${people} ${people === 1 ? 'person has' : 'people have'} reviewed this article. Their labels appear here after you review it yourself, so that reviews stay independent.</p>`;
    else if (!record.reviews.length) humanBody = `<p class="detail-ai-note">No one has reviewed this article yet. Sign in and open Validate Articles to review articles like this one.</p>`;
    else humanBody = `${grade ? '<p class="detail-ai-note"><strong class="research-grade-badge">Research Grade</strong>: two or more people saved identical labels.</p>' : ''}<ol class="human-review-list">${record.reviews.map(reviewItem).join('')}</ol>`;
    humanSection.innerHTML = `<h4>Human reviews${record.reviews.length ? ` (${record.reviews.length})` : ''}</h4>${humanBody}`;
    humanSection.querySelectorAll('.contributor-link').forEach(button => button.addEventListener('click', () => CatalogCommunity.showContributor(button.dataset.id, button.textContent)));
    // AI labels
    const value = record.ai || {};
    if (!value.A && !value.B) aiSection.querySelector('p').textContent = 'No AI review recorded for this article.';
    else {
        const terms = pass => new Map((value[pass]?.labels || []).map(label => [label.term, label.kind]));
        const a = terms('A'), b = terms('B');
        const both = [...a].filter(([term]) => b.has(term)).sort(([x], [y]) => x.localeCompare(y));
        const one = [...[...a].filter(([term]) => !b.has(term)).map(([term, kind]) => [term, kind, ' · AI A']), ...[...b].filter(([term]) => !a.has(term)).map(([term, kind]) => [term, kind, ' · AI B'])].sort(([x], [y]) => x.localeCompare(y));
        aiSection.innerHTML = `<h4>AI suggested labels</h4><p class="detail-ai-note">Suggestions from two independent AI reviews. Human reviewers confirm or change them.</p>
            <p><strong>Both AI reviews:</strong> ${both.length ? both.map(([term, kind]) => reviewChip(term, kind)).join(' ') : 'None'}</p>
            ${one.length ? `<p><strong>One AI review:</strong> ${one.map(([term, kind, note]) => reviewChip(term, kind, note)).join(' ')}</p>` : ''}`;
        // Processes and Principles: people's agreed labels, else what both AI reviews chose.
        if (!getProcesses(article).length || !getPrinciples(article).length) {
            const source = record.agreed_labels ? record.agreed_labels : both.map(([term, kind]) => ({ term, kind }));
            const note = record.agreed_labels ? 'Agreed by reviewers (Research Grade)' : 'Suggested by both AI reviews; not yet confirmed by people';
            if (!getProcesses(article).length) fillLabelCell('#detail-processes', source.filter(label => label.kind === 'process').map(label => label.term), note);
            if (!getPrinciples(article).length) fillLabelCell('#detail-principles', source.filter(label => label.kind === 'principle').map(label => label.term), note);
        }
    }
}

// Citation line: omit empty parts; a single long number without a range is an article number.
function citationLine(article) {
    const pages = String(article.pages ?? '').trim();
    const pageText = !pages ? '' : /[-–]/.test(pages) ? `pp. ${pages}` : /^\d{5,}$/.test(pages) || /^e\d+/i.test(pages) ? `Article ${pages}` : `p. ${pages}`;
    const present = value => value !== null && value !== undefined && String(value).trim() !== '';
    return [article.year, normalizeJournalKey(article.journal), present(article.volume) ? `Vol. ${article.volume}` : '', present(article.issue) ? `Issue ${article.issue}` : '', pageText, `Version ${article._version}`]
        .filter(present).map(part => escapeHtml(part)).join(' · ');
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
            <p>${citationLine(article)}</p>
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
            <div><h4>Human reviews</h4><p id="detail-human-status">${CatalogCommunity.config.mode === 'live' ? 'Loading…' : `${humanSignoffs(article).length} source-based agreements on this version`}</p></div>
            <div><h4>Processes</h4><p id="detail-processes">${createProcessContent(getProcesses(article))}</p></div>
            <div><h4>Principles</h4><p id="detail-principles">${createProcessContent(getPrinciples(article))}</p></div>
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
