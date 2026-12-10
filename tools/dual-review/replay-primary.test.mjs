import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {replayPrimary} from './replay-primary.mjs';
import {collectPmcEvidence} from './pmc.mjs';
import {requestedIdentity} from '../corpus/pubmed.mjs';
import {fingerprint,verifyIndexedSource} from './source-integrity.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex'),json=x=>JSON.stringify(x,null,2)+'\n';
const ID='10000000-0000-4000-8000-000000000001',ORIGINAL='20000000-0000-4000-8000-000000000002';
const observed='2026-01-02T10:02:00.000Z',replayed='2026-11-15T15:00:00.000Z';
const xml=({doi='10.1234/choice',body='',title='Choice and responding'}={})=>`<pmc-articleset><article><front><article-meta><article-id pub-id-type="doi">${doi}</article-id><article-id pub-id-type="pmid">12345</article-id><article-id pub-id-type="pmc">54321</article-id><title-group><article-title>${title}</article-title></title-group><abstract><p>Exact complete primary abstract describing a synthetic comparison.</p></abstract></article-meta></front>${body}</article></pmc-articleset>`;
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'offline-primary-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const dir=path.join(root,'evidence/dual-review/sources');await fs.mkdir(dir,{recursive:true});
 const article={id:ID,title:'Choice and responding',doi:'10.1234/choice',pmid:'12345',year:2020,authors:['Fixture author'],pages:'1-2'},known={[ID]:{pmcid:'PMC54321'}};
 const prior={tier:'verified_abstract',source:'legacy:primary',text:'evidence/legacy.txt',sha256:sha('Earlier legacy abstract. Never a fallback.')};
 await fs.writeFile(path.join(root,'data.json'),json([article]));await fs.writeFile(path.join(root,'evidence/ids.json'),json(known));await fs.writeFile(path.join(root,'evidence/index.json'),json({[ID]:prior}));await fs.writeFile(path.join(root,prior.text),'Earlier legacy abstract. Never a fallback.');
 const raw=Buffer.from(xml()),parsed=await collectPmcEvidence({...article,metadata:known[ID]},{fetchImpl:async()=>new Response(raw),scheduleRequest:async()=>{}});
 parsed.attempts[0].attempted_at='2026-01-02T10:01:00.000Z';parsed.attempts[0].retrieved_at=observed;parsed.sources[0].retrieved_at=observed;
 const capture={url:parsed.sources[0].url,http_status:200,path:`evidence/dual-review/sources/${ORIGINAL}-response-1.xml`,sha256:sha(raw),observed_bytes:raw.length,saved_bytes:raw.length,complete:true};
 const receipt={schema_version:1,provider:'pmc',mode:'verified_abstract_to_full_text',uuid:ID,attempt_id:ORIGINAL,requested_identity:requestedIdentity({...article,metadata:known[ID]}),finished_at:'2026-01-02T10:03:00.000Z',error:null,evidence:parsed,captures:[capture],promotion_prepared:false};
 const receiptPath=`evidence/dual-review/sources/${ORIGINAL}.json`;await fs.writeFile(path.join(root,capture.path),raw);await fs.writeFile(path.join(root,receiptPath),json(receipt));
 const manifest={selected:1,rows:[{uuid:ID,receipt:receiptPath,sha256:sha(json(receipt)),promotion_prepared:false,outcomes:['verified_abstract']}]};
 const baseline={schema_version:1,purpose:'legacy_continuity_not_primary_verification',entries:{[ID]:{index_hash:fingerprint(prior),file_sha256:prior.sha256,requested_identity:receipt.requested_identity}}};
 await fs.writeFile(path.join(root,'manifest.json'),json(manifest));await fs.writeFile(path.join(root,'baseline.json'),json(baseline));
 return{root,article,known,prior,receipt,receiptPath,capture,raw,manifest,baseline,options:{root,manifest:'manifest.json',manifestSha256:sha(json(manifest)),legacySourceBaseline:'baseline.json',legacySourceBaselineSha256:sha(json(baseline)),now:()=>replayed}};
}
async function reseal(f){await fs.writeFile(path.join(f.root,f.receiptPath),json(f.receipt));f.manifest.rows[0].sha256=sha(json(f.receipt));await fs.writeFile(path.join(f.root,'manifest.json'),json(f.manifest));f.options.manifestSha256=sha(json(f.manifest));}
async function snapshot(root,relative=''){
 const result={};for(const entry of await fs.readdir(path.join(root,relative),{withFileTypes:true})){
  const file=path.join(relative,entry.name);if(entry.isDirectory())Object.assign(result,await snapshot(root,file));else result[file]=entry.isSymbolicLink()?`link:${await fs.readlink(path.join(root,file))}`:sha(await fs.readFile(path.join(root,file)));
 }return result;
}
async function assignment(root,{partial=false}={}){const dir=path.join(root,'evidence/dual-review/packets/30000000-0000-4000-8000-000000000003');await fs.mkdir(dir,{recursive:true});if(!partial)await fs.writeFile(path.join(dir,'assignment.json'),json({uuids:[ID]}));}
async function heldReceipt(f,result){return JSON.parse(await fs.readFile(path.join(f.root,result.results[0].receipt)));}

test('default dry run has genuinely zero external fetch calls and no filesystem mutation',async t=>{
 const f=await fixture(t),before=await snapshot(f.root),oldFetch=globalThis.fetch;let calls=0;
 globalThis.fetch=async()=>{calls++;throw Error('External fetch forbidden');};t.after(()=>{globalThis.fetch=oldFetch;});
 const result=await replayPrimary(f.options);
 assert.equal(result.execute,false);assert.equal(result.promoted,0);assert.equal(result.results[0].status,'eligible_dry_run');assert.equal(result.network_requested,false);assert.equal(calls,0);
 assert.deepEqual(await snapshot(f.root),before);
});

test('same-tier proof preserves originals and actual observation time, then passes existing modern integrity checks',async t=>{
 const f=await fixture(t),originals=await snapshot(f.root),oldFetch=globalThis.fetch;let externalCalls=0;
 globalThis.fetch=async()=>{externalCalls++;throw Error('External fetch forbidden during import');};t.after(()=>{globalThis.fetch=oldFetch;});
 const result=await replayPrimary({...f.options,execute:true});assert.equal(externalCalls,0);
 assert.equal(result.promoted,1);const index=JSON.parse(await fs.readFile(path.join(f.root,'evidence/index.json'))),entry=index[ID],saved=await heldReceipt(f,result);
 assert.equal(entry.tier,'verified_abstract');assert.equal(entry.source,'pmc');assert.equal(entry.identity,'offline_saved_pmc_primary_identity');assert.equal(entry.at,replayed);
 assert.equal(saved.network_requested,false);assert.equal(saved.original_observation.observed_at,observed);assert.equal(saved.replay_validation.replayed_at,replayed);
 assert.equal(saved.evidence.sources[0].retrieved_at,observed);assert.equal(saved.evidence.sources[0].replayed_at,replayed);assert.equal(saved.replay_validation.transport,'in_memory_exact_saved_xml');
 assert.equal(saved.replay_validation.in_memory_requests,1);assert.equal(saved.replay_validation.identity.verified,true);assert.equal(saved.original_observation.original_full_citation_or_index_binding_recorded,false);
 assert.deepEqual(saved.previous_index_entry,f.prior);assert.equal(saved.original_observation.receipt_sha256,originals[f.receiptPath]);assert.equal(saved.original_observation.capture.sha256,sha(f.raw));
 assert.equal(saved.evidence.attempts[0].route,'offline_pmc_capture_replay');assert.equal(saved.evidence.attempts[0].network_requested,false);
 assert.equal((await verifyIndexedSource({root:f.root,article:f.article,item:entry,metadata:f.known[ID]})).status,'modern_receipt_validated');
 assert.equal((await fs.stat(path.join(f.root,result.results[0].receipt))).mode&0o777,0o600);
 const text=await fs.readFile(path.join(f.root,entry.text),'utf8');assert.match(text,/Exact complete primary abstract/);assert.doesNotMatch(text,/Earlier legacy/);
 for(const file of [f.receiptPath,f.capture.path,f.prior.text,'data.json','evidence/ids.json','manifest.json','baseline.json'])assert.equal(sha(await fs.readFile(path.join(f.root,file))),originals[file],file);
 const before=await snapshot(f.root),again=await replayPrimary({...f.options,execute:true});assert.equal(again.promoted,0);assert.equal(again.selected.length,0);assert.deepEqual(await snapshot(f.root),before);assert.equal(externalCalls,0);
});

test('explicit reviewed manifest/baseline SHA bindings and unique receipt rows are mandatory',async t=>{
 const f=await fixture(t);
 await assert.rejects(replayPrimary({...f.options,manifestSha256:undefined}),/Explicit expected/);
 await assert.rejects(replayPrimary({...f.options,legacySourceBaseline:undefined}),/Explicit local path/);
 await fs.appendFile(path.join(f.root,'baseline.json'),' ');await assert.rejects(replayPrimary(f.options),/SHA256 mismatch/);
 await fs.writeFile(path.join(f.root,'baseline.json'),json(f.baseline));f.manifest.rows.push({...f.manifest.rows[0]});await fs.writeFile(path.join(f.root,'manifest.json'),json(f.manifest));
 await assert.rejects(replayPrimary({...f.options,manifestSha256:sha(json(f.manifest))}),/Duplicate\/conflicting/);
});

test('saved review filename and old or pending packet assignments exclude work without reading judgments',async t=>{
 for(const kind of ['assignment','pending','review']){
  const f=await fixture(t);
  if(kind==='assignment')await assignment(f.root);
  if(kind==='pending'){const d=path.join(f.root,'evidence/dual-review/packets/pending');await fs.mkdir(d,{recursive:true});await fs.writeFile(path.join(d,'packet.json'),json({assignment:{uuids:[ID]}}));}
  if(kind==='review'){const d=path.join(f.root,'evidence/dual-review/reviews/B');await fs.mkdir(d,{recursive:true});await fs.writeFile(path.join(d,`${ID}-0123456789abcdef.json`),'Never read or parse this judgment');}
  const result=await replayPrimary(f.options);assert.equal(result.selected.length,0,kind);assert.equal(result.skipped[0].reason,'ever_assigned_or_reviewed',kind);
 }
});

test('corrupt source/capture/receipt, incomplete capture and malformed fresh state fail closed',async t=>{
 for(const kind of ['source','capture','receipt','incomplete','length','malformed index','invalid UTF8 citation','baseline binding']){
  const f=await fixture(t);
  if(kind==='source')await fs.writeFile(path.join(f.root,f.prior.text),'Damaged existing legacy source');
  if(kind==='capture')await fs.appendFile(path.join(f.root,f.capture.path),'changed');
  if(kind==='receipt')await fs.appendFile(path.join(f.root,f.receiptPath),' ');
  if(kind==='incomplete'){f.receipt.captures[0].complete=false;await reseal(f);}
  if(kind==='length'){f.receipt.captures[0].saved_bytes--;await reseal(f);}
  if(kind==='malformed index')await fs.writeFile(path.join(f.root,'evidence/index.json'),'{partial');
  if(kind==='invalid UTF8 citation'){const raw=Buffer.from(json([f.article])),at=raw.indexOf('Fixture author');raw[at]=255;await fs.writeFile(path.join(f.root,'data.json'),raw);}
  if(kind==='baseline binding'){f.baseline.entries[ID].index_hash='a'.repeat(64);await fs.writeFile(path.join(f.root,'baseline.json'),json(f.baseline));f.options.legacySourceBaselineSha256=sha(json(f.baseline));}
  const before=await snapshot(f.root),result=await replayPrimary({...f.options,execute:true});assert.equal(result.promoted,0,kind);assert.equal(result.selected.length,0,kind);assert.equal(result.skipped[0].reason,'input_hold',kind);assert.deepEqual(await snapshot(f.root),before,kind);
 }
});

test('outside/traversal/absolute source pointers and leaf/parent/dangling symlinks cannot enter replay',async t=>{
 for(const kind of ['outside','traversal','absolute','capture symlink','dangling symlink','parent symlink','source symlink','manifest symlink']){
  const f=await fixture(t),file=path.join(f.root,f.capture.path);
  if(kind==='outside'||kind==='traversal'||kind==='absolute'){f.receipt.captures[0].path=kind==='outside'?'../outside.xml':kind==='traversal'?'evidence/../capture.xml':file;await reseal(f);}
  if(kind==='capture symlink'||kind==='dangling symlink'){await fs.rename(file,path.join(f.root,'raw.xml'));await fs.symlink(kind==='capture symlink'?path.join(f.root,'raw.xml'):path.join(f.root,'absent.xml'),file);}
  if(kind==='parent symlink'){const dir=path.join(f.root,'evidence/dual-review/sources');await fs.rename(dir,path.join(f.root,'saved-sources'));await fs.symlink(path.join(f.root,'saved-sources'),dir);}
  if(kind==='source symlink'){await fs.rename(path.join(f.root,f.prior.text),path.join(f.root,'legacy.txt'));await fs.symlink(path.join(f.root,'legacy.txt'),path.join(f.root,f.prior.text));}
  if(kind==='manifest symlink'){await fs.rename(path.join(f.root,'manifest.json'),path.join(f.root,'actual-manifest.json'));await fs.symlink(path.join(f.root,'actual-manifest.json'),path.join(f.root,'manifest.json'));await assert.rejects(replayPrimary(f.options),/Symlink/);continue;}
  const result=await replayPrimary(f.options);assert.equal(result.promoted,0,kind);assert.equal(result.selected.length,0,kind);assert.equal(result.skipped[0].reason,'input_hold',kind);
 }
});

test('fresh strict parser rejection or a different tier cannot fall back to stored text',async t=>{
 for(const raw of [xml({doi:'10.1234/wrong'}),xml({body:'<body><p>Actual whole body now present.</p></body>'}),'<broken']){
  const f=await fixture(t),bytes=Buffer.from(raw);await fs.writeFile(path.join(f.root,f.capture.path),bytes);
  Object.assign(f.receipt.captures[0],{sha256:sha(bytes),observed_bytes:bytes.length,saved_bytes:bytes.length});f.receipt.evidence.attempts[0].content_hash=sha(bytes);f.receipt.evidence.sources[0].response_content_hash=sha(bytes);await reseal(f);
  const before=await fs.readFile(path.join(f.root,'evidence/index.json')),result=await replayPrimary({...f.options,execute:true});
  assert.equal(result.promoted,0);assert.equal(result.results[0].status,'held');assert.match(result.results[0].reason,/Fresh primary replay/);
  assert.deepEqual(await fs.readFile(path.join(f.root,'evidence/index.json')),before);const saved=await heldReceipt(f,result);assert.equal(saved.promotion_prepared,false);assert.equal(saved.network_requested,false);assert.notEqual(saved.replay_validation.outcome,'verified_abstract');
 }
});

test('new assignment and unknown post-parse packet/owner/index retain complete held proof with unchanged pointer',async t=>{
 for(const kind of ['new assignment','incomplete packet','incomplete owner','malformed index']){
  const f=await fixture(t),before=await fs.readFile(path.join(f.root,'evidence/index.json'));
  const result=await replayPrimary({...f.options,execute:true,onCheckpoint:async stage=>{
   if(stage!=='parsed')return;
   if(kind==='new assignment')await assignment(f.root);
   if(kind==='incomplete packet')await assignment(f.root,{partial:true});
   if(kind==='incomplete owner')await fs.mkdir(path.join(f.root,'evidence/dual-review/executor.lock'));
   if(kind==='malformed index')await fs.writeFile(path.join(f.root,'evidence/index.json'),'{concurrent partial index');
  }});
  assert.equal(result.promoted,0,kind);assert.equal(result.results[0].status,'held',kind);
  assert.deepEqual(await fs.readFile(path.join(f.root,'evidence/index.json')),kind==='malformed index'?Buffer.from('{concurrent partial index'):before,kind);
  const saved=await heldReceipt(f,result);assert.equal(saved.evidence.evidence_basis,'verified_abstract');assert.equal(saved.replay_validation.identity.verified,true);assert.equal(saved.promotion_prepared,false);assert.equal(saved.original_observation.capture.sha256,sha(f.raw));assert.equal(saved.promotion_hold,'offline_replay_hold');
 }
});

test('pre-parse guard blocks a newly reserved UUID before any parser-shaped request',async t=>{
 const f=await fixture(t),before=await fs.readFile(path.join(f.root,'evidence/index.json'));
 const result=await replayPrimary({...f.options,execute:true,onCheckpoint:async stage=>{if(stage==='selected')await assignment(f.root);}});
 assert.equal(result.promoted,0);assert.equal(result.results[0].status,'held');assert.match(result.results[0].reason,/New coding assignment/);
 const saved=await heldReceipt(f,result);assert.equal(saved.replay_validation,undefined);assert.equal(saved.evidence,undefined);assert.equal(saved.original_observation.capture.sha256,sha(f.raw));assert.deepEqual(await fs.readFile(path.join(f.root,'evidence/index.json')),before);
});

test('current citation/IDs/index/source/original capture and proof-manifest changes are rechecked after parse',async t=>{
 for(const kind of ['citation','identity','index','source','capture','receipt','manifest','baseline']){
  const f=await fixture(t),before=await fs.readFile(path.join(f.root,'evidence/index.json'));
  const result=await replayPrimary({...f.options,execute:true,onCheckpoint:async stage=>{
   if(stage!=='parsed')return;
   if(kind==='citation')await fs.writeFile(path.join(f.root,'data.json'),json([{...f.article,pages:'2-3'}]));
   if(kind==='identity')await fs.writeFile(path.join(f.root,'evidence/ids.json'),json({[ID]:{pmcid:'PMC99999'}}));
   if(kind==='index')await fs.writeFile(path.join(f.root,'evidence/index.json'),json({[ID]:{...f.prior,note:'new pointer'}}));
   if(kind==='source')await fs.appendFile(path.join(f.root,f.prior.text),'changed');
   if(kind==='capture')await fs.appendFile(path.join(f.root,f.capture.path),'changed');
   if(kind==='receipt')await fs.appendFile(path.join(f.root,f.receiptPath),' ');
   if(kind==='manifest'||kind==='baseline')await fs.appendFile(path.join(f.root,`${kind}.json`),' ');
  }});
  assert.equal(result.promoted,0,kind);assert.equal(result.results[0].status,'held',kind);assert.equal((await heldReceipt(f,result)).evidence.evidence_basis,'verified_abstract',kind);
  if(kind!=='index')assert.deepEqual(await fs.readFile(path.join(f.root,'evidence/index.json')),before,kind);
  else assert.equal(JSON.parse(await fs.readFile(path.join(f.root,'evidence/index.json')))[ID].note,'new pointer');
 }
});

test('final prepared-proof guards retain the immutable attempt and any competing pointer',async t=>{
 for(const kind of ['assignment','capture','unrelated index']){
  const f=await fixture(t),before=await fs.readFile(path.join(f.root,'evidence/index.json'));
  const result=await replayPrimary({...f.options,execute:true,onCheckpoint:async stage=>{
   if(stage!=='pre_rename')return;
   if(kind==='assignment')await assignment(f.root);
   if(kind==='capture')await fs.appendFile(path.join(f.root,f.capture.path),'late corruption');
   if(kind==='unrelated index')await fs.writeFile(path.join(f.root,'evidence/index.json'),json({[ID]:f.prior,other:{tier:'title_only',note:'concurrent addition'}}));
  }});
  assert.equal(result.promoted,0,kind);assert.equal(result.results[0].status,'held',kind);const saved=await heldReceipt(f,result);assert.equal(saved.promotion_prepared,true);assert.equal(saved.evidence.sources[0].identity.verified,true);
  const hold=JSON.parse(await fs.readFile(path.join(f.root,`evidence/dual-review/sources/replay-holds/${saved.attempt_id}.json`)));assert.ok(hold.hold);assert.equal(hold.network_requested,false);
  if(kind!=='unrelated index')assert.deepEqual(await fs.readFile(path.join(f.root,'evidence/index.json')),before,kind);else assert.equal(JSON.parse(await fs.readFile(path.join(f.root,'evidence/index.json'))).other.note,'concurrent addition');
 }
});

test('shared writer lock blocks overlapping replay or a live source collector; dry run remains read-only',async t=>{
 const f=await fixture(t);let release,entered;const wait=new Promise(resolve=>{release=resolve;}),ready=new Promise(resolve=>{entered=resolve;});
 const active=replayPrimary({...f.options,execute:true,onCheckpoint:async stage=>{if(stage==='selected'){entered();await wait;}}});await ready;
 try{await assert.rejects(replayPrimary({...f.options,execute:true}),{code:'EEXIST'});assert.equal((await replayPrimary(f.options)).results[0].status,'eligible_dry_run');}finally{release();}
 assert.equal((await active).promoted,1);await assert.rejects(fs.lstat(path.join(f.root,'evidence/dual-review/sources/acquisition.lock')),{code:'ENOENT'});
});
