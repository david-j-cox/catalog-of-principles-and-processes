/* Terms page: browse the catalog vocabulary. Each term shows the catalog's own definition
   (used for labeling) and short descriptions of how two textbooks treat it, with page
   numbers. Sources are shown side by side; nothing is merged or ranked. Signed-in
   readers can suggest a change, which goes to the operator for review. */
window.CatalogTerms = (() => {
    'use strict';
    const esc = value => escapeHtml(value ?? '');
    const SINGULAR = { process: 'Process', principle: 'Principle', measure: 'Measure', phenomenon: 'Phenomenon', model: 'Model', apparatus: 'Equipment or apparatus' };
    let data = null, loading = null, root = null, query = '', kindFilter = '', open = null, literature = new Map();
    const live = () => window.CatalogCommunity?.config?.mode === 'live';
    const words = text => text.trim().split(/\s+/).filter(Boolean).length;
    const FIELDS = [['authors', 'Authors', 'Skinner, B. F., & Ferster, C. B.'], ['year', 'Year', '1957'], ['title', 'Title', ''], ['container', 'Journal or book title', ''],
        ['publisher', 'Publisher', ''], ['volume', 'Volume', ''], ['issue', 'Issue', ''], ['pages', 'Pages', ''], ['doi', 'DOI', ''], ['isbn', 'ISBN', ''], ['url', 'Link', '']];
    function formatCitation(c) {
        const tail = c.type === 'article' ? `${c.container ? ` <i>${esc(c.container)}</i>` : ''}${c.volume ? `, <i>${esc(c.volume)}</i>` : ''}${c.issue ? `(${esc(c.issue)})` : ''}${c.pages ? `, ${esc(c.pages)}` : ''}.`
            : `${c.container ? ` In <i>${esc(c.container)}</i>${c.pages ? ` (pp. ${esc(c.pages)})` : ''}.` : ''}${c.publisher ? ` ${esc(c.publisher)}.` : ''}`;
        const link = c.doi ? ` <a href="https://doi.org/${encodeURI(c.doi)}" target="_blank" rel="noopener noreferrer">https://doi.org/${esc(c.doi)}</a>` : c.url ? ` <a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.url)}</a>` : '';
        const title = c.type === 'article' ? esc(c.title) : `<i>${esc(c.title)}</i>`;
        const stop = /[.?!]$/.test(c.title || '') ? '' : '.';
        return `${esc(c.authors)}${/\.$/.test(c.authors || '') ? '' : '.'} (${esc(c.year)}). ${title}${stop}${tail}${link}`;
    }
    function literatureHtml(term) {
        const items = literature.get(term.term) || [];
        const list = items.length ? `<ul class="term-sources">${items.map(item => `<li>${item.form === 'quote' ? `<p>“${esc(item.body)}” (p. ${esc(item.page)})</p>` : `<p><span class="term-form">Paraphrase:</span> ${esc(item.body)}</p>`}<p class="term-cite">${formatCitation(item.citation)}</p><p class="term-cite">Added by ${item.contributor ? esc(item.contributor) : 'a contributor'}</p></li>`).join('')}</ul>`
            : '<p class="term-empty">No definitions from the literature have been added yet.</p>';
        return `<h4>From the literature</h4>${list}${live() ? addForm(term.term) : ''}`;
    }
    function addForm(term) {
        return `<details class="term-add" data-term="${esc(term)}"><summary>Add a definition from the literature</summary>
            <form class="community-form term-add-form"><p class="term-cite">Paste a DOI or ISBN to fill in the citation, then check it. You type the definition: a quotation of up to 50 words with its page number, or a paraphrase in your own words. A moderator reviews every addition before it appears.</p>
            <div class="term-lookup"><label>DOI or ISBN<input name="identifier" placeholder="10.1037/h0054367 or 978-0-13-475255-6" autocomplete="off"></label><button type="button" class="coding-copy-evidence term-lookup-btn">Look up</button></div>
            <label>Source type<select name="type"><option value="article">Journal article</option><option value="book">Book</option><option value="chapter">Book chapter</option><option value="other">Other</option></select></label>
            <div class="term-cite-fields">${FIELDS.map(([key, label, hint]) => `<label>${label}<input name="${key}" maxlength="600"${hint ? ` placeholder="${esc(hint)}"` : ''}></label>`).join('')}</div>
            <fieldset class="term-form-choice"><legend>Definition</legend><label><input type="radio" name="form" value="quote" checked> Quotation (up to 50 words)</label><label><input type="radio" name="form" value="paraphrase"> My paraphrase</label></fieldset>
            <label>Definition text<textarea name="body" rows="4" maxlength="1500" required></textarea></label><p class="term-word-count term-cite"></p>
            <label class="term-page">Page<input name="page" maxlength="40" placeholder="e.g., 194"></label>
            <button type="submit" class="submit-btn">Send for review</button><p class="term-add-status" role="status"></p>
            <p class="term-cite">To ask for a definition to be removed, use the contact on the <a href="privacy.html">privacy page</a>.</p></form></details>`;
    }

    const load = () => loading || (loading = fetch('terms-data.json', { headers: { Accept: 'application/json' } })
        .then(response => { if (!response.ok) throw new Error('The term list could not be loaded.'); return response.json(); })
        .then(value => { data = value; return value; }));

    const matches = term => {
        if (kindFilter && term.kind !== kindFilter) return false;
        if (!query) return true;
        const q = query.toLowerCase();
        return [term.term, ...term.aliases, ...term.sources.map(source => source.headword)].some(name => name.toLowerCase().includes(q))
            || (term.definition || '').toLowerCase().includes(q);
    };
    const list = items => items.length ? `<ul>${items.map(item => `<li>${esc(item)}</li>`).join('')}</ul>` : '';
    const citation = source => `${esc(data.books[source.book]?.short || source.book)}, p. ${esc(source.page)}`;
    const usage = term => term.ai_count == null ? '' : `<span class="term-usage" title="Articles where both AI passes used this term">${term.ai_count.toLocaleString()} article${term.ai_count === 1 ? '' : 's'}</span>`;

    function suggestForm(subject) {
        if (window.CatalogCommunity?.config?.mode !== 'live') return '';
        return `<details class="term-suggest" data-subject="${esc(subject)}"><summary>Suggest a change</summary>
            <form class="community-form"><label>What is wrong or missing?<textarea name="problem" rows="3" maxlength="3000" required></textarea></label>
            <label>Suggested wording (optional)<textarea name="suggested" rows="3" maxlength="2000"></textarea></label>
            <button type="submit" class="submit-btn">Send for review</button><p class="term-suggest-status" role="status"></p></form></details>`;
    }

    function termHtml(term) {
        const ours = term.definition
            ? `<p>${esc(term.definition)}</p>${term.use_when.length ? `<h5>Use when</h5>${list(term.use_when)}` : ''}${term.not_when.length ? `<h5>Not when</h5>${list(term.not_when)}` : ''}${term.confusions.length ? `<h5>Do not confuse with</h5><ul>${term.confusions.map(item => `<li><button type="button" class="term-link" data-term="${esc(item.label)}">${esc(item.label)}</button>: ${esc(item.distinction)}</li>`).join('')}</ul>` : ''}`
            : '<p class="term-empty">No catalog definition has been written for this term yet.</p>';
        const books = term.sources.length
            ? `<ul class="term-sources">${term.sources.map(source => `<li><p>${esc(source.description)}</p><p class="term-cite">${citation(source)}${source.headword.toLowerCase() !== term.term.toLowerCase() ? ` · listed under “${esc(source.headword)}”` : ''}</p></li>`).join('')}</ul>`
            : '<p class="term-empty">Neither textbook has an entry for this term.</p>';
        return `<h4>Catalog definition</h4>${ours}<h4>Textbooks</h4>${books}${literatureHtml(term)}${suggestForm(term.term)}`;
    }

    function render() {
        if (!root || !data) return;
        const shown = data.terms.filter(matches);
        root.querySelector('#terms-count').textContent = `${shown.length} of ${data.terms.length} terms`;
        root.querySelector('#terms-list').innerHTML = shown.length ? shown.map(term => `<details class="term-card" data-term="${esc(term.term)}"${open === term.term ? ' open' : ''}>
            <summary><span class="term-name">${esc(term.term)}</span><span class="term-kind" data-kind="${esc(term.kind)}">${esc(SINGULAR[term.kind] || data.kinds[term.kind].name)}</span>${usage(term)}${term.aliases.length ? `<span class="term-aliases">Also: ${esc(term.aliases.join(', '))}</span>` : ''}${literature.get(term.term)?.length ? `<span class="term-usage">${literature.get(term.term).length} from the literature</span>` : ''}</summary>
            <div class="term-body">${open === term.term ? termHtml(term) : ''}</div></details>`).join('') : '<p class="term-empty">No terms match.</p>';
    }

    function setOpen(name, scroll) {
        open = name;
        const url = new URL(location.href);
        if (name) url.searchParams.set('term', name); else url.searchParams.delete('term');
        history.replaceState(null, '', url);
        if (scroll && name) {
            const term = data.terms.find(item => item.term === name);
            if (term && !matches(term)) { query = ''; kindFilter = ''; root.querySelector('#terms-search').value = ''; root.querySelector('#terms-kind').value = ''; }
            render();
            root.querySelector(`.term-card[data-term="${CSS.escape(name)}"]`)?.scrollIntoView({ block: 'start' });
        }
    }

    async function send(form, subject) {
        const status = form.querySelector('.term-suggest-status');
        const problem = form.elements.problem.value.trim(), suggested = form.elements.suggested.value.trim();
        if (!window.CatalogCommunity.user) { window.CatalogCommunity.showAuth(); return; }
        if (problem.length < 20) { status.textContent = 'Describe the problem in at least 20 characters.'; return; }
        form.querySelector('button').disabled = true;
        try {
            await window.CatalogCommunity.terms.dispute({ subject, problem, suggested });
            form.reset(); status.textContent = 'Sent. The operator will review your suggestion.';
            document.dispatchEvent(new CustomEvent('catalog-terms-changed'));
        } catch (error) { status.textContent = error.message; }
        finally { form.querySelector('button').disabled = false; }
    }

    async function lookup(form) {
        const status = form.querySelector('.term-add-status'), raw = form.elements.identifier.value.trim();
        if (!window.CatalogCommunity.user) { window.CatalogCommunity.showAuth(); return; }
        if (!raw) { status.textContent = 'Paste a DOI or ISBN first.'; return; }
        const isbn = /^[\d\s-]{9,17}[\dXx]$/.test(raw) && !raw.startsWith('10.');
        status.textContent = 'Looking up…';
        try {
            const c = await window.CatalogCommunity.definitions.lookup(isbn ? { isbn: raw } : { doi: raw });
            form.elements.type.value = c.type;
            for (const [key] of FIELDS) form.elements[key].value = c[key] || '';
            status.textContent = 'Citation filled in. Check it before sending.';
        } catch (error) { status.textContent = error.message; }
    }
    function syncForm(form) {
        const quote = form.elements.form.value === 'quote', n = words(form.elements.body.value);
        form.querySelector('.term-page').hidden = !quote;
        form.querySelector('.term-word-count').textContent = `${n} word${n === 1 ? '' : 's'}${quote ? ' of 50' : ' (paraphrase, up to 150)'}`;
    }
    async function contribute(form, term) {
        const status = form.querySelector('.term-add-status');
        if (!window.CatalogCommunity.user) { window.CatalogCommunity.showAuth(); return; }
        const quote = form.elements.form.value === 'quote', body = form.elements.body.value.trim(), page = form.elements.page.value.trim();
        if (body.length < 20) { status.textContent = 'Enter the definition (at least 20 characters).'; return; }
        if (quote && words(body) > 50) { status.textContent = 'Quotations are limited to 50 words. Shorten it or choose paraphrase.'; return; }
        if (quote && !page) { status.textContent = 'Add the page number for the quotation.'; return; }
        const citation = { type: form.elements.type.value };
        for (const [key] of FIELDS) citation[key] = form.elements[key].value.trim();
        if (!citation.authors || !/^\d{4}$/.test(citation.year) || !citation.title) { status.textContent = 'The citation needs authors, a four-digit year and a title.'; return; }
        form.querySelector('button[type=submit]').disabled = true;
        try {
            await window.CatalogCommunity.definitions.contribute({ term, form: quote ? 'quote' : 'paraphrase', body, page: quote ? page : null, citation });
            form.reset(); syncForm(form); status.textContent = 'Sent. A moderator will review it before it appears here.';
        } catch (error) { status.textContent = error.message; }
        finally { form.querySelector('button[type=submit]').disabled = false; }
    }
    async function moderatorPanel() {
        const box = root.querySelector('#terms-review');
        const role = window.CatalogCommunity?.user?.role;
        if (!box || !live() || !['moderator', 'admin'].includes(role)) { if (box) box.hidden = true; return; }
        try {
            const result = await window.CatalogCommunity.definitions.review('pending');
            box.hidden = false;
            box.innerHTML = `<summary>Definitions waiting for review (${result.pending_count})</summary>${result.definitions.length ? result.definitions.map(item => `<div class="terms-review-item" data-id="${esc(item.id)}">
                <p><strong>${esc(item.term)}</strong> · ${item.form === 'quote' ? `quotation, p. ${esc(item.page)}` : 'paraphrase'} · from ${item.contributor ? esc(item.contributor) : 'a contributor'}</p>
                <p>${item.form === 'quote' ? `“${esc(item.body)}”` : esc(item.body)}</p><p class="term-cite">${formatCitation(item.citation)}</p>
                <label>Note to the contributor (optional)<input name="note" maxlength="2000"></label>
                <div class="validation-actions"><button type="button" class="submit-btn" data-decide="accepted">Accept</button><button type="button" class="coding-copy-evidence" data-decide="declined">Decline</button></div></div>`).join('') : '<p class="term-empty">Nothing waiting.</p>'}`;
        } catch (error) { box.hidden = false; box.innerHTML = `<summary>Definitions waiting for review</summary><p class="term-empty">${esc(error.message)}</p>`; }
    }
    async function loadLiterature() {
        if (!live()) return;
        try {
            literature = new Map();
            for (const item of await window.CatalogCommunity.definitions.accepted()) literature.set(item.term, [...(literature.get(item.term) || []), item]);
        } catch (_) { /* The page still works without contributed definitions. */ }
    }

    async function start({ container }) {
        if (root === container && data) return;
        root = container;
        root.innerHTML = '<div class="section-header"><h2>Terms</h2><p>The vocabulary used to label articles</p></div><p class="term-empty">Loading terms…</p>';
        try { await Promise.all([load(), loadLiterature()]); } catch (error) { root.querySelector('.term-empty').textContent = error.message; return; }
        root.innerHTML = `<div class="section-header"><h2>Terms</h2><p>The vocabulary used to label articles</p></div>
            <div class="terms-intro"><p>Each term shows the catalog definition that reviewers use when labeling articles, and short descriptions of how two textbooks treat the same idea, with page numbers. The textbook descriptions are written in our own words; read the books for their definitions. Sources are shown side by side and are not merged or ranked. Article counts are articles where both AI passes used the term.</p>
            <p class="term-cite">${Object.values(data.books).map(book => esc(book.reference)).join('<br>')}</p></div>
            <details class="terms-types"><summary>What the six types mean</summary>${Object.entries(data.kinds).map(([key, kind]) => `<div class="terms-type"><h4>${esc(kind.name)}</h4><p>${esc(kind.rule)}</p>${suggestForm(key)}</div>`).join('')}</details>
            <div class="terms-controls"><label class="sr-only" for="terms-search">Search terms</label><input id="terms-search" type="search" placeholder="Search terms, other names or definitions" autocomplete="off">
            <label class="sr-only" for="terms-kind">Type</label><select id="terms-kind" class="filter-select"><option value="">All types</option>${Object.entries(data.kinds).map(([key, kind]) => `<option value="${esc(key)}">${esc(kind.name)}</option>`).join('')}</select>
            <span id="terms-count" class="terms-count" aria-live="polite"></span></div>
            <details id="terms-review" class="terms-types" hidden></details>
            <div id="terms-list" class="terms-list"></div>`;
        root.querySelector('#terms-search').addEventListener('input', event => { query = event.target.value.trim(); render(); });
        root.querySelector('#terms-kind').addEventListener('change', event => { kindFilter = event.target.value; render(); });
        root.addEventListener('toggle', event => {
            const card = event.target.closest?.('.term-card');
            if (!card || event.target !== card) return;
            if (card.open) {
                if (open && open !== card.dataset.term) root.querySelector(`.term-card[data-term="${CSS.escape(open)}"]`)?.removeAttribute('open');
                const term = data.terms.find(item => item.term === card.dataset.term);
                card.querySelector('.term-body').innerHTML = termHtml(term);
                setOpen(term.term, false);
            } else if (open === card.dataset.term) setOpen(null, false);
        }, true);
        root.addEventListener('click', event => {
            const link = event.target.closest('.term-link');
            if (link) setOpen(link.dataset.term, true);
            const find = event.target.closest('.term-lookup-btn');
            if (find) void lookup(find.closest('form'));
            const decide = event.target.closest('[data-decide]');
            if (decide) {
                const item = decide.closest('.terms-review-item');
                decide.disabled = true;
                window.CatalogCommunity.definitions.decide(item.dataset.id, decide.dataset.decide, item.querySelector('input[name=note]').value.trim())
                    .then(async () => { await loadLiterature(); await moderatorPanel(); render(); })
                    .catch(error => { decide.disabled = false; item.insertAdjacentHTML('beforeend', `<p class="term-empty">${esc(error.message)}</p>`); });
            }
        });
        root.addEventListener('input', event => { const form = event.target.closest('.term-add-form'); if (form) syncForm(form); });
        root.addEventListener('change', event => { const form = event.target.closest('.term-add-form'); if (form) syncForm(form); });
        root.addEventListener('submit', event => {
            const add = event.target.closest('.term-add');
            if (add) { event.preventDefault(); void contribute(event.target, add.dataset.term); return; }
            const box = event.target.closest('.term-suggest');
            if (!box) return;
            event.preventDefault();
            void send(event.target, box.dataset.subject);
        });
        void moderatorPanel();
        render();
        const wanted = new URL(location.href).searchParams.get('term');
        if (wanted && data.terms.some(item => item.term === wanted)) setOpen(wanted, true);
    }

    return { start, load };
})();
