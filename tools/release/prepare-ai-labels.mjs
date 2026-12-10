// Builds batched SQL that loads AI label summaries (terms and types only) into
// catalog_private.ai_label_summaries. Reads private review files; writes only to --out.
// Nothing is executed here. Usage:
//   node tools/release/prepare-ai-labels.mjs --reviews evidence/dual-review/reviews --catalog data.json --out DIR [--batch 1500]
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { parseArgs } from 'node:util';

const KINDS = ['process', 'principle', 'measure', 'phenomenon', 'model'];
const ARTICLE_KINDS = ['empirical', 'simulation', 'mixed', 'review', 'biographical', 'other', 'undetermined'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function summarize(file, pass) {
  const review = file?.review;
  if (!review || typeof review !== 'object') throw new Error('Missing review');
  const id = String(review.uuid || '').toLowerCase();
  if (!UUID.test(id)) throw new Error('Invalid article id');
  if (!/^[0-9a-f]{64}$/.test(file.review_hash || '')) throw new Error('Invalid review hash');
  if (!Array.isArray(review.labels)) throw new Error('Invalid labels');
  const seen = new Set();
  const labels = review.labels.map(label => {
    if (typeof label?.term !== 'string' || !label.term.trim() || label.term.length > 500 || !KINDS.includes(label.kind)) throw new Error('Invalid label');
    return { term: label.term, kind: label.kind };
  }).filter(label => !seen.has(label.term) && seen.add(label.term)).sort((a, b) => a.term.localeCompare(b.term));
  const kind = ARTICLE_KINDS.includes(review.article_kind) ? review.article_kind : null;
  return { article_id: id, pass, labels, article_kind: kind, review_hash: file.review_hash };
}

const literal = value => value === null ? 'null' : `'${String(value).replace(/'/g, "''")}'`;

export function batchSql(rows) {
  const values = rows.map(row => `(${literal(row.article_id)},${literal(row.pass)},${literal(JSON.stringify(row.labels))},${literal(row.article_kind)},${literal(row.review_hash)})`).join(',\n');
  return `insert into catalog_private.ai_label_summaries(article_id,pass,labels,article_kind,review_hash)
select v.article_id::uuid,v.pass,v.labels::jsonb,v.article_kind,v.review_hash from (values
${values}
) v(article_id,pass,labels,article_kind,review_hash)
where exists(select 1 from catalog_private.articles a where a.id=v.article_id::uuid)
on conflict (article_id,pass) do nothing;
`;
}

async function main() {
  const { values } = parseArgs({ options: { reviews: { type: 'string' }, catalog: { type: 'string' }, out: { type: 'string' }, batch: { type: 'string', default: '1500' } } });
  if (!values.reviews || !values.out || !values.catalog) throw new Error('Usage: --reviews DIR --catalog data.json --out DIR [--batch N]');
  const size = Number(values.batch);
  if (!Number.isInteger(size) || size < 1 || size > 5000) throw new Error('Batch size must be 1..5000');
  const catalog = new Set(JSON.parse(await readFile(values.catalog, 'utf8')).map(record => String(record.id).toLowerCase()));
  const rows = [];
  for (const pass of ['A', 'B']) {
    const dir = path.join(values.reviews, pass);
    for (const name of (await readdir(dir)).filter(name => name.endsWith('.json')).sort()) {
      rows.push(summarize(JSON.parse(await readFile(path.join(dir, name), 'utf8')), pass));
    }
  }
  const byArticle = new Map();
  for (const row of rows) byArticle.set(row.article_id, (byArticle.get(row.article_id) || 0) + 1);
  const duplicates = rows.length - new Set(rows.map(row => `${row.article_id}:${row.pass}`)).size;
  if (duplicates) throw new Error(`${duplicates} duplicate article/pass rows`);
  const notInCatalog = [...byArticle.keys()].filter(id => !catalog.has(id));
  const unpaired = [...byArticle.values()].filter(count => count !== 2).length;
  await mkdir(values.out, { recursive: true, mode: 0o700 });
  const batches = [];
  for (let start = 0; start < rows.length; start += size) {
    const sql = batchSql(rows.slice(start, start + size));
    const name = `batch-${String(batches.length + 1).padStart(3, '0')}.sql`;
    await writeFile(path.join(values.out, name), sql, { mode: 0o600 });
    batches.push({ name, rows: Math.min(size, rows.length - start), bytes: Buffer.byteLength(sql), sha256: createHash('sha256').update(sql).digest('hex') });
  }
  const manifest = { rows: rows.length, articles: byArticle.size, unpaired, not_in_catalog: notInCatalog.length,
    labels: rows.reduce((total, row) => total + row.labels.length, 0), batches };
  await writeFile(path.join(values.out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { mode: 0o600 });
  console.log(JSON.stringify({ ...manifest, batches: batches.length, largest_batch_bytes: Math.max(...batches.map(batch => batch.bytes)) }, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
