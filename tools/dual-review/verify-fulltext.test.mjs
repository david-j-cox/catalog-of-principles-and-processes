import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {acquire} from './acquire.mjs';
import {verifyLegacyFullTexts} from './verify-fulltext.mjs';
import {requestedIdentity} from '../corpus/pubmed.mjs';
import {fingerprint,verifyIndexedSource} from './source-integrity.mjs';
import {retryAfter429} from './source-backoff.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex'),json=x=>JSON.stringify(x,null,2)+'\n';
const ID='10000000-0000-4000-8000-000000000001',RID='20000000-0000-4000-8000-000000000002';
const xml=({doi='10.1234/choice',title='Choice and responding',body='<body><sec><title>Results</title><p>Entire synthetic primary body. No text is clipped or merged with the earlier library text.</p><fig id="f1"><caption><p>Original complete caption.</p></caption><graphic href="f1.jpg"/></fig></sec></body>'}={})=>`<pmc-articleset><article><front><article-meta><article-id pub-id-type="doi">${doi}</article-id><article-id pub-id-type="pmid">12345</article-id><article-id pub-id-type="pmc">54321</article-id><title-group><article-title>${title}</article-title></title-group><abstract><p>Exact complete primary abstract.</p></abstract></article-meta></front>${body}<back><ref-list><ref>Old reference</ref></ref-list><app-group><app><label>Appendix A</label><p>Embedded participant instructions retained.</p></app></app-group><fn-group><fn><p>Scientific footnote retained.</p></fn></fn-group></back></article></pmc-articleset>`;
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'fulltext-proof-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 await fs.mkdir(path.join(root,'evidence/dual-review/sources'),{recursive:true});
 const article={id:ID,title:'Choice and responding',doi:'10.1234/choice',pmid:'12345',authors:['Fixture author'],year:2020,pages:'1-2'},known={[ID]:{pmcid:'PMC54321'}};
 const old='Earlier complete library text, including old figures and references. '.repeat(30),prior={tier:'full_text',source:'library',text:'evidence/legacy.txt',sha256:sha(old),chars:old.length};
 const baseline={schema_version:1,purpose:'legacy_continuity_not_primary_verification',entries:{[ID]:{index_hash:fingerprint(prior),file_sha256:prior.sha256,requested_identity:requestedIdentity({...article,metadata:known[ID]})}}};
 for(const[file,value]of Object.entries({'data.json':json([article]),'evidence/index.json':json({[ID]:prior}),'evidence/ids.json':json(known),'evidence/attempts.jsonl':'','baseline.json':json(baseline),'evidence/legacy.txt':old}))await fs.writeFile(path.join(root,file),value);
 let calls=0;const fetchImpl=async()=>{calls++;return new Response(xml(),{headers:{'content-type':'application/xml'}});};
 return{root,article,known,old,prior,baseline,calls:()=>calls,options:{root,provider:'pmc',verifyLegacyFullTexts:true,legacySourceBaseline:'baseline.json',legacySourceBaselineSha256:sha(json(baseline)),fetchImpl,now:()=>new Date().toISOString()}};
}
async function snapshot(root,relative=''){
 const result={};for(const entry of await fs.readdir(path.join(root,relative),{withFileTypes:true})){
  const file=path.join(relative,entry.name);if(entry.isDirectory())Object.assign(result,await snapshot(root,file));else result[file]=entry.isSymbolicLink()?`link:${await fs.readlink(path.join(root,file))}`:sha(await fs.readFile(path.join(root,file)));
 }return result;
}
async function assignment(root,{partial=false}={}){const folder=path.join(root,'evidence/dual-review/packets',RID);await fs.mkdir(folder,{recursive:true});if(!partial)await fs.writeFile(path.join(folder,'assignment.json'),json({uuids:[ID]}));}
async function receipt(f,result){return JSON.parse(await fs.readFile(path.join(f.root,result.results[0].receipt)));}
async function secondArticle(f){
 const second={...f.article,id:RID};f.known[RID]=f.known[ID];f.baseline.entries[RID]={...f.baseline.entries[ID]};
 await fs.writeFile(path.join(f.root,'data.json'),json([f.article,second]));await fs.writeFile(path.join(f.root,'evidence/ids.json'),json(f.known));await fs.writeFile(path.join(f.root,'evidence/index.json'),json({[ID]:f.prior,[RID]:f.prior}));await fs.writeFile(path.join(f.root,'baseline.json'),json(f.baseline));f.options.legacySourceBaselineSha256=sha(json(f.baseline));
}

test('explicit opt-in/baseline SHA and mutually exclusive modes are mandatory; default PMC queue stays limited',async t=>{
 const f=await fixture(t);
 await assert.rejects(verifyLegacyFullTexts({...f.options,verifyLegacyFullTexts:false}),/Explicit --provider/);
 await assert.rejects(acquire({...f.options,provider:'pubmed'}),/Explicit --provider/);
 await assert.rejects(acquire({...f.options,legacySourceBaselineSha256:undefined}),/Explicit expected/);
 await assert.rejects(acquire({...f.options,legacySourceBaseline:undefined}),/Explicit local path/);
 await assert.rejects(acquire({...f.options,upgradeVerifiedAbstracts:true}),/cannot combine/);
 const normal=await acquire({root:f.root,provider:'pmc',legacyBaseline:f.baseline});assert.equal(normal.selected.length,0);
 await fs.appendFile(path.join(f.root,'baseline.json'),' ');await assert.rejects(acquire(f.options),/SHA256 mismatch/);assert.equal(f.calls(),0);
});

test('actual acquire CLI exposes the opt-in, with no execution or filesystem writes by default',async t=>{
 const f=await fixture(t),before=await snapshot(f.root),original=globalThis.fetch;let external=0;
 globalThis.fetch=async()=>{external++;throw Error('No external requests allowed');};t.after(()=>{globalThis.fetch=original;});
 const result=await acquire(f.options);assert.equal(result.selected.length,1);assert.equal(result.network_requested,false);assert.equal(result.upgraded,0);assert.equal(f.calls(),0);assert.equal(external,0);
 const cli=await promisify(execFile)(process.execPath,['tools/dual-review/acquire.mjs','--root',f.root,'--provider','pmc','--verify-legacy-full-texts','--legacy-source-baseline','baseline.json','--legacy-source-baseline-sha256',f.options.legacySourceBaselineSha256]);
 assert.equal(JSON.parse(cli.stdout).selected[0].uuid,ID);assert.deepEqual(await snapshot(f.root),before);
});

test('same-tier actual primary body preserves original source, full raw capture and modern integrity with explicit coverage limits',async t=>{
 const f=await fixture(t),before=await snapshot(f.root),result=await acquire({...f.options,execute:true}),saved=await receipt(f,result);
 assert.equal(result.upgraded,1);assert.equal(f.calls(),1);assert.equal(saved.mode,'legacy_full_text_primary_proof');assert.equal(saved.network_requested,true);
 const entry=JSON.parse(await fs.readFile(path.join(f.root,'evidence/index.json')))[ID];assert.equal(entry.tier,'full_text');assert.equal(entry.source,'pmc');assert.deepEqual(saved.previous_index_entry,f.prior);
 assert.deepEqual(entry.redistribution,{allowed:false,license:null});assert.equal(saved.redistribution.allowed,false);assert.equal(saved.evidence.sources[0].redistribution.allowed,false);
 assert.equal(saved.captures.length,1);assert.equal(saved.captures[0].complete,true);assert.equal(await fs.readFile(path.join(f.root,saved.captures[0].path),'utf8'),xml());assert.equal(saved.captures[0].sha256,sha(xml()));
 assert.equal(saved.coverage.previous_source.chars,f.old.length);assert.equal(saved.coverage.new_source.chars,entry.chars);assert(saved.coverage.new_source.chars<f.old.length);
 assert.equal(saved.coverage.old_source_retained,true);assert.equal(saved.coverage.concatenated,false);assert.equal(saved.coverage.truncated,false);assert.match(saved.coverage.comparison,/not_lossless/);assert(saved.coverage.gaps.includes('reference_lists_not_extracted'));assert(!saved.coverage.gaps.includes('back_matter_not_extracted'));
 const text=await fs.readFile(path.join(f.root,entry.text),'utf8');assert.match(text,/Entire synthetic primary body/);assert.match(text,/Original complete caption/);assert.match(text,/\[back\/app-group\[1\]\/app\[1\]\/p\[1\]\]\nEmbedded participant instructions retained\./);assert.match(text,/Scientific footnote retained\./);assert.doesNotMatch(text,/Earlier complete library|Old reference/);
 assert.equal((await verifyIndexedSource({root:f.root,article:f.article,item:entry,metadata:f.known[ID]})).status,'modern_receipt_validated');
 for(const file of ['data.json','evidence/ids.json','evidence/attempts.jsonl','baseline.json',f.prior.text])assert.equal(sha(await fs.readFile(path.join(f.root,file))),before[file]);
 assert.equal((await fs.stat(path.join(f.root,result.results[0].receipt))).mode&0o777,0o600);
 const after=await snapshot(f.root),again=await acquire({...f.options,execute:true});assert.equal(again.selected.length,0);assert.equal(f.calls(),1);assert.deepEqual(await snapshot(f.root),after);
});

test('either request ledger, ambiguous legacy receipt and any assignment/review exclude without reading judgments',async t=>{
 for(const kind of ['old PMC ledger','modern PMC receipt','unknown provider receipt','legacy PMC route','assignment','pending packet','review']){
  const f=await fixture(t);
  if(kind==='old PMC ledger')await fs.writeFile(path.join(f.root,'evidence/attempts.jsonl'),JSON.stringify({uuid:ID,stage:'pmc',status:'identity_mismatch'})+'\n');
  if(kind.includes('receipt')||kind==='legacy PMC route')await fs.writeFile(path.join(f.root,`evidence/dual-review/sources/${RID}.json`),json({uuid:ID,...(kind==='modern PMC receipt'?{provider:'pmc'}:kind==='legacy PMC route'?{evidence:{attempts:[{route:'ncbi_eutils_pmc_efetch'}]}}:{})}));
  if(kind==='assignment')await assignment(f.root);
  if(kind==='pending packet'){await assignment(f.root,{partial:true});await fs.writeFile(path.join(f.root,`evidence/dual-review/packets/${RID}/packet.json`),json({assignment:{uuids:[ID]}}));}
  if(kind==='review'){const d=path.join(f.root,'evidence/dual-review/reviews/A');await fs.mkdir(d,{recursive:true});await fs.writeFile(path.join(d,`${ID}-0123456789abcdef.json`),'Never inspect these judgments');}
  const before=await snapshot(f.root),result=await acquire({...f.options,execute:true});assert.equal(result.selected.length,0,kind);assert.equal(f.calls(),0,kind);assert.deepEqual(await snapshot(f.root),before,kind);
 }
});

test('explicit old PubMed-only history is not falsely called a previous PMC request',async t=>{
 const f=await fixture(t);await fs.writeFile(path.join(f.root,`evidence/dual-review/sources/${RID}.json`),json({uuid:ID,evidence:{attempts:[{route:'ncbi_eutils_pubmed_efetch'}]}}));
 assert.equal((await acquire(f.options)).selected.length,1);assert.equal(f.calls(),0);
});

test('unknown historical stages and explicit PMC targets exclude; known non-PMC history stays eligible',async t=>{
 const cases=[
  {stage:'future_unknown_stage',target:'https://arxiv.org/abs/1234.5678',exclude:true},
  {stage:'oa',target:'https://pmc.ncbi.nlm.nih.gov/articles/PMC54321/',exclude:true},
  {stage:'meta',target:'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC54321/',exclude:true},
  {stage:'local',target:'http://ncbi.nlm.nih.gov/pmc',exclude:true},
  {stage:'dropbox',target:'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id=54321',exclude:true},
  {stage:'demote',target:'https://www.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=PMC&id=54321',exclude:true},
  {stage:'oa',target:'https://arxiv.org/abs/1234.5678',exclude:false},
  {stage:'meta',target:'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id=12345',exclude:false},
  {stage:'meta',target:'https://www.ncbi.nlm.nih.gov/pubmed/12345',exclude:false},
  {stage:'local',target:'/local/library/article.pdf',exclude:false},
  {stage:'demote',target:'full_text',exclude:false},
  {stage:'dropbox',target:'https://example.test/pmc?db=pmc',exclude:false}
 ];
 for(const row of cases){
  const f=await fixture(t);await fs.writeFile(path.join(f.root,'evidence/attempts.jsonl'),JSON.stringify({uuid:ID,stage:row.stage,target:row.target})+'\n');
  const before=await snapshot(f.root),result=await acquire(f.options);
  assert.equal(result.selected.length,row.exclude?0:1,JSON.stringify(row));assert.equal(f.calls(),0);assert.deepEqual(await snapshot(f.root),before);
  if(row.exclude)assert.equal(result.skipped[0].reason,'prior_pmc_request');
 }
});

test('verified abstract, unavailable body and malformed or identity-conflicting responses never replace full text',async t=>{
 for(const [kind,raw]of [['abstract',xml({body:''})],['broken','<broken'],['DOI conflict',xml({doi:'10.1234/wrong'})],['title conflict',xml({title:'Different title'})]]){
  const f=await fixture(t),before=await fs.readFile(path.join(f.root,'evidence/index.json'));
  const result=await acquire({...f.options,execute:true,fetchImpl:async()=>new Response(raw)}),saved=await receipt(f,result);
  assert.equal(result.upgraded,0,kind);assert.equal(result.results[0].status,'held',kind);assert.equal(saved.promotion_prepared,false);assert.equal(saved.captures[0].complete,true);assert.equal(await fs.readFile(path.join(f.root,saved.captures[0].path),'utf8'),raw);assert.deepEqual(await fs.readFile(path.join(f.root,'evidence/index.json')),before);
  if(kind.includes('conflict')){assert.equal(saved.parent_review_required,true);assert.equal(saved.promotion_hold,'primary_identity_conflict_parent_review');assert.equal(saved.evidence.attempts[0].outcome,'identity_mismatch');}
  const again=await acquire(f.options);assert.equal(again.selected.length,0,kind);
 }
});

test('title/all supplied IDs are strict, but absent DOI is never invented from primary metadata',async t=>{
 const f=await fixture(t);delete f.article.doi;await fs.writeFile(path.join(f.root,'data.json'),json([f.article]));
 f.baseline.entries[ID].requested_identity=requestedIdentity({...f.article,metadata:f.known[ID]});await fs.writeFile(path.join(f.root,'baseline.json'),json(f.baseline));f.options.legacySourceBaselineSha256=sha(json(f.baseline));
 const result=await acquire({...f.options,execute:true});assert.equal(result.upgraded,1);const saved=await receipt(f,result);assert.equal(saved.requested_identity.doi,null);assert.equal(JSON.parse(await fs.readFile(path.join(f.root,'data.json')))[0].doi,undefined);
 for(const [field,value]of [['pmid','99999'],['pmcid','PMC99999']]){
  const g=await fixture(t);g.known[ID][field]=value;if(field==='pmid')g.article.pmid=value;await fs.writeFile(path.join(g.root,'data.json'),json([g.article]));await fs.writeFile(path.join(g.root,'evidence/ids.json'),json(g.known));g.baseline.entries[ID].requested_identity=requestedIdentity({...g.article,metadata:g.known[ID]});await fs.writeFile(path.join(g.root,'baseline.json'),json(g.baseline));g.options.legacySourceBaselineSha256=sha(json(g.baseline));
  const held=await acquire({...g.options,execute:true});assert.equal(held.upgraded,0);assert.equal((await receipt(g,held)).parent_review_required,true);
 }
});

test('post-response unknown packet/owner/index and coding/request races preserve complete failed attempt and raw bytes',async t=>{
 for(const kind of ['assignment','partial packet','partial owner','index','new old request','new modern request']){
  const f=await fixture(t),before=await fs.readFile(path.join(f.root,'evidence/index.json'));
  const result=await acquire({...f.options,execute:true,onCheckpoint:async stage=>{
   if(stage!=='parsed')return;
   if(kind==='assignment')await assignment(f.root);if(kind==='partial packet')await assignment(f.root,{partial:true});
   if(kind==='partial owner')await fs.mkdir(path.join(f.root,'evidence/dual-review/executor.lock'));
   if(kind==='index')await fs.writeFile(path.join(f.root,'evidence/index.json'),'{partial concurrent state');
   if(kind==='new old request')await fs.appendFile(path.join(f.root,'evidence/attempts.jsonl'),JSON.stringify({uuid:ID,stage:'pmc'})+'\n');
   if(kind==='new modern request')await fs.writeFile(path.join(f.root,`evidence/dual-review/sources/${RID}.json`),json({uuid:ID,provider:'pmc'}));
  }});
  assert.equal(result.upgraded,0,kind);const saved=await receipt(f,result);assert.equal(saved.promotion_prepared,false,kind);assert.equal(saved.evidence.evidence_basis,'full_text');assert.equal(saved.captures[0].complete,true);assert.equal(saved.captures[0].sha256,sha(xml()));assert.deepEqual(await fs.readFile(path.join(f.root,'evidence/index.json')),kind==='index'?Buffer.from('{partial concurrent state'):before);
 }
});

test('current citation/identity/index/source/baseline/capture are rechecked, including after prepared receipt',async t=>{
 for(const stage of ['parsed','pre_rename'])for(const kind of ['citation','identity','index','source','baseline','capture']){
  const f=await fixture(t),before=await fs.readFile(path.join(f.root,'evidence/index.json'));let capturePath;
  const result=await acquire({...f.options,execute:true,onCheckpoint:async(current,context)=>{
   if(current!==stage)return;
   if(kind==='citation')await fs.writeFile(path.join(f.root,'data.json'),json([{...f.article,pages:'9-10'}]));
   if(kind==='identity')await fs.writeFile(path.join(f.root,'evidence/ids.json'),json({[ID]:{pmcid:'PMC99999'}}));
   if(kind==='index')await fs.writeFile(path.join(f.root,'evidence/index.json'),json({[ID]:{...f.prior,at:'changed'}}));
   if(kind==='source')await fs.appendFile(path.join(f.root,f.prior.text),'modified');
   if(kind==='baseline')await fs.appendFile(path.join(f.root,'baseline.json'),' ');
   if(kind==='capture'){capturePath=context.receiptPath.replace('.json','-response-1.xml');await fs.appendFile(path.join(f.root,capturePath),'modified');}
  }});
  assert.equal(result.upgraded,0,`${stage}/${kind}`);const saved=await receipt(f,result);assert.equal(saved.promotion_prepared,stage==='pre_rename');
  if(stage==='pre_rename')assert.match(await fs.readFile(path.join(f.root,`evidence/dual-review/sources/fulltext-proof-holds/${saved.attempt_id}.json`),'utf8'),/hold/);
  if(kind!=='index')assert.deepEqual(await fs.readFile(path.join(f.root,'evidence/index.json')),before);
 }
});

test('pre-request assignment/rate-wait races and preexisting unknown history stop before source calls',async t=>{
 for(const kind of ['selected','rate wait','missing history','invalid history','incomplete packet']){
  const f=await fixture(t);
  if(kind==='missing history')await fs.unlink(path.join(f.root,'evidence/attempts.jsonl'));
  if(kind==='invalid history')await fs.writeFile(path.join(f.root,'evidence/attempts.jsonl'),'{unfinished');
  if(kind==='incomplete packet')await assignment(f.root,{partial:true});
  const options={...f.options,execute:true,onCheckpoint:async stage=>{if(kind==='selected'&&stage==='selected')await assignment(f.root);},scheduleRequest:async()=>{if(kind==='rate wait')await assignment(f.root);}};
  if(['missing history','invalid history','incomplete packet'].includes(kind))await assert.rejects(acquire(options));
  else{const result=await acquire(options);assert.equal(result.upgraded,0);assert.equal((await receipt(f,result)).network_requested,false);}
  assert.equal(f.calls(),0,kind);
 }
});

test('symlink/corrupt source paths fail closed, and acquisition lock is shared and never stolen',async t=>{
 for(const kind of ['source symlink','dangling source','parent symlink','corrupt source','baseline symlink','lock']){
  const f=await fixture(t),source=path.join(f.root,f.prior.text);
  if(kind.includes('source')&&kind!=='corrupt source'){await fs.rename(source,path.join(f.root,'old.txt'));await fs.symlink(path.join(f.root,kind==='dangling source'?'absent':'old.txt'),source);}
  if(kind==='corrupt source')await fs.appendFile(source,'changed');
  if(kind==='parent symlink'){const d=path.join(f.root,'evidence/dual-review/sources');await fs.rename(d,path.join(f.root,'saved-sources'));await fs.symlink(path.join(f.root,'saved-sources'),d);}
  if(kind==='baseline symlink'){await fs.rename(path.join(f.root,'baseline.json'),path.join(f.root,'old-baseline.json'));await fs.symlink(path.join(f.root,'old-baseline.json'),path.join(f.root,'baseline.json'));}
  if(kind==='lock')await fs.mkdir(path.join(f.root,'evidence/dual-review/sources/acquisition.lock'));
  const before=await snapshot(f.root);
  if(['parent symlink','baseline symlink','lock'].includes(kind))await assert.rejects(acquire({...f.options,execute:true}));else assert.equal((await acquire({...f.options,execute:true})).selected.length,0);
  assert.equal(f.calls(),0);assert.deepEqual(await snapshot(f.root),before);
 }
});

test('oversize/partial transport is retained honestly and cannot promote clipped text',async t=>{
 const f=await fixture(t),before=await fs.readFile(path.join(f.root,'evidence/index.json'));
 const raw=xml({body:`<body><p>${'X'.repeat(4*1024*1024)}</p></body>`});
 const result=await acquire({...f.options,execute:true,fetchImpl:async()=>new Response(raw)}),saved=await receipt(f,result);
 assert.equal(result.upgraded,0);assert.equal(saved.captures[0].complete,false);assert.equal(saved.promotion_prepared,false);assert.equal(saved.captures[0].saved_bytes,saved.captures[0].observed_bytes);assert.equal(saved.captures[0].sha256,sha(raw));assert.equal(await fs.readFile(path.join(f.root,saved.captures[0].path),'utf8'),raw);assert.deepEqual(await fs.readFile(path.join(f.root,'evidence/index.json')),before);
});

test('source execution stays serial with one-second starts and uses the shared lock during responses',async t=>{
 const f=await fixture(t);await secondArticle(f);const starts=[];let active=0,maxActive=0,overlapChecked=false;
 const result=await acquire({...f.options,execute:true,fetchImpl:async()=>{
  starts.push(Date.now());active++;maxActive=Math.max(maxActive,active);
  if(!overlapChecked){overlapChecked=true;await assert.rejects(acquire({...f.options,execute:true}),{code:'EEXIST'});}
  active--;return new Response(xml());
 }});
 assert.equal(result.upgraded,2);assert.equal(starts.length,2);assert(starts[1]-starts[0]>=950);assert.equal(maxActive,1);
});

test('429 records exact observed Retry-After, stops before next item, and persisted cooldown prevents a restarted run without waiting',async t=>{
 const at='2026-11-15T16:00:00.000Z';
 for(const raw of ['120','Sun, 15 Nov 2026 16:03:00 GMT',null,'invalid']){
  const f=await fixture(t);await secondArticle(f);let calls=0;
  const result=await acquire({...f.options,execute:true,now:()=>at,fetchImpl:async()=>{calls++;return new Response('Rate limited',{status:429,headers:raw===null?{}:{'retry-after':raw}});}});
  assert.equal(calls,1);assert.equal(result.selected.length,1);assert.equal(result.upgraded,0);assert.equal(result.deferred.retry_after_raw,raw);
  const saved=await receipt(f,result);assert.equal(saved.rate_limit.retry_after_raw,raw);assert.equal(saved.rate_limit.observed_at,at);assert.equal(saved.captures[0].http_status,429);assert.equal(saved.captures[0].complete,false);assert.equal(saved.captures[0].saved_bytes,0);
  const expected=raw==='120'?'2026-11-15T16:02:00.000Z':raw?.startsWith('Sun,')?'2026-11-15T16:03:00.000Z':'2026-11-15T16:01:00.000Z';assert.equal(saved.rate_limit.defer_until,expected);
  const before=await snapshot(f.root),again=await acquire({...f.options,execute:true,now:()=>at,fetchImpl:async()=>{calls++;throw Error('Cooldown must prevent request');}});
  assert.equal(again.selected.length,0);assert.equal(again.deferred.defer_until,expected);assert.equal(calls,1);assert.deepEqual(await snapshot(f.root),before);
  const later=await acquire({...f.options,now:()=> '2026-11-15T16:10:00.000Z'});assert.equal(later.selected.length,1);assert.equal(later.selected[0].uuid,RID);assert.equal(calls,1);
 }
 assert.equal(retryAfter429('0',at).defer_until,at);assert.equal(retryAfter429('999999999999999999999',at).retry_after_kind,'missing_or_invalid_default');
 assert.throws(()=>retryAfter429(null,at,{defaultSeconds:86400}),/Bounded/);
});

test('actual multi-batch collector CLI stops after a synthetic 429 and prints the deferred receipt',async t=>{
 const f=await fixture(t);await secondArticle(f);
 const preload=path.join(f.root,'fixture-fetch.mjs');await fs.writeFile(preload,"globalThis.fetch=async()=>new Response('Synthetic rate limit',{status:429,headers:{'retry-after':'120'}});\n");
 const output=await promisify(execFile)(process.execPath,['--import',preload,'tools/dual-review/acquire.mjs','--root',f.root,'--provider','pmc','--verify-legacy-full-texts','--legacy-source-baseline','baseline.json','--legacy-source-baseline-sha256',f.options.legacySourceBaselineSha256,'--execute','--batches','3']);
 const rows=output.stdout.trim().split('\n').map(JSON.parse);assert.equal(rows.length,1);assert.equal(rows[0].batch,1);assert.equal(rows[0].selected,1);assert.equal(rows[0].deferred.retry_after_raw,'120');
 const files=await fs.readdir(path.join(f.root,'evidence/dual-review/sources'));assert.equal(files.filter(file=>/^[a-f0-9-]{36}\.json$/.test(file)).length,1);
});
