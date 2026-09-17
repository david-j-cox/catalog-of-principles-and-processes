import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { loadRun } from './ledger.mjs';
import { runCycle } from './cycle.mjs';
import { collectSourceFirstEvidence } from './source-first.mjs';

const { values } = parseArgs({ options: { 'run-dir': { type: 'string' }, inventory: { type: 'string' },
    inspections: { type: 'string' }, ids: { type: 'string' },
    'max-articles': { type: 'string', default: '3' }, 'resume-cycle': { type: 'string' } } });
assert.ok(values['run-dir'] && values.inventory, '--run-dir and --inventory required');
const run = await loadRun(values['run-dir']);
const ids = values.ids?.split(',');
assert.ok(!ids || ids.length > 0 && ids.length <= 20 && new Set(ids).size === ids.length
    && ids.every(id => run.records.some(record => record.id === id)), '--ids must list 1..20 unique manifest UUIDs');
const inventory = JSON.parse(await readFile(values.inventory, 'utf8'));
assert.equal(inventory.source_hash, run.manifest.source_hash, 'Inventory belongs to another corpus snapshot');
assert.equal(inventory.purpose, 'source_discovery_not_review_or_verified_identity');
const bodyInspections = values.inspections ? JSON.parse(await readFile(values.inspections, 'utf8')) : [];
assert.ok(Array.isArray(bodyInspections), 'Body inspections must be a list of source-bound receipts');
const result = await runCycle({ runDir: run.runDir, maxArticles: Number(values['max-articles']), resumeCycle: values['resume-cycle'],
    excludeIds: ids ? run.records.filter(record => !ids.includes(record.id)).map(record => record.id) : [],
    dependencies: { collector: article => collectSourceFirstEvidence(article, { inventory, bodyInspections }) } });
console.log(JSON.stringify(result));
if (!['cycle_complete', 'idle'].includes(result.status)) process.exitCode = 1;
