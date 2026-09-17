import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRun, loadRun, status, validateReview, writeReview, sha256, sourceHash, STAGES } from './ledger.mjs';

const exec = promisify(execFile);
const ID = '08c75aed-aae9-4afd-ba1a-2698fc2fe0c1';
const EXCLUDED = '58b95aae-3378-481d-8e8b-ff5f9b76983b';
const THIRD = '66d644fd-5349-4b9f-9127-0c466395c392';
const ZERO = '0'.repeat(64);
const ARTICLE = { id: ID, title: 'Synthetic article', abstract: 'An unverified stored abstract.', processes: ['Legacy-only label'], reviewed: true, signoffs: ['Legacy human'], 'ai-reviewed': true, 'ai-signoffs': 3 };
const TAXONOMY = { kinds: { Extinction: 'process', 'Positive Reinforcement': 'principle', 'Response Rate': 'measure', 'Delay Discounting': 'phenomenon', 'Matching Law': 'model' } };
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const artifact = (f, stage, id = ID) => path.join(f.runDir, 'reviews', stage, `${id}.json`);
const evidencePath = (f, id = ID) => path.join(f.runDir, 'evidence', `${id}.json`);
const SOURCE_ID = 'primary:experiment-1';
const label = (name) => ({ label: name, rationale: 'Experiment 1 reports the defining operations and comparison.', locator: 'Experiment 1, Results, paragraph 2', role: 'focal', finding: TAXONOMY.kinds[name] === 'process' ? 'implemented' : 'observed', evidence_reference: SOURCE_ID });
const source = (basis = 'full_text', overrides = {}) => ({
  source_id: SOURCE_ID, evidence_basis: basis,
  text: 'Synthetic source fixture. Experiment 1, Methods: response-contingent delivery. Results: response rates increased against the comparison condition.',
  identity: { verified: ['full_text', 'verified_abstract'].includes(basis), method: 'synthetic fixture identity check' },
  ...overrides,
});

async function fixture(t, { records = [ARTICLE, { ...ARTICLE, id: EXCLUDED, excluded: 'front-matter' }], codebook = false, initialize = true } = {}) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'corpus-ledger-test-'));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const options = { runDir: path.join(temporary, 'run'), sourcePath: path.join(temporary, 'data.json'), taxonomyPath: path.join(temporary, 'label_kinds.json'), protocolPath: path.join(temporary, 'protocol.md') };
  await writeFile(options.sourcePath, json(records));
  await writeFile(options.taxonomyPath, json(TAXONOMY));
  await writeFile(options.protocolPath, '# Synthetic test protocol\n');
  if (codebook) {
    options.codebookPath = path.join(temporary, 'codebook.json');
    await writeFile(options.codebookPath, json({ version: 1, labels: TAXONOMY.kinds }));
  }
  return { ...options, options, temporary, run: initialize ? await createRun(options) : null };
}
async function evidence(f, id = ID, basis = 'unavailable', overrides = {}) {
  const entry = f.run.manifest.records.find((record) => record.id === id);
  const data = json({ id, source_hash: entry.source_hash, evidence_basis: basis, sources: basis === 'unavailable' ? [] : [source(basis)], ...overrides });
  await writeFile(evidencePath(f, id), data);
  return sha256(data);
}
async function review(f, stage = 'A', { id = ID, basis = 'unavailable', ...overrides } = {}) {
  const entry = f.run.manifest.records.find((record) => record.id === id);
  const decision = basis === 'full_text' ? 'supported' : basis === 'verified_abstract' ? 'provisional' : 'needs_human';
  const record = {
    id, run_id: f.run.manifest.run_id, source_hash: entry.source_hash,
    taxonomy_hash: f.run.manifest.taxonomy_hash, protocol_hash: f.run.manifest.protocol_hash,
    ...(f.run.manifest.codebook_hash ? { codebook_hash: f.run.manifest.codebook_hash } : {}),
    evidence_hash: sha256(await readFile(evidencePath(f, id))), reviewer_id: `agent-${stage}`, stage,
    evidence_basis: basis, decision, processes: [], principles: [], other_tags: [],
    empirical_status: basis === 'full_text' ? 'empirical' : 'uncertain', exclusion_reason: null,
    rationale: basis === 'full_text' ? 'The inspected source reports the listed operations and relations.' : 'The available source does not establish substantive classifications; obtain the primary body.',
    operations_summary: basis === 'full_text' ? 'Experiment 1 specifies response-contingent delivery and compares measured response rates.' : 'Operations cannot be established from the available source.',
    gaps: decision === 'supported' ? [] : ['Obtain and inspect identity-verified full text.'],
    ...(stage === 'C' ? { result_hashes: {} } : { blind: true }), ...overrides,
  };
  if (stage === 'C' && !Object.hasOwn(overrides, 'result_hashes')) {
    for (const other of ['A', 'B']) record.result_hashes[other] = sha256(await readFile(artifact(f, other, id)));
  }
  return record;
}
async function finish(f, id = ID, basis = 'unavailable', overrides = {}) {
  await evidence(f, id, basis);
  for (const stage of STAGES) await writeReview(f.runDir, stage, await review(f, stage, { id, basis, ...overrides }));
}

test('snapshot freezes every record including exclusions and never inherits legacy signoffs', async (t) => {
  const f = await fixture(t);
  const loaded = await loadRun(f.runDir);
  assert.deepEqual(loaded.records, [ARTICLE, { ...ARTICLE, id: EXCLUDED, excluded: 'front-matter' }]);
  assert.equal(loaded.manifest.records[0].source_hash, sha256(JSON.stringify(ARTICLE)));
  assert.equal(loaded.manifest.records[0].key, `${ID}:${sourceHash(ARTICLE)}:${loaded.manifest.taxonomy_hash}`);
  for (const [input, snapshot] of [[f.sourcePath, 'data.json'], [f.taxonomyPath, 'label_kinds.json'], [f.protocolPath, 'protocol.md']]) {
    assert.deepEqual(await readFile(input), await readFile(path.join(f.runDir, 'snapshot', snapshot)));
  }
  const report = await status(f.runDir);
  assert.equal(report.total, 2);
  assert.equal(report.excluded.total, 1);
  assert.equal(report.processed, 0);
  assert.equal(report.adjudicated, 0);
  assert.equal(report.pending, 2);
  assert.equal(report.complete, false);
  assert.equal(report.errors.length, 0);
  for (const stage of STAGES) assert.deepEqual(await readdir(path.join(f.runDir, 'reviews', stage)), []);
});

test('entire 11,920-record denominator includes all 560 exclusions', async (t) => {
  const records = Array.from({ length: 11920 }, (_, index) => ({ id: `66d644fd-5349-4b9f-9127-${String(index).padStart(12, '0')}`, title: 'Synthetic denominator fixture', excluded: index < 560, reviewed: true, signoffs: ['legacy'] }));
  const f = await fixture(t, { records });
  const report = await status(f.runDir);
  assert.equal(f.run.records.length, 11920);
  assert.equal(report.total, 11920);
  assert.equal(report.excluded.total, 560);
  assert.equal(report.pending, 11920);
  assert.equal(report.adjudicated, 0);
  assert.equal(report.complete, false);
});

test('exact init retry resumes, source edits cannot change a frozen run, and distinct runs get distinct IDs', async (t) => {
  const f = await fixture(t);
  assert.equal((await createRun(f.options)).manifest.run_id, f.run.manifest.run_id);
  const next = await createRun({ ...f.options, runDir: path.join(f.temporary, 'second-run') });
  assert.notEqual(next.manifest.run_id, f.run.manifest.run_id);
  await writeFile(f.sourcePath, json([{ ...ARTICLE, title: 'Changed' }]));
  assert.equal((await loadRun(f.runDir)).records[0].title, ARTICLE.title);
  await assert.rejects(createRun(f.options), /stale or conflicting source_hash/);
});

test('interrupted snapshot init resumes missing files but rejects partial or changed files', async (t) => {
  const f = await fixture(t);
  const filename = path.join(f.runDir, 'snapshot', 'data.json');
  await rm(filename);
  await assert.rejects(loadRun(f.runDir), /ENOENT/);
  assert.equal((await createRun(f.options)).manifest.total, 2);
  await writeFile(filename, '[{');
  await assert.rejects(createRun(f.options), /Conflicting immutable artifact/);
  await assert.rejects(status(f.runDir), /digest mismatch/);
});

test('concurrent initialization converges on one manifest without overwrite', async (t) => {
  const f = await fixture(t, { initialize: false });
  const runs = await Promise.all([createRun(f.options), createRun(f.options)]);
  assert.equal(runs[0].manifest.run_id, runs[1].manifest.run_id);
  assert.equal((await loadRun(f.runDir)).manifest.total, 2);
});

test('invalid and duplicate source IDs fail before creating a run', async (t) => {
  for (const records of [[], [null], [{ ...ARTICLE, id: undefined }], [{ ...ARTICLE, id: '../escape' }], [{ ...ARTICLE, id: ID.toUpperCase() }], [ARTICLE, { ...ARTICLE, excluded: true }]]) {
    const f = await fixture(t, { records, initialize: false });
    await assert.rejects(createRun(f.options), /array|object|UUID/);
    await assert.rejects(readFile(path.join(f.runDir, 'manifest.json')), /ENOENT/);
  }
});

test('invalid taxonomy and empty protocol fail closed', async (t) => {
  for (const taxonomy of [{}, { kinds: {} }, { kinds: { Extinction: 'topic' } }, { kinds: { ' Extinction': 'process' } }]) {
    const f = await fixture(t, { initialize: false });
    await writeFile(f.taxonomyPath, json(taxonomy));
    await assert.rejects(createRun(f.options), /Taxonomy|taxonomy/);
  }
  const f = await fixture(t, { initialize: false });
  await writeFile(f.protocolPath, '  \n');
  await assert.rejects(createRun(f.options), /Protocol/);
});

test('snapshot and manifest tampering are detected on every load and status', async (t) => {
  for (const file of ['manifest.json', 'manifest.sha256', 'snapshot/data.json', 'snapshot/label_kinds.json', 'snapshot/protocol.md']) {
    const f = await fixture(t);
    await writeFile(path.join(f.runDir, file), 'tampered');
    await assert.rejects(loadRun(f.runDir), /digest mismatch/);
    await assert.rejects(status(f.runDir), /digest mismatch/);
  }
});

test('even a resealed manifest cannot silently omit records from its frozen source', async (t) => {
  const f = await fixture(t);
  const manifest = structuredClone(f.run.manifest);
  manifest.records.pop();
  manifest.total--;
  const data = json(manifest);
  await writeFile(path.join(f.runDir, 'manifest.json'), data);
  await writeFile(path.join(f.runDir, 'manifest.sha256'), `${sha256(data)}\n`);
  await assert.rejects(loadRun(f.runDir), /whole source/);
});

test('configured codebook is frozen and its digest required in every output', async (t) => {
  const f = await fixture(t, { codebook: true });
  assert.equal(f.run.manifest.codebook_hash, sha256(await readFile(f.codebookPath)));
  assert.deepEqual(await readFile(f.codebookPath), await readFile(path.join(f.runDir, 'snapshot', 'codebook.json')));
  await evidence(f);
  const good = await review(f);
  assert.equal((await validateReview(f.runDir, 'A', good)).valid, true);
  const missing = { ...good };
  delete missing.codebook_hash;
  await assert.rejects(writeReview(f.runDir, 'A', missing), /codebook_hash/);
  await assert.rejects(writeReview(f.runDir, 'A', { ...good, codebook_hash: ZERO }), /codebook_hash/);
  await finish(f);
  await writeFile(f.codebookPath, json({ changed: true }));
  await assert.rejects(createRun(f.options), /codebook_hash/);
  await assert.rejects(createRun({ ...f.options, codebookPath: undefined }), /configuration differs/);
  assert.equal((await loadRun(f.runDir)).codebook.version, 1);
  await writeFile(path.join(f.runDir, 'snapshot', 'codebook.json'), '{}');
  await assert.rejects(status(f.runDir), /codebook_hash digest mismatch/);
});

test('evidence-limited three-stage completion remains needs_human and explicitly processing only', async (t) => {
  const f = await fixture(t);
  await finish(f);
  let report = await status(f.runDir);
  assert.equal(report.processed, 1);
  assert.equal(report.adjudicated, 1);
  assert.equal(report.needs_human, 1);
  assert.equal(report.pending, 1);
  assert.equal(report.complete, false);
  await finish(f, EXCLUDED, 'stored_abstract');
  report = await status(f.runDir);
  assert.equal(report.adjudicated, 2);
  assert.equal(report.needs_human, 2);
  assert.equal(report.supported, 0);
  assert.equal(report.complete, true);
  assert.equal(report.completion_scope, 'AI processing only');
  assert.deepEqual(report.excluded, { total: 1, adjudicated: 1 });
  assert.equal(report.evidence_basis.stored_abstract, 1);
});

test('processed counts paired A/B, adjudicated requires C, and counts come only from artifacts', async (t) => {
  const f = await fixture(t);
  await evidence(f);
  await writeReview(f.runDir, 'B', await review(f, 'B'));
  assert.deepEqual((await status(f.runDir)).stages, { A: 0, B: 1, C: 0 });
  await writeReview(f.runDir, 'A', await review(f));
  await writeFile(path.join(f.runDir, 'progress.json'), json({ done: 11920, complete: true }));
  const report = await status(f.runDir);
  assert.equal(report.processed, 1);
  assert.equal(report.adjudicated, 0);
  assert.equal(report.pending, 2);
  assert.equal(report.complete, false);
});

test('supported, provisional and needs_human counts partition adjudications', async (t) => {
  const f = await fixture(t, { records: [ARTICLE, { ...ARTICLE, id: EXCLUDED }, { ...ARTICLE, id: THIRD }] });
  await finish(f, ID, 'full_text', { processes: [label('Extinction')], principles: [{ ...label('Positive Reinforcement'), finding: 'observed', role: 'focal' }], other_tags: [label('Response Rate')] });
  await finish(f, EXCLUDED, 'verified_abstract', { processes: [label('Extinction')] });
  await finish(f, THIRD, 'title_only');
  const report = await status(f.runDir);
  assert.equal(report.complete, true);
  assert.equal(report.adjudicated, 3);
  assert.equal(report.supported, 1);
  assert.equal(report.provisional, 1);
  assert.equal(report.needs_human, 1);
});

test('review write is exact-retry safe, validation is read-only, conflicts never overwrite', async (t) => {
  const f = await fixture(t);
  await evidence(f);
  const record = await review(f);
  const checked = await validateReview(f.runDir, 'A', record);
  assert.equal(checked.valid, true);
  await assert.rejects(readFile(artifact(f, 'A')), /ENOENT/);
  const result = await writeReview(f.runDir, 'A', record);
  const original = await readFile(result.path);
  assert.equal(result.result_hash, sha256(original));
  assert.equal(result.created, true);
  assert.equal((await writeReview(f.runDir, 'A', record)).created, false);
  await assert.rejects(writeReview(f.runDir, 'A', { ...record, rationale: 'Conflicting changed rationale.' }), /Conflicting immutable artifact/);
  assert.deepEqual(await readFile(result.path), original);
  assert.deepEqual((await readdir(path.join(f.runDir, 'reviews', 'A'))).sort(), [`${ID}.json`, `${ID}.sha256`]);
  assert.deepEqual(await readdir(path.join(f.runDir, 'locks')), []);
});

test('review input is snapshotted before asynchronous work', async (t) => {
  const f = await fixture(t);
  await evidence(f);
  const record = await review(f);
  const pending = writeReview(f.runDir, 'A', record);
  record.reviewer_id = 'changed-while-writing';
  record.decision = 'supported';
  await pending;
  const saved = JSON.parse(await readFile(artifact(f, 'A'), 'utf8'));
  assert.equal(saved.reviewer_id, 'agent-A');
  assert.equal(saved.decision, 'needs_human');
});

test('review identities, stages, digests and required fields are exact', async (t) => {
  const f = await fixture(t);
  await evidence(f);
  const good = await review(f);
  for (const [key, value] of Object.entries({ id: THIRD, run_id: THIRD, source_hash: ZERO, taxonomy_hash: ZERO, protocol_hash: ZERO, evidence_hash: ZERO, stage: 'B', reviewer_id: ' ', evidence_basis: 'abstract', decision: 'done', empirical_status: 'yes', exclusion_reason: false, gaps: [''], operations_summary: '', rationale: '' })) {
    await assert.rejects(writeReview(f.runDir, 'A', { ...good, [key]: value }), undefined, key);
  }
  for (const id of ['../../escape', ID.toUpperCase(), `${ID}.json`, '00000000-0000-0000-0000-000000000000']) await assert.rejects(writeReview(f.runDir, 'A', { ...good, id }), /UUID/);
  for (const stage of ['a', '../A', 'adjudication', 'D']) await assert.rejects(writeReview(f.runDir, stage, good), /Stage/);
  for (const key of Object.keys(good)) {
    const partial = { ...good };
    delete partial[key];
    await assert.rejects(writeReview(f.runDir, 'A', partial), undefined, `missing ${key}`);
  }
  assert.equal((await status(f.runDir)).adjudicated, 0);
});

test('human signoffs and accidental unblinding cannot be written as review fields', async (t) => {
  const f = await fixture(t);
  await evidence(f);
  const good = await review(f);
  for (const field of ['reviewed', 'signoffs', 'human_signoffs', 'legacy_labels', 'result_hashes', 'codebook_hash']) await assert.rejects(writeReview(f.runDir, 'A', { ...good, [field]: true }), /unexpected field/);
  await assert.rejects(writeReview(f.runDir, 'A', { ...good, blind: false }), /blind:true/);
  await assert.rejects(writeReview(f.runDir, 'B', { ...good, stage: 'B', blind: false }), /blind:true/);
});

test('all low-evidence tiers require needs_human, uncertain type, no exclusion and empty arrays', async (t) => {
  const f = await fixture(t);
  for (const basis of ['stored_abstract', 'title_only', 'unavailable']) {
    await evidence(f, ID, basis);
    const good = await review(f, 'A', { basis });
    assert.equal((await validateReview(f.runDir, 'A', good)).valid, true);
    for (const change of [{ decision: 'supported' }, { decision: 'provisional' }, { empirical_status: 'non_empirical' }, { empirical_status: 'empirical' }, { exclusion_reason: 'No source found' }, { processes: [label('Extinction')] }, { principles: [label('Positive Reinforcement')] }, { other_tags: [label('Response Rate')] }, { gaps: [] }]) await assert.rejects(writeReview(f.runDir, 'A', { ...good, ...change }));
  }
});

test('verified abstract cannot support final decisions, and provisional requires explicit gaps', async (t) => {
  const f = await fixture(t);
  for (const basis of ['verified_abstract', 'full_text']) {
    await evidence(f, ID, basis);
    const record = await review(f, 'A', { basis, decision: 'provisional', gaps: ['Unreported parameter requires full-text inspection.'], processes: [label('Extinction')] });
    assert.equal((await validateReview(f.runDir, 'A', record)).valid, true);
    await assert.rejects(writeReview(f.runDir, 'A', { ...record, gaps: [] }), /explicit gaps/);
    if (basis === 'verified_abstract') await assert.rejects(writeReview(f.runDir, 'A', { ...record, decision: 'supported', gaps: [] }), /full_text/);
  }
});

test('taxonomy kinds, case-sensitive labels, duplicates and required label enums are enforced', async (t) => {
  const f = await fixture(t);
  await evidence(f, ID, 'full_text');
  const good = await review(f, 'A', { basis: 'full_text' });
  for (const change of [{ processes: [label('Positive Reinforcement')] }, { principles: [label('Extinction')] }, { other_tags: [label('Extinction')] }, { processes: [label('extinction')] }, { processes: [label('Unknown')] }, { processes: [label('Extinction'), label('Extinction')] }, { processes: [{ ...label('Extinction'), role: 'background' }] }, { processes: [{ ...label('Extinction'), finding: 'guessed' }] }, { processes: [{ ...label('Extinction'), evidence_reference: '' }] }, { principles: [{ ...label('Positive Reinforcement'), finding: 'implemented' }] }, { other_tags: [{ ...label('Delay Discounting'), finding: 'tested_not_demonstrated' }] }]) await assert.rejects(writeReview(f.runDir, 'A', { ...good, ...change }));
  assert.equal((await validateReview(f.runDir, 'A', { ...good, processes: [{ ...label('Extinction'), role: 'comparison', finding: 'implemented', evidence_reference: SOURCE_ID }] })).valid, true);
});

test('principles require their own evidence and cannot inherit a process locator', async (t) => {
  const f = await fixture(t);
  await evidence(f, ID, 'full_text');
  const good = await review(f, 'A', { basis: 'full_text', processes: [label('Extinction')] });
  for (const item of [{ label: 'Positive Reinforcement' }, { ...label('Positive Reinforcement'), rationale: '' }, { ...label('Positive Reinforcement'), locator: null }, { ...label('Positive Reinforcement'), locator: 'the article' }, { ...label('Positive Reinforcement'), locator: 'https://example.invalid/paper' }, { ...label('Positive Reinforcement'), locator: '' }]) await assert.rejects(writeReview(f.runDir, 'A', { ...good, principles: [item] }), /evidence|Label/);
});

test('every label must include role, finding and evidence_reference; omitted findings cannot evade relation checks', async (t) => {
  const f = await fixture(t);
  await evidence(f, ID, 'full_text');
  const good = await review(f, 'A', { basis: 'full_text' });
  for (const [field, name] of [['processes', 'Extinction'], ['principles', 'Positive Reinforcement'], ['other_tags', 'Delay Discounting']]) {
    for (const key of ['role', 'finding', 'evidence_reference']) {
      const incomplete = label(name);
      delete incomplete[key];
      await assert.rejects(writeReview(f.runDir, 'A', { ...good, [field]: [incomplete] }), new RegExp(`Label missing ${key}`));
    }
    if (field !== 'processes') {
      for (const finding of ['implemented', 'tested_not_demonstrated']) await assert.rejects(writeReview(f.runDir, 'A', { ...good, [field]: [{ ...label(name), finding }] }), /observed relation/);
    }
  }
  assert.equal((await status(f.runDir)).stages.A, 0);
});

test('label locators are meaningful, control-free text bounded to 2048 characters', async (t) => {
  const f = await fixture(t);
  await evidence(f, ID, 'full_text');
  const good = await review(f, 'A', { basis: 'full_text' });
  for (const locator of ['   ', '...', '---', 'Results\u0000page 2', 'Results\u001fparagraph 1', 'x'.repeat(2049)]) {
    await assert.rejects(writeReview(f.runDir, 'A', { ...good, processes: [{ ...label('Extinction'), locator }] }), /specific locator/);
  }
  for (const locator of ['p. 2', 'Methods\nExperiment 1, paragraph 2', 'Results paragraph 1: '.padEnd(2048, 'a')]) {
    assert.equal((await validateReview(f.runDir, 'A', { ...good, processes: [{ ...label('Extinction'), locator }] })).valid, true);
  }
});

test('evidence tier cannot be self-asserted without a matching verified nonempty source', async (t) => {
  const f = await fixture(t);
  for (const basis of ['full_text', 'verified_abstract']) {
    for (const sources of [undefined, null, {}, [], [source(basis, { text: '' })], [source(basis, { text: ' \n\t' })], [source(basis, { identity: { verified: false } })], [source('stored_abstract', { identity: { verified: true } })], [source(basis === 'full_text' ? 'verified_abstract' : 'full_text')]]) {
      await evidence(f, ID, basis, { sources });
      const record = await review(f, 'A', { basis });
      assert.equal(record.evidence_hash, sha256(await readFile(evidencePath(f))));
      await assert.rejects(writeReview(f.runDir, 'A', record), /sources must be an array|matching verified source/);
    }
  }
  assert.deepEqual(await readdir(path.join(f.runDir, 'reviews', 'A')), []);
});

test('source identity, text, tier and unique IDs are structurally validated', async (t) => {
  const f = await fixture(t);
  for (const invalid of [null, {}, source('full_text', { source_id: undefined }), source('full_text', { source_id: ' ' }), source('full_text', { source_id: ` ${SOURCE_ID}` }), source('full_text', { source_id: 7 }), source('abstract'), source('full_text', { text: undefined }), source('full_text', { text: null }), source('full_text', { text: {} }), source('full_text', { identity: undefined }), source('full_text', { identity: {} }), source('full_text', { identity: { verified: 'true' } })]) {
    await evidence(f, ID, 'full_text', { sources: [invalid] });
    await assert.rejects(writeReview(f.runDir, 'A', await review(f, 'A', { basis: 'full_text' })), /source|identity/);
  }
  for (const duplicate of [source(), source('stored_abstract')]) {
    await evidence(f, ID, 'full_text', { sources: [source(), duplicate] });
    await assert.rejects(writeReview(f.runDir, 'A', await review(f, 'A', { basis: 'full_text' })), /Duplicate evidence source_id/);
  }
});

test('labels reference an exact admissible source, not an unverified or lower-tier neighbor', async (t) => {
  const f = await fixture(t);
  for (const basis of ['full_text', 'verified_abstract']) {
    const neighbors = [
      source(basis, { source_id: 'unverified', identity: { verified: false } }),
      source(basis, { source_id: 'empty', text: '  ' }),
      source('stored_abstract', { source_id: 'stored', identity: { verified: true } }),
      source('title_only', { source_id: 'title', identity: { verified: true } }),
      source(basis === 'full_text' ? 'verified_abstract' : 'full_text', { source_id: 'wrong-tier' }),
    ];
    await evidence(f, ID, basis, { sources: [source(basis), ...neighbors] });
    const good = await review(f, 'A', { basis });
    for (const [field, name] of [['processes', 'Extinction'], ['principles', 'Positive Reinforcement'], ['other_tags', 'Response Rate']]) {
      for (const reference of ['not-a-source', SOURCE_ID.toUpperCase(), `${SOURCE_ID} `, ...neighbors.map((item) => item.source_id)]) {
        await assert.rejects(writeReview(f.runDir, 'A', { ...good, [field]: [{ ...label(name), evidence_reference: reference }] }), /admissible source_id/);
      }
      assert.equal((await validateReview(f.runDir, 'A', { ...good, [field]: [label(name)] })).valid, true);
    }
  }
});

test('admissible collector metadata remains available while C must independently satisfy label references', async (t) => {
  const f = await fixture(t);
  await evidence(f, ID, 'full_text', {
    sources: [source('full_text', { source_id: 'primary-body', url: 'https://example.invalid/primary', identity: { verified: true, doi: '10.0000/synthetic' } })],
    attempts: [{ outcome: 'retrieved' }],
  });
  const labels = { principles: [{ ...label('Positive Reinforcement'), evidence_reference: 'primary-body' }] };
  for (const stage of ['A', 'B']) await writeReview(f.runDir, stage, await review(f, stage, { basis: 'full_text', ...labels }));
  const c = await review(f, 'C', { basis: 'full_text', ...labels });
  await assert.rejects(writeReview(f.runDir, 'C', { ...c, principles: [label('Positive Reinforcement')] }), /admissible source_id/);
  const missingFinding = { ...c.principles[0] };
  delete missingFinding.finding;
  await assert.rejects(writeReview(f.runDir, 'C', { ...c, principles: [missingFinding] }), /Label missing finding/);
  await writeReview(f.runDir, 'C', c);
  assert.equal((await status(f.runDir)).supported, 1);
});

test('status rejects sealed three-stage outputs with matching hashes but no admissible source content', async (t) => {
  const f = await fixture(t);
  await evidence(f, ID, 'full_text', { sources: [source('full_text', { identity: { verified: false } })] });
  for (const stage of STAGES) {
    const record = await review(f, stage, { basis: 'full_text', principles: [label('Positive Reinforcement')] });
    const data = json(record);
    await writeFile(artifact(f, stage), data);
    await writeFile(path.join(f.runDir, 'reviews', stage, `${ID}.sha256`), `${sha256(data)}\n`);
  }
  const report = await status(f.runDir);
  assert.equal(report.processed, 0);
  assert.equal(report.adjudicated, 0);
  assert.equal(report.supported, 0);
  assert.equal(report.complete, false);
  assert.equal(report.errors.length, 3);
  assert.ok(report.errors.every((entry) => /matching verified source/.test(entry.error)));
});

test('stored evidence cannot become substantive label support even with verified identity', async (t) => {
  const f = await fixture(t);
  await evidence(f, ID, 'stored_abstract', { sources: [source('stored_abstract', { identity: { verified: true } })] });
  const limited = await review(f, 'A', { basis: 'stored_abstract' });
  assert.equal((await validateReview(f.runDir, 'A', limited)).valid, true);
  await assert.rejects(writeReview(f.runDir, 'A', { ...limited, processes: [label('Extinction')] }), /Limited evidence cannot infer/);
});

test('source-backed exclusions remain human proposals and inherited exclusions still need every pass', async (t) => {
  const f = await fixture(t);
  await finish(f, EXCLUDED, 'full_text', { decision: 'needs_human', empirical_status: 'non_empirical', exclusion_reason: 'Inspected full text is an editorial without original data; independent human scope review required.', gaps: ['Human reviewer must independently verify scope and visibility.'] });
  const report = await status(f.runDir);
  assert.equal(report.excluded.adjudicated, 1);
  assert.equal(report.needs_human, 1);
  assert.equal(report.pending, 1);
  assert.equal(report.complete, false);
  await evidence(f, ID, 'full_text');
  const good = await review(f, 'A', { basis: 'full_text', empirical_status: 'non_empirical', exclusion_reason: 'Editorial.' });
  await assert.rejects(writeReview(f.runDir, 'A', good), /Exclusion proposals/);
});

test('frozen codebook holds cannot be cleared by agreement or a needs_human label array', async (t) => {
  const f = await fixture(t, { initialize: false, codebook: true });
  await writeFile(f.codebookPath, json({ labels: { Extinction: { kind: 'process', unresolved_boundary: true } } }));
  f.run = await createRun(f.options);
  await evidence(f, ID, 'full_text');
  const record = await review(f, 'A', { basis: 'full_text', processes: [label('Extinction')] });
  await assert.rejects(writeReview(f.runDir, 'A', record), /Unresolved codebook candidates/);
  await assert.rejects(writeReview(f.runDir, 'A', { ...record, decision: 'needs_human', gaps: ['Taxonomy hold.'] }), /Unresolved codebook candidates/);
  await writeReview(f.runDir, 'A', { ...record, decision: 'needs_human', processes: [], gaps: ['Extinction candidate retained in rationale for taxonomy adjudication.'] });
});

test('missing, partial, misidentified and basis-mismatched evidence fails closed', async (t) => {
  const f = await fixture(t);
  await evidence(f);
  const record = await review(f);
  await rm(evidencePath(f));
  await assert.rejects(writeReview(f.runDir, 'A', record), /ENOENT/);
  for (const data of ['{', json({ id: EXCLUDED, source_hash: record.source_hash, evidence_basis: 'unavailable', sources: [] }), json({ id: ID, source_hash: ZERO, evidence_basis: 'unavailable', sources: [] }), json({ id: ID, source_hash: record.source_hash, evidence_basis: 'full_text', sources: [source()] }), json({ id: ID, source_hash: record.source_hash, sources: [] }), json({ id: ID, source_hash: record.source_hash, evidence_basis: 'unavailable', protocol_hash: ZERO, sources: [] })]) {
    await writeFile(evidencePath(f), data);
    await assert.rejects(writeReview(f.runDir, 'A', { ...record, evidence_hash: sha256(data) }));
  }
});

test('stale evidence invalidates all three stages and exact retries do not bless it', async (t) => {
  const f = await fixture(t);
  await finish(f);
  const original = JSON.parse(await readFile(artifact(f, 'A'), 'utf8'));
  await evidence(f, ID, 'unavailable', { attempts: ['additional documented source attempt'] });
  const report = await status(f.runDir);
  assert.equal(report.adjudicated, 0);
  assert.equal(report.processed, 0);
  assert.equal(report.pending, 2);
  assert.equal(report.errors.length, 3);
  await assert.rejects(writeReview(f.runDir, 'A', original), /evidence_hash/);
});

test('A/B and C must have distinct identities, even across case variants', async (t) => {
  const f = await fixture(t);
  await evidence(f);
  await writeReview(f.runDir, 'A', await review(f));
  await assert.rejects(writeReview(f.runDir, 'B', await review(f, 'B', { reviewer_id: 'AGENT-A' })), /Reviewer IDs/);
  await writeReview(f.runDir, 'B', await review(f, 'B'));
  for (const reviewer_id of ['agent-A', 'agent-B']) await assert.rejects(writeReview(f.runDir, 'C', await review(f, 'C', { reviewer_id })), /Reviewer IDs/);
  const corruptB = await review(f, 'B', { reviewer_id: 'agent-A' });
  await writeFile(artifact(f, 'B'), json(corruptB));
  await writeFile(path.join(f.runDir, 'reviews', 'B', `${ID}.sha256`), `${sha256(json(corruptB))}\n`);
  await assert.rejects(writeReview(f.runDir, 'C', await review(f, 'C')), /reviewer IDs/);
  assert.equal((await status(f.runDir)).adjudicated, 0);
});

test('C requires both existing reviews and exact result hashes, never just agreement', async (t) => {
  const f = await fixture(t);
  await evidence(f);
  await assert.rejects(writeReview(f.runDir, 'C', await review(f, 'C', { result_hashes: { A: ZERO, B: ZERO } })), /requires persisted/);
  await writeReview(f.runDir, 'A', await review(f));
  await assert.rejects(writeReview(f.runDir, 'C', await review(f, 'C', { result_hashes: { A: ZERO, B: ZERO } })), /requires persisted/);
  await writeReview(f.runDir, 'B', await review(f, 'B'));
  const good = await review(f, 'C');
  for (const result_hashes of [{ A: ZERO, B: good.result_hashes.B }, { A: good.result_hashes.A, B: ZERO }, { A: good.result_hashes.A }, { ...good.result_hashes, C: ZERO }]) await assert.rejects(writeReview(f.runDir, 'C', { ...good, result_hashes }), /result hash|result_hashes/);
  for (const rationale of ['A and B agree.', 'accept', 'consensus']) await assert.rejects(writeReview(f.runDir, 'C', { ...good, rationale }), /Agreement alone/);
  await writeReview(f.runDir, 'C', good);
  assert.equal((await status(f.runDir)).adjudicated, 1);
});

test('post-adjudication mutation of even A/B whitespace breaks their exact result links', async (t) => {
  const f = await fixture(t);
  await finish(f);
  const filename = artifact(f, 'A');
  await writeFile(filename, `${await readFile(filename, 'utf8')}\n`);
  const report = await status(f.runDir);
  assert.equal(report.adjudicated, 0);
  assert.equal(report.complete, false);
  assert.ok(report.errors.some((entry) => /result digest mismatch/.test(entry.error)));
});

test('partial, swapped-UUID and duplicate/orphan artifacts do not count as complete', async (t) => {
  const f = await fixture(t);
  await evidence(f);
  await writeFile(artifact(f, 'A'), '{"id":');
  await writeFile(path.join(f.runDir, 'reviews', 'A', `${ID}.sha256`), `${sha256('{"id":')}\n`);
  await assert.rejects(writeReview(f.runDir, 'A', await review(f)), /Conflicting immutable artifact/);
  let report = await status(f.runDir);
  assert.equal(report.adjudicated, 0);
  assert.ok(report.errors.some((entry) => /partial JSON/.test(entry.error)));
  await rm(artifact(f, 'A'));
  await rm(path.join(f.runDir, 'reviews', 'A', `${ID}.sha256`));
  await finish(f);
  await finish(f, EXCLUDED);
  assert.equal((await status(f.runDir)).complete, true);
  await writeFile(path.join(f.runDir, 'reviews', 'A', `${ID}.copy.json`), json(await review(f)));
  report = await status(f.runDir);
  assert.equal(report.complete, false);
  assert.ok(report.errors.some((entry) => /orphan/.test(entry.error)));
  await writeFile(artifact(f, 'A', EXCLUDED), await readFile(artifact(f, 'A')));
  await writeFile(path.join(f.runDir, 'reviews', 'A', `${EXCLUDED}.sha256`), `${sha256(await readFile(artifact(f, 'A')))}\n`);
  report = await status(f.runDir);
  assert.ok(report.errors.some((entry) => /UUID/.test(entry.error)));
  assert.equal(report.adjudicated, 1);
});

test('tampered C cannot retain completion even when the new content remains schema-valid', async (t) => {
  const f = await fixture(t);
  await finish(f);
  const c = JSON.parse(await readFile(artifact(f, 'C'), 'utf8'));
  c.rationale = 'A different but structurally acceptable rationale.';
  await writeFile(artifact(f, 'C'), json(c));
  const report = await status(f.runDir);
  assert.equal(report.adjudicated, 0);
  assert.ok(report.errors.some((entry) => /result digest mismatch/.test(entry.error)));
});

test('missing commit marker is incomplete and can resume only with identical review bytes', async (t) => {
  const f = await fixture(t);
  await evidence(f);
  const a = await review(f);
  await writeFile(artifact(f, 'A'), json(a));
  let report = await status(f.runDir);
  assert.equal(report.stages.A, 0);
  assert.equal(report.errors.length, 1);
  await assert.rejects(writeReview(f.runDir, 'A', { ...a, rationale: 'Different text' }), /Conflicting immutable artifact/);
  assert.equal((await writeReview(f.runDir, 'A', a)).created, false);
  report = await status(f.runDir);
  assert.equal(report.stages.A, 1);
  assert.equal(report.errors.length, 0);
  await rm(artifact(f, 'A'));
  assert.ok((await status(f.runDir)).errors.some((entry) => /marker has no result/.test(entry.error)));
});

test('temporary files cannot count as output; interrupted locks block writes and completion', async (t) => {
  const f = await fixture(t);
  await evidence(f);
  await writeFile(path.join(f.runDir, 'reviews', 'A', '.tmp-66d644fd-5349-4b9f-9127-0c466395c392'), json(await review(f)));
  assert.equal((await status(f.runDir)).stages.A, 0);
  await mkdir(path.join(f.runDir, 'locks'));
  await writeFile(path.join(f.runDir, 'locks', `${ID}.lock`), '{}');
  await assert.rejects(writeReview(f.runDir, 'A', await review(f)), /interrupted writer/);
  assert.ok((await status(f.runDir)).errors.some((entry) => /writer lock/.test(entry.error)));
});

test('simultaneous conflicting cross-stage writers cannot bypass identity checks', async (t) => {
  const f = await fixture(t);
  await evidence(f);
  const a = await review(f);
  const b = await review(f, 'B', { reviewer_id: a.reviewer_id });
  const outcomes = await Promise.allSettled([writeReview(f.runDir, 'A', a), writeReview(f.runDir, 'B', b)]);
  assert.equal(outcomes.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(outcomes.filter((result) => result.status === 'rejected').length, 1);
  const report = await status(f.runDir);
  assert.equal(report.stages.A + report.stages.B, 1);
  assert.equal(report.processed, 0);
});

test('symlink files, stage directories, evidence directories, and roots are rejected', async (t) => {
  for (const target of ['review-file', 'review-dir', 'evidence-dir', 'root']) {
    const f = await fixture(t);
    await evidence(f);
    const record = await review(f);
    if (target === 'review-file') await symlink(f.sourcePath, artifact(f, 'A'));
    if (target === 'review-dir') {
      await rm(path.join(f.runDir, 'reviews', 'A'), { recursive: true });
      await symlink(f.temporary, path.join(f.runDir, 'reviews', 'A'));
    }
    if (target === 'evidence-dir') {
      await rename(path.join(f.runDir, 'evidence'), path.join(f.temporary, 'moved-evidence'));
      await symlink(path.join(f.temporary, 'moved-evidence'), path.join(f.runDir, 'evidence'));
    }
    if (target === 'root') {
      await rename(f.runDir, `${f.runDir}-moved`);
      await symlink(`${f.runDir}-moved`, f.runDir);
    }
    await assert.rejects(writeReview(f.runDir, 'A', record), /symlink|ELOOP/);
  }
});

test('CLI init/status is minimal and malformed options fail without writes', async (t) => {
  const f = await fixture(t, { initialize: false, codebook: true });
  const cli = fileURLToPath(new URL('./ledger.mjs', import.meta.url));
  const initialized = await exec(process.execPath, [cli, 'init', '--run-dir', f.runDir, '--source', f.sourcePath, '--taxonomy', f.taxonomyPath, '--protocol', f.protocolPath, '--codebook', f.codebookPath]);
  assert.equal(JSON.parse(initialized.stdout).total, 2);
  const checked = await exec(process.execPath, [cli, 'status', '--run-dir', f.runDir]);
  assert.equal(JSON.parse(checked.stdout).pending, 2);
  for (const args of [['status'], ['init', '--run-dir'], ['status', '--run-dir', f.runDir, '--run-dir', f.runDir], ['status', '--source', f.sourcePath], ['review']]) await assert.rejects(exec(process.execPath, [cli, ...args]));
});
