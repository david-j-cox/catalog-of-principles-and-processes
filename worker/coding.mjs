// Private research coding stays separate from public proposals/moderation. Every
// RPC is called through the request's freshly verified, cookie-backed user SDK.
const HASH = /^[a-f0-9]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIERS = ['full_text', 'ocr_text', 'verified_abstract', 'stored_abstract', 'title_only', 'unavailable'];
const KINDS = ['empirical', 'simulation', 'mixed', 'review', 'biographical', 'other', 'undetermined'];
const DISPOSITIONS = ['supported', 'provisional', 'insufficient_source', 'needs_human'];
const ASSESSMENT = ['labels', 'candidates', 'article_kind', 'disposition', 'empty_reasons', 'gaps', 'inspected_coverage', 'evidence', 'prior_exposure', 'source_alignment', 'ai_feedback'];
// Object key order is immaterial; array order, types and values remain exact.
const canonical = value => {
  const ordered = item => Array.isArray(item) ? item.map(ordered)
    : item !== null && typeof item === 'object' ? Object.fromEntries(Object.keys(item).sort().map(key => [key, ordered(item[key])])) : item;
  return JSON.stringify(ordered(value));
};
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value, maximum, empty = false) => typeof value === 'string' && value.length <= maximum && !value.includes('\0') && (empty || Boolean(value.trim()));
const version = value => Number.isInteger(value) && value > 0 && value <= 2147483647;
const instant = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
const localPath = value => /(?:file:\/\/|(?:^|[\s"'])\/(?:Users|home|private|tmp)\/|[A-Za-z]:\\)/i.test(value);

function safeUrl(value) {
  if (value === null || value === '') return null;
  if (!text(value, 2048)) return undefined;
  let url;
  try { url = new URL(value); } catch { return undefined; }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || !url.hostname.includes('.')
    || /(?:^|\.)(?:localhost|local)$/.test(url.hostname) || /^[\d.]+$/.test(url.hostname) || url.hostname.includes(':')) return undefined;
  return value;
}

export async function handleCoding({ name, url, body, rpc, fail, uuid, string, fields }) {
  const invalid = () => fail(400, 'INVALID_INPUT', 'The coding request contains invalid values.');
  const unavailable = () => fail(503, 'INVALID_CODING_RESPONSE', 'The coding service returned an invalid response.');
  const ensure = condition => { if (!condition) unavailable(); };
  const one = value => Array.isArray(value) ? value.length === 1 ? value[0] : null : value;
  function query(allowed) {
    if ([...url.searchParams.keys()].some(key => !allowed.includes(key) || url.searchParams.getAll(key).length !== 1)) invalid();
  }
  function citation(value, articleId) {
    ensure(object(value) && value.id === articleId && text(value.title, 4000));
    const result = {};
    for (const key of ['id', 'title', 'authors', 'year', 'journal', 'volume', 'issue', 'pages', 'url', 'doi']) {
      const item = value[key] ?? null;
      ensure(item === null || text(item, 10000, true) || (typeof item === 'number' && Number.isFinite(item))
        || (key === 'authors' && Array.isArray(item) && item.length <= 100 && item.every(author => text(author, 500, true))));
      if (key === 'url') ensure(safeUrl(item) !== undefined);
      result[key] = item;
    }
    return result;
  }
  function summary(value) {
    ensure(object(value) && UUID.test(value.id || '') && UUID.test(value.article_id || '') && version(value.article_version)
      && HASH.test(value.binding_key || '') && typeof value.baseline_saved === 'boolean' && typeof value.stale === 'boolean'
      && (value.known_ai_exposure === undefined || typeof value.known_ai_exposure === 'boolean')
      && (value.revealed_at === null || instant(value.revealed_at)) && (!value.revealed_at || value.baseline_saved));
    return { id: value.id, article_id: value.article_id, article_version: value.article_version, binding_key: value.binding_key,
      citation: citation(value.citation, value.article_id), baseline_saved: value.baseline_saved, revealed_at: value.revealed_at, stale: value.stale,
      ...(value.known_ai_exposure === undefined ? {} : { known_ai_exposure: value.known_ai_exposure }) };
  }
  function task(value, taskId, { allowStale = false } = {}) {
    value = one(value);
    if (!value) fail(404, 'NOT_FOUND', 'The assigned coding task was not found.');
    const result = summary(value);
    ensure(result.id === taskId);
    if (result.stale && !allowStale) fail(409, 'STALE_CODING_TASK', 'This task has changed. Reload your assigned tasks before continuing.');
    const source = value.source, method = value.method;
    ensure(object(source) && safeUrl(source.url) !== undefined && TIERS.includes(source.tier) && text(source.coverage, 20000)
      && !localPath(source.coverage) && object(source.redistribution) && typeof source.redistribution.allowed === 'boolean'
      && (source.redistribution.license === null || text(source.redistribution.license, 2000)));
    const license = source.redistribution.license;
    ensure(!source.redistribution.allowed || Boolean(license));
    const projected = { url: safeUrl(source.url), tier: source.tier, coverage: source.coverage,
      redistribution: { allowed: source.redistribution.allowed, license } };
    // Text authorization is imported/pinned server-side to this evidence hash.
    // Never accept permission, source text, URLs or paths from request input.
    if (source.redistribution.allowed && source.text !== undefined && source.text !== null) {
      ensure(text(source.text, 2000000)); projected.text = source.text;
    }
    ensure(object(method) && text(method.protocol, 200000) && object(method.codebook) && object(method.vocabulary)
      && JSON.stringify(method.codebook).length <= 1000000 && JSON.stringify(method.vocabulary).length <= 1000000);
    const response = { ...result, source: projected, method: { protocol: method.protocol, codebook: method.codebook, vocabulary: method.vocabulary } };
    if (value.bindings !== undefined) {
      const bindings = value.bindings;
      ensure(object(bindings) && bindings.uuid === result.article_id && bindings.title === result.citation.title
        && bindings.article_version === result.article_version && bindings.evidence_tier === projected.tier);
      const hashes = ['evidence_hash', 'citation_hash', 'vocabulary_hash', 'protocol_hash', 'codebook_hash'];
      ensure(hashes.every(key => HASH.test(bindings[key] || '')));
      response.bindings = { uuid: bindings.uuid, title: bindings.title, ...Object.fromEntries(hashes.map(key => [key, bindings[key]])),
        evidence_tier: bindings.evidence_tier, article_version: bindings.article_version };
    }
    if (value.human_assessments !== undefined) {
      ensure(Array.isArray(value.human_assessments) && value.human_assessments.length <= 2);
      const phases = new Set();
      response.human_assessments = value.human_assessments.map(row => {
        ensure(object(row) && UUID.test(row.id || '') && ['baseline', 'assisted'].includes(row.phase) && instant(row.created_at)
          && !phases.has(row.phase) && result.baseline_saved && (row.phase !== 'assisted' || result.revealed_at));
        phases.add(row.phase);
        try { assessment(row.assessment, row.phase, response); } catch { unavailable(); }
        ensure(row.request_id === undefined || UUID.test(row.request_id || ''));
        return { id: row.id, ...(row.request_id === undefined ? {} : { request_id: row.request_id }), phase: row.phase, assessment: row.assessment, created_at: row.created_at };
      });
    }
    return response;
  }
  function assessment(value, phase, pinned = null) {
    fields(value, ASSESSMENT);
    if (Object.keys(value).length !== ASSESSMENT.length || !Array.isArray(value.labels) || value.labels.length > 200
      || !KINDS.includes(value.article_kind) || !DISPOSITIONS.includes(value.disposition)
      || !text(value.inspected_coverage, 20000) || !['packet_text', 'external_source', 'not_accessed'].includes(value.source_alignment)) invalid();
    for (const label of value.labels) {
      fields(label, ['term', 'kind', 'role', 'finding', 'locator', 'support']);
      if (Object.keys(label).length !== 6 || !text(label.term, 500) || !['process', 'principle', 'measure', 'phenomenon', 'model'].includes(label.kind)
        || !['focal', 'comparison', 'training'].includes(label.role) || !['implemented', 'observed'].includes(label.finding)
        || !text(label.locator, 4000) || !text(label.support, 20000)) invalid();
    }
    for (const key of ['candidates', 'gaps']) if (!Array.isArray(value[key]) || value[key].length > 200 || !value[key].every(item => text(item, 10000))) invalid();
    fields(value.empty_reasons, ['processes', 'principles', 'other_tags']);
    if (Object.keys(value.empty_reasons).length !== 3 || !Object.values(value.empty_reasons).every(item => text(item, 10000, true))) invalid();
    fields(value.evidence, ['basis', 'locator', 'source_url', 'rationale']);
    if (Object.keys(value.evidence).length !== 4 || !['full_text', 'abstract', 'metadata', 'not_accessed'].includes(value.evidence.basis)
      || !text(value.evidence.locator, 4000, true) || !text(value.evidence.rationale, 20000)) invalid();
    if (value.evidence.source_url === null) {
      const absent = item => item === null || item === undefined || (typeof item === 'string' && !item.trim());
      if (value.source_alignment !== 'not_accessed' || !['metadata', 'not_accessed'].includes(value.evidence.basis)
        || value.labels.length || value.candidates.length || !value.gaps.length || value.article_kind !== 'undetermined' || value.disposition !== 'insufficient_source'
        || !text(value.evidence.locator, 2000, true) || !text(value.evidence.rationale, 10000)
        || new TextEncoder().encode(JSON.stringify(value.evidence)).byteLength + 7 > 24000
        || (pinned && (!absent(pinned.source.url) || !absent(pinned.citation.url) || !absent(pinned.citation.doi)))) invalid();
    } else if (!text(value.evidence.source_url, 2048) || !safeUrl(value.evidence.source_url)) invalid();
    fields(value.prior_exposure, ['canonical', 'ai']);
    if (Object.keys(value.prior_exposure).length !== 2 || typeof value.prior_exposure.canonical !== 'boolean' || typeof value.prior_exposure.ai !== 'boolean') invalid();
    if (phase === 'assisted' && !value.prior_exposure.ai) invalid();
    if (value.source_alignment === 'not_accessed' && value.labels.length) invalid();
    if (!Array.isArray(value.ai_feedback) || (phase === 'baseline' ? value.ai_feedback.length !== 0 : value.ai_feedback.length !== 2)) invalid();
    const passes = new Set();
    for (const entry of value.ai_feedback) {
      fields(entry, ['pass', 'review_hash', 'outcome', 'rationale']);
      if (Object.keys(entry).length !== 4 || !['A', 'B'].includes(entry.pass) || passes.has(entry.pass) || !HASH.test(entry.review_hash || '')
        || !['agree', 'disagree', 'insufficient'].includes(entry.outcome) || !text(entry.rationale, 20000)) invalid();
      passes.add(entry.pass);
    }
    // Vocabulary/source/criteria validation and pinned A/B hash comparison are
    // authoritative in SQL; this boundary validates transport structure only.
    return value;
  }
  function binding(value, phase) {
    fields(value, phase === 'reveal' ? ['taskId', 'bindingKey', 'articleVersion'] : ['taskId', 'bindingKey', 'articleVersion', 'assessment', 'requestId']);
    const taskId = uuid(value.taskId);
    if (!HASH.test(value.bindingKey || '') || !version(value.articleVersion)) invalid();
    return { p_task_id: taskId, p_binding_key: value.bindingKey, p_article_version: value.articleVersion,
      ...(phase === 'reveal' ? {} : { p_assessment: assessment(value.assessment, phase), p_request_id: uuid(value.requestId) }) };
  }
  function receipt(value, taskId, phase) {
    value = one(value);
    ensure(object(value) && UUID.test(value.id || '') && value.task_id === taskId && value.phase === phase && instant(value.created_at));
    return { id: value.id, task_id: value.task_id, phase: value.phase, created_at: value.created_at };
  }
  function revealed(value, current) {
    value = one(value);
    ensure(object(value) && value.task_id === current.id && value.binding_key === current.binding_key
      && value.article_version === current.article_version && instant(value.revealed_at) && Array.isArray(value.assessments) && value.assessments.length === 2);
    const passes = new Set();
    const assessments = value.assessments.map(entry => {
      ensure(object(entry) && ['A', 'B'].includes(entry.pass) && !passes.has(entry.pass) && UUID.test(entry.assignment_id || '')
        && text(entry.reviewer_id, 500) && HASH.test(entry.review_hash || '') && object(entry.review)
        && entry.review.uuid === current.article_id && entry.review.pass === entry.pass
        && entry.review.assignment_id === entry.assignment_id && entry.review.reviewer_id === entry.reviewer_id);
      passes.add(entry.pass);
      return { pass: entry.pass, assignment_id: entry.assignment_id, reviewer_id: entry.reviewer_id, review_hash: entry.review_hash, review: entry.review };
    });
    return { task_id: value.task_id, binding_key: value.binding_key, article_version: value.article_version, revealed_at: value.revealed_at, assessments };
  }

  if (name === 'coding_tasks') {
    query(['cursor', 'limit']);
    const cursor = url.searchParams.has('cursor') ? uuid(url.searchParams.get('cursor')) : null;
    const limitText = url.searchParams.has('limit') ? url.searchParams.get('limit') : '100';
    if (!/^[1-9]\d{0,2}$/.test(limitText) || Number(limitText) > 100) invalid();
    const limit = Number(limitText);
    const page = await rpc('coding_tasks', { p_after_task_id: cursor, p_limit: limit });
    ensure(object(page) && Array.isArray(page.tasks) && page.tasks.length <= limit
      && Number.isSafeInteger(page.total) && page.total >= page.tasks.length
      && (page.next_cursor === null || UUID.test(page.next_cursor || '')));
    const rows = page.tasks.map(summary), ids = new Set(rows.map(row => row.id));
    ensure(ids.size === rows.length && (!cursor || !ids.has(cursor))
      && (page.next_cursor === null || (rows.length > 0 && page.next_cursor === rows.at(-1).id && page.next_cursor !== cursor)));
    return { data: { tasks: rows, next_cursor: page.next_cursor, total: page.total }, status: 200 };
  }
  if (name === 'coding_task') {
    query(['task_id']);
    const taskId = uuid(url.searchParams.get('task_id'));
    // Superseded assigned snapshots/history remain readable. All mutation and
    // reveal paths below use the default stale rejection and SQL repeats it.
    return { data: task(await rpc('coding_task', { p_task_id: taskId }), taskId, { allowStale: true }), status: 200 };
  }
  query([]);
  const phase = name === 'coding_baseline' ? 'baseline' : name === 'coding_assisted' ? 'assisted' : 'reveal';
  const args = binding(body, phase);
  // A read of this user's immutable history may recognize a saved request, even
  // after another tab reveals AI or the source is superseded. Only an exact
  // saved replay can reach SQL's receipt path before the NEW-write guards.
  const current = task(await rpc('coding_task', { p_task_id: args.p_task_id }), args.p_task_id, { allowStale: true });
  if (phase !== 'reveal') assessment(args.p_assessment, phase, current);
  const saved = phase === 'reveal' ? null : current.human_assessments?.find(row => row.phase === phase
    && row.request_id === args.p_request_id && current.binding_key === args.p_binding_key
    && current.article_version === args.p_article_version && canonical(row.assessment) === canonical(args.p_assessment));
  if (saved) {
    const result = receipt(await rpc(phase === 'baseline' ? 'save_coding_baseline' : 'save_coding_assisted', args), current.id, phase);
    ensure(result.id === saved.id && result.created_at === saved.created_at);
    return { data: result, status: 201 };
  }
  if (current.stale) fail(409, 'STALE_CODING_TASK', 'This task has changed. Reload your assigned tasks before continuing.');
  if (current.binding_key !== args.p_binding_key || current.article_version !== args.p_article_version) fail(409, 'STALE_CODING_TASK', 'This task has changed. Reload before submitting.');
  if (phase === 'baseline' && current.known_ai_exposure === true && args.p_assessment.prior_exposure.ai !== true) fail(409, 'KNOWN_AI_EXPOSURE', 'AI results were already released to your account for this article. Reload and disclose that exposure.');
  if (phase !== 'baseline' && !current.baseline_saved) fail(409, 'BASELINE_REQUIRED', 'Save your independent assessment before viewing AI reviews.');
  if (phase === 'assisted' && !current.revealed_at) fail(409, 'REVEAL_REQUIRED', 'View the AI comparison before saving an assisted assessment.');
  if (phase === 'baseline' && current.revealed_at) fail(409, 'BASELINE_FROZEN', 'Your independent assessment is already frozen. Save further changes as an assisted assessment.');
  if (phase !== 'reveal' && args.p_assessment.source_alignment === 'packet_text' && !current.source.text) invalid();
  if (phase === 'reveal') return { data: revealed(await rpc('reveal_coding_ai', args), current), status: 200 };
  return { data: receipt(await rpc(phase === 'baseline' ? 'save_coding_baseline' : 'save_coding_assisted', args), current.id, phase), status: 201 };
}
