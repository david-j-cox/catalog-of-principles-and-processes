import { createHash } from 'node:crypto';

// OFFLINE ONLY. No callers in acquisition/import paths. This gate concerns only
// five parent-reviewed no-ID citations, not arbitrary authors or known-ID repair.
// Crossref query results are leads; this module never admits abstracts/evidence.
// https://api.crossref.org/swagger-ui/index.html
// https://www.crossref.org/documentation/retrieve-metadata/rest-api/
const JOURNAL = 'Journal of the Experimental Analysis of Behavior';
const freeze = value => {
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
};
export const PILOT_CITATIONS = freeze([
  { id: '0952dc34-8b6a-4417-81d6-bcba12b644ed', title: 'The Silicon Controlled Rectifier as a Switching Device in Operant-Conditioning Experiments', authors: ['Bass, William C.'], year: 1965, journal: 'JEAB', volume: 8, issue: 6, pages: '445-446', url: '', doi: null },
  { id: '4f9e4505-0308-46d3-bf4c-7286fe9410a9', title: 'The Distribution of Observing Responses in a Mixed FI-FR Schedule', authors: ['Kendall, Stephen B.'], year: 1965, journal: 'JEAB', volume: 8, issue: 5, pages: '305-312', url: '', doi: null },
  { id: '3069c2f8-5004-43bd-8530-a74f0c82b799', title: 'An Electro-Mechanical Flip-Flop with Applications to Counting, Timing and Randomization', authors: ['Revusky, Samuel H.'], year: 1966, journal: 'JEAB', volume: 9, issue: 4, pages: '431-434', url: '', doi: null },
  { id: 'ad147bbe-f55c-4cac-bbe6-8196fcae0147', title: 'A Method for Automatic Programming of Spectral Stimuli using a Monochromator', authors: ['Mello, Nancy K.'], year: 1966, journal: 'JEAB', volume: 9, issue: 4, pages: '351-355', url: '', doi: null },
  { id: 'af82a260-8ed7-4160-88b3-35c4770a0129', title: 'A Device for Rapid Presentation of Monochromatic Stimuli', authors: ['Johnson, Daniel F.'], year: 1966, journal: 'JEAB', volume: 9, issue: 4, pages: '335-336', url: '', doi: null },
]);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const canonical = value => JSON.stringify(value, (_, item) => object(item)
  ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item) ?? 'null';
const sha = value => createHash('sha256').update(value).digest('hex');
const key = value => typeof value === 'string' ? value.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase() : '';
// Only a standalone one-letter initial's rendering period may differ. Full
// given names never become initials; surnames/word punctuation stay intact.
const nameKey = value => key(value).replace(/(?<!\p{L})(\p{L})\.(?=\s|$)/gu, '$1');
const doiKey = value => typeof value === 'string' && value.length <= 2048
  && /^10\.\d{4,9}\/[^\s\p{C}"<>?#]+$/iu.test(value) ? value.toLowerCase() : null;
const numeric = value => Number.isSafeInteger(value) && value > 0 ? String(value)
  : typeof value === 'string' && /^[1-9]\d*$/u.test(value) && Number.isSafeInteger(Number(value)) ? value : null;
const pageKey = value => {
  const parts = typeof value === 'string' && value.normalize('NFKC').trim().match(/^([1-9]\d*)\s*[-–—]\s*([1-9]\d*)$/u);
  return parts && parts.slice(1).every(x => Number.isSafeInteger(Number(x))) && Number(parts[1]) <= Number(parts[2]) ? `${parts[1]}-${parts[2]}` : null;
};
const words = value => key(value).replace(/[\p{P}\p{S}]/gu, ' ').replace(/\s+/gu, ' ').trim();
const oneText = value => Array.isArray(value) && value.length === 1 && typeof value[0] === 'string' && /[\p{L}\p{N}]/u.test(value[0]) ? value[0] : null;
const absent = value => value === undefined || value === null || value === '';

function inputIdProblems(citation, metadata) {
  const reasons = [];
  for (const record of [citation, citation?.metadata, metadata]) {
    if (record === undefined) continue;
    if (!object(record)) { reasons.push('invalid_identity_metadata'); continue; }
    for (const flag of ['invalid_identifiers', 'conflicting_identifiers']) {
      if (Object.hasOwn(record, flag) && typeof record[flag] !== 'boolean') reasons.push('invalid_identity_flag');
    }
    if (record.invalid_identifiers === true) reasons.push('invalid_supplied_identifier');
    if (record.conflicting_identifiers === true) reasons.push('conflicting_supplied_identifiers');
    // None of these five pinned bibliographies supplied an ISSN. A new one is
    // unreviewed identity input, not permission to infer journal equivalences.
    for (const field of ['issn', 'ISSN', 'eissn', 'pissn', 'issn_l', 'issn-l']) {
      if (Object.hasOwn(record, field) && !absent(record[field])) reasons.push('unreviewed_supplied_issn');
    }
    for (const kind of ['doi', 'pmid', 'pmcid']) {
      const value = record[kind];
      if (absent(value)) continue;
      const valid = kind === 'doi' ? doiKey(value)
        : kind === 'pmid' ? (typeof value === 'string' && /^[1-9]\d{0,9}$/u.test(value)) || (Number.isSafeInteger(value) && value > 0 && value <= 9999999999)
          : typeof value === 'string' && /^PMC[1-9]\d{0,9}$/iu.test(value);
      reasons.push(valid ? 'supplied_identifier_not_absent' : 'invalid_supplied_identifier');
    }
    if (!absent(record.url)) {
      if (typeof record.url !== 'string') { reasons.push('invalid_supplied_url'); continue; }
      try {
        const url = new URL(record.url);
        if (!['https:', 'http:'].includes(url.protocol)) { reasons.push('invalid_supplied_url'); continue; }
        if (['doi.org', 'dx.doi.org'].includes(url.hostname)) {
          const value = decodeURIComponent(url.pathname.slice(1));
          reasons.push(doiKey(value) ? 'supplied_identifier_not_absent' : 'invalid_supplied_identifier');
        } else if (['pubmed.ncbi.nlm.nih.gov', 'pmc.ncbi.nlm.nih.gov', 'www.ncbi.nlm.nih.gov'].includes(url.hostname)) reasons.push('supplied_identifier_url_not_absent');
      } catch { reasons.push('invalid_supplied_url'); }
    }
  }
  return [...new Set(reasons)];
}

// Parse only caller-provided complete JSON strings. Reject duplicate keys rather
// than accepting JSON.parse's last-write-wins identifier/author/title semantics.
function parse(raw, type) {
  if (typeof raw !== 'string' || Buffer.byteLength(raw, 'utf8') > 4 * 1024 * 1024) throw Error('invalid_or_oversized_json');
  const stack = [];
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '{' || c === '[') {
      stack.push(c === '{' ? new Set() : null);
      if (stack.length > 64) throw Error('json_depth_limit');
    } else if (c === '}' || c === ']') stack.pop();
    else if (c === '"') {
      const start = i++;
      for (; i < raw.length; i++) {
        if (raw[i] === '\\') i++;
        else if (raw[i] === '"') break;
      }
      let next = i + 1;
      while (next < raw.length && /\s/u.test(raw[next])) next++;
      if (raw[next] === ':') {
        const k = JSON.parse(raw.slice(start, i + 1)), keys = stack.at(-1);
        if (!keys || keys.has(k)) throw Error('duplicate_json_key');
        keys.add(k);
      }
    }
  }
  let body;
  try { body = JSON.parse(raw); } catch { throw Error('malformed_json'); }
  if (!object(body) || body.status !== 'ok' || body['message-type'] !== type || !object(body.message)) throw Error('invalid_response_envelope');
  return body.message;
}

function printYear(value) {
  const parts = object(value) && value['date-parts'];
  if (!Array.isArray(parts) || parts.length !== 1 || !Array.isArray(parts[0]) || parts[0].length < 1 || parts[0].length > 3) return null;
  const [year, month, day] = parts[0];
  if (!Number.isSafeInteger(year) || year < 1000 || year > 9999
    || (month !== undefined && (!Number.isInteger(month) || month < 1 || month > 12))) return null;
  const days = month === 2 ? 28 + Number(year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0))
    : [4, 6, 9, 11].includes(month) ? 30 : 31;
  if (day !== undefined && (!Number.isInteger(day) || day < 1 || day > days)) return null;
  return year;
}

function inspect(record, citation, index) {
  const expectedName = citation.authors[0].split(',').map(x => x.trim());
  const valid = object(record), title = valid && oneText(record.title), journal = valid && oneText(record['container-title']);
  const authors = valid && record.author, single = Array.isArray(authors) && authors.length === 1 && object(authors[0]) ? authors[0] : null;
  const year = valid && printYear(record['published-print']);
  const checks = {
    doi: Boolean(valid && doiKey(record.DOI)), type: valid && record.type === 'journal-article',
    title: Boolean(title && key(title) === key(citation.title)),
    no_subtitle_ambiguity: valid && (record.subtitle === undefined || (Array.isArray(record.subtitle) && record.subtitle.every(x => typeof x === 'string' && !key(x)))),
    authors: Boolean(single && !single.name && !single.suffix && !single['etal'] && nameKey(single.family) === nameKey(expectedName[0]) && nameKey(single.given) === nameKey(expectedName[1])),
    print_year: year === citation.year,
    applicable_year_consistency: Boolean(valid && ['issued', 'published'].every(field => record[field] === undefined || printYear(record[field]) === citation.year)
      && (record['published-online'] === undefined || printYear(record['published-online']) !== null)),
    journal: Boolean(journal && [key('JEAB'), key(JOURNAL)].includes(key(journal))),
    volume: Boolean(valid && numeric(record.volume) === String(citation.volume)),
    issue: Boolean(valid && numeric(record.issue) === String(citation.issue)),
    pages: Boolean(valid && pageKey(record.page) === citation.pages),
  };
  const plausibility = [];
  if (checks.title) plausibility.push('same_title');
  if (title && words(title) === words(citation.title)) plausibility.push('punctuation_variant_title');
  if (checks.journal && checks.volume && checks.pages) plausibility.push('same_journal_volume_page_extent');
  if (checks.authors && checks.print_year && checks.journal) plausibility.push('same_full_author_journal_year');
  return { index, doi: valid ? doiKey(record.DOI) : null, checks,
    exact: Object.values(checks).every(x => x === true), plausible: plausibility.length > 0,
    plausibility_reasons: plausibility };
}

function result(input, status, reasons, extra = {}) {
  return { schema_version: 1, kind: 'crossref_bibliographic_discovery_only', status,
    reasons: [...new Set(reasons)], scope: { pilot_cases_only: true, uniqueness: 'bounded_search_window_only',
      global_uniqueness_asserted: false, transport_completeness_verified: false,
      canonical_collision_checked: false, current_assignment_checked: false,
      verified_evidence: false, abstract_admission: false, identifier_or_canonical_mutation: false },
    input, input_sha256: sha(canonical(input)), ...extra };
}

/** Pure synchronous assessment; inputs must contain raw JSON, not live fetches.
 * Original citation/metadata/search JSON remain in the returned input proof.
 */
export function inspectBibliographicSearch(value) {
  const input = structuredClone(value);
  if (!object(input)) return result(input, 'held', ['invalid_input']);
  const { citation, identity_metadata: metadata = {}, search_json: raw } = input;
  const problems = inputIdProblems(citation, metadata);
  const pinned = object(citation) && PILOT_CITATIONS.find(x => x.id === citation.id);
  if (!pinned) problems.push('outside_explicit_five');
  else {
    for (const field of Object.keys(pinned)) if (canonical(citation[field] ?? null) !== canonical(pinned[field])) problems.push(`unpinned_citation_${field}`);
    if (citation.uuid !== undefined && citation.uuid !== citation.id) problems.push('conflicting_uuid');
  }
  if (problems.length) return result(input, 'held', problems, { inspected: [], candidate_doi: null });
  let message;
  try { message = parse(raw, 'work-list'); }
  catch (error) { return result(input, 'held', [error.message], { inspected: [], candidate_doi: null }); }
  if (!Array.isArray(message.items) || message.items.length > 20
    || !Number.isSafeInteger(message['total-results']) || message['total-results'] < message.items.length
    || (message['items-per-page'] !== undefined && (!Number.isSafeInteger(message['items-per-page']) || message['items-per-page'] < message.items.length || message['items-per-page'] > 20))) {
    return result(input, 'held', ['invalid_or_unbounded_search_window'], { inspected: [], candidate_doi: null });
  }
  const inspected = message.items.map((record, index) => inspect(record, pinned, index));
  const exact = inspected.filter(x => x.exact), unresolved = inspected.filter(x => !x.exact && x.plausible);
  const ids = inspected.map(x => x.doi).filter(Boolean);
  const reasons = [];
  // A malformed/missing DOI or unreadable title can conceal a competing work.
  // Different clearly readable titles may be nonmatches, but incomplete list
  // entries cannot establish even bounded search-window uniqueness.
  if (message.items.some(item => !object(item) || !oneText(item.title) || !doiKey(item.DOI))) reasons.push('unreadable_search_record');
  if (new Set(ids).size !== ids.length) reasons.push('duplicate_candidate_doi');
  if (new Set(exact.map(x => x.doi)).size > 1) reasons.push('multiple_exact_candidate_dois');
  if (unresolved.length) reasons.push('plausible_unresolved_competitor');
  if (!exact.length) reasons.push('no_exact_bibliographic_match');
  const status = reasons.some(x => x !== 'no_exact_bibliographic_match') ? 'held' : exact.length === 1 ? 'candidate_requires_singleton' : 'no_match';
  return result(input, status, reasons, { inspected, search_total_results: message['total-results'],
    candidate_doi: status === 'candidate_requires_singleton' ? exact[0].doi : null,
    candidate_index: status === 'candidate_requires_singleton' ? exact[0].index : null });
}

const bibliographicFields = ['DOI', 'type', 'title', 'subtitle', 'author', 'published-print', 'issued', 'published', 'published-online', 'container-title', 'volume', 'issue', 'page'];
/** Recompute the entire saved search proof; caller-forged status/checks are not
 * trusted. Success remains discovery-only and says nothing about any abstract.
 */
export function reconfirmBibliographicSingleton(searchProof, singletonJson) {
  const original = structuredClone(searchProof);
  const checked = inspectBibliographicSearch(original?.input);
  const input = { search_proof: original, singleton_json: structuredClone(singletonJson) };
  if (original?.kind !== checked.kind || original?.input_sha256 !== checked.input_sha256 || checked.status !== 'candidate_requires_singleton'
    || original.status !== checked.status || original.candidate_doi !== checked.candidate_doi || original.candidate_index !== checked.candidate_index
    || canonical(original.inspected) !== canonical(checked.inspected)) return result(input, 'held', ['invalid_or_ineligible_search_proof']);
  let singleton;
  try { singleton = parse(singletonJson, 'work'); }
  catch (error) { return result(input, 'held', [error.message]); }
  const inspection = inspect(singleton, checked.input.citation, 0);
  const searchRecord = parse(checked.input.search_json, 'work-list').items[checked.candidate_index];
  const drift = bibliographicFields.filter(field => canonical(searchRecord[field] ?? null) !== canonical(singleton[field] ?? null));
  const reasons = [];
  if (!inspection.exact) reasons.push('singleton_bibliographic_mismatch');
  if (inspection.doi !== checked.candidate_doi) reasons.push('singleton_doi_mismatch');
  if (drift.length) reasons.push('singleton_bibliographic_drift');
  return result(input, reasons.length ? 'held' : 'discovery_identity_reconfirmed', reasons,
    { candidate_doi: reasons.length ? null : checked.candidate_doi, singleton_inspection: inspection, bibliographic_drift_fields: drift });
}
