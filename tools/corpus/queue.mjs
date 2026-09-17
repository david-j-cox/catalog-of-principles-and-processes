import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, link, unlink, lstat } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { loadRun, sourceHash, sha256, UUID, validateReview, writeReview } from './ledger.mjs';

const json = value => Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
const citationFields = ['id', 'title', 'authors', 'year', 'journal', 'volume', 'issue', 'pages', 'url'];
const forbiddenBlindFields = new Set(['legacy', 'reviews', 'reviewed', 'signoffs', 'ai-reviewed', 'ai-signoffs', 'needs-human', 'excluded', 'processes', 'principles', 'topics']);

function assertBlind(value) {
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
        assert.ok(!forbiddenBlindFields.has(key), `Blind evidence contains forbidden field: ${key}`);
        assertBlind(child);
    }
}

async function readOptional(file) {
    try {
        assert.ok((await lstat(file)).isFile() && !(await lstat(file)).isSymbolicLink(), 'Expected a regular artifact');
        return await readFile(file);
    } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

export async function saveOnce(file, value) {
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    assert.ok(!(await lstat(path.dirname(file))).isSymbolicLink(), 'Artifact directory cannot be a symlink');
    const temporary = path.join(path.dirname(file), `.tmp-${randomUUID()}`);
    const data = json(value);
    await writeFile(temporary, data, { flag: 'wx', mode: 0o600 });
    try {
        try { await link(temporary, file); }
        catch (error) {
            if (error.code !== 'EEXIST') throw error;
            assert.deepEqual(await readOptional(file), data, 'Conflicting artifact; preserve and adjudicate, never overwrite');
        }
    } finally { await unlink(temporary); }
    return { path: file, sha256: sha256(data) };
}

function select(run, ids, limit) {
    assert.ok(Number.isSafeInteger(limit) && limit > 0 && limit <= 100, 'Batch limit must be 1..100');
    if (!ids) return run.manifest.records.slice(0, limit);
    assert.ok(ids.length > 0 && ids.length <= 100 && new Set(ids).size === ids.length, 'Unique batch UUIDs required');
    const entries = new Map(run.manifest.records.map(entry => [entry.id, entry]));
    return ids.map(id => { assert.ok(UUID.test(id) && entries.has(id), 'Unknown batch UUID'); return entries.get(id); });
}

export async function collectBatch({ runDir, ids, limit = 10, delayMs = 500, collector }) {
    assert.ok(Number.isSafeInteger(limit) && limit > 0 && limit <= 100, 'Batch limit must be 1..100');
    assert.ok(Number.isFinite(delayMs) && delayMs >= 0 && delayMs <= 60000, 'Invalid collection delay');
    const run = await loadRun(runDir);
    const records = new Map(run.records.map(record => [record.id, record]));
    if (!collector) collector = (await import('./sources.mjs')).collectEvidence;
    let candidates;
    if (ids) candidates = select(run, ids, limit);
    else {
        candidates = [];
        for (const entry of run.manifest.records) {
            if (!await readOptional(path.join(run.runDir, 'evidence', `${entry.id}.json`))) candidates.push(entry);
            if (candidates.length === limit) break;
        }
    }
    const results = [];
    for (const entry of candidates) {
        const file = path.join(run.runDir, 'evidence', `${entry.id}.json`);
        const existing = await readOptional(file);
        if (existing) {
            const evidence = JSON.parse(existing);
            assert.equal(evidence.id, entry.id); assert.equal(evidence.source_hash, entry.source_hash);
            results.push({ id: entry.id, cached: true, basis: evidence.evidence_basis });
            continue;
        }
        const record = records.get(entry.id);
        assert.equal(sourceHash(record), entry.source_hash);
        const collected = await collector(record);
        assertBlind(collected);
        const evidence = { ...collected, id: entry.id, run_id: run.manifest.run_id,
            source_hash: entry.source_hash, taxonomy_hash: run.manifest.taxonomy_hash,
            protocol_hash: run.manifest.protocol_hash,
            ...(run.manifest.codebook_hash ? { codebook_hash: run.manifest.codebook_hash } : {}) };
        assert.ok(['full_text', 'verified_abstract', 'stored_abstract', 'title_only', 'unavailable'].includes(evidence.evidence_basis), 'Collector must declare its actual evidence tier');
        await saveOnce(file, evidence);
        results.push({ id: entry.id, cached: false, basis: evidence.evidence_basis });
        console.log(JSON.stringify({ event: 'evidence_saved', ...results.at(-1) }));
        if (delayMs) await new Promise(resolve => setTimeout(resolve, delayMs));
    }
    return results;
}

export async function makePacket({ runDir, stage, ids, out, limit = 10 }) {
    assert.ok(['A', 'B', 'C'].includes(stage));
    const run = await loadRun(runDir);
    const records = new Map(run.records.map(record => [record.id, record]));
    const entries = select(run, ids, limit);
    const packet = { schema_version: 1, run_id: run.manifest.run_id, stage,
        taxonomy_hash: run.manifest.taxonomy_hash, protocol_hash: run.manifest.protocol_hash,
        ...(run.manifest.codebook_hash ? { codebook_hash: run.manifest.codebook_hash } : {}),
        protocol: run.protocol, taxonomy: run.taxonomy, codebook: run.codebook, records: [] };
    for (const entry of entries) {
        const original = records.get(entry.id);
        const evidenceBytes = await readFile(path.join(run.runDir, 'evidence', `${entry.id}.json`));
        const evidence = JSON.parse(evidenceBytes);
        assert.equal(evidence.id, entry.id); assert.equal(evidence.source_hash, entry.source_hash);
        assertBlind(evidence);
        const item = { id: entry.id, source_hash: entry.source_hash, evidence_hash: sha256(evidenceBytes),
            citation: Object.fromEntries(citationFields.filter(field => Object.hasOwn(original, field)).map(field => [field, original[field]])), evidence };
        if (stage === 'C') {
            item.reviews = {}; item.result_hashes = {};
            for (const priorStage of ['A', 'B']) {
                const file = path.join(run.runDir, 'reviews', priorStage, `${entry.id}.json`);
                const data = await readFile(file); const review = JSON.parse(data);
                await validateReview(run.runDir, priorStage, review);
                assert.equal((await readFile(file.replace(/\.json$/, '.sha256'), 'utf8')), `${sha256(data)}\n`);
                item.reviews[priorStage] = review; item.result_hashes[priorStage] = sha256(data);
            }
            item.legacy = Object.fromEntries(['process', 'processes', 'principles', 'topics', 'excluded', 'signoffs', 'reviewed', 'ai-reviewed', 'ai-signoffs', 'needs-human'].filter(field => Object.hasOwn(original, field)).map(field => [field, original[field]]));
        }
        packet.records.push(item);
    }
    const receipt = await saveOnce(path.resolve(out), packet);
    return { ...receipt, ids: entries.map(entry => entry.id), stage };
}

export async function ingestBatch({ runDir, packetPath, file, reviewerId }) {
    assert.ok(typeof reviewerId === 'string' && reviewerId.trim());
    const packet = JSON.parse(await readFile(packetPath, 'utf8'));
    const run = await loadRun(runDir);
    assert.equal(packet.run_id, run.manifest.run_id);
    assert.ok(['A', 'B', 'C'].includes(packet.stage));
    for (const key of ['taxonomy_hash', 'protocol_hash', 'codebook_hash']) assert.equal(packet[key], run.manifest[key], `Stale packet ${key}`);
    const input = (await readFile(file, 'utf8')).trim();
    const rows = input.startsWith('[') ? JSON.parse(input) : input.split('\n').filter(line => line.trim()).map(line => JSON.parse(line));
    assert.ok(Array.isArray(rows) && rows.length > 0);
    const expected = packet.records.map(record => record.id).sort();
    assert.equal(new Set(rows.map(row => row.id)).size, rows.length, 'Duplicate reviewer output');
    assert.deepEqual(rows.map(row => row.id).sort(), expected, 'Missing or unexpected reviewer output');
    for (const row of rows) {
        assert.equal(row.reviewer_id, reviewerId, 'Reviewer does not match dispatched assignment');
        assert.equal(row.evidence_hash, packet.records.find(record => record.id === row.id).evidence_hash);
        await validateReview(run.runDir, packet.stage, row);
    }
    const receipts = [];
    for (const row of rows) receipts.push(await writeReview(run.runDir, packet.stage, row));
    return receipts;
}

async function main() {
    const command = process.argv[2];
    const { values } = parseArgs({ args: process.argv.slice(3), options: {
        'run-dir': { type: 'string' }, ids: { type: 'string' }, limit: { type: 'string', default: '10' },
        stage: { type: 'string' }, out: { type: 'string' }, packet: { type: 'string' },
        file: { type: 'string' }, reviewer: { type: 'string' },
    }, strict: true });
    assert.ok(values['run-dir'], '--run-dir is required');
    const base = { runDir: values['run-dir'], ids: values.ids?.split(','), limit: Number(values.limit) };
    let result;
    if (command === 'collect') result = await collectBatch(base);
    else if (command === 'packet') result = await makePacket({ ...base, stage: values.stage, out: values.out });
    else if (command === 'ingest') result = await ingestBatch({ ...base, packetPath: values.packet, file: values.file, reviewerId: values.reviewer });
    else throw new Error('Use collect, packet, or ingest');
    console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
    main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
