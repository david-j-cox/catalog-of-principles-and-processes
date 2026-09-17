import path from 'node:path';
import { ROOT, UUID, isExcluded, isMain, parseArgs, readRegularFile, runCli } from './common.mjs';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const strings = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string');
const scalar = (value) => typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));

// Diagnostics identify positions and field names, never record values or database credentials.
export function validateData(records, { expectedCount } = {}) {
  const errors = [];
  const warnings = [];
  const inventory = { records: 0, published: 0, excluded: 0, with_legacy_signoffs: 0, legacy_signoffs: 0, fields: {} };
  const report = (target, row, field, code) => target.push({ row, field, code });
  if (!Array.isArray(records)) {
    report(errors, null, null, 'root-must-be-array');
    return { valid: false, errors, warnings, inventory };
  }
  inventory.records = records.length;
  if (!records.length) report(errors, null, null, 'empty-catalog');
  if (expectedCount !== undefined && records.length !== expectedCount) report(errors, null, null, 'inventory-count-mismatch');
  const ids = new Set();
  const dois = new Set();
  const urls = new Set();
  records.forEach((record, row) => {
    if (!isObject(record)) {
      report(errors, row, null, 'record-must-be-object');
      return;
    }
    for (const [field, value] of Object.entries(record)) {
      const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
      if (!Object.hasOwn(inventory.fields, field)) Object.defineProperty(inventory.fields, field, { value: {}, enumerable: true });
      inventory.fields[field][type] = (inventory.fields[field][type] || 0) + 1;
    }
    if (typeof record.id !== 'string' || !UUID.test(record.id)) report(errors, row, 'id', 'missing-or-invalid-uuid');
    else if (ids.has(record.id.toLowerCase())) report(errors, row, 'id', 'duplicate-uuid');
    else ids.add(record.id.toLowerCase());
    if (typeof record.title !== 'string' || !record.title.trim()) report(errors, row, 'title', 'missing-or-invalid-title');
    for (const field of ['authors', 'process', 'processes', 'principles', 'topics', 'unmapped']) {
      const value = record[field];
      if (value !== undefined && value !== null && !strings(value) && typeof value !== 'string') report(errors, row, field, 'expected-string-or-string-array');
      else if (typeof value === 'string' || value === null) report(warnings, row, field, 'legacy-label-or-author-shape');
    }
    for (const field of ['year', 'volume', 'issue', 'pages']) {
      if (record[field] != null && !scalar(record[field])) report(errors, row, field, 'expected-scalar-or-null');
    }
    for (const field of ['url', 'journal', 'abstract', 'doi', 'static-equation', 'recursive-equation', 'static-equation-definitions', 'recursive-equation-definitions']) {
      if (record[field] != null && typeof record[field] !== 'string') report(errors, row, field, 'expected-string-or-null');
    }
    for (const field of ['reviewed', 'ai-reviewed', 'needs-human']) {
      if (record[field] != null && typeof record[field] !== 'boolean') report(errors, row, field, 'expected-boolean-or-null');
    }
    if (record.signoffs != null && !strings(record.signoffs)) report(errors, row, 'signoffs', 'expected-string-array');
    if (record['ai-signoffs'] != null && (!Number.isSafeInteger(record['ai-signoffs']) || record['ai-signoffs'] < 0)) report(errors, row, 'ai-signoffs', 'expected-nonnegative-integer');
    if (record.excluded != null && !['string', 'boolean'].includes(typeof record.excluded)) report(errors, row, 'excluded', 'expected-reason-string-or-boolean');
    for (const field of ['_version', 'legacy_review_count', 'legacy_signoffs', 'legacy_reviewed']) {
      if (Object.hasOwn(record, field)) report(errors, row, field, 'reserved-export-field-in-legacy-source');
    }
    for (const [field, seen] of [['doi', dois], ['url', urls]]) {
      if (typeof record[field] === 'string' && record[field].trim()) {
        const value = record[field].trim().toLowerCase();
        if (seen.has(value)) report(warnings, row, field, 'duplicate-citation-identifier');
        seen.add(value);
      }
    }
    if (record.reviewed === true && (!Array.isArray(record.signoffs) || record.signoffs.length < 3)) report(warnings, row, 'reviewed', 'legacy-review-inconsistency');
    if (record['ai-reviewed'] === true && !record['ai-signoffs']) report(warnings, row, 'ai-signoffs', 'legacy-ai-inconsistency');
    if (isExcluded(record)) inventory.excluded++;
    else inventory.published++;
    if (Array.isArray(record.signoffs)) {
      inventory.legacy_signoffs += record.signoffs.length;
      if (record.signoffs.length) inventory.with_legacy_signoffs++;
    }
  });
  return { valid: errors.length === 0, errors, warnings, inventory };
}

export async function loadData(filename, options) {
  const bytes = await readRegularFile(filename);
  let records;
  try { records = JSON.parse(bytes.toString('utf8')); }
  catch { throw new Error('Source is not valid JSON.'); }
  const validation = validateData(records, options);
  return { bytes, records, validation };
}

if (isMain(import.meta.url)) runCli(async () => {
  const args = parseArgs(process.argv.slice(2), ['source', 'expected-count']);
  const expectedCount = args['expected-count'] === undefined ? undefined : Number(args['expected-count']);
  if (expectedCount !== undefined && (!Number.isSafeInteger(expectedCount) || expectedCount < 1)) throw new Error('Expected count must be a positive integer.');
  const { validation } = await loadData(path.resolve(args.source || path.join(ROOT, 'data.json')), { expectedCount });
  console.log(JSON.stringify(validation, null, 2));
  if (!validation.valid) process.exitCode = 1;
});
