import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { build, fullRecord, indexRecord, searchRecord } from './build.mjs';
import { FRONTEND_FILES, sha256 } from './common.mjs';
import { verifySnapshot } from './verify-snapshot.mjs';
import { validateData } from './validate-data.mjs';

const ID = '66d644fd-5349-4b9f-9127-0c466395c392';
const EXCLUDED_ID = '58b95aae-3378-481d-8e8b-ff5f9b76983b';
function article(overrides = {}) {
  return {
    id: ID, title: 'Choice Study', authors: ['A. Author'], year: 1982, journal: 'JEAB', volume: 1, issue: 'S1', pages: '1-4', url: 'https://example.invalid/paper',
    process: ['Matching', 'Historical term'], processes: ['Matching'], principles: ['Allocation'],
    abstract: 'Abstract Search Needle', 'static-equation': 'B = K R', 'static-equation-definitions': 'K is constant',
    'recursive-equation': 'Vnext = V + Alpha', 'recursive-equation-definitions': 'Alpha is a rate',
    'equation-provenance': 'provenance-only-secret-marker', source: { citation: 'source-only-marker', nested: { retained: true } },
    signoffs: ['Old Public Name', 'Old Public Name', 'Another Public Name'], reviewed: true,
    'ai-reviewed': true, 'ai-signoffs': 2, 'needs-human': true, ...overrides,
  };
}

async function fixture(t, records = [article(), article({ id: EXCLUDED_ID, excluded: 'front-matter' })]) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'catalog-release-test-'));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const root = path.join(temporary, 'source');
  const out = path.join(temporary, 'output');
  await mkdir(root);
  for (const file of FRONTEND_FILES) await writeFile(path.join(root, file), file.endsWith('.json') ? JSON.stringify({ fixture: file }) : `Public fixture for ${file}`);
  await writeFile(path.join(root, 'data.json'), JSON.stringify(records));
  return { root, out, source: path.join(root, 'data.json'), temporary };
}

test('release keeps IDs, filters and full provenance, separates legacy review and omits excluded records', async (t) => {
  const options = await fixture(t);
  const result = await build(options);
  const index = JSON.parse(await readFile(path.join(options.out, 'catalog-index.json'), 'utf8'));
  assert.equal(index.length, 1);
  assert.deepEqual(index[0], indexRecord(article()));
  for (const field of ['abstract', 'static-equation', 'recursive-equation', 'equation-provenance', 'source', 'legacy_signoffs']) assert.equal(Object.hasOwn(index[0], field), false);
  assert.equal(index[0].legacy_review_count, 3);
  assert.deepEqual(index[0].signoffs, []);
  assert.equal(index[0].reviewed, false);
  assert.deepEqual(await readdir(path.join(options.out, 'articles')), [`${ID}.json`]);
  const full = JSON.parse(await readFile(path.join(options.out, 'articles', `${ID}.json`), 'utf8'));
  assert.deepEqual(full, fullRecord(article()));
  assert.deepEqual(full.legacy_signoffs, article().signoffs);
  assert.equal(full.legacy_reviewed, true);
  assert.deepEqual(full.source, article().source);
  const verified = await verifySnapshot({ directory: options.out, source: options.source, expectedSha256: result.manifest_sha256 });
  assert.equal(verified.source_checked, true);
  assert.equal(verified.counts.excluded, 1);
});

test('lazy search covers abstracts, equations and labels, excludes provenance and excluded IDs', async (t) => {
  const options = await fixture(t);
  await build(options);
  const search = JSON.parse(await readFile(path.join(options.out, 'catalog-search.json'), 'utf8'));
  assert.deepEqual(search, [searchRecord(article())]);
  assert.match(search[0].text, /abstract search needle/);
  assert.match(search[0].text, /b = k r/);
  assert.match(search[0].text, /k is constant/);
  assert.match(search[0].text, /alpha is a rate/);
  assert.match(search[0].text, /historical term/);
  assert.doesNotMatch(search[0].text, /provenance-only|source-only|old public name/);
});

test('allowlist cannot copy docs, validation, reports, secrets or unrelated frontend files', async (t) => {
  const options = await fixture(t);
  for (const directory of ['docs', '.validation', 'reports', 'secrets']) {
    await mkdir(path.join(options.root, directory));
    await writeFile(path.join(options.root, directory, 'private.txt'), 'SECRET-SENTINEL');
  }
  for (const file of ['.env', 'credentials.json', 'extra.js', 'README.md', 'wrangler.toml']) await writeFile(path.join(options.root, file), 'SECRET-SENTINEL');
  await build(options);
  assert.deepEqual((await readdir(options.out)).sort(), [...FRONTEND_FILES, 'articles', 'catalog-index.json', 'catalog-search.json', 'manifest.json'].sort());
  const manifest = JSON.parse(await readFile(path.join(options.out, 'manifest.json'), 'utf8'));
  assert.doesNotMatch(JSON.stringify(manifest), /SECRET-SENTINEL|credentials|(?<![-\w])data\.json|private\.txt/);
});

test('source validation rejects missing, invalid and case-insensitive duplicate IDs including excluded IDs', () => {
  for (const records of [[article({ id: undefined })], [article({ id: '../../secret' })], [article(), article({ id: ID.toUpperCase(), excluded: true })]]) assert.equal(validateData(records).valid, false);
});

test('invalid raw IDs abort the build without writing an output', async (t) => {
  for (const records of [[article({ id: undefined })], [article(), article({ id: ID, excluded: true })]]) {
    const options = await fixture(t, records);
    await assert.rejects(build(options), /Data validation failed/);
    assert.deepEqual(await readdir(options.temporary), ['source']);
  }
});

test('boolean and reason-string exclusions follow legacy truthiness', () => {
  const markers = [true, 'front-matter', 'false', false, '', null, undefined];
  const records = markers.map((excluded, i) => article({ id: `66d644fd-5349-4b9f-9127-${String(i).padStart(12, '0')}`, excluded }));
  const result = validateData(records);
  assert.equal(result.valid, true);
  assert.equal(result.inventory.excluded, 3);
  assert.equal(result.inventory.published, 4);
});

test('legacy type and review inconsistencies warn without relabeling scientific content', () => {
  const raw = article({ authors: 'A. Author', process: 'Unfamiliar, Label', processes: undefined, signoffs: [], reviewed: true, 'ai-signoffs': 0, excluded: null });
  const before = structuredClone(raw);
  const result = validateData([raw]);
  assert.equal(result.valid, true);
  assert.ok(result.warnings.some((warning) => warning.code === 'legacy-review-inconsistency'));
  assert.deepEqual(raw, before);
  assert.deepEqual(indexRecord(raw).processes, ['Unfamiliar', 'Label']);
  assert.equal(indexRecord(raw).process, 'Unfamiliar, Label');
  assert.equal(fullRecord(raw).legacy_reviewed, true);
  assert.deepEqual(fullRecord(raw).signoffs, []);
});

test('raw validator checks inventory and critical types without echoing record values', () => {
  assert.equal(validateData([article()], { expectedCount: 2 }).valid, false);
  for (const records of [null, [], [null], [article({ title: '' })], [article({ excluded: {} })], [article({ signoffs: {} })], [article({ 'ai-signoffs': -1 })], [article({ authors: [{}] })], [article({ reviewed: 'yes' })]]) assert.equal(validateData(records).valid, false);
  const report = validateData([article({ id: 'PRIVATE-VALUE', signoffs: 'PRIVATE-VALUE' })]);
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE-VALUE/);
});

test('build bounds fail without writing output or retaining staging files', async (t) => {
  for (const limit of ['maxIndexBytes', 'maxArticleBytes', 'maxSearchBytes']) {
    const options = await fixture(t);
    await assert.rejects(build({ ...options, [limit]: 1 }), /exceeds byte limit/);
    assert.deepEqual(await readdir(options.temporary), ['source']);
  }
});

test('build requires every approved asset and rejects symlinks', async (t) => {
  const options = await fixture(t);
  await rm(path.join(options.root, 'privacy.html'));
  await assert.rejects(build(options), /ENOENT/);
  await symlink(options.source, path.join(options.root, 'privacy.html'));
  await assert.rejects(build(options), /symlinks/);
});

test('build is deterministic and does not overwrite existing outputs or source directories', async (t) => {
  const options = await fixture(t);
  const first = await build(options);
  const second = await build({ ...options, out: path.join(options.temporary, 'output-2') });
  assert.equal(first.manifest_sha256, second.manifest_sha256);
  await assert.rejects(build(options), /already exists/);
  await assert.rejects(build({ ...options, out: options.root }), /must be dist|source tree/);
  await assert.rejects(build({ ...options, out: path.join(options.root, 'docs') }), /must be dist/);
});

test('snapshot verification detects extra files, symlinks, mutations and a wrong trusted digest', async (t) => {
  const options = await fixture(t);
  await build(options);
  await assert.rejects(verifySnapshot({ directory: options.out, expectedSha256: '0'.repeat(64) }), /trusted digest/);
  await writeFile(path.join(options.out, '.env'), 'PRIVATE');
  await assert.rejects(verifySnapshot({ directory: options.out }), /inventory/);
  await rm(path.join(options.out, '.env'));
  await symlink(options.source, path.join(options.out, 'leak'));
  await assert.rejects(verifySnapshot({ directory: options.out }), /symlink/);
  await rm(path.join(options.out, 'leak'));
  await writeFile(path.join(options.out, 'script.js'), 'changed');
  await assert.rejects(verifySnapshot({ directory: options.out }), /digest mismatch/);
});

test('source comparison detects even a recomputed manifest after provenance loss', async (t) => {
  const options = await fixture(t);
  await build(options);
  const name = `articles/${ID}.json`;
  const full = JSON.parse(await readFile(path.join(options.out, name), 'utf8'));
  delete full.source;
  const altered = Buffer.from(`${JSON.stringify(full)}\n`);
  await writeFile(path.join(options.out, name), altered);
  const manifest = JSON.parse(await readFile(path.join(options.out, 'manifest.json'), 'utf8'));
  const difference = altered.length - manifest.files[name].bytes;
  manifest.files[name] = { bytes: altered.length, sha256: sha256(altered) };
  manifest.bytes.articles += difference;
  manifest.bytes.total_without_manifest += difference;
  manifest.content_sha256 = sha256(Buffer.from(`${JSON.stringify({ source_sha256: manifest.source.sha256, files: manifest.files })}\n`));
  manifest.snapshot_version = `sha256-${manifest.content_sha256}`;
  await writeFile(path.join(options.out, 'manifest.json'), JSON.stringify(manifest));
  await assert.rejects(verifySnapshot({ directory: options.out, source: options.source }), /provenance/);
});
