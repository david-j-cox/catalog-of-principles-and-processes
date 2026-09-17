import test from 'node:test';
import assert from 'node:assert/strict';
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { devBuild } from './dev-build.mjs';
import { FRONTEND_FILES } from './common.mjs';
import { verifySnapshot } from './verify-snapshot.mjs';

const id = 'db8534e9-cdf5-46ac-8540-e341d3ee04ee';
const secondId = '9bc4302b-b6cf-4a4f-aa74-8617d2190f7c';
const records = [{ id, title: 'First article', signoffs: [] }, { id: secondId, title: 'Second article', signoffs: [] }];
async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'catalog-dev-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const name of FRONTEND_FILES) await writeFile(path.join(root, name), name);
  await writeFile(path.join(root, 'data.json'), JSON.stringify(records));
  return root;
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
