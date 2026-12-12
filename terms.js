/* Terms page: browse the catalog vocabulary. Each term shows the catalog's own definition
   (used for labeling) and short descriptions of how two textbooks treat it, with page
   numbers. Sources are shown side by side; nothing is merged or ranked. Signed-in
   readers can suggest a change, which goes to the operator for review. */
window.CatalogTerms = (() => {
    'use strict';
    const esc = value => escapeHtml(value ?? '');
    const SINGULAR = { process: 'Process', principle: 'Principle', measure: 'Measure', phenomenon: 'Phenomenon', model: 'Model', apparatus: 'Equipment or apparatus' };
    let data = null, loading = null, root = null, query = '', kindFilter = '', open = null;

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
        return `<h4>Catalog definition</h4>${ours}<h4>Textbooks</h4>${books}${suggestForm(term.term)}`;
    }

    function render() {
        if (!root || !data) return;
        const shown = data.terms.filter(matches);
        root.querySelector('#terms-count').textContent = `${shown.length} of ${data.terms.length} terms`;
        root.querySelector('#terms-list').innerHTML = shown.length ? shown.map(term => `<details class="term-card" data-term="${esc(term.term)}"${open === term.term ? ' open' : ''}>
            <summary><span class="term-name">${esc(term.term)}</span><span class="term-kind" data-kind="${esc(term.kind)}">${esc(SINGULAR[term.kind] || data.kinds[term.kind].name)}</span>${usage(term)}${term.aliases.length ? `<span class="term-aliases">Also: ${esc(term.aliases.join(', '))}</span>` : ''}</summary>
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

    async function start({ container }) {
        if (root === container && data) return;
        root = container;
        root.innerHTML = '<div class="section-header"><h2>Terms</h2><p>The vocabulary used to label articles</p></div><p class="term-empty">Loading terms…</p>';
        try { await load(); } catch (error) { root.querySelector('.term-empty').textContent = error.message; return; }
        root.innerHTML = `<div class="section-header"><h2>Terms</h2><p>The vocabulary used to label articles</p></div>
            <div class="terms-intro"><p>Each term shows the catalog definition that reviewers use when labeling articles, and short descriptions of how two textbooks treat the same idea, with page numbers. The textbook descriptions are written in our own words; read the books for their definitions. Sources are shown side by side and are not merged or ranked. Article counts are articles where both AI passes used the term.</p>
            <p class="term-cite">${Object.values(data.books).map(book => esc(book.reference)).join('<br>')}</p></div>
            <details class="terms-types"><summary>What the six types mean</summary>${Object.entries(data.kinds).map(([key, kind]) => `<div class="terms-type"><h4>${esc(kind.name)}</h4><p>${esc(kind.rule)}</p>${suggestForm(key)}</div>`).join('')}</details>
            <div class="terms-controls"><label class="sr-only" for="terms-search">Search terms</label><input id="terms-search" type="search" placeholder="Search terms, other names or definitions" autocomplete="off">
            <label class="sr-only" for="terms-kind">Type</label><select id="terms-kind" class="filter-select"><option value="">All types</option>${Object.entries(data.kinds).map(([key, kind]) => `<option value="${esc(key)}">${esc(kind.name)}</option>`).join('')}</select>
            <span id="terms-count" class="terms-count" aria-live="polite"></span></div>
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
        });
        root.addEventListener('submit', event => {
            const box = event.target.closest('.term-suggest');
            if (!box) return;
            event.preventDefault();
            void send(event.target, box.dataset.subject);
        });
        render();
        const wanted = new URL(location.href).searchParams.get('term');
        if (wanted && data.terms.some(item => item.term === wanted)) setOpen(wanted, true);
    }

    return { start, load };
})();
