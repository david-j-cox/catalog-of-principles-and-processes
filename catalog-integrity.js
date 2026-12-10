(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.CatalogIntegrity = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
    'use strict';

    const EDITABLE_FIELDS = Object.freeze([
        'title', 'authors', 'url', 'journal', 'year', 'volume', 'issue', 'pages',
        'abstract', 'process', 'processes', 'principles', 'static-equation',
        'static-equation-definitions', 'recursive-equation', 'recursive-equation-definitions'
    ]);
    const equal = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    const uniqueSignoffs = article => [...new Set(
        (Array.isArray(article.signoffs) ? article.signoffs : [])
            .filter(value => typeof value === 'string' && value.trim())
            .map(value => value.trim().toLowerCase())
    )];

    function findArticle(data, original) {
        const matches = data.map((article, index) => ({ article, index })).filter(({ article }) =>
            original.id ? article.id === original.id :
                article.title === original.title && article.year === original.year &&
                (article.journal || 'JEAB') === (original.journal || 'JEAB'));
        if (matches.length !== 1) throw new Error('This record changed or is ambiguous. Reload it before contributing.');
        return matches[0].index;
    }

    function makePatch(original, edited) {
        return Object.fromEntries(EDITABLE_FIELDS.filter(key =>
            Object.prototype.hasOwnProperty.call(edited, key) && !equal(original[key], edited[key])
        ).map(key => [key, edited[key]]));
    }

    function applyFormChanges(original, before, after) {
        return { ...original, ...Object.fromEntries(Object.entries(after).filter(([key, value]) =>
            EDITABLE_FIELDS.includes(key) && !equal(before[key], value))) };
    }

    function applyCorrection(current, original, edited, reviewer, now = new Date().toISOString()) {
        const patch = makePatch(original, edited);
        const fields = Object.keys(patch);
        if (!fields.length) throw new Error('There are no changes to submit.');
        const conflicts = fields.filter(key => !equal(current[key], original[key]) && !equal(current[key], patch[key]));
        if (conflicts.length) throw new Error(`This record changed (${conflicts.join(', ')}). Reload before submitting.`);
        const next = { ...current, ...patch };
        next.correctors = [...new Set([...(current.correctors || []), reviewer].filter(Boolean))];
        // Old endorsements remain attributable, but never validate changed content.
        if (uniqueSignoffs(current).length || current.reviewed === true) {
            next['review-history'] = [...(current['review-history'] || []), {
                signoffs: uniqueSignoffs(current), reviewed: current.reviewed === true,
                supersededAt: now, changedFields: fields
            }];
        }
        next.signoffs = [];
        next.reviewed = false;
        next['needs-human'] = true;
        return next;
    }

    function addSignoff(current, original, reviewer) {
        if (!reviewer || typeof reviewer !== 'string') throw new Error('Sign in before reviewing.');
        if (EDITABLE_FIELDS.some(key => !equal(current[key], original[key]))) {
            throw new Error('This record changed after you opened it. Reload and review the current version.');
        }
        const signoffs = uniqueSignoffs(current);
        const name = reviewer.trim().toLowerCase();
        if (signoffs.includes(name)) throw new Error('You have already reviewed this version.');
        signoffs.push(name);
        return { ...current, signoffs, reviewed: signoffs.length >= 3 };
    }

    function csvCell(value) {
        let text = Array.isArray(value) ? value.join('; ') : String(value ?? '');
        if (/^\s*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
        return '"' + text.replace(/"/g, '""') + '"';
    }
    function articleSourceUrl(value) {
        if (typeof value !== 'string' || !value.trim()) return null;
        try {
            const url = new URL(value.trim());
            if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
            return url.href;
        } catch (_) { return null; }
    }
    function articleLandingUrl(citation = {}, collectedSourceUrl = null) {
        function readable(value) {
            const safe = articleSourceUrl(value);
            if (!safe) return null;
            const url = new URL(safe);
            if (url.hostname === 'eutils.ncbi.nlm.nih.gov') {
                if (!/^\/entrez\/eutils\/(?:efetch|esummary)\.fcgi$/.test(url.pathname)
                    || url.searchParams.getAll('db').length !== 1 || url.searchParams.getAll('id').length !== 1) return null;
                const database = url.searchParams.get('db'), id = url.searchParams.get('id');
                if (database === 'pubmed' && /^[1-9][0-9]*$/.test(id)) return `https://pubmed.ncbi.nlm.nih.gov/${id}/`;
                if (database === 'pmc' && /^(?:PMC)?[1-9][0-9]*$/i.test(id)) return `https://pmc.ncbi.nlm.nih.gov/articles/PMC${id.replace(/^PMC/i, '')}/`;
                return null; // Never guess one record from an API query or multi-ID response.
            }
            return safe;
        }
        const linked = readable(citation.url);
        if (linked) return linked;
        if (typeof citation.doi === 'string' && /^10\.\d{4,9}\/\S+$/i.test(citation.doi.trim())) {
            return 'https://doi.org/' + citation.doi.trim().split('/').map(encodeURIComponent).join('/');
        }
        return readable(citation.doi) || readable(collectedSourceUrl);
    }
    return { EDITABLE_FIELDS, uniqueSignoffs, findArticle, makePatch, applyFormChanges, applyCorrection, addSignoff, csvCell, articleSourceUrl, articleLandingUrl };
});
