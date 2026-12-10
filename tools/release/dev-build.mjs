import { lstat, mkdir, mkdtemp, realpath, rename, rm, rmdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build, DEFAULT_MAX_ARTICLE_BYTES, DEFAULT_MAX_INDEX_BYTES, DEFAULT_MAX_SEARCH_BYTES } from './build.mjs';
import { FRONTEND_FILES, ROOT, isMain, parseArgs, positiveInteger, readRegularFile, runCli, walkFiles } from './common.mjs';
import { verifySnapshot, verifyPreviousDevelopmentSnapshot } from './verify-snapshot.mjs';

async function exists(filename) {
  try { return await lstat(filename); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

async function removePrevious(directory, expectedSha256) {
  await verifyPreviousDevelopmentSnapshot({ directory, expectedSha256 });
  // Delete only the verified files, then empty directories. Unexpected files survive.
  for (const name of await walkFiles(directory)) await unlink(path.join(directory, name));
  if (await exists(path.join(directory, 'articles'))) await rmdir(path.join(directory, 'articles'));
  await rmdir(directory);
}

export async function devBuild({ root = ROOT, source, ...options } = {}) {
  if (Object.hasOwn(options, 'out')) throw new Error('Dev builds can replace only dist directly inside the project root.');
  const requestedRoot = path.resolve(root);
  const rootStat = await lstat(requestedRoot);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error('Project root must be a real directory, not a symlink.');
  const projectRoot = await realpath(requestedRoot);
  const destination = path.join(projectRoot, 'dist');
  const sourcePath = path.resolve(source || path.join(projectRoot, 'data.json'));
  const lock = path.join(projectRoot, '.catalog-dev-build.lock');
  try { await mkdir(lock, { mode: 0o700 }); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error('A dev build lock already exists. Wait for the active build or inspect a stale lock.');
    throw error;
  }
  let workspace;
  let previous;
  let previousDigest;
  let previousProfile;
  try {
    if (await exists(destination)) {
      const verified = await verifyPreviousDevelopmentSnapshot({ directory: destination });
      previousDigest = verified.manifest_sha256; previousProfile = verified.previous_frontend_profile;
    }
    workspace = await mkdtemp(path.join(projectRoot, '.catalog-dev-build-'));
    previous = path.join(workspace, 'previous');
    // Capture only approved assets; the immutable builder can then use its usual dist boundary.
    for (const name of FRONTEND_FILES) await writeFile(path.join(workspace, name), await readRegularFile(path.join(projectRoot, name)), { flag: 'wx' });
    const candidate = await build({ ...options, root: workspace, source: sourcePath, out: path.join(workspace, 'dist') });
    await verifySnapshot({ directory: candidate.out, source: sourcePath, expectedSha256: candidate.manifest_sha256 });
    if (previousDigest) {
      await verifyPreviousDevelopmentSnapshot({ directory: destination, expectedSha256: previousDigest });
      await rename(destination, previous);
    } else if (await exists(destination)) throw new Error('dist appeared during the build; it was preserved.');
    try {
      await rename(candidate.out, destination);
    } catch (error) {
      if (previousDigest && !(await exists(destination))) await rename(previous, destination);
      throw error;
    }
    let retainedPrevious;
    if (previousDigest) {
      try { await removePrevious(previous, previousDigest); }
      catch { retainedPrevious = previous; }
    }
    return { ...candidate, out: destination, replaced_previous: Boolean(previousDigest), ...(previousProfile ? { previous_frontend_profile: previousProfile } : {}), ...(retainedPrevious ? { retained_previous: retainedPrevious } : {}) };
  } catch (error) {
    if (previous && await exists(previous)) throw new Error(`${error.message} Previous dist retained at ${previous}.`);
    throw error;
  } finally {
    // Only our new workspace is recursive-cleaned; an unremoved previous dist is retained.
    if (workspace && !(await exists(previous))) await rm(workspace, { recursive: true, force: true });
    await rmdir(lock);
  }
}

if (isMain(import.meta.url)) runCli(async () => {
  const args = parseArgs(process.argv.slice(2), ['root', 'source', 'snapshot-version', 'max-index-bytes', 'max-article-bytes', 'max-search-bytes', 'expected-count']);
  console.log(JSON.stringify(await devBuild({
    root: args.root || ROOT,
    source: args.source,
    snapshotVersion: args['snapshot-version'],
    maxIndexBytes: positiveInteger(args['max-index-bytes'], DEFAULT_MAX_INDEX_BYTES),
    maxArticleBytes: positiveInteger(args['max-article-bytes'], DEFAULT_MAX_ARTICLE_BYTES),
    maxSearchBytes: positiveInteger(args['max-search-bytes'], DEFAULT_MAX_SEARCH_BYTES),
    expectedCount: args['expected-count'] === undefined ? undefined : positiveInteger(args['expected-count']),
  }), null, 2));
});
