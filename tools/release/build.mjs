import { lstat, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { FRONTEND_FILES, ROOT, isExcluded, isMain, jsonBytes, parseArgs, positiveInteger, readRegularFile, resolveNewOutput, runCli, sha256 } from './common.mjs';
import { loadData } from './validate-data.mjs';

export const DEFAULT_MAX_INDEX_BYTES = 16 * 1024 * 1024;
export const DEFAULT_MAX_ARTICLE_BYTES = 2 * 1024 * 1024;
export const DEFAULT_MAX_SEARCH_BYTES = 64 * 1024 * 1024;
const METADATA_FIELDS = ['id', 'title', 'authors', 'journal', 'year', 'volume', 'issue', 'pages', 'url', 'process', 'processes', 'principles'];
const SEARCH_FIELDS = ['title', 'authors', 'journal', 'process', 'processes', 'principles', 'abstract', 'static-equation', 'recursive-equation', 'static-equation-definitions', 'recursive-equation-definitions'];

function legacyProcesses(value) {
  const values = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  return values.flatMap((item) => item.replace(/^\[|\]$/g, '').split(',').map((part) => part.replace(/["'\[\]\*]/g, '').trim()).filter(Boolean));
}

export function reviewFields(record) {
  return {
    signoffs: [], legacy_review_count: record.signoffs?.length || 0, reviewed: false,
    'ai-reviewed': record['ai-reviewed'] === true,
    'ai-signoffs': record['ai-signoffs'] ?? 0,
    'needs-human': record['needs-human'] === true,
  };
}

export function indexRecord(record) {
  const defaults = { authors: [], journal: '', year: null, volume: null, issue: null, pages: '', url: '', process: [] };
  const result = Object.fromEntries(METADATA_FIELDS.map((field) => [field, record[field] ?? defaults[field]]));
  result.processes = Array.isArray(record.processes) ? record.processes : legacyProcesses(record.process);
  result.principles = Array.isArray(record.principles) ? record.principles : [];
  return { ...result, _version: 1, ...reviewFields(record) };
}

export function fullRecord(record) {
  return {
    ...record, _version: 1, ...reviewFields(record),
    legacy_signoffs: record.signoffs ?? [],
    legacy_reviewed: record.reviewed ?? null,
  };
}

export function searchRecord(record) {
  const text = SEARCH_FIELDS.flatMap((field) => {
    const value = record[field];
    return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : typeof value === 'string' ? [value] : [];
  }).join(' ').toLowerCase();
  return { id: record.id, text };
}

export async function build({ root = ROOT, source = path.join(root, 'data.json'), out = path.join(root, 'dist'), snapshotVersion, maxIndexBytes = DEFAULT_MAX_INDEX_BYTES, maxArticleBytes = DEFAULT_MAX_ARTICLE_BYTES, maxSearchBytes = DEFAULT_MAX_SEARCH_BYTES, expectedCount } = {}) {
  maxIndexBytes = positiveInteger(maxIndexBytes);
  maxArticleBytes = positiveInteger(maxArticleBytes);
  maxSearchBytes = positiveInteger(maxSearchBytes);
  const destination = await resolveNewOutput(out, root);
  const { records, bytes: sourceBytes, validation } = await loadData(source, { expectedCount });
  if (!validation.valid) throw new Error(`Data validation failed (${validation.errors.length} errors); run validate-data.mjs for row diagnostics.`);
  if (snapshotVersion !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(snapshotVersion)) throw new Error('Snapshot version must be 1-128 ASCII letters, digits, dots, underscores or hyphens.');
  const assets = new Map();
  for (const name of FRONTEND_FILES) assets.set(name, await readRegularFile(path.join(root, name)));
  const published = records.filter((record) => !isExcluded(record)).sort((a, b) => a.id.localeCompare(b.id, 'en'));
  const validIDs = new Set(published.map((record) => record.id));
  const index = jsonBytes(published.map(indexRecord));
  const searchEntries = published.map(searchRecord);
  if (searchEntries.some((entry) => !validIDs.has(entry.id)) || searchEntries.length !== validIDs.size) throw new Error('Search ID inventory does not match published records.');
  const search = jsonBytes(searchEntries);
  if (index.length > maxIndexBytes) throw new Error(`Index exceeds byte limit (${index.length} > ${maxIndexBytes}).`);
  if (search.length > maxSearchBytes) throw new Error(`Search exceeds byte limit (${search.length} > ${maxSearchBytes}).`);
  const staging = path.join(path.dirname(destination), `.catalog-build-${randomUUID()}`);
  await mkdir(staging, { mode: 0o700 });
  const files = {};
  async function emit(name, bytes) {
    await writeFile(path.join(staging, name), bytes, { flag: 'wx', mode: 0o644 });
    files[name] = { bytes: bytes.length, sha256: sha256(bytes) };
  }
  try {
    await mkdir(path.join(staging, 'articles'));
    for (const [name, bytes] of assets) await emit(name, bytes);
    await emit('catalog-index.json', index);
    await emit('catalog-search.json', search);
    for (const record of published) {
      const bytes = jsonBytes(fullRecord(record));
      if (bytes.length > maxArticleBytes) throw new Error('Article exceeds byte limit; release was not written.');
      await emit(`articles/${record.id}.json`, bytes);
    }
    const fileInventory = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b, 'en')));
    const sourceHash = sha256(sourceBytes);
    const contentHash = sha256(jsonBytes({ source_sha256: sourceHash, files: fileInventory }));
    const byteTotal = (names) => names.reduce((total, name) => total + files[name].bytes, 0);
    const manifest = {
      schema_version: 1,
      snapshot_version: snapshotVersion || `sha256-${contentHash}`,
      content_sha256: contentHash,
      source: { format: 'legacy-array', sha256: sourceHash, bytes: sourceBytes.length },
      counts: {
        source: records.length, published: published.length, excluded: records.length - published.length,
        legacy_signoffs_source: validation.inventory.legacy_signoffs,
        legacy_signoffs_published: published.reduce((count, record) => count + (record.signoffs?.length || 0), 0),
        authenticated_reviews: 0, search: searchEntries.length,
      },
      index_bytes: index.length,
      search_bytes: search.length,
      bytes: {
        index: index.length,
        search: search.length,
        articles: byteTotal(Object.keys(files).filter((name) => name.startsWith('articles/'))),
        frontend: byteTotal(FRONTEND_FILES),
        total_without_manifest: byteTotal(Object.keys(files)),
      },
      files: fileInventory,
    };
    const manifestBytes = jsonBytes(manifest);
    await writeFile(path.join(staging, 'manifest.json'), manifestBytes, { flag: 'wx', mode: 0o644 });
    // Never merge into an old release: removed or excluded article files must not survive.
    try { await lstat(destination); throw new Error('Output appeared while building; existing output was preserved.'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    await rename(staging, destination);
    return { out: destination, snapshot_version: manifest.snapshot_version, manifest_sha256: sha256(manifestBytes), counts: manifest.counts, index_bytes: index.length, search_bytes: search.length, warnings: validation.warnings.length };
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
}

if (isMain(import.meta.url)) runCli(async () => {
  const args = parseArgs(process.argv.slice(2), ['root', 'source', 'out', 'snapshot-version', 'max-index-bytes', 'max-article-bytes', 'max-search-bytes', 'expected-count']);
  const root = path.resolve(args.root || ROOT);
  const expectedCount = args['expected-count'] === undefined ? undefined : positiveInteger(args['expected-count']);
  console.log(JSON.stringify(await build({ root, source: path.resolve(args.source || path.join(root, 'data.json')), out: path.resolve(args.out || path.join(root, 'dist')), snapshotVersion: args['snapshot-version'], maxIndexBytes: positiveInteger(args['max-index-bytes'], DEFAULT_MAX_INDEX_BYTES), maxArticleBytes: positiveInteger(args['max-article-bytes'], DEFAULT_MAX_ARTICLE_BYTES), maxSearchBytes: positiveInteger(args['max-search-bytes'], DEFAULT_MAX_SEARCH_BYTES), expectedCount }), null, 2));
});
