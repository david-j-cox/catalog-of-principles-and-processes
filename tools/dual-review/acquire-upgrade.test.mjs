import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import syncFs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {acquire} from './acquire.mjs';
const sha=value=>createHash('sha256').update(value).digest('hex');
const xml=({body='<p>Entire primary body with methods and results.</p>',pmcid='54321',doi='10.1234/choice'}={})=>`<pmc-articleset><article><front><article-meta><article-id pub-id-type="doi">${doi}</article-id><article-id pub-id-type="pmid">12345</article-id><article-id pub-id-type="pmc">${pmcid}</article-id><title-group><article-title>Choice and responding</article-title></title-group><abstract><p>Complete primary abstract.</p></abstract></article-meta></front><body>${body}</body></article></pmc-articleset>`;
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'catalog-pmc-upgrade-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 await fs.mkdir(path.join(root,'evidence'));
 const article={id:'one',title:'Choice and responding',doi:'10.1234/choice',pmid:'12345'},text='Unchanged earlier verified abstract.';
 await fs.writeFile(path.join(root,'data.json'),JSON.stringify([article]));
 await fs.writeFile(path.join(root,'evidence/ids.json'),JSON.stringify({one:{pmcid:'PMC54321'}}));
 await fs.writeFile(path.join(root,'earlier.txt'),text);
 const prior={tier:'verified_abstract',source:'legacy:primary',text:'earlier.txt',sha256:sha(text)};
 await fs.writeFile(path.join(root,'evidence/index.json'),JSON.stringify({one:prior}));
 return {root,article,prior,text,provider:'pmc',upgradeVerifiedAbstracts:true};
}
async function assignment(root,uuids=['one'],id='assignment'){
 const folder=path.join(root,'evidence/dual-review/packets',id);await fs.mkdir(folder,{recursive:true});
 await fs.writeFile(path.join(folder,'assignment.json'),JSON.stringify({assignment_id:id,pass:'A',created_at:'2000-01-01T00:00:00Z',uuids}));
}
async function receipt(root,result){return JSON.parse(await fs.readFile(path.join(root,result.results[0].receipt),'utf8'));}

test('verified-abstract upgrade is explicit PMC-only, separate, dry by default and uses only canonical/metadata/URL leads',async t=>{
 const options=await fixture(t),{root}=options;
 const rows=[options.article,{...options.article,id:'limited'},{...options.article,id:'receipt-only',pmid:undefined},
  {...options.article,id:'url-only',url:'https://pmc.ncbi.nlm.nih.gov/articles/PMC54321/'},
  {...options.article,id:'canonical-only',pmcid:'PMC54321'},
  {...options.article,id:'full',pmcid:'PMC54321'}];
 await fs.writeFile(path.join(root,'data.json'),JSON.stringify(rows));
 await fs.writeFile(path.join(root,'evidence/index.json'),JSON.stringify(Object.fromEntries(rows.map(row=>[row.id,{...options.prior,tier:row.id==='limited'?'stored_abstract':row.id==='full'?'full_text':'verified_abstract'}]))));
 await fs.writeFile(path.join(root,'evidence/ids.json'),JSON.stringify({one:{pmcid:'PMC54321'},limited:{pmcid:'PMC54321'}}));
 const dir=path.join(root,'evidence/dual-review/sources');await fs.mkdir(dir,{recursive:true});
 await fs.writeFile(path.join(dir,'receipt-only.json'),JSON.stringify({provider:'pubmed',uuid:'receipt-only',finished_at:'2026-01-01T00:00:00Z',evidence:{sources:[{identity:{pmcid:'PMC54321'}}]}}));
 const beforeIndex=await fs.readFile(path.join(root,'evidence/index.json')),beforeData=await fs.readFile(path.join(root,'data.json')),beforeFiles=await fs.readdir(dir);
 let calls=0;
 const plan=await acquire({...options,fetchImpl:async()=>{calls++;throw Error('dry run must never fetch');}});
 assert.deepEqual(plan.selected.map(row=>row.uuid),['canonical-only','one','url-only']);assert.equal(plan.mode,'verified_abstract_to_full_text');assert.equal(calls,0);
 assert.deepEqual((await acquire({root,provider:'pmc'})).selected.map(row=>row.uuid),['limited']);
 for(const provider of ['pubmed','crossref','localpdf'])await assert.rejects(acquire({...options,provider}),/requires --provider pmc/);
 assert.equal(await fs.readFile(path.join(root,'earlier.txt'),'utf8'),options.text);
 assert.deepEqual(await fs.readFile(path.join(root,'evidence/index.json')),beforeIndex);assert.deepEqual(await fs.readFile(path.join(root,'data.json')),beforeData);assert.deepEqual(await fs.readdir(dir),beforeFiles);
 await assert.rejects(fs.lstat(path.join(dir,'acquisition.lock')),{code:'ENOENT'});
});

test('upgrade excludes every saved A/B review and historical/pending/owner assignment without reading judgments',async t=>{
 const options=await fixture(t),{root}=options;
 await assignment(root);
 assert.deepEqual((await acquire(options)).selected,[]);
 await fs.rm(path.join(root,'evidence/dual-review/packets'),{recursive:true});
 const reviews=path.join(root,'evidence/dual-review/reviews/B');await fs.mkdir(reviews,{recursive:true});
 await fs.writeFile(path.join(reviews,'one-0123456789abcdef.json'),'do not read or parse this judgment');
 assert.deepEqual((await acquire(options)).selected,[]);
 await fs.rm(path.join(root,'evidence/dual-review/reviews'),{recursive:true});
 const packet=path.join(root,'evidence/dual-review/packets/pending');await fs.mkdir(packet,{recursive:true});
 await fs.writeFile(path.join(packet,'packet.json'),JSON.stringify({assignment:{uuids:['one']}}));
 const owner=path.join(root,'evidence/dual-review/executor.lock');await fs.mkdir(owner);
 await fs.writeFile(path.join(owner,'owner.json'),JSON.stringify({process_groups:[{assignment_id:'pending',process_group_exited:false}]}));
 assert.deepEqual((await acquire(options)).selected,[],'packet-first assignment construction is also reserved');
});

test('unknown packet, owner or review state fails closed in upgrade mode only',async t=>{
 for(const kind of ['packet','owner','review']){
  const options=await fixture(t),{root}=options;
  const dir=path.join(root,`evidence/dual-review/${kind==='packet'?'packets/new':kind==='owner'?'executor.lock':'reviews/A'}`);await fs.mkdir(dir,{recursive:true});
  if(kind==='review')await fs.writeFile(path.join(dir,'unknown.json'),'{}');
  await assert.rejects(acquire(options),/cannot establish coding exclusions/);
  assert.deepEqual((await acquire({root,provider:'pmc'})).selected,[]);
 }
});

test('only strict higher-tier full text promotes and preserves complete raw response, prior pointer and source',async t=>{
 const options=await fixture(t),{root,prior,text}=options,originalData=await fs.readFile(path.join(root,'data.json'));
 const body='Complete unsliced body paragraph. '.repeat(5000),raw=xml({body:`<p>${body}</p>`});
 const result=await acquire({...options,execute:true,fetchImpl:async()=>new Response(raw)});
 assert.equal(result.upgraded,1);const saved=await receipt(root,result),index=JSON.parse(await fs.readFile(path.join(root,'evidence/index.json')));
 assert.deepEqual(saved.previous_index_entry,prior);assert.equal(saved.new_index_entry.tier,'full_text');assert.equal(saved.promotion_prepared,true);
 assert.equal(await fs.readFile(path.join(root,'earlier.txt'),'utf8'),text);assert.deepEqual(await fs.readFile(path.join(root,'data.json')),originalData);
 assert.equal(await fs.readFile(path.join(root,saved.captures[0].path),'utf8'),raw);assert.equal(saved.captures[0].complete,true);
 assert.ok((await fs.readFile(path.join(root,index.one.text),'utf8')).includes(body.trim()));
 assert.deepEqual((await acquire(options)).selected,[]);
});

test('modern receipt-backed abstract upgrade keeps its exact old receipt and source bytes immutable',async t=>{
 const options=await fixture(t),{root}=options;
 await fs.writeFile(path.join(root,'evidence/index.json'),JSON.stringify({one:{tier:'stored_abstract'}}));
 const primary='<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>12345</PMID><Article><ArticleTitle>Choice and responding</ArticleTitle><Abstract><AbstractText>Earlier complete primary abstract.</AbstractText></Abstract></Article></MedlineCitation><PubmedData><ArticleIdList><ArticleId IdType="pubmed">12345</ArticleId><ArticleId IdType="doi">10.1234/choice</ArticleId><ArticleId IdType="pmc">PMC54321</ArticleId></ArticleIdList></PubmedData></PubmedArticle></PubmedArticleSet>';
 assert.equal((await acquire({root,execute:true,fetchImpl:async()=>new Response(primary)})).upgraded,1);
 const old=JSON.parse(await fs.readFile(path.join(root,'evidence/index.json'))).one;
 const oldReceipt=await fs.readFile(path.join(root,old.acquisition_receipt)),oldText=await fs.readFile(path.join(root,old.text));
 const result=await acquire({...options,execute:true,fetchImpl:async()=>new Response(xml())});
 assert.equal(result.upgraded,1);assert.deepEqual((await receipt(root,result)).previous_index_entry,old);
 assert.deepEqual(await fs.readFile(path.join(root,old.acquisition_receipt)),oldReceipt);assert.deepEqual(await fs.readFile(path.join(root,old.text)),oldText);
});

for(const [name,content]of [['abstract fallback',xml({body:'<fig><graphic href="scan.jpg"/></fig>'})],['wrong PMCID',xml({pmcid:'99999'})],['wrong DOI',xml({doi:'10.1234/wrong'})]]){
 test(`${name} cannot replace the existing verified abstract`,async t=>{
  const options=await fixture(t),{root}=options,before=await fs.readFile(path.join(root,'evidence/index.json'));
  const result=await acquire({...options,execute:true,fetchImpl:async()=>new Response(content)});
  assert.equal(result.upgraded,0);assert.deepEqual(await fs.readFile(path.join(root,'evidence/index.json')),before);
  const saved=await receipt(root,result);assert.equal(saved.promotion_prepared,false);assert.equal(saved.promotion_hold,'full_text_required');
  assert.equal(await fs.readFile(path.join(root,saved.captures[0].path),'utf8'),content);
  assert.equal((await acquire(options)).selected.length,1,'failed retrieval remains retryable');
 });
}

test('an assignment arriving during retrieval holds the upgrade and preserves its raw attempt',async t=>{
 const options=await fixture(t),{root}=options,before=await fs.readFile(path.join(root,'evidence/index.json'));
 const result=await acquire({...options,execute:true,fetchImpl:async()=>{await assignment(root);return new Response(xml());}});
 assert.equal(result.upgraded,0);assert.deepEqual(await fs.readFile(path.join(root,'evidence/index.json')),before);
 const saved=await receipt(root,result);assert.equal(saved.promotion_hold,'coding_assignment_or_review_exists');assert.equal(saved.promotion_prepared,false);assert.equal(saved.captures[0].complete,true);
});

test('unknown post-request packet/owner/fresh-index state preserves a complete immutable held attempt',async t=>{
 for(const kind of ['incomplete packet','incomplete owner','malformed index']){
  const options=await fixture(t),{root}=options,before=await fs.readFile(path.join(root,'evidence/index.json')),raw=xml();
  const result=await acquire({...options,execute:true,fetchImpl:async()=>{
   if(kind==='incomplete packet')await fs.mkdir(path.join(root,'evidence/dual-review/packets/new'),{recursive:true});
   if(kind==='incomplete owner')await fs.mkdir(path.join(root,'evidence/dual-review/executor.lock'),{recursive:true});
   if(kind==='malformed index')await fs.writeFile(path.join(root,'evidence/index.json'),'{incomplete concurrent index');
   return new Response(raw);
  }});
  assert.equal(result.upgraded,0,kind);
  const expected=kind==='malformed index'?Buffer.from('{incomplete concurrent index'):before;
  assert.deepEqual(await fs.readFile(path.join(root,'evidence/index.json')),expected,kind);
  assert.equal(await fs.readFile(path.join(root,'earlier.txt'),'utf8'),options.text);
  const saved=await receipt(root,result);assert.equal(saved.promotion_hold,'upgrade_state_unknown',kind);
  assert.equal(saved.promotion_prepared,false);assert.equal(saved.error,null);assert.ok(saved.promotion_check_error);
  assert.equal(saved.evidence.evidence_basis,'full_text');assert.equal(saved.evidence.sources[0].identity.verified,true);
  assert.equal(saved.captures.length,1);assert.equal(saved.captures[0].complete,true);
  assert.equal(await fs.readFile(path.join(root,saved.captures[0].path),'utf8'),raw);
  assert.equal(saved.captures[0].sha256,sha(raw));assert.equal(saved.captures[0].saved_bytes,Buffer.byteLength(raw));
  assert.equal((await fs.stat(path.join(root,result.results[0].receipt))).mode&0o777,0o600);
  assert.ok(result.results[0].gaps.includes('upgrade_state_unknown'));
 }
});

test('rolling citation, identity and source changes during retrieval cannot be overwritten',async t=>{
 for(const kind of ['citation','identity','index','bytes']){
  const options=await fixture(t),{root}=options;
  const result=await acquire({...options,execute:true,fetchImpl:async()=>{
   if(kind==='citation')await fs.writeFile(path.join(root,'data.json'),JSON.stringify([{...options.article,year:2027}]));
   if(kind==='identity')await fs.writeFile(path.join(root,'evidence/ids.json'),JSON.stringify({one:{pmcid:'PMC99999'}}));
   if(kind==='index')await fs.writeFile(path.join(root,'evidence/index.json'),JSON.stringify({one:{...options.prior,at:'new pointer'}}));
   if(kind==='bytes')await fs.writeFile(path.join(root,'earlier.txt'),'Changed bytes');
   return new Response(xml());
  }});
  assert.equal(result.upgraded,0,kind);assert.equal((await receipt(root,result)).promotion_prepared,false,kind);
  assert.notEqual(JSON.parse(await fs.readFile(path.join(root,'evidence/index.json'))).one.tier,'full_text',kind);
 }
});

test('final assignment recheck refuses promotion after a valid response and prepared receipt',async t=>{
 const options=await fixture(t),{root}=options,before=await fs.readFile(path.join(root,'evidence/index.json'));let ticks=0;
 await assert.rejects(acquire({...options,execute:true,fetchImpl:async()=>new Response(xml()),now:()=>{
  if(++ticks===3){const dir=path.join(root,'evidence/dual-review/packets/final-race');syncFs.mkdirSync(dir,{recursive:true});syncFs.writeFileSync(path.join(dir,'assignment.json'),JSON.stringify({uuids:['one']}));}
  return'2026-11-15T15:00:00Z';
 }}),/Full-text upgrade held before promotion: coding_assignment_or_review_exists/);
 assert.deepEqual(await fs.readFile(path.join(root,'evidence/index.json')),before);
 const files=await fs.readdir(path.join(root,'evidence/dual-review/sources'));
 const saved=await Promise.all(files.filter(file=>/^[a-f0-9-]+\.json$/.test(file)).map(file=>fs.readFile(path.join(root,'evidence/dual-review/sources',file),'utf8').then(JSON.parse)));
 assert.equal(saved.length,1);assert.equal(saved[0].promotion_prepared,true);assert.deepEqual(saved[0].previous_index_entry,options.prior);
 await assert.rejects(fs.lstat(path.join(root,'evidence/dual-review/sources/acquisition.lock')),{code:'ENOENT'});
});

test('final unrelated index change is retained without overwriting it with a prepared upgrade',async t=>{
 const options=await fixture(t),{root}=options;let ticks=0;
 await assert.rejects(acquire({...options,execute:true,fetchImpl:async()=>new Response(xml()),now:()=>{
  if(++ticks===3)syncFs.writeFileSync(path.join(root,'evidence/index.json'),JSON.stringify({one:options.prior,other:{tier:'title_only',note:'new unrelated pointer'}}));
  return'2026-11-15T15:00:00Z';
 }}),/Concurrent evidence index change/);
 const current=JSON.parse(await fs.readFile(path.join(root,'evidence/index.json')));
 assert.deepEqual(current.one,options.prior);assert.equal(current.other.note,'new unrelated pointer');
});

test('opt-in upgrade uses the existing acquisition lock and cannot overlap another provider',async t=>{
 const options=await fixture(t);await fs.mkdir(path.join(options.root,'evidence/dual-review/sources/acquisition.lock'),{recursive:true});
 await assert.rejects(acquire({...options,execute:true,fetchImpl:async()=>{throw Error('must not fetch');}}),{code:'EEXIST'});
});
