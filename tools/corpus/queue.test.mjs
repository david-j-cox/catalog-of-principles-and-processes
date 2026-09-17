import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRun, status } from './ledger.mjs';
import { collectBatch, makePacket, ingestBatch, saveOnce } from './queue.mjs';

const ID = '08c75aed-aae9-4afd-ba1a-2698fc2fe0c1';
const SECOND = '58b95aae-3378-481d-8e8b-ff5f9b76983b';
const json = value => `${JSON.stringify(value, null, 2)}\n`;

async function fixture(t) {
    const root = await mkdtemp(path.join(os.tmpdir(), 'corpus-queue-test-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const sourcePath = path.join(root, 'data.json');
    const taxonomyPath = path.join(root, 'taxonomy.json');
    const protocolPath = path.join(root, 'protocol.md');
    await writeFile(sourcePath, json([ID, SECOND].map(id => ({ id, title: `Synthetic ${id}`, year: 2000,
        abstract: 'UNVERIFIED CATALOG TEXT', excluded: true, processes: ['LEGACY TAG'], 'ai-reviewed': true, signoffs: ['Legacy human'] }))));
    await writeFile(taxonomyPath, json({ kinds: { Extinction: 'process' } }));
    await writeFile(protocolPath, '# Synthetic protocol\n');
    const runDir = path.join(root, 'run');
    const run = await createRun({ runDir, sourcePath, taxonomyPath, protocolPath });
    const collector = async () => ({ evidence_basis: 'unavailable', sources: [], attempts: [{ outcome: 'fixture_unavailable' }], gaps: ['Synthetic missing source.'] });
    return { root, runDir, run, collector };
}

async function packet(f, stage, ids = [ID]) {
    const out = path.join(f.root, `${stage}-${ids.length}.json`);
    await makePacket({ runDir: f.runDir, stage, ids, out });
    return { out, data: JSON.parse(await readFile(out, 'utf8')) };
}

function output(p, reviewer) {
    return p.data.records.map(item => ({ id: item.id, run_id: p.data.run_id,
        source_hash: item.source_hash, taxonomy_hash: p.data.taxonomy_hash, protocol_hash: p.data.protocol_hash,
        evidence_hash: item.evidence_hash, reviewer_id: reviewer, stage: p.data.stage,
        evidence_basis: item.evidence.evidence_basis, decision: 'needs_human', processes: [], principles: [], other_tags: [],
        empirical_status: 'uncertain', exclusion_reason: null,
        operations_summary: 'Synthetic fixture has no primary operations text to inspect.',
        rationale: 'Neither operations nor results can be established without an identity-matched primary source.',
        gaps: ['Obtain the primary source for this synthetic fixture.'],
        ...(p.data.stage === 'C' ? { result_hashes: item.result_hashes } : { blind: true }) }));
}

async function ingest(f, p, rows, reviewerId) {
    const file = path.join(f.root, `incoming-${p.data.stage}.json`);
    await writeFile(file, json(rows));
    return ingestBatch({ runDir: f.runDir, packetPath: p.out, file, reviewerId });
}

test('bounded collection is resumable and never overwrites source or records reviews', async t => {
    const f = await fixture(t);
    let calls = 0;
    const options = { runDir: f.runDir, delayMs: 0, limit: 1, collector: async record => { calls++; return f.collector(record); } };
    assert.equal((await collectBatch(options))[0].id, ID);
    assert.equal((await collectBatch({ ...options, ids: [ID] }))[0].cached, true);
    assert.equal(calls, 1);
    assert.equal((await collectBatch(options))[0].id, SECOND);
    assert.deepEqual(await collectBatch(options), []);
    assert.equal(calls, 2);
    assert.equal((await status(f.runDir)).adjudicated, 0);
    assert.equal(f.run.records[0]['ai-reviewed'], true);
    for (const limit of [0, -1, 101, NaN, Infinity, 1.5]) await assert.rejects(collectBatch({ ...options, limit }), /limit/);
});

test('A/B packets contain evidence but never legacy tags, flags, signoffs or unverified catalog abstracts', async t => {
    const f = await fixture(t);
    await collectBatch({ ...f, ids: [ID], delayMs: 0 });
    for (const stage of ['A', 'B']) {
        const p = await packet(f, stage);
        assert.deepEqual(p.data.records[0].citation, { id: ID, title: `Synthetic ${ID}`, year: 2000 });
        const text = JSON.stringify(p.data);
        for (const forbidden of ['LEGACY TAG', 'Legacy human', 'UNVERIFIED CATALOG TEXT', 'ai-reviewed', 'excluded']) assert.ok(!text.includes(forbidden));
    }
    await assert.rejects(makePacket({ runDir: f.runDir, stage: 'C', ids: [ID], out: path.join(f.root, 'premature.json') }), /ENOENT/);
});

test('collector cannot smuggle legacy classifications into blind source artifacts', async t => {
    const f = await fixture(t);
    await assert.rejects(collectBatch({ ...f, ids: [ID], delayMs: 0, collector: async record => ({ evidence_basis: 'unavailable', sources: [], article: record }) }), /forbidden field/);
    assert.deepEqual(await readdir(path.join(f.runDir, 'evidence')), []);
});

test('ingest rejects missing, duplicate, unexpected, stale and wrong-reviewer rows before saving any', async t => {
    const f = await fixture(t);
    await collectBatch({ ...f, delayMs: 0 });
    const p = await packet(f, 'A', [ID, SECOND]);
    const good = output(p, 'reviewer-A');
    for (const rows of [good.slice(0, 1), [good[0], good[0]], [good[0], { ...good[1], id: '00000000-0000-4000-8000-000000000000' }], [good[0], { ...good[1], reviewer_id: 'reviewer-B' }], [good[0], { ...good[1], evidence_hash: '0'.repeat(64) }], [good[0], { ...good[1], decision: 'supported' }]]) {
        await assert.rejects(ingest(f, p, rows, 'reviewer-A'));
        assert.deepEqual(await readdir(path.join(f.runDir, 'reviews', 'A')), []);
    }
    await ingest(f, p, good, 'reviewer-A');
    assert.equal((await status(f.runDir)).stages.A, 2);
    await ingest(f, p, good, 'reviewer-A');
    assert.equal((await status(f.runDir)).stages.A, 2);
});

test('C receives sealed A/B plus legacy; all three roles remain distinct and result-bound', async t => {
    const f = await fixture(t);
    await collectBatch({ ...f, ids: [ID], delayMs: 0 });
    for (const stage of ['A', 'B']) {
        const p = await packet(f, stage);
        await ingest(f, p, output(p, `reviewer-${stage}`), `reviewer-${stage}`);
    }
    const c = await packet(f, 'C');
    assert.equal(c.data.records[0].legacy['ai-reviewed'], true);
    assert.equal(c.data.records[0].reviews.A.reviewer_id, 'reviewer-A');
    assert.match(c.data.records[0].result_hashes.B, /^[a-f0-9]{64}$/);
    await assert.rejects(ingest(f, c, output(c, 'reviewer-A'), 'reviewer-A'), /Reviewer IDs/);
    await ingest(f, c, output(c, 'reviewer-C'), 'reviewer-C');
    const report = await status(f.runDir);
    assert.equal(report.adjudicated, 1);
    assert.equal(report.pending, 1);
    assert.equal(report.complete, false);
});

test('immutable packets reject changed output rather than destroying evidence', async t => {
    const f = await fixture(t);
    const file = path.join(f.root, 'artifact.json');
    await saveOnce(file, { value: 1 });
    await saveOnce(file, { value: 1 });
    await assert.rejects(saveOnce(file, { value: 2 }), /Conflicting artifact/);
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { value: 1 });
});
