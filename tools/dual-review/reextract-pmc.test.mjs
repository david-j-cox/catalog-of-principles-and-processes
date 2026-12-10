import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {createHash} from 'node:crypto';import {pathToFileURL} from 'node:url';
import {reextractPmc} from './reextract-pmc.mjs';import {collectPmcEvidence} from './pmc.mjs';import {requestedIdentity} from '../corpus/pubmed.mjs';import {fingerprint,identityHash,verifyIndexedSource} from './source-integrity.mjs';import {localCitationHash} from './local-pdf.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex'),json=x=>JSON.stringify(x,null,2)+'\n',ID='10000000-0000-4000-8000-000000000001',RID='20000000-0000-4000-8000-000000000002';
const observed='2026-01-02T10:02:00.000Z',reextracted='2026-11-15T17:00:00.000Z',GAP='quiz_answer_underlining_unavailable_in_saved_primary_xml';
const xml=({body='Actual complete primary body.',doi='10.1234/choice'}={})=>`<pmc-articleset><article><front><article-meta><article-id pub-id-type="doi">${doi}</article-id><article-id pub-id-type="pmid">12345</article-id><article-id pub-id-type="pmc">54321</article-id><title-group><article-title>Choice and responding</article-title></title-group><abstract><p>Exact primary abstract.</p></abstract></article-meta></front><body><p>${body}</p></body><back><ref-list><ref><p>Bibliography excluded.</p></ref></ref-list><app-group><app id="A1"><label>Appendix A</label><p>Press F or J.</p></app><app id="A2"><label>Appendix B</label><title>Correct answers are underscored</title><p>Question 1</p><list><list-item><p>First option</p></list-item><list-item><p>Second option</p></list-item></list></app></app-group><fn-group><fn id="N1"><p>Scientific clarification.</p></fn></fn-group></back></article></pmc-articleset>`;
async function fixture(t,{raw=xml()}={}){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'reextract-pmc-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));await fs.mkdir(path.join(root,'evidence/dual-review/sources'),{recursive:true});
 const article={id:ID,title:'Choice and responding',doi:'10.1234/choice',pmid:'12345',authors:['Fixture author'],year:2020,pages:'1-2'},known={[ID]:{pmcid:'PMC54321'}},identity=requestedIdentity({...article,metadata:known[ID]});
 const old='Original library source retained.',prior={tier:'full_text',source:'library',text:'evidence/library.txt',sha256:sha(old),chars:old.length};
 const parsed=await collectPmcEvidence({...article,metadata:known[ID]},{scheduleRequest:async()=>{},fetchImpl:async()=>new Response(raw)});assert.equal(parsed.evidence_basis,'full_text');
 // Explicit synthetic historical body-only extraction, never a real source edit.
 const source=parsed.sources[0];source.text=source.text.slice(0,source.text.indexOf('[back/')).trimEnd().replace('reference_lists_not_extracted','back_matter_not_extracted');source.content_hash=sha(source.text);source.retrieved_at=observed;source.source_id=sha(`full_text\n${source.url}\n${source.content_hash}`);source.extraction_gaps=['structured_text_not_lossless_paper_coverage','back_matter_not_extracted'];
 parsed.attempts[0].retrieved_at=observed;parsed.gaps=source.extraction_gaps;
 const capture={url:source.url,http_status:200,path:`evidence/dual-review/sources/${RID}-response-1.xml`,sha256:sha(raw),observed_bytes:Buffer.byteLength(raw),saved_bytes:Buffer.byteLength(raw),complete:true};
 const receiptPath=`evidence/dual-review/sources/${RID}.json`,entry={tier:'full_text',source:'pmc',identity:'pmcid+title+all_supplied_identifiers',identity_hash:identityHash({...article,metadata:known[ID]}),text:`evidence/dual-review/sources/${ID}-original.txt`,sha256:source.content_hash,chars:source.text.length,at:observed,source_url:source.url,acquisition_receipt:receiptPath,redistribution:{allowed:false,license:null}};
 const original={schema_version:1,provider:'pmc',mode:'legacy_full_text_primary_proof',uuid:ID,attempt_id:RID,actor:'tool:original-collector-fixture',network_requested:true,promotion_prepared:true,error:null,requested_identity:identity,current_binding:{citation_hash:localCitationHash(article)},previous_index_entry:prior,new_index_entry:entry,evidence:parsed,captures:[capture],finished_at:observed};
 const baseline={schema_version:1,purpose:'legacy_continuity_not_primary_verification',entries:{[ID]:{index_hash:fingerprint(prior),file_sha256:prior.sha256,requested_identity:identity}}},baselineSha=sha(json(baseline));
 const manifest={schema_version:1,purpose:'offline_pmc_full_text_reextraction',legacy_continuity_baseline:{path:'baseline.json',sha256:baselineSha},reextraction_parser_sha256:sha(await fs.readFile(new URL('./pmc.mjs',import.meta.url))),rows:[{uuid:ID,receipt:receiptPath,receipt_sha256:sha(json(original)),current_index_hash:fingerprint(entry),current_citation_hash:localCitationHash(article),requested_identity_hash:fingerprint(identity),capture:{path:capture.path,sha256:capture.sha256},inspection_gaps:[GAP]}]};
 for(const[file,value]of Object.entries({'data.json':json([article]),'evidence/ids.json':json(known),'evidence/index.json':json({[ID]:entry}),[prior.text]:old,[entry.text]:source.text,[receiptPath]:json(original),[capture.path]:raw,'baseline.json':json(baseline),'manifest.json':json(manifest)}))await fs.writeFile(path.join(root,file),value);
 return{root,article,known,prior,entry,original,receiptPath,capture,raw,manifest,baseline,options:{root,manifest:'manifest.json',manifestSha256:sha(json(manifest)),legacySourceBaseline:'baseline.json',legacySourceBaselineSha256:baselineSha,now:()=>reextracted}};
}
async function reseal(f){await fs.writeFile(path.join(f.root,f.receiptPath),json(f.original));f.manifest.rows[0].receipt_sha256=sha(json(f.original));await fs.writeFile(path.join(f.root,'manifest.json'),json(f.manifest));f.options.manifestSha256=sha(json(f.manifest));}
async function snapshot(root,relative=''){const out={};for(const e of await fs.readdir(path.join(root,relative),{withFileTypes:true})){const f=path.join(relative,e.name);if(e.isDirectory())Object.assign(out,await snapshot(root,f));else out[f]=e.isSymbolicLink()?`link:${await fs.readlink(path.join(root,f))}`:sha(await fs.readFile(path.join(root,f)));}return out;}
async function assignment(root,{partial=false}={}){const d=path.join(root,'evidence/dual-review/packets',RID);await fs.mkdir(d,{recursive:true});if(!partial)await fs.writeFile(path.join(d,'assignment.json'),json({uuids:[ID]}));}
async function saved(f,result){return JSON.parse(await fs.readFile(path.join(f.root,result.results[0].receipt)));}

test('dry-run genuinely has zero external fetches or filesystem changes and carries explicit unrecoverable quiz gap without inferred answers',async t=>{
 const f=await fixture(t),before=await snapshot(f.root),old=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;throw Error('External network forbidden');};t.after(()=>{globalThis.fetch=old;});
 const result=await reextractPmc(f.options);assert.equal(result.results[0].status,'eligible_dry_run');assert.equal(result.promoted,0);assert.equal(result.network_requested,false);assert.equal(calls,0);assert(result.results[0].coverage.gaps.includes(GAP));assert(result.results[0].coverage.new_source.chars>f.entry.chars);assert.deepEqual(await snapshot(f.root),before);
});

test('offline promotion preserves all original artifacts/observation/actor, exact new code snapshots and immutable modern source chain; exact retry is idempotent',async t=>{
 const f=await fixture(t),before=await snapshot(f.root),old=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;throw Error('External network forbidden');};t.after(()=>{globalThis.fetch=old;});
 const result=await reextractPmc({...f.options,execute:true}),r=await saved(f,result);assert.equal(result.promoted,1);assert.equal(calls,0);assert.equal(r.network_requested,false);assert.equal(r.original_observation.actor,f.original.actor);assert.equal(r.original_observation.observed_at,observed);assert.equal(r.reextraction_validation.at,reextracted);assert.equal(r.reextraction_validation.in_memory_requests,1);assert.deepEqual(r.previous_index_entry,f.entry);assert.deepEqual(r.legacy_origin_index_entry,f.prior);
 assert.equal(r.original_observation.receipt_sha256,before[f.receiptPath]);assert.equal(r.original_observation.capture.sha256,sha(f.raw));assert.equal(r.evidence.sources[0].retrieved_at,observed);assert.equal(r.evidence.sources[0].reextracted_at,reextracted);assert.equal(r.evidence.attempts[0].network_requested,false);assert.equal(r.evidence.attempts[0].route,'offline_pmc_full_text_reextraction');
 const entry=JSON.parse(await fs.readFile(path.join(f.root,'evidence/index.json')))[ID],text=await fs.readFile(path.join(f.root,entry.text),'utf8');assert.match(text,/\[back\/app-group\[1\]\/app\[1\]\/p\[1\]\]\nPress F or J\./);assert.match(text,/Scientific clarification/);assert(text.includes(GAP));assert.match(text,/First option/);assert.match(text,/Second option/);assert.doesNotMatch(text,/Bibliography excluded|Original library source|correct answer is|First option is correct/i);assert.equal(r.coverage.concatenated,false);assert.equal(r.coverage.truncated,false);
 assert.equal((await verifyIndexedSource({root:f.root,article:f.article,item:entry,metadata:f.known[ID]})).status,'modern_receipt_validated');assert.deepEqual(entry.redistribution,{allowed:false,license:null});
 assert.equal(r.code_snapshots.length,3);for(const artifact of r.code_snapshots){assert.equal(sha(await fs.readFile(path.join(f.root,artifact.path))),artifact.sha256);assert.equal((await fs.stat(path.join(f.root,artifact.path))).mode&0o777,0o600);}
 assert.equal(r.code_snapshots.find(a=>a.path.endsWith('/pmc.mjs')).sha256,r.code.primary_parser_sha256);
 for(const file of [f.receiptPath,f.capture.path,f.entry.text,f.prior.text,'data.json','evidence/ids.json','manifest.json','baseline.json'])assert.equal(sha(await fs.readFile(path.join(f.root,file))),before[file],file);
 const after=await snapshot(f.root),again=await reextractPmc({...f.options,execute:true});assert.equal(again.selected.length,0);assert.equal(again.skipped[0].reason,'already_reextracted_exact_manifest');assert.deepEqual(await snapshot(f.root),after);assert.equal(calls,0);
});

test('manifest, baseline, parser version and exact UUID/row bindings are explicit and bounded',async t=>{
 for(const kind of ['missing hash','missing baseline','parser drift','duplicate row','unknown id','unknown inspection gap','too many rows']){
  const f=await fixture(t),o={...f.options};
  if(kind==='missing hash')o.manifestSha256=undefined;if(kind==='missing baseline')o.legacySourceBaseline=undefined;if(kind==='unknown id')o.ids=['30000000-0000-4000-8000-000000000003'];
  if(kind==='parser drift')f.manifest.reextraction_parser_sha256='a'.repeat(64);if(kind==='duplicate row')f.manifest.rows.push({...f.manifest.rows[0]});if(kind==='unknown inspection gap')f.manifest.rows[0].inspection_gaps.push('inferred_answer_key');if(kind==='too many rows')f.manifest.rows=Array(6).fill(f.manifest.rows[0]);
  await fs.writeFile(path.join(f.root,'manifest.json'),json(f.manifest));if(kind!=='missing hash')o.manifestSha256=sha(json(f.manifest));
  const before=await snapshot(f.root);await assert.rejects(reextractPmc(o),undefined,kind);assert.deepEqual(await snapshot(f.root),before);
 }
});

test('old/pending assignment and saved review exclude without reading any judgments',async t=>{
 for(const kind of ['assignment','pending','review']){const f=await fixture(t);if(kind==='assignment')await assignment(f.root);if(kind==='pending'){await assignment(f.root,{partial:true});await fs.writeFile(path.join(f.root,`evidence/dual-review/packets/${RID}/packet.json`),json({assignment:{uuids:[ID]}}));}if(kind==='review'){const d=path.join(f.root,'evidence/dual-review/reviews/B');await fs.mkdir(d,{recursive:true});await fs.writeFile(path.join(d,`${ID}-0123456789abcdef.json`),'Never inspect this judgment');}const before=await snapshot(f.root),r=await reextractPmc({...f.options,execute:true});assert.equal(r.selected.length,0);assert.equal(r.skipped[0].reason,'ever_assigned_or_reviewed');assert.deepEqual(await snapshot(f.root),before);}
});

test('raw/source/receipt/citation/identity corruption and source symlinks are input holds preserving originals',async t=>{
 for(const kind of ['capture','source','legacy source','receipt','citation','identity','capture symlink','source symlink','parent symlink']){
  const f=await fixture(t);
  if(kind==='capture')await fs.appendFile(path.join(f.root,f.capture.path),'changed');if(kind==='source')await fs.appendFile(path.join(f.root,f.entry.text),'changed');if(kind==='legacy source')await fs.appendFile(path.join(f.root,f.prior.text),'changed');if(kind==='receipt')await fs.appendFile(path.join(f.root,f.receiptPath),' ');if(kind==='citation')await fs.writeFile(path.join(f.root,'data.json'),json([{...f.article,pages:'9-10'}]));if(kind==='identity')await fs.writeFile(path.join(f.root,'evidence/ids.json'),json({[ID]:{pmcid:'PMC99999'}}));
  if(kind.endsWith('symlink')&&kind!=='parent symlink'){const file=path.join(f.root,kind==='capture symlink'?f.capture.path:f.entry.text);await fs.rename(file,path.join(f.root,'original-artifact'));await fs.symlink(path.join(f.root,'original-artifact'),file);}
  if(kind==='parent symlink'){const d=path.join(f.root,'evidence/dual-review/sources');await fs.rename(d,path.join(f.root,'original-sources'));await fs.symlink(path.join(f.root,'original-sources'),d);}
  const before=await snapshot(f.root);
  if(kind==='parent symlink')await assert.rejects(reextractPmc({...f.options,execute:true}));else{const r=await reextractPmc({...f.options,execute:true});assert.equal(r.selected.length,0,kind);assert.equal(r.skipped[0].reason,'input_hold',kind);}
  assert.deepEqual(await snapshot(f.root),before,kind);
 }
});

test('pre-parse/post-parse/pre-rename assignment and unknown packet/index/owner states preserve complete original chain',async t=>{
 for(const stage of ['selected','parsed','pre_rename'])for(const kind of ['assignment','partial packet','partial owner','index']){
  const f=await fixture(t),before=await fs.readFile(path.join(f.root,'evidence/index.json'));
  const result=await reextractPmc({...f.options,execute:true,onCheckpoint:async at=>{if(at!==stage)return;if(kind==='assignment')await assignment(f.root);if(kind==='partial packet')await assignment(f.root,{partial:true});if(kind==='partial owner')await fs.mkdir(path.join(f.root,'evidence/dual-review/executor.lock'));if(kind==='index')await fs.writeFile(path.join(f.root,'evidence/index.json'),'{partial concurrent index');}});
  assert.equal(result.promoted,0,stage+'/'+kind);const r=await saved(f,result);assert.equal(r.promotion_prepared,stage==='pre_rename');assert.equal(r.original_observation.receipt_sha256,f.manifest.rows[0].receipt_sha256);assert.equal(r.original_observation.capture.sha256,sha(f.raw));if(stage!=='selected')assert.equal(r.evidence.evidence_basis,'full_text');
  if(stage==='pre_rename')assert.match(await fs.readFile(path.join(f.root,`evidence/dual-review/sources/reextraction-holds/${r.attempt_id}.json`),'utf8'),/hold/);
  assert.deepEqual(await fs.readFile(path.join(f.root,'evidence/index.json')),kind==='index'?Buffer.from('{partial concurrent index'):before);
 }
});

test('all current citation/identity/index/original/capture/manifest/baseline and prepared text/receipt/code snapshot bytes recheck before rename',async t=>{
 for(const stage of ['parsed','pre_rename'])for(const kind of ['citation','identity','index','source','capture','original receipt','manifest','baseline',...(stage==='pre_rename'?['new text','new receipt','code snapshot']:[])]){
  const f=await fixture(t),before=await fs.readFile(path.join(f.root,'evidence/index.json'));
  const r=await reextractPmc({...f.options,execute:true,onCheckpoint:async(at,context)=>{if(at!==stage)return;
   if(kind==='citation')await fs.writeFile(path.join(f.root,'data.json'),json([{...f.article,pages:'9-10'}]));if(kind==='identity')await fs.writeFile(path.join(f.root,'evidence/ids.json'),json({[ID]:{pmcid:'PMC99999'}}));if(kind==='index')await fs.writeFile(path.join(f.root,'evidence/index.json'),json({[ID]:{...f.entry,at:'changed'}}));
   const file={'source':f.entry.text,capture:f.capture.path,'original receipt':f.receiptPath,manifest:'manifest.json',baseline:'baseline.json'}[kind];if(file)await fs.appendFile(path.join(f.root,file),' ');
   if(['new text','new receipt','code snapshot'].includes(kind)){const prepared=JSON.parse(await fs.readFile(path.join(f.root,context.receiptPath))),file=kind==='new text'?prepared.new_index_entry.text:kind==='new receipt'?context.receiptPath:prepared.code_snapshots[0].path;await fs.appendFile(path.join(f.root,file),' ');}
  }});
  assert.equal(r.promoted,0,stage+'/'+kind);assert.equal(r.results[0].status,'held',stage+'/'+kind);if(kind!=='index')assert.deepEqual(await fs.readFile(path.join(f.root,'evidence/index.json')),before);
 }
});

test('actual parser code drift after fresh load is held using an isolated module tree, never real code edits',async t=>{
 const f=await fixture(t),codeRoot=path.join(f.root,'isolated-code');await fs.mkdir(path.join(codeRoot,'tools/dual-review'),{recursive:true});await fs.cp(new URL('../corpus',import.meta.url),path.join(codeRoot,'tools/corpus'),{recursive:true});
 for(const file of ['reextract-pmc.mjs','pmc.mjs','local-pdf.mjs','source-integrity.mjs'])await fs.copyFile(new URL(file,import.meta.url),path.join(codeRoot,'tools/dual-review',file));await fs.symlink(path.resolve('node_modules'),path.join(codeRoot,'node_modules'));
 const {reextractPmc:isolated}=await import(pathToFileURL(path.join(codeRoot,'tools/dual-review/reextract-pmc.mjs'))),before=await fs.readFile(path.join(f.root,'evidence/index.json'));
 const result=await isolated({...f.options,execute:true,onCheckpoint:async stage=>{if(stage==='parsed')await fs.appendFile(path.join(codeRoot,'tools/dual-review/pmc.mjs'),'\n// isolated drift\n');}});
 assert.equal(result.promoted,0);assert.match(result.results[0].reason,/Pinned primary\/identity parser changed/);assert.deepEqual(await fs.readFile(path.join(f.root,'evidence/index.json')),before);assert.equal((await saved(f,result)).evidence.evidence_basis,'full_text');
});

test('annotated text limit rejects whole source when required inspection metadata pushes otherwise valid parser text over limit',async t=>{
 const probe=await collectPmcEvidence({title:'Choice and responding',doi:'10.1234/choice',pmid:'12345',pmcid:'PMC54321'},{scheduleRequest:async()=>{},fetchImpl:async()=>new Response(xml({body:'X'}))});
 const overhead=probe.sources[0].text.length-1,raw=xml({body:'X'.repeat(499980-overhead)}),f=await fixture(t,{raw}),before=await fs.readFile(path.join(f.root,'evidence/index.json'));
 const result=await reextractPmc({...f.options,execute:true});assert.equal(result.promoted,0);assert.match(result.results[0].reason,/Annotated primary text exceeds source limit/);assert.deepEqual(await fs.readFile(path.join(f.root,'evidence/index.json')),before);
});

test('source writer lock cannot overlap another collector, while dry run stays read-only',async t=>{
 const f=await fixture(t);await fs.mkdir(path.join(f.root,'evidence/dual-review/sources/acquisition.lock'));const before=await snapshot(f.root);await assert.rejects(reextractPmc({...f.options,execute:true}),{code:'EEXIST'});assert.equal((await reextractPmc(f.options)).results[0].status,'eligible_dry_run');assert.deepEqual(await snapshot(f.root),before);
});
