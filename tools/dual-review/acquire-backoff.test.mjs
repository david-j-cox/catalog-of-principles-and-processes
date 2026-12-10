import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import syncFs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {acquire} from './acquire.mjs';
import {retryAfter429} from './source-backoff.mjs';
import {requestedIdentity} from '../corpus/pubmed.mjs';
import {fingerprint} from './source-integrity.mjs';
import {collectPmcEvidence} from './pmc.mjs';
import {replayPrimary} from './replay-primary.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=value=>JSON.stringify(value,null,2)+'\n';
const ID='10000000-0000-4000-8000-000000000001',SECOND='20000000-0000-4000-8000-000000000002',OLD='30000000-0000-4000-8000-000000000003';
const at='2026-11-15T16:00:00.000Z',url='https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id=12345';
const pmc=(body=true)=>`<pmc-articleset><article><front><article-meta><article-id pub-id-type="doi">10.1234/choice</article-id><article-id pub-id-type="pmid">12345</article-id><article-id pub-id-type="pmc">54321</article-id><title-group><article-title>Choice and responding</article-title></title-group><abstract><p>Original complete abstract.</p></abstract></article-meta></front>${body?'<body><sec><title>Results</title><p>Entire synthetic body. FINAL-PARAGRAPH-SENTINEL.</p></sec></body>':''}</article></pmc-articleset>`;
const pubmed='<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>12345</PMID><Article><ArticleTitle>Choice and responding</ArticleTitle><Abstract><AbstractText>Entire synthetic PubMed abstract.</AbstractText></Abstract></Article></MedlineCitation><PubmedData><ArticleIdList><ArticleId IdType="pubmed">12345</ArticleId><ArticleId IdType="doi">10.1234/choice</ArticleId><ArticleId IdType="pmc">PMC54321</ArticleId></ArticleIdList></PubmedData></PubmedArticle></PubmedArticleSet>';
const search='<eSearchResult><Count>1</Count><IdList><Id>12345</Id></IdList></eSearchResult>';
async function write(file,value){await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,typeof value==='string'?value:json(value));}
async function read(file){return JSON.parse(await fs.readFile(file,'utf8'));}
async function fixture(t,{tier='stored_abstract',pmid=true}={}){
 const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'catalog-acquire-backoff-')));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const article={id:ID,title:'Choice and responding',doi:'10.1234/choice',...(pmid?{pmid:'12345'}:{}),pages:'1-2'},rows=[article,{...article,id:SECOND}],known=Object.fromEntries(rows.map(row=>[row.id,{pmcid:'PMC54321'}]));
 const old='Original supplied source; retain every byte.',prior={tier,source:'legacy:primary',text:'evidence/original.txt',sha256:sha(old)},index=Object.fromEntries(rows.map(row=>[row.id,{...prior}]));
 const baseline={schema_version:1,purpose:'legacy_continuity_not_primary_verification',entries:Object.fromEntries(rows.map(row=>[row.id,{index_hash:fingerprint(index[row.id]),file_sha256:prior.sha256,requested_identity:requestedIdentity({...row,metadata:known[row.id]})}]))};
 await write(path.join(root,'data.json'),rows);await write(path.join(root,'evidence/ids.json'),known);await write(path.join(root,'evidence/index.json'),index);await write(path.join(root,'evidence/original.txt'),old);await write(path.join(root,'evidence/attempts.jsonl'),'');await write(path.join(root,'baseline.json'),baseline);await fs.mkdir(path.join(root,'evidence/dual-review/sources'),{recursive:true});
 return{root,article,rows,known,index,prior,old,baseline,options:{root,now:()=>at,limit:2,legacyBaseline:baseline}};
}
async function snapshot(root,relative=''){
 const result={};for(const entry of await fs.readdir(path.join(root,relative),{withFileTypes:true})){
  const file=path.join(relative,entry.name);if(entry.isDirectory())Object.assign(result,await snapshot(root,file));else result[file]=entry.isSymbolicLink()?`symlink:${await fs.readlink(path.join(root,file))}`:sha(await fs.readFile(path.join(root,file)));
 }return result;
}
async function receipt(f,result){return read(path.join(f.root,result.results[0].receipt));}
async function recordCooldown(f,{provider='pmc',raw='120',observed=at,change=rate=>rate,id=OLD}={}){
 const value={schema_version:1,provider,uuid:id,finished_at:observed,rate_limit:change(retryAfter429(raw,observed)),captures:[{http_status:429,complete:false,saved_bytes:0,url}],promotion_prepared:false};
 const relative=`evidence/dual-review/sources/${id}.json`;await write(path.join(f.root,relative),value);return{relative,value};
}
async function preserved(f,before){
 for(const file of ['data.json','evidence/ids.json','evidence/index.json','evidence/original.txt','baseline.json','evidence/attempts.jsonl'])assert.equal(sha(await fs.readFile(path.join(f.root,file))),before[file],file);
}

test('actual 429 headers/time are retained verbatim as observed, with unread response honestly incomplete',async t=>{
 for(const provider of ['pubmed','pmc'])for(const raw of ['120','Sun, 15 Nov 2026 16:03:00 GMT',null,'invalid','999999999999999999999']){
  const f=await fixture(t),before=await snapshot(f.root);let calls=0;
  const result=await acquire({...f.options,provider,execute:true,fetchImpl:async()=>{calls++;return new Response('Unobserved rate-limit response body',{status:429,headers:raw===null?{}:{'Retry-After':raw}});}});
  assert.equal(calls,1);assert.equal(result.results.length,1);assert.equal(result.upgraded,0);assert.deepEqual(Object.fromEntries(Object.entries(result.deferred).filter(([key])=>key!=='receipt')),retryAfter429(raw,at));
  const saved=await receipt(f,result);assert.deepEqual(saved.rate_limit,retryAfter429(raw,at));assert.equal(saved.rate_limit.observed_at,at);assert.equal(saved.rate_limit.retry_after_raw,raw);assert.equal(saved.promotion_hold,'http_429_deferred');assert.equal(saved.captures.length,1);assert.equal(saved.captures[0].http_status,429);assert.equal(saved.captures[0].complete,false);assert.equal(saved.captures[0].observed_bytes,0);assert.equal(saved.captures[0].saved_bytes,0);assert.equal(saved.captures[0].sha256,sha(''));assert.equal((await fs.stat(path.join(f.root,result.results[0].receipt))).mode&0o777,0o600);assert.equal(await fs.readFile(path.join(f.root,saved.captures[0].path),'utf8'),'');await preserved(f,before);
 }
});

test('DOI search then fetch 429 preserves complete first capture and unread second without next article',async t=>{
 const f=await fixture(t,{pmid:false}),before=await snapshot(f.root);let calls=0;
 const result=await acquire({...f.options,execute:true,fetchImpl:async request=>{calls++;if(calls===1){assert.match(request,/esearch/);return new Response(search);}assert.match(request,/efetch/);return new Response('Do not claim this unread body was captured',{status:429,headers:{'retry-after':'120'}});}});
 assert.equal(calls,2);assert.equal(result.results.length,1);const saved=await receipt(f,result);assert.equal(saved.captures.length,2);assert.equal(saved.captures[0].http_status,200);assert.equal(saved.captures[0].complete,true);assert.equal(await fs.readFile(path.join(f.root,saved.captures[0].path),'utf8'),search);assert.equal(saved.captures[1].complete,false);assert.equal(saved.captures[1].saved_bytes,0);await preserved(f,before);
});

test('429 on initial DOI search performs no fallback/fetch and no later article request',async t=>{
 const f=await fixture(t,{pmid:false});let calls=0;
 const result=await acquire({...f.options,execute:true,fetchImpl:async request=>{calls++;assert.match(request,/esearch/);return new Response('limited',{status:429});}});
 assert.equal(calls,1);assert.equal(result.results.length,1);assert.equal((await receipt(f,result)).evidence.attempts.length,1);
});

test('Retry-After zero latches stop before both scheduler and direct fetch, even if collector offers a source',async t=>{
 const f=await fixture(t),before=await snapshot(f.root);let calls=0,schedules=0;
 const result=await acquire({...f.options,execute:true,scheduleRequest:async()=>{schedules++;},fetchImpl:async()=>{calls++;return new Response('limited',{status:429,headers:{'retry-after':'0'}});},collector:async(article,{fetchImpl,scheduleRequest})=>{
  await scheduleRequest({url});const response=await fetchImpl(url);await response.body.cancel();
  await assert.rejects(scheduleRequest({url}),/cooldown/);await assert.rejects(fetchImpl(url),/cooldown/);
  return{evidence_basis:'verified_abstract',sources:[{evidence_basis:'verified_abstract',identity:{verified:true},text:'A fixture source must not bypass the operational hold.',truncated:false}],attempts:[],gaps:[]};
 }});
 assert.equal(calls,1);assert.equal(schedules,1);assert.equal(result.deferred.defer_until,at);assert.equal(result.upgraded,0);assert.equal(result.results.length,1);assert.equal((await receipt(f,result)).promotion_prepared,false);await preserved(f,before);
 const resumed=await acquire({...f.options,limit:1,execute:true,fetchImpl:async()=>{calls++;return new Response(pubmed);}});assert.equal(resumed.upgraded,1);assert.equal(calls,2,'zero permits a fresh invocation, never a continuation of the stopped one');
});

test('persisted cooldown is shared across PubMed/PMC routes and expires without sleeping or rewriting receipts',async t=>{
 for(const original of ['pubmed','pmc']){
  const f=await fixture(t);let calls=0;
  await acquire({...f.options,provider:original,execute:true,fetchImpl:async()=>{calls++;return new Response('limited',{status:429,headers:{'retry-after':'120'}});}});
  const before=await snapshot(f.root);
  for(const provider of ['pubmed','pmc'])for(const execute of [false,true]){
   const blocked=await acquire({...f.options,provider,execute,fetchImpl:async()=>{calls++;throw Error('must not request during cooldown');}});assert.equal(blocked.selected.length,0);assert.equal(blocked.results.length,0);assert.equal(blocked.deferred.defer_until,'2026-11-15T16:02:00.000Z');assert.deepEqual(await snapshot(f.root),before);
  }
  assert.equal(calls,1);const later=await acquire({...f.options,provider:'pmc',limit:1,execute:true,now:()=> '2026-11-15T16:03:00.000Z',fetchImpl:async()=>{calls++;return new Response(pmc());}});assert.equal(later.upgraded,1);assert.equal(calls,2);
 }
});

test('most recent expiry wins across immutable rate-limit receipts; old missing headers are never invented',async t=>{
 const f=await fixture(t);await recordCooldown(f,{raw:'120'});await recordCooldown(f,{id:'40000000-0000-4000-8000-000000000004',provider:'pubmed',raw:'300'});
 const before=await snapshot(f.root),result=await acquire(f.options);assert.equal(result.deferred.defer_until,'2026-11-15T16:05:00.000Z');assert.match(result.deferred.receipt,/40000000/);assert.deepEqual(await snapshot(f.root),before);
 const other=await fixture(t);await write(path.join(other.root,'evidence/dual-review/sources/historical-no-headers.json'),{provider:'pmc',uuid:OLD,finished_at:at,captures:[{http_status:429,complete:false,saved_bytes:0}]});
 let calls=0;const normal=await acquire({...other.options,execute:true,limit:1,fetchImpl:async()=>{calls++;return new Response(pubmed);}});assert.equal(normal.deferred,undefined);assert.equal(normal.upgraded,1);assert.equal(calls,1);assert.equal((await read(path.join(other.root,'evidence/dual-review/sources/historical-no-headers.json'))).rate_limit,undefined);
});

test('malformed structured cooldown fails closed before request and does not mutate original artifacts',async t=>{
 for(const kind of ['null','scope','raw','observed','nonstring-time','defer','kind','default','capture']){
  const f=await fixture(t);const saved=await recordCooldown(f,{change:rate=>{
   if(kind==='null')return null;if(kind==='scope')rate.scope='unknown';if(kind==='raw')delete rate.retry_after_raw;if(kind==='observed')rate.observed_at='not a time';if(kind==='nonstring-time')rate.observed_at=2026;if(kind==='defer')rate.defer_until='not a time';if(kind==='kind')rate.retry_after_kind='invented';if(kind==='default')rate.default_seconds=86400;return rate;
  }});
  if(kind==='capture'){saved.value.captures=[];await write(path.join(f.root,saved.relative),saved.value);}
  const before=await snapshot(f.root);await assert.rejects(acquire({...f.options,execute:true,fetchImpl:async()=>{throw Error('must not fetch');}}),/Invalid persisted NCBI HTTP 429 cooldown/);assert.deepEqual(await snapshot(f.root),before);
 }
});

test('an invalid current clock cannot silently treat a saved cooldown as expired',async t=>{
 const f=await fixture(t);await recordCooldown(f);const before=await snapshot(f.root);
 await assert.rejects(acquire({...f.options,execute:true,now:()=> 'invalid time',fetchImpl:async()=>{throw Error('must not request');}}),/Valid clock required/);assert.deepEqual(await snapshot(f.root),before);
});

test('cooldown arriving after scheduling is rechecked before underlying fetch',async t=>{
 const f=await fixture(t),before=await snapshot(f.root);let calls=0,schedules=0;
 const result=await acquire({...f.options,execute:true,fetchImpl:async()=>{calls++;throw Error('must not fetch after scheduled cooldown');},scheduleRequest:async()=>{schedules++;await recordCooldown(f);}});
 assert.equal(calls,0);assert.equal(schedules,1);assert.equal(result.results.length,1);assert.equal(result.deferred.retry_after_raw,'120');const saved=await receipt(f,result);assert.equal(saved.rate_limit,undefined,'never attribute another receipt\'s response to this attempt');assert.equal(saved.captures.length,0);assert.equal(saved.evidence.attempts.length,0);assert.equal(saved.promotion_hold,'http_429_deferred');await preserved(f,before);
});

test('malformed cooldown arriving during scheduling saves honest attempt and stops instead of continuing',async t=>{
 const f=await fixture(t);let calls=0,schedules=0;
 await assert.rejects(acquire({...f.options,execute:true,fetchImpl:async()=>{calls++;throw Error('must not fetch');},scheduleRequest:async()=>{schedules++;await recordCooldown(f,{change:rate=>({...rate,retry_after_raw:undefined})});}}),/Invalid persisted NCBI HTTP 429 cooldown.*original attempt preserved/);
 assert.equal(calls,0);assert.equal(schedules,1);const dir=path.join(f.root,'evidence/dual-review/sources'),rows=await Promise.all((await fs.readdir(dir)).filter(name=>name.endsWith('.json')).map(name=>read(path.join(dir,name))));const held=rows.find(row=>row.uuid===ID);assert.equal(held.promotion_hold,'ncbi_cooldown_state_unknown');assert.equal(held.captures.length,0);assert.equal(held.promotion_prepared,false);await assert.rejects(fs.lstat(path.join(dir,'acquisition.lock')),{code:'ENOENT'});
});

test('new persisted cooldown is rechecked after shared lock acquisition, without stealing the lock',async t=>{
 const f=await fixture(t);let ticks=0,calls=0;
 const rate=retryAfter429('120',at),result=await acquire({...f.options,execute:true,now:()=>{
  if(++ticks===1)syncFs.writeFileSync(path.join(f.root,'evidence/dual-review/sources',`${OLD}.json`),json({provider:'pmc',uuid:OLD,rate_limit:rate,captures:[{http_status:429}]}));return at;
 },fetchImpl:async()=>{calls++;throw Error('must not fetch');}});
 assert.equal(calls,0);assert.equal(result.selected.length,0);assert.equal(result.results.length,0);assert.equal(result.deferred.retry_after_raw,'120');await assert.rejects(fs.lstat(path.join(f.root,'evidence/dual-review/sources/acquisition.lock')),{code:'ENOENT'});
});

test('old full-text-only upgrade keeps originals while recording 429 and refusing fallback promotion',async t=>{
 const f=await fixture(t,{tier:'verified_abstract'}),before=await snapshot(f.root);let calls=0;
 const result=await acquire({...f.options,provider:'pmc',upgradeVerifiedAbstracts:true,execute:true,fetchImpl:async()=>{calls++;return new Response('limited',{status:429,headers:{'retry-after':'120'}});}});
 assert.equal(calls,1);assert.equal(result.mode,'verified_abstract_to_full_text');assert.equal(result.upgraded,0);assert.equal(result.results.length,1);assert.equal((await receipt(f,result)).rate_limit.retry_after_raw,'120');await preserved(f,before);
});

test('full-proof and old acquisition consume each other\'s actual persisted cooldown envelopes',async t=>{
 for(const producer of ['old','full-proof']){
  const f=await fixture(t,{tier:producer==='old'?'stored_abstract':'full_text'});let calls=0;
  const proof={...f.options,legacyBaseline:undefined,provider:'pmc',verifyLegacyFullTexts:true,legacySourceBaseline:'baseline.json',legacySourceBaselineSha256:sha(json(f.baseline))};
  const produced=await acquire({...(producer==='old'?f.options:proof),execute:true,fetchImpl:async()=>{calls++;return new Response('limited',{status:429,headers:{'retry-after':'120'}});}});assert.equal(calls,1);assert.equal(produced.deferred.retry_after_raw,'120');
  const before=await snapshot(f.root),consumer=producer==='old'?proof:f.options;
  const blocked=await acquire({...consumer,execute:true,fetchImpl:async()=>{calls++;throw Error('shared cooldown must block');}});assert.equal(blocked.selected.length,0);assert.equal(blocked.deferred.retry_after_raw,'120');assert.equal(calls,1);assert.deepEqual(await snapshot(f.root),before);
 }
});

test('active or malformed NCBI cooldown has no effect on Crossref or local-PDF preflight',async t=>{
 for(const malformed of [false,true]){
  const f=await fixture(t);await recordCooldown(f,{change:rate=>malformed?{...rate,retry_after_raw:undefined}:rate});let calls=0;
  const crossref=await acquire({...f.options,provider:'crossref',limit:1,execute:true,fetchImpl:async()=>{calls++;return new Response(JSON.stringify({status:'ok','message-type':'work',message:{DOI:'10.1234/choice',title:['Choice and responding'],abstract:'<jats:p>Entire synthetic deposited abstract.</jats:p>'}}));}});assert.equal(crossref.deferred,undefined);assert.equal(crossref.upgraded,1);assert.equal(calls,1);
  await write(path.join(f.root,'inventory.json'),{root:f.root,entries:[{sha256:'0'.repeat(64),paths:['nonexistent.pdf'],candidates:[{id:SECOND}]}]});await write(path.join(f.root,'inspections.json'),[]);
  let localCalls=0;const local=await acquire({...f.options,provider:'localpdf',inventory:'inventory.json',inspections:'inspections.json',collector:async()=>{localCalls++;return{evidence_basis:'unavailable',sources:[],gaps:['synthetic source unavailable']};}});assert.equal(local.deferred,undefined);assert.equal(localCalls,1);
 }
});

test('active NCBI cooldown does not block explicit PDF-upgrade mode or offline cached-primary replay',async t=>{
 const f=await fixture(t,{tier:'verified_abstract'});await recordCooldown(f);
 await write(path.join(f.root,'inventory.json'),{root:f.root,entries:[{sha256:'0'.repeat(64),paths:['nonexistent.pdf'],candidates:[{id:ID}]}]});await write(path.join(f.root,'inspections.json'),[]);
 const local=await acquire({root:f.root,provider:'localpdf',ids:[ID],upgradeAbstractsWithInspectedPdf:true,inventory:'inventory.json',inspections:'inspections.json',legacySourceBaseline:'baseline.json',legacySourceBaselineSha256:sha(json(f.baseline))});assert.equal(local.deferred,undefined);assert.equal(local.selected.length,1);assert.equal(local.local_preflight.eligible,0,'bad PDF remains held by source criteria, not by an unrelated network cooldown');
 const raw=Buffer.from(pmc(false)),parsed=await collectPmcEvidence({...f.article,metadata:f.known[ID]},{fetchImpl:async()=>new Response(raw),scheduleRequest:async()=>{}}),capture={url:parsed.sources[0].url,http_status:200,path:`evidence/dual-review/sources/${SECOND}-response-1.xml`,sha256:sha(raw),observed_bytes:raw.length,saved_bytes:raw.length,complete:true};
 const original={schema_version:1,provider:'pmc',mode:'verified_abstract_to_full_text',uuid:ID,attempt_id:SECOND,requested_identity:requestedIdentity({...f.article,metadata:f.known[ID]}),finished_at:at,error:null,evidence:parsed,captures:[capture],promotion_prepared:false};
 const receiptPath=`evidence/dual-review/sources/${SECOND}.json`;await fs.writeFile(path.join(f.root,capture.path),raw);await write(path.join(f.root,receiptPath),original);
 const manifest={selected:1,rows:[{uuid:ID,receipt:receiptPath,sha256:sha(json(original)),promotion_prepared:false,outcomes:['verified_abstract']}]};await write(path.join(f.root,'manifest.json'),manifest);
 const replay=await replayPrimary({root:f.root,manifest:'manifest.json',manifestSha256:sha(json(manifest)),legacySourceBaseline:'baseline.json',legacySourceBaselineSha256:sha(json(f.baseline)),ids:[ID],now:()=>at});assert.equal(replay.selected.length,1);assert.equal(replay.network_requested,false);assert.equal(replay.execute,false);assert.equal(replay.deferred,undefined);
});

test('actual outer-batch CLI stops after one actual synthetic 429 receipt',async t=>{
 for(const provider of ['pubmed','pmc']){
  const f=await fixture(t),preload=path.join(f.root,'fetch-fixture.mjs');await fs.writeFile(preload,"globalThis.fetch=async()=>new Response('Synthetic rate limit',{status:429,headers:{'retry-after':'120'}});\n");
  const {stdout}=await promisify(execFile)(process.execPath,['--import',preload,fileURLToPath(new URL('./acquire.mjs',import.meta.url)),'--root',f.root,'--provider',provider,'--execute','--batches','3','--limit','2']);
  const rows=stdout.trim().split('\n').map(JSON.parse);assert.equal(rows.length,1);assert.equal(rows[0].batch,1);assert.equal(rows[0].upgraded,0);assert.equal(rows[0].deferred.retry_after_raw,'120');const files=await fs.readdir(path.join(f.root,'evidence/dual-review/sources'));assert.equal(files.filter(name=>/^[a-f0-9-]{36}\.json$/.test(name)).length,1);assert.equal(files.filter(name=>/-response-1\.xml$/.test(name)).length,1);
 }
});
