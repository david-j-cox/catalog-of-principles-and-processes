import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const output = path.join(root, 'tools/first-pass-audit/sample-data.js');
const data = JSON.parse(fs.readFileSync(path.join(root, 'data.json'), 'utf8'));
const labelKinds = JSON.parse(fs.readFileSync(path.join(root, '.validation/label_kinds.json'), 'utf8')).kinds;

function readJsonl(file) {
  return fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
}

const rows = [44, 45].flatMap(batch => {
  const dir = path.join(root, 'reports/ai_first_pass');
  return fs.readdirSync(dir)
    .filter(name => name.startsWith(`batch_${String(batch).padStart(3, '0')}_w`) && name.endsWith('.jsonl'))
    .sort()
    .flatMap(name => readJsonl(path.join(dir, name)));
});

function evidenceFor(row) {
  const indexPath = path.join(root, 'evidence/index.json');
  const index = fs.existsSync(indexPath) ? JSON.parse(fs.readFileSync(indexPath, 'utf8')) : {};
  const item = index[row.uuid];
  if (item?.text) return fs.readFileSync(path.join(root, item.text), 'utf8');
  return data[row.idx]?.abstract || '';
}

// Deterministic, stratified sample. Most records test ordinary signoffs; eight test
// difficult/new-vocabulary decisions. This estimates general quality without letting
// edge cases dominate the audit.
const chosen = [];
const seen = new Set();
function take(row) {
  if (row && !seen.has(row.uuid) && chosen.length < 30) {
    seen.add(row.uuid);
    chosen.push(row);
  }
}
function spreadTake(pool, count) {
  if (!pool.length) return;
  for (let n = 0; n < count; n += 1) {
    take(pool[Math.floor(n * pool.length / count)]);
  }
}
spreadTake(rows.filter(r => r.needs_human && r.evidence_tier === 'full_text'), 4);
spreadTake(rows.filter(r => r.needs_human && r.evidence_tier === 'verified_abstract'), 4);
spreadTake(rows.filter(r => !r.needs_human && r.non_empirical === 'no' && r.evidence_tier === 'full_text'), 8);
spreadTake(rows.filter(r => !r.needs_human && r.non_empirical !== 'no' && r.evidence_tier === 'full_text'), 4);
spreadTake(rows.filter(r => !r.needs_human && r.non_empirical === 'no' && r.evidence_tier === 'verified_abstract'), 7);
spreadTake(rows.filter(r => !r.needs_human && r.non_empirical !== 'no' && r.evidence_tier === 'verified_abstract'), 3);

const sample = chosen.map((row, sampleIndex) => ({
  sample_index: sampleIndex + 1,
  ...row,
  authors: data[row.idx]?.authors || [],
  year: data[row.idx]?.year,
  journal: data[row.idx]?.journal,
  evidence: evidenceFor(row),
}));

const vocab = { processes: [], principles: [], other_tags: [] };
for (const [label, kind] of Object.entries(labelKinds)) {
  if (kind === 'process') vocab.processes.push(label);
  else if (kind === 'principle') vocab.principles.push(label);
  else vocab.other_tags.push(label);
}
for (const labels of Object.values(vocab)) labels.sort();
fs.writeFileSync(output, `window.AUDIT_SAMPLE = ${JSON.stringify(sample)};\nwindow.AUDIT_VOCAB = ${JSON.stringify(vocab)};\n`);
console.log(JSON.stringify({ output: path.relative(root, output), records: sample.length,
  full_text: sample.filter(r => r.evidence_tier === 'full_text').length,
  verified_abstract: sample.filter(r => r.evidence_tier === 'verified_abstract').length,
  needs_human: sample.filter(r => r.needs_human).length,
  non_empirical: sample.filter(r => r.non_empirical !== 'no').length }));
