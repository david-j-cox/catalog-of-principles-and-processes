import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { collectPubMedEvidence, collectEvidence, requestedIdentity } from './pubmed.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const article = { title: 'Choice and responding', doi: '10.1234/choice' };
const direct = { ...article, pmid: '12345' };
const searchXml = (ids = ['12345'], count = ids.length) => `<?xml version="1.0"?>
<eSearchResult><Count>${count}</Count><IdList>${ids.map(id => `<Id>${id}</Id>`).join('')}</IdList></eSearchResult>`;
const recordXml = ({ title = article.title, doi = article.doi, pmid = '12345',
  pmcid = 'PMC54321', abstract = '<AbstractText>Responding <i>increased</i> during treatment.</AbstractText>',
  extraIds = '', extraArticle = '', extraData = '', extraCitation = '' } = {}) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE PubmedArticleSet SYSTEM "https://dtd.nlm.nih.gov/ncbi/pubmed/out/pubmed_250101.dtd">
<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID Version="1">${pmid}</PMID>
<Article><ArticleTitle>${title}</ArticleTitle><Abstract>${abstract}</Abstract>${extraArticle}</Article>${extraCitation}
</MedlineCitation><PubmedData><ArticleIdList><ArticleId IdType="pubmed">${pmid}</ArticleId>
${doi ? `<ArticleId IdType="doi">${doi}</ArticleId>` : ''}
${pmcid ? `<ArticleId IdType="pmc">${pmcid}</ArticleId>` : ''}${extraIds}</ArticleIdList>${extraData}
</PubmedData></PubmedArticle></PubmedArticleSet>`;
const response = xml => new Response(xml, { headers: { 'content-type': 'application/xml' } });
function mock(...responses) {
  const calls = [];
  const scheduled = [];
  return { calls, scheduled, scheduleRequest: async request => { scheduled.push(request); },
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      assert.equal(options.redirect, 'manual');
      assert.equal(options.credentials, 'omit');
      assert.equal(options.headers.Accept, 'application/xml');
      const parsed = new URL(url);
      assert.equal(parsed.origin, 'https://eutils.ncbi.nlm.nih.gov');
      assert.equal(parsed.searchParams.get('db'), 'pubmed');
      assert.equal(parsed.searchParams.get('retmode'), 'xml');
      assert.equal(parsed.searchParams.get('api_key'), null);
      assert.ok(responses.length, 'Unexpected fetch');
      const next = responses.shift();
      if (next instanceof Error) throw next;
      return typeof next === 'function' ? next(url, options) : next;
    } };
}
function unavailable(result) {
  assert.equal(result.evidence_basis, 'unavailable');
  assert.deepEqual(result.sources, []);
  assert.ok(result.gaps.includes('verified_evidence_unavailable'));
}

test('DOI search and primary XML abstract produce sources-compatible receipts and hashes', async () => {
  const xml = recordXml();
  const network = mock(response(searchXml()), response(xml));
  const input = { ...article, abstract: 'Unverified stored text.', processes: ['legacy'] };
  const before = structuredClone(input);
  const result = await collectPubMedEvidence(input, network);
  assert.equal(collectEvidence, collectPubMedEvidence);
  assert.deepEqual(input, before);
  assert.deepEqual(Object.keys(result).sort(), ['attempts', 'evidence_basis', 'gaps', 'schema_version', 'sources']);
  assert.equal(result.schema_version, 1);
  assert.equal(result.evidence_basis, 'verified_abstract');
  assert.equal(network.calls.length, 2);
  assert.deepEqual(network.scheduled.map(item => item.url), network.calls.map(item => item.url));
  const query = new URL(network.calls[0].url);
  assert.equal(query.pathname, '/entrez/eutils/esearch.fcgi');
  assert.equal(query.searchParams.get('term'), '"10.1234/choice"[AID]');
  assert.equal(query.searchParams.get('retmax'), '2');
  assert.equal(new URL(network.calls[1].url).searchParams.get('id'), '12345');
  assert.deepEqual(result.attempts.map(item => item.outcome), ['identifier_lead', 'verified_abstract']);
  const source = result.sources[0];
  assert.equal(source.text, '[PubmedArticleSet/PubmedArticle[1]/MedlineCitation/Article/Abstract/AbstractText[1]]\nResponding increased during treatment.');
  assert.equal(source.identity.verified, true);
  assert.deepEqual(source.identity.checks, { title: true, doi: true, pmid: true, pmcid: null });
  assert.equal(source.identity.matched.pmcid, 'PMC54321');
  assert.equal(source.origin, 'ncbi_eutils');
  assert.equal(source.content_hash, hash(source.text));
  assert.equal(source.response_content_hash, hash(xml));
  assert.equal(source.source_id, hash(`verified_abstract\n${source.url}\n${hash(source.text)}`));
  assert.equal(source.url, network.calls[1].url);
  assert.equal(source.truncated, false);
  for (const receipt of result.attempts) {
    assert.equal(receipt.http_status, 200);
    assert.equal(receipt.content_hash, receipt.observed_content_hash);
    assert.ok(Number.isFinite(Date.parse(receipt.attempted_at)));
    assert.ok(Number.isFinite(Date.parse(receipt.retrieved_at)));
  }
  assert.equal(result.attempts[1].bytes, Buffer.byteLength(xml));
  assert.ok(result.gaps.includes('full_text_unavailable'));
  for (const legacy of ['processes', 'principles', 'other_tags', 'excluded', 'decision', 'empirical_status']) {
    assert.ok(!Object.hasOwn(result, legacy));
    assert.ok(!Object.hasOwn(source, legacy));
  }
});

test('explicit PMID skips search and remains distinct from PMC', async () => {
  const network = mock(response(recordXml()));
  const result = await collectPubMedEvidence({ title: article.title, pmid: '12345', pmcid: 'PMC54321' }, network);
  assert.equal(result.evidence_basis, 'verified_abstract');
  assert.equal(network.calls.length, 1);
  assert.equal(new URL(network.calls[0].url).pathname, '/entrez/eutils/efetch.fcgi');
  assert.equal(new URL(network.calls[0].url).searchParams.get('id'), '12345');
  assert.equal(result.sources[0].identity.checks.pmcid, true);
});

test('recognized DOI and PubMed URL leads and metadata identifiers are normalized', async () => {
  const inputs = [
    { title: article.title, url: 'https://doi.org/10.1234/CHOICE' },
    { title: article.title, url: 'https://pubmed.ncbi.nlm.nih.gov/12345/' },
    { title: article.title, url: 'https://www.ncbi.nlm.nih.gov/pubmed/12345/' },
    { title: article.title, metadata: { doi: 'doi:10.1234/CHOICE', pmid: '12345', pmcid: 'pmc54321', url: 'https://untrusted.invalid/paper' } },
  ];
  for (const input of inputs) {
    const network = mock(...(input.url?.includes('doi.org') ? [response(searchXml())] : []), response(recordXml()));
    assert.equal((await collectPubMedEvidence(input, network)).evidence_basis, 'verified_abstract');
  }
});

test('positive safe-integer legacy PMIDs normalize exactly without mutating original values', async () => {
  for (const input of [
    { title: article.title, pmid: 12345, pmcid: 'PMC54321' },
    { title: article.title, metadata: { pmid: 12345, pmcid: 'PMC54321' } },
    { title: article.title, pmid: '12345', metadata: { pmid: 12345 } },
  ]) {
    const before = structuredClone(input), network = mock(response(recordXml()));
    const identity = requestedIdentity(input);
    assert.equal(identity.pmid, '12345'); assert.equal(identity.invalid_identifiers, false);
    assert.equal(identity.conflicting_identifiers, false);
    const result = await collectPubMedEvidence(input, network);
    assert.equal(result.evidence_basis, 'verified_abstract'); assert.equal(network.calls.length, 1);
    assert.equal(new URL(network.calls[0].url).searchParams.get('id'), '12345');
    assert.deepEqual(input, before);
  }
});

test('numeric PMID compatibility does not admit unsafe/invalid types or hide conflicts', async () => {
  for (const fields of [
    { pmid: 0 }, { pmid: -1 }, { pmid: 12345.5 }, { pmid: NaN }, { pmid: Infinity },
    { pmid: Number.MAX_SAFE_INTEGER + 1 }, { pmid: 99999999999 }, { pmid: true },
    { pmid: 12345n }, { pmid: new Number(12345) }, { pmid: { toString: () => '12345' } },
    { pmid: '1.2345e4' }, { pmid: '012345' }, { pmcid: 54321 }, { doi: 12345 },
  ]) {
    const network = mock(), result = await collectPubMedEvidence({ ...article, ...fields }, network);
    unavailable(result); assert.ok(result.gaps.includes('invalid_catalog_identifiers')); assert.equal(network.calls.length, 0);
  }
  for (const fields of [
    { pmid: 12345, metadata: { pmid: '99999' } },
    { pmid: '12345', metadata: { pmid: 99999 } },
    { pmid: 12345, url: 'https://pubmed.ncbi.nlm.nih.gov/99999/' },
  ]) {
    const network = mock(), result = await collectPubMedEvidence({ title: article.title, ...fields }, network);
    unavailable(result); assert.ok(result.gaps.includes('conflicting_catalog_identifiers')); assert.equal(network.calls.length, 0);
  }
});

test('missing identity, title-only, PMCID-only, arbitrary URLs, and legacy maps never fetch', async () => {
  for (const input of [
    {}, { title: article.title }, { doi: article.doi }, { title: '---', pmid: '12345' },
    { title: article.title, pmcid: 'PMC12345' },
    { title: article.title, url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12345/' },
    { title: article.title, url: 'https://example.invalid/10.1234/choice' },
    { title: article.title, url: 'https://pubmed.ncbi.nlm.nih.gov.evil.invalid/12345/' },
    { title: article.title, metadata: { url: 'https://example.invalid/12345/' } },
  ]) {
    const network = mock();
    unavailable(await collectPubMedEvidence({ ...input, abstract: 'Stored text' }, {
      ...network, oldIndex: 0, fulltextMap: { 0: { pmid: '12345' } },
    }));
    assert.equal(network.calls.length, 0);
    assert.equal(network.scheduled.length, 0);
  }
});

test('invalid explicit identifiers fail closed even alongside a valid identifier', async () => {
  for (const fields of [
    { pmid: 'PMC12345' }, { pmid: '0' }, { pmid: '12345,45678' },
    { pmid: '1 OR 2' }, { pmid: '99999999999' }, { doi: 'not-a-doi' },
    { doi: '10.1234/a" OR all[filter]' }, { pmcid: '54321' }, { pmcid: 'PMC0' },
    { pmcid: [] }, { metadata: { pmid: 'PMC12345' } },
    { url: 'https://pubmed.ncbi.nlm.nih.gov/PMC12345/' },
  ]) {
    const network = mock();
    const result = await collectPubMedEvidence({ ...direct, ...fields }, network);
    unavailable(result);
    assert.ok(result.gaps.includes('invalid_catalog_identifiers'), JSON.stringify(fields));
    assert.equal(network.calls.length, 0);
  }
});

test('conflicting catalog, metadata, and recognized URL identifiers never fetch', async () => {
  for (const fields of [
    { url: 'https://doi.org/10.1234/other' },
    { url: 'https://pubmed.ncbi.nlm.nih.gov/99999/' },
    { pmcid: 'PMC54321', url: 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC99999/' },
    { metadata: { doi: '10.1234/other' } }, { metadata: { pmid: '99999' } },
  ]) {
    const network = mock();
    const result = await collectPubMedEvidence({ ...direct, ...fields }, network);
    unavailable(result);
    assert.ok(result.gaps.includes('conflicting_catalog_identifiers'));
    assert.equal(network.calls.length, 0);
  }
});

test('primary record identifier and title mismatches fail closed with identity receipts', async () => {
  for (const wrong of [{ title: 'Other paper' }, { doi: '10.1234/other' }, { doi: '' },
    { pmid: '99999' }, { pmcid: 'PMC99999' }]) {
    const result = await collectPubMedEvidence({ ...direct, pmcid: 'PMC54321' }, mock(response(recordXml(wrong))));
    unavailable(result);
    assert.equal(result.attempts[0].outcome, 'identity_mismatch');
    assert.equal(result.attempts[0].identity_checks[0].verified, false);
  }
});

test('DOI in a reference cannot establish primary record identity', async () => {
  const extraData = `<ReferenceList><Reference><Citation>${article.title}</Citation>
    <ArticleIdList><ArticleId IdType="doi">${article.doi}</ArticleId></ArticleIdList></Reference></ReferenceList>`;
  for (const primaryDoi of ['', '10.1234/other']) {
    const network = mock(response(searchXml()), response(recordXml({ doi: primaryDoi, extraData })));
    const result = await collectPubMedEvidence(article, network);
    unavailable(result);
    assert.equal(result.attempts[1].identity_checks[0].checks.doi, false);
  }
});

test('conflicting primary IDs fail even if one matches, but equal duplicate IDs are allowed', async () => {
  for (const extra of [
    { extraIds: '<ArticleId IdType="doi">10.1234/other</ArticleId>' },
    { extraIds: '<ArticleId IdType="pubmed">99999</ArticleId>' },
    { extraIds: '<ArticleId IdType="pmc">PMC99999</ArticleId>' },
    { extraIds: '<ArticleId IdType="doi">invalid</ArticleId>' },
    { extraArticle: '<ELocationID EIdType="doi">10.1234/other</ELocationID>' },
    { extraArticle: '<ELocationID EIdType="doi" ValidYN="N">10.1234/choice</ELocationID>' },
  ]) {
    const result = await collectPubMedEvidence(direct, mock(response(recordXml(extra))));
    unavailable(result);
    assert.equal(result.attempts[0].outcome, 'identity_mismatch');
  }
  const extraArticle = '<ELocationID EIdType="doi">10.1234/CHOICE</ELocationID>';
  assert.equal((await collectPubMedEvidence(direct, mock(response(recordXml({ extraArticle }))))).evidence_basis, 'verified_abstract');
});

test('primary ELocationID can supply DOI and PMID alone needs no DOI', async () => {
  const xml = recordXml({ doi: '', extraArticle: '<ELocationID EIdType="doi">10.1234/choice</ELocationID>' });
  assert.equal((await collectPubMedEvidence(direct, mock(response(xml)))).evidence_basis, 'verified_abstract');
  assert.equal((await collectPubMedEvidence({ title: article.title, pmid: '12345' },
    mock(response(recordXml({ doi: '' }))))).evidence_basis, 'verified_abstract');
});

test('structured abstracts preserve inline ordering, section labels and stable XML locators', async () => {
  const abstract = '<AbstractText Label="METHODS" NlmCategory="METHODS">We arranged <i>two <b>conditions</b></i>.</AbstractText>'
    + '<AbstractText Label="RESULTS">A &amp; B differed by 2<sup>2</sup>.</AbstractText>';
  const result = await collectPubMedEvidence(direct, mock(response(recordXml({ abstract }))));
  const text = result.sources[0].text;
  assert.match(text, /AbstractText\[1\]\]\nMETHODS: We arranged two conditions\./);
  assert.match(text, /AbstractText\[2\]\]\nRESULTS: A & B differed by 22\./);
  assert.equal(result.sources[0].evidence_basis, 'verified_abstract');
});

test('missing abstracts, labels, headings, captions, tables and math cannot establish prose', async () => {
  for (const abstract of ['', '<AbstractText/>', '<AbstractText Label="RESULTS"/>',
    '<AbstractText>  </AbstractText>', '<AbstractText><title>RESULTS</title></AbstractText>',
    '<AbstractText><fig><caption>Responding increased.</caption></fig></AbstractText>',
    '<AbstractText><table><tr><td>Responding increased.</td></tr></table></AbstractText>',
    '<AbstractText><math><mi>x</mi></math></AbstractText>',
    '<AbstractText><label>Methods</label><unknown>Not recognized prose</unknown></AbstractText>',
  ]) {
    const result = await collectPubMedEvidence(direct, mock(response(recordXml({ abstract }))));
    unavailable(result);
    assert.equal(result.attempts[0].outcome, 'abstract_prose_unavailable');
    assert.equal(result.attempts[0].identity_checks[0].verified, true);
  }
});

test('excluded content is reported and empty blocks do not renumber stable locators', async () => {
  const abstract = '<AbstractText Label="METHODS"/><AbstractText>Yes.<table><tr><td>Not prose</td></tr></table></AbstractText>';
  const result = await collectPubMedEvidence(direct, mock(response(recordXml({ abstract }))));
  assert.equal(result.evidence_basis, 'verified_abstract');
  assert.match(result.sources[0].text, /AbstractText\[2\]\]\nYes\./);
  assert.ok(!result.sources[0].text.includes('Not prose'));
  assert.ok(result.gaps.includes('abstract_nonprose_content_not_extracted'));
  assert.ok(result.gaps.includes('abstract_block_without_prose'));
});

test('OtherAbstract, copyright, body and reference text never supply the primary abstract', async () => {
  const xml = recordXml({ abstract: '<CopyrightInformation>Copyright prose.</CopyrightInformation>',
    extraCitation: '<OtherAbstract><AbstractText>Secondary abstract.</AbstractText></OtherAbstract>',
    extraArticle: '<body><p>Body text.</p></body>',
    extraData: '<ReferenceList><Reference><AbstractText>Reference prose.</AbstractText></Reference></ReferenceList>' });
  unavailable(await collectPubMedEvidence(direct, mock(response(xml))));
});

test('title inline formatting and punctuation normalize but substantive title numbers must match', async () => {
  assert.equal((await collectPubMedEvidence(direct,
    mock(response(recordXml({ title: 'Choice and <i>responding</i>.' }))))).evidence_basis, 'verified_abstract');
  unavailable(await collectPubMedEvidence(direct, mock(response(recordXml({ title: 'Choice and responding <sup>2</sup>' })))));
});

test('CDATA and numeric entities preserve primary abstract text', async () => {
  const abstract = '<AbstractText><![CDATA[Response increased.]]> &#945; &amp; B.</AbstractText>';
  const result = await collectPubMedEvidence(direct, mock(response(recordXml({ abstract }))));
  assert.match(result.sources[0].text, /Response increased\. \u03b1 & B\./u);
});

test('zero, multiple, truncated, duplicate and invalid search IDs never trigger EFetch', async () => {
  for (const xml of [searchXml([]), searchXml(['12345', '54321']), searchXml(['12345'], 100),
    searchXml(['PMC12345']), searchXml(['12345', '12345'], 1), searchXml([], 1),
    '<eSearchResult><Count>1</Count><IdList><Id>12345</Id>',
    '<eSearchResult><Count>1</Count><Count>1</Count><IdList><Id>12345</Id></IdList></eSearchResult>',
  ]) {
    const network = mock(response(xml));
    unavailable(await collectPubMedEvidence(article, network));
    assert.equal(network.calls.length, 1);
  }
});

test('service errors produce no evidence and no further requests', async () => {
  const result = await collectPubMedEvidence(article,
    mock(response('<eSearchResult><ERROR>Unavailable</ERROR></eSearchResult>')));
  unavailable(result);
  assert.equal(result.attempts[0].outcome, 'service_error');
  const fetched = await collectPubMedEvidence(direct,
    mock(response('<PubmedArticleSet><ERROR>Unavailable</ERROR></PubmedArticleSet>')));
  assert.equal(fetched.attempts[0].outcome, 'service_error');
});

test('custom entities, internal DTDs, malformed XML, multi-record and PMC XML fail closed', async () => {
  const xml = recordXml();
  for (const bad of [
    xml.replace('<!DOCTYPE PubmedArticleSet SYSTEM "https://dtd.nlm.nih.gov/ncbi/pubmed/out/pubmed_250101.dtd">',
      '<!DOCTYPE PubmedArticleSet [<!ENTITY text SYSTEM "file:///etc/passwd">]>'),
    xml.replace('<!DOCTYPE PubmedArticleSet SYSTEM "https://dtd.nlm.nih.gov/ncbi/pubmed/out/pubmed_250101.dtd">',
      '<!DOCTYPE PubmedArticleSet [<!ENTITY text "injected">]>'),
    xml.slice(0, -20), '<article><body><p>PMC full text.</p></body></article>',
    recordXml({ abstract: '<AbstractText>&custom;</AbstractText>' }),
    xml.replace('</PubmedArticleSet>', '<PubmedArticle/></PubmedArticleSet>'),
    xml.replace('<ArticleTitle>', '<ArticleTitle>Unclosed<b>'),
    xml.replace('</ArticleTitle>', '</ArticleTitle><ArticleTitle>Choice and responding</ArticleTitle>'),
    xml.replace('<PubmedArticle>', '<PubmedBookArticle>').replace('</PubmedArticle>', '</PubmedBookArticle>'),
  ]) {
    const result = await collectPubMedEvidence(direct, mock(response(bad)));
    unavailable(result);
    assert.equal(result.attempts.length, 1);
    assert.equal(result.attempts[0].content_hash, hash(bad));
  }
});

test('deeply nested XML is rejected before recursive extraction', async () => {
  const abstract = `<AbstractText>${'<i>'.repeat(80)}Text${'</i>'.repeat(80)}</AbstractText>`;
  const result = await collectPubMedEvidence(direct, mock(response(recordXml({ abstract }))));
  unavailable(result);
  assert.equal(result.attempts[0].outcome, 'parse_error');
});

test('request limit counts actual fetches and never permits a third request or retries', async () => {
  const network = mock(response(searchXml()));
  const result = await collectPubMedEvidence(article, { ...network, maxRequests: 1 });
  unavailable(result);
  assert.equal(network.calls.length, 1);
  assert.equal(network.scheduled.length, 1);
  assert.ok(result.gaps.includes('request_limit_reached'));
  const directNetwork = mock(response(recordXml()));
  assert.equal((await collectPubMedEvidence(direct, { ...directNetwork, maxRequests: 1 })).evidence_basis, 'verified_abstract');
  const failed = mock(new Error('offline'));
  unavailable(await collectPubMedEvidence(article, failed));
  assert.equal(failed.calls.length, 1);
});

test('default scheduler spaces concurrent calls across the module by at least 350ms', async () => {
  const times = [];
  const fetchImpl = async () => { times.push(performance.now()); return response(recordXml()); };
  await Promise.all(Array.from({ length: 4 }, () => collectPubMedEvidence(direct, { fetchImpl })));
  assert.equal(times.length, 4);
  // Sub-millisecond Promise continuation timing can differ from slot assignment.
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= 349, `${times[i] - times[i - 1]}ms`);
  assert.ok(times[3] - times[0] >= 1049);
});

test('parent scheduler grants each request start before fetch and failed grants have no receipt', async () => {
  const network = mock(response(searchXml()), response(recordXml()));
  let grants = 0;
  const fetchImpl = async (...args) => {
    assert.equal(grants, network.calls.length + 1);
    return network.fetchImpl(...args);
  };
  await collectPubMedEvidence(article, { ...network, fetchImpl, scheduleRequest: async () => { grants++; } });
  assert.equal(grants, 2);
  const failure = mock();
  const result = await collectPubMedEvidence(direct, { ...failure,
    scheduleRequest: async () => { throw new Error('private scheduler error'); } });
  unavailable(result);
  assert.deepEqual(result.attempts, []);
  assert.equal(failure.calls.length, 0);
  assert.ok(result.gaps.includes('scheduling_failed'));
  assert.ok(!JSON.stringify(result).includes('private'));
});

test('HTTP and redirect failures are bounded, have real receipts, and never follow Location', async () => {
  for (const status of [301, 302, 307, 429, 500]) {
    const network = mock(new Response('', { status, headers: { Location: 'https://untrusted.invalid' } }));
    const result = await collectPubMedEvidence(direct, network);
    unavailable(result);
    assert.equal(network.calls.length, 1);
    assert.equal(result.attempts[0].http_status, status);
    assert.equal(result.attempts[0].outcome, status < 400 ? 'redirect_refused' : 'http_error');
    assert.equal(result.attempts[0].content_hash, null);
  }
});

test('injected fetch cannot silently return a redirected response', async () => {
  const reply = response(recordXml());
  Object.defineProperty(reply, 'url', { value: 'https://untrusted.invalid/' });
  const result = await collectPubMedEvidence(direct, mock(reply));
  unavailable(result);
  assert.equal(result.attempts[0].outcome, 'redirect_refused');
});

test('byte limits reject declared and streamed oversized XML without affirmative evidence', async () => {
  const xml = recordXml();
  const cap = 100;
  for (const declared of [false, true]) {
    const reply = new Response(xml, { headers: declared ? { 'content-length': String(Buffer.byteLength(xml)) } : {} });
    const result = await collectPubMedEvidence(direct, { ...mock(reply), maxResponseBytes: cap });
    unavailable(result);
    const receipt = result.attempts[0];
    assert.equal(receipt.outcome, 'response_too_large');
    assert.equal(receipt.content_hash, null);
    assert.equal(receipt.bytes, declared ? 0 : Buffer.byteLength(xml));
    assert.equal(receipt.observed_content_hash, hash(declared ? '' : xml));
  }
});

test('mismatched Content-Length and text truncation cannot yield partial verified evidence', async () => {
  const xml = recordXml();
  const truncated = await collectPubMedEvidence(direct, mock(new Response(xml,
    { headers: { 'content-length': String(Buffer.byteLength(xml) + 1) } })));
  unavailable(truncated);
  assert.equal(truncated.attempts[0].outcome, 'truncated_response');
  assert.equal(truncated.attempts[0].observed_content_hash, hash(xml));
  assert.equal(truncated.attempts[0].content_hash, null);
  const capped = await collectPubMedEvidence(direct, { ...mock(response(xml)), maxTextChars: 100 });
  unavailable(capped);
  assert.equal(capped.attempts[0].outcome, 'source_text_limit_exceeded');
  assert.equal(capped.attempts[0].identity_checks[0].verified, true);
});

test('invalid UTF-8 has a response hash but no verified source', async () => {
  const result = await collectPubMedEvidence(direct, mock(new Response(Uint8Array.from([0xc3, 0x28]))));
  unavailable(result);
  assert.equal(result.attempts[0].outcome, 'parse_error');
  assert.equal(result.attempts[0].content_hash, hash(Uint8Array.from([0xc3, 0x28])));
});

test('timeout covers fetch even when injected fetch ignores abort', async () => {
  let signal;
  const network = mock((url, options) => { signal = options.signal; return new Promise(() => {}); });
  const result = await collectPubMedEvidence(direct, { ...network, timeoutMs: 15 });
  unavailable(result);
  assert.equal(result.attempts[0].outcome, 'timeout');
  assert.equal(result.attempts[0].bytes, 0);
  assert.equal(signal.aborted, true);
});

test('body timeout preserves partial observed hash and cancels reader without late receipt mutation', async () => {
  const bytes = new TextEncoder().encode('<PubmedArticleSet>');
  let cancelled = false;
  const reply = new Response(new ReadableStream({
    start(controller) { controller.enqueue(bytes); },
    cancel() { cancelled = true; },
  }));
  const result = await collectPubMedEvidence(direct, { ...mock(reply), timeoutMs: 15 });
  unavailable(result);
  const receipt = result.attempts[0];
  assert.equal(receipt.outcome, 'timeout');
  assert.equal(receipt.content_hash, null);
  assert.equal(receipt.bytes, bytes.length);
  assert.equal(receipt.observed_content_hash, hash(bytes));
  const snapshot = JSON.stringify(result);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(cancelled, true);
  assert.equal(JSON.stringify(result), snapshot);
});

test('late fetch completion is cancelled and cannot mutate timed-out receipts', async () => {
  let finish;
  let cancelled = false;
  const network = mock(() => new Promise(resolve => { finish = resolve; }));
  const result = await collectPubMedEvidence(direct, { ...network, timeoutMs: 15 });
  const snapshot = JSON.stringify(result);
  finish(new Response(new ReadableStream({ cancel() { cancelled = true; } })));
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(JSON.stringify(result), snapshot);
  assert.equal(cancelled, true);
});

test('network failure messages and URL credentials are not copied to output', async () => {
  const result = await collectPubMedEvidence({ ...direct, url: 'https://user:SECRET@doi.org/10.1234/choice' },
    mock(new Error('Bearer PRIVATE_TOKEN')));
  unavailable(result);
  assert.equal(result.attempts[0].outcome, 'network_error');
  assert.ok(!/SECRET|PRIVATE_TOKEN/.test(JSON.stringify(result)));
});

test('options and argument types reject invalid limits before any fetch', async () => {
  for (const bad of [null, [], 'article']) await assert.rejects(collectPubMedEvidence(bad, mock()), TypeError);
  for (const bad of [null, [], 'options']) await assert.rejects(collectPubMedEvidence(direct, bad), TypeError);
  for (const options of [
    { fetchImpl: null }, { scheduleRequest: null }, { scheduleRequest: 'bad' },
    { timeoutMs: 0 }, { timeoutMs: 60001 }, { timeoutMs: '15' }, { maxRequests: null },
    { maxResponseBytes: 0 }, { maxResponseBytes: 16777217 },
    { maxRequests: 0 }, { maxRequests: 3 }, { maxRequests: 1.5 },
    { maxTextChars: -1 }, { maxTextChars: 2000001 }, { maxRequests: NaN },
  ]) {
    const network = mock();
    await assert.rejects(collectPubMedEvidence(direct, { ...network, ...options }), TypeError);
    assert.equal(network.calls.length, 0);
  }
});
