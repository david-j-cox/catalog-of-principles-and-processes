import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, realpath, unlink } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { loadRun, status as ledgerStatus, sha256, STAGES, UUID } from './ledger.mjs';
import { collectBatch, makePacket, ingestBatch, saveOnce } from './queue.mjs';
import { runReviewer } from './reviewer.mjs';

const bound = value => assert.ok(Number.isSafeInteger(value) && value >= 1 && value <= 20, 'maxArticles must be 1..20');
const message = error => String(error.message ?? error).slice(0, 1000);
const finished = item => STAGES.every(stage => item.valid_stages.includes(stage));

async function regular(file, optional = false) {
    let handle;
    try {
        handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        assert.ok((await handle.stat()).isFile(), 'Expected a regular cycle artifact');
        return await handle.readFile();
    } catch (error) { if (optional && error.code === 'ENOENT') return null; throw error; }
    finally { await handle?.close(); }
}

async function privateDirectory(dir, exclusive = false) {
    try { await mkdir(dir, { mode: 0o700 }); }
    catch (error) { if (exclusive || error.code !== 'EEXIST') throw error; }
    const stat = await lstat(dir);
    assert.ok(stat.isDirectory() && !stat.isSymbolicLink() && !(stat.mode & 0o077), 'Cycle directory must be private and not a symlink');
}

async function persist(file, value) {
    const receipt = await saveOnce(file, value);
    for (const target of [file, path.dirname(file)]) {
        const handle = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
        try { await handle.sync(); } finally { await handle.close(); }
    }
    return receipt;
}

async function acquireLock(runDir) {
    const file = path.join(runDir, '.cycle.lock');
    let handle;
    try { handle = await open(file, 'wx', 0o600); }
    catch (error) {
        if (error.code === 'EEXIST') throw new Error('Cycle lock exists; concurrent or orphan cycle requires parent inspection and recovery');
        throw error;
    }
    const identity = await handle.stat();
    const owner = Buffer.from(`${JSON.stringify({ owner: randomUUID(), pid: process.pid })}\n`);
    let registered = false;
    // Never probe PIDs or steal a stale lock. Even PID reuse must fail closed.
    const release = async () => {
        try {
            const current = await lstat(file);
            assert.ok(current.isFile() && current.dev === identity.dev && current.ino === identity.ino,
                'Cycle lock ownership changed; leave it for parent recovery');
            assert.ok(!registered || (await regular(file)).equals(owner), 'Cycle lock owner changed; leave it for parent recovery');
            await unlink(file);
        } finally { await handle.close(); }
    };
    try {
        await handle.writeFile(owner);
        await handle.sync();
        registered = true;
    } catch (error) { await release(); throw error; }
    return release;
}

function checkEvidence(evidence) {
    assert.ok(evidence && Array.isArray(evidence.sources), 'Collector must provide evidence sources');
    const primary = evidence.sources.some(source => ['full_text', 'verified_abstract'].includes(source.evidence_basis)
        && source.evidence_basis === evidence.evidence_basis && source.identity?.verified === true
        && typeof source.text === 'string' && source.text.trim());
    if (primary) return;
    const failed = (evidence.attempts ?? []).some(attempt => {
        const code = Number(attempt.http_status);
        return code === 408 || code === 429 || code >= 500
            || ['network_error', 'timeout', 'parse_error', 'response_too_large', 'redirect_refused', 'pending',
                'service_error', 'truncated_response', 'source_text_limit_exceeded', 'local_pdf_error', 'body_inspection_required'].includes(attempt.outcome)
            || (attempt.outcome === 'http_error' && ![404, 410].includes(code));
    });
    assert.ok(!failed && !(evidence.gaps || []).includes('scheduling_failed'), 'Retrieval failed without a verified source; preserve attempts and stop before review dispatch');
}

function relevantErrors(report, ids) {
    return report.errors.filter(error => {
        const id = error.id ?? error.path?.match(/^locks\/([0-9a-f-]+)\.lock$/)?.[1];
        return !id || ids.includes(id);
    });
}

function checkPlan(plan, run, dir) {
    assert.equal(plan.schema_version, 1, 'Unsupported cycle plan');
    assert.ok(UUID.test(plan.cycle_id), 'Invalid cycle UUID');
    assert.equal(dir, path.join(run.runDir, 'cycles', plan.cycle_id), 'Cycle plan must belong to this run directory');
    assert.equal(plan.run_id, run.manifest.run_id, 'Cycle belongs to a different run');
    assert.equal(plan.manifest_hash, sha256(JSON.stringify(run.manifest)), 'Cycle manifest changed');
    bound(plan.max_articles);
    const ids = new Set(run.manifest.records.map(item => item.id));
    assert.ok(Array.isArray(plan.selected) && plan.selected.length <= plan.max_articles
        && new Set(plan.selected).size === plan.selected.length && plan.selected.every(id => ids.has(id)), 'Invalid selected UUIDs');
    assert.deepEqual(run.manifest.records.filter(item => plan.selected.includes(item.id)).map(item => item.id), plan.selected,
        'Selected UUIDs must retain manifest order');
    assert.ok(Array.isArray(plan.exclude_ids) && plan.exclude_ids.every(id => ids.has(id) && !plan.selected.includes(id)), 'Invalid excluded UUIDs');
    const reviewers = new Set();
    for (const stage of STAGES) {
        const assignment = plan.stages[stage];
        assert.equal(assignment.stage, stage);
        assert.deepEqual(assignment.ids, plan.selected.filter(id => !plan.initial_valid_stages[id].includes(stage)));
        assert.equal(assignment.packetPath, path.join(dir, `${stage}.packet.json`));
        assert.equal(assignment.outputPath, path.join(dir, `${stage}.output.json`));
        assert.ok(typeof assignment.reviewerId === 'string' && assignment.reviewerId.trim() === assignment.reviewerId
            && assignment.reviewerId.startsWith(`cycle-${plan.cycle_id}-${stage}-`), 'Invalid saved reviewer identity');
        reviewers.add(assignment.reviewerId.toLowerCase());
    }
    assert.equal(reviewers.size, 3, 'Stage reviewers must differ');
}

function checkReady(outcome, assignment) {
    assert.equal(outcome.status, 'ready', outcome.error || outcome.failure || 'Reviewer did not finish successfully');
    assert.equal(outcome.exit_code, 0, 'Reviewer process did not exit successfully');
    assert.ok(!outcome.signal && !outcome.failure && !outcome.error, 'Reviewer process failed');
    assert.equal(outcome.ingested, false, 'Only the parent may ingest reviewer output');
    assert.equal(outcome.reviewer_id, assignment.reviewerId, 'Unexpected reviewer identity');
    assert.equal(outcome.stage, assignment.stage, 'Unexpected reviewer stage');
    assert.equal(outcome.outputPath, assignment.outputPath, 'Unexpected reviewer output path');
}

/**
 * One invocation processes at most 20 manifest UUIDs. Counts always describe the
 * entire validated ledger, including inherited exclusions and externally assigned
 * UUIDs. cycle_complete describes only this selection and is not scientific or
 * human validation. No promotion, scheduling, auth changes or automatic retries.
 * dependencies may replace collector, runReviewer, loadRun, status, collectBatch,
 * makePacket and ingestBatch. A mock runReviewer must return the real receipt shape.
 * Resume with <runDir>/cycles/<cycle_id>/plan.json; an orphan lock/dispatch needs
 * parent inspection and recovery, never automatic deletion or a fresh paid attempt.
 */
export async function runCycle({ runDir, maxArticles, resumeCycle, excludeIds = [], dependencies = {} } = {}) {
    assert.ok(typeof runDir === 'string' && runDir.trim(), 'Explicit runDir required');
    if (maxArticles !== undefined) bound(maxArticles);
    assert.ok(Array.isArray(excludeIds) && new Set(excludeIds).size === excludeIds.length
        && excludeIds.every(id => typeof id === 'string' && UUID.test(id)), 'excludeIds must contain unique canonical UUIDs');
    const api = { loadRun, status: ledgerStatus, collectBatch, makePacket, ingestBatch, runReviewer, ...dependencies };
    let release, plan, dir, report, phase = 'lock', stage, cycleStatus = 'stopped';
    const errors = [];
    try {
        runDir = await realpath(runDir);
        release = await acquireLock(runDir);
        phase = 'plan';
        const run = await api.loadRun(runDir);
        for (const id of excludeIds) assert.ok(run.manifest.records.some(item => item.id === id), 'Unknown excluded UUID');
        report = await api.status(runDir);
        await privateDirectory(path.join(runDir, 'cycles'));
        if (resumeCycle) {
            assert.equal(path.basename(resumeCycle), 'plan.json', 'resumeCycle must name a saved plan.json');
            dir = await realpath(path.dirname(path.resolve(resumeCycle)));
            assert.equal(path.dirname(dir), path.join(runDir, 'cycles'), 'Resume path must be inside this run');
            await privateDirectory(dir);
            const data = await regular(path.join(dir, 'plan.json'));
            const seal = JSON.parse(await regular(path.join(dir, 'plan.sha256.json')));
            assert.equal(sha256(data), seal.sha256, 'Cycle plan digest mismatch');
            plan = JSON.parse(data);
            checkPlan(plan, run, dir);
            if (maxArticles !== undefined) assert.equal(maxArticles, plan.max_articles, 'Resume bound differs from saved plan');
        } else {
            maxArticles ??= 10;
            bound(maxArticles);
            const byId = new Map(report.records.map(item => [item.id, item]));
            const selected = run.manifest.records.filter(item => !finished(byId.get(item.id)) && !excludeIds.includes(item.id))
                .slice(0, maxArticles).map(item => item.id);
            const cycleId = randomUUID();
            dir = path.join(runDir, 'cycles', cycleId);
            await privateDirectory(dir, true);
            plan = { schema_version: 1, cycle_id: cycleId, run_id: run.manifest.run_id,
                manifest_hash: sha256(JSON.stringify(run.manifest)), max_articles: maxArticles,
                selected, exclude_ids: excludeIds, initial_valid_stages: Object.fromEntries(selected.map(id => [id, byId.get(id).valid_stages])),
                stages: Object.fromEntries(STAGES.map(stage => [stage, { stage,
                    ids: selected.filter(id => !byId.get(id).valid_stages.includes(stage)),
                    packetPath: path.join(dir, `${stage}.packet.json`), outputPath: path.join(dir, `${stage}.output.json`),
                    reviewerId: `cycle-${cycleId}-${stage}-${randomUUID()}` }])) };
            checkPlan(plan, run, dir);
            const saved = await persist(path.join(dir, 'plan.json'), plan);
            await persist(path.join(dir, 'plan.sha256.json'), { sha256: saved.sha256 });
        }
        const planHash = sha256(await regular(path.join(dir, 'plan.json')));
        const checkpoint = (name, value) => persist(path.join(dir, name), { plan_hash: planHash, ...value });
        const readCheckpoint = async name => {
            const data = await regular(path.join(dir, name), true);
            if (!data) return null;
            const value = JSON.parse(data);
            assert.equal(value.plan_hash, planHash, 'Checkpoint belongs to a different plan');
            return value;
        };
        assert.ok(!plan.selected.some(id => excludeIds.includes(id)
            && !finished(report.records.find(item => item.id === id))), 'Saved selection has a live external assignment; stop for parent recovery');

        phase = 'evidence';
        const evidenceDirectory = await lstat(path.join(runDir, 'evidence'));
        assert.ok(evidenceDirectory.isDirectory() && !evidenceDirectory.isSymbolicLink(), 'Evidence directory cannot be a symlink');
        for (const id of plan.selected) {
            const evidencePath = path.join(runDir, 'evidence', `${id}.json`);
            if (!await regular(evidencePath, true)) {
                assert.ok(!await readCheckpoint(`evidence-${id}.json`), 'Checkpointed evidence is missing; parent recovery required');
                // Reject operational retrieval failures BEFORE queue persists a fallback.
                const collector = api.collector ?? (await import('./sources.mjs')).collectEvidence;
                await api.collectBatch({ runDir, ids: [id], limit: 1, collector: async record => {
                    const evidence = await collector(record);
                    try { checkEvidence(evidence); }
                    catch (error) {
                        await checkpoint(`retrieval-failed-${id}-${randomUUID()}.json`, { id, evidence });
                        throw error;
                    }
                    return evidence;
                } });
            }
            const data = await regular(evidencePath);
            checkEvidence(JSON.parse(data));
            await checkpoint(`evidence-${id}.json`, { id, evidencePath, sha256: sha256(data) });
        }

        for (stage of STAGES) {
            phase = 'stage';
            const assignment = plan.stages[stage];
            const { ids, packetPath, outputPath, reviewerId } = assignment;
            report = await api.status(runDir);
            const valid = new Set(report.records.filter(item => item.valid_stages.includes(stage)).map(item => item.id));
            if (!ids.length || ids.every(id => valid.has(id))) continue;
            const priorReceipt = await readCheckpoint(`${stage}.result.json`);
            const dispatched = await readCheckpoint(`${stage}.dispatched.json`);
            assert.ok(!await readCheckpoint(`${stage}.ingested.json`), 'Previously ingested stage is no longer valid; parent recovery required');
            if (!priorReceipt && !dispatched) {
                assert.ok(!ids.some(id => valid.has(id)), 'Stage selection changed; preserve exact assignment for parent recovery');
                assert.equal(relevantErrors(report, plan.selected).length, 0, 'Invalid ledger artifacts require parent recovery before dispatch');
            }
            if (stage === 'C') assert.ok(ids.every(id => {
                const item = report.records.find(record => record.id === id);
                return item.valid_stages.includes('A') && item.valid_stages.includes('B');
            }), 'C requires valid persisted A and B');
            for (const id of ids) {
                const evidence = await readCheckpoint(`evidence-${id}.json`);
                assert.equal(sha256(await regular(evidence.evidencePath)), evidence.sha256, 'Evidence changed during cycle');
            }
            await api.makePacket({ runDir, stage, ids, limit: plan.max_articles, out: packetPath });
            const packetBytes = await regular(packetPath);
            const packet = JSON.parse(packetBytes);
            assert.equal(packet.stage, stage);
            assert.equal(packet.run_id, plan.run_id);
            assert.deepEqual(packet.records.map(item => item.id), ids, 'Queue packet differs from saved assignment');
            const packetHash = sha256(packetBytes);
            await checkpoint(`${stage}.prepared.json`, { ...assignment, packet_hash: packetHash });
            let outcome = priorReceipt?.outcome;
            if (!outcome && dispatched) {
                assert.equal(dispatched.packet_hash, packetHash, 'Dispatched packet changed');
                // The reviewer may have finished just before the parent crashed.
                const attempts = path.join(dir, '.reviewer-attempts');
                const attemptDir = path.join(attempts, sha256(reviewerId.toLowerCase()));
                const resultBytes = await regular(path.join(attemptDir, 'result.json'), true);
                assert.ok(resultBytes, 'Orphan reviewer dispatch; inspect saved attempt before parent recovery');
                await privateDirectory(attempts);
                await privateDirectory(attemptDir);
                const started = JSON.parse(await regular(path.join(attemptDir, 'started.json')));
                assert.equal(started.packet_sha256, packetHash, 'Recovered reviewer packet changed');
                outcome = JSON.parse(resultBytes);
            }
            if (!outcome) {
                assert.equal(await regular(outputPath, true), null, 'Orphan output requires parent recovery');
                await checkpoint(`${stage}.dispatched.json`, { ...assignment, packet_hash: packetHash });
                try { outcome = await api.runReviewer({ packetPath, outputPath, reviewerId }); }
                catch (error) { outcome = { status: 'failed', error: message(error) }; }
            }
            await checkpoint(`${stage}.result.json`, { outcome });
            checkReady(outcome, assignment);
            const outputHash = sha256(await regular(outputPath));
            assert.equal(outputHash, outcome.output_sha256, 'Reviewer output changed');
            assert.equal(sha256(await regular(packetPath)), packetHash, 'Packet changed during review');
            phase = 'ingest';
            // Queue validates the ENTIRE exact output before writing any rows. A
            // partial commit may only retry these same bytes, never filtered rows.
            await api.ingestBatch({ runDir, packetPath, file: outputPath, reviewerId });
            assert.equal(sha256(await regular(outputPath)), outputHash, 'Output changed during ingest');
            report = await api.status(runDir);
            assert.ok(ids.every(id => report.records.find(item => item.id === id).valid_stages.includes(stage)),
                'Ingest did not produce valid stage artifacts');
            await checkpoint(`${stage}.ingested.json`, { ids, packet_hash: packetHash, output_hash: outputHash });
        }
        phase = 'completion';
        report = await api.status(runDir);
        assert.ok(plan.selected.every(id => finished(report.records.find(item => item.id === id))), 'Selected UUIDs remain incomplete');
        cycleStatus = plan.selected.length ? 'cycle_complete' : 'idle';
        await checkpoint('complete.json', { selected: plan.selected, scope: 'Selected UUIDs: AI processing only; parent inspection required before promotion' });
    } catch (error) {
        cycleStatus = phase === 'lock' ? 'blocked' : 'stopped';
        const detail = { phase, ...(stage ? { stage } : {}), error: message(error) };
        errors.push(detail);
        if (plan && dir) {
            try { await persist(path.join(dir, `stopped-${randomUUID()}.json`), { cycle_id: plan.cycle_id, ...detail }); }
            catch (saveError) { errors.push({ phase: 'checkpoint', error: message(saveError) }); }
        }
    } finally {
        if (release) {
            try {
                report = await api.status(runDir);
                if (cycleStatus === 'cycle_complete') assert.ok(plan.selected.every(id => finished(report.records.find(item => item.id === id))),
                    'Selected UUIDs lost validity before cycle completion');
            }
            catch (error) { report = null; cycleStatus = 'stopped'; errors.push({ phase: 'status', error: message(error) }); }
            try { await release(); }
            catch (error) { cycleStatus = 'stopped'; errors.push({ phase: 'lock', error: message(error) }); }
        }
    }
    return { cycle_id: plan?.cycle_id ?? null, selected: plan?.selected ?? [], status: cycleStatus,
        stagecounts: report?.stages ?? { A: null, B: null, C: null }, adjudicated: report?.adjudicated ?? null,
        pending: report?.pending ?? null, errors: [...errors, ...(report?.errors ?? [])] };
}

async function main() {
    const { values } = parseArgs({ options: { 'run-dir': { type: 'string' }, 'max-articles': { type: 'string' },
        'resume-cycle': { type: 'string' }, 'exclude-ids': { type: 'string' } }, strict: true });
    assert.ok(values['run-dir'] && values['max-articles'], 'Explicit --run-dir and --max-articles are required');
    assert.match(values['max-articles'], /^(?:[1-9]|1[0-9]|20)$/, '--max-articles must be 1..20');
    const result = await runCycle({ runDir: values['run-dir'], maxArticles: Number(values['max-articles']),
        resumeCycle: values['resume-cycle'], excludeIds: values['exclude-ids']?.split(',') ?? [] });
    console.log(JSON.stringify(result));
    if (!['cycle_complete', 'idle'].includes(result.status)) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
    main().catch(error => { console.error(message(error)); process.exitCode = 1; });
}
