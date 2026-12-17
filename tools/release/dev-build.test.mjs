import test from 'node:test';
import assert from 'node:assert/strict';
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { devBuild } from './dev-build.mjs';
import { FRONTEND_FILES, jsonBytes, sha256 } from './common.mjs';
// Files added after the twelve-asset profile (Terms page); older-profile fixtures drop them too.
const WALKTHROUGH = ['walkthrough.html', 'walkthrough.mp4', 'walkthrough-poster.jpg', 'walkthrough-email.png'];
import { verifySnapshot, verifyPreviousDevelopmentSnapshot } from './verify-snapshot.mjs';

const id = 'db8534e9-cdf5-46ac-8540-e341d3ee04ee';
const secondId = '9bc4302b-b6cf-4a4f-aa74-8617d2190f7c';
const records = [{ id, title: 'First article', signoffs: [] }, { id: secondId, title: 'Second article', signoffs: [] }];
async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'catalog-dev-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const name of FRONTEND_FILES) await writeFile(path.join(root, name), name.endsWith('.json') ? JSON.stringify({ fixture: name }) : name);
  await writeFile(path.join(root, 'data.json'), JSON.stringify(records));
  return root;
}

async function rewriteManifest(directory, manifest) {
  const entries = Object.fromEntries(Object.entries(manifest.files).sort(([a], [b]) => a.localeCompare(b, 'en')));
  manifest.files = entries;
  manifest.content_sha256 = sha256(jsonBytes({ source_sha256: manifest.source.sha256, files: entries }));
  manifest.snapshot_version = `sha256-${manifest.content_sha256}`;
  manifest.bytes.frontend = Object.entries(entries).filter(([name]) => FRONTEND_FILES.includes(name)).reduce((sum, [, row]) => sum + row.bytes, 0);
  manifest.bytes.total_without_manifest = Object.values(entries).reduce((sum, row) => sum + row.bytes, 0);
  await writeFile(path.join(directory, 'manifest.json'), jsonBytes(manifest));
}

async function previousEight(t) {
  const root = await fixture(t); await devBuild({ root });
  const directory = path.join(root, 'dist');
  const manifest = JSON.parse(await readFile(path.join(directory, 'manifest.json'), 'utf8'));
  await rm(path.join(directory, 'coding-workspace.js'));
  delete manifest.files['coding-workspace.js'];
  await rm(path.join(directory, 'validation-workspace.js'));
  delete manifest.files['validation-workspace.js'];
  for (const name of ['terms.js', 'terms-data.json', ...WALKTHROUGH]) { await rm(path.join(directory, name)); delete manifest.files[name]; }
  await rewriteManifest(directory, manifest);
  return { root, directory, manifest };
}

test('dev builds are repeatable, replace generated dist and remove newly excluded articles', async (t) => {
  const root = await fixture(t);
  const first = await devBuild({ root });
  assert.equal(first.replaced_previous, false);
  assert.equal((await devBuild({ root })).manifest_sha256, first.manifest_sha256);
  await writeFile(path.join(root, 'data.json'), JSON.stringify([records[0], { ...records[1], excluded: 'other' }]));
  await writeFile(path.join(root, 'script.js'), 'updated frontend');
  const next = await devBuild({ root });
  assert.equal(next.replaced_previous, true);
  assert.notEqual(next.manifest_sha256, first.manifest_sha256);
  assert.deepEqual(await readdir(path.join(root, 'dist', 'articles')), [`${id}.json`]);
  await verifySnapshot({ directory: next.out, source: path.join(root, 'data.json') });
  assert.equal((await readdir(root)).some((name) => name.startsWith('.catalog-dev-build')), false);
});

test('a failed candidate preserves the previous verified dist', async (t) => {
  const root = await fixture(t);
  const first = await devBuild({ root });
  await rm(path.join(root, 'privacy.html'));
  await assert.rejects(devBuild({ root }), /ENOENT/);
  const saved = await verifySnapshot({ directory: path.join(root, 'dist'), expectedSha256: first.manifest_sha256 });
  assert.equal(saved.verified, true);
  assert.equal((await readdir(root)).some((name) => name.startsWith('.catalog-dev-build')), false);
});

test('unrecognized directories and modified generated files are never overwritten', async (t) => {
  const root = await fixture(t);
  await mkdir(path.join(root, 'dist'));
  await writeFile(path.join(root, 'dist', 'notes.txt'), 'keep this');
  await assert.rejects(devBuild({ root }), /ENOENT|inventory/);
  assert.equal(await readFile(path.join(root, 'dist', 'notes.txt'), 'utf8'), 'keep this');
  await rm(path.join(root, 'dist'), { recursive: true });
  await devBuild({ root });
  await writeFile(path.join(root, 'dist', 'script.js'), 'manual edit');
  await assert.rejects(devBuild({ root }), /digest mismatch/);
  assert.equal(await readFile(path.join(root, 'dist', 'script.js'), 'utf8'), 'manual edit');
});

test('generated dist with an extra private file is preserved intact', async (t) => {
  const root = await fixture(t);
  await devBuild({ root });
  await writeFile(path.join(root, 'dist', '.env'), 'private sentinel');
  await assert.rejects(devBuild({ root }), /inventory/);
  assert.equal(await readFile(path.join(root, 'dist', '.env'), 'utf8'), 'private sentinel');
});

test('dev wrapper rejects symlink roots, dist, descendants and alternate destinations', async (t) => {
  const root = await fixture(t);
  await symlink(root, path.join(root, 'alias'));
  await assert.rejects(devBuild({ root: path.join(root, 'alias') }), /symlink/);
  await assert.rejects(devBuild({ root, out: path.join(root, 'other') }), /only dist/);
  await symlink(root, path.join(root, 'dist'));
  await assert.rejects(devBuild({ root }), /real directory/);
  assert.equal((await lstat(path.join(root, 'dist'))).isSymbolicLink(), true);
  await rm(path.join(root, 'dist'));
  await devBuild({ root });
  await symlink(path.join(root, 'data.json'), path.join(root, 'dist', 'leak'));
  await assert.rejects(devBuild({ root }), /symlink/);
});

test('an existing build lock is preserved and blocks concurrent replacement', async (t) => {
  const root = await fixture(t);
  await mkdir(path.join(root, '.catalog-dev-build.lock'));
  await assert.rejects(devBuild({ root }), /lock already exists/);
  assert.equal((await lstat(path.join(root, '.catalog-dev-build.lock'))).isDirectory(), true);
});

test('only dev replacement accepts the exact previous eight-asset profile; candidates and release verification require ten', async t => {
  const { root, directory } = await previousEight(t);
  await assert.rejects(verifySnapshot({ directory }), /frontend profile/);
  const before = await verifyPreviousDevelopmentSnapshot({ directory });
  assert.equal(before.previous_frontend_profile, 'previous-eight');
  const next = await devBuild({ root });
  assert.equal(next.previous_frontend_profile, 'previous-eight');
  assert.equal(next.replaced_previous, true);
  assert.equal(await readFile(path.join(directory, 'coding-workspace.js'), 'utf8'), 'coding-workspace.js');
  await verifySnapshot({ directory, source: path.join(root, 'data.json'), expectedSha256: next.manifest_sha256 });
  assert.equal((await readdir(root)).some(name => name.startsWith('.catalog-dev-build')), false);
});

test('dev replacement accepts only the exact previous nine-asset coding profile', async t => {
  const root = await fixture(t); await devBuild({ root });
  const directory = path.join(root, 'dist');
  const manifest = JSON.parse(await readFile(path.join(directory, 'manifest.json'), 'utf8'));
  await rm(path.join(directory, 'validation-workspace.js'));
  delete manifest.files['validation-workspace.js'];
  for (const name of ['terms.js', 'terms-data.json', ...WALKTHROUGH]) { await rm(path.join(directory, name)); delete manifest.files[name]; }
  await rewriteManifest(directory, manifest);
  await assert.rejects(verifySnapshot({ directory }), /frontend profile/);
  assert.equal((await verifyPreviousDevelopmentSnapshot({ directory })).previous_frontend_profile, 'previous-nine');
  const result = await devBuild({ root });
  assert.equal(result.previous_frontend_profile, 'previous-nine');
  await verifySnapshot({ directory, source: path.join(root, 'data.json'), expectedSha256: result.manifest_sha256 });
  assert.equal(await readFile(path.join(directory, 'validation-workspace.js'), 'utf8'), 'validation-workspace.js');
});

test('dev replacement accepts the exact previous ten-asset validation profile', async t => {
  const root = await fixture(t); await devBuild({ root });
  const directory = path.join(root, 'dist');
  const manifest = JSON.parse(await readFile(path.join(directory, 'manifest.json'), 'utf8'));
  for (const name of ['terms.js', 'terms-data.json', ...WALKTHROUGH]) { await rm(path.join(directory, name)); delete manifest.files[name]; }
  await rewriteManifest(directory, manifest);
  await assert.rejects(verifySnapshot({ directory }), /frontend profile/);
  assert.equal((await verifyPreviousDevelopmentSnapshot({ directory })).previous_frontend_profile, 'previous-ten');
  const result = await devBuild({ root });
  assert.equal(result.previous_frontend_profile, 'previous-ten');
  await verifySnapshot({ directory, source: path.join(root, 'data.json'), expectedSha256: result.manifest_sha256 });
});

test('old-profile hash mismatch and unrecognized missing/extra assets preserve the original dist', async t => {
  const changed = await previousEight(t);
  await writeFile(path.join(changed.directory, 'script.js'), 'manual old-profile modification');
  await assert.rejects(devBuild({ root: changed.root }), /digest mismatch/);
  assert.equal(await readFile(path.join(changed.directory, 'script.js'), 'utf8'), 'manual old-profile modification');
  const missing = await previousEight(t);
  await rm(path.join(missing.directory, 'privacy.html'));
  delete missing.manifest.files['privacy.html']; await rewriteManifest(missing.directory, missing.manifest);
  const missingBytes = await readFile(path.join(missing.directory, 'manifest.json'));
  await assert.rejects(devBuild({ root: missing.root }), /frontend profile/);
  assert.deepEqual(await readFile(path.join(missing.directory, 'manifest.json')), missingBytes);
  const extra = await previousEight(t);
  await writeFile(path.join(extra.directory, '.env'), 'private sentinel');
  await assert.rejects(devBuild({ root: extra.root }), /inventory/);
  assert.equal(await readFile(path.join(extra.directory, '.env'), 'utf8'), 'private sentinel');
});

test('old-profile provenance is still checked after hashes are recomputed', async t => {
  const { root, directory, manifest } = await previousEight(t);
  const file = `articles/${id}.json`, full = JSON.parse(await readFile(path.join(directory, file), 'utf8'));
  full.legacy_signoffs = ['invented attribution'];
  const bytes = jsonBytes(full); await writeFile(path.join(directory, file), bytes);
  manifest.files[file] = { bytes: bytes.length, sha256: sha256(bytes) };
  manifest.bytes.articles = Object.entries(manifest.files).filter(([name]) => name.startsWith('articles/')).reduce((sum, [, value]) => sum + value.bytes, 0);
  await rewriteManifest(directory, manifest);
  await assert.rejects(devBuild({ root }), /provenance mismatch/);
  assert.equal(JSON.parse(await readFile(path.join(directory, file), 'utf8')).legacy_signoffs[0], 'invented attribution');
});

test('failed new candidate leaves the complete verified eight-asset snapshot intact', async t => {
  const { root, directory } = await previousEight(t);
  const before = await verifyPreviousDevelopmentSnapshot({ directory });
  await rm(path.join(root, 'coding-workspace.js'));
  await assert.rejects(devBuild({ root }), /ENOENT/);
  const after = await verifyPreviousDevelopmentSnapshot({ directory, expectedSha256: before.manifest_sha256 });
  assert.equal(after.previous_frontend_profile, 'previous-eight');
  await assert.rejects(verifySnapshot({ directory }), /frontend profile/);
  assert.equal((await readdir(root)).some(name => name.startsWith('.catalog-dev-build')), false);
});

test('dev replacement accepts the exact previous twelve-asset profile (before the walkthrough page)', async (t) => {
  const root = await fixture(t); await devBuild({ root });
  const directory = path.join(root, 'dist');
  const manifest = JSON.parse(await readFile(path.join(directory, 'manifest.json'), 'utf8'));
  for (const name of WALKTHROUGH) { await rm(path.join(directory, name)); delete manifest.files[name]; }
  await rewriteManifest(directory, manifest);
  assert.equal((await verifyPreviousDevelopmentSnapshot({ directory })).previous_frontend_profile, 'previous-twelve');
  const result = await devBuild({ root });
  assert.equal(result.previous_frontend_profile, 'previous-twelve');
});
