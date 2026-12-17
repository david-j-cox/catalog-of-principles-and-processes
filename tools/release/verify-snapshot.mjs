import assert from 'node:assert/strict';
import path from 'node:path';
import { FRONTEND_FILES, ROOT, UUID, allowedSnapshotFile, isExcluded, isMain, jsonBytes, parseArgs, readRegularFile, runCli, sha256, walkFiles } from './common.mjs';
import { fullRecord, indexRecord, searchRecord } from './build.mjs';
import { loadData } from './validate-data.mjs';

const equal = (actual, expected, message) => {
  try { assert.deepStrictEqual(actual, expected); }
  catch { throw new Error(message); }
};
const check = (condition, message) => { if (!condition) throw new Error(message); };
const HASH = /^[a-f0-9]{64}$/;
const count = (value) => Number.isSafeInteger(value) && value >= 0;

function parse(bytes) {
  try { return JSON.parse(bytes.toString('utf8')); }
  catch { throw new Error('Snapshot contains invalid JSON.'); }
}

function checkReview(record) {
  check(record._version === 1 && record.reviewed === false && Array.isArray(record.signoffs) && record.signoffs.length === 0, 'Static snapshot claims authenticated review.');
  check(count(record.legacy_review_count), 'Invalid legacy review count.');
  check(typeof record['ai-reviewed'] === 'boolean' && typeof record['needs-human'] === 'boolean' && count(record['ai-signoffs']), 'Invalid review field types.');
}

const PREVIOUS_DEVELOPMENT_FRONTEND = Object.freeze([
  'index.html', 'styles.css', 'script.js', 'catalog-integrity.js',
  'community.js', 'math-config.js', 'privacy.html', 'article-popup.js',
]);
const PREVIOUS_CODING_FRONTEND = Object.freeze([...PREVIOUS_DEVELOPMENT_FRONTEND, 'coding-workspace.js']);
const PREVIOUS_VALIDATION_FRONTEND = Object.freeze([...PREVIOUS_CODING_FRONTEND, 'validation-workspace.js']);
const PREVIOUS_TERMS_FRONTEND = Object.freeze([...PREVIOUS_VALIDATION_FRONTEND, 'terms.js', 'terms-data.json']);

async function verifyProfile({ directory = path.join(ROOT, 'dist'), expectedSha256, source } = {}, frontendFiles) {
  const actualFiles = await walkFiles(directory);
  const manifestBytes = await readRegularFile(path.join(directory, 'manifest.json'));
  const manifestHash = sha256(manifestBytes);
  if (expectedSha256 !== undefined) check(HASH.test(expectedSha256) && manifestHash === expectedSha256, 'Manifest does not match the trusted digest.');
  const manifest = parse(manifestBytes);
  check(manifest.schema_version === 1 && typeof manifest.snapshot_version === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(manifest.snapshot_version), 'Unsupported manifest version.');
  check(manifest.files && typeof manifest.files === 'object' && !Array.isArray(manifest.files), 'Missing file inventory.');
  const listed = Object.keys(manifest.files);
  check(listed.every(allowedSnapshotFile), 'Manifest lists an unapproved file.');
  equal(actualFiles, [...listed, 'manifest.json'].sort(), 'Directory does not match the manifest inventory.');
  equal(listed.filter(name => FRONTEND_FILES.includes(name)).sort(), [...frontendFiles].sort(), 'Snapshot frontend profile does not match required assets.');
  for (const name of [...frontendFiles, 'catalog-index.json', 'catalog-search.json']) check(listed.includes(name), 'Missing required release file.');
  check(manifest.source?.format === 'legacy-array' && HASH.test(manifest.source.sha256) && count(manifest.source.bytes), 'Invalid source inventory.');
  const fileInventory = Object.fromEntries(Object.entries(manifest.files).sort(([a], [b]) => a.localeCompare(b, 'en')));
  equal(sha256(jsonBytes({ source_sha256: manifest.source.sha256, files: fileInventory })), manifest.content_sha256, 'Content digest mismatch.');
  if (manifest.snapshot_version.startsWith('sha256-')) equal(manifest.snapshot_version, `sha256-${manifest.content_sha256}`, 'Content version mismatch.');
  const parsed = new Map();
  for (const name of listed) {
    const bytes = await readRegularFile(path.join(directory, name));
    equal(manifest.files[name], { bytes: bytes.length, sha256: sha256(bytes) }, 'File size or digest mismatch.');
    if (name.endsWith('.json')) parsed.set(name, parse(bytes));
  }
  const index = parsed.get('catalog-index.json');
  const search = parsed.get('catalog-search.json');
  check(Array.isArray(index) && Array.isArray(search), 'Index and search must be arrays.');
  const validIDs = new Set();
  const foldedIDs = new Set();
  let legacySignoffs = 0;
  for (const record of index) {
    check(record && typeof record.id === 'string' && UUID.test(record.id) && !foldedIDs.has(record.id.toLowerCase()), 'Missing, invalid or duplicate index ID.');
    validIDs.add(record.id);
    foldedIDs.add(record.id.toLowerCase());
    checkReview(record);
    const full = parsed.get(`articles/${record.id}.json`);
    check(full && full.id === record.id && !isExcluded(full), 'Missing or excluded article in public snapshot.');
    checkReview(full);
    check(Array.isArray(full.legacy_signoffs) && full.legacy_signoffs.every((value) => typeof value === 'string') && full.legacy_signoffs.length === full.legacy_review_count, 'Legacy signoff provenance mismatch.');
    check(full.legacy_reviewed === null || typeof full.legacy_reviewed === 'boolean', 'Invalid legacy reviewed provenance.');
    const legacy = { ...full, signoffs: full.legacy_signoffs, reviewed: full.legacy_reviewed };
    equal(record, indexRecord(legacy), 'Index projection or review fields do not match full article.');
    legacySignoffs += full.legacy_review_count;
  }
  const searchIDs = new Set();
  for (const entry of search) {
    check(entry && validIDs.has(entry.id) && !searchIDs.has(entry.id), 'Search references an invalid or duplicate ID.');
    searchIDs.add(entry.id);
    equal(entry, searchRecord(parsed.get(`articles/${entry.id}.json`)), 'Search text does not match the public search fields.');
  }
  equal([...searchIDs].sort(), [...validIDs].sort(), 'Search ID inventory mismatch.');
  equal(listed.filter((name) => name.startsWith('articles/')).length, index.length, 'Article file inventory mismatch.');
  const counts = manifest.counts;
  check(counts && Object.values(counts).every(count), 'Invalid counts.');
  check(counts.published === index.length && counts.search === search.length && counts.source === counts.published + counts.excluded && counts.authenticated_reviews === 0 && counts.legacy_signoffs_published === legacySignoffs && counts.legacy_signoffs_source >= legacySignoffs, 'Manifest counts mismatch.');
  const sum = (names) => names.reduce((total, name) => total + manifest.files[name].bytes, 0);
  const indexBytes = manifest.files['catalog-index.json'].bytes;
  const searchBytes = manifest.files['catalog-search.json'].bytes;
  equal(manifest.index_bytes, indexBytes, 'Index byte count mismatch.');
  equal(manifest.search_bytes, searchBytes, 'Search byte count mismatch.');
  equal(manifest.bytes, { index: indexBytes, search: searchBytes, articles: sum(listed.filter((name) => name.startsWith('articles/'))), frontend: sum(frontendFiles), total_without_manifest: sum(listed) }, 'Byte totals mismatch.');
  if (source) {
    const loaded = await loadData(source);
    check(loaded.validation.valid, 'Comparison source fails raw validation.');
    equal(sha256(loaded.bytes), manifest.source.sha256, 'Comparison source digest mismatch.');
    equal(loaded.bytes.length, manifest.source.bytes, 'Comparison source size mismatch.');
    equal(loaded.records.length, counts.source, 'Source record count mismatch.');
    equal(loaded.validation.inventory.excluded, counts.excluded, 'Excluded source count mismatch.');
    equal(loaded.validation.inventory.legacy_signoffs, counts.legacy_signoffs_source, 'Source legacy review inventory mismatch.');
    for (const record of loaded.records) {
      if (isExcluded(record)) check(!validIDs.has(record.id), 'Excluded source ID was published.');
      else equal(parsed.get(`articles/${record.id}.json`), fullRecord(record), 'Source provenance was not preserved.');
    }
  }
  return { verified: true, manifest_sha256: manifestHash, pinned_digest_checked: expectedSha256 !== undefined, source_checked: Boolean(source), snapshot_version: manifest.snapshot_version, counts, index_bytes: indexBytes, search_bytes: searchBytes };
}

// Publication/current-candidate verification has no legacy-profile switch.
export function verifySnapshot(options) { return verifyProfile(options, FRONTEND_FILES); }

// Only the reversible dev replacement path uses this explicit known previous
// asset inventory. Every existing hash, article/provenance check, inventory,
// byte count and trusted digest is still verified before replacement/cleanup.
export async function verifyPreviousDevelopmentSnapshot(options = {}) {
  const directory = options.directory || path.join(ROOT, 'dist');
  // Reject symlink/nonregular roots and descendants before reading the profile.
  await walkFiles(directory);
  const manifest = parse(await readRegularFile(path.join(directory, 'manifest.json')));
  const files = manifest.files && typeof manifest.files === 'object' && !Array.isArray(manifest.files) ? Object.keys(manifest.files) : [];
  const frontend = files.filter(name => FRONTEND_FILES.includes(name)).sort();
  const matches = profile => JSON.stringify(frontend) === JSON.stringify([...profile].sort());
  const profile = matches(PREVIOUS_DEVELOPMENT_FRONTEND) ? PREVIOUS_DEVELOPMENT_FRONTEND
    : matches(PREVIOUS_CODING_FRONTEND) ? PREVIOUS_CODING_FRONTEND
    : matches(PREVIOUS_VALIDATION_FRONTEND) ? PREVIOUS_VALIDATION_FRONTEND
    : matches(PREVIOUS_TERMS_FRONTEND) ? PREVIOUS_TERMS_FRONTEND : FRONTEND_FILES;
  return { ...await verifyProfile(options, profile), previous_frontend_profile: profile === PREVIOUS_DEVELOPMENT_FRONTEND ? 'previous-eight'
    : profile === PREVIOUS_CODING_FRONTEND ? 'previous-nine' : profile === PREVIOUS_VALIDATION_FRONTEND ? 'previous-ten'
    : profile === PREVIOUS_TERMS_FRONTEND ? 'previous-twelve' : 'current' };
}

if (isMain(import.meta.url)) runCli(async () => {
  const args = parseArgs(process.argv.slice(2), ['dir', 'expected-sha256', 'source']);
  console.log(JSON.stringify(await verifySnapshot({ directory: path.resolve(args.dir || path.join(ROOT, 'dist')), expectedSha256: args['expected-sha256'], source: args.source && path.resolve(args.source) }), null, 2));
});
