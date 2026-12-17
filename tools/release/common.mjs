import { createHash } from 'node:crypto';
import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const FRONTEND_FILES = Object.freeze([
  'index.html', 'styles.css', 'script.js', 'catalog-integrity.js',
  'community.js', 'math-config.js', 'privacy.html', 'article-popup.js', 'coding-workspace.js', 'validation-workspace.js',
  'terms.js', 'terms-data.json',
  'walkthrough.html', 'walkthrough.mp4', 'walkthrough-poster.jpg', 'walkthrough-email.png',
]);
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const jsonBytes = (value) => Buffer.from(`${JSON.stringify(value)}\n`);
export const isExcluded = (record) => Boolean(record.excluded);
export const isMain = (url) => Boolean(process.argv[1]) && pathToFileURL(path.resolve(process.argv[1])).href === url;

export function parseArgs(argv, names) {
  const result = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith('--') || !names.includes(key.slice(2))) throw new Error(`Unknown option: ${key}`);
    if (Object.hasOwn(result, key.slice(2))) throw new Error(`Repeated option: ${key}`);
    const value = argv[++i];
    if (!value || value.startsWith('--')) throw new Error(`Missing value for ${key}`);
    result[key.slice(2)] = value;
  }
  return result;
}

export function positiveInteger(value, fallback) {
  if (value === undefined) return fallback;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number <= 0) throw new Error('Byte limits must be positive integers.');
  return number;
}

export async function readRegularFile(filename) {
  const stat = await lstat(filename);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Expected a regular file; symlinks are not allowed.');
  return readFile(filename);
}

export async function walkFiles(directory) {
  const root = await lstat(directory);
  if (!root.isDirectory() || root.isSymbolicLink()) throw new Error('Snapshot root must be a real directory.');
  const files = [];
  async function visit(current, prefix = '') {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const name = prefix + entry.name;
      if (entry.isSymbolicLink()) throw new Error('Snapshot contains a symlink.');
      if (entry.isDirectory()) {
        if (name !== 'articles') throw new Error('Snapshot contains an unapproved directory.');
        await visit(path.join(current, entry.name), `${name}/`);
      } else if (entry.isFile()) files.push(name);
      else throw new Error('Snapshot contains a nonregular file.');
    }
  }
  await visit(directory);
  return files.sort();
}

export function allowedSnapshotFile(name) {
  return FRONTEND_FILES.includes(name) || name === 'catalog-index.json' || name === 'catalog-search.json'
    || (name.startsWith('articles/') && name.endsWith('.json') && UUID.test(name.slice(9, -5)));
}

export async function resolveNewOutput(output, sourceRoot) {
  const absolute = path.resolve(output);
  const parent = await realpath(path.dirname(absolute));
  const resolved = path.join(parent, path.basename(absolute));
  const source = await realpath(sourceRoot);
  // Only dist may be written inside the source tree; tests can use a sibling directory.
  const relative = path.relative(source, resolved);
  const outside = relative.startsWith(`..${path.sep}`) || relative === '..' || path.isAbsolute(relative);
  if (!outside && relative !== 'dist') throw new Error('Output inside the source tree must be dist.');
  if (resolved === source || source.startsWith(`${resolved}${path.sep}`)) throw new Error('Output cannot contain the source tree.');
  try {
    await lstat(resolved);
    throw new Error('Output already exists. Use a fresh directory; existing output is never overwritten.');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return resolved;
}

export function runCli(action) {
  action().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
