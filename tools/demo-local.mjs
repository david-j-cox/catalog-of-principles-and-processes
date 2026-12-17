// Local look-and-feel preview: no sign-in, no hosted database, nothing saved.
// Serves the built site and answers the reviewer API from the private pilot
// manifest (the 20 pilot articles and their original AI A/B suggestions).
// Decisions live in memory only and disappear when the process stops.
import http from 'node:http';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createWorker, lookupCitation } from '../worker/index.mjs';
import { readdir } from 'node:fs/promises';
import { summarize } from './release/prepare-ai-labels.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--port' || !/^\d+$/.test(args[1]))) throw new Error('Usage: demo-local.mjs [--port N]');
const port = args.length ? Number(args[1]) : 54198;

const manifest = JSON.parse(await readFile(path.join(root, 'evidence/validation-pilot-20261204-manifest.json'), 'utf8'));
const parse = value => typeof value === 'string' ? JSON.parse(value) : value;
// Vocabulary updates layered over each article's pinned method copy, as the hosted task view does.
const updates = JSON.parse(await readFile(path.join(root, 'supabase/vocabulary-updates.json'), 'utf8'));
const withUpdates = (codebook, vocabulary) => ({
  vocabulary: { ...vocabulary, ...Object.fromEntries(Object.entries(updates.terms).map(([term, value]) => [term, value.kind])) },
  codebook: { ...codebook, kind_rules: { ...codebook.kind_rules, ...updates.kind_rules },
    labels: { ...codebook.labels, ...Object.fromEntries(Object.entries(updates.terms).map(([term, value]) => [term, { ...(value.entry || codebook.labels?.[term] || {}), kind: value.kind }])) } },
});
const tasks = manifest.items.map((item, index) => {
  const method = item.method_bytes;
  return {
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    article_id: item.article_id, article_version: item.article_version, binding_key: item.binding_key,
    exposed_at: new Date().toISOString(), stale: false,
    citation: item.citation, source: item.source,
    method: { protocol: method.protocol, ...withUpdates(parse(method.codebook), parse(method.vocabulary)) },
    bindings: {},
    ai_assessments: item.assessments.map(entry => ({ pass: entry.assignment.pass, review_hash: entry.review_hash, review: JSON.parse(entry.review_bytes) }))
      .sort((a, b) => a.pass.localeCompare(b.pass)),
    saved: null,
  };
});
const byId = new Map(tasks.map(task => [task.id, task]));
// Last year's class reviews (one unattributed sign-off per article in the local catalog file).
const classReviewIds = JSON.parse(await readFile(path.join(root, 'data.json'), 'utf8')).filter(record => (record.signoffs || []).some(value => typeof value === 'string' && value.trim())).map(record => String(record.id));
// AI label summaries for the homepage map, read from the private local review files if present.
const aiLabels = new Map();
const reviewsDir = process.env.CATALOG_AI_REVIEWS || path.join(root, 'evidence/dual-review/reviews');
for (const pass of ['A', 'B']) {
  try {
    for (const name of (await readdir(path.join(reviewsDir, pass))).filter(name => name.endsWith('.json'))) {
      const row = summarize(JSON.parse(await readFile(path.join(reviewsDir, pass, name), 'utf8')), pass);
      aiLabels.set(row.article_id, { ...aiLabels.get(row.article_id), [pass]: { labels: row.labels, article_kind: row.article_kind } });
    }
  } catch (_) { /* No local review files: the map falls back to the static view. */ }
}
const user = { id: '90000000-0000-4000-8000-000000000001', email: 'preview@localhost', displayName: 'Local preview', publicCredit: false, role: 'admin' };
const proposals = [], definitions = [];
let current = null, serial = 0;
const stats = () => {
  const saved = tasks.filter(task => task.saved).map(task => task.saved);
  const count = outcome => saved.filter(row => row.outcome === outcome).length;
  return { completed: saved.length, confirmed: count('confirmed'), changed: count('changed'), insufficient: count('insufficient'), articles: saved.length };
};
function decide(body) {
  const task = byId.get(body?.taskId);
  if (!task) return [404, { error: { code: 'NOT_FOUND', message: 'Unknown article.' } }];
  if (task.saved) return [409, { error: { code: 'VALIDATION_ALREADY_SAVED', message: 'Already saved in this preview.' } }];
  const seed = task.ai_assessments.find(entry => entry.pass === 'A').review;
  const same = JSON.stringify([...body.values.labels].sort()) === JSON.stringify(seed.labels.map(label => label.term).sort()) && body.values.article_kind === seed.article_kind && !body.values.notes && !body.values.kind_overrides;
  const outcome = body.decision === 'insufficient' ? 'insufficient' : same ? 'confirmed' : 'changed';
  const receipt = { id: `30000000-0000-4000-8000-${String(++serial).padStart(12, '0')}`, task_id: task.id, phase: 'ai_assisted_first', base_pass: 'A', outcome, created_at: new Date().toISOString(), workflow: 'quick_validation_v1' };
  task.saved = { ...receipt, assessment: { ...body.values, labels: body.values.labels.map(term => ({ term, kind: task.method.vocabulary[term] })) } };
  return [201, receipt];
}
// Contributor profile from this preview's saved reviews (same shape as the hosted summary).
const PREVIEW_PUBLIC_ID = '90000000-0000-4000-8000-0000000000aa';
function profileSummary() {
  const saved = tasks.filter(task => task.saved).map(task => task.saved);
  const labels = saved.filter(row => row.outcome !== 'insufficient').flatMap(row => row.assessment.labels || []);
  const top = kind => Object.entries(labels.filter(label => label.kind === kind).reduce((acc, label) => ({ ...acc, [label.term]: (acc[label.term] || 0) + 1 }), {}))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10).map(([term, count]) => ({ term, count }));
  const count = outcome => saved.filter(row => row.outcome === outcome).length;
  return { display_name: user.displayName, public_id: user.publicCredit ? PREVIEW_PUBLIC_ID : null, public_credit: user.publicCredit,
    first_review: saved.length ? saved.map(row => row.created_at).sort()[0].slice(0, 7) : null,
    reviews: { completed: saved.length, confirmed: count('confirmed'), changed: count('changed'), insufficient: count('insufficient'), articles: saved.length },
    research_grade: 0, label_types: labels.reduce((acc, label) => ({ ...acc, [label.kind]: (acc[label.kind] || 0) + 1 }), {}),
    top_processes: top('process'), top_principles: top('principle'),
    accepted: { corrections: 0, terms: proposals.filter(item => item.status === 'accepted').length, definitions: definitions.filter(item => item.status === 'accepted').length } };
}
function api(method, url, body) {
  switch (url.pathname) {
    case '/api/profile/summary': return [200, profileSummary()];
    case '/api/contributors': {
      const mine = profileSummary();
      return [200, user.publicCredit && mine.reviews.completed ? [{ id: PREVIEW_PUBLIC_ID, display_name: user.displayName, corrections: 0, reviews: 0, submissions: 0, score: 0, validations: mine.reviews.completed }] : []];
    }
    case `/api/contributors/${PREVIEW_PUBLIC_ID}`: { const { public_credit, ...rest } = profileSummary(); return user.publicCredit ? [200, rest] : [404, { error: { code: 'NOT_FOUND', message: 'Contributor not found.' } }]; }
    case '/api/definitions/accepted': return [200, definitions.filter(item => item.status === 'accepted')];
    case '/api/definitions/mine': return [200, definitions];
    case '/api/definitions/review': return [200, { pending_count: definitions.filter(item => item.status === 'pending').length, definitions: definitions.filter(item => item.status === (url.searchParams.get('status') || 'pending')) }];
    case '/api/definitions': {
      if (!body?.term || !tasks[0].method.vocabulary[body.term]) return [400, { error: { code: 'INVALID_DEFINITION', message: 'Choose an existing term.' } }];
      const item = { id: `60000000-0000-4000-8000-${String(definitions.length + 1).padStart(12, '0')}`, term: body.term, form: body.form, body: String(body.body).trim(), page: body.page || null,
        citation: Object.fromEntries(Object.entries(body.citation || {}).filter(([, value]) => value)), status: 'pending', contributor: null, created_at: new Date().toISOString(), decided_at: null, decision_note: null };
      definitions.push(item); return [201, item];
    }
    case '/api/config': return [200, { mode: 'live', authEnabled: true, githubEnabled: false, codingEnabled: false, validationEnabled: true }];
    case '/api/session': return [200, { user }];
    case '/api/profile': if (body && typeof body.displayName === 'string') Object.assign(user, { displayName: body.displayName || 'Local preview', publicCredit: body.publicCredit === true }); return [200, { saved: true }];
    case '/api/auth/logout': return [200, { signedOut: true }];
    case '/api/validation/stats': return [200, stats()];
    case '/api/review-map':
      if (url.searchParams.get('part') === 'ai') return [200, [...aiLabels].filter(([, value]) => value.A && value.B).map(([id]) => id)];
      if (url.searchParams.get('part') === 'class') return [200, classReviewIds];
      if (url.searchParams.get('part') === 'grade') return [200, []];
      { const counts = Object.fromEntries(classReviewIds.map(id => [id, 1])); for (const task of tasks.filter(item => item.saved)) counts[task.article_id] = (counts[task.article_id] || 0) + 1; return [200, counts]; }
    case '/api/validation/task': return [200, byId.get(url.searchParams.get('task_id')) || null];
    case '/api/validation/next':
      if (!current || current.saved) current = tasks.find(task => !task.saved) || null;
      return [200, { task: current }];
    case '/api/validation/decision': return decide(body);
    case '/api/terms/proposals':
      if (method === 'GET') return [200, proposals];
      if (proposals.some(item => item.status === 'pending' && item.term.toLowerCase() === String(body?.term || '').trim().toLowerCase())) return [409, { error: { code: 'CONFLICT', message: 'You already proposed this term; it is waiting for review.' } }];
      proposals.push({ id: `50000000-0000-4000-8000-${String(proposals.length + 1).padStart(12, '0')}`, proposal_type: 'new_term', term: body.term.trim(), kind: body.kind, definition: body.definition.trim(), rationale: body.rationale.trim(),
        similar_terms: body.similarTerms, status: 'pending', created_at: new Date().toISOString(), decided_at: null, decision_note: null, proposer: 'Local preview',
        article_title: byId.get(body.taskId)?.citation.title || null });
      return [201, proposals.at(-1)];
    case '/api/terms/disputes': {
      const task = byId.get(body?.taskId), kinds = ['process', 'principle', 'measure', 'phenomenon', 'model', 'apparatus'];
      const kind = kinds.includes(body?.subject) ? body.subject : (task || tasks[0]).method.vocabulary[body?.subject];
      if (!kind) return [400, { error: { code: 'INVALID_DISPUTE', message: 'Choose an existing term or label type.' } }];
      if (String(body.problem || '').trim().length < 20) return [400, { error: { code: 'INVALID_DISPUTE', message: 'Describe the problem with this definition in at least 20 characters.' } }];
      proposals.push({ id: `50000000-0000-4000-8000-${String(proposals.length + 1).padStart(12, '0')}`, proposal_type: 'definition_change', term: body.subject, kind, definition: String(body.suggested || '').trim(), rationale: body.problem.trim(),
        similar_terms: [], status: 'pending', created_at: new Date().toISOString(), decided_at: null, decision_note: null, proposer: 'Local preview', article_title: task?.citation.title || null });
      return [201, proposals.at(-1)];
    }
    case '/api/terms/review': {
      const status = url.searchParams.get('status') || 'pending';
      return [200, { pending_count: proposals.filter(item => item.status === 'pending').length, proposals: proposals.filter(item => item.status === status) }];
    }
    default: {
      const reviewsMatch = /^\/api\/articles\/([^/]+)\/reviews(\/mine)?$/.exec(url.pathname);
      if (reviewsMatch) {
        // Preview: one local reviewer (this preview account); AI labels from the local summaries.
        const id = reviewsMatch[1].toLowerCase(), saved = tasks.filter(task => task.article_id === id && task.saved).map(task => task.saved);
        const task0 = tasks.find(task => task.article_id === id);
        const fromTask = pass => { const review = task0?.ai_assessments?.find(entry => entry.pass === pass)?.review; return review ? { labels: review.labels.map(label => ({ term: label.term, kind: label.kind })), article_kind: review.article_kind ?? null } : undefined; };
        const ai = aiLabels.get(id) || (task0 ? { A: fromTask('A'), B: fromTask('B') } : {});
        const base = new Set((ai.A?.labels || []).map(label => label.term));
        const reviews = saved.map(row => {
          const terms = row.outcome === 'insufficient' ? [] : (row.assessment.labels || []).map(label => label.term);
          return { reviewer: user.publicCredit ? user.displayName : null, public_id: user.publicCredit ? PREVIEW_PUBLIC_ID : null, month: row.created_at.slice(0, 7), outcome: row.outcome,
            labels: row.outcome === 'insufficient' ? [] : row.assessment.labels, added: terms.filter(term => !base.has(term)), removed: row.outcome === 'insufficient' ? [] : [...base].filter(term => !terms.includes(term)), agrees: false };
        });
        return [200, { count: reviews.length, reviewers: reviews.length ? 1 : 0, class_reviews: classReviewIds.includes(id) ? 1 : 0, research_grade: false, agreed_labels: null,
          ai: Object.fromEntries(['A', 'B'].filter(pass => ai[pass]).map(pass => [pass, { labels: ai[pass].labels, article_kind: ai[pass].article_kind ?? null }])),
          reviews, hidden: false, reviewed_by_me: reviews.length > 0 }];
      }
      const ai = /^\/api\/articles\/([^/]+)\/ai$/.exec(url.pathname);
      if (ai) return [200, aiLabels.get(ai[1].toLowerCase()) || null];
      const defined = /^\/api\/definitions\/review\/([^/]+)\/decision$/.exec(url.pathname);
      const entry = defined && definitions.find(item => item.id === defined[1]);
      if (entry) { Object.assign(entry, { status: body.decision, decision_note: body.note || null, decided_at: new Date().toISOString() }); return [200, entry]; }
      const match = /^\/api\/terms\/review\/([^/]+)\/decision$/.exec(url.pathname);
      const item = match && proposals.find(entry => entry.id === match[1]);
      if (!item) return null;
      Object.assign(item, { status: body.decision, decision_note: body.note || null, decided_at: new Date().toISOString() });
      return [200, item];
    }
  }
}

const distManifest = JSON.parse(await readFile(path.join(root, 'dist/manifest.json'), 'utf8'));
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.png': 'image/png' };
const banner = '<p class="coding-notice" role="note">Local preview: no sign-in and nothing is saved. Reviews here are discarded when the preview stops.</p>';
const assets = { async fetch(request) {
  const pathname = new URL(request.url).pathname;
  const filename = pathname === '/' ? 'index.html' : pathname.slice(1);
  if (!['GET', 'HEAD'].includes(request.method) || !Object.hasOwn(distManifest.files, filename)) return new Response('Not found', { status: 404 });
  let bytes = await readFile(path.join(root, 'dist', filename));
  if (filename === 'index.html') bytes = Buffer.from(bytes.toString('utf8').replace(/<body([^>]*)>/, `<body$1>${banner}`));
  const type = mime[path.extname(filename)] || 'application/octet-stream';
  return new Response(bytes, { headers: { 'Content-Type': /^(text|application)\//.test(type) ? `${type}; charset=utf-8` : type } });
} };
// Anything not answered above (catalog pages, search) goes to the real Worker in read-only mode.
const worker = createWorker({});
let origin;
const server = http.createServer(async (incoming, outgoing) => {
  try {
    const url = new URL(incoming.url, origin);
    if (url.pathname.startsWith('/api/')) {
      let body = null;
      if (!['GET', 'HEAD'].includes(incoming.method)) {
        const chunks = []; for await (const chunk of incoming) chunks.push(chunk);
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null'); } catch { body = null; }
      }
      if (url.pathname === '/api/citation') {
        try { const value = await lookupCitation(url); outgoing.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); outgoing.end(JSON.stringify(value)); }
        catch (error) { outgoing.writeHead(error.status || 502, { 'Content-Type': 'application/json' }); outgoing.end(JSON.stringify({ error: { code: error.code || 'LOOKUP_FAILED', message: error.message } })); }
        return;
      }
      const answer = api(incoming.method, url, body);
      if (answer) {
        outgoing.writeHead(answer[0], { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        outgoing.end(JSON.stringify(answer[1])); return;
      }
    }
    const request = new Request(url, { method: incoming.method, headers: incoming.headers });
    const result = await worker.fetch(request, { ASSETS: assets, ENVIRONMENT: 'development', APP_ORIGIN: origin, READONLY_PREVIEW: 'true', ENABLE_GITHUB_AUTH: 'false', PRIVACY_READY: 'false' }, {});
    result.headers.forEach((value, name) => outgoing.setHeader(name, value));
    outgoing.writeHead(result.status); outgoing.end(Buffer.from(await result.arrayBuffer()));
  } catch (error) { outgoing.writeHead(500); outgoing.end('Local preview request failed.'); }
});
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
origin = `http://127.0.0.1:${server.address().port}`;
console.log(`Local preview (no sign-in, nothing saved): ${origin}/?validate=1`);
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close(() => process.exit(0)));
