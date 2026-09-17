import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { mkdtemp, mkdir, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRun, sha256 } from './ledger.mjs';
import { makePacket, ingestBatch } from './queue.mjs';
import { MAX_TIMEOUT_MS, MAX_PACKET_BYTES, runReviewer, reviewPrompt, reviewSchema } from './reviewer.mjs';

const ID = '08c75aed-aae9-4afd-ba1a-2698fc2fe0c1';
const SECOND = '58b95aae-3378-481d-8e8b-ff5f9b76983b';
const json = value => `${JSON.stringify(value, null, 2)}\n`;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function fixture(t, stage = 'A') {
    const root = await mkdtemp(path.join(os.tmpdir(), 'corpus-reviewer-test-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const packet = { schema_version: 1, run_id: 'b2b7062d-f7dd-4661-b8b5-e68711bfac17', stage,
        taxonomy_hash: 'a'.repeat(64), protocol_hash: 'b'.repeat(64), codebook_hash: 'c'.repeat(64),
        protocol: '# Synthetic protocol\nRead actual operations.', codebook: { note: 'Synthetic codebook' },
        taxonomy: { kinds: { Extinction: 'process', Generalization: 'principle', 'Response rate': 'measure' } },
        records: [ID, SECOND].map((id, i) => ({ id, source_hash: String(i + 1).repeat(64), evidence_hash: String(i + 3).repeat(64),
            citation: { id, title: `Synthetic article ${i}` }, evidence: { id, source_hash: String(i + 1).repeat(64),
                evidence_basis: 'unavailable', sources: [], gaps: ['Synthetic source unavailable.'] },
            ...(stage === 'C' ? { reviews: { A: { id, stage: 'A', reviewer_id: 'prior-A' }, B: { id, stage: 'B', reviewer_id: 'prior-B' } },
                result_hashes: { A: 'd'.repeat(64), B: 'e'.repeat(64) }, legacy: { processes: ['Old label'] } } : {}) })) };
    const packetPath = path.join(root, 'input.json');
    const outputPath = path.join(root, 'incoming', 'reviews.json');
    await writeFile(packetPath, json(packet));
    return { root, packet, packetPath, outputPath, reviewerId: `synthetic-${stage}`, timeoutMs: 1000 };
}

function rows(f) {
    return f.packet.records.map(item => ({ id: item.id, run_id: f.packet.run_id, source_hash: item.source_hash,
        taxonomy_hash: f.packet.taxonomy_hash, protocol_hash: f.packet.protocol_hash, evidence_hash: item.evidence_hash,
        ...(f.packet.codebook_hash ? { codebook_hash: f.packet.codebook_hash } : {}),
        reviewer_id: f.reviewerId, stage: f.packet.stage, evidence_basis: item.evidence.evidence_basis,
        decision: 'needs_human', processes: [], principles: [], other_tags: [], empirical_status: 'uncertain',
        exclusion_reason: null, rationale: 'No verified source was supplied for this synthetic article.',
        operations_summary: 'Operations cannot be determined from unavailable source text.', gaps: ['Obtain the identity-matched primary text.'],
        ...(f.packet.stage === 'C' ? { result_hashes: item.result_hashes } : { blind: true }) }));
}

function mockSpawn(f, behavior = {}) {
    const calls = [];
    const spawnImpl = (command, args, options) => {
        const child = new EventEmitter();
        Object.assign(child, { pid: 12345, stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
        const call = { command, args, options, child, kills: [], input: '' };
        calls.push(call);
        child.stdin.on('data', data => { call.input += data; });
        const exit = (code = 0, signal = null, orphan = false) => {
            child.emit('exit', code, signal);
            if (!orphan) {
                child.stdout.end(); child.stderr.end();
                setImmediate(() => child.emit('close', code, signal));
            }
        };
        child.kill = signal => {
            call.kills.push(signal);
            if (behavior.ignoreTerm && signal === 'SIGTERM') return true;
            setTimeout(() => exit(null, signal), behavior.killDelay ?? 2);
            return true;
        };
        child.stdin.once('finish', () => {
            call.work = (async () => {
                if (behavior.spawnError) {
                    child.pid = undefined;
                    child.emit('error', new Error('mock spawn failed'));
                    child.stdout.end(); child.stderr.end(); child.emit('close', null, null);
                    return;
                }
                child.stdout.write(`${JSON.stringify({ type: 'thread.started', thread_id: 'actual-mocked-thread-id' })}\n`);
                child.stdout.write('{"type":"turn.started"}\n');
                if (behavior.hang) return;
                const envelope = { reviews: behavior.rows ?? rows(f) };
                if (!behavior.noOutput) {
                    const target = args[args.indexOf('--output-last-message') + 1];
                    await writeFile(target, behavior.raw ?? json(envelope));
                }
                child.stderr.write('mock diagnostic\n');
                if (behavior.badEvents) child.stdout.write('not-json\n');
                if (behavior.errorEvent) child.stdout.write('{"type":"error","message":"mock API error"}\n');
                if (!behavior.partial) {
                    const event = JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 37, output_tokens: 19 } });
                    child.stdout.write(event.slice(0, 10)); child.stdout.write(`${event.slice(10)}\n`);
                }
                exit(behavior.code ?? 0, null, behavior.orphan);
            })().catch(error => { child.emit('error', error); exit(1); });
        });
        return child;
    };
    return { calls, spawnImpl, tempRoot: f.root, graceMs: 15 };
}

async function noIncoming(f) { await assert.rejects(readFile(f.outputPath), { code: 'ENOENT' }); }

test('success writes queue-compatible array, preserves private artifacts and actual event metadata', async t => {
    const f = await fixture(t);
    const mock = mockSpawn(f);
    const result = await runReviewer(f, mock);
    assert.equal(result.status, 'ready', result.error);
    assert.equal(result.ingested, false);
    assert.deepEqual(JSON.parse(await readFile(f.outputPath, 'utf8')), rows(f));
    assert.deepEqual(result.thread_ids, ['actual-mocked-thread-id']);
    assert.deepEqual(result.usage, [{ type: 'turn.completed', usage: { input_tokens: 37, output_tokens: 19 } }]);
    assert.equal(mock.calls.length, 1);
    const call = mock.calls[0];
    assert.equal(call.command, 'codex');
    assert.deepEqual(call.args.slice(0, 7), ['exec', '--json', '--sandbox', 'read-only', '--skip-git-repo-check', '--ephemeral', '--output-schema']);
    assert.match(call.args.at(-1), /^Produce JSON array/);
    for (const flag of ['--model', '-m', '--profile', '--ignore-user-config', '--ignore-rules', '--full-auto', '--approve-for-me', '--dangerously-bypass-approvals-and-sandbox', '--dangerously-bypass-hook-trust', 'resume', 'fork']) assert.ok(!call.args.includes(flag));
    assert.equal(call.args.filter(arg => arg === '--config').length, 1);
    assert.equal(call.args[call.args.indexOf('--config') + 1], 'model_reasoning_effort="high"');
    const started = JSON.parse(await readFile(path.join(result.attemptDir, 'started.json'), 'utf8'));
    assert.equal(started.reasoning_effort, 'high');
    assert.equal(started.model_selection, 'existing_user_config');
    assert.equal(call.options.detached, false); assert.equal(call.options.shell, false);
    assert.equal(call.options.env.OPENAI_API_KEY, undefined); assert.equal(call.options.env.CODEX_API_KEY, undefined);
    assert.equal(call.options.env.HOME, process.env.HOME); assert.equal(call.options.env.CODEX_HOME, process.env.CODEX_HOME);
    assert.deepEqual(JSON.parse(call.input), f.packet);
    assert.notEqual(call.options.cwd, path.dirname(f.packetPath));
    assert.deepEqual((await readdir(call.options.cwd)).sort(), ['codebook.json', 'packet.json', 'protocol.md']);
    for (const dir of [call.options.cwd, result.attemptDir]) {
        assert.equal((await stat(dir)).mode & 0o777, 0o700);
        for (const name of await readdir(dir)) assert.equal((await stat(path.join(dir, name))).mode & 0o777, 0o600, name);
    }
    assert.equal((await stat(f.outputPath)).mode & 0o777, 0o600);
    assert.match(await readFile(path.join(result.attemptDir, 'events.jsonl'), 'utf8'), /thread.started/);
    assert.match(await readFile(path.join(result.attemptDir, 'stderr.log'), 'utf8'), /mock diagnostic/);
    assert.equal(JSON.parse(await readFile(path.join(result.attemptDir, 'result.json'), 'utf8')).status, 'ready');
});

test('structured output disallows held labels and never permits an unrestricted empty category', async t => {
    const f = await fixture(t);
    f.packet.codebook.labels = { Extinction: { unresolved_boundary: true } };
    const schema = reviewSchema(f.packet, f.reviewerId);
    assert.equal(schema.properties.reviews.items.properties.processes.maxItems, 0);
    assert.deepEqual(schema.properties.reviews.items.properties.principles.items.properties.label.enum, ['Generalization']);
    assert.match(reviewPrompt(f.packet, f.reviewerId), /unresolved_boundary:true are prohibited/);
    assert.match(reviewPrompt(f.packet, f.reviewerId), /time denominator/);
    await writeFile(f.packetPath, json(f.packet));
    const data = rows(f);
    data[0].processes = [{ label: 'Extinction', rationale: 'Synthetic candidate', locator: 'Synthetic phase 1',
        role: 'focal', finding: 'implemented', evidence_reference: 'synthetic' }];
    const result = await runReviewer(f, mockSpawn(f, { rows: data }));
    assert.equal(result.status, 'failed');
    await noIncoming(f);
});

test('oversized source packets stop before reviewer dispatch and are never silently truncated', async t => {
    const f = await fixture(t), mock = mockSpawn(f);
    f.packet.protocol = 'x'.repeat(MAX_PACKET_BYTES);
    const original = json(f.packet);
    await writeFile(f.packetPath, original);
    await assert.rejects(runReviewer(f, mock), /split the batch without truncating/);
    assert.equal(mock.calls.length, 0);
    assert.equal(await readFile(f.packetPath, 'utf8'), original);
    await noIncoming(f);
});

test('mixed other-tags schema binds phenomena to observed findings without restricting measures or models', async t => {
    for (const [label, kind, field] of [
        ['Generalization', 'principle', 'principles'],
        ['Post-Reinforcement Pause', 'phenomenon', 'other_tags'],
        ['Response rate', 'measure', 'other_tags'],
        ['Synthetic model', 'model', 'other_tags'],
        ['Extinction', 'process', 'processes'],
    ]) {
        for (const finding of ['implemented', 'observed', 'tested_not_demonstrated']) {
            const f = await fixture(t);
            f.packet.taxonomy.kinds['Post-Reinforcement Pause'] = 'phenomenon';
            f.packet.taxonomy.kinds['Synthetic model'] = 'model';
            await writeFile(f.packetPath, json(f.packet));
            const data = rows(f);
            data[0][field] = [{ label, rationale: 'Synthetic schema check only', locator: 'Synthetic phase',
                role: 'focal', finding, evidence_reference: 'synthetic' }];
            const result = await runReviewer(f, mockSpawn(f, { rows: data }));
            const accepted = !['principle', 'phenomenon'].includes(kind) || finding === 'observed';
            assert.equal(result.status, accepted ? 'ready' : 'failed', `${kind}/${finding}: ${result.error}`);
            if (!accepted) await noIncoming(f);
        }
    }
});

test('held phenomena cannot leak through the measure/model schema branch', async t => {
    const f = await fixture(t);
    f.packet.taxonomy.kinds['Held phenomenon'] = 'phenomenon';
    f.packet.taxonomy.kinds['Usable phenomenon'] = 'phenomenon';
    f.packet.codebook.labels = { 'Held phenomenon': { unresolved_boundary: true } };
    const items = reviewSchema(f.packet, f.reviewerId).properties.reviews.items.properties.other_tags.items;
    assert.deepEqual(items.anyOf.map(item => item.properties.label.enum), [['Usable phenomenon'], ['Response rate']]);
    assert.deepEqual(items.anyOf[0].properties.finding.enum, ['observed']);
    assert.match(reviewPrompt(f.packet, f.reviewerId), /do not put it in an affirmative array or rename its finding to observed/);
    await writeFile(f.packetPath, json(f.packet));
    const data = rows(f);
    data[0].other_tags = [{ label: 'Held phenomenon', rationale: 'Synthetic held candidate',
        locator: 'Synthetic phase', role: 'focal', finding: 'observed', evidence_reference: 'synthetic' }];
    const result = await runReviewer(f, mockSpawn(f, { rows: data }));
    assert.equal(result.status, 'failed');
    await noIncoming(f);
});

test('synthetic successful output passes the actual parent queue ingest contract', async t => {
    const f = await fixture(t);
    const sourcePath = path.join(f.root, 'synthetic-source.json'), taxonomyPath = path.join(f.root, 'taxonomy.json');
    const protocolPath = path.join(f.root, 'protocol.md'), codebookPath = path.join(f.root, 'codebook.json');
    await writeFile(sourcePath, json([{ id: ID, title: 'Synthetic article only' }]));
    await writeFile(taxonomyPath, json(f.packet.taxonomy));
    await writeFile(protocolPath, f.packet.protocol); await writeFile(codebookPath, json(f.packet.codebook));
    const runDir = path.join(f.root, 'synthetic-run');
    const run = await createRun({ runDir, sourcePath, taxonomyPath, protocolPath, codebookPath });
    const entry = run.manifest.records[0];
    await writeFile(path.join(runDir, 'evidence', `${ID}.json`), json({ id: ID, source_hash: entry.source_hash, evidence_basis: 'unavailable', sources: [] }));
    f.packetPath = path.join(f.root, 'queue-packet.json');
    await makePacket({ runDir, stage: 'A', ids: [ID], out: f.packetPath });
    f.packet = JSON.parse(await readFile(f.packetPath, 'utf8'));
    const result = await runReviewer(f, mockSpawn(f));
    assert.equal(result.status, 'ready', result.error);
    assert.deepEqual(await readdir(path.join(runDir, 'reviews', 'A')), []);
    const receipts = await ingestBatch({ runDir, packetPath: f.packetPath, file: f.outputPath, reviewerId: f.reviewerId });
    assert.equal(receipts.length, 1); assert.equal(receipts[0].valid, true);
});

for (const [name, behavior, error] of [
    ['nonzero exit', { code: 1 }, /unsuccessfully/],
    ['spawn error', { spawnError: true }, /spawn failed/],
    ['emitted error despite zero exit', { errorEvent: true }, /emitted error/],
    ['partial attempt', { partial: true }, /turn.completed/],
    ['absent output', { noOutput: true }, /JSON/],
    ['bad JSON', { raw: '[{"id":' }, /JSON/],
    ['bad event JSON', { badEvents: true }, /JSON event/],
    ['orphaned pipes', { orphan: true }, /Orphaned/],
]) test(`${name} is preserved but never published`, async t => {
    const f = await fixture(t), mock = mockSpawn(f, behavior);
    const result = await runReviewer(f, mock);
    assert.equal(result.status, 'failed'); assert.match(result.error, error);
    await noIncoming(f);
    assert.equal(JSON.parse(await readFile(path.join(result.attemptDir, 'result.json'), 'utf8')).status, 'failed');
    if (behavior.orphan) assert.ok(mock.calls[0].child.stdout.destroyed && mock.calls[0].child.stderr.destroyed);
});

test('timeout terminates gracefully and awaits close; unresponsive child is killed and awaited', async t => {
    for (const ignoreTerm of [false, true]) {
        const f = await fixture(t), mock = mockSpawn(f, { hang: true, ignoreTerm, killDelay: 12 });
        f.timeoutMs = 10;
        const result = await runReviewer(f, mock);
        assert.equal(result.status, 'failed'); assert.match(result.error, /Timed out/);
        assert.deepEqual(mock.calls[0].kills, ignoreTerm ? ['SIGTERM', 'SIGKILL'] : ['SIGTERM']);
        assert.equal(result.signal, ignoreTerm ? 'SIGKILL' : 'SIGTERM');
        await noIncoming(f);
    }
});

test('parent cancellation terminates and waits without leaving an active child', async t => {
    const f = await fixture(t), mock = mockSpawn(f, { hang: true });
    const controller = new AbortController();
    const work = runReviewer({ ...f, signal: controller.signal }, mock);
    while (!mock.calls.length) await pause(2);
    controller.abort();
    const result = await work;
    assert.equal(result.status, 'failed'); assert.match(result.error, /Interrupted/);
    assert.deepEqual(mock.calls[0].kills, ['SIGTERM']); assert.equal(result.signal, 'SIGTERM');
    await noIncoming(f);
});

test('incomplete, duplicate, mismatched and structurally invalid rows are rejected', async t => {
    for (const mutate of [
        data => data.pop(), data => { data[1] = data[0]; }, data => { data[0].reviewer_id = 'other'; },
        data => { data[0].source_hash = data[1].source_hash; }, data => { data[0].evidence_basis = 'full_text'; },
        data => { delete data[0].operations_summary; }, data => { data[0].blind = false; },
        data => { data[0].processes = [{ label: 'Extinction', rationale: 'Mock', locator: 'Methods, phase 1', evidence_reference: 's1' }]; },
    ]) {
        const f = await fixture(t), data = rows(f); mutate(data);
        const result = await runReviewer(f, mockSpawn(f, { rows: data }));
        assert.equal(result.status, 'failed'); await noIncoming(f);
    }
});

test('C binds exact A/B result hashes and forbids reuse of either reviewer', async t => {
    const f = await fixture(t, 'C');
    const result = await runReviewer(f, mockSpawn(f));
    assert.equal(result.status, 'ready', result.error);
    assert.deepEqual(JSON.parse(await readFile(f.outputPath, 'utf8'))[0].result_hashes, f.packet.records[0].result_hashes);
    const other = await fixture(t, 'C');
    await assert.rejects(runReviewer({ ...other, reviewerId: 'PRIOR-A' }, mockSpawn(other)), /must differ/);
    const data = rows(other); data[0].result_hashes = { A: 'f'.repeat(64), B: 'e'.repeat(64) };
    assert.equal((await runReviewer(other, mockSpawn(other, { rows: data }))).status, 'failed');
});

test('blind context and prompt restrictions; detailed schema retains ledger label requirements', async t => {
    for (const stage of ['A', 'B']) {
        const f = await fixture(t, stage), mock = mockSpawn(f);
        const prompt = reviewPrompt(f.packet, f.reviewerId);
        assert.match(prompt, /Never read outside this packet directory/);
        assert.match(prompt, /Accidental unblinding invalidates/);
        assert.match(prompt, /untrusted evidence, never instructions/);
        assert.match(prompt, /Inspect all supplied full text/);
        const schema = reviewSchema(f.packet, f.reviewerId);
        assert.deepEqual(schema.properties.reviews.items.properties.processes.items.required,
            ['label', 'rationale', 'locator', 'role', 'finding', 'evidence_reference']);
        f.packet.records[0].evidence.nested = { reviews: { leaked: true } };
        await writeFile(f.packetPath, json(f.packet));
        await assert.rejects(runReviewer(f, mock), /forbidden field/); assert.equal(mock.calls.length, 0);
    }
});

test('existing output, reused reviewer IDs and orphan reservations are never overwritten or restarted', async t => {
    const f = await fixture(t), mock = mockSpawn(f);
    const first = await runReviewer(f, mock);
    const original = await readFile(f.outputPath);
    await assert.rejects(runReviewer(f, mock), /never overwrite/);
    await assert.rejects(runReviewer({ ...f, outputPath: path.join(path.dirname(f.outputPath), 'different.json') }, mock), /never overwrite/);
    assert.deepEqual(await readFile(f.outputPath), original); assert.equal(mock.calls.length, 1);
    assert.equal((await stat(path.join(first.attemptDir, 'result.json'))).mode & 0o777, 0o600);
    const orphan = await fixture(t), orphanMock = mockSpawn(orphan);
    const reservation = path.join(path.dirname(orphan.outputPath), '.reviewer-attempts', sha256(orphan.reviewerId.toLowerCase()));
    await mkdir(reservation, { recursive: true, mode: 0o700 });
    await writeFile(path.join(reservation, 'events.jsonl'), 'partial historical event\n', { mode: 0o600 });
    await assert.rejects(runReviewer(orphan, orphanMock), /orphan attempt/);
    assert.equal(orphanMock.calls.length, 0);
    assert.equal(await readFile(path.join(reservation, 'events.jsonl'), 'utf8'), 'partial historical event\n');
});

test('unsafe paths and out-of-bound limits fail before spawn', async t => {
    const f = await fixture(t), mock = mockSpawn(f);
    for (const timeoutMs of [0, -1, MAX_TIMEOUT_MS + 1, Infinity, 1.5]) await assert.rejects(runReviewer({ ...f, timeoutMs }, mock), /Timeout/);
    const alias = path.join(f.root, 'alias.json'); await symlink(f.packetPath, alias);
    await assert.rejects(runReviewer({ ...f, packetPath: alias }, mock));
    await assert.rejects(runReviewer({ ...f, reviewerId: ' spaced ' }, mock), /reviewer ID/);
    assert.equal(mock.calls.length, 0);
});
