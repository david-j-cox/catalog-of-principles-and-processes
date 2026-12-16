// Catalog of Behavioral Principles and Processes - JavaScript Functionality

// The read-only GitHub Pages copy forwards visitors to the live site (David, 2026-12-14).
if (location.hostname === 'david-j-cox.github.io') {
    location.replace('https://catalog-of-behavioral-principles-and-processes.org/' + location.search + location.hash);
}

// HTML-escape a string to prevent XSS when inserting into innerHTML
function escapeHtml(str) {
    if (str == null || str === '') return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

// Journal display config: key → { label, cssClass }
const JOURNAL_CONFIG = {
    'JEAB':    { label: 'JEAB',    cssClass: 'journal-jeab' },
    'Journal of the Experimental Analysis of Behavior': { label: 'JEAB', cssClass: 'journal-jeab' },
    'BP':      { label: 'BP',      cssClass: 'journal-bp'   },
    'JEP:ALC': { label: 'JEP:ALC', cssClass: 'journal-jep'  },
};

function normalizeJournalKey(journal) {
    return JOURNAL_CONFIG[journal] ? JOURNAL_CONFIG[journal].label : (journal || 'JEAB');
}

// Create journal badge HTML
function createJournalBadge(journal) {
    const key = journal || 'JEAB';
    const config = JOURNAL_CONFIG[key] || JOURNAL_CONFIG['JEAB'];
    return `<span class="journal-tag ${config.cssClass}">${escapeHtml(config.label)}</span>`;
}

function isSignedIn() { return Boolean(CatalogCommunity.user); }
function requireSignIn(action = 'contribute') {
    if (isSignedIn()) return true;
    CatalogCommunity.showAuth();
    return false;
}

// Behavioral data will be loaded from data.json
let behavioralData = [];

// Rows the catalog omits: journal front matter (editorial boards, volume indexes,
// errata) and non-empirical articles (reviews, biographical pieces). They arrange
// nothing, so they carry no process or principle. Flagged rather than row-deleted -
// deleting renumbers every index and would invalidate the validation checkpoints.
function isCatalogArticle(article) {
    return Boolean(article) && !article.excluded;
}

// Pagination state
let currentPage = 1;
let rowsPerPage = 20;
let currentFilteredData = [];

// Sort state
let currentSortKey = null;
let currentSortDir = null; // 'asc', 'desc', or null

// Edit modal state
let editModalOriginalArticle = null;

// Review map state
let reviewMapState = {
    years: [],
    articlesByYear: new Map(),
    cellSize: 7,
    minCellSize: 3,
    maxCellSize: 18,
    paddingLeft: 24,
    paddingTop: 28,
    gap: 1,
    selectedArticle: null,
    lastCells: [],
    isPanning: false,
    suppressNextClick: false,
    panStartX: 0,
    panStartY: 0,
    panStartScrollLeft: 0,
    panStartScrollTop: 0
};

// Cached filter DOM elements (populated on DOMContentLoaded)
let filterEls = {};

// Modal focus trap state
let previouslyFocusedElement = null;
let activeTrapHandler = null;

function openModal(modal) {
    modal._focusReturn = document.activeElement;
    modal.style.display = 'block';
    document.body.style.overflow = 'hidden';

    // Focus first focusable element inside the modal
    const available = () => [...modal.querySelectorAll('input, select, textarea, button, a[href], [tabindex]:not([tabindex="-1"])')].filter(node => !node.disabled && node.getClientRects().length);
    const focusable = available();
    if (focusable.length) focusable[0].focus();

    // Trap Tab within modal
    modal._trapHandler = function(e) {
        if (e.key !== 'Tab') return;
        const nodes = available();
        if (!nodes.length) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
        }
    };
    modal.addEventListener('keydown', modal._trapHandler);
}

function closeModal(modal, form) {
    if (!modal || modal.style.display !== 'block') return;
    modal.style.display = 'none';
    document.body.style.overflow = 'auto';
    if (form) form.reset();
    if (modal._trapHandler) {
        modal.removeEventListener('keydown', modal._trapHandler);
        modal._trapHandler = null;
    }
    if (modal._focusReturn?.isConnected) {
        modal._focusReturn.focus();
        modal._focusReturn = null;
    }
}

async function loadData() {
    behavioralData = (await CatalogCommunity.index()).filter(isCatalogArticle);
    return behavioralData;
}

let hydrationTimer;
function hydrateVisiblePage(articles) {
    if (!document.getElementById('catalog-view').classList.contains('active')) return;
    clearTimeout(hydrationTimer);
    hydrationTimer = setTimeout(async () => {
        const missing = articles.filter(a => !a._detailLoaded && !a._detailError);
        if (!missing.length) return;
        await Promise.all(missing.map(async a => {
            try { Object.assign(a, await CatalogCommunity.article(a)); }
            catch (error) { a._detailError = error.message; }
        }));
        renderPage();
    }, 30);
}

// Create abstract content with expand/collapse functionality
function createAbstractContent(abstract, articleIndex) {
    if (!abstract || abstract === 'No abstract available') {
        return '<em style="opacity: 0.7;">No abstract available</em>';
    }

    const safe = escapeHtml(abstract);
    const maxLength = 80;
    // Truncate on raw text length so collapsed view is consistent after toggle
    const needsTruncation = abstract.length > maxLength;
    const truncated = needsTruncation ? escapeHtml(abstract.substring(0, maxLength)) + '...' : safe;

    const contentId = `abstract-${articleIndex}`;
    const btnId = `btn-${articleIndex}`;

    // Store the full text in a data attribute instead of inline JS
    return `
        <div class="abstract-content collapsed" id="${contentId}" data-full="${safe}">
            ${truncated}
        </div>
        ${needsTruncation ? `<button class="read-more-btn" id="${btnId}" data-content-id="${contentId}">Read More</button>` : ''}
    `;
}

// Toggle abstract expand/collapse
function toggleAbstract(contentId, btnId) {
    const content = document.getElementById(contentId);
    const button = document.getElementById(btnId);

    if (!content || !button) return;

    const fullText = content.getAttribute('data-full');
    const isCollapsed = content.classList.contains('collapsed');

    if (isCollapsed) {
        content.classList.remove('collapsed');
        content.classList.add('expanded');
        content.textContent = fullText;
        button.textContent = 'Read Less';
    } else {
        content.classList.remove('expanded');
        content.classList.add('collapsed');
        const truncated = fullText.length > 80 ? fullText.substring(0, 80) + '...' : fullText;
        content.textContent = truncated;
        button.textContent = 'Read More';
    }
    
    // Re-render MathJax for the updated content
    if (window.MathJax && window.MathJax.typesetPromise) {
        setTimeout(() => {
            MathJax.typesetPromise([content]).catch(function (err) {
                console.log('MathJax typeset failed: ' + err.message);
            });
        }, 50);
    }
}

// Current-version source-based community reviews.
const SIGNOFF_THRESHOLD = 3;
function humanSignoffs(article) { return CatalogIntegrity.uniqueSignoffs(article); }
function isHumanVerified(article) { return humanSignoffs(article).length >= SIGNOFF_THRESHOLD; }
function needsHumanCheck(article) { return article['needs-human'] === true; }
function updateContributionControls() {
    document.querySelectorAll('.add-entry-btn, .detail-edit-btn, .edit-row-btn').forEach(button => {
        button.disabled = !isSignedIn();
        button.title = isSignedIn() ? 'Propose a contribution' : 'Sign in to contribute';
    });
}
function initializeCommunityAuth() {
    for (const prefix of ['new', 'edit']) {
        const form = document.getElementById(prefix === 'new' ? 'add-entry-form' : 'edit-entry-form');
        form.querySelector('.submit-btn').insertAdjacentHTML('beforebegin', CatalogCommunity.evidenceFields(prefix));
    }
    document.addEventListener('catalog-session', () => {
        updateContributionControls(); renderPage();
        if (!isSignedIn()) { closeEditModal(); closeModal(document.getElementById('add-entry-modal')); }
        const modal = document.getElementById('article-detail-modal');
        if (modal.style.display === 'block' && reviewMapState.selectedArticle) openArticleDetailModal(reviewMapState.selectedArticle);
    });
    document.addEventListener('catalog-change', async () => {
        try { await loadData(); populateFilters(); applyFilters(); updateStatistics(); renderReviewMap(); void loadLiveReviewMap(); }
        catch (error) { showErrorMessage(error.message); }
    });
    updateContributionControls();
}

// Initialize the application
document.addEventListener('DOMContentLoaded', async function() {
    if (new URL(location.href).searchParams.get('coding') === '1') {
        // Fail closed if the optional controller is unavailable: never load
        // canonical classifications as a fallback in source-first coding mode.
        if (window.CatalogCoding) await window.CatalogCoding.start();
        else document.querySelector('.main-content').textContent = 'The assigned coding workspace could not be loaded. Reload to try again.';
        return;
    }
    try { await CatalogCommunity.initialize(); await loadData(); } catch (error) {
        const status = document.getElementById('catalog-load-status');
        status.hidden = false; status.textContent = error.message + ' Reload to try again.';
        const account = document.getElementById('account-button');
        account.disabled = true; account.textContent = 'Service unavailable';
        document.getElementById('loading-indicator')?.classList.add('hidden');
        return;
    }
    const loadingIndicator = document.getElementById('loading-indicator');
    if (loadingIndicator) loadingIndicator.classList.add('hidden');
    initializeNavigation();
    void loadLiveReviewMap();
    // Header "Validate articles" button and ?validate=1 links open the tab in place.
    const validateTab = document.querySelector('.nav-btn[data-view="validate"]');
    document.getElementById('validation-mode-link')?.addEventListener('click', event => { if (validateTab && !validateTab.hidden) { event.preventDefault(); validateTab.click(); } });
    if (new URL(location.href).searchParams.get('validate') === '1' && validateTab && !validateTab.hidden) validateTab.click();
    const startUrl = new URL(location.href);
    if (startUrl.searchParams.get('terms') === '1' || startUrl.searchParams.has('term')) document.querySelector('.nav-btn[data-view="terms"]')?.click();
    populateTable(behavioralData);
    const subtitle = document.getElementById('catalog-subtitle');
    if (subtitle) {
        subtitle.textContent = behavioralData.length.toLocaleString()
            + ' entries across JEAB, Behavioural Processes, and JEP: Animal Learning & Cognition';
    }
    filterEls = {
        search:  document.getElementById('search-input'),
        journal: document.getElementById('journal-filter'),
        year:    document.getElementById('year-filter'),
        volume:  document.getElementById('volume-filter'),
        issue:   document.getElementById('issue-filter'),
        process: document.getElementById('process-filter'),
        principle: document.getElementById('principle-filter'),
        review:  document.getElementById('review-filter'),
    };
    populateFilters();
    initializeFilterListeners();
    updateStatistics();
    initializeSearch();
    initializeModal();
    initializeCommunityAuth();
    initializeEditModal();
    initializeArticleDetailModal();
    initializeSorting();
    initializeReviewMap();
    for (const [id, values] of [['process-vocabulary', behavioralData.flatMap(getProcesses)], ['principle-vocabulary', behavioralData.flatMap(getPrinciples)]]) {
        const list = document.getElementById(id);
        list.innerHTML = [...new Set(values)].sort().map(value => '<option value="' + escapeHtml(value) + '"></option>').join('');
    }
    const openLinkedArticle = () => {
        const id = new URLSearchParams(location.hash.slice(1)).get('article');
        const record = behavioralData.find(a => a.id === id);
        if (record) openArticleDetailModal(record);
    };
    openLinkedArticle();
    window.addEventListener('hashchange', openLinkedArticle);

    // Tooltips for keyboard shortcuts
    document.getElementById('search-input').title = 'Press Ctrl+K to focus search';
    document.querySelector('.add-entry-btn').title = 'Press Ctrl+Enter to add new entry';

    // CSV export
    const exportButton = document.getElementById('export-csv-btn');
    if (exportButton) {
        exportButton.addEventListener('click', exportTableToCSV);
    }
});

// Navigation functionality
function initializeNavigation() {
    const navButtons = document.querySelectorAll('.nav-btn');
    const contentSections = document.querySelectorAll('.content-section');

    navButtons.forEach(button => {
        button.addEventListener('click', function() {
            const targetView = this.getAttribute('data-view');
            
            // Update active nav button
            navButtons.forEach(btn => {
                btn.classList.remove('active');
                btn.setAttribute('aria-selected', 'false');
            });
            this.classList.add('active');
            this.setAttribute('aria-selected', 'true');
            
            // Update active content section
            contentSections.forEach(section => section.classList.remove('active'));
            document.getElementById(targetView + '-view').classList.add('active');
            // Validation lives in a tab; start it the first time the tab opens and keep the URL
            // shareable (?validate=1) so a refresh or link returns to the same tab.
            const url = new URL(location.href);
            if (targetView === 'validate') {
                url.searchParams.set('validate', '1');
                if (window.CatalogValidation) void window.CatalogValidation.start({ container: document.getElementById('validate-view') });
            } else url.searchParams.delete('validate');
            if (targetView === 'terms') {
                url.searchParams.set('terms', '1');
                if (window.CatalogTerms) void window.CatalogTerms.start({ container: document.getElementById('terms-view') });
            } else { url.searchParams.delete('terms'); url.searchParams.delete('term'); }
            history.replaceState(null, '', url);
            
            // Update statistics if switching to stats view
            if (targetView === 'catalog') renderPage();
            if (targetView === 'stats') {
                updateStatistics();
            }

            // Render contributors leaderboard if switching to contributors view
            if (targetView === 'contributors') {
                renderContributors();
            }

            if (targetView === 'review-map') {
                renderReviewMap();
            }
        });
    });
}

// Create title content with optional link
function createTitleContent(title, url) {
    const safeTitle = escapeHtml(title);
    const sourceUrl = CatalogIntegrity.articleSourceUrl(url);
    if (sourceUrl) {
        return `<a href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer" class="article-link">${safeTitle}</a>`;
    }
    return safeTitle;
}

// Normalize a process field into a clean array of strings.
// Handles: proper arrays, raw JSON strings like '["A","B"]',
// comma-delimited strings, and strips stray brackets/quotes/asterisks.
// The catalog stores processes and principles as separate fields (see
// .validation/split_fields.py). `process` is the legacy flat list, kept as the source
// the split derives from - read it only when the split fields are absent.
function getProcesses(article) {
    if (Array.isArray(article.processes)) return article.processes;
    return normalizeProcesses(article.process);
}
function getPrinciples(article) {
    if (Array.isArray(article.principles)) return article.principles;
    return [];
}

function normalizeProcesses(value) {
    if (!value) return [];
    const items = Array.isArray(value) ? value : [String(value)];
    const result = [];
    for (const item of items) {
        let s = String(item).trim();
        // Strip outer [ ] if the whole string is a bracket-wrapped list
        s = s.replace(/^\[|\]$/g, '').trim();
        // Split on commas (user-specified delimiter)
        for (const part of s.split(',')) {
            const cleaned = part
                .replace(/["'\[\]\*]/g, '')  // remove quotes, brackets, asterisks
                .trim();
            if (cleaned) result.push(cleaned);
        }
    }
    return result;
}

// Create process content - handle both string and array formats
function createProcessContent(process) {
    const processes = normalizeProcesses(process);
    if (!processes.length) return '<em style="opacity: 0.7;">N/A</em>';
    return processes.map(p => `<span class="process-tag">${escapeHtml(p)}</span>`).join(' ');
}

// Create authors content - handle both string and array formats
function createAuthorsContent(authors) {
    if (!authors) return '<em style="opacity: 0.7;">Unknown</em>';
    
    // Handle array of authors
    if (Array.isArray(authors)) {
        return authors.map(author => `<span class="author-tag">${escapeHtml(author)}</span>`).join(' ');
    }

    // Handle single author (backward compatibility)
    return `<span class="author-tag">${escapeHtml(authors)}</span>`;
}

function createContributorLink(username) {
    const safeName = escapeHtml(username);
    if (!/^[A-Za-z0-9-]+$/.test(username)) {
        return `<span class="contributor-system-credit">${safeName}</span>`;
    }
    const safeUrlName = encodeURIComponent(username);
    return `<a href="https://github.com/${safeUrlName}" target="_blank" rel="noopener noreferrer">@${safeName}</a>`;
}

// Helper function for process search matching
function matchesProcessSearch(processField, searchTerm) {
    return normalizeProcesses(processField).some(p => p.toLowerCase().includes(searchTerm));
}

// Helper function for authors search matching
function matchesAuthorsSearch(authorsField, searchTerm) {
    if (!authorsField) return false;
    
    if (Array.isArray(authorsField)) {
        return authorsField.some(author => author.toLowerCase().includes(searchTerm));
    }
    
    return authorsField.toLowerCase().includes(searchTerm);
}

// Helper function for process filter matching
function matchesProcessFilter(processField, filterValue) {
    return normalizeProcesses(processField).includes(filterValue);
}

// Read all entry fields from an add/edit form by prefix ('new' or 'edit')
function readEntryForm(prefix) {
    const processes = [].concat(parseProcessInput(document.getElementById(`${prefix}-process`).value) || []).filter(Boolean);
    const principles = [].concat(parseProcessInput(document.getElementById(`${prefix}-principle`).value) || []).filter(Boolean);
    return {
        title: document.getElementById(`${prefix}-title`).value,
        journal: document.getElementById(`${prefix}-journal`).value,
        authors: parseAuthorsInput(document.getElementById(`${prefix}-authors`).value),
        url: document.getElementById(`${prefix}-url`).value || '',
        year: parseInt(document.getElementById(`${prefix}-year`).value, 10),
        volume: document.getElementById(`${prefix}-volume`).value.trim() || null,
        issue: document.getElementById(`${prefix}-issue`).value.trim() || null,
        pages: document.getElementById(`${prefix}-pages`).value || '',
        abstract: document.getElementById(`${prefix}-abstract`).value || '',
        process: [...new Set([...processes, ...principles])], processes, principles,
        'static-equation': document.getElementById(`${prefix}-static-equation`).value || '',
        'static-equation-definitions': document.getElementById(`${prefix}-static-definitions`).value || '',
        'recursive-equation': document.getElementById(`${prefix}-recursive-equation`).value || '',
        'recursive-equation-definitions': document.getElementById(`${prefix}-recursive-definitions`).value || '',
    };
}

// Parse process input from form (handles comma-separated values)
function parseProcessInput(processInput) {
    if (!processInput || typeof processInput !== 'string') return '';
    
    // Split by comma, trim whitespace, and remove empty values
    const processes = processInput.split(',')
        .map(p => p.trim())
        .filter(p => p.length > 0);
    
    // Return single string if only one process, array if multiple
    return processes.length === 1 ? processes[0] : processes;
}

// Parse authors input from form (handles & or comma-separated values)
function parseAuthorsInput(authorsInput) {
    if (!authorsInput || typeof authorsInput !== 'string') return [];
    return authorsInput.split(/\s+&\s+|;/).map(a => a.trim()).filter(Boolean);
}

// Normalize an equation field to a plain string (global version for use outside renderPage)
function normalizeEqGlobal(eq) {
    if (!eq) return '';
    if (Array.isArray(eq)) return eq.filter(Boolean).join('; ');
    return eq;
}

// Format authors array for edit form input
function formatAuthorsForInput(authors) {
    if (!authors) return '';
    if (Array.isArray(authors)) return authors.join(' & ');
    return authors;
}

// Format process field for edit form input
function formatProcessForInput(process) {
    if (!process) return '';
    if (Array.isArray(process)) return process.join(', ');
    return process;
}

// Create equation content for table cell - render both types directly in table
function createEquationContent(equation, definitions) {
    if (!equation || equation === 'N/A' || equation === 'None' || equation.trim() === '') {
        return '<em style="opacity: 0.7;">N/A</em>';
    }
    
    // Prepare equation for rendering
    let renderedEquation = equation;
    if (!equation.includes('$')) {
        renderedEquation = `$$${equation}$$`;
    }
    
    let content = `<div class="equation-display">${escapeHtml(renderedEquation)}</div>`;
    
    // Add definitions if available - render each on a new line
    if (definitions && definitions.trim() !== '') {
        const definitionList = definitions
            // treat MathJax line breaks as separators too
            .replace(/\\\\/g, ' __BRK__ ')
            .split(/;|__BRK__/)
            .map(def => def.trim())
            .filter(Boolean);
        
        if (definitionList.length > 0) {
            content += `
                <div class="equation-definitions-block">
                    <div class="where-label">Where:</div>
                    ${definitionList.map(def => {
                        let processedDef = def.trim();
                        
                        // Keep MathJax formatting intact
                        if (!processedDef.startsWith('$')) {
                            processedDef = `$${processedDef}$`;
                        }
                        
                        return `<div class="definition-item">${escapeHtml(processedDef)}</div>`;
                    }).join('')}
                </div>
            `;
        }
    }
    
    return content;
}

// ── Column Sorting ────────────────────────────────────────────────────────
const NUMERIC_SORT_KEYS = new Set(['year', 'volume', 'issue']);

function getSortValue(article, key) {
    if (key === 'authors') {
        const a = article.authors;
        if (Array.isArray(a) && a.length) return String(a[0]).toLowerCase();
        return String(a || '').toLowerCase();
    }
    if (key === 'process' || key === 'principle') {
        const p = key === 'process' ? getProcesses(article) : getPrinciples(article);
        return p.length ? String(p[0]).toLowerCase() : '';
    }
    if (key === 'journal') return (article.journal || 'JEAB').toLowerCase();
    const val = article[key];
    if (NUMERIC_SORT_KEYS.has(key)) return Number(val) || 0;
    return String(val || '').toLowerCase();
}

function sortData(data, key, dir) {
    const sorted = [...data];
    const isNumeric = NUMERIC_SORT_KEYS.has(key);
    const mult = dir === 'asc' ? 1 : -1;
    sorted.sort((a, b) => {
        const va = getSortValue(a, key);
        const vb = getSortValue(b, key);
        if (isNumeric) return (va - vb) * mult;
        if (va < vb) return -1 * mult;
        if (va > vb) return 1 * mult;
        return 0;
    });
    return sorted;
}

function handleSort(key) {
    if (currentSortKey === key) {
        if (currentSortDir === 'asc') currentSortDir = 'desc';
        else if (currentSortDir === 'desc') { currentSortKey = null; currentSortDir = null; }
    } else {
        currentSortKey = key;
        currentSortDir = 'asc';
    }
    updateSortIndicators();
    // Re-sort current filtered data in place and re-render
    if (currentSortKey) {
        currentFilteredData = sortData(currentFilteredData, currentSortKey, currentSortDir);
    } else {
        // Restore original filter order by re-applying filters
        applyFilters();
        return;
    }
    currentPage = 1;
    renderPage();
}

function updateSortIndicators() {
    document.querySelectorAll('.data-table th[data-sort-key]').forEach(th => {
        th.classList.remove('sort-asc', 'sort-desc');
        if (th.dataset.sortKey === currentSortKey) {
            th.classList.add(currentSortDir === 'asc' ? 'sort-asc' : 'sort-desc');
        }
    });
}

function initializeSorting() {
    document.querySelectorAll('.data-table th[data-sort-key]').forEach(th => {
        th.addEventListener('click', () => handleSort(th.dataset.sortKey));
    });
}

// Table population and management
function populateTable(data) {
    currentFilteredData = currentSortKey
        ? sortData(data, currentSortKey, currentSortDir)
        : data;
    currentPage = 1;
    renderPage();
}

function renderPage() {
    const tableBody = document.getElementById('table-body');
    tableBody.innerHTML = '';

    const start = (currentPage - 1) * rowsPerPage;
    const pageData = currentFilteredData.slice(start, start + rowsPerPage);

    pageData.forEach((article, index) => {
        const row = document.createElement('tr');

        const staticEquation = normalizeEqGlobal(article['static-equation']);
        const staticDefinitions = article['static-equation-definitions'] || '';
        const recursiveEquation = normalizeEqGlobal(article['recursive-equation']);
        const recursiveDefinitions = article['recursive-equation-definitions'] || '';

        const statusBadge = isHumanVerified(article)
            ? `<span class="badge-reviewed">3+ source-based agreements</span>${needsHumanCheck(article) ? '<span class="badge-needs-review">Flagged for review</span>' : ''}`
            : needsHumanCheck(article)
                ? `<span class="badge-needs-review">Flagged for review</span>`
                : article['ai-reviewed'] === true
                    ? `<span class="badge-needs-review">AI pass · needs review</span>`
                    : humanSignoffs(article).length > 0
                        ? `<span class="badge-needs-review">${humanSignoffs(article).length}/${SIGNOFF_THRESHOLD} source-based agreements</span>`
                        : `<span class="badge-needs-review">Needs Review</span>`;

        const signoffBtn = '<button class="signoff-btn" title="Inspect and review this record">Review record</button>';
        const editTitle = isSignedIn() ? 'Suggest a correction' : 'Sign in to suggest a correction';


        row.innerHTML = `
            <td class="article-title">
                ${createTitleContent(article.title, article.url)}
                ${createEntryCreditContent(article)}
                <div class="row-meta">
                    ${statusBadge}
                    ${signoffBtn}
                    <button class="edit-row-btn" title="${editTitle}" ${isSignedIn() ? '' : 'disabled'}>✏</button>
                </div>
            </td>
            <td class="journal-cell">${createJournalBadge(article.journal)}</td>
            <td class="authors">${createAuthorsContent(article.authors)}</td>
            <td class="year">${escapeHtml(article.year)}</td>
            <td class="volume">${escapeHtml(article.volume)}</td>
            <td class="issue">${escapeHtml(article.issue)}</td>
            <td class="pages">${escapeHtml(article.pages) || 'N/A'}</td>
            <td class="abstract-cell">${article._detailLoaded ? createAbstractContent(article.abstract || 'No abstract available', index) : escapeHtml(article._detailError || 'Loading details...')}</td>
            <td class="process">${createProcessContent(getProcesses(article))}</td>
            <td class="principle">${createProcessContent(getPrinciples(article))}</td>
            <td class="static-equation">${article._detailLoaded ? createEquationContent(staticEquation, staticDefinitions) : ''}</td>
            <td class="recursive-equation">${article._detailLoaded ? createEquationContent(recursiveEquation, recursiveDefinitions) : ''}</td>
        `;

        tableBody.appendChild(row);

        row.querySelector('.signoff-btn').addEventListener('click', event => {
            event.stopPropagation(); openArticleDetailModal(article, isSignedIn() ? 'review' : undefined);
        });
        row.querySelector('.read-more-btn')?.addEventListener('click', event => {
            toggleAbstract(event.currentTarget.dataset.contentId, event.currentTarget.id);
        });


        row.querySelector('.edit-row-btn').addEventListener('click', (e) => {
            e.stopPropagation();
            if (!requireSignIn('edit entries')) return;
            openEditModal(article);
        });
    });
    
    // Re-render MathJax after table update
    if (window.MathJax) {
        setTimeout(() => {
            if (window.MathJax.typesetPromise) {
                MathJax.startup.document.clear();
                MathJax.typesetPromise([tableBody]).catch(function (err) {
                    console.log('MathJax typeset failed: ' + err.message);
                });
            } else if (window.MathJax.Hub) {
                MathJax.Hub.Queue(["Typeset", MathJax.Hub, tableBody]);
            }
        }, 200);
    }

    renderPagination();
    hydrateVisiblePage(pageData);
}

function renderPagination() {
    const total = currentFilteredData.length;
    const totalPages = Math.max(1, Math.ceil(total / rowsPerPage));
    const start = total === 0 ? 0 : (currentPage - 1) * rowsPerPage + 1;
    const end = Math.min(currentPage * rowsPerPage, total);

    let bar = document.getElementById('pagination-bar');
    if (!bar) return;

    bar.innerHTML = `
        <div class="pagination-info">
            Showing <strong>${start}–${end}</strong> of <strong>${total}</strong> entries
        </div>
        <div class="pagination-controls">
            <button class="page-btn" id="page-prev" ${currentPage === 1 ? 'disabled' : ''}>&#8592; Prev</button>
            <span class="page-indicator">Page ${currentPage} / ${totalPages}</span>
            <button class="page-btn" id="page-next" ${currentPage >= totalPages ? 'disabled' : ''}>Next &#8594;</button>
        </div>
        <div class="pagination-size">
            Show:
            ${[20, 50, 100].map(n => `
                <button class="size-btn ${rowsPerPage === n ? 'active' : ''}" data-size="${n}">${n}</button>
            `).join('')}
        </div>
    `;

    bar.querySelector('#page-prev').addEventListener('click', () => {
        if (currentPage > 1) { currentPage--; renderPage(); window.scrollTo(0, 0); }
    });
    bar.querySelector('#page-next').addEventListener('click', () => {
        if (currentPage < totalPages) { currentPage++; renderPage(); window.scrollTo(0, 0); }
    });
    bar.querySelectorAll('.size-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            rowsPerPage = parseInt(btn.dataset.size, 10);
            currentPage = 1;
            renderPage();
        });
    });
}

// Filter population
function populateFilters() {
    const yearFilter = document.getElementById('year-filter');
    const volumeFilter = document.getElementById('volume-filter');
    const issueFilter = document.getElementById('issue-filter');
    const processFilter = document.getElementById('process-filter');

    // Helper: clear dropdown options, keeping the first default "All..." option
    function clearDropdown(select) {
        const defaultOption = select.querySelector('option');
        select.innerHTML = '';
        if (defaultOption) select.appendChild(defaultOption);
    }

    clearDropdown(yearFilter);
    clearDropdown(volumeFilter);
    clearDropdown(issueFilter);
    clearDropdown(processFilter);
    clearDropdown(document.getElementById('principle-filter'));

    // Get unique years and sort
    const years = [...new Set(behavioralData.map(article => article.year).filter(y => y != null))].sort((a, b) => b - a);
    years.forEach(year => {
        const option = document.createElement('option');
        option.value = year;
        option.textContent = year;
        yearFilter.appendChild(option);
    });

    // Get unique volumes and sort
    const volumes = [...new Set(behavioralData.map(article => article.volume).filter(v => v != null))].sort((a, b) => a - b);
    volumes.forEach(volume => {
        const option = document.createElement('option');
        option.value = volume;
        option.textContent = volume;
        volumeFilter.appendChild(option);
    });

    // Get unique issues and sort
    const issues = [...new Set(behavioralData.map(article => article.issue).filter(i => i != null))].sort((a, b) => a - b);
    issues.forEach(issue => {
        const option = document.createElement('option');
        option.value = issue;
        option.textContent = issue;
        issueFilter.appendChild(option);
    });

    // Get unique processes — normalize all entries through normalizeProcesses()
    // so raw JSON strings, comma-lists, stray brackets etc. are cleaned first
    const fillOptions = (select, values) => {
        if (!select) return;
        [...new Set(values)].filter(Boolean).sort().forEach(v => {
            const option = document.createElement('option');
            option.value = v;
            option.textContent = v;
            select.appendChild(option);
        });
    };
    const allProcesses = [];
    const allPrinciples = [];
    behavioralData.forEach(article => {
        allProcesses.push(...getProcesses(article));
        allPrinciples.push(...getPrinciples(article));
    });
    fillOptions(processFilter, allProcesses);
    fillOptions(document.getElementById('principle-filter'), allPrinciples);
    
}

// Attach filter event listeners (called once at init, not on every populateFilters call)
function initializeFilterListeners() {
    const yearFilter = document.getElementById('year-filter');
    const volumeFilter = document.getElementById('volume-filter');

    document.getElementById('journal-filter').addEventListener('change', applyFilters);
    yearFilter.addEventListener('change', () => { rebuildDependentDropdowns(); applyFilters(); });
    volumeFilter.addEventListener('change', () => { rebuildDependentDropdowns(); applyFilters(); });
    document.getElementById('issue-filter').addEventListener('change', applyFilters);
    document.getElementById('process-filter').addEventListener('change', applyFilters);
    document.getElementById('principle-filter').addEventListener('change', applyFilters);
    document.getElementById('review-filter').addEventListener('change', applyFilters);
}

// Rebuild volume and issue dropdowns based on current year/volume selection
function rebuildDependentDropdowns() {
    const yearVal   = document.getElementById('year-filter').value;
    const volumeVal = document.getElementById('volume-filter').value;
    const volumeFilter = document.getElementById('volume-filter');
    const issueFilter  = document.getElementById('issue-filter');

    // Narrow dataset by year first
    let subset = behavioralData;
    if (yearVal) {
        subset = subset.filter(a => a.year != null && a.year.toString() === yearVal);
    }

    // Rebuild volume options from year-filtered subset
    const prevVolume = volumeFilter.value;
    volumeFilter.innerHTML = '<option value="">All Volumes</option>';
    [...new Set(subset.map(a => a.volume).filter(v => v != null))]
        .sort((a, b) => a - b)
        .forEach(v => {
            const opt = document.createElement('option');
            opt.value = v; opt.textContent = v;
            volumeFilter.appendChild(opt);
        });
    // Restore volume selection if it still exists in the new list
    if (prevVolume && [...volumeFilter.options].some(o => o.value === prevVolume)) {
        volumeFilter.value = prevVolume;
    }

    // Narrow further by (possibly restored) volume for issue options
    const activeVolume = volumeFilter.value;
    if (activeVolume) {
        subset = subset.filter(a => a.volume != null && a.volume.toString() === activeVolume);
    }

    // Rebuild issue options from year+volume-filtered subset
    const prevIssue = issueFilter.value;
    issueFilter.innerHTML = '<option value="">All Issues</option>';
    [...new Set(subset.map(a => a.issue).filter(i => i != null))]
        .sort((a, b) => a - b)
        .forEach(i => {
            const opt = document.createElement('option');
            opt.value = i; opt.textContent = i;
            issueFilter.appendChild(opt);
        });
    // Restore issue selection if it still exists in the new list
    if (prevIssue && [...issueFilter.options].some(o => o.value === prevIssue)) {
        issueFilter.value = prevIssue;
    }
}

// Search functionality
function initializeSearch() {
    const searchInput = document.getElementById('search-input');
    const searchButton = document.querySelector('.search-btn');
    
    function performSearch() {
        applyFilters();
    }
    
    searchInput.addEventListener('input', debounce(performSearch, 300));
    searchButton.addEventListener('click', performSearch);
    
    // Add enter key support
    searchInput.addEventListener('keypress', function(e) {
        if (e.key === 'Enter') {
            performSearch();
        }
    });
}

// Apply filters and search
let filterRequest = 0;
async function applyFilters() {
    const request = ++filterRequest;
    const searchTerm = filterEls.search.value.toLowerCase();
    const journalFilter = filterEls.journal.value;
    const yearFilter = filterEls.year.value;
    const volumeFilter = filterEls.volume.value;
    const issueFilter = filterEls.issue.value;
    const processFilter = filterEls.process.value;
    const reviewFilter = filterEls.review.value;

    let filteredData = behavioralData;

    // Apply journal filter
    if (journalFilter) {
        filteredData = filteredData.filter(article => (article.journal || 'JEAB') === journalFilter);
    }

    if (searchTerm) {
        try {
            const ids = await CatalogCommunity.search(searchTerm);
            if (request !== filterRequest) return;
            filteredData = filteredData.filter(article => ids.has(article.id));
        } catch (error) { if (request === filterRequest) showErrorMessage(error.message); return; }
    }


    // Apply year filter
    if (yearFilter) {
        filteredData = filteredData.filter(article => article.year != null && article.year.toString() === yearFilter);
    }

    // Apply volume filter
    if (volumeFilter) {
        filteredData = filteredData.filter(article => article.volume != null && article.volume.toString() === volumeFilter);
    }

    // Apply issue filter
    if (issueFilter) {
        filteredData = filteredData.filter(article => article.issue != null && article.issue.toString() === issueFilter);
    }

    // Apply process filter
    if (processFilter) {
        filteredData = filteredData.filter(article => matchesProcessFilter(getProcesses(article), processFilter));
    }

    // Apply principle filter
    const principleFilter = filterEls.principle ? filterEls.principle.value : '';
    if (principleFilter) {
        filteredData = filteredData.filter(article => matchesProcessFilter(getPrinciples(article), principleFilter));
    }

    // Apply review status filter
    if (reviewFilter === 'reviewed') {
        filteredData = filteredData.filter(a => isHumanVerified(a));
    } else if (reviewFilter === 'needs-review') {
        // Entries the AI flagged sort first: they are the highest-value review targets.
        filteredData = filteredData
            .filter(a => !isHumanVerified(a))
            .sort((a, b) => (needsHumanCheck(b) ? 1 : 0) - (needsHumanCheck(a) ? 1 : 0));
    }

    populateTable(filteredData);
}

// Debounce function for search
function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

// Statistics calculation
function updateStatistics() {
    const totalArticles = behavioralData.length;
    const allProcesses = new Set();
    behavioralData.forEach(article => {
        getProcesses(article).forEach(p => allProcesses.add(p));
        getPrinciples(article).forEach(p => allProcesses.add(p));
    });
    const uniqueProcesses = allProcesses.size;
    const years = behavioralData.map(a => a.year).filter(y => y != null && y > 0);
    const minYear = years.reduce((m, y) => y < m ? y : m, Infinity);
    const maxYear = years.reduce((m, y) => y > m ? y : m, -Infinity);
    const yearRange = years.length ? `${minYear} - ${maxYear}` : 'N/A';
    const reviewCounts = { none: 0, ai: 0, human1: 0, human2: 0, human3: 0 };
    behavioralData.forEach(article => { reviewCounts[getReviewMapStatus(article)]++; });
    const humanCodedCount = reviewCounts.human1 + reviewCounts.human2 + reviewCounts.human3;

    // Per-journal counts
    const journalCounts = {};
    behavioralData.forEach(a => {
        const j = normalizeJournalKey(a.journal);
        journalCounts[j] = (journalCounts[j] || 0) + 1;
    });

    // Animate the numbers
    animateNumber('total-articles', totalArticles);
    animateNumber('unique-processes', uniqueProcesses);
    document.getElementById('year-range').textContent = yearRange;
    animateNumber('human-coded', humanCodedCount);

    // Render per-journal breakdown below stats grid
    let breakdownEl = document.getElementById('journal-breakdown');
    if (!breakdownEl) {
        breakdownEl = document.createElement('div');
        breakdownEl.id = 'journal-breakdown';
        breakdownEl.style.cssText = 'text-align:center;margin-top:16px;color:var(--text-muted);font-size:0.88rem;';
        document.querySelector('.stats-grid').after(breakdownEl);
    }
    const parts = Object.entries(journalCounts)
        .sort((a, b) => b[1] - a[1])
        .map(([j, c]) => `${j}: ${c.toLocaleString()}`);
    breakdownEl.textContent = parts.join('  ·  ');

    // Review progress bar uses the same staged categories as the article map.
    const completedCount = reviewCounts.human3;
    const startedCount = totalArticles - reviewCounts.none;
    const completedPct = totalArticles > 0 ? ((completedCount / totalArticles) * 100) : 0;
    const startedPct = totalArticles > 0 ? ((startedCount / totalArticles) * 100) : 0;
    const progressEl = document.getElementById('review-progress');
    if (progressEl) {
        progressEl.innerHTML = `
            <h3>Review Progress</h3>
            <div class="progress-bar-container">
                <div class="progress-bar-fill progress-bar-started" id="progress-bar-started" style="width: 0%"></div>
                <div class="progress-bar-fill progress-bar-completed" id="progress-bar-completed" style="width: 0%"></div>
            </div>
            <p class="progress-label">
                <strong>${startedCount.toLocaleString()}</strong> of
                <strong>${totalArticles.toLocaleString()}</strong> entries have coding started
                (<strong>${startedPct.toFixed(1)}%</strong>);
                <strong>${completedCount.toLocaleString()}</strong> have 3+ source-based agreements on the current version
                (<strong>${completedPct.toFixed(1)}%</strong>)
            </p>
            <div class="review-progress-breakdown">
                ${Object.entries(REVIEW_MAP_STATUSES).map(([key, cfg]) => `
                    <span class="review-map-legend-item">
                        <span class="review-map-swatch" style="background:${cfg.color}"></span>
                        ${escapeHtml(cfg.label)}
                        <strong>${(reviewCounts[key] || 0).toLocaleString()}</strong>
                    </span>
                `).join('')}
            </div>
        `;
        requestAnimationFrame(() => {
            const startedFill = document.getElementById('progress-bar-started');
            const completedFill = document.getElementById('progress-bar-completed');
            if (startedFill) startedFill.style.width = startedPct + '%';
            if (completedFill) completedFill.style.width = completedPct + '%';
        });
    }
}

// Number animation for statistics
function animateNumber(elementId, targetNumber) {
    const element = document.getElementById(elementId);
    const startNumber = 0;
    const duration = 1000;
    const startTime = performance.now();
    
    function updateNumber(currentTime) {
        const elapsed = currentTime - startTime;
        const progress = Math.min(elapsed / duration, 1);
        const currentNumber = Math.floor(startNumber + (targetNumber - startNumber) * easeOutCubic(progress));
        
        element.textContent = currentNumber;
        
        if (progress < 1) {
            requestAnimationFrame(updateNumber);
        }
    }
    
    requestAnimationFrame(updateNumber);
}

// Easing function for smooth animation
function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
}

// Modal functionality
function initializeModal() {
    const modal = document.getElementById('add-entry-modal');
    const form = document.getElementById('add-entry-form');
    document.querySelector('.add-entry-btn').addEventListener('click', () => { if (requireSignIn()) openModal(modal); });
    document.querySelector('.close-modal').addEventListener('click', () => closeModal(modal, form));
    window.addEventListener('click', event => { if (event.target === modal) closeModal(modal, form); });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (!requireSignIn()) return;
        const button = form.querySelector('.submit-btn'); button.disabled = true;
        try {
            await CatalogCommunity.propose({ kind: 'new', articleId: null, baseVersion: null,
                patch: readEntryForm('new'), evidence: CatalogCommunity.evidence('new'), outcome: null });
            closeModal(modal, form);
        } catch (error) { showErrorMessage(error.message); }
        finally { button.disabled = false; }
    });
}

// Unified toast notification
function showToast(contentOrMessage, type = 'success', duration = 3000) {
    document.querySelectorAll('.toast').forEach(previous => previous.remove());
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    if (typeof contentOrMessage === 'string') {
        toast.textContent = contentOrMessage;
    } else {
        toast.appendChild(contentOrMessage);
    }
    document.body.appendChild(toast);

    setTimeout(() => {
        toast.classList.add('toast-exit');
        setTimeout(() => {
            if (document.body.contains(toast)) document.body.removeChild(toast);
        }, 500);
    }, duration);
}



function showSuccessMessage(message) {
    showToast(message, 'success', 3000);
}

function showErrorMessage(message) {
    showToast(message, 'error', 5000);
}

// Keyboard shortcuts
document.addEventListener('keydown', function(e) {
    if (new URL(location.href).searchParams.get('coding') === '1' || new URL(location.href).searchParams.get('validate') === '1') return;
    if (document.querySelector('dialog[open]')) return;
    // Ctrl/Cmd + K for search focus
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        document.getElementById('search-input').focus();
    }
    
    // Escape key to close modals
    if (e.key === 'Escape') {
        const modal = document.getElementById('add-entry-modal');
        if (modal.style.display === 'block') {
            closeModal(modal, document.getElementById('add-entry-form'));
        }
        const editModal = document.getElementById('edit-entry-modal');
        if (editModal && editModal.style.display === 'block') {
            closeEditModal();
        }
        const articleDetailModal = document.getElementById('article-detail-modal');
        if (articleDetailModal && articleDetailModal.style.display === 'block') {
            closeArticleDetailModal();
        }
    }
    
    // Ctrl/Cmd + Enter to add new entry (only when not focused on an input or inside a modal)
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        const tag = document.activeElement && document.activeElement.tagName;
        const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
        const inModal = document.activeElement && document.activeElement.closest('.modal');
        if (!inInput && !inModal) {
            e.preventDefault();
            document.querySelector('.add-entry-btn').click();
        }
    }
});

// No popup functions needed - equations render directly in table

// CSV Export functionality
async function exportTableToCSV() {
    const selected = [...currentFilteredData];
    if (!selected.length) { showErrorMessage('No records match the current filters.'); return; }
    const button = document.getElementById('export-csv-btn');
    button.disabled = true;
    const label = button.textContent;
    try {
        const records = [];
        for (let i = 0; i < selected.length; i += 8) {
            button.textContent = 'Exporting ' + i.toLocaleString() + ' / ' + selected.length.toLocaleString();
            records.push(...await Promise.all(selected.slice(i, i + 8).map(a => CatalogCommunity.article(a))));
        }
        const fields = ['id', '_version', 'title', 'journal', 'authors', 'year', 'volume', 'issue', 'pages', 'abstract', 'processes', 'principles', 'static-equation', 'static-equation-definitions', 'recursive-equation', 'recursive-equation-definitions', 'url'];
        const csv = CatalogIntegrity.csvCell;
        const content = [fields.map(csv).join(','), ...records.map(a => fields.map(f => csv(f === 'processes' ? getProcesses(a) : a[f])).join(','))].join('\r\n');
        const url = URL.createObjectURL(new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8' }));
        const link = document.createElement('a'); link.href = url; link.download = 'behavioral-catalog-' + new Date().toISOString().slice(0, 10) + '.csv';
        link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { showErrorMessage('Export failed: ' + error.message); }
    finally { button.disabled = false; button.textContent = label; }
}

// ── Edit Entry Feature ────────────────────────────────────────────────────

function closeEditModal() {
    const modal = document.getElementById('edit-entry-modal');
    if (modal) {
        closeModal(modal, document.getElementById('edit-entry-form'));
    }
}

function closeArticleDetailModal() {
    const modal = document.getElementById('article-detail-modal');
    if (modal) closeModal(modal);
}

async function openEditModal(article) {
    if (!requireSignIn()) return;
    try { article = await CatalogCommunity.article(article); }
    catch (error) { showErrorMessage(error.message); return; }
    editModalOriginalArticle = structuredClone(article);
    document.getElementById('edit-title').value = article.title || '';
    document.getElementById('edit-authors').value = formatAuthorsForInput(article.authors);
    document.getElementById('edit-url').value = article.url || '';
    document.getElementById('edit-journal').value = normalizeJournalKey(article.journal);
    document.getElementById('edit-year').value = article.year || '';
    document.getElementById('edit-volume').value = article.volume || '';
    document.getElementById('edit-issue').value = article.issue || '';
    document.getElementById('edit-pages').value = article.pages || '';
    document.getElementById('edit-abstract').value = article.abstract || '';
    document.getElementById('edit-process').value = formatProcessForInput(getProcesses(article));
    const editPrinciple = document.getElementById('edit-principle');
    if (editPrinciple) editPrinciple.value = formatProcessForInput(getPrinciples(article));
    document.getElementById('edit-static-equation').value = normalizeEqGlobal(article['static-equation']);
    document.getElementById('edit-static-definitions').value = article['static-equation-definitions'] || '';
    document.getElementById('edit-recursive-equation').value = normalizeEqGlobal(article['recursive-equation']);
    document.getElementById('edit-recursive-definitions').value = article['recursive-equation-definitions'] || '';

    document.getElementById('edit-source').value = article.url || '';
    document.getElementById('edit-entry-form')._baseline = readEntryForm('edit');
    openModal(document.getElementById('edit-entry-modal'));
}

function initializeEditModal() {
    const modal = document.getElementById('edit-entry-modal');
    const form = document.getElementById('edit-entry-form');
    document.querySelector('.close-edit-modal').addEventListener('click', closeEditModal);
    window.addEventListener('click', event => { if (event.target === modal) closeEditModal(); });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (!requireSignIn() || !editModalOriginalArticle) return;
        const button = form.querySelector('.submit-btn'); button.disabled = true;
        try {
            const edited = CatalogIntegrity.applyFormChanges(editModalOriginalArticle, form._baseline, readEntryForm('edit'));
            await submitArticleEdit(editModalOriginalArticle, edited, 'edit'); closeEditModal();
        }
        catch (error) { showErrorMessage(error.message); }
        finally { button.disabled = false; }
    });
}
async function submitArticleEdit(original, edited, prefix) {
    const patch = CatalogIntegrity.makePatch(original, edited);
    if (!Object.keys(patch).length) throw new Error('There are no changes to submit.');
    return CatalogCommunity.propose({ kind: 'edit', articleId: original.id, baseVersion: original._version,
        patch, evidence: CatalogCommunity.evidence(prefix), outcome: null });
}

function createEntryCreditContent(article) {
    const names = [].concat(article.legacy_signoffs || []).filter(Boolean);
    if (!names.length && !article.contributor) return '';
    return '<div class="entry-credit">Historical attribution: ' + [article.contributor, ...names].filter(Boolean).map(escapeHtml).join(', ') + '</div>';
}
function renderContributors() { CatalogCommunity.contributors(); }

// ── Review Map ───────────────────────────────────────────────────────────

const REVIEW_MAP_STATUSES = {
    none:   { label: 'No AI review recorded', color: '#3a414b' },
    ai:     { label: 'AI review recorded', color: '#9b7cff' },
    human1: { label: '1 human review',   color: '#d29922' },
    human2: { label: '2 human reviews',  color: '#58a6ff' },
    human3: { label: '3+ human reviews', color: '#3fb950' }
};

// Live data from the database (live deployments): articles with both AI reviews, and the
// number of people who saved a review of each article. Static fields remain the fallback.
const reviewMapLive = { ai: null, reviewers: null, classReviews: null, grade: null, timer: null };

function getReviewMapStatus(article) {
    const count = Math.max(humanSignoffs(article).length, reviewMapLive.reviewers?.get(String(article.id)) || 0);
    if (count >= SIGNOFF_THRESHOLD) return 'human3';
    if (count === 2) return 'human2';
    if (count === 1) return 'human1';
    if (reviewMapLive.ai?.has(String(article.id)) || article['ai-reviewed'] === true || article['ai-signoffs'] > 0) return 'ai';
    return 'none';
}

async function loadLiveReviewMap() {
    if (CatalogCommunity.config.mode !== 'live') return;
    try {
        const [ai, reviewers, classReviews, grade] = await Promise.all([CatalogCommunity.reviewMap('ai'), CatalogCommunity.reviewMap('reviewers'), CatalogCommunity.reviewMap('class').catch(() => null), CatalogCommunity.reviewMap('grade').catch(() => null)]);
        if (Array.isArray(grade)) reviewMapLive.grade = new Set(grade.map(String));
        if (Array.isArray(ai)) reviewMapLive.ai = new Set(ai.map(String));
        if (Array.isArray(classReviews)) reviewMapLive.classReviews = new Set(classReviews.map(String));
        if (reviewers && typeof reviewers === 'object' && !Array.isArray(reviewers)) reviewMapLive.reviewers = new Map(Object.entries(reviewers));
        renderReviewMap();
    } catch (_) { /* Keep the static view if the live map is unavailable. */ }
    if (!reviewMapLive.timer) reviewMapLive.timer = setInterval(refreshLiveReviewers, 60000);
}

async function refreshLiveReviewers() {
    if (document.hidden) return;
    try {
        const [reviewers, grade] = await Promise.all([CatalogCommunity.reviewMap('reviewers'), CatalogCommunity.reviewMap('grade').catch(() => null)]);
        if (Array.isArray(grade)) reviewMapLive.grade = new Set(grade.map(String));
        if (!reviewers || typeof reviewers !== 'object' || Array.isArray(reviewers)) return;
        const next = new Map(Object.entries(reviewers));
        if (JSON.stringify([...next].sort()) === JSON.stringify([...(reviewMapLive.reviewers || new Map())].sort())) return;
        reviewMapLive.reviewers = next; renderReviewMap();
    } catch (_) { /* Try again at the next interval. */ }
}

function initializeReviewMap() {
    const canvas = document.getElementById('review-map-canvas');
    const stage = document.getElementById('review-map-stage');
    if (!canvas || !stage) return;

    canvas.addEventListener('click', handleReviewMapClick);
    canvas.addEventListener('mousemove', handleReviewMapHover);
    canvas.addEventListener('pointerdown', handleReviewMapPointerDown);
    canvas.addEventListener('pointermove', handleReviewMapPointerMove);
    canvas.addEventListener('pointerup', handleReviewMapPointerUp);
    canvas.addEventListener('pointercancel', handleReviewMapPointerUp);
    canvas.addEventListener('lostpointercapture', handleReviewMapPointerUp);
    stage.addEventListener('wheel', handleReviewMapWheel, { passive: false });
    for (const [id, step] of [['map-zoom-in', 1], ['map-zoom-out', -1]]) {
        document.getElementById(id).addEventListener('click', () => {
            reviewMapState.cellSize = Math.min(reviewMapState.maxCellSize, Math.max(reviewMapState.minCellSize, reviewMapState.cellSize + step));
            renderReviewMap();
        });
    }
    document.getElementById('map-reset').addEventListener('click', () => {
        reviewMapState.cellSize = 7; stage.scrollTo(0, 0); renderReviewMap();
    });
    canvas.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', ' '].includes(event.key)) return;
        event.preventDefault();
        const years = reviewMapState.years;
        if (!years.length) return;
        let selected = reviewMapState.selectedArticle;
        let column = selected ? Math.max(0, years.indexOf(Number(selected.year))) : 0;
        let row = selected ? Math.max(0, reviewMapState.articlesByYear.get(years[column]).indexOf(selected)) : 0;
        if (event.key === 'ArrowLeft') column = Math.max(0, column - 1);
        if (event.key === 'ArrowRight') column = Math.min(years.length - 1, column + 1);
        if (event.key === 'ArrowUp') row = Math.max(0, row - 1);
        if (event.key === 'ArrowDown') row++;
        const articles = reviewMapState.articlesByYear.get(years[column]);
        selected = articles[Math.min(row, articles.length - 1)];
        reviewMapState.selectedArticle = selected;
        renderReviewMap();
        document.getElementById('map-selection').textContent = selected.year + ': ' + selected.title;
        const cell = reviewMapState.lastCells.find(c => c.article === selected);
        if (cell) {
            if (cell.y < stage.scrollTop || cell.y + cell.height > stage.scrollTop + stage.clientHeight) stage.scrollTop = Math.max(0, cell.y - stage.clientHeight / 2);
            if (cell.x < stage.scrollLeft || cell.x + cell.width > stage.scrollLeft + stage.clientWidth) stage.scrollLeft = Math.max(0, cell.x - stage.clientWidth / 2);
        }
        if (event.key === 'Enter' || event.key === ' ') openArticleDetailModal(selected);
    });
    window.addEventListener('resize', debounce(renderReviewMap, 150));
    renderReviewMapLegend();
    renderReviewMap();
}

function buildReviewMapGroups() {
    const grouped = new Map();
    behavioralData.forEach(article => {
        if (!article || article.year == null) return;
        const year = Number(article.year);
        if (!Number.isFinite(year)) return;
        if (!grouped.has(year)) grouped.set(year, []);
        grouped.get(year).push(article);
    });

    const years = [...grouped.keys()].sort((a, b) => a - b);
    reviewMapState.years = years;
    reviewMapState.articlesByYear = grouped;
}

function renderReviewMapLegend() {
    const legend = document.getElementById('review-map-legend');
    if (!legend) return;

    const counts = { none: 0, ai: 0, human1: 0, human2: 0, human3: 0 };
    behavioralData.forEach(article => { counts[getReviewMapStatus(article)]++; });

    legend.innerHTML = Object.entries(REVIEW_MAP_STATUSES).map(([key, cfg]) => `
        <span class="review-map-legend-item">
            <span class="review-map-swatch" style="background:${cfg.color}"></span>
            ${escapeHtml(cfg.label)}
            <strong>${(counts[key] || 0).toLocaleString()}</strong>
        </span>
    `).join('') + (reviewMapLive.grade ? `<span class="review-map-legend-item research-grade-legend" title="Two or more people saved identical labels">Research Grade <strong>${reviewMapLive.grade.size.toLocaleString()}</strong></span>` : '');
}

function renderReviewMap() {
    const canvas = document.getElementById('review-map-canvas');
    const stage = document.getElementById('review-map-stage');
    if (!canvas || !stage || !behavioralData.length) return;

    buildReviewMapGroups();
    renderReviewMapLegend();

    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const years = reviewMapState.years;
    const maxRows = years.reduce((max, year) => {
        return Math.max(max, (reviewMapState.articlesByYear.get(year) || []).length);
    }, 0);
    const cell = reviewMapState.cellSize;
    const gap = reviewMapState.gap;
    const rowPitch = cell + gap;
    const visibleWidth = stage.clientWidth || 960;
    const minColPitch = cell + gap;
    const spreadableWidth = Math.max(0, visibleWidth - reviewMapState.paddingLeft - 32);
    const spreadPitch = years.length > 1 ? spreadableWidth / (years.length - 1) : minColPitch;
    const colPitch = Math.max(minColPitch, spreadPitch);
    const naturalWidth = reviewMapState.paddingLeft + Math.max(0, years.length - 1) * colPitch + cell + 28;
    const cssWidth = Math.max(naturalWidth, stage.clientWidth || naturalWidth);
    const cssHeight = reviewMapState.paddingTop + maxRows * rowPitch + 36;

    canvas.style.width = cssWidth + 'px';
    canvas.style.height = cssHeight + 'px';
    canvas.width = Math.ceil(cssWidth * dpr);
    canvas.height = Math.ceil(cssHeight * dpr);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    ctx.font = '11px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#9da5ad';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    reviewMapState.lastCells = [];
    years.forEach((year, colIndex) => {
        const x = reviewMapState.paddingLeft + colIndex * colPitch;
        const articles = reviewMapState.articlesByYear.get(year) || [];
        const labelEvery = colPitch >= 18 ? 1 : colPitch >= 10 ? 2 : 5;
        if (colIndex % labelEvery === 0 || colIndex === years.length - 1) {
            ctx.save();
            ctx.translate(x + cell / 2, 15);
            ctx.rotate(-Math.PI / 4);
            ctx.fillText(String(year), 0, 0);
            ctx.restore();
        }

        articles.forEach((article, rowIndex) => {
            const y = reviewMapState.paddingTop + rowIndex * rowPitch;
            const status = getReviewMapStatus(article);
            ctx.fillStyle = REVIEW_MAP_STATUSES[status].color;
            ctx.fillRect(x, y, cell, cell);

            if (needsHumanCheck(article) && cell >= 5) {
                ctx.strokeStyle = '#ff7b72';
                ctx.lineWidth = 1;
                ctx.strokeRect(x + 0.5, y + 0.5, Math.max(1, cell - 1), Math.max(1, cell - 1));
            }

            if (reviewMapState.selectedArticle === article) {
                ctx.strokeStyle = '#e6edf3';
                ctx.lineWidth = 2;
                ctx.strokeRect(x - 1, y - 1, cell + 2, cell + 2);
            }

            reviewMapState.lastCells.push({ article, x, y, width: cell, height: cell });
        });
    });
}

function handleReviewMapWheel(event) {
    const stage = document.getElementById('review-map-stage');
    if (!stage) return;

    event.preventDefault();
    const oldCellSize = reviewMapState.cellSize;
    const direction = event.deltaY < 0 ? 1 : -1;
    const step = event.shiftKey ? 2 : 1;
    const nextCellSize = Math.max(
        reviewMapState.minCellSize,
        Math.min(reviewMapState.maxCellSize, oldCellSize + direction * step)
    );

    if (nextCellSize === oldCellSize) return;

    const rect = stage.getBoundingClientRect();
    const anchorX = event.clientX - rect.left + stage.scrollLeft;
    const anchorY = event.clientY - rect.top + stage.scrollTop;
    const scale = nextCellSize / oldCellSize;

    reviewMapState.cellSize = nextCellSize;
    renderReviewMap();

    stage.scrollLeft = Math.max(0, anchorX * scale - (event.clientX - rect.left));
    stage.scrollTop = Math.max(0, anchorY * scale - (event.clientY - rect.top));
}

function handleReviewMapPointerDown(event) {
    const stage = document.getElementById('review-map-stage');
    const canvas = document.getElementById('review-map-canvas');
    if (!stage || !canvas || event.button !== 0) return;

    reviewMapState.isPanning = true;
    reviewMapState.suppressNextClick = false;
    reviewMapState.panStartX = event.clientX;
    reviewMapState.panStartY = event.clientY;
    reviewMapState.panStartScrollLeft = stage.scrollLeft;
    reviewMapState.panStartScrollTop = stage.scrollTop;
    stage.classList.add('is-panning');
    canvas.setPointerCapture(event.pointerId);
}

function handleReviewMapPointerMove(event) {
    const stage = document.getElementById('review-map-stage');
    const canvas = document.getElementById('review-map-canvas');
    if (!stage || !canvas || !reviewMapState.isPanning) return;

    const dx = event.clientX - reviewMapState.panStartX;
    const dy = event.clientY - reviewMapState.panStartY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        reviewMapState.suppressNextClick = true;
    }

    stage.scrollLeft = reviewMapState.panStartScrollLeft - dx;
    stage.scrollTop = reviewMapState.panStartScrollTop - dy;
}

function handleReviewMapPointerUp(event) {
    const canvas = document.getElementById('review-map-canvas');
    if (canvas && canvas.hasPointerCapture && canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
    }
    const stage = document.getElementById('review-map-stage');
    if (stage) stage.classList.remove('is-panning');
    reviewMapState.isPanning = false;
}

function findReviewMapCell(event) {
    const canvas = document.getElementById('review-map-canvas');
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    return reviewMapState.lastCells.find(cell =>
        x >= cell.x && x <= cell.x + cell.width &&
        y >= cell.y && y <= cell.y + cell.height
    ) || null;
}

function handleReviewMapHover(event) {
    const canvas = document.getElementById('review-map-canvas');
    if (!canvas) return;
    canvas.dataset.hoveringCell = findReviewMapCell(event) ? 'true' : 'false';
}

function handleReviewMapClick(event) {
    if (reviewMapState.suppressNextClick) {
        reviewMapState.suppressNextClick = false;
        return;
    }
    const hit = findReviewMapCell(event);
    if (!hit) return;
    reviewMapState.selectedArticle = hit.article;
    renderReviewMap();
    openArticleDetailModal(hit.article);
}

function initializeArticleDetailModal() {
    const modal = document.getElementById('article-detail-modal');
    const closeButton = document.querySelector('.close-article-detail-modal');
    if (!modal || !closeButton) return;

    closeButton.addEventListener('click', closeArticleDetailModal);
    window.addEventListener('click', function(event) {
        if (event.target === modal) closeArticleDetailModal();
    });
}
