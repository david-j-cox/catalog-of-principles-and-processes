import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {acquire} from './acquire.mjs';

async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'catalog-acquire-test-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 await fs.mkdir(path.join(root,'evidence'));
 const articles=[{id:'one',title:'Choice and responding',doi:'10.1234/choice',pmid:'12345',abstract:'Stored unverified wrong text',excluded:'review'}];
 await fs.writeFile(path.join(root,'data.json'),JSON.stringify(articles));
 await fs.writeFile(path.join(root,'evidence/index.json'),JSON.stringify({one:{tier:'stored_abstract',source:'catalog',text:'old.txt'}}));
 return root;
}
function xml({title='Choice and responding',doi='10.1234/choice',abstract='Responding increased during treatment.'}={}){
 return `<?xml version="1.0"?><PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>12345</PMID><Article><ArticleTitle>${title}</ArticleTitle>${abstract===null?'':`<Abstract><AbstractText>${abstract}</AbstractText></Abstract>`}</Article></MedlineCitation><PubmedData><ArticleIdList><ArticleId IdType="pubmed">12345</ArticleId><ArticleId IdType="doi">${doi}</ArticleId></ArticleIdList></PubmedData></PubmedArticle></PubmedArticleSet>`;
}
const fetchXml=(opts)=>async()=>new Response(xml(opts),{headers:{'content-type':'application/xml'}});

test('default dry-run has no network or filesystem mutations and includes reviewed article kinds',async t=>{
 const root=await fixture(t),before=await fs.readFile(path.join(root,'evidence/index.json'),'utf8');
 let calls=0;const result=await acquire({root,fetchImpl:async()=>{calls++;throw Error('unexpected');}});
 assert.equal(result.selected.length,1);assert.equal(calls,0);
 assert.equal(await fs.readFile(path.join(root,'evidence/index.json'),'utf8'),before);
 await assert.rejects(fs.stat(path.join(root,'evidence/dual-review')),{code:'ENOENT'});
});

test('primary abstract replaces pointer without concatenating catalog prose; raw immutable receipts retained',async t=>{
 const root=await fixture(t),original=await fs.readFile(path.join(root,'data.json'),'utf8');
 const result=await acquire({root,execute:true,fetchImpl:fetchXml()});
 assert.equal(result.upgraded,1);
 const index=JSON.parse(await fs.readFile(path.join(root,'evidence/index.json'),'utf8'));
 const text=await fs.readFile(path.join(root,index.one.text),'utf8');
 assert.match(text,/Responding increased/);assert.doesNotMatch(text,/Stored unverified wrong/);
 const receipt=JSON.parse(await fs.readFile(path.join(root,result.results[0].receipt),'utf8'));
 assert.equal(receipt.previous_index_entry.source,'catalog');assert.equal(receipt.captures[0].complete,true);
 assert.match(await fs.readFile(path.join(root,receipt.captures[0].path),'utf8'),/PubmedArticleSet/);
 assert.equal(await fs.readFile(path.join(root,'data.json'),'utf8'),original);
 const next=await acquire({root});assert.equal(next.selected.length,0);
});

for(const [name,fetchImpl] of [['title mismatch',fetchXml({title:'Different article'})],['DOI mismatch',fetchXml({doi:'10.1234/other'})],['no abstract',fetchXml({abstract:null})],['network failure',async()=>{throw Error('offline');}]]){
 test(`${name} preserves old evidence and remains retryable`,async t=>{
  const root=await fixture(t),before=await fs.readFile(path.join(root,'evidence/index.json'),'utf8');
  const result=await acquire({root,execute:true,fetchImpl});assert.equal(result.upgraded,0);
  assert.equal(await fs.readFile(path.join(root,'evidence/index.json'),'utf8'),before);
  assert.equal((await acquire({root})).selected.length,1);
  const receipt=JSON.parse(await fs.readFile(path.join(root,result.results[0].receipt),'utf8'));assert.equal(receipt.promotion_prepared,false);
 });
}

test('identifier conflicts prevent dispatch; duplicates and front matter excluded',async t=>{
 const root=await fixture(t),file=path.join(root,'data.json');
 const articles=JSON.parse(await fs.readFile(file,'utf8'));
 articles.push({...articles[0],id:'duplicate',excluded:'duplicate'},{...articles[0],id:'front',excluded:'front-matter'});
 await fs.writeFile(file,JSON.stringify(articles));
 await fs.writeFile(path.join(root,'evidence/ids.json'),JSON.stringify({one:{doi:'10.1234/conflict'}}));
 assert.deepEqual((await acquire({root})).selected,[]);
});

test('legacy numeric metadata PMID is eligible and dispatched without rewriting stored metadata',async t=>{
 const root=await fixture(t),file=path.join(root,'evidence/ids.json');
 const original=JSON.stringify({one:{pmid:12345}});await fs.writeFile(file,original);
 assert.equal((await acquire({root})).selected[0].pmid,'12345');
 const result=await acquire({root,execute:true,fetchImpl:fetchXml()});assert.equal(result.upgraded,1);
 assert.equal(await fs.readFile(file,'utf8'),original);
 const receipt=JSON.parse(await fs.readFile(path.join(root,result.results[0].receipt),'utf8'));
 assert.equal(receipt.requested_identity.pmid,'12345');
 assert.match(receipt.captures[0].url,/id=12345/);
});

test('existing lock prevents simultaneous acquisition',async t=>{
 const root=await fixture(t);
 await fs.mkdir(path.join(root,'evidence/dual-review/sources/acquisition.lock'),{recursive:true});
 await assert.rejects(acquire({root,execute:true,fetchImpl:fetchXml()}),{code:'EEXIST'});
});

test('optional Crossref uses DOI-only candidates and provider-specific immutable JSON provenance',async t=>{
 const root=await fixture(t),source=JSON.stringify({status:'ok','message-type':'work',message:{DOI:'10.1234/choice',title:['Choice and responding'],abstract:'<jats:abstract><jats:p>Complete primary abstract.</jats:p></jats:abstract>'}});
 const result=await acquire({root,provider:'crossref',execute:true,fetchImpl:async()=>new Response(source)});
 assert.equal(result.provider,'crossref');assert.equal(result.max_requests,1);assert.equal(result.upgraded,1);
 const index=JSON.parse(await fs.readFile(path.join(root,'evidence/index.json'),'utf8'));
 assert.equal(index.one.source,'crossref');assert.equal(index.one.identity,'doi+title');
 assert.equal(index.one.source_url,'https://api.crossref.org/works/10.1234%2Fchoice');
 const receipt=JSON.parse(await fs.readFile(path.join(root,result.results[0].receipt),'utf8'));
 assert.equal(receipt.provider,'crossref');assert.match(receipt.captures[0].path,/-response-1\.json$/);
 assert.equal(await fs.readFile(path.join(root,receipt.captures[0].path),'utf8'),source);
 assert.equal(receipt.captures[0].complete,true);
 assert.equal(await fs.readFile(path.join(root,index.one.text),'utf8'),'[Crossref/message/abstract]\nComplete primary abstract.');
 // Raw JSON bodies are not execution receipts, even when they are malformed.
 await fs.writeFile(path.join(root,'evidence/dual-review/sources/test-response-1.json'),'{broken');
 assert.equal((await acquire({root})).selected.length,0);
});

test('Crossref failures preserve evidence and retry ordering is independent of old PubMed attempts',async t=>{
 const root=await fixture(t),file=path.join(root,'data.json'),articles=JSON.parse(await fs.readFile(file,'utf8'));
 articles.push({...articles[0],id:'two'},{id:'pmid-only',title:'PMID lead',pmid:'456'});
 await fs.writeFile(file,JSON.stringify(articles));
 const dir=path.join(root,'evidence/dual-review/sources');await fs.mkdir(dir,{recursive:true});
 await fs.writeFile(path.join(dir,'old-pubmed.json'),JSON.stringify({uuid:'one',finished_at:'2026-01-01T00:00:00Z'}));
 assert.equal((await acquire({root,limit:1})).selected[0].uuid,'pmid-only');
 const dry=await acquire({root,provider:'crossref',limit:1});assert.equal(dry.selected[0].uuid,'one');
 const before=await fs.readFile(path.join(root,'evidence/index.json'),'utf8');
 const result=await acquire({root,provider:'crossref',limit:1,execute:true,fetchImpl:async()=>new Response('{malformed')});
 assert.equal(result.upgraded,0);assert.equal(await fs.readFile(path.join(root,'evidence/index.json'),'utf8'),before);
 const next=await acquire({root,provider:'crossref'});assert.deepEqual(next.selected.map(r=>r.uuid),['two','one']);
 assert.equal((await acquire({root})).provider,'pubmed');
});

function pmcXml({body='<p>Complete body paragraph.</p>',ids=''}={}){
 return `<pmc-articleset><article><front><article-meta><article-id pub-id-type="doi">10.1234/choice</article-id><article-id pub-id-type="pmid">12345</article-id><article-id pub-id-type="pmc">54321</article-id>${ids}<title-group><article-title>Choice and responding</article-title></title-group><abstract><p>Primary abstract.</p></abstract></article-meta></front><body>${body}</body></article></pmc-articleset>`;
}

for(const [body,tier]of [['<p>Complete body paragraph.</p>','full_text'],['<fig><graphic href="scan.jpg"/></fig>','verified_abstract']]){
 test(`optional PMC promotes ${tier} with exact XML provenance and original previous pointer`,async t=>{
  const root=await fixture(t);await fs.writeFile(path.join(root,'evidence/ids.json'),JSON.stringify({one:{pmcid:'PMC54321'}}));
  const source=pmcXml({body}),result=await acquire({root,provider:'pmc',execute:true,fetchImpl:async()=>new Response(source)});
  assert.equal(result.upgraded,1);assert.equal(result.max_requests,1);assert.equal(result.selected[0].pmcid,'PMC54321');
  const index=JSON.parse(await fs.readFile(path.join(root,'evidence/index.json'),'utf8')),entry=index.one;
  assert.equal(entry.tier,tier);assert.equal(entry.source,'pmc');assert.equal(entry.identity,'pmcid+title+all_supplied_identifiers');
  const receipt=JSON.parse(await fs.readFile(path.join(root,result.results[0].receipt),'utf8'));
  assert.equal(receipt.previous_index_entry.source,'catalog');assert.equal(receipt.provider,'pmc');
  assert.match(receipt.captures[0].path,/-response-1\.xml$/);assert.equal(receipt.captures[0].complete,true);
  assert.equal(await fs.readFile(path.join(root,receipt.captures[0].path),'utf8'),source);
  const text=await fs.readFile(path.join(root,entry.text),'utf8');assert.match(text,/PMC extraction coverage/);assert.doesNotMatch(text,/Stored unverified/);
  assert.equal((await acquire({root,provider:'pmc'})).selected.length,0);
 });
}

test('PMC chooses only known PMCID source-limited records and leaves existing verified sources untouched',async t=>{
 const root=await fixture(t),file=path.join(root,'data.json'),articles=JSON.parse(await fs.readFile(file,'utf8'));
 articles.push({...articles[0],id:'verified'},{...articles[0],id:'pmcid-only',doi:undefined,pmid:undefined,url:'https://pmc.ncbi.nlm.nih.gov/articles/PMC99999/'});
 await fs.writeFile(file,JSON.stringify(articles));
 await fs.writeFile(path.join(root,'verified.txt'),'Pinned legacy verified source');
 await fs.writeFile(path.join(root,'evidence/index.json'),JSON.stringify({one:{tier:'stored_abstract'},verified:{tier:'verified_abstract',source:'pubmed',text:'verified.txt',sha256:hash('Pinned legacy verified source')}}));
 await fs.writeFile(path.join(root,'evidence/ids.json'),JSON.stringify({verified:{pmcid:'PMC54321'}}));
 const result=await acquire({root,provider:'pmc'});assert.deepEqual(result.selected.map(r=>r.uuid),['pmcid-only']);assert.equal(result.max_requests,1);
});

test('PMC identity conflicts preserve evidence, remain retryable, and share the existing acquisition lock',async t=>{
 const root=await fixture(t);await fs.writeFile(path.join(root,'evidence/ids.json'),JSON.stringify({one:{pmcid:'PMC54321'}}));
 const before=await fs.readFile(path.join(root,'evidence/index.json'),'utf8');
 const result=await acquire({root,provider:'pmc',execute:true,fetchImpl:async()=>new Response(pmcXml({ids:'<article-id pub-id-type="pmc">99999</article-id>'}))});
 assert.equal(result.upgraded,0);assert.equal(await fs.readFile(path.join(root,'evidence/index.json'),'utf8'),before);
 const receipt=JSON.parse(await fs.readFile(path.join(root,result.results[0].receipt),'utf8'));
 assert.equal(receipt.evidence.attempts[0].identity_checks[0].matched.conflicting_identifiers,true);
 assert.equal((await acquire({root,provider:'pmc'})).selected.length,1);
 await fs.mkdir(path.join(root,'evidence/dual-review/sources/acquisition.lock'));
 await assert.rejects(acquire({root,provider:'pmc',execute:true,fetchImpl:async()=>{throw Error('must not fetch');}}),{code:'EEXIST'});
});

const hash=value=>createHash('sha256').update(value).digest('hex');
async function localFixture(t){
 const root=await fixture(t),inventory=path.join(root,'inventory.json'),inspections=path.join(root,'inspections.json');
 await fs.writeFile(inventory,JSON.stringify({root:'/authorized/private-pdfs',entries:[{sha256:'a'.repeat(64),paths:['original.pdf'],candidates:[{id:'one'}]}]}));
 await fs.writeFile(inspections,JSON.stringify([{uuid:'one',evidence_tier:'ocr_text',extraction_method:'publisher_pdf_ocr_layer',ocr_errors_observed:true}]));
 return{root,inventory,inspections,provider:'localpdf'};
}
function localEvidence({failed=false}={}){
 const original='Unchanged re5ponse OCR error.\nLast original line.\f',xmp=failed?'<malformed':'<publisher-xmp/>',text=`[Local publisher PDF extraction coverage]\nocr_text; publisher_ocr_errors_observed\n[page1]\n${original}`;
 const inspection={uuid:'one',evidence_tier:'ocr_text',extraction_method:'publisher_pdf_ocr_layer',ocr_errors_observed:true,inspected_pages:[1],inspector_id:'actual-inspector',method:'Read every original page.'};
 return{schema_version:1,evidence_basis:failed?'unavailable':'ocr_text',sources:failed?[]:[{evidence_basis:'ocr_text',origin:'user_supplied_local_pdf',extraction_method:'publisher_pdf_ocr_layer',url:'https://doi.org/10.1234/choice',text,content_hash:hash(text),identity:{verified:true},truncated:false}],
  attempts:[{pdf_input:{root:'/authorized/private-pdfs',relative_path:'original.pdf',sha256:'a'.repeat(64),after_sha256:'a'.repeat(64),bytes:100},publisher_metadata:{raw_xml:xmp,metadata_sha256:hash(xmp)},extraction:{text:original,text_sha256:hash(original),extraction_scope:'all_pdf_pages_text_layer',pages:[{page:1,text:original.slice(0,-1)}]},body_inspection:inspection,outcome:failed?'metadata_failure':'ocr_text'}],gaps:failed?['metadata_failure']:['publisher_ocr_errors_observed']};
}

test('localpdf requires explicit private inventory/inspection paths and defaults to read-only validated preflight',async t=>{
 const opts=await localFixture(t),before=await fs.readFile(path.join(opts.root,'evidence/index.json'),'utf8');
 await assert.rejects(acquire({root:opts.root,provider:'localpdf'}),/explicit --inventory and --inspections/);
 let calls=0;
 const plan=await acquire({...opts,collector:async(article,options)=>{calls++;assert.equal(options.inventory.root,'/authorized/private-pdfs');assert.equal(options.catalogRecord.id,'one');return localEvidence();},fetchImpl:async()=>{throw Error('must not use network');}});
 assert.equal(calls,1);assert.equal(plan.max_requests,0);assert.equal(plan.execute,false);assert.equal(plan.local_preflight.eligible,1);assert.equal(plan.local_preflight.results[0].evidence_tier,'ocr_text');
 assert.equal(await fs.readFile(path.join(opts.root,'evidence/index.json'),'utf8'),before);
 await assert.rejects(fs.stat(path.join(opts.root,'evidence/dual-review')),{code:'ENOENT'});
});

test('localpdf pilot promotion preserves exact OCR/XMP/inspection/input artifacts and old source pointer privately',async t=>{
 const opts=await localFixture(t),evidence=localEvidence(),inventoryBytes=await fs.readFile(opts.inventory);
 const dir=path.join(opts.root,'evidence/dual-review/sources');await fs.mkdir(dir,{recursive:true});
 const primaryFile=path.join(dir,'original-primary.json'),primaryBytes=JSON.stringify({provider:'pmc',uuid:'one',finished_at:'2026-11-14T18:00:00Z',captures:[]});await fs.writeFile(primaryFile,primaryBytes);
 const result=await acquire({...opts,execute:true,collector:async()=>evidence,fetchImpl:async()=>{throw Error('must not use network');}});
 assert.equal(result.upgraded,1);assert.equal(result.max_requests,0);
 const entry=JSON.parse(await fs.readFile(path.join(opts.root,'evidence/index.json'),'utf8')).one;
 assert.equal(entry.tier,'ocr_text');assert.equal(entry.source,'localpdf');assert.equal(entry.extraction_method,'publisher_pdf_ocr_layer');
 assert.deepEqual(entry.redistribution,{allowed:false,license:null});assert.equal(await fs.readFile(path.join(opts.root,entry.text),'utf8'),evidence.sources[0].text);
 const receipt=JSON.parse(await fs.readFile(path.join(opts.root,result.results[0].receipt),'utf8'));
 assert.equal(receipt.previous_index_entry.source,'catalog');assert.equal(receipt.promotion_prepared,true);assert.deepEqual(receipt.captures,[]);
 for(const artifact of receipt.local_artifacts){const file=path.join(opts.root,artifact.path),bytes=await fs.readFile(file);assert.equal(hash(bytes),artifact.sha256);assert.equal((await fs.stat(file)).mode&0o777,0o600);}
 const find=kind=>receipt.local_artifacts.find(a=>a.kind===kind);
 assert.deepEqual(await fs.readFile(path.join(opts.root,find('inventory').path)),inventoryBytes);
 assert.equal(await fs.readFile(path.join(opts.root,find('publisher_xmp').path),'utf8'),evidence.attempts[0].publisher_metadata.raw_xml);
 assert.equal(await fs.readFile(path.join(opts.root,find('complete_original_text_layer').path),'utf8'),evidence.attempts[0].extraction.text);
 assert.deepEqual(JSON.parse(await fs.readFile(path.join(opts.root,find('body_inspection').path),'utf8')),evidence.attempts[0].body_inspection);
 const primary=JSON.parse(await fs.readFile(path.join(opts.root,find('primary_receipt_reference').path),'utf8'));assert.equal(primary.sha256,hash(primaryBytes));assert.equal(await fs.readFile(primaryFile,'utf8'),primaryBytes);
 assert.equal((await acquire({...opts,collector:async()=>{throw Error('verified source must be skipped');}})).selected.length,0);
});

test('localpdf rechecks rolling catalog identity before promotion and retains the failed bound attempt',async t=>{
 const opts=await localFixture(t),before=await fs.readFile(path.join(opts.root,'evidence/index.json'),'utf8');
 await assert.rejects(acquire({...opts,execute:true,collector:async()=>{const file=path.join(opts.root,'data.json'),rows=JSON.parse(await fs.readFile(file,'utf8'));rows[0].title='Changed current title';await fs.writeFile(file,JSON.stringify(rows));return localEvidence();}}),/Catalog identity or citation changed/);
 assert.equal(await fs.readFile(path.join(opts.root,'evidence/index.json'),'utf8'),before);
 const dir=path.join(opts.root,'evidence/dual-review/sources'),files=await fs.readdir(dir),receipts=[];
 for(const file of files.filter(name=>name.endsWith('.json'))){const value=JSON.parse(await fs.readFile(path.join(dir,file),'utf8'));if(value.provider==='localpdf')receipts.push(value);}
 assert.equal(receipts.length,1);assert.equal(receipts[0].error,'catalog_identity_or_citation_changed');assert.equal(receipts[0].promotion_prepared,false);assert.ok(receipts[0].local_artifacts.length>0);
});

test('localpdf failures preserve invalid raw metadata and original source, and shared lock prevents overlap',async t=>{
 const opts=await localFixture(t),before=await fs.readFile(path.join(opts.root,'evidence/index.json'),'utf8');
 const result=await acquire({...opts,execute:true,collector:async()=>localEvidence({failed:true})});assert.equal(result.upgraded,0);
 assert.equal(await fs.readFile(path.join(opts.root,'evidence/index.json'),'utf8'),before);
 const receipt=JSON.parse(await fs.readFile(path.join(opts.root,result.results[0].receipt),'utf8'));assert.equal(receipt.promotion_prepared,false);
 const xmp=receipt.local_artifacts.find(a=>a.kind==='publisher_xmp');assert.equal(await fs.readFile(path.join(opts.root,xmp.path),'utf8'),'<malformed');
 await fs.mkdir(path.join(opts.root,'evidence/dual-review/sources/acquisition.lock'));
 let called=false;await assert.rejects(acquire({...opts,execute:true,collector:async()=>{called=true;return localEvidence();}}),{code:'EEXIST'});assert.equal(called,false);
});
