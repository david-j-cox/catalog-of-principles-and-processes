// Builds terms-data.json for the public Terms page from committed sources:
//   docs/corpus-review/codebook.json             our definitions and coding rules
//   reports/vocabulary-review/term-types.tsv     the full term list and current types
//   reports/vocabulary-review/textbook-characterizations.tsv
//                                                short descriptions of each textbook's position
//   supabase/vocabulary-updates.json             terms and types added since the codebook
// No textbook wording is included. AI usage counts are read from the private local
// review files when CATALOG_AI_REVIEWS points at them; otherwise the counts in the
// existing terms-data.json are kept.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = name => readFile(path.join(root, name), 'utf8');
const tsv = text => { const [head, ...lines] = text.trimEnd().split('\n').map(line => line.split('\t')); return lines.map(cells => Object.fromEntries(head.map((key, i) => [key, cells[i] ?? '']))); };

export const KIND_NAMES = { process: 'Processes', principle: 'Principles', measure: 'Measures', phenomenon: 'Phenomena', model: 'Models', apparatus: 'Equipment or Apparatus' };
// Other names for a term, taken from the textbook comparison notes. Names are not definitions.
export const ALIASES = {
  'Adjunctive Behavior': ['schedule-induced behavior'], 'Conditioned Taste Aversion': ['bait-shyness'], 'Delay Discounting': ['temporal discounting'],
  'Delayed Matching to Sample': ['DMTS'], 'Extinction': ['EXT'], 'Motivating Operations': ['drive operation', 'MO'], 'Reaction Time': ['response latency'],
  'Schedule: Differential Reinforcement of High Rates': ['DRH'], 'Schedule: Differential Reinforcement of Low Rates': ['DRL'], 'Schedule: Differential Reinforcement of Other Behavior': ['DRO'],
  'Schedule: Fixed Interval': ['FI'], 'Schedule: Fixed Ratio': ['FR'], 'Schedule: Fixed Time': ['FT'], 'Schedule: Variable Interval': ['VI'], 'Schedule: Variable Ratio': ['VR'], 'Schedule: Variable Time': ['VT'],
  'Schedule: Random Interval': ['RI'], 'Schedule: Random Ratio': ['RR'], 'Schedule: Random Time': ['RT'], 'Schedule: Progressive Ratio': ['PR'],
  'Schedule: Second-Order': ['higher-order schedule'], 'Second-Order Conditioning': ['higher-order conditioning'], 'Token Economy': ['token reinforcement system'],
};
const BOOKS = {
  catania: { short: 'Catania', reference: 'Catania, A. C. (2013). Learning (5th ed.). Sloan Publishing.' },
  chh: { short: 'Cooper, Heron & Heward', reference: 'Cooper, J. O., Heron, T. E., & Heward, W. L. (2020). Applied behavior analysis (3rd ed.). Pearson.' },
};

async function aiCounts(dir) {
  const byPass = {};
  for (const pass of ['A', 'B']) {
    byPass[pass] = new Map();
    for (const name of (await readdir(path.join(dir, pass))).filter(name => name.endsWith('.json'))) {
      const review = JSON.parse(await readFile(path.join(dir, pass, name), 'utf8')).review;
      byPass[pass].set(review.uuid, new Set((review.labels || []).map(label => label.term)));
    }
  }
  const counts = {};
  for (const [id, terms] of byPass.A) for (const term of terms) if (byPass.B.get(id)?.has(term)) counts[term] = (counts[term] || 0) + 1;
  return counts;
}

export async function buildTermsData({ reviews = process.env.CATALOG_AI_REVIEWS } = {}) {
  const codebook = JSON.parse(await read('docs/corpus-review/codebook.json'));
  const updates = JSON.parse(await read('supabase/vocabulary-updates.json'));
  const types = tsv(await read('reports/vocabulary-review/term-types.tsv'));
  const sources = tsv(await read('reports/vocabulary-review/textbook-characterizations.tsv'));
  let counts = null;
  if (reviews) counts = await aiCounts(reviews);
  else try { counts = Object.fromEntries(JSON.parse(await read('terms-data.json')).terms.filter(t => t.ai_count != null).map(t => [t.term, t.ai_count])); } catch { counts = null; }
  const names = new Set([...types.map(row => row.term), ...Object.keys(updates.terms)]);
  const terms = [...names].sort((a, b) => a.localeCompare(b)).map(term => {
    const row = types.find(item => item.term === term);
    const update = updates.terms[term];
    const entry = update?.entry || codebook.labels[term] || null;
    return {
      term, kind: update?.kind || row?.current_type || entry?.kind,
      definition: entry?.working_definition || null,
      use_when: entry?.inclusion_criteria || [], not_when: entry?.exclusions || [],
      confusions: (entry?.nearest_confusions || []).map(item => ({ label: item.label, distinction: item.distinction })),
      aliases: ALIASES[term] || [],
      sources: sources.filter(item => item.our_term === term).map(item => ({ book: item.book, headword: item.headword, page: item.page, description: item.characterization })),
      ...(counts ? { ai_count: counts[term] || 0 } : {}),
    };
  });
  for (const term of terms) if (!KIND_NAMES[term.kind]) throw new Error(`Unknown type for ${term.term}: ${term.kind}`);
  for (const alias of Object.keys(ALIASES)) if (!names.has(alias)) throw new Error(`Alias for unknown term: ${alias}`);
  return {
    kinds: Object.fromEntries(Object.entries(KIND_NAMES).map(([key, name]) => [key, { name, rule: updates.kind_rules[key] || codebook.kind_rules[key] }])),
    books: BOOKS, terms,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const data = await buildTermsData();
  await writeFile(path.join(root, 'terms-data.json'), JSON.stringify(data) + '\n');
  console.log(`terms-data.json: ${data.terms.length} terms, ${data.terms.filter(t => t.definition).length} with our definition, ${data.terms.filter(t => t.sources.length).length} with textbook descriptions${data.terms[0].ai_count == null ? '' : ', AI counts included'}`);
}
