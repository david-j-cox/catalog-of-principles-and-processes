import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { collectEvidence } from './sources.mjs';

const article = { id: 'fixture-article', title: 'Choice and responding',
  url: 'https://doi.org/10.1234/choice', abstract: 'Stored and unverified.' };
const metadata = { title: article.title, doi: '10.1234/choice', pmcid: 'PMC12345',
  abstractText: '<p>Verified abstract with <i>emphasis</i>.</p>', pubYear: '2020' };
const search = (records = [metadata]) => new Response(JSON.stringify({ resultList: { result: records } }),
  { headers: { 'content-type': 'application/json' } });
const xml = ({ title = article.title, doi = '10.1234/choice', pmcid = '12345', titleFootnotes = '', abstract = '<p>XML abstract.</p>', body = '<sec><title>Results</title><p>Responding <italic>increased</italic> during treatment.</p></sec>' } = {}) =>
  `<?xml version="1.0"?><article><front><article-meta><article-id pub-id-type="doi">${doi}</article-id><article-id pub-id-type="pmc">${pmcid}</article-id><title-group><article-title>${title}</article-title></title-group>${titleFootnotes}<abstract>${abstract}</abstract></article-meta></front><body>${body}</body><back><ref-list><ref>Unrelated reference text.</ref></ref-list></back></article>`;

function mocked(...responses) {
  const calls = [];
  return { calls, maxRequests: 2, fetchImpl: async (url, options) => {
    calls.push({ url, options });
    assert.equal(options.redirect, 'manual');
    assert.equal(options.credentials, 'omit');
    assert.ok(['https://www.ebi.ac.uk', 'https://eutils.ncbi.nlm.nih.gov'].includes(new URL(url).origin));
    assert.ok(responses.length, 'Unexpected extra request');
    const response = responses.shift();
    if (response instanceof Error) throw response;
    return typeof response === 'function' ? response(url, options) : response;
  } };
}

test('verified full text preserves inline order, actual identity, provenance and hashes', async () => {
  const network = mocked(search(), new Response(xml()));
  const snapshot = structuredClone(article);
  const result = await collectEvidence(article, network);
  assert.deepEqual(article, snapshot);
  assert.equal(result.evidence_basis, 'full_text');
  assert.equal(result.attempts.length, network.calls.length);
  assert.equal(result.attempts.length, 2);
  assert.deepEqual(result.attempts.map(attempt => attempt.outcome), ['identity_verified', 'full_text']);
  const source = result.sources.find(item => item.evidence_basis === 'full_text');
  assert.equal(source.identity.verified, true);
  assert.equal(source.identity.matched.doi, '10.1234/choice');
  assert.equal(source.identity.matched.pmcid, 'PMC12345');
  assert.equal(source.text, '[front/article-meta/abstract[1]/p[1]]\nXML abstract.\n\n[body/sec[1]/title[1]]\n## Results\n\n[body/sec[1]/p[1]]\nResponding increased during treatment.');
  assert.ok(!source.text.includes('Unrelated reference'));
  assert.equal(source.content_hash, createHash('sha256').update(source.text).digest('hex'));
  assert.match(source.source_id, /^[a-f0-9]{64}$/);
  assert.ok(Number.isFinite(Date.parse(source.retrieved_at)));
  assert.equal(source.url, network.calls[1].url);
  assert.equal(new URL(network.calls[0].url).searchParams.get('query'), 'DOI:"10.1234/choice"');
  assert.equal(new URL(network.calls[0].url).searchParams.get('resultType'), 'core');
});

test('DOI or title mismatch cannot become evidence or select a full-text route', async () => {
  for (const wrong of [{ ...metadata, title: 'Another article' }, { ...metadata, doi: '10.1234/wrong' }]) {
    const network = mocked(search([wrong]));
    const result = await collectEvidence(article, network);
    assert.equal(result.evidence_basis, 'stored_abstract');
    assert.equal(network.calls.length, 1);
    assert.ok(result.sources.every(source => source.identity.verified === false));
    assert.equal(result.attempts[0].identity_checks[0].verified, false);
    assert.ok(result.gaps.includes('identity_mismatch'));
    assert.ok(!result.sources.some(source => source.text.includes('Verified abstract')));
  }
});

test('XML identity is checked independently of verified search metadata', async () => {
  for (const wrong of [{ doi: '10.1234/wrong' }, { title: 'Wrong paper' }, { pmcid: '999' }]) {
    const result = await collectEvidence(article, mocked(search(), new Response(xml(wrong))));
    assert.equal(result.evidence_basis, 'verified_abstract');
    assert.equal(result.attempts[1].outcome, 'identity_mismatch');
    assert.ok(!result.sources.some(source => source.evidence_basis === 'full_text'));
  }
});

test('JATS title omits explicit footnote xrefs nested inside inline markup on both XML routes', async () => {
  const title = 'A Conjunctive Schedule of Reinforcement';
  const input = { ...article, title };
  const markedTitle = 'A Conjunctive Schedule of <italic>Reinforcement<xref ref-type="fn" rid="title-fn"><sup>1</sup></xref></italic>';
  for (const fallback of [false, true]) {
    const responses = fallback ? [notFound(), new Response(ncbiXml({ title: markedTitle }))]
      : [new Response(xml({ title: markedTitle }))];
    const result = await collectEvidence(input, { ...mocked(search([{ ...metadata, title }]), ...responses), maxRequests: 3 });
    assert.equal(result.evidence_basis, 'full_text');
    const source = result.sources.find(item => item.evidence_basis === 'full_text');
    assert.equal(source.identity.matched.title, title);
    assert.deepEqual(source.identity.checks, { title: true, doi: true, pmcid: true });
  }
});

test('JATS title preserves literal numbers, genuine superscripts, subtitles and non-footnote references in order', async () => {
  const fixtures = [
    ['Choice 1', 'Choice 1'],
    ['Choice 2: A follow-up study', 'Choice <sup>2</sup>: A <italic>follow-<bold>up</bold></italic> study'],
    ['Choice 3 and responding 4', 'Choice <xref ref-type="bibr" rid="r3"><sup>3</sup></xref> and responding <xref rid="fn4"><sup>4</sup></xref>'],
    ['Choice 5', 'Choice <xref ref-type="fig" rid="f5">5</xref>'],
    ['Prechoice and responding: Study 2', 'Pre<italic>choice<xref ref-type="fn" rid="fn1"><sup>1</sup></xref></italic> and <bold>responding</bold>: Study <sup>2</sup>'],
  ];
  for (const [title, markedTitle] of fixtures) {
    const result = await collectEvidence({ ...article, title },
      mocked(search([{ ...metadata, title }]), new Response(xml({ title: markedTitle }))));
    assert.equal(result.evidence_basis, 'full_text', markedTitle);
    assert.equal(result.sources.at(-1).identity.matched.title, title);
  }
});

test('JATS title footnote removal cannot hide numbered or substantive title mismatches', async () => {
  const title = 'A Conjunctive Schedule of Reinforcement';
  const footnote = '<xref ref-type="fn" rid="fn1"><sup>1</sup></xref>';
  for (const markedTitle of [
    `${title}1${footnote}`,
    `${title}<sup>2</sup>${footnote}`,
    `${title}<xref ref-type="bibr" rid="r2">2</xref>${footnote}`,
    `${title}<xref rid="fn2"><sup>2</sup></xref>${footnote}`,
    `A Conjunctive Schedule of <italic>Schedules${footnote}</italic>`,
    `${title}${footnote}: A different subtitle`,
    `${footnote}<bold>Different</bold> ${title}`,
  ]) {
    const result = await collectEvidence({ ...article, title },
      mocked(search([{ ...metadata, title }]), new Response(xml({ title: markedTitle }))));
    assert.equal(result.evidence_basis, 'verified_abstract', markedTitle);
    assert.equal(result.attempts[1].outcome, 'identity_mismatch');
    assert.deepEqual(result.attempts[1].identity_checks[0].checks, { title: false, doi: true, pmcid: true });
    assert.ok(!result.sources.some(source => source.evidence_basis === 'full_text'));
  }
});

test('JATS title footnotes cannot bypass DOI or PMCID mismatches', async () => {
  const title = `${article.title}<xref ref-type="fn" rid="fn1"><sup>1</sup></xref>`;
  for (const wrong of [{ doi: '10.1234/wrong' }, { pmcid: '99999' }]) {
    const result = await collectEvidence(article, mocked(search(), new Response(xml({ title, ...wrong }))));
    assert.equal(result.evidence_basis, 'verified_abstract');
    const identity = result.attempts[1].identity_checks[0];
    assert.equal(identity.checks.title, true);
    assert.equal(identity.checks[Object.keys(wrong)[0]], false);
    assert.equal(identity.verified, false);
    assert.equal(result.attempts[1].outcome, 'identity_mismatch');
  }
});

test('JATS title footnote metadata stays outside title and source prose is unchanged', async () => {
  const footnote = '<xref ref-type="fn" rid="fn1"><sup>1</sup></xref>';
  const options = {
    titleFootnotes: '<fn-group><fn id="fn1"><label>1</label><p>Title footnote metadata.</p></fn></fn-group>',
    abstract: `<p>Abstract${footnote} with <italic>real</italic> text.</p>`,
    body: `<sec><title>Results${footnote}</title><p>Responding${footnote} <italic>increased</italic> 2-fold.</p><fn id="body-fn"><p>Body footnote prose.</p></fn></sec>`,
  };
  const baseline = await collectEvidence(article, mocked(search(), new Response(xml(options))));
  const marked = await collectEvidence(article,
    mocked(search(), new Response(xml({ ...options, title: `${article.title}${footnote}` }))));
  assert.equal(marked.evidence_basis, 'full_text');
  const source = marked.sources.at(-1);
  assert.equal(source.identity.matched.title, article.title);
  assert.equal(source.text, '[front/article-meta/abstract[1]/p[1]]\nAbstract1 with real text.\n\n[body/sec[1]/title[1]]\n## Results1\n\n[body/sec[1]/p[1]]\nResponding1 increased 2-fold.\n\n[body/sec[1]/fn[1]/p[1]]\nBody footnote prose.');
  assert.equal(source.text, baseline.sources.at(-1).text);
  assert.equal(source.content_hash, baseline.sources.at(-1).content_hash);
  assert.notEqual(source.response_content_hash, baseline.sources.at(-1).response_content_hash);
});

test('missing DOI can verify title and PMCID from authoritative catalog URL', async () => {
  const input = { title: article.title, url: 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12345/' };
  const network = mocked(search([{ ...metadata, doi: undefined }]), new Response(xml({ doi: '' })));
  const result = await collectEvidence(input, network);
  assert.equal(result.evidence_basis, 'full_text');
  assert.ok(result.gaps.includes('missing_doi'));
  assert.equal(new URL(network.calls[0].url).searchParams.get('query'), 'PMCID:PMC12345');
  assert.equal(result.sources[0].identity.checks.pmcid, true);
});

test('unknown identifiers, legacy map hints, and foreign PMC URLs never produce requests', async () => {
  for (const input of [{ title: article.title }, { title: article.title, url: 'https://example.invalid/PMC12345/' }]) {
    const network = mocked();
    const result = await collectEvidence(input, { ...network, oldIndex: 0, fulltextMap: { 0: { pmcid: 'PMC12345' } } });
    assert.equal(result.evidence_basis, 'title_only');
    assert.equal(network.calls.length, 0);
    assert.deepEqual(result.attempts, []);
    assert.equal(result.sources[0].identity.verified, false);
    assert.equal(result.sources[0].retrieved_at, null);
  }
});

test('stored fallback is explicitly catalog-stored and never verified', async () => {
  const result = await collectEvidence(article, mocked(search([])));
  assert.equal(result.evidence_basis, 'stored_abstract');
  assert.equal(result.sources[0].origin, 'catalog_stored');
  assert.equal(result.sources[0].url, null);
  assert.equal(result.sources[0].identity.verified, false);
  assert.equal(result.sources[0].identity.reason, 'catalog_stored_abstract_unverified');
  assert.equal(result.sources[0].text, article.abstract);
  assert.equal((await collectEvidence({}, mocked())).evidence_basis, 'unavailable');
});

test('network errors never leak error messages or credentials', async () => {
  const result = await collectEvidence({ ...article, url: 'https://user:secret@doi.org/10.1234/choice' },
    mocked(new Error('Bearer SECRET_TOKEN; secret credentials')));
  assert.equal(result.attempts[0].outcome, 'network_error');
  assert.equal(result.evidence_basis, 'stored_abstract');
  assert.ok(!JSON.stringify(result).includes('secret'));
  assert.ok(!JSON.stringify(result).includes('SECRET_TOKEN'));
});

test('HTTP failures and redirects preserve verified abstract and do not follow routes', async () => {
  for (const status of [403, 404, 429, 503, 302]) {
    const network = mocked(search(), new Response('', { status, headers: { location: 'https://example.invalid/paywall' } }));
    const result = await collectEvidence(article, network);
    assert.equal(result.evidence_basis, 'verified_abstract');
    assert.equal(network.calls.length, 2);
    assert.equal(result.attempts[1].outcome, status === 302 ? 'redirect_refused' : 'http_error');
    assert.equal(result.attempts[1].http_status, status);
  }
});

test('malformed JSON, wrong JSON shape, malformed XML and entity declarations fail closed', async () => {
  for (const invalid of ['{bad json', '{}']) {
    const result = await collectEvidence(article, mocked(new Response(invalid)));
    assert.equal(result.attempts[0].outcome, 'parse_error');
    assert.equal(result.evidence_basis, 'stored_abstract');
  }
  for (const invalid of ['<article><body></article>', '<html><p>Login</p></html>',
    '<!DOCTYPE article [<!ENTITY x SYSTEM "file:///etc/passwd">]><article>&x;</article>']) {
    const result = await collectEvidence(article, mocked(search(), new Response(invalid)));
    assert.equal(result.attempts[1].outcome, 'parse_error');
    assert.equal(result.evidence_basis, 'verified_abstract');
  }
});

test('graphic-only body is not full text', async () => {
  const result = await collectEvidence(article, mocked(search(), new Response(xml({ body: '<graphic href="scan.pdf"/>' }))));
  assert.equal(result.evidence_basis, 'verified_abstract');
  assert.equal(result.attempts[1].outcome, 'no_body_text');
});

const imageAbstract = '<sec><title>Images</title>'
  + '<fig><label>Fig. 10.</label><graphic href="scan10.jpg"/></fig>'
  + '<fig><label>Fig. 11.</label><graphic href="scan11.jpg"/></fig>'
  + '<fig><label>Fig. 12.</label><graphic href="scan12.jpg"/></fig></sec>';

test('image-only abstract cannot establish an affirmative source tier on either XML route', async () => {
  for (const fallback of [false, true]) {
    for (const stored of ['', article.abstract]) {
      const options = { abstract: imageAbstract, body: '' };
      const responses = fallback ? [notFound(), new Response(ncbiXml(options))] : [new Response(xml(options))];
      const result = await collectEvidence({ ...article, abstract: stored }, {
        ...mocked(search([{ ...metadata, abstractText: '' }]), ...responses), maxRequests: fallback ? 3 : 2,
      });
      assert.equal(result.evidence_basis, stored ? 'stored_abstract' : 'title_only');
      assert.ok(result.sources.every(source => !source.identity.verified));
      assert.equal(result.attempts.at(-1).identity_checks[0].verified, true);
      assert.equal(result.attempts.at(-1).outcome, 'no_body_text');
      for (const gap of ['abstract_prose_unavailable', 'full_text_body_unavailable',
        'figure_images_not_extracted', 'graphic_content_not_extracted', 'verified_evidence_unavailable']) {
        assert.ok(result.gaps.includes(gap), gap);
      }
    }
  }
});

test('heading, figure caption and table metadata alone cannot establish either XML prose tier', async () => {
  const fixtures = [
    '<sec><title>Results</title><label>1</label></sec>',
    '<sec><title>Images</title><fig-group><fig><label>Fig. 1</label><caption><title>Responses</title>'
      + '<p>A detailed caption with <italic>inline text</italic>.</p><list><list-item><p>Caption list text.</p></list-item></list>'
      + '</caption><graphic href="f1.jpg"/></fig></fig-group></sec>',
    '<p><fig><caption><p>A caption nested inside an outer paragraph.</p></caption><graphic href="f1.jpg"/></fig></p>',
    '<table-wrap-group><table-wrap><label>Table 1</label><caption><p>Table caption.</p></caption>'
      + '<table><tr><td>Condition</td><td>3</td></tr></table><table-wrap-foot><p>Table note.</p></table-wrap-foot>'
      + '</table-wrap></table-wrap-group>',
    '<caption><p>A standalone caption.</p></caption>',
  ];
  for (const fragment of fixtures) {
    const result = await collectEvidence(article,
      mocked(search([{ ...metadata, abstractText: '' }]), new Response(xml({ abstract: fragment, body: fragment }))));
    assert.equal(result.evidence_basis, 'stored_abstract', fragment);
    assert.equal(result.attempts[1].outcome, 'no_body_text');
    assert.ok(result.sources.every(source => !source.identity.verified));
  }
});

test('structured search abstracts also require text outside headings and captions', async () => {
  for (const abstractText of [imageAbstract, '<title>Abstract</title>', '<caption><p>Caption only.</p></caption>']) {
    const result = await collectEvidence(article,
      mocked(search([{ ...metadata, abstractText, pmcid: undefined }])));
    assert.equal(result.evidence_basis, 'stored_abstract');
    assert.ok(result.sources.every(source => !source.identity.verified));
  }
});

test('caption-only body falls back to genuine XML abstract prose', async () => {
  const result = await collectEvidence(article, mocked(search([{ ...metadata, abstractText: '' }]),
    new Response(xml({ abstract: '<p>Yes.</p>', body: '<fig><caption><p>Caption only.</p></caption></fig>' }))));
  assert.equal(result.evidence_basis, 'verified_abstract');
  assert.equal(result.attempts[1].outcome, 'no_body_text');
  assert.equal(result.sources[0].text, '[front/article-meta/abstract[1]/p[1]]\nYes.');
});

test('short genuine abstracts, inline prose and meaningful lists qualify without a length or vocabulary threshold', async () => {
  for (const abstract of ['<p>Yes.</p>', '<p>Images.</p>', 'Yes.',
    '<sec><title>Results</title><p><italic>It</italic> worked.</p></sec>',
    '<list><list-item><label>1</label><p>Yes.</p></list-item></list>',
    '<list><list-item>Yes.</list-item></list>']) {
    const result = await collectEvidence(article,
      mocked(search([{ ...metadata, abstractText: '' }]), new Response(xml({ abstract, body: '' }))));
    assert.equal(result.evidence_basis, 'verified_abstract', abstract);
    assert.equal(result.sources.at(-1).identity.verified, true);
    assert.ok(!result.gaps.includes('abstract_prose_unavailable'));
    const searchResult = await collectEvidence(article,
      mocked(search([{ ...metadata, abstractText: abstract, pmcid: undefined }])));
    assert.equal(searchResult.evidence_basis, 'verified_abstract', abstract);
  }
});

test('real body prose qualifies without an abstract, including inline paragraphs and list text', async () => {
  for (const body of ['<p>Yes.</p>', '<p><italic>It</italic> worked.</p>',
    '<list><list-item><label>1</label>Yes.</list-item></list>']) {
    const document = xml({ body }).replace('<abstract><p>XML abstract.</p></abstract>', '');
    const result = await collectEvidence(article,
      mocked(search([{ ...metadata, abstractText: '' }]), new Response(document)));
    assert.equal(result.evidence_basis, 'full_text', body);
    assert.equal(result.sources.length, 1);
    assert.ok(!result.sources[0].text.includes('front/article-meta/abstract'));
    assert.ok(result.gaps.includes('abstract_prose_unavailable'));
  }
});

test('mixed body and abstract retain prose, figure captions, table text and extraction gaps', async () => {
  const figures = '<fig id="f1"><label>Fig. 1</label><caption><p>Caption text.</p></caption><graphic href="f1.jpg"/></fig>';
  const tables = '<table-wrap><caption><p>Table caption.</p></caption><table><tr><td>Value</td><td>3</td></tr></table></table-wrap>';
  const abstract = `<title>Abstract</title><p>Yes.</p>${figures}`;
  const body = `<sec><title>Results</title>${figures}<p>It <italic>worked</italic>.</p>${tables}<p>Still works.</p></sec>`;
  const result = await collectEvidence(article,
    mocked(search([{ ...metadata, abstractText: '' }]), new Response(xml({ abstract, body }))));
  assert.equal(result.evidence_basis, 'full_text');
  const source = result.sources[0];
  for (const text of ['## Abstract', 'Yes.', '## Results', 'Fig. 1', 'Caption text.', 'It worked.',
    'Table caption.', 'Value | 3', 'Still works.']) assert.ok(source.text.includes(text), text);
  assert.equal(source.text.match(/Caption text\./g).length, 2);
  for (const gap of ['figure_images_not_extracted', 'graphic_content_not_extracted', 'table_layout_not_preserved']) {
    assert.ok(source.extraction_gaps.includes(gap), gap);
    assert.ok(result.gaps.includes(gap), gap);
  }
});

test('response bound works with declared sizes and streamed bytes', async () => {
  for (const response of [new Response('x', { headers: { 'content-length': '5000' } }), new Response('x'.repeat(1001))]) {
    const result = await collectEvidence(article, { ...mocked(response), maxResponseBytes: 1000 });
    assert.equal(result.attempts[0].outcome, 'response_too_large');
    assert.equal(result.evidence_basis, 'stored_abstract');
  }
});

test('timeout covers both stalled fetch and stalled body with abort', async () => {
  const waiting = mocked(() => new Promise(() => {}));
  const fetchResult = await collectEvidence(article, { ...waiting, timeoutMs: 10 });
  assert.equal(fetchResult.attempts[0].outcome, 'timeout');
  assert.equal(waiting.calls[0].options.signal.aborted, true);
  let cancelled = false;
  const response = new Response(new ReadableStream({ cancel() { cancelled = true; } }));
  const bodyResult = await collectEvidence(article, { ...mocked(response), timeoutMs: 10 });
  assert.equal(bodyResult.attempts[0].outcome, 'timeout');
  assert.equal(cancelled, true);
});

test('request and text limits are explicit, deterministic, and do not inflate attempt history', async () => {
  const network = mocked(search());
  const result = await collectEvidence(article, { ...network, maxRequests: 1, maxTextChars: 8 });
  assert.equal(network.calls.length, 1);
  assert.equal(result.attempts.length, 1);
  assert.equal(result.evidence_basis, 'verified_abstract');
  assert.ok(result.gaps.includes('request_limit_reached'));
  assert.ok(result.gaps.includes('source_text_truncated'));
  assert.equal(result.sources[0].text.length, 8);
  assert.equal(result.sources[0].truncated, true);
  await assert.rejects(collectEvidence(article, { timeoutMs: 0 }), /Invalid timeoutMs/);
});

test('catalog identifier conflicts cannot select a route', async () => {
  const result = await collectEvidence({ ...article, doi: '10.1234/other' }, mocked());
  assert.equal(result.attempts.length, 0);
  assert.ok(result.gaps.includes('conflicting_catalog_identifiers'));
});

const ncbiXml = options => `<pmc-articleset>${xml(options).replace('<?xml version="1.0"?>', '')}</pmc-articleset>`;
const notFound = () => new Response('', { status: 404 });

test('NCBI EFetch fallback independently verifies wrapped JATS and records its own provenance', async () => {
  const network = mocked(search(), notFound(), new Response(ncbiXml()));
  const result = await collectEvidence(article, { ...network, maxRequests: 3 });
  assert.equal(result.evidence_basis, 'full_text');
  assert.equal(result.attempts.length, 3);
  const attempt = result.attempts[2];
  const source = result.sources.find(item => item.evidence_basis === 'full_text');
  assert.equal(attempt.route, 'ncbi_eutils_pmc_efetch');
  assert.equal(attempt.outcome, 'full_text');
  assert.equal(source.origin, 'ncbi_eutils');
  assert.equal(source.url, network.calls[2].url);
  assert.equal(source.response_content_hash, attempt.content_hash);
  assert.equal(source.retrieved_at, attempt.retrieved_at);
  assert.equal(source.identity.verified, true);
  assert.deepEqual(source.identity.checks, { title: true, doi: true, pmcid: true });
  const url = new URL(source.url);
  assert.equal(url.pathname, '/entrez/eutils/efetch.fcgi');
  assert.equal(url.searchParams.get('db'), 'pmc');
  assert.equal(url.searchParams.get('id'), '12345');
  assert.equal(url.searchParams.get('retmode'), 'xml');
  assert.equal(network.calls[2].options.headers.Accept, 'application/xml');
  assert.ok(result.gaps.includes('europe_pmc_full_text_xml:http_error'));
});

test('NCBI cannot supply evidence with wrong title, DOI, missing PMCID, or wrong PMCID', async () => {
  for (const change of [{ title: 'Another title' }, { doi: '10.1234/wrong' }, { pmcid: '' }, { pmcid: '99999' }]) {
    const network = mocked(search(), notFound(), new Response(ncbiXml(change)));
    const result = await collectEvidence(article, { ...network, maxRequests: 3 });
    assert.equal(result.evidence_basis, 'verified_abstract');
    assert.equal(result.attempts[2].outcome, 'identity_mismatch');
    assert.ok(result.sources.every(source => source.origin !== 'ncbi_eutils'));
  }
});

test('NCBI verifies title and PMCID when DOI is unavailable', async () => {
  const network = mocked(search([{ ...metadata, doi: undefined }]), notFound(), new Response(ncbiXml({ doi: '' })));
  const result = await collectEvidence({ title: article.title, pmcid: 'PMC12345' }, { ...network, maxRequests: 3 });
  assert.equal(result.evidence_basis, 'full_text');
  assert.deepEqual(result.sources.at(-1).identity.checks, { title: true, doi: null, pmcid: true });
});

test('XML text retains paragraph boundaries, headings, ids, figure captions and table rows', async () => {
  const body = '<sec id="s1"><title>Methods</title><p id="p1">First <italic>paragraph</italic>.</p><p id="p2">Second paragraph.</p>'
    + '<fig id="f1"><label>Figure 1</label><caption><p>A figure caption.</p></caption><graphic href="f1.jpg"/></fig>'
    + '<table-wrap id="t1"><label>Table 1</label><table><tr><th>Condition</th><th>Rate</th></tr><tr><td>Baseline</td><td>3</td></tr></table></table-wrap>'
    + '<table-wrap id="t2"><graphic href="t2.jpg"/></table-wrap>'
    + '<p>See <xref ref-type="fig" rid="missing-figure">Figure 2</xref> and <xref ref-type="table" rid="missing-table">Table 3</xref>.</p></sec>';
  const result = await collectEvidence(article, mocked(search(), new Response(xml({ body }))));
  const source = result.sources.find(item => item.evidence_basis === 'full_text');
  assert.ok(source.text.includes('[body/sec[1]/title[1]]\n## Methods'));
  assert.ok(source.text.includes('[body/sec[1]/p[1] id=p1]\nFirst paragraph.\n\n[body/sec[1]/p[2] id=p2]\nSecond paragraph.'));
  assert.ok(source.text.includes('A figure caption.'));
  assert.ok(source.text.includes('Condition | Rate'));
  assert.ok(source.text.includes('Baseline | 3'));
  for (const gap of ['figure_images_not_extracted', 'graphic_content_not_extracted', 'table_layout_not_preserved',
    'table_data_not_extracted', 'referenced_figure_not_extracted', 'referenced_table_not_extracted']) {
    assert.ok(source.extraction_gaps.includes(gap), gap);
    assert.ok(result.gaps.includes(gap), gap);
  }
});

test('NCBI service errors, blocked HTTP, multiple articles, and non-XML responses are explicit gaps', async () => {
  const failures = [
    [new Response('<pmc-articleset><error>Content unavailable</error></pmc-articleset>'), 'service_error'],
    [new Response('<ERROR>Rate limit exceeded</ERROR>'), 'service_error'],
    [new Response('Forbidden', { status: 403 }), 'http_error'],
    [new Response('<html><p>Access denied</p></html>'), 'parse_error'],
    [new Response(`<pmc-articleset>${xml().replace('<?xml version="1.0"?>', '').repeat(2)}</pmc-articleset>`), 'ambiguous_article_response'],
  ];
  for (const [response, outcome] of failures) {
    const result = await collectEvidence(article, { ...mocked(search(), notFound(), response), maxRequests: 3 });
    assert.equal(result.evidence_basis, 'verified_abstract');
    assert.equal(result.attempts[2].outcome, outcome);
    assert.ok(result.gaps.includes(`ncbi_eutils_pmc_efetch:${outcome}`));
  }
});

test('NCBI fallback obeys timeout, response-size bound, and the six-request ceiling', async () => {
  const timeout = await collectEvidence(article, { ...mocked(search(), notFound(), () => new Promise(() => {})),
    maxRequests: 3, timeoutMs: 10 });
  assert.equal(timeout.attempts[2].outcome, 'timeout');
  const oversized = await collectEvidence(article, { ...mocked(search(), notFound(), new Response('x'.repeat(1001))),
    maxRequests: 3, maxResponseBytes: 1000 });
  assert.equal(oversized.attempts[2].outcome, 'response_too_large');
  const candidates = ['PMC1', 'PMC2', 'PMC3'].map(pmcid => ({ ...metadata, pmcid }));
  const network = mocked(search(candidates), notFound(), notFound(), notFound(), notFound(), notFound());
  const result = await collectEvidence(article, { ...network, maxRequests: 6 });
  assert.equal(network.calls.length, 6);
  assert.equal(result.attempts.length, 6);
  assert.ok(result.gaps.includes('request_limit_reached'));
  await assert.rejects(collectEvidence(article, { maxRequests: 7 }), /Invalid maxRequests/);
});

test('NCBI starts are spaced across concurrent collectors in the same process', async () => {
  const starts = [];
  const run = () => collectEvidence(article, { ...mocked(search(), notFound(), () => {
    starts.push(performance.now());
    return new Response(ncbiXml());
  }), maxRequests: 3 });
  await Promise.all([run(), run(), run()]);
  assert.equal(starts.length, 3);
  for (let index = 1; index < starts.length; index++) assert.ok(starts[index] - starts[index - 1] >= 349,
    `NCBI requests started only ${starts[index] - starts[index - 1]}ms apart`);
});

test('optional NCBI smoke: one live EFetch GET, fixture discovery and Europe PMC 404',
  { skip: process.env.CORPUS_SOURCES_NCBI_SMOKE !== '1' }, async t => {
    const fixture = { title: 'Europe PMC: a full-text literature database for the life sciences and platform for innovation',
      doi: '10.1093/nar/gku1061', pmcid: 'PMC4383902' };
    let liveRequests = 0;
    // Discovery identity is the same fixture already checked by the Europe PMC
    // network smoke. Only EFetch is live here so this smoke always tests fallback.
    const result = await collectEvidence(fixture, { maxRequests: 3, timeoutMs: 15000,
      fetchImpl: (url, options) => {
        if (new URL(url).pathname.endsWith('/search')) return search([fixture]);
        if (new URL(url).pathname.endsWith('/fullTextXML')) return notFound();
        assert.equal(new URL(url).origin, 'https://eutils.ncbi.nlm.nih.gov');
        liveRequests++;
        return fetch(url, options);
      } });
    assert.equal(liveRequests, 1);
    const attempt = result.attempts.at(-1);
    t.diagnostic(JSON.stringify({ live_requests: liveRequests, route: attempt.route, url: attempt.url,
      outcome: attempt.outcome, http_status: attempt.http_status, bytes: attempt.bytes,
      evidence_basis: result.evidence_basis, identity_checks: attempt.identity_checks, gaps: result.gaps }));
    if (['http_error', 'service_error', 'network_error', 'timeout', 'redirect_refused'].includes(attempt.outcome)) {
      t.skip(`Live EFetch unavailable: ncbi_eutils_pmc_efetch:${attempt.outcome}, HTTP ${attempt.http_status}`);
      return;
    }
    assert.equal(result.evidence_basis, 'full_text');
    assert.ok(result.sources.some(source => source.origin === 'ncbi_eutils' && source.identity.verified));
  });

test('optional Europe PMC smoke test: invoke with CORPUS_SOURCES_NETWORK_SMOKE=1',
  { skip: process.env.CORPUS_SOURCES_NETWORK_SMOKE !== '1' }, async () => {
    const result = await collectEvidence({ title: 'Europe PMC: a full-text literature database for the life sciences and platform for innovation',
      doi: '10.1093/nar/gku1061', pmcid: 'PMC4383902' }, { timeoutMs: 15000, maxRequests: 2 });
    assert.ok(['full_text', 'verified_abstract'].includes(result.evidence_basis), JSON.stringify(result.gaps));
    assert.ok(result.sources.some(source => source.identity.verified));
  });
