import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { collectPmcEvidence } from './pmc.mjs';

const article = { title: 'Choice and responding', doi: '10.1234/choice', pmid: '12345', pmcid: 'PMC54321', abstract: 'Never append this catalog abstract.' };
const sha = value => createHash('sha256').update(value).digest('hex');
const doctype = '<!DOCTYPE pmc-articleset PUBLIC "-//NLM//DTD ARTICLE SET 2.0//EN" "https://dtd.nlm.nih.gov/ncbi/pmc/articleset/nlm-articleset-2.0.dtd">';
function xml({ title = article.title, doi = article.doi, pmid = article.pmid, pmcid = '54321', ids = '',
  abstract = '<p>Primary abstract.</p>', body = '<sec><title>Results</title><p>Responding <italic>increased</italic> &amp; persisted.</p><p>Last full paragraph: &#946; = 2.</p></sec>', extra = '', declaration = doctype } = {}) {
  return `<?xml version="1.0"?>${declaration}<pmc-articleset><article><front><article-meta>
    ${doi === null ? '' : `<article-id pub-id-type="doi">${doi}</article-id>`}
    ${pmid === null ? '' : `<article-id pub-id-type="pmid">${pmid}</article-id>`}
    ${pmcid === null ? '' : `<article-id pub-id-type="pmc">${pmcid}</article-id>`}${ids}
    <title-group><article-title>${title}</article-title></title-group><abstract>${abstract}</abstract>
    </article-meta></front>${body === null ? '' : `<body>${body}</body>`}${extra}</article></pmc-articleset>`;
}
async function collect(body = xml(), options = {}, input = article) {
  return collectPmcEvidence(input, { scheduleRequest: async () => {}, fetchImpl: async () => new Response(body), ...options });
}
function unavailable(result, outcome) {
  assert.equal(result.evidence_basis, 'unavailable'); assert.deepEqual(result.sources, []);
  if (outcome) assert.equal(result.attempts[0].outcome, outcome);
}

test('one exact PMCID request preserves primary paragraph ordering, locators, all identifiers and hashes', async () => {
  const body = xml(), input = structuredClone(article); let calls = 0;
  const result = await collect(body, { fetchImpl: async (url, init) => {
    calls++;
    const parsed = new URL(url);
    assert.equal(parsed.origin, 'https://eutils.ncbi.nlm.nih.gov');
    assert.equal(parsed.searchParams.get('db'), 'pmc'); assert.equal(parsed.searchParams.get('id'), '54321');
    assert.equal(parsed.searchParams.get('retmode'), 'xml'); assert.equal(parsed.searchParams.has('api_key'), false);
    assert.equal(init.redirect, 'manual'); assert.equal(init.credentials, 'omit');
    return new Response(body);
  } }, input);
  assert.equal(calls, 1); assert.deepEqual(input, article); assert.equal(result.evidence_basis, 'full_text');
  const source = result.sources[0];
  assert.equal(source.origin, 'ncbi_eutils'); assert.equal(source.identity.verified, true);
  assert.deepEqual(source.identity.checks, { title: true, pmcid: true, doi: true, pmid: true });
  assert.match(source.text, /\[front\/article-meta\/abstract\[1\]\/p\[1\]\]\nPrimary abstract\./);
  assert.match(source.text, /\[body\/sec\[1\]\/p\[1\]\]\nResponding increased & persisted\./);
  assert.match(source.text, /\[body\/sec\[1\]\/p\[2\]\]\nLast full paragraph: β = 2\./);
  assert.doesNotMatch(source.text, /Never append/); assert.equal(source.truncated, false);
  assert.equal(source.response_content_hash, sha(body)); assert.equal(source.content_hash, sha(source.text));
});

test('known external DOCTYPE is inert, cannot supply text/IDs/defaults and causes no secondary fetch', async () => {
  let calls = 0;
  const result = await collect(xml(), { fetchImpl: async url => { calls++; assert.match(url, /efetch\.fcgi\?/); return new Response(xml()); } });
  const without = await collect(xml({ declaration: '' }));
  assert.equal(calls, 1); assert.equal(result.sources[0].text, without.sources[0].text);
  assert.deepEqual(result.sources[0].identity, without.sources[0].identity);
  assert.notEqual(result.sources[0].response_content_hash, without.sources[0].response_content_hash);
});

test('known external JATS declaration is accepted for a direct single article root', async () => {
  const raw = xml({ declaration: '' }).replace('<pmc-articleset>', '').replace('</pmc-articleset>', '')
    .replace('<?xml version="1.0"?>', '<?xml version="1.0"?><!DOCTYPE article PUBLIC "-//NLM//DTD JATS (Z39.96) Journal Archiving and Interchange DTD v1.3 20210610//EN" "https://jats.nlm.nih.gov/archiving/1.3/JATS-archivearticle1-3.dtd">');
  assert.equal((await collect(raw)).evidence_basis, 'full_text');
});

test('PMCID-only metadata and safe integer PMID retain strict primary identity checks', async () => {
  const input = { title: '  CHOICE   and responding ', metadata: { pmcid: 'pmc54321', pmid: 12345 } };
  const before = structuredClone(input), result = await collect(xml(), {}, input);
  assert.equal(result.evidence_basis, 'full_text'); assert.equal(result.sources[0].identity.checks.pmid, true);
  assert.deepEqual(input, before);
  assert.equal((await collect(xml(), {}, { title: article.title, url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC54321/' })).evidence_basis, 'full_text');
});

for (const [name, options] of [
  ['wrong PMCID', { pmcid: '99999' }], ['missing PMCID', { pmcid: null }],
  ['wrong PMID', { pmid: '99999' }], ['missing PMID', { pmid: null }],
  ['wrong DOI', { doi: '10.1234/other' }], ['missing DOI', { doi: null }],
  ['different title', { title: 'Choice &amp; responding' }],
  ['conflicting repeated DOI', { ids: '<article-id pub-id-type="doi">10.1234/other</article-id>' }],
  ['conflicting repeated PMID', { ids: '<article-id pub-id-type="pmid">99999</article-id>' }],
  ['conflicting repeated PMCID', { ids: '<article-id pub-id-type="pmcid">PMC99999</article-id>' }],
  ['invalid repeated PMCID', { ids: '<article-id pub-id-type="pmc">bogus</article-id>' }],
]) test(`${name} fails closed and retains original primary identity checks`, async () => {
  const result = await collect(xml(options)); unavailable(result, 'identity_mismatch');
  assert.equal(result.attempts[0].identity_checks[0].verified, false);
});

test('equal repeated normalized primary IDs are unambiguous; references cannot supply primary IDs', async () => {
  assert.equal((await collect(xml({ ids: '<article-id pub-id-type="pmcid">PMC54321</article-id><article-id pub-id-type="doi">10.1234/CHOICE</article-id>' }))).evidence_basis, 'full_text');
  const result = await collect(xml({ pmid: null, extra: '<back><ref-list><ref><article-id pub-id-type="pmid">12345</article-id></ref></ref-list></back>' }));
  unavailable(result, 'identity_mismatch');
});

test('abstract fallback requires primary prose and all identifiers; headings/captions/tables/math do not establish body prose', async () => {
  for (const body of [null, '', '<title>Results</title>', '<fig><caption><p>Figure caption.</p></caption><graphic href="image.jpg"/></fig>', '<table-wrap><table><tr><td>table value</td></tr></table></table-wrap>', '<disp-formula><math><mi>x</mi></math></disp-formula>']) {
    const result = await collect(xml({ body }));
    assert.equal(result.evidence_basis, 'verified_abstract');
    assert.match(result.sources[0].text, /Primary abstract\./); assert.ok(result.gaps.includes('full_text_body_prose_unavailable'));
    assert.doesNotMatch(result.sources[0].text, /Figure caption|table value/);
  }
  for (const abstract of ['', '<title>Abstract</title>', '<fig><caption><p>Caption only.</p></caption></fig>', '<table><tr><td>value</td></tr></table>', '<inline-formula><math><mi>x</mi></math></inline-formula>']) unavailable(await collect(xml({ body: null, abstract })), 'primary_prose_unavailable');
});

test('images/math/tables/supplements/back matter retain honest coverage in reviewer text and receipts', async () => {
  const result = await collect(xml({ body: '<p>See <xref ref-type="fig" rid="missing">Figure 1</xref> and <xref ref-type="table" rid="T1">Table 1</xref>.</p><fig id="F1"><caption><p>Caption.</p></caption><graphic href="secret.png"/></fig><table-wrap id="T1"><table><tr><td>First cell</td><td>Second cell</td></tr></table></table-wrap><disp-formula><tex-math>x^2</tex-math></disp-formula><supplementary-material href="appendix.zip"/>', extra: '<back><ref-list><ref>Unrelated reference.</ref></ref-list></back>' }));
  const source = result.sources[0]; assert.equal(result.evidence_basis, 'full_text');
  for (const gap of ['figure_images_not_extracted', 'table_layout_not_preserved', 'math_layout_not_preserved', 'supplementary_material_not_extracted', 'reference_lists_not_extracted', 'referenced_figure_not_extracted']) {
    assert.ok(source.extraction_gaps.includes(gap)); assert.ok(source.text.includes(gap));
  }
  assert.match(source.text, /First cell \| Second cell/); assert.match(source.text, /x\^2/);
  assert.doesNotMatch(source.text, /Unrelated reference|secret\.png|appendix\.zip/);
});

test('CDATA/numeric XML entities preserve paragraph characters and typed title footnotes are excluded from identity only', async () => {
  const result = await collect(xml({ title: `${article.title}<xref ref-type="fn">1</xref>`, body: '<p><![CDATA[Unchanged <literal> & content]]> &#x3B2; &#946;.</p>' }));
  assert.equal(result.evidence_basis, 'full_text'); assert.match(result.sources[0].text, /Unchanged <literal> & content β β\./);
});

test('embedded appendices, scientific and table footnotes, lists and nonreference back prose retain document order and XML locators',async()=>{
 const extra='<back><fn-group><fn id="N1"><label>1</label><p>Scientific control clarification.</p></fn></fn-group><ref-list><ref><p>Bibliography only.</p></ref></ref-list><app-group><app id="A1"><label>APPENDIX A</label><title>Participant instructions</title><p>Press F or J.</p><list><list-item><p>Every trial.</p></list-item></list><table-wrap id="T1"><caption><p>Embedded table caption.</p></caption><table><tr><th>Header</th><th>Value</th></tr><tr><td>Trial one</td><td>7</td></tr></table><table-wrap-foot><fn id="N2"><p>Table note retained.</p></fn></table-wrap-foot></table-wrap><fig id="F1"><caption><p>Embedded figure caption.</p></caption><graphic href="not-fetched.png"/></fig></app></app-group><sec><title>Data availability</title><p>Upon request.</p></sec></back><floats-group><fig><caption><p>Later float.</p></caption></fig></floats-group>';
 let calls=0;const result=await collect(xml({body:'<p>Body with <xref ref-type="app" rid="A1">Appendix A</xref>, <xref ref-type="fn" rid="N1 N2">notes</xref>, <xref ref-type="table" rid="T1">Table 1</xref> and <xref ref-type="fig" rid="F1">Figure 1</xref>.</p>',extra}),{fetchImpl:async()=>{calls++;return new Response(xml({body:'<p>Body with <xref ref-type="app" rid="A1">Appendix A</xref>, <xref ref-type="fn" rid="N1 N2">notes</xref>, <xref ref-type="table" rid="T1">Table 1</xref> and <xref ref-type="fig" rid="F1">Figure 1</xref>.</p>',extra}));}});
 assert.equal(calls,1);assert.equal(result.evidence_basis,'full_text');const s=result.sources[0].text;
 for(const value of ['[back/fn-group[1]/fn[1]/p[1]]\nScientific control clarification.','[back/app-group[1]/app[1]/p[1]]\nPress F or J.','[back/app-group[1]/app[1]/list[1]/list-item[1]/p[1]]\nEvery trial.','Header | Value','Trial one | 7','Table note retained.','Embedded figure caption.','Upon request.'])assert(s.includes(value),value);
 assert(s.indexOf('Scientific control clarification.')<s.indexOf('Press F or J.'));assert(s.indexOf('Upon request.')<s.indexOf('Later float.'));assert.doesNotMatch(s,/Bibliography only|not-fetched.png/);
 assert(result.gaps.includes('reference_lists_not_extracted'));assert(result.gaps.includes('table_layout_not_preserved'));assert(result.gaps.includes('figure_images_not_extracted'));
 for(const gap of ['back_matter_not_extracted','referenced_appendix_not_extracted','referenced_footnote_not_extracted','referenced_table_not_extracted','referenced_figure_not_extracted'])assert(!result.gaps.includes(gap),gap);
});

test('back-only appendices/footnotes cannot establish body tier or leak into abstract fallback',async()=>{
 const extra='<back><app-group><app id="A1"><p>Full instructions only in back.</p></app></app-group><fn-group><fn><p>Back footnote only.</p></fn></fn-group></back>';
 for(const body of [null,'','<title>Body heading only</title>','<fig><caption><p>Caption only.</p></caption></fig>']){
  const result=await collect(xml({body,extra}));assert.equal(result.evidence_basis,'verified_abstract');assert.doesNotMatch(result.sources[0].text,/Full instructions|Back footnote/);assert(result.gaps.includes('back_matter_not_extracted_without_body_prose'));
  unavailable(await collect(xml({body,extra,abstract:''})),'primary_prose_unavailable');
 }
});

test('reference and external/nonprimary subtrees cannot supply extracted targets or primary identifiers',async()=>{
 const extra='<back><ref-list><ref><article-id pub-id-type="pmid">12345</article-id><fig id="F1"><caption><p>Unrelated ref figure.</p></caption></fig><app id="A1"><p>Ref appendix.</p></app><fn id="N1"><p>Ref note.</p></fn></ref></ref-list><supplementary-material><table-wrap id="T1"><table><tr><td>External hidden table</td></tr></table></table-wrap></supplementary-material><sub-article><fn id="N2"><p>Other article note.</p></fn></sub-article></back>';
 const body='<p>Actual body <xref ref-type="fig" rid="F1">figure</xref><xref ref-type="table" rid="T1">table</xref><xref ref-type="app" rid="A1">appendix</xref><xref ref-type="fn" rid="N1 N2">notes</xref>.</p>';
 const result=await collect(xml({body,extra}));for(const gap of ['referenced_figure_not_extracted','referenced_table_not_extracted','referenced_appendix_not_extracted','referenced_footnote_not_extracted'])assert(result.gaps.includes(gap),gap);
 assert.doesNotMatch(result.sources[0].text,/Unrelated ref figure|Ref appendix|Ref note|External hidden table|Other article note/);unavailable(await collect(xml({body,extra,pmid:null})),'identity_mismatch');
});

test('caption-only table wrapper retains missing-data gap when its sole table is inside an excluded subtree',async()=>{
 for(const wrapper of ['supplementary-material','ref-list','ref','sub-article','response']){
  const body=`<p>Actual body <xref ref-type="table" rid="hidden">external table</xref><xref ref-type="fig" rid="hiddenFig">external figure</xref>.</p><table-wrap id="T1"><caption><p>Caption retained.</p></caption><${wrapper}><table id="hidden"><tr><td>Never admitted cells.</td></tr></table><fig id="hiddenFig"><caption><p>Never admitted figure.</p></caption></fig></${wrapper}></table-wrap>`;
  const result=await collect(xml({body}));assert.equal(result.evidence_basis,'full_text');assert(result.gaps.includes('table_data_not_extracted'),wrapper);assert(result.gaps.includes('referenced_table_not_extracted'),wrapper);assert(result.gaps.includes('referenced_figure_not_extracted'),wrapper);assert.match(result.sources[0].text,/Caption retained/);assert.doesNotMatch(result.sources[0].text,/Never admitted cells|Never admitted figure/);
 }
});

test('ambiguous appendix/footnote targets are explicit gaps; duplicated back metadata and over-limit expanded text fail closed',async()=>{
 const extra='<back><app id="A1"><p>First embedded appendix.</p></app><app id="A1"><p>Second embedded appendix.</p></app><fn id="N1"><p>First note.</p></fn><fn id="N1"><p>Second note.</p></fn></back>',body='<p>Body <xref ref-type="app" rid="A1">A</xref><xref ref-type="fn" rid="N1">1</xref>.</p>';
 const result=await collect(xml({body,extra}));assert(result.gaps.includes('referenced_appendix_ambiguous'));assert(result.gaps.includes('referenced_footnote_ambiguous'));
 unavailable(await collect(xml({body,extra:extra+'<back><p>Second back.</p></back>'})),'ambiguous_primary_metadata');
 unavailable(await collect(xml({body,extra}),{maxTextChars:100}),'source_text_limit_exceeded');
});

for (const [name, body, outcome] of [
  ['multiarticle', xml().replace('</pmc-articleset>', '<article/></pmc-articleset>'), 'ambiguous_article_response'],
  ['nested article', xml({ body: '<article><body><p>Nested</p></body></article>' }), 'ambiguous_article_response'],
  ['duplicate metadata', xml().replace('</front>', '<article-meta/></front>'), 'ambiguous_primary_metadata'],
  ['malformed XML', xml().replace('</body>', '</broken>'), 'parse_error'],
  ['internal DTD', xml({ declaration: '<!DOCTYPE pmc-articleset [<!ENTITY title "Choice and responding">]>' }), 'parse_error'],
  ['DTD external entity', xml({ declaration: '<!DOCTYPE pmc-articleset [<!ENTITY title SYSTEM "https://evil/title">]>' }), 'parse_error'],
  ['unsupported external DTD', xml({ declaration: '<!DOCTYPE pmc-articleset SYSTEM "https://evil/nlm-articleset-2.0.dtd">' }), 'parse_error'],
  ['duplicate DTD', xml({ declaration: doctype + doctype }), 'parse_error'],
  ['declaration inside CDATA', xml({ declaration: '', body: '<p><![CDATA[<!DOCTYPE article SYSTEM "https://jats.nlm.nih.gov/archiving/1.3/JATS-archivearticle1-3.dtd">]]> Text.</p>' }), 'parse_error'],
  ['DTD root mismatch', xml({ declaration: '<!DOCTYPE article SYSTEM "https://jats.nlm.nih.gov/archiving/1.3/JATS-archivearticle1-3.dtd">' }), 'parse_error'],
  ['unknown entity', xml({ body: '<p>&unknown;</p>' }), 'parse_error'],
  ['malformed numeric entity', xml({ body: '<p>&#xZZ;</p>' }), 'parse_error'],
  ['zero entity', xml({ body: '<p>&#0;</p>' }), 'parse_error'],
  ['surrogate entity', xml({ body: '<p>&#xD800;</p>' }), 'parse_error'],
  ['uppercase predefined entity', xml({ body: '<p>&AMP;</p>' }), 'parse_error'],
  ['bare ampersand', xml({ body: '<p>One & two.</p>' }), 'parse_error'],
  ['first-line service error', 'Error retrieving document: unavailable', 'service_error'],
  ['XML service error', '<?xml version="1.0"?><ERROR>Not available.</ERROR>', 'service_error'],
  ['deep XML', xml({ body: '<sec>'.repeat(70) + '<p>Text</p>' + '</sec>'.repeat(70) }), 'parse_error'],
]) test(`${name} produces no admitted evidence`, async () => unavailable(await collect(body), outcome));

test('unsupported/conflicting catalog identity never dispatches', async () => {
  for (const input of [{ title: article.title, doi: article.doi }, { ...article, metadata: { pmcid: 'PMC99999' } }, { ...article, pmid: 'bad' }]) {
    let calls = 0;
    unavailable(await collect(undefined, { fetchImpl: async () => { calls++; throw Error('unexpected'); } }, input));
    assert.equal(calls, 0);
  }
});

for (const [name, options, outcome] of [
  ['HTTP failure', { fetchImpl: async () => new Response('unavailable', { status: 404 }) }, 'http_error'],
  ['redirect', { fetchImpl: async () => new Response('', { status: 302 }) }, 'redirect_refused'],
  ['network error', { fetchImpl: async () => { throw Error('offline private detail'); } }, 'network_error'],
  ['timeout', { timeoutMs: 5, fetchImpl: async () => new Promise(() => {}) }, 'timeout'],
  ['byte bound', { maxResponseBytes: 10 }, 'response_too_large'],
  ['text bound', { maxTextChars: 10 }, 'source_text_limit_exceeded'],
  ['truncated body', { fetchImpl: async () => new Response(xml(), { headers: { 'content-length': '1' } }) }, 'truncated_response'],
  ['invalid UTF8', { fetchImpl: async () => new Response(new Uint8Array([0xff])) }, 'parse_error'],
]) test(`${name} preserves honest failure without partial promotion or slicing`, async () => unavailable(await collect(xml(), options), outcome));

test('late completion after timeout cancels body without changing attempt identity or hashes', async () => {
  let finish, cancelled = false;
  const pending = new Promise(resolve => { finish = resolve; });
  const result = await collect(undefined, { timeoutMs: 5, fetchImpl: async () => pending }), before = JSON.stringify(result);
  finish({ body: { cancel: async () => { cancelled = true; } } });
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(cancelled, true); assert.equal(JSON.stringify(result), before);
});

test('body timeout retains only observed byte hash and cancels without late receipt mutation', async () => {
  let unblock, cancelled = false, reads = 0;
  const partial = new TextEncoder().encode('<pmc-articleset>');
  const result = await collect(undefined, { timeoutMs: 5, fetchImpl: async () => ({ status: 200, ok: true, headers: new Headers(),
    body: { getReader: () => ({ read: async () => ++reads === 1 ? { done: false, value: partial } : new Promise(resolve => { unblock = resolve; }), cancel: async () => { cancelled = true; } }) } }) });
  unavailable(result, 'timeout');
  assert.equal(result.attempts[0].content_hash, null); assert.equal(result.attempts[0].observed_content_hash, sha(partial));
  const before = JSON.stringify(result); unblock({ done: false, value: new TextEncoder().encode('late text') });
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(cancelled, true); assert.equal(JSON.stringify(result), before);
});

test('scheduler rejection produces no fetch attempt', async () => {
  const result = await collect(undefined, { scheduleRequest: async () => { throw Error('stopped'); } });
  unavailable(result); assert.deepEqual(result.attempts, []); assert.ok(result.gaps.includes('scheduling_failed'));
});
