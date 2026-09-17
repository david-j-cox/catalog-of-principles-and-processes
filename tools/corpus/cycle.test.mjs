import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, realpath, rm, stat, symlink, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRun, status, sha256, writeReview } from './ledger.mjs';
import { collectBatch, makePacket, ingestBatch } from './queue.mjs';
import { runCycle } from './cycle.mjs';

const json = value => `${JSON.stringify(value, null, 2)}\n`;
const readJson = async file => JSON.parse(await readFile(file, 'utf8'));
const primary = () => ({ evidence_basis: 'full_text', sources: [{ source_id: 'synthetic-primary', evidence_basis: 'full_text',
    text: 'Synthetic Experiment 1, Methods: reinforcement was discontinued. Results: responding decreased.',
    identity: { verified: true } }], attempts: [{ outcome: 'full_text', http_status: 200 }], gaps: [] });

function rows(packet, reviewerId) {
    const limited = !['full_text', 'verified_abstract'].includes(packet.records[0].evidence.evidence_basis);
    return packet.records.map(item => ({ id: item.id, run_id: packet.run_id,
        source_hash: item.source_hash, taxonomy_hash: packet.taxonomy_hash, protocol_hash: packet.protocol_hash,
        ...(packet.codebook_hash ? { codebook_hash: packet.codebook_hash } : {}),
        evidence_hash: item.evidence_hash, reviewer_id: reviewerId, stage: packet.stage,
        evidence_basis: item.evidence.evidence_basis,
        decision: limited ? 'needs_human' : item.evidence.evidence_basis === 'full_text' ? 'supported' : 'provisional',
        processes: limited ? [] : [{ label: 'Extinction', rationale: 'Previously arranged reinforcement was discontinued.',
            locator: 'Experiment 1, Methods', role: 'focal', finding: 'implemented', evidence_reference: 'synthetic-primary' }],
        principles: [], other_tags: [], empirical_status: limited ? 'uncertain' : 'empirical', exclusion_reason: null,
        operations_summary: limited ? 'Source operations cannot be assessed from the synthetic citation.' : 'Experiment 1 discontinued reinforcement.',
        rationale: limited ? 'Obtain the identity-matched primary article before assessing its operations.'
            : 'The synthetic Methods explicitly discontinue reinforcement; no other canonical operation or principle is established.',
        gaps: item.evidence.evidence_basis === 'full_text' ? [] : ['Obtain and inspect the full primary article.'],
        ...(packet.stage === 'C' ? { result_hashes: item.result_hashes } : { blind: true }) }));
}

async function fixture(t, count = 3) {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'corpus-cycle-test-')));
    t.after(() => rm(root, { recursive: true, force: true }));
    const ids = Array.from({ length: count }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`);
    const sourcePath = path.join(root, 'source.json'), taxonomyPath = path.join(root, 'taxonomy.json');
    const protocolPath = path.join(root, 'protocol.md'), codebookPath = path.join(root, 'codebook.json');
    await writeFile(sourcePath, json(ids.map((id, i) => ({ id, title: `Synthetic article ${i + 1}`, year: 2000,
        excluded: i % 2 === 0, 'ai-reviewed': true, signoffs: ['Synthetic legacy signoff'], processes: ['LEGACY'] }))));
    await writeFile(taxonomyPath, json({ kinds: { Extinction: 'process' } }));
    await writeFile(protocolPath, '# Synthetic protocol\nInspect source operations.\n');
    await writeFile(codebookPath, json({ labels: { Extinction: { criterion: 'Discontinued reinforcement' } } }));
    const runDir = path.join(root, 'run');
    const run = await createRun({ runDir, sourcePath, taxonomyPath, protocolPath, codebookPath });
    const f = { root, runDir, run, ids, collected: [], packets: [], reviewers: [], ingests: [] };
    f.dependencies = {
        collector: async record => { f.collected.push(record.id); return f.collect ? f.collect(record) : primary(); },
        collectBatch: options => collectBatch({ ...options, delayMs: 0 }),
        makePacket: async options => {
            f.packets.push(options);
            await f.beforePacket?.(options);
            return makePacket(options);
        },
        runReviewer: async options => {
            const packet = await readJson(options.packetPath);
            f.reviewers.push({ ...options, stage: packet.stage, ids: packet.records.map(item => item.id), packet });
            const output = rows(packet, options.reviewerId);
            const intercepted = await f.review?.(options, packet, output);
            if (intercepted) return intercepted;
            const data = json(output);
            await writeFile(options.outputPath, data, { flag: 'wx', mode: 0o600 });
            return { status: 'ready', reviewer_id: options.reviewerId, stage: packet.stage, outputPath: options.outputPath,
                output_sha256: sha256(data), exit_code: 0, signal: null, failure: null, ingested: false,
                thread_ids: [`mock-${options.reviewerId}`], usage: [] };
        },
        ingestBatch: async options => {
            f.ingests.push(options);
            if (f.ingest) return f.ingest(options);
            const result = await ingestBatch(options);
            await f.afterIngest?.(options, result);
            return result;
        },
    };
    f.cycle = options => runCycle({ runDir, dependencies: f.dependencies, ...options });
    f.planPath = result => path.join(runDir, 'cycles', result.cycle_id, 'plan.json');
    return f;
}

async function seed(f, stage, ids) {
    await collectBatch({ runDir: f.runDir, ids, collector: async () => primary(), delayMs: 0 });
    const packetPath = path.join(f.root, `seed-${stage}-${ids.join('_')}.json`);
    const file = `${packetPath}.output.json`, reviewerId = `existing-${stage}`;
    await makePacket({ runDir: f.runDir, stage, ids, out: packetPath });
    await writeFile(file, json(rows(await readJson(packetPath), reviewerId)));
    await ingestBatch({ runDir: f.runDir, packetPath, file, reviewerId });
}

async function noLock(f) { await assert.rejects(stat(path.join(f.runDir, '.cycle.lock')), { code: 'ENOENT' }); }

test('default bound advances through the entire manifest, preserves inherited exclusions and reports whole-ledger counts', async t => {
    const f = await fixture(t, 12);
    const first = await f.cycle();
    assert.equal(first.status, 'cycle_complete', json(first));
    assert.deepEqual(first.selected, f.ids.slice(0, 10));
    assert.deepEqual(first.stagecounts, { A: 10, B: 10, C: 10 });
    assert.equal(first.adjudicated, 10); assert.equal(first.pending, 2);
    assert.equal((await status(f.runDir)).complete, false);
    assert.deepEqual(f.reviewers.map(call => call.stage), ['A', 'B', 'C']);
    assert.equal(new Set(f.reviewers.map(call => call.reviewerId)).size, 3);
    const last = await f.cycle();
    assert.deepEqual(last.selected, f.ids.slice(10));
    assert.equal(last.adjudicated, 12); assert.equal(last.pending, 0);
    assert.deepEqual(last.stagecounts, { A: 12, B: 12, C: 12 });
    const idle = await f.cycle();
    assert.equal(idle.status, 'idle'); assert.deepEqual(idle.selected, []);
    assert.equal(f.reviewers.length, 6);
    assert.equal((await status(f.runDir)).excluded.adjudicated, 6);
    assert.equal(f.run.records[0].processes[0], 'LEGACY');
    await noLock(f);
});

test('valid A, B and C are respected independently; only missing stage UUIDs enter packets', async t => {
    const f = await fixture(t, 4);
    await seed(f, 'A', [f.ids[0], f.ids[1]]);
    await seed(f, 'B', [f.ids[0], f.ids[2]]);
    await seed(f, 'C', [f.ids[0]]);
    const result = await f.cycle({ maxArticles: 2 });
    assert.equal(result.status, 'cycle_complete', json(result));
    assert.deepEqual(result.selected, [f.ids[1], f.ids[2]]);
    assert.deepEqual(f.collected, []);
    assert.deepEqual(f.reviewers.map(call => [call.stage, call.ids]), [
        ['A', [f.ids[2]]], ['B', [f.ids[1]]], ['C', [f.ids[1], f.ids[2]]],
    ]);
    assert.equal(result.pending, 1);
    for (const call of f.reviewers.filter(call => call.stage !== 'C')) {
        const text = JSON.stringify(call.packet);
        for (const forbidden of ['LEGACY', 'Synthetic legacy signoff', 'existing-A', 'existing-B']) assert.ok(!text.includes(forbidden));
    }
    for (const item of f.reviewers.at(-1).packet.records) {
        for (const stage of ['A', 'B']) assert.equal(item.result_hashes[stage],
            sha256(await readFile(path.join(f.runDir, 'reviews', stage, `${item.id}.json`))));
    }
});

test('restart after A uses the saved selection and identical files, never repeats A or includes later UUIDs', async t => {
    const f = await fixture(t, 3);
    f.afterIngest = async options => {
        if ((await readJson(options.packetPath)).stage === 'A') throw new Error('Synthetic interruption after A commit');
    };
    const first = await f.cycle({ maxArticles: 2 });
    assert.equal(first.status, 'stopped'); assert.deepEqual(first.stagecounts, { A: 2, B: 0, C: 0 });
    assert.equal(first.adjudicated, 0); assert.equal(first.pending, 3);
    const planPath = f.planPath(first), planBytes = await readFile(planPath), plan = JSON.parse(planBytes);
    const packetBefore = await readFile(plan.stages.A.packetPath), outputBefore = await readFile(plan.stages.A.outputPath);
    await noLock(f);
    f.afterIngest = null;
    const resumed = await f.cycle({ resumeCycle: planPath });
    assert.equal(resumed.status, 'cycle_complete', json(resumed));
    assert.equal(resumed.cycle_id, first.cycle_id); assert.deepEqual(resumed.selected, first.selected);
    assert.equal(resumed.pending, 1);
    assert.deepEqual(f.reviewers.map(call => call.stage), ['A', 'B', 'C']);
    assert.deepEqual(await readFile(planPath), planBytes);
    assert.deepEqual(await readFile(plan.stages.A.packetPath), packetBefore);
    assert.deepEqual(await readFile(plan.stages.A.outputPath), outputBefore);
    const before = f.reviewers.length;
    assert.equal((await f.cycle({ resumeCycle: planPath })).status, 'cycle_complete');
    assert.equal(f.reviewers.length, before);
});

test('process failure and thrown runtime errors never ingest or count, and resume does not automatically spend again', async t => {
    for (const thrown of [false, true]) {
        const f = await fixture(t, 2);
        f.review = async (options, _packet, output) => {
            if (thrown) throw new Error('Synthetic authentication failure');
            await writeFile(options.outputPath, json(output), { flag: 'wx', mode: 0o600 });
            return { status: 'failed', error: 'Synthetic process exit 1', exit_code: 1 };
        };
        const result = await f.cycle();
        assert.equal(result.status, 'stopped');
        assert.deepEqual(result.stagecounts, { A: 0, B: 0, C: 0 });
        assert.equal(result.adjudicated, 0); assert.equal(result.pending, 2);
        assert.equal(f.ingests.length, 0); assert.equal(f.reviewers.length, 1);
        const resumed = await f.cycle({ resumeCycle: f.planPath(result) });
        assert.equal(resumed.status, 'stopped'); assert.equal(f.reviewers.length, 1);
        await noLock(f);
    }
});

test('last eligible batch can finish while external exclusions remain pending and selectable in the next cycle', async t => {
    const f = await fixture(t, 4);
    const result = await f.cycle({ maxArticles: 10, excludeIds: [f.ids[0], f.ids[2]] });
    assert.deepEqual(result.selected, [f.ids[1], f.ids[3]]);
    assert.equal(result.status, 'cycle_complete'); assert.equal(result.pending, 2); assert.equal(result.adjudicated, 2);
    const idle = await f.cycle({ excludeIds: [f.ids[0], f.ids[2]] });
    assert.equal(idle.status, 'idle'); assert.equal(idle.pending, 2);
    const last = await f.cycle();
    assert.deepEqual(last.selected, [f.ids[0], f.ids[2]]); assert.equal(last.pending, 0);
});

test('explicit live assignments on resume stop without mutating the saved selection or dispatching', async t => {
    const f = await fixture(t);
    f.beforePacket = async () => { throw new Error('Synthetic pause before A'); };
    const first = await f.cycle({ maxArticles: 2 });
    f.beforePacket = null;
    const result = await f.cycle({ resumeCycle: f.planPath(first), excludeIds: [first.selected[0]] });
    assert.equal(result.status, 'stopped'); assert.deepEqual(result.selected, first.selected);
    assert.equal(result.pending, 3); assert.equal(f.reviewers.length, 0);
    assert.match(result.errors[0].error, /live external assignment/);
});

test('exclusive cycle lock fails closed concurrently and for an orphan until explicit parent recovery', async t => {
    const f = await fixture(t, 1);
    let enter, release;
    const entered = new Promise(resolve => { enter = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    f.collect = async () => { enter(); await gate; return primary(); };
    const first = f.cycle();
    await entered;
    try {
        const before = await readFile(path.join(f.runDir, '.cycle.lock'));
        const collision = await f.cycle();
        assert.equal(collision.status, 'blocked'); assert.deepEqual(collision.selected, []);
        assert.deepEqual(await readFile(path.join(f.runDir, '.cycle.lock')), before);
    } finally { release(); }
    assert.equal((await first).status, 'cycle_complete');
    await noLock(f);
    await writeFile(path.join(f.runDir, '.cycle.lock'), json({ pid: 99999999, owner: 'synthetic orphan' }), { mode: 0o600 });
    assert.equal((await f.cycle()).status, 'blocked');
    assert.equal((await f.cycle()).status, 'blocked');
    assert.equal(f.reviewers.length, 3);
    await unlink(path.join(f.runDir, '.cycle.lock')); // Explicit parent recovery, never runner behavior.
    assert.equal((await f.cycle()).status, 'idle');
});

test('exact queue ingest rejects missing, duplicate, foreign, wrong-reviewer, stale and invalid rows before counting any', async t => {
    const mutations = [
        output => output.pop(), output => { output[1] = output[0]; },
        output => { output[1].id = '00000000-0000-4000-8000-999999999999'; },
        output => { output[1].reviewer_id = 'unassigned-reviewer'; },
        output => { output[1].evidence_hash = 'f'.repeat(64); },
        output => { output[1].processes[0].label = 'Noncanonical label'; },
    ];
    for (const mutate of mutations) {
        const f = await fixture(t, 2);
        f.review = async (_options, _packet, output) => { mutate(output); };
        const result = await f.cycle();
        assert.equal(result.status, 'stopped', json(result));
        assert.deepEqual(result.stagecounts, { A: 0, B: 0, C: 0 });
        assert.equal(result.pending, 2); assert.equal(f.reviewers.length, 1);
        const assigned = f.reviewers[0], ingested = f.ingests[0];
        assert.deepEqual(ingested, { runDir: f.runDir, packetPath: assigned.packetPath, file: assigned.outputPath, reviewerId: assigned.reviewerId });
        assert.equal((await f.cycle({ resumeCycle: f.planPath(result) })).status, 'stopped');
        assert.equal(f.reviewers.length, 1);
    }
});

test('partial A/B/C ingest resumes the entire exact output file without a second reviewer', async t => {
    for (const stage of ['A', 'B', 'C']) {
        const f = await fixture(t, 2);
        f.ingest = async options => {
            const packet = await readJson(options.packetPath), output = await readJson(options.file);
            if (packet.stage !== stage) return ingestBatch(options);
            await writeReview(f.runDir, packet.stage, output[0]);
            throw new Error('Synthetic interruption after first article commit');
        };
        const first = await f.cycle();
        assert.equal(first.status, 'stopped'); assert.equal(first.stagecounts[stage], 1);
        const originalCall = f.ingests.at(-1), nextIngest = f.ingests.length, bytes = await readFile(originalCall.file);
        f.ingest = null;
        const second = await f.cycle({ resumeCycle: f.planPath(first) });
        assert.equal(second.status, 'cycle_complete', json(second));
        assert.deepEqual(f.ingests[nextIngest], originalCall);
        assert.deepEqual(await readFile(originalCall.file), bytes);
        assert.equal(f.reviewers.filter(call => call.stage === stage).length, 1);
    }
});

test('an existing invalid ledger artifact stays pending and cannot trigger another paid reviewer', async t => {
    const f = await fixture(t, 1);
    await seed(f, 'A', f.ids);
    const file = path.join(f.runDir, 'reviews', 'A', `${f.ids[0]}.json`);
    const original = await readFile(file);
    await writeFile(file, '{}\n');
    const result = await f.cycle();
    assert.equal(result.status, 'stopped'); assert.deepEqual(result.selected, f.ids);
    assert.deepEqual(result.stagecounts, { A: 0, B: 0, C: 0 }); assert.equal(result.pending, 1);
    assert.equal(f.reviewers.length, 0); assert.equal(f.collected.length, 0);
    assert.equal(await readFile(file, 'utf8'), '{}\n');
    assert.notDeepEqual(await readFile(file), original);
});

test('cycle finally preserves a replacement lock owned by someone else', async t => {
    const f = await fixture(t, 1), file = path.join(f.runDir, '.cycle.lock');
    const replacement = json({ owner: 'synthetic parent replacement' });
    f.collect = async () => {
        await writeFile(file, replacement);
        throw new Error('Synthetic parent interruption');
    };
    const result = await f.cycle();
    assert.equal(result.status, 'stopped'); assert.equal(f.reviewers.length, 0);
    assert.equal(await readFile(file, 'utf8'), replacement);
    assert.ok(result.errors.some(error => error.phase === 'lock' && /owner changed/.test(error.error)));
    assert.equal((await f.cycle()).status, 'blocked');
});

test('network failures, timeouts, 429 and 5xx never persist missing-source fallbacks or dispatch reviewers', async t => {
    for (const attempt of [{ outcome: 'network_error' }, { outcome: 'timeout' },
        { outcome: 'http_error', http_status: 429 }, { outcome: 'http_error', http_status: 503 },
        { outcome: 'http_error', http_status: 401 }, { outcome: 'parse_error', http_status: 200 },
        { outcome: 'service_error', http_status: 200 }, { outcome: 'local_pdf_error' },
        { outcome: 'truncated_response' }, { outcome: 'source_text_limit_exceeded' }, { outcome: 'body_inspection_required' }]) {
        const f = await fixture(t, 1);
        f.collect = async () => ({ evidence_basis: 'title_only', sources: [{ source_id: 'unverified-title', text: 'Synthetic title',
            evidence_basis: 'title_only', identity: { verified: false } }], attempts: [attempt] });
        const first = await f.cycle();
        assert.equal(first.status, 'stopped'); assert.equal(first.adjudicated, 0); assert.equal(first.pending, 1);
        assert.equal(f.reviewers.length, 0); assert.equal(f.collected.length, 1);
        assert.deepEqual(await readdir(path.join(f.runDir, 'evidence')), []);
        const saved = await readdir(path.dirname(f.planPath(first)));
        assert.ok(saved.some(name => name.startsWith('retrieval-failed-')));
        f.collect = async () => primary();
        assert.equal((await f.cycle({ resumeCycle: f.planPath(first) })).status, 'cycle_complete');
        assert.equal(f.collected.length, 2);
    }
});

test('failed scheduler stops before persistence even without a network attempt', async t => {
    const f = await fixture(t, 1);
    f.collect = async () => ({ evidence_basis: 'unavailable', sources: [], attempts: [], gaps: ['scheduling_failed'] });
    const result = await f.cycle();
    assert.equal(result.status, 'stopped'); assert.equal(f.reviewers.length, 0);
    assert.deepEqual(await readdir(path.join(f.runDir, 'evidence')), []);
});

test('thrown retrieval errors stop once; cached network-failure evidence also blocks dispatch', async t => {
    const f = await fixture(t, 1);
    f.collect = async () => { throw new Error('Synthetic network failure'); };
    const first = await f.cycle();
    assert.equal(first.status, 'stopped'); assert.equal(f.collected.length, 1); assert.equal(f.reviewers.length, 0);
    await collectBatch({ runDir: f.runDir, ids: f.ids, delayMs: 0, collector: async () => ({
        evidence_basis: 'unavailable', sources: [], attempts: [{ outcome: 'timeout' }], gaps: ['Source request timed out.'],
    }) });
    const resumed = await f.cycle({ resumeCycle: f.planPath(first) });
    assert.equal(resumed.status, 'stopped'); assert.equal(f.collected.length, 1); assert.equal(f.reviewers.length, 0);
    assert.equal(resumed.pending, 1);
});

test('a verified abstract survives a failed full-text request, while a real missing source still requires three actual assessments', async t => {
    for (const hasAbstract of [false, true]) {
        const f = await fixture(t, 1);
        f.collect = async () => hasAbstract ? { evidence_basis: 'verified_abstract',
            sources: [{ ...primary().sources[0], evidence_basis: 'verified_abstract' }],
            attempts: [{ outcome: 'identity_verified', http_status: 200 }, { outcome: 'timeout' }], gaps: ['Full text request timed out.'] }
            : { evidence_basis: 'unavailable', sources: [], attempts: [{ outcome: 'no_results', http_status: 200 }], gaps: ['Obtain primary source.'] };
        const result = await f.cycle();
        assert.equal(result.status, 'cycle_complete', json(result));
        assert.equal(f.reviewers.length, 3);
        const report = await status(f.runDir);
        assert.equal(report[hasAbstract ? 'provisional' : 'needs_human'], 1);
    }
});

test('C cannot run after failed B and must ingest exact A/B result hashes', async t => {
    const f = await fixture(t, 1);
    f.review = async (_options, packet, output) => {
        if (packet.stage === 'B') return { status: 'failed', error: 'Synthetic B failure' };
        if (packet.stage === 'C') output[0].result_hashes.A = 'f'.repeat(64);
    };
    const first = await f.cycle();
    assert.equal(first.status, 'stopped'); assert.deepEqual(first.stagecounts, { A: 1, B: 0, C: 0 });
    assert.deepEqual(f.reviewers.map(call => call.stage), ['A', 'B']);
    const g = await fixture(t, 1);
    g.review = async (_options, packet, output) => { if (packet.stage === 'C') output[0].result_hashes.A = 'f'.repeat(64); };
    const result = await g.cycle();
    assert.equal(result.status, 'stopped'); assert.deepEqual(result.stagecounts, { A: 1, B: 1, C: 0 });
    assert.equal(result.adjudicated, 0); assert.equal(result.pending, 1);
});

test('orphan dispatch never starts a new reviewer; a saved successful executor receipt recovers without spending', async t => {
    for (const recoverable of [false, true]) {
        const f = await fixture(t, 1);
        f.ingest = async () => { throw new Error('Synthetic crash before ingest'); };
        const first = await f.cycle();
        const dir = path.dirname(f.planPath(first)), assignment = (await readJson(f.planPath(first))).stages.A;
        const outcome = (await readJson(path.join(dir, 'A.result.json'))).outcome;
        await unlink(path.join(dir, 'A.result.json')); // Simulate crash before the parent's result checkpoint.
        if (recoverable) {
            const attempts = path.join(dir, '.reviewer-attempts');
            await mkdir(attempts, { mode: 0o700 });
            const attemptDir = path.join(attempts, sha256(assignment.reviewerId.toLowerCase()));
            await mkdir(attemptDir, { mode: 0o700 });
            await writeFile(path.join(attemptDir, 'started.json'), json({ packet_sha256: sha256(await readFile(assignment.packetPath)) }), { mode: 0o600 });
            await writeFile(path.join(attemptDir, 'result.json'), json(outcome), { mode: 0o600 });
        }
        f.ingest = null;
        const result = await f.cycle({ resumeCycle: f.planPath(first) });
        assert.equal(result.status, recoverable ? 'cycle_complete' : 'stopped', json(result));
        assert.equal(f.reviewers.filter(call => call.stage === 'A').length, 1);
        if (!recoverable) assert.match(result.errors[0].error, /Orphan reviewer dispatch/);
    }
});

test('private immutable cycle files reject modified evidence, output, plan and symlinked cycle directories', async t => {
    const f = await fixture(t, 1);
    f.ingest = async () => { throw new Error('Synthetic pause'); };
    const first = await f.cycle(), dir = path.dirname(f.planPath(first));
    assert.equal((await stat(dir)).mode & 0o777, 0o700);
    assert.equal((await stat(path.dirname(dir))).mode & 0o777, 0o700);
    for (const name of await readdir(dir)) assert.equal((await stat(path.join(dir, name))).mode & 0o777, 0o600, name);
    const assignment = (await readJson(f.planPath(first))).stages.A;
    const original = await readFile(assignment.outputPath);
    await writeFile(assignment.outputPath, '[]\n');
    assert.match((await f.cycle({ resumeCycle: f.planPath(first) })).errors[0].error, /output changed/);
    await writeFile(assignment.outputPath, original);
    const evidencePath = path.join(f.runDir, 'evidence', `${f.ids[0]}.json`);
    const evidence = await readJson(evidencePath); evidence.gaps.push('Changed after review');
    await writeFile(evidencePath, json(evidence));
    assert.match((await f.cycle({ resumeCycle: f.planPath(first) })).errors[0].error, /Conflicting artifact/);
    await writeFile(f.planPath(first), '{}\n');
    assert.match((await f.cycle({ resumeCycle: f.planPath(first) })).errors[0].error, /plan digest mismatch/);
    const g = await fixture(t, 1), target = path.join(g.root, 'outside');
    await mkdir(target, { mode: 0o700 }); await symlink(target, path.join(g.runDir, 'cycles'));
    assert.equal((await g.cycle()).status, 'stopped'); assert.equal(g.collected.length, 0);
    assert.deepEqual(await readdir(target), []);
});

test('API and CLI enforce explicit bounded arguments without invoking real collection or reviewers', async t => {
    const f = await fixture(t, 1);
    for (const maxArticles of [0, -1, 21, 1.5, NaN, Infinity, '10']) await assert.rejects(f.cycle({ maxArticles }), /1\.\.20/);
    await assert.rejects(runCycle(), /runDir/);
    await assert.rejects(f.cycle({ excludeIds: ['bad'] }), /UUID/);
    await assert.rejects(f.cycle({ excludeIds: [f.ids[0], f.ids[0]] }), /UUID/);
    assert.equal((await f.cycle({ excludeIds: ['00000000-0000-4000-8000-999999999999'] })).status, 'stopped');
    const script = fileURLToPath(new URL('./cycle.mjs', import.meta.url));
    for (const args of [[], ['--run-dir', f.runDir], ['--run-dir', f.runDir, '--max-articles', '21'],
        ['--run-dir', f.runDir, '--max-articles', '1', '--model', 'forbidden']]) {
        await assert.rejects(promisify(execFile)(process.execPath, [script, ...args]), error => error.code === 1);
    }
    // Every UUID explicitly excluded: exercises successful CLI parsing with no runtime/network calls.
    const { stdout } = await promisify(execFile)(process.execPath, [script, '--run-dir', f.runDir, '--max-articles', '20', '--exclude-ids', f.ids.join(',')]);
    const result = JSON.parse(stdout);
    assert.equal(result.status, 'idle'); assert.equal(result.pending, 1); assert.equal(result.adjudicated, 0);
    assert.equal(f.reviewers.length, 0); assert.equal(f.collected.length, 0);
});
