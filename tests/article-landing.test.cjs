const test = require('node:test');
const assert = require('node:assert/strict');
const { articleLandingUrl } = require('../catalog-integrity.js');
const collected = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&retmode=xml&tool=behavioral_process_catalog&id=32165180';

test('article navigation prefers the pinned citation link over the collection API', () => {
    const citation = Object.freeze({ url: 'https://doi.org/10.1016/j.beproc.2020.104103', doi: '10.1016/j.beproc.2020.104103' });
    assert.equal(articleLandingUrl(citation, collected), citation.url);
    assert.equal(collected.includes('retmode=xml'), true);
    assert.equal(citation.doi, '10.1016/j.beproc.2020.104103');
});
test('source-only PubMed and PMC API links use readable record pages with the same identifier', () => {
    assert.equal(articleLandingUrl({}, collected), 'https://pubmed.ncbi.nlm.nih.gov/32165180/');
    assert.equal(articleLandingUrl({}, 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id=PMC12345'), 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12345/');
});
test('an exact DOI is a readable fallback without inventing a new identifier', () => {
    assert.equal(articleLandingUrl({ doi: '10.1016/j.beproc.2020.104103' }, collected), 'https://doi.org/10.1016/j.beproc.2020.104103');
    assert.equal(articleLandingUrl({ doi: '10.1234/suffix?query#fragment' }), 'https://doi.org/10.1234/suffix%3Fquery%23fragment');
});
test('ambiguous collection queries are held rather than picking an article', () => {
    for (const query of ['db=pubmed&id=123,456', 'db=pubmed&id=123&id=456', 'db=pubmed&db=pmc&id=123', 'db=pubmed&id=0', 'db=other&id=123']) {
        assert.equal(articleLandingUrl({}, 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?' + query), null);
    }
    assert.equal(articleLandingUrl({}, 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=foo'), null);
});
test('navigation rejects unsafe schemes and credentials while preserving ordinary publisher URLs', () => {
    for (const value of ['javascript:alert(1)', 'file:///private/source.xml', 'https://user:password@example.test/paper']) assert.equal(articleLandingUrl({ url: value }), null);
    assert.equal(articleLandingUrl({ url: 'https://journal.example/article?version=2' }), 'https://journal.example/article?version=2');
});
