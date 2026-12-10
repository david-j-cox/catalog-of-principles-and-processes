import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify, parseArgs } from 'node:util';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { loadRun, sha256 } from './ledger.mjs';
import { saveOnce } from './queue.mjs';

const execute = promisify(execFile);
const key = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function parsePdfMetadata(xml) {
    if (!xml.trim()) return { article_dois: [], titles: [] };
    assert.ok(!xml.includes('<!ENTITY') && XMLValidator.validate(xml) === true, 'Invalid PDF metadata XML');
    const parsed = new XMLParser({ parseTagValue: false, parseAttributeValue: false, ignoreAttributes: false }).parse(xml);
    const articleDois = new Set(), titles = new Set();
    function strings(value, depth = 0) {
        assert.ok(depth < 80, 'PDF metadata nesting too deep');
        return typeof value === 'string' ? [value] : value && typeof value === 'object'
            ? Object.entries(value).filter(([name]) => !name.startsWith('@_')).flatMap(([, child]) => strings(child, depth + 1)) : [];
    }
    function scope(value, inherited) {
        const result = new Map(inherited);
        if (!value || typeof value !== 'object' || Array.isArray(value)) return result;
        for (const [name, uri] of Object.entries(value)) {
            if (name.startsWith('@_xmlns:')) result.set(name.slice(8), uri);
            else if (name === '@_xmlns') result.set('', uri);
        }
        return result;
    }
    function visit(value, inherited = new Map(), depth = 0) {
        assert.ok(depth < 80, 'PDF metadata nesting too deep');
        if (!value || typeof value !== 'object') return;
        if (Array.isArray(value)) { for (const child of value) visit(child, inherited, depth + 1); return; }
        const namespaces = scope(value, inherited);
        for (const [name, child] of Object.entries(value)) {
            const qualified = name.replace(/^@_/, '');
            const colon = qualified.indexOf(':');
            const prefix = colon < 0 ? '' : qualified.slice(0, colon);
            const local = colon < 0 ? qualified : qualified.slice(colon + 1);
            for (const property of Array.isArray(child) ? child : [child]) {
                const namespace = name.startsWith('@_') ? (prefix ? namespaces.get(prefix) : undefined) : scope(property, namespaces).get(prefix);
                if (namespace === 'http://ns.adobe.com/pdfx/1.3/' && local === 'WPS-ARTICLEDOI') for (const item of strings(property)) {
                    if (/^10\.\d{4,9}\/[^\s"<>?#]+$/i.test(item.trim())) articleDois.add(item.trim().toLowerCase());
                }
                if (namespace === 'http://purl.org/dc/elements/1.1/' && local === 'title') for (const item of strings(property)) if (item.trim()) titles.add(item.trim());
            }
            if (!name.startsWith('@_')) visit(child, namespaces, depth + 1);
        }
    }
    visit(parsed);
    return { article_dois: [...articleDois], titles: [...titles] };
}

export async function readPdfMetadata(file, { includeRaw = false } = {}) {
    const { stdout } = await execute('pdfinfo', ['-meta', file], { timeout: 30000, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8' });
    try { return { ...parsePdfMetadata(stdout), metadata_sha256: sha256(stdout), ...(includeRaw ? { raw_xml: stdout } : {}) }; }
    catch (error) {
        if (includeRaw) { error.raw_xml = stdout; error.metadata_sha256 = sha256(stdout); }
        throw error;
    }
}

export function filenameCitation(filename) {
    const match = path.basename(filename).match(/^\((\d{4})\)\s*(.+)\.pdf$/i);
    if (!match) return { year: null, title: null };
    // A filename is a discovery lead only; its final comma often precedes authors.
    const comma = match[2].lastIndexOf(',');
    return { year: Number(match[1]), title: comma < 0 ? match[2] : match[2].slice(0, comma).trim() };
}

export async function hashPdf(file, root) {
    const resolved = await realpath(file);
    assert.ok(resolved.startsWith(`${root}${path.sep}`), 'PDF resolves outside authorized root');
    const stat = await lstat(file);
    assert.ok(stat.isFile() && !stat.isSymbolicLink(), 'PDF must be a regular file');
    assert.ok(stat.size > 0 && stat.size <= 64 * 1024 * 1024, 'PDF is empty or exceeds 64 MiB');
    const digest = createHash('sha256');
    for await (const chunk of createReadStream(file)) digest.update(chunk);
    return { sha256: digest.digest('hex'), bytes: stat.size };
}

export async function extractPdf(file, { firstPages = null, executable = 'pdftotext' } = {}) {
    assert.ok(firstPages === null || Number.isSafeInteger(firstPages) && firstPages > 0);
    const args = ['-layout', '-enc', 'UTF-8'];
    if (firstPages !== null) args.push('-f', '1', '-l', String(firstPages));
    const { stdout, stderr } = await execute(executable, [...args, file, '-'], {
        timeout: 30000, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8',
    });
    const pages = stdout.split('\f');
    if (pages.at(-1)?.trim() === '') pages.pop();
    return { text: stdout, text_sha256: sha256(stdout),
        pages: pages.map((text, i) => ({ page: i + 1, text })),
        extraction_scope: firstPages === null ? 'all_pdf_pages_text_layer' : `first_${firstPages}_pages_only`,
        warnings: stderr.trim(), gaps: ['identity_not_verified', 'pdf_visuals_not_inspected',
            'pdf_text_layer_may_be_incomplete_or_misordered',
            ...(pages.some(text => !text.trim()) ? ['one_or_more_pages_without_text'] : [])] };
}

export function candidateMatches(paths, extracted, records) {
    const hints = paths.map(filenameCitation);
    const top = key(extracted.pages.slice(0, 2).map(page => page.text).join('\n'));
    return records.flatMap(record => {
        const title = key(record.title);
        const matchesFilename = hints.some(hint => hint.year === Number(record.year) && key(hint.title) === title);
        const matchesHeader = title.length >= 20 && top.includes(title)
            && hints.some(hint => hint.year === Number(record.year));
        return matchesFilename || matchesHeader ? [{ id: record.id, title: record.title, year: record.year,
            reasons: [...(matchesFilename ? ['filename_title_and_year'] : []),
                ...(matchesHeader ? ['title_in_first_two_pages_and_filename_year'] : [])],
            identity_verified: false }] : [];
    });
}

async function filesUnder(root, relative = '') {
    const result = [];
    for (const entry of (await readdir(path.join(root, relative), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
        const file = path.join(relative, entry.name);
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) result.push(...await filesUnder(root, file));
        else if (entry.isFile() && /\.pdf$/i.test(entry.name)) result.push(file);
    }
    return result;
}

export async function inventoryPdfs({ root, runDir, out, extractor = extractPdf }) {
    const authorizedRoot = await realpath(root);
    const run = await loadRun(runDir);
    const files = await filesUnder(authorizedRoot);
    const groups = new Map();
    const failures = [];
    for (const relative of files) {
        try {
            const digest = await hashPdf(path.join(authorizedRoot, relative), authorizedRoot);
            const group = groups.get(digest.sha256) || { ...digest, paths: [] };
            group.paths.push(relative); groups.set(digest.sha256, group);
        } catch (error) { failures.push({ path: relative, stage: 'hash', error: error.message }); }
    }
    let complete = 0;
    for (const group of groups.values()) {
        const file = path.join(authorizedRoot, group.paths[0]);
        const cache = path.join(run.runDir, 'local-pdfs', 'headers', `${group.sha256}.json`);
        try {
            let extracted;
            try {
                const saved = JSON.parse(await readFile(cache, 'utf8'));
                assert.equal(saved.pdf_sha256, group.sha256);
                assert.equal(saved.extraction.text_sha256, sha256(saved.extraction.text));
                extracted = saved.extraction;
            } catch (error) {
                if (error.code !== 'ENOENT') throw error;
                extracted = await extractor(file, { firstPages: 2 });
                assert.equal((await hashPdf(file, authorizedRoot)).sha256, group.sha256, 'PDF changed during extraction');
                await saveOnce(cache, { pdf_sha256: group.sha256, extraction: extracted });
            }
            group.header_path = path.relative(run.runDir, cache);
            group.candidates = candidateMatches(group.paths, extracted, run.records);
            group.text_available = extracted.pages.some(page => page.text.trim());
            group.identity_verified = false;
        } catch (error) {
            group.candidates = []; group.identity_verified = false;
            failures.push({ path: group.paths[0], sha256: group.sha256, stage: 'extract', error: error.message });
        }
        if (++complete % 50 === 0) console.log(JSON.stringify({ event: 'local_pdf_headers', processed: complete, unique_files: groups.size }));
    }
    const entries = [...groups.values()];
    const result = { schema_version: 1, purpose: 'source_discovery_not_review_or_verified_identity',
        root: authorizedRoot, run_id: run.manifest.run_id, source_hash: run.manifest.source_hash,
        files: files.length, unique_pdf_hashes: groups.size,
        duplicate_copies: entries.reduce((sum, group) => sum + group.paths.length - 1, 0),
        candidate_record_count: new Set(entries.flatMap(group => group.candidates.map(item => item.id))).size,
        entries, failures };
    await saveOnce(path.resolve(out), result);
    return { ...result, entries: undefined };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
    const { values } = parseArgs({ options: { root: { type: 'string' }, 'run-dir': { type: 'string' }, out: { type: 'string' } } });
    assert.ok(values.root && values['run-dir'] && values.out, '--root --run-dir --out required');
    inventoryPdfs({ root: values.root, runDir: values['run-dir'], out: values.out })
        .then(result => console.log(JSON.stringify(result, null, 2)))
        .catch(error => { console.error(error.message); process.exitCode = 1; });
}
