const test = require('node:test');
const assert = require('node:assert/strict');
const { makePatch, applyFormChanges, applyCorrection, addSignoff, findArticle, uniqueSignoffs } = require('../catalog-integrity.js');
const article = () => ({ id: 'a', title: 'An article', year: 2000, journal: 'JEAB', processes: ['Extinction'], pages: '1-5', signoffs: ['alice'] });
test('source article links accept only absolute web URLs without credentials', () => {
    const { articleSourceUrl } = require('../catalog-integrity.js');
    assert.equal(articleSourceUrl(' https://doi.org/10.1901/jeab.1958.1-123 '), 'https://doi.org/10.1901/jeab.1958.1-123');
    assert.equal(articleSourceUrl('http://journal.example/paper'), 'http://journal.example/paper');
    for (const value of ['', null, undefined, {}, '/article', '//example.com', 'javascript:alert(1)', 'data:text/html,test', 'file:///tmp/article', 'https://user:secret@example.com', 'https://']) {
        assert.equal(articleSourceUrl(value), null);
    }
});
test('form normalization cannot alter untouched legacy fields', () => {
    const original = { ...article(), journal: 'Journal of the Experimental Analysis of Behavior', authors: 'Smith, A.', process: 'Extinction', issue: '1-2' };
    const rendered = { ...original, journal: 'JEAB', authors: ['Smith, A.'], process: ['Extinction'] };
    const next = applyFormChanges(original, rendered, { ...rendered, title: 'Corrected title' });
    assert.deepEqual(makePatch(original, next), { title: 'Corrected title' });
    assert.deepEqual(makePatch(original, applyFormChanges(original, rendered, rendered)), {});
});
test('CSV neutralizes formulas and escapes quotes', () => {
    const { csvCell } = require('../catalog-integrity.js');
    assert.equal(csvCell('=1+1'), '"\'=1+1"');
    assert.equal(csvCell('  +SUM(A1)'), '"\'  +SUM(A1)"');
    assert.equal(csvCell('an "article"'), '"an ""article"""');
});

test('a stale edit preserves newer untouched fields and archives endorsements', () => {
    const original = article();
    const current = { ...original, processes: ['Reinforcement'], signoffs: ['alice', 'bob'] };
    const next = applyCorrection(current, original, { ...original, pages: '1-6' }, 'carol', '2026-09-12');
    assert.deepEqual(next.processes, ['Reinforcement']);
    assert.equal(next.pages, '1-6');
    assert.deepEqual(next.signoffs, []);
    assert.equal(next.reviewed, false);
    assert.deepEqual(next['review-history'][0].signoffs, ['alice', 'bob']);
    assert.deepEqual(current.signoffs, ['alice', 'bob']);
});
test('overlapping stale edits require reconciliation', () => {
    assert.throws(() => applyCorrection({ ...article(), pages: '2-8' }, article(), { ...article(), pages: '1-6' }, 'bob'), /record changed/);
});
test('a stale page cannot append an existing signoff or inflate the threshold', () => {
    const current = { ...article(), signoffs: ['alice', 'bob'] };
    assert.throws(() => addSignoff(current, article(), 'BOB'), /already reviewed/);
    assert.deepEqual(current.signoffs, ['alice', 'bob']);
});
test('review applies only to the content the reviewer saw', () => {
    assert.throws(() => addSignoff({ ...article(), processes: ['New label'] }, article(), 'bob'), /record changed/);
});
test('only three distinct reviewers reach the threshold', () => {
    const current = { ...article(), signoffs: ['alice', 'Alice', 'bob'] };
    assert.deepEqual(uniqueSignoffs(current), ['alice', 'bob']);
    assert.equal(addSignoff(current, article(), 'carol').reviewed, true);
});
test('client edits cannot forge provenance, IDs or signoffs', () => {
    assert.deepEqual(makePatch(article(), { ...article(), id: 'other', signoffs: ['fake'], reviewed: true, contributor: 'fake' }), {});
});
test('identity survives title changes, and ambiguous legacy matching fails closed', () => {
    assert.equal(findArticle([{ ...article(), title: 'Corrected title' }], article()), 0);
    const legacy = { title: 'Same', year: 2000 };
    assert.throws(() => findArticle([legacy, legacy], legacy), /ambiguous/);
});
