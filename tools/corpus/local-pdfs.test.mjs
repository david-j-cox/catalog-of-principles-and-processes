import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, symlink, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { candidateMatches, filenameCitation, hashPdf, parsePdfMetadata } from './local-pdfs.mjs';

test('only publisher article DOI metadata is an identifier lead', () => {
    const metadata = parsePdfMetadata('<x xmlns:pdfx="http://ns.adobe.com/pdfx/1.3/" xmlns:dc="http://purl.org/dc/elements/1.1/"><pdfx:WPS-ARTICLEDOI>10.1901/jeab.1958.1-15</pdfx:WPS-ARTICLEDOI><pdfx:WPS-JOURNALDOI>10.1002/issue</pdfx:WPS-JOURNALDOI><dc:title><rdf:Alt><rdf:li>A title</rdf:li></rdf:Alt></dc:title><references>10.1901/another</references></x>');
    assert.deepEqual(metadata, { article_dois: ['10.1901/jeab.1958.1-15'], titles: ['A title'] });
    assert.throws(() => parsePdfMetadata('<!DOCTYPE x [<!ENTITY bad "x">]><x>&bad;</x>'), /Invalid/);
    assert.deepEqual(parsePdfMetadata(''), { article_dois: [], titles: [] });
});

test('XMP attributes and alternate namespace prefixes preserve publisher identifiers', () => {
    const result = parsePdfMetadata('<x><rdf:Description xmlns:p="http://ns.adobe.com/pdfx/1.3/" xmlns:d="http://purl.org/dc/elements/1.1/" p:WPS-ARTICLEDOI="10.1901/test" d:title="A title"/><rdf:Description xmlns:p="http://wrong.example/" p:WPS-ARTICLEDOI="10.1901/not-primary"/></x>');
    assert.deepEqual(result, { article_dois: ['10.1901/test'], titles: ['A title'] });
});

test('property-local namespace declarations and rebindings govern XMP identity', () => {
    const result = parsePdfMetadata('<x xmlns:p="http://ns.adobe.com/pdfx/1.3/"><q:WPS-ARTICLEDOI xmlns:q="http://ns.adobe.com/pdfx/1.3/">10.1901/correct</q:WPS-ARTICLEDOI><p:WPS-ARTICLEDOI xmlns:p="http://wrong.example/">10.1901/wrong</p:WPS-ARTICLEDOI><title xmlns="http://purl.org/dc/elements/1.1/">A title</title></x>');
    assert.deepEqual(result, { article_dois: ['10.1901/correct'], titles: ['A title'] });
});

test('filename citation is only a title/year lead', () => {
    assert.deepEqual(filenameCitation('(1958) A title, Author & Other.pdf'), { year: 1958, title: 'A title' });
    assert.deepEqual(filenameCitation('unknown.pdf'), { year: null, title: null });
});

test('all duplicate catalog candidates remain unverified', () => {
    const records = [{ id: 'a', title: 'Some Study', year: 1958 }, { id: 'b', title: 'Some Study', year: 1958 }, { id: 'c', title: 'Some Study', year: 2020 }];
    const matches = candidateMatches(['(1958) Some Study, Test.pdf'], { pages: [] }, records);
    assert.deepEqual(matches.map(item => item.id), ['a', 'b']);
    assert.ok(matches.every(item => item.identity_verified === false));
});

test('header title can repair filename typo only as a candidate, not verification', () => {
    const matches = candidateMatches(['(1958) A misspelling, Test.pdf'], { pages: [{ text: 'A careful full title about behavior' }] }, [{ id: 'a', title: 'A careful full title about behavior', year: 1958 }]);
    assert.equal(matches.length, 1); assert.equal(matches[0].identity_verified, false);
});

test('title only with missing or wrong year is not matched', () => {
    const text = 'A careful full title about behavior';
    assert.deepEqual(candidateMatches(['unknown.pdf'], { pages: [{ text }] }, [{ title: text, year: 1958 }]), []);
});

test('hashing stays within authorized root and rejects symlinks', async () => {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'pdf-inventory-')));
    try {
        const file = path.join(root, 'test.pdf');
        await writeFile(file, '%PDF fixture');
        const first = await hashPdf(file, root);
        assert.equal(first.sha256.length, 64); assert.equal(first.bytes, 12);
        await symlink(file, path.join(root, 'link.pdf'));
        await assert.rejects(hashPdf(path.join(root, 'link.pdf'), root), /regular file/);
        await assert.rejects(hashPdf(file, path.join(root, 'nested')), /outside authorized root/);
    } finally { await rm(root, { recursive: true, force: true }); }
});
