import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, mkdir, open, readFile, readdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/*
 * All APIs are async; validation failures throw. No API fetches sources or promotes data.
 * createRun({runDir, sourcePath, taxonomyPath, protocolPath, codebookPath?}) and
 * loadRun(runDir) return {runDir, manifest, records, taxonomy, protocol, codebook}.
 * records is the raw archive, NOT a blind reviewer packet. manifest.records contains
 * every {id, source_hash, taxonomy_hash, key, excluded}; no legacy review is imported.
 * source_hash per article = SHA256(JSON.stringify(article)), without a newline.
 * File hashes (source/taxonomy/protocol/evidence/results) cover exact stored bytes.
 * validateReview(runDir, stage, record) and writeReview(...) return
 * {valid:true, id, stage, result_hash, path}; writes also return created:boolean.
 * Stages: A, B, C. All reviews need run_id and operations_summary; A/B need
 * blind:true, C needs result_hashes:{A,B}. The parent enforces context isolation.
 * evidence/<uuid>.json must contain {id, source_hash, evidence_basis, sources, ...}.
 * Each source requires {source_id, evidence_basis, text, identity:{verified:boolean}};
 * extra collector metadata is allowed. Source IDs must be unique, nonempty, trimmed.
 * full_text/verified_abstract require a source of that exact tier with nonempty
 * text and identity.verified===true. Stored sources are never admissible labels.
 * Every label requires label, rationale, locator (at most 2048 characters), role,
 * finding, and evidence_reference, an exact source_id admissible for its review.
 * Configuring codebookPath freezes snapshot/codebook.json and requires each
 * review's codebook_hash to match manifest.codebook_hash. Otherwise codebook=null.
 * Each review has a <uuid>.sha256 commit marker beside its JSON. Missing or
 * changed markers/results are invalid; an exact write retry can finish a marker.
 * Complete means AI processing coverage only, never human/scientific validation.
 */

export const STAGES = Object.freeze(['A', 'B', 'C']);
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const sourceHash = (record) => sha256(JSON.stringify(record));
const DIGEST = /^[0-9a-f]{64}$/;
const BASES = ['full_text', 'verified_abstract', 'stored_abstract', 'title_only', 'unavailable'];
const KINDS = ['process', 'principle', 'measure', 'phenomenon', 'model'];
const LIMITED = ['stored_abstract', 'title_only', 'unavailable'];
const SNAPSHOTS = { source_hash: 'snapshot/data.json', taxonomy_hash: 'snapshot/label_kinds.json', protocol_hash: 'snapshot/protocol.md' };
const snapshotPaths = (manifest) => ({ ...SNAPSHOTS, ...(manifest.codebook_hash ? { codebook_hash: 'snapshot/codebook.json' } : {}) });
const REVIEW_FIELDS = ['id', 'run_id', 'source_hash', 'taxonomy_hash', 'protocol_hash', 'evidence_hash', 'reviewer_id', 'stage', 'evidence_basis', 'decision', 'processes', 'principles', 'other_tags', 'empirical_status', 'exclusion_reason', 'rationale', 'gaps', 'operations_summary'];
const LABEL_FIELDS = ['label', 'rationale', 'locator', 'role', 'finding', 'evidence_reference'];
const bytes = (value) => Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonempty = (value) => typeof value === 'string' && value.trim().length > 0;
function requireThat(condition, message) { if (!condition) throw new Error(message); }
function uuid(id) { requireThat(typeof id === 'string' && UUID.test(id), 'Expected a canonical lowercase UUID.'); }
function stageName(stage) { requireThat(STAGES.includes(stage), 'Stage must be A, B, or C.'); }
function parse(data, label) {
  try { return JSON.parse(data.toString('utf8')); } catch { throw new Error(`Invalid or partial JSON: ${label}.`); }
}
function fields(value, required, optional, label) {
  requireThat(object(value), `${label} must be an object.`);
  for (const key of required) requireThat(Object.hasOwn(value, key), `${label} missing ${key}.`);
  for (const key of Object.keys(value)) requireThat(required.includes(key) || optional.includes(key), `${label} unexpected field ${key}.`);
}

async function directory(filename, create = false) {
  if (create) {
    try { await mkdir(filename); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  const stat = await lstat(filename);
  requireThat(stat.isDirectory() && !stat.isSymbolicLink(), 'Artifact directory must be a real directory, not a symlink.');
}
async function artifactPath(root, relative, createParents = false) {
  await directory(root);
  const parts = relative.split('/');
  requireThat(parts.every((part) => part && part !== '.' && part !== '..'), 'Invalid artifact path.');
  let parent = root;
  for (const part of parts.slice(0, -1)) {
    parent = path.join(parent, part);
    await directory(parent, createParents);
  }
  return path.join(parent, parts.at(-1));
}
async function readArtifact(root, relative) {
  const filename = await artifactPath(root, relative);
  const handle = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    requireThat((await handle.stat()).isFile(), 'Artifact must be a regular file.');
    return await handle.readFile();
  } finally { await handle.close(); }
}
async function optionalArtifact(root, relative) {
  try { return await readArtifact(root, relative); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
async function syncDirectory(filename) {
  const handle = await open(filename, constants.O_RDONLY);
  try { await handle.sync(); } finally { await handle.close(); }
}
async function atomicWrite(root, relative, data) {
  const filename = await artifactPath(root, relative, true);
  const temporary = path.join(path.dirname(filename), `.tmp-${randomUUID()}`);
  const handle = await open(temporary, 'wx', 0o600);
  try {
    try { await handle.writeFile(data); await handle.sync(); } finally { await handle.close(); }
    try { await link(temporary, filename); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      requireThat((await readArtifact(root, relative)).equals(data), `Conflicting immutable artifact: ${relative}.`);
      return false;
    }
    await syncDirectory(path.dirname(filename));
    return true;
  } finally { await unlink(temporary); }
}

function inventory(records, taxonomyHash) {
  requireThat(Array.isArray(records) && records.length > 0, 'Source must be a nonempty array of records.');
  const seen = new Set();
  return records.map((record) => {
    requireThat(object(record), 'Source record must be an object.');
    uuid(record.id);
    requireThat(!seen.has(record.id), 'Duplicate source UUID.');
    seen.add(record.id);
    const hash = sourceHash(record);
    return { id: record.id, source_hash: hash, taxonomy_hash: taxonomyHash, key: `${record.id}:${hash}:${taxonomyHash}`, excluded: Boolean(record.excluded) };
  });
}
function validateTaxonomy(taxonomy) {
  requireThat(object(taxonomy) && object(taxonomy.kinds) && Object.keys(taxonomy.kinds).length > 0, 'Taxonomy must contain a nonempty kinds map.');
  for (const [label, kind] of Object.entries(taxonomy.kinds)) {
    requireThat(nonempty(label) && label === label.trim() && KINDS.includes(kind), 'Invalid canonical taxonomy label or kind.');
  }
}
function validateManifest(manifest) {
  fields(manifest, ['schema_version', 'run_id', 'source_hash', 'taxonomy_hash', 'protocol_hash', 'total', 'records'], ['codebook_hash'], 'Manifest');
  requireThat(manifest.schema_version === 1, 'Unsupported ledger schema.');
  uuid(manifest.run_id);
  for (const key of [...Object.keys(SNAPSHOTS), ...(Object.hasOwn(manifest, 'codebook_hash') ? ['codebook_hash'] : [])]) requireThat(typeof manifest[key] === 'string' && DIGEST.test(manifest[key]), `Invalid manifest ${key}.`);
  requireThat(Number.isSafeInteger(manifest.total) && manifest.total > 0 && Array.isArray(manifest.records) && manifest.total === manifest.records.length, 'Invalid manifest coverage.');
}

export async function createRun({ runDir, sourcePath, taxonomyPath, protocolPath, codebookPath }) {
  for (const value of [runDir, sourcePath, taxonomyPath, protocolPath]) requireThat(nonempty(value), 'All run and input paths are required.');
  const root = path.resolve(runDir);
  const [source, taxonomyBytes, protocol] = await Promise.all([readFile(sourcePath), readFile(taxonomyPath), readFile(protocolPath)]);
  const records = parse(source, 'source');
  const taxonomy = parse(taxonomyBytes, 'taxonomy');
  validateTaxonomy(taxonomy);
  requireThat(nonempty(protocol.toString('utf8')), 'Protocol must not be empty.');
  const hashes = { source_hash: sha256(source), taxonomy_hash: sha256(taxonomyBytes), protocol_hash: sha256(protocol) };
  let codebookBytes;
  if (codebookPath !== undefined) {
    requireThat(nonempty(codebookPath), 'codebookPath must be a nonempty path.');
    codebookBytes = await readFile(codebookPath);
    requireThat(object(parse(codebookBytes, 'codebook')), 'Codebook must be a JSON object.');
    hashes.codebook_hash = sha256(codebookBytes);
  }
  const entries = inventory(records, hashes.taxonomy_hash);
  await mkdir(root, { recursive: true });
  await directory(root);
  let manifestData = await optionalArtifact(root, 'manifest.json');
  if (!manifestData) {
    const manifest = { schema_version: 1, run_id: randomUUID(), ...hashes, total: entries.length, records: entries };
    try { await atomicWrite(root, 'manifest.json', bytes(manifest)); }
    catch (error) {
      if (!error.message.startsWith('Conflicting immutable artifact:')) throw error;
    }
    manifestData = await readArtifact(root, 'manifest.json');
  }
  const manifest = parse(manifestData, 'manifest');
  validateManifest(manifest);
  requireThat(Object.hasOwn(manifest, 'codebook_hash') === Boolean(codebookBytes), 'Run codebook configuration differs. Use a new run directory.');
  for (const [key, hash] of Object.entries(hashes)) requireThat(manifest[key] === hash, `Run has stale or conflicting ${key}. Use a new run directory.`);
  requireThat(JSON.stringify(manifest.records) === JSON.stringify(entries), 'Manifest inventory does not match the whole source.');
  await atomicWrite(root, 'manifest.sha256', Buffer.from(`${sha256(manifestData)}\n`));
  for (const [name, data] of [[SNAPSHOTS.source_hash, source], [SNAPSHOTS.taxonomy_hash, taxonomyBytes], [SNAPSHOTS.protocol_hash, protocol]]) await atomicWrite(root, name, data);
  if (codebookBytes) await atomicWrite(root, 'snapshot/codebook.json', codebookBytes);
  for (const name of ['evidence', 'reviews', ...STAGES.map((stage) => `reviews/${stage}`)]) await directory(path.join(root, name), true);
  return loadRun(root);
}

export async function loadRun(runDir) {
  const root = path.resolve(runDir);
  const manifestBytes = await readArtifact(root, 'manifest.json');
  const seal = (await readArtifact(root, 'manifest.sha256')).toString('utf8');
  requireThat(seal === `${sha256(manifestBytes)}\n`, 'Manifest digest mismatch.');
  const manifest = parse(manifestBytes, 'manifest');
  validateManifest(manifest);
  const content = {};
  for (const [key, filename] of Object.entries(snapshotPaths(manifest))) {
    const data = await readArtifact(root, filename);
    requireThat(sha256(data) === manifest[key], `Snapshot ${key} digest mismatch.`);
    content[key] = data;
  }
  const records = parse(content.source_hash, 'source snapshot');
  const taxonomy = parse(content.taxonomy_hash, 'taxonomy snapshot');
  validateTaxonomy(taxonomy);
  requireThat(JSON.stringify(inventory(records, manifest.taxonomy_hash)) === JSON.stringify(manifest.records), 'Manifest inventory does not match the whole source.');
  requireThat(nonempty(content.protocol_hash.toString('utf8')), 'Protocol must not be empty.');
  const codebook = content.codebook_hash ? parse(content.codebook_hash, 'codebook snapshot') : null;
  requireThat(codebook === null || object(codebook), 'Codebook must be a JSON object.');
  return { runDir: root, manifest, records, taxonomy, protocol: content.protocol_hash.toString('utf8'), codebook };
}

function locator(value) {
  return nonempty(value) && value.length <= 2048 && /[\p{L}\p{N}]/u.test(value)
    && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)
    && !/^(?:https?:\/\/\S+|(?:the )?(?:article|paper|full[ -]?text|source)|n\/?a|unknown|unavailable)$/i.test(value.trim());
}
function validateShape(run, stage, record, entry) {
  fields(record, [...REVIEW_FIELDS, ...(run.manifest.codebook_hash ? ['codebook_hash'] : [])], stage === 'C' ? ['result_hashes'] : ['blind'], 'Review');
  uuid(record.id);
  requireThat(entry && record.id === entry.id, 'Review UUID is absent from this run.');
  requireThat(record.run_id === run.manifest.run_id, 'Review run_id mismatch.');
  requireThat(record.stage === stage, 'Review stage mismatch.');
  requireThat(nonempty(record.reviewer_id) && record.reviewer_id === record.reviewer_id.trim(), 'reviewer_id must be nonempty without surrounding whitespace.');
  for (const key of ['source_hash', 'taxonomy_hash', 'protocol_hash', 'evidence_hash']) requireThat(typeof record[key] === 'string' && DIGEST.test(record[key]), `Invalid ${key}.`);
  requireThat(record.source_hash === entry.source_hash, 'Article source_hash mismatch.');
  for (const key of ['taxonomy_hash', 'protocol_hash', ...(run.manifest.codebook_hash ? ['codebook_hash'] : [])]) requireThat(record[key] === run.manifest[key], `Review ${key} mismatch.`);
  requireThat(BASES.includes(record.evidence_basis), 'Invalid evidence_basis.');
  requireThat(['supported', 'provisional', 'needs_human'].includes(record.decision), 'Invalid decision.');
  requireThat(['empirical', 'non_empirical', 'uncertain'].includes(record.empirical_status), 'Invalid empirical_status.');
  requireThat(nonempty(record.rationale) && nonempty(record.operations_summary), 'rationale and operations_summary are required.');
  requireThat(Array.isArray(record.gaps) && record.gaps.every(nonempty), 'gaps must be an array of nonempty strings.');
  requireThat(record.exclusion_reason === null || nonempty(record.exclusion_reason), 'exclusion_reason must be null or a nonempty string.');
  requireThat(record.decision !== 'supported' || record.evidence_basis === 'full_text', 'Supported decisions require full_text evidence.');
  requireThat(record.decision !== 'supported' || record.gaps.length === 0, 'Supported decisions cannot retain unresolved gaps.');
  requireThat(record.decision !== 'provisional' || ['verified_abstract', 'full_text'].includes(record.evidence_basis), 'Provisional decisions require verified_abstract or full_text.');
  requireThat(record.decision === 'supported' || record.gaps.length > 0, 'Provisional and needs_human decisions require explicit gaps.');
  if (LIMITED.includes(record.evidence_basis)) {
    requireThat(record.decision === 'needs_human', 'Limited evidence requires needs_human.');
    requireThat(record.empirical_status === 'uncertain' && record.exclusion_reason === null, 'Limited evidence cannot establish empirical status or exclusion.');
  }
  if (record.exclusion_reason !== null) {
    requireThat(record.decision === 'needs_human' && record.evidence_basis === 'full_text' && record.empirical_status === 'non_empirical', 'Exclusion proposals require full_text, non_empirical, and needs_human.');
  }
  const seen = new Set();
  for (const [field, kinds] of [['processes', ['process']], ['principles', ['principle']], ['other_tags', ['measure', 'phenomenon', 'model']]]) {
    requireThat(Array.isArray(record[field]), `${field} must be an array.`);
    requireThat(!LIMITED.includes(record.evidence_basis) || record[field].length === 0, 'Limited evidence cannot infer substantive labels.');
    for (const label of record[field]) {
      fields(label, LABEL_FIELDS, [], 'Label');
      requireThat(typeof label.label === 'string' && Object.hasOwn(run.taxonomy.kinds, label.label) && kinds.includes(run.taxonomy.kinds[label.label]), 'Unknown label or incorrect canonical label kind.');
      requireThat(run.codebook?.labels?.[label.label]?.unresolved_boundary !== true, 'Unresolved codebook candidates belong in rationale/gaps, not affirmative label arrays.');
      requireThat(!seen.has(label.label), 'Duplicate label.');
      seen.add(label.label);
      requireThat(nonempty(label.rationale) && locator(label.locator), 'Every label, including principles, requires evidence rationale and a specific locator of at most 2048 characters.');
      requireThat(['focal', 'training', 'comparison'].includes(label.role), 'Invalid label role.');
      requireThat(['implemented', 'observed', 'tested_not_demonstrated'].includes(label.finding), 'Invalid label finding.');
      if (field === 'principles' || run.taxonomy.kinds[label.label] === 'phenomenon') requireThat(label.finding === 'observed', 'Principles and phenomena require an observed relation.');
      requireThat(nonempty(label.evidence_reference), 'Invalid label evidence_reference.');
    }
  }
  if (stage === 'C') {
    fields(record.result_hashes, ['A', 'B'], [], 'C result_hashes');
    for (const hash of Object.values(record.result_hashes)) requireThat(typeof hash === 'string' && DIGEST.test(hash), 'Invalid C result hash.');
    requireThat(!/^(?:(?:a\s*(?:and|&|\/)\s*b\s*)?(?:agree(?:ment)?|consensus)|accept(?:ed)?|same(?: as [ab])?)[.!\s]*$/i.test(record.rationale.trim()), 'Agreement alone is not an adjudication rationale.');
  } else requireThat(record.blind === true, 'A and B require blind:true attestation; the parent must enforce isolated contexts.');
}

const reviewPath = (stage, id) => `reviews/${stage}/${id}.json`;
const sealPath = (stage, id) => `reviews/${stage}/${id}.sha256`;
async function readReview(run, stage, id) {
  const data = await optionalArtifact(run.runDir, reviewPath(stage, id));
  if (data === null) {
    requireThat(await optionalArtifact(run.runDir, sealPath(stage, id)) === null, 'Review commit marker has no result.');
    return null;
  }
  const seal = await readArtifact(run.runDir, sealPath(stage, id));
  requireThat(seal.toString('utf8') === `${sha256(data)}\n`, 'Review result digest mismatch.');
  return data;
}
async function readEvidence(run, entry) {
  const data = await readArtifact(run.runDir, `evidence/${entry.id}.json`);
  const evidence = parse(data, 'evidence');
  requireThat(object(evidence) && evidence.id === entry.id && evidence.source_hash === entry.source_hash, 'Evidence identity/source_hash mismatch.');
  requireThat(BASES.includes(evidence.evidence_basis), 'Evidence must declare a valid evidence_basis.');
  for (const key of ['run_id', 'taxonomy_hash', 'protocol_hash', 'codebook_hash']) {
    if (Object.hasOwn(evidence, key)) requireThat(evidence[key] === run.manifest[key], `Evidence ${key} mismatch.`);
  }
  requireThat(Array.isArray(evidence.sources), 'Evidence sources must be an array.');
  const ids = new Set();
  const admissible = new Set();
  for (const source of evidence.sources) {
    requireThat(object(source) && nonempty(source.source_id) && source.source_id === source.source_id.trim(), 'Evidence source_id must be a nonempty trimmed string.');
    requireThat(!ids.has(source.source_id), 'Duplicate evidence source_id.');
    ids.add(source.source_id);
    requireThat(BASES.includes(source.evidence_basis), 'Invalid source evidence_basis.');
    requireThat(typeof source.text === 'string', 'Evidence source text must be a string.');
    requireThat(object(source.identity) && typeof source.identity.verified === 'boolean', 'Evidence source identity.verified must be a boolean.');
    if (!LIMITED.includes(source.evidence_basis) && source.evidence_basis === evidence.evidence_basis
      && source.identity.verified === true && nonempty(source.text)) admissible.add(source.source_id);
  }
  requireThat(LIMITED.includes(evidence.evidence_basis) || admissible.size > 0, 'Evidence tier requires a matching verified source with nonempty text.');
  return { hash: sha256(data), basis: evidence.evidence_basis, admissible };
}
function evidenceLink(record, evidence) {
  requireThat(record.evidence_hash === evidence.hash, 'Stale or mismatched evidence_hash.');
  requireThat(record.evidence_basis === evidence.basis, 'Review evidence_basis differs from persisted evidence.');
  for (const field of ['processes', 'principles', 'other_tags']) {
    for (const label of record[field]) requireThat(evidence.admissible.has(label.evidence_reference), 'Label evidence_reference must match an admissible source_id of the review evidence tier.');
  }
}
async function validateForRun(run, stage, record, entry = run.manifest.records.find((item) => item.id === record?.id), resultHash = sha256(bytes(record))) {
  stageName(stage);
  uuid(record?.id);
  validateShape(run, stage, record, entry);
  const evidence = await readEvidence(run, entry);
  evidenceLink(record, evidence);
  const existing = {};
  for (const other of STAGES) {
    if (other === stage) continue;
    const data = await readReview(run, other, record.id);
    if (data === null) {
      requireThat(stage !== 'C', `C requires persisted ${other} review.`);
      continue;
    }
    const review = parse(data, `${other} review`);
    validateShape(run, other, review, entry);
    evidenceLink(review, evidence);
    requireThat(review.reviewer_id.toLowerCase() !== record.reviewer_id.toLowerCase(), 'Reviewer IDs must differ across A, B, and C.');
    existing[other] = { review, hash: sha256(data) };
  }
  if (stage === 'C') {
    requireThat(existing.A.review.reviewer_id.toLowerCase() !== existing.B.review.reviewer_id.toLowerCase(), 'A and B reviewer IDs must differ.');
    for (const other of ['A', 'B']) requireThat(record.result_hashes[other] === existing[other].hash, `C ${other} result hash mismatch.`);
  } else if (existing.C) {
    requireThat(existing.C.review.result_hashes[stage] === resultHash, `C ${stage} result hash mismatch.`);
    const other = stage === 'A' ? 'B' : 'A';
    requireThat(existing[other] && existing.C.review.result_hashes[other] === existing[other].hash, `C ${other} result hash mismatch.`);
  }
  return { valid: true, id: record.id, stage, result_hash: resultHash, path: path.join(run.runDir, reviewPath(stage, record.id)) };
}

export async function validateReview(runDir, stage, record) {
  record = parse(bytes(record), 'submitted review');
  return validateForRun(await loadRun(runDir), stage, record);
}

export async function writeReview(runDir, stage, record) {
  record = parse(bytes(record), 'submitted review');
  const run = await loadRun(runDir);
  stageName(stage);
  uuid(record?.id);
  // One exclusive per-article lock serializes reviewer checks across all stages.
  // A crash leaves a visible lock for manual recovery, never an apparently done review.
  const lock = await artifactPath(run.runDir, `locks/${record.id}.lock`, true);
  let handle;
  try { handle = await open(lock, 'wx', 0o600); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error('Article is busy or has an interrupted writer; inspect its lock before retrying.');
    throw error;
  }
  try {
    await handle.writeFile(bytes({ pid: process.pid, stage, reviewer_id: record.reviewer_id }));
    await handle.sync();
    const result = await validateForRun(run, stage, record);
    const created = await atomicWrite(run.runDir, reviewPath(stage, record.id), bytes(record));
    await atomicWrite(run.runDir, sealPath(stage, record.id), Buffer.from(`${result.result_hash}\n`));
    // Sources are parent-owned. Detect a concurrent evidence replacement before success.
    await validateForRun(run, stage, record);
    return { ...result, created };
  } finally { await handle.close(); await unlink(lock); }
}

export async function status(runDir) {
  const run = await loadRun(runDir);
  const report = {
    run_id: run.manifest.run_id, total: run.manifest.total,
    processed: 0, adjudicated: 0, supported: 0, provisional: 0, needs_human: 0,
    pending: run.manifest.total, stages: { A: 0, B: 0, C: 0 },
    excluded: { total: run.manifest.records.filter((entry) => entry.excluded).length, adjudicated: 0 },
    evidence_basis: Object.fromEntries(BASES.map((basis) => [basis, 0])),
    errors: [], records: [], complete: false, completion_scope: 'AI processing only',
  };
  const ids = new Set(run.manifest.records.map((entry) => entry.id));
  const present = Object.fromEntries(STAGES.map((stage) => [stage, new Set()]));
  for (const stage of STAGES) {
    let listing;
    try { await directory(path.join(run.runDir, 'reviews', stage)); listing = await readdir(path.join(run.runDir, 'reviews', stage), { withFileTypes: true }); }
    catch (error) { report.errors.push({ stage, error: error.message }); continue; }
    for (const file of listing) {
      if (/^\.tmp-[0-9a-f-]+$/.test(file.name) && file.isFile()) continue;
      const isSeal = file.name.endsWith('.sha256');
      const id = isSeal ? file.name.slice(0, -7) : file.name.endsWith('.json') ? file.name.slice(0, -5) : '';
      if (!UUID.test(id) || !ids.has(id) || !file.isFile()) report.errors.push({ stage, path: file.name, error: 'Unexpected, orphan, or nonregular review artifact.' });
      else present[stage].add(id);
    }
  }
  try {
    const locks = path.join(run.runDir, 'locks');
    await directory(locks);
    for (const name of await readdir(locks)) report.errors.push({ path: `locks/${name}`, error: 'Active or interrupted writer lock; inspect before recovery.' });
  } catch (error) { if (error.code !== 'ENOENT') report.errors.push({ error: error.message }); }
  for (const entry of run.manifest.records) {
    const item = { id: entry.id, valid_stages: [], state: 'pending' };
    let any = false;
    for (const stage of STAGES) {
      if (!present[stage].has(entry.id)) continue;
      try {
        const data = await readReview(run, stage, entry.id);
        if (data === null) continue;
        any = true;
        const record = parse(data, `${stage} review`);
        requireThat(record.id === entry.id, 'Artifact path/UUID mismatch.');
        await validateForRun(run, stage, record, entry, sha256(data));
        item.valid_stages.push(stage);
        if (stage === 'C') { item.decision = record.decision; item.evidence_basis = record.evidence_basis; }
      } catch (error) { report.errors.push({ id: entry.id, stage, error: error.message }); }
    }
    if (any && item.valid_stages.length === 0) item.state = 'invalid';
    for (const stage of item.valid_stages) report.stages[stage]++;
    if (item.valid_stages.includes('A') && item.valid_stages.includes('B')) report.processed++;
    if (item.valid_stages.length === 3) {
      item.state = 'adjudicated';
      report.adjudicated++;
      report[item.decision]++;
      report.evidence_basis[item.evidence_basis]++;
      if (entry.excluded) report.excluded.adjudicated++;
    }
    report.records.push(item);
  }
  report.pending = report.total - report.adjudicated;
  report.complete = report.pending === 0 && report.errors.length === 0;
  return report;
}

function options(args, allowed) {
  const result = {};
  for (let index = 0; index < args.length; index += 2) {
    const name = args[index];
    requireThat(name.startsWith('--') && allowed.includes(name.slice(2)) && !Object.hasOwn(result, name.slice(2)), `Unknown or repeated option: ${name}.`);
    requireThat(nonempty(args[index + 1]) && !args[index + 1].startsWith('--'), `Missing value for ${name}.`);
    result[name.slice(2)] = args[index + 1];
  }
  return result;
}
async function cli() {
  const [command, ...args] = process.argv.slice(2);
  requireThat(['init', 'status'].includes(command), 'Usage: ledger.mjs init --run-dir DIR --source PATH --taxonomy PATH --protocol PATH [--codebook PATH] | status --run-dir DIR');
  const flags = options(args, command === 'init' ? ['run-dir', 'source', 'taxonomy', 'protocol', 'codebook'] : ['run-dir']);
  requireThat(nonempty(flags['run-dir']), '--run-dir is required.');
  if (command === 'init') {
    const run = await createRun({ runDir: flags['run-dir'], sourcePath: flags.source ?? 'data.json', taxonomyPath: flags.taxonomy ?? '.validation/label_kinds.json', protocolPath: flags.protocol ?? 'docs/corpus-review/protocol.md', codebookPath: flags.codebook });
    console.log(JSON.stringify({ run_id: run.manifest.run_id, total: run.manifest.total, runDir: run.runDir }));
  } else {
    const { records, ...report } = await status(flags['run-dir']);
    console.log(JSON.stringify(report, null, 2));
    if (report.errors.length) process.exitCode = 1;
  }
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  cli().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
