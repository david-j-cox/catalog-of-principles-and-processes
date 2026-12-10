// Offline operational fixtures, not scientific/human submissions or Codex calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync,spawn} from 'node:child_process';
import {schema,dispatchPairs,finalizeExecutorLock,createExecutorLock,saveExecutorOwner} from './run.mjs';
import {RETRY_BINDINGS,reserveAutomaticRetry,reserveStartupRetry,retryBindingKey} from './startup-retry.candidate.mjs';
import {cleanPartialTrace,pinPartialBaseline,partialProcessGroupExited,inspectPartialAttempt,reservePartialRetry,checkPartialRetry,recordPartialRetryLink,recordPartialRetryCompletion,runWithBoundedRecovery} from './partial-retry.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex'),H='a'.repeat(64);
const canonical=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const errorText='Reviewer has 1 rejected and 0 missing rows; 19 valid originals preserved';
const benign="Reading additional input from stdin...\n2026-11-14T15:38:53Z  WARN codex_skills::interface: ignoring interface.icon_small: icon path with '..' must resolve under plugin assets/\n";
const tick=()=>new Promise(r=>setImmediate(r));
const put=(file,value)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,typeof value==='string'?value:JSON.stringify(value),{mode:0o600});};
function fixture(t){
 const runtime=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'partial-retry-unit-')));t.after(()=>fs.rmSync(runtime,{recursive:true,force:true}));
 const assignment_id=randomUUID(),ids=Array.from({length:20},()=>randomUUID()),records=ids.map((id,i)=>({uuid:id,title:`Synthetic article${i}`,evidence_hash:H,citation_hash:H,vocabulary_hash:H,protocol_hash:H,codebook_hash:H,evidence_tier:'verified_abstract',evidence:'Synthetic immutable packet evidence.'}));
 const packet={assignment:{assignment_id,pass:'A',created_at:'2026-11-15T17:59:00Z',evidence_chars:records.reduce((n,r)=>n+r.evidence.length,0),oversized_single_article:false,uuids:ids,vocabulary_hash:H,protocol_hash:H,codebook_hash:H},vocabulary:{Shaping:'process'},codebook:{labels:{Shaping:{unresolved_boundary:false}}},protocol:'Synthetic fixture protocol.',records};
 const folder=path.join(runtime,'packets',assignment_id),execution=path.join(runtime,'executions',assignment_id),job={assignment_id,pass:'A',uuids:ids,packet:path.join(folder,'packet.json'),output:path.join(folder,'output.jsonl')};
 const reviewer_id='codex-'+randomUUID(),thread=randomUUID();
 const reviews=records.map(r=>({...Object.fromEntries(RETRY_BINDINGS.map(k=>[k,r[k]])),pass:'A',assignment_id,reviewer_id,article_kind:'empirical',disposition:'provisional',labels:[{term:'Shaping',kind:'process',role:'focal',finding:'implemented',locator:'Synthetic methods',support:'Synthetic support.'}],candidates:[],gaps:['Fixture abstract only.'],empty_reasons:{processes:'',principles:'No established relationship.',other_tags:'No other tag.'},inspected_coverage:'Synthetic fixture abstract.'}));
 reviews[19].labels.push({...reviews[19].labels[0],role:'comparison',locator:'Synthetic phase2'});const answer={reviews};
 const receipt={assignment_id,reviewer_id,started_at:'2026-11-15T18:00:00Z',finished_at:'2026-11-15T18:01:00Z',status:'partial_rejected',ingested:19,process_group_pid:12345,thread_ids:[thread],rejected:[{line:20,uuid:ids[19],reason:'Duplicate affirmative label'}],missing_uuids:[],error:errorText,supervisor:{reason:'complete',child_closed:true,process_group_pid:12345,process_group_exited:true,exit_code:0,exit_signal:null,signal_errors:[],timeout_kind:null}};
 const cmd={id:'cmd1',type:'command_execution',command:'cat packet.json',aggregated_output:'',exit_code:null,status:'in_progress'};
 const events=[{type:'thread.started',thread_id:thread},{type:'turn.started'},{type:'item.started',item:cmd},{type:'item.completed',item:{...cmd,status:'completed',exit_code:0,aggregated_output:'Fixture packet.'}},{type:'item.completed',item:{id:'final',type:'agent_message',text:JSON.stringify(answer)}},{type:'turn.completed',usage:{input_tokens:100,cached_input_tokens:0,output_tokens:100}}];
 const validation={assignment_id,expected:20,valid_uuids:ids.slice(0,19),rejected:receipt.rejected,missing_uuids:[]};
 put(job.packet,packet);put(path.join(folder,'assignment.json'),packet.assignment);put(path.join(folder,'packet-seal.json'),{sha256:H});put(job.output,reviews.map(r=>JSON.stringify(r)).join('\n')+'\n');
 put(path.join(execution,'receipt.json'),receipt);put(path.join(execution,'answer.json'),answer);put(path.join(execution,'schema.json'),schema(packet,reviewer_id));put(path.join(execution,'validation.json'),validation);put(path.join(execution,'valid-only.jsonl'),reviews.slice(0,19).map(r=>JSON.stringify(r)).join('\n')+'\n');put(path.join(execution,'events.jsonl'),events.map(e=>JSON.stringify(e)).join('\n')+'\n');put(path.join(execution,'stderr.log'),benign);
 const proof={eligible:true,family:'single_duplicate_affirmative_term',proof_sha256:H,original_assignment_id:assignment_id,pass:'A',uuids:[ids[19]],staged_originals:19,original_reviewer_id:reviewer_id,original_thread_ids:[thread],selected_bindings:[Object.fromEntries(RETRY_BINDINGS.map(k=>[k,records[19][k]]))],artifact_hashes:{fixture:H}};
 proof.artifact_hashes=Object.fromEntries([...fs.readdirSync(execution).map(p=>path.join(execution,p)),...fs.readdirSync(folder).map(p=>path.join(folder,p))].map(p=>[path.relative(runtime,p),hash(fs.readFileSync(p))]));
 const inspect=extra=>inspectPartialAttempt(job,runtime,{root:runtime,groupExited:()=>true,schemaFactory:schema,inspectAuthoritative:async()=>proof,...extra});
 return{runtime,job,packet,receipt,answer,events,proof,execution,folder,inspect,saveReceipt:()=>put(path.join(execution,'receipt.json'),receipt),saveEvents:()=>put(path.join(execution,'events.jsonl'),events.map(e=>JSON.stringify(e)).join('\n')+'\n')};
}
const startupAttempt=()=>({receipt:{status:'failed',error:'Reviewer timed out',finished_at:'now',ingested:0,supervisor:{reason:'timeout',child_closed:true,process_group_exited:true}},eventsText:'{"type":"thread.started","thread_id":"old"}\n{"type":"turn.started"}\n',stderrText:benign,answerExists:false,outputExists:false,validationExists:false});

test('clean20/19/one-duplicate proof is pinned without changing any original artifact',async t=>{
 const f=fixture(t),before=hash(fs.readFileSync(path.join(f.execution,'answer.json'))),a=await f.inspect();assert.equal(a.eligible,true);assert.equal(a.budgetPacket.records.length,1);assert.equal(a.budgetPacket.records[0].uuid,f.job.uuids[19]);assert.equal(hash(fs.readFileSync(path.join(f.execution,'answer.json'))),before);
});
for(const diagnostic of ['usage limit exceeded','OAuth refresh failed','HTTP429','unknown warning','2026-11-15 WARN codex_core::shell_snapshot: Failed to delete shell snapshot: NotFound'])test(`unknown/auth/capacity/software diagnostic denies before Python: ${diagnostic}`,async t=>{
 const f=fixture(t);put(path.join(f.execution,'stderr.log'),benign+diagnostic+'\n');let calls=0;assert.equal(await f.inspect({inspectAuthoritative:()=>{calls++;return f.proof;}}),null);assert.equal(calls,0);
});
for(const mutation of ['noexit','nonzero','signal','pid','retry','missing','tworejected','differenterror','thread','unstaged'])test(`strict original scope rejects ${mutation}`,async t=>{
 const f=fixture(t);if(mutation==='noexit')f.receipt.supervisor.process_group_exited=false;if(mutation==='nonzero')f.receipt.supervisor.exit_code=1;if(mutation==='signal')f.receipt.supervisor.exit_signal='SIGTERM';if(mutation==='pid')f.receipt.process_group_pid=999;if(mutation==='retry'){f.packet.assignment.retry_of=randomUUID();put(f.job.packet,f.packet);}if(mutation==='missing')f.receipt.missing_uuids=[f.job.uuids[0]];if(mutation==='tworejected')f.receipt.rejected.push({...f.receipt.rejected[0]});if(mutation==='differenterror')f.receipt.rejected[0].reason='Duplicate UUID in output';if(mutation==='thread')f.receipt.thread_ids.push('other');if(mutation==='unstaged')f.receipt.ingested=18;f.saveReceipt();assert.equal(await f.inspect(),null);
});
for(const mutation of ['late-error','late-thread','failed-turn','unpaired','command-nonzero','command-status','extra-event-field','extra-item-field','changed-command','missing-final-newline','changed-final-answer'])test(`known completed trace excludes ${mutation}`,async t=>{
 const f=fixture(t);if(mutation==='late-error')f.events.push({type:'error',message:'capacity'});if(mutation==='late-thread')f.events.push({type:'thread.started',thread_id:'other'});if(mutation==='failed-turn')f.events.at(-1).type='turn.failed';if(mutation==='unpaired')f.events.splice(2,1);if(mutation==='command-nonzero')f.events[3].item.exit_code=1;if(mutation==='command-status')f.events[3].item.status='failed';if(mutation==='extra-event-field')f.events[3].unknown=true;if(mutation==='extra-item-field')f.events[3].item.unknown=true;if(mutation==='changed-command')f.events[3].item.command='unknown';if(mutation==='changed-final-answer')f.events[4].item.text='{"reviews":[]}';f.saveEvents();if(mutation==='missing-final-newline')put(path.join(f.execution,'events.jsonl'),fs.readFileSync(path.join(f.execution,'events.jsonl'),'utf8').trimEnd());assert.equal(await f.inspect(),null);
});
for(const which of ['schema','proof-binding','proof-reviewer','proof-ids','python-error','artifact-race','symlink','duplicate-json'])test(`pinned schema/authority/artifact guard ${which}`,async t=>{
 const f=fixture(t);let inspectAuthoritative=async()=>f.proof;
 if(which==='schema'){const s=JSON.parse(fs.readFileSync(path.join(f.execution,'schema.json')));s.unknown=true;put(path.join(f.execution,'schema.json'),s);}
 if(which==='proof-binding')f.proof.selected_bindings[0].citation_hash='b'.repeat(64);if(which==='proof-reviewer')f.proof.original_reviewer_id='other';if(which==='proof-ids')f.proof.uuids=[f.job.uuids[0]];if(which==='python-error')inspectAuthoritative=()=>{throw Error('Other nonduplicate criterion failed');};if(which==='artifact-race')inspectAuthoritative=()=>{put(path.join(f.execution,'answer.json'),{reviews:[]});return f.proof;};if(which==='symlink'){const p=path.join(f.execution,'answer.json');fs.renameSync(p,p+'.real');fs.symlinkSync(p+'.real',p);}if(which==='duplicate-json')put(path.join(f.execution,'receipt.json'),'{"status":"partial_rejected","status":"complete"}');assert.equal(await f.inspect({inspectAuthoritative}),null);
});

test('both automatic families share historical immutable binding/pass budget in either order',async t=>{
 for(const first of ['startup','partial']){const f=fixture(t),a=await f.inspect(),packet=a.budgetPacket;const one=first==='startup'?reserveStartupRetry(packet,{runtime:f.runtime}):reservePartialRetry(a,{runtime:f.runtime});assert.equal(one.allowed,true);const marker=path.join(f.runtime,'startup-retries','bindings',one.keys[0]+'.json'),before=fs.readFileSync(marker,'utf8');const denied=first==='startup'?reservePartialRetry(a,{runtime:f.runtime}):reserveStartupRetry(packet,{runtime:f.runtime});assert.equal(denied.allowed,false);assert.equal(fs.readFileSync(marker,'utf8'),before);assert.equal(fs.statSync(marker).mode&0o777,0o600);assert.equal(reserveStartupRetry({...packet,assignment:{...packet.assignment,pass:'B'}},{runtime:f.runtime}).allowed,true);for(const key of ['evidence_hash','citation_hash','protocol_hash','codebook_hash','vocabulary_hash'])assert.notEqual(retryBindingKey(packet.records[0],'A'),retryBindingKey({...packet.records[0],[key]:'b'.repeat(64)},'A'));}
});
for(const which of ['runtime','startup-retries','bindings','dangling-marker','unknown-marker'])test(`shared budget fails closed for ${which}`,async t=>{
 const f=fixture(t),a=await f.inspect(),outside=fs.mkdtempSync(path.join(os.tmpdir(),'partial-outside-'));t.after(()=>fs.rmSync(outside,{recursive:true,force:true}));
 if(which==='runtime'){const link=f.runtime+'-alias';fs.symlinkSync(f.runtime,link);t.after(()=>fs.unlinkSync(link));assert.throws(()=>reservePartialRetry(a,{runtime:link}),/runtime/);}
 else if(['startup-retries','bindings'].includes(which)){const p=path.join(f.runtime,'startup-retries',...(which==='bindings'?['bindings']:[]));fs.mkdirSync(path.dirname(p),{recursive:true});fs.symlinkSync(outside,p);assert.throws(()=>reservePartialRetry(a,{runtime:f.runtime}),/Unsafe/);assert.deepEqual(fs.readdirSync(outside),[]);}
 else{const p=path.join(f.runtime,'startup-retries','bindings');fs.mkdirSync(p,{recursive:true});const key=retryBindingKey(a.budgetPacket.records[0],'A'),marker=path.join(p,key+'.json');if(which==='dangling-marker'){fs.symlinkSync(path.join(outside,'missing'),marker);assert.equal(reservePartialRetry(a,{runtime:f.runtime}).allowed,false);}else assert.throws(()=>reservePartialRetry(a,{runtime:f.runtime,lstatSync:file=>{if(file===marker)throw Object.assign(Error('unknown'),{code:'EACCES'});return fs.lstatSync(file);}}),/unknown/);}
});
test('partial reservation failure consumes successful markers and never refunds or repeats',t=>{
 const f=fixture(t),packet={assignment:f.packet.assignment,records:f.packet.records.slice(0,2)};let writes=0;
 assert.throws(()=>reserveAutomaticRetry(packet,{runtime:f.runtime,family:'partial_duplicate_term',writeFileSync:(...args)=>{if(++writes===2)throw Error('synthetic disk failure');fs.writeFileSync(...args);}}),/disk failure/);
 assert.equal(reserveStartupRetry(packet,{runtime:f.runtime}).allowed,false);assert.equal(fs.readdirSync(path.join(f.runtime,'startup-retries','bindings')).length,1);
});
function callbacks(f,a,calls){return{inspectAttempt:()=>a,reserve:()=>reservePartialRetry(a,{runtime:f.runtime}),createRetry:()=>({...f.job,assignment_id:randomUUID(),retry_of:f.job.assignment_id,uuids:a.proof.uuids}),recordLink:(...args)=>recordPartialRetryLink(...args,f.runtime),recordCompletion:()=>calls.push('completion'),preflightRetry:()=>{}};}
test('one fresh blind subset attempt stays same logical job; originals and actual IDs retained',async t=>{
 const f=fixture(t),a=await f.inspect(),calls=[],events=[],before=fs.readFileSync(path.join(f.execution,'receipt.json'));const result=await runWithBoundedRecovery(f.job,undefined,{runAttempt:async job=>{calls.push(job.assignment_id);if(job.assignment_id===f.job.assignment_id)throw Error(errorText);return'complete';},partial:callbacks(f,a,calls),onRecovered:event=>events.push(event)});
 assert.equal(result,'complete');assert.equal(calls.length,3);assert.notEqual(calls[0],calls[1]);assert.equal(calls[2],'completion');assert.equal(events[0].family,'single_duplicate_affirmative_term');assert.equal(events[0].uuids.length,1);assert.deepEqual(fs.readFileSync(path.join(f.execution,'receipt.json')),before);const links=fs.readdirSync(path.join(f.runtime,'partial-retries','links'));const link=JSON.parse(fs.readFileSync(path.join(f.runtime,'partial-retries','links',links[0])));assert.equal(link.original_reviewer_id,f.receipt.reviewer_id);assert.equal(link.original_thread_ids[0],f.receipt.thread_ids[0]);assert.equal(link.uuids.length,1);
});
for(const second of ['Reviewer timed out',errorText,'usage limit exceeded'])test(`fresh partial attempt failure never enters either recovery again: ${second}`,async t=>{
 const f=fixture(t),a=await f.inspect();let executions=0,startupInspections=0;await assert.rejects(runWithBoundedRecovery(f.job,undefined,{runAttempt:async()=>{if(++executions===1)throw Error(errorText);throw Error(second);},partial:callbacks(f,a,[]),startup:{inspectAttempt:()=>{startupInspections++;return startupAttempt();}}}));assert.equal(executions,2);assert.equal(startupInspections,0);
});
test('a startup retry that ends partial cannot enter partial recovery',async t=>{
 const f=fixture(t);let executions=0,partialInspections=0;await assert.rejects(runWithBoundedRecovery(f.job,undefined,{runAttempt:async()=>{throw Error(++executions===1?'Reviewer timed out':errorText);},startup:{inspectAttempt:startupAttempt,reserve:()=>reserveStartupRetry(f.packet,{runtime:f.runtime}),createRetry:()=>({...f.job,assignment_id:randomUUID(),retry_of:f.job.assignment_id}),recordLink:()=>{}},partial:{inspectAttempt:()=>{partialInspections++;}}}),/19 valid/);assert.equal(executions,2);assert.equal(partialInspections,0);
});
for(const boundary of ['before-inspection','after-inspection','after-reserve','after-create','after-link','after-preflight'])test(`sibling failure or cancellation at ${boundary} stops before fresh child`,async t=>{
 const f=fixture(t),a=await f.inspect(),controller=new AbortController();let allowed=boundary!=='before-inspection',runs=0;const c=callbacks(f,a,[]);if(boundary==='after-inspection')c.inspectAttempt=()=>{allowed=false;return a;};if(boundary==='after-reserve'){const save=c.reserve;c.reserve=(...args)=>{const r=save(...args);controller.abort();return r;};}if(boundary==='after-create'){const save=c.createRetry;c.createRetry=(...args)=>{const r=save(...args);allowed=false;return r;};}if(boundary==='after-link'){const save=c.recordLink;c.recordLink=(...args)=>{save(...args);allowed=false;};}if(boundary==='after-preflight')c.preflightRetry=()=>{allowed=false;};await assert.rejects(runWithBoundedRecovery(f.job,controller.signal,{runAttempt:async()=>{runs++;throw Error(errorText);},partial:c,shouldRetry:()=>allowed}));assert.equal(runs,1);
});
test('dispatcher keeps original UUID reservation and max3 while fresh subset and healthy siblings run',async t=>{
 const f=fixture(t),a=await f.inspect(),started=[],controls=new Map(),excluded=[];let pairs=0;
 const run=dispatchPairs({workers:3,maxBatches:2,nextPair:blocked=>{excluded.push(blocked);if(++pairs===1)return{A:f.job,B:{...f.job,assignment_id:randomUUID(),pass:'B'}};return{A:{assignment_id:randomUUID(),pass:'A',uuids:[randomUUID()]}};},runJob:(job,signal,recovery)=>runWithBoundedRecovery(job,signal,{shouldRetry:recovery.allowStartupRetry,runAttempt:task=>{started.push(task);if(task.assignment_id===f.job.assignment_id)return Promise.reject(Error(errorText));return new Promise(resolve=>controls.set(task.assignment_id,resolve));},partial:job.assignment_id===f.job.assignment_id?callbacks(f,a,[]):undefined})});
 await tick();await tick();assert.equal(started.length,4);assert.equal(started.filter(x=>x.retry_of).length,1);assert.equal(started.find(x=>x.retry_of).uuids.length,1);assert.ok(f.job.uuids.every(id=>excluded[1].includes(id)));assert.equal(controls.size,3);for(const done of controls.values())done('done');await run;
});
test('separate logical completion requires exact actually staged validated fresh row and identity',async t=>{
 const f=fixture(t),a=await f.inspect(),done=completedFixture(f,a),before=fs.readFileSync(path.join(f.execution,'receipt.json'));
 await recordPartialRetryCompletion(f.job,done.retry,a,f.runtime,{groupExited:()=>true,schemaFactory:schema,validateAuthoritative:()=>done.validation});assert.deepEqual(fs.readFileSync(path.join(f.execution,'receipt.json')),before);
 const saved=JSON.parse(fs.readFileSync(path.join(f.runtime,'partial-retries','completions',done.retry.assignment_id+'.json')));assert.equal(saved.original_status,'partial_rejected');assert.equal(saved.retry_reviewer_id,done.receipt.reviewer_id);assert.equal(saved.retry_thread_ids[0],done.receipt.thread_ids[0]);assert.equal(saved.fresh_validated_review.review_hash,hash(canonical(done.row)));
});
function freshPacket(f,a){
 const assignment_id=randomUUID(),folder=path.join(f.runtime,'packets',assignment_id),record=a.budgetPacket.records[0],assignment={...f.packet.assignment,assignment_id,created_at:new Date().toISOString(),uuids:a.proof.uuids,evidence_chars:[...record.evidence].length,oversized_single_article:false,retry_of:f.job.assignment_id};
 const packet={...f.packet,assignment,records:[record]};put(path.join(folder,'packet.json'),packet);put(path.join(folder,'assignment.json'),assignment);put(path.join(folder,'packet-seal.json'),{sha256:H});put(path.join(folder,'partial-recovery.json'),{private:'Original proof stays out of blind packet.'});
 const info={assignment_id,retry_of:f.job.assignment_id,pass:'A',records:1,uuids:a.proof.uuids,packet:path.join(folder,'packet.json'),output:path.join(folder,'output.jsonl'),operational_receipt:path.join(folder,'partial-recovery.json'),operational_receipt_sha256:hash(fs.readFileSync(path.join(folder,'partial-recovery.json')))};
 const check=()=>({eligible:true,proof_sha256:a.proof.proof_sha256,original_assignment_id:f.job.assignment_id,retry_assignment_id:assignment_id,pass:'A',uuids:a.proof.uuids});
 return{info,packet,folder,check};
}
test('fresh preflight verifies blind copied source/method and authoritative same-current proof',async t=>{
 const f=fixture(t),a=await f.inspect(),fresh=freshPacket(f,a);const checked=await checkPartialRetry(f.job,fresh.info,a,f.runtime,{checkAuthoritative:fresh.check});assert.equal(checked.eligible,true);const serialized=fs.readFileSync(fresh.info.packet,'utf8');assert.equal(serialized.includes(f.receipt.reviewer_id),false);assert.equal(serialized.includes('Duplicate affirmative'),false);assert.equal(serialized.includes(f.receipt.thread_ids[0]),false);
});
for(const mutation of ['source','method','hint','existing-output','existing-execution','authority-source-race','authority-assignment-race','fresh-file-race','old-file-race','ops-hash'])test(`fresh pre-dispatch race fails closed: ${mutation}`,async t=>{
 const f=fixture(t),a=await f.inspect(),fresh=freshPacket(f,a);let checkAuthoritative=fresh.check;
 if(mutation==='source'){fresh.packet.records[0]={...fresh.packet.records[0],evidence:'Changed source.'};put(fresh.info.packet,fresh.packet);}if(mutation==='method'){fresh.packet.protocol+=' changed';put(fresh.info.packet,fresh.packet);}if(mutation==='hint'){fresh.packet.old_answer=f.answer;put(fresh.info.packet,fresh.packet);}if(mutation==='existing-output')put(fresh.info.output,'already ran');if(mutation==='existing-execution')fs.mkdirSync(path.join(f.runtime,'executions',fresh.info.assignment_id));if(mutation==='authority-source-race')checkAuthoritative=()=>{throw Error('Current source changed');};if(mutation==='authority-assignment-race')checkAuthoritative=()=>{throw Error('Another same-pass reservation');};if(mutation==='fresh-file-race')checkAuthoritative=()=>{put(fresh.info.packet,{});return fresh.check();};if(mutation==='old-file-race')checkAuthoritative=()=>{put(path.join(f.execution,'validation.json'),{});return fresh.check();};if(mutation==='ops-hash')put(fresh.info.operational_receipt,{changed:true});
 await assert.rejects(checkPartialRetry(f.job,fresh.info,a,f.runtime,{checkAuthoritative}));
});
test('authoritative preflight failure after immutable link prevents fresh reviewer dispatch',async t=>{
 const f=fixture(t),a=await f.inspect();let runs=0;const c=callbacks(f,a,[]);c.createRetry=()=>freshPacket(f,a).info;c.preflightRetry=(job,retry,attempt)=>checkPartialRetry(job,retry,attempt,f.runtime,{checkAuthoritative:()=>{throw Error('New selected assignment raced after link');}});await assert.rejects(runWithBoundedRecovery(f.job,undefined,{runAttempt:async()=>{runs++;throw Error(errorText);},partial:c}),/raced after link/);assert.equal(runs,1);assert.equal(fs.readdirSync(path.join(f.runtime,'partial-retries','links')).length,1);assert.equal(fs.readdirSync(path.join(f.runtime,'startup-retries','bindings')).length,1);
});
for(const mutation of ['reused-command-id','command-after-final'])test(`completed trace denies ${mutation}`,async t=>{
 const f=fixture(t);if(mutation==='reused-command-id'){const started=structuredClone(f.events[2]),completed=structuredClone(f.events[3]);f.events.splice(4,0,started,completed);}else f.events.splice(4,0,f.events.splice(2,2)[0]);f.saveEvents();assert.equal(await f.inspect(),null);
});

test('end-to-end authoritative Python inspect/mint/check and Node blind subset preflight, temp only',async t=>{
 const env={...process.env,PYTHONDONTWRITEBYTECODE:'1',PYTHONPATH:path.resolve('tools/dual-review')};
 const python=code=>execFileSync('python3',['-c',code],{stdio:['ignore','pipe','pipe'],encoding:'utf8',env,maxBuffer:8*1024*1024});
 const made=JSON.parse(python(`import json,pathlib
from test_partial_recovery import PartialRecoveryTests
case=PartialRecoveryTests();case.setUp();case.temp._finalizer.detach()
root=case.root.resolve()
(root/'configured-baseline.json').write_text(json.dumps(case.review.legacy_baseline))
(root/'node-fixture-state.json').write_text(json.dumps({'legacy_baseline':case.review.legacy_baseline}))
print(json.dumps({'root':str(root),'runtime':str(case.review.runtime.resolve()),'info':case.info,'reviewer':case.reviewer}))`));
 t.after(()=>fs.rmSync(made.root,{recursive:true,force:true}));
 const baselinePin=pinPartialBaseline(made.root,'configured-baseline.json');env.CATALOG_LEGACY_SOURCE_BASELINE=baselinePin.path;env.CATALOG_LEGACY_SOURCE_BASELINE_SHA256=baselinePin.sha256;
 const job={...made.info},runtime=made.runtime,execution=path.join(runtime,'executions',job.assignment_id),oldPacket=JSON.parse(fs.readFileSync(job.packet));
 put(path.join(execution,'schema.json'),schema(oldPacket,made.reviewer));
 // Exact unmodified CLI copies make HERE/ROOT point at the isolated synthetic dataset.
 const cliDir=path.join(made.root,'tools','dual-review');fs.mkdirSync(cliDir,{recursive:true});
 for(const name of ['review.py','partial_recovery.py','source_integrity.py','protocol.md']){const original=fs.readFileSync(path.join('tools','dual-review',name)),file=path.join(cliDir,name);fs.writeFileSync(file,original,{mode:0o600});assert.equal(hash(fs.readFileSync(file)),hash(original));}
 env.CATALOG_SOURCE_INTEGRITY='1';
 const actualCli=(command,args)=>JSON.parse(execFileSync('python3',[path.join(cliDir,'review.py'),'--runtime',runtime,command,...args],{stdio:['ignore','pipe','pipe'],encoding:'utf8',env,maxBuffer:8*1024*1024}));
 const cli=(kind,...args)=>kind==='inspect'?actualCli('inspect-partial',['--execution',execution]):kind==='mint'?actualCli('retry-partial',['--execution',execution,'--proof-sha256',args[0]]):actualCli('check-partial',['--execution',execution,'--proof-sha256',args[0],'--retry-packet',args[1]]);
 assert.throws(()=>actualCli('inspect-partial',['--execution',made.root]));assert.throws(()=>actualCli('retry-partial',['--execution',execution,'--proof-sha256','a'.repeat(64),'--ids','caller-must-not-select']));
 const launchBaselineBytes=fs.readFileSync(baselinePin.path);fs.writeFileSync(baselinePin.path,Buffer.concat([launchBaselineBytes,Buffer.from('\n')]));assert.equal(await inspectPartialAttempt(job,runtime,{root:made.root,groupExited:()=>true,schemaFactory:schema,inspectAuthoritative:()=>cli('inspect')}),null);fs.writeFileSync(baselinePin.path,launchBaselineBytes);
 const a=await inspectPartialAttempt(job,runtime,{root:made.root,groupExited:()=>true,schemaFactory:schema,inspectAuthoritative:()=>cli('inspect')});assert.equal(a?.eligible,true);assert.equal(a.proof.staged_originals,19);
 const rawBefore=fs.readFileSync(path.join(execution,'answer.json')),receiptBefore=fs.readFileSync(path.join(execution,'receipt.json'));
 const reservation=reservePartialRetry(a,{runtime});assert.equal(reservation.allowed,true);
 const retry=cli('mint',a.proof.proof_sha256);assert.equal(retry.records,1);assert.equal(retry.retry_of,job.assignment_id);
 recordPartialRetryLink(job,retry,a,reservation,runtime);
 const checked=await checkPartialRetry(job,retry,a,runtime,{checkAuthoritative:(_execution,proof,packet)=>cli('check',proof,packet)});assert.equal(checked.eligible,true);
 assert.deepEqual(fs.readFileSync(path.join(execution,'answer.json')),rawBefore);assert.deepEqual(fs.readFileSync(path.join(execution,'receipt.json')),receiptBefore);
 const fresh=JSON.parse(fs.readFileSync(retry.packet));assert.deepEqual(fresh.records,a.budgetPacket.records);assert.equal(fresh.records.length,1);for(const key of ['protocol','vocabulary','codebook'])assert.deepEqual(fresh[key],oldPacket[key]);assert.equal(JSON.stringify(fresh).includes(made.reviewer),false);assert.equal(JSON.stringify(fresh).includes('Duplicate affirmative label'),false);
 assert.equal(reserveStartupRetry(a.budgetPacket,{runtime}).allowed,false);
 // A weekly unrelated article may join; selected fresh binding must still pass.
 const data=JSON.parse(fs.readFileSync(path.join(made.root,'data.json')));data.push({id:randomUUID(),title:'Unrelated new weekly fixture'});put(path.join(made.root,'data.json'),data);
 await checkPartialRetry(job,retry,a,runtime,{checkAuthoritative:(_execution,proof,packet)=>cli('check',proof,packet)});
 // The configured baseline's raw bytes/path are proof, even if parsed values match.
 const baselinePath=path.join(made.root,'configured-baseline.json'),baselineBytes=fs.readFileSync(baselinePath);
 fs.writeFileSync(baselinePath,Buffer.concat([baselineBytes,Buffer.from('\n')]));await assert.rejects(checkPartialRetry(job,retry,a,runtime,{checkAuthoritative:(_execution,proof,packet)=>cli('check',proof,packet)}));fs.writeFileSync(baselinePath,baselineBytes);
 fs.renameSync(baselinePath,baselinePath+'.real');fs.symlinkSync(path.basename(baselinePath)+'.real',baselinePath);await assert.rejects(checkPartialRetry(job,retry,a,runtime,{checkAuthoritative:(_execution,proof,packet)=>cli('check',proof,packet)}));fs.unlinkSync(baselinePath);fs.renameSync(baselinePath+'.real',baselinePath);
 // A selected source mutation after packet creation must not reach a reviewer.
 const index=JSON.parse(fs.readFileSync(path.join(made.root,'evidence/index.json'))),selected=a.proof.uuids[0];put(path.join(made.root,index[selected].text),'Changed synthetic selected source');
 await assert.rejects(checkPartialRetry(job,retry,a,runtime,{checkAuthoritative:(_execution,proof,packet)=>cli('check',proof,packet)}));
 assert.equal(fs.existsSync(path.join(runtime,'executions',retry.assignment_id)),false);
});

function completedFixture(f,a){
 const fresh=freshPacket(f,a),retry=fresh.info,folder=path.join(f.runtime,'executions',retry.assignment_id),receipt={...f.receipt,assignment_id:retry.assignment_id,reviewer_id:'codex-'+randomUUID(),thread_ids:[randomUUID()],status:'complete',ingested:1,rejected:[],missing_uuids:[]};delete receipt.error;
 // An independently authored synthetic valid row, not a repaired real answer.
 const row={...f.answer.reviews[0],...Object.fromEntries(RETRY_BINDINGS.map(k=>[k,a.budgetPacket.records[0][k]])),assignment_id:retry.assignment_id,reviewer_id:receipt.reviewer_id,labels:[{term:'Shaping',kind:'process',role:'focal',finding:'implemented',locator:'Independent synthetic section',support:'Independent synthetic support.'}]},answer={reviews:[row]},events=structuredClone(f.events);events[0].thread_id=receipt.thread_ids[0];events[4].item.text=JSON.stringify(answer);
 const validation={assignment_id:retry.assignment_id,expected:1,valid_uuids:a.proof.uuids,rejected:[],missing_uuids:[]};
 put(path.join(folder,'receipt.json'),receipt);put(path.join(folder,'answer.json'),answer);put(path.join(folder,'schema.json'),schema(fresh.packet,receipt.reviewer_id));put(path.join(folder,'events.jsonl'),events.map(e=>JSON.stringify(e)).join('\n')+'\n');put(path.join(folder,'stderr.log'),benign);put(path.join(folder,'validation.json'),validation);put(path.join(folder,'valid-only.jsonl'),JSON.stringify(row)+'\n');put(retry.output,JSON.stringify(row)+'\n');
 const staged=path.join(f.runtime,'reviews','A',row.uuid+'-'+hash(canonical(row)).slice(0,16)+'.json');put(staged,{assignment:fresh.packet.assignment,review:row,review_hash:hash(canonical(row))});
 return{retry,row,receipt,validation,folder,staged};
}
for(const mutation of ['missing-staged','wrong-staged','different-uuid','different-reviewer','duplicate-term','unknown-stderr','strict-authority-failure','after-authority-race'])test(`logical completion must not overstate fresh result: ${mutation}`,async t=>{
 const f=fixture(t),a=await f.inspect(),done=completedFixture(f,a);let validateAuthoritative=()=>done.validation;
 if(mutation==='missing-staged')fs.unlinkSync(done.staged);if(mutation==='wrong-staged')put(done.staged,{});if(mutation==='different-uuid'){done.row.uuid=randomUUID();put(path.join(done.folder,'answer.json'),{reviews:[done.row]});}if(mutation==='different-reviewer'){done.row.reviewer_id='other';put(path.join(done.folder,'answer.json'),{reviews:[done.row]});}if(mutation==='duplicate-term'){done.row.labels.push({...done.row.labels[0]});put(path.join(done.folder,'answer.json'),{reviews:[done.row]});}if(mutation==='unknown-stderr')put(path.join(done.folder,'stderr.log'),benign+'Unknown warning\n');if(mutation==='strict-authority-failure')validateAuthoritative=()=>({assignment_id:done.retry.assignment_id,expected:1,valid_uuids:[],rejected:[{uuid:done.row.uuid,reason:'Duplicate affirmative label'}],missing_uuids:[]});if(mutation==='after-authority-race')validateAuthoritative=()=>{put(done.staged,{});return done.validation;};
 await assert.rejects(recordPartialRetryCompletion(f.job,done.retry,a,f.runtime,{groupExited:()=>true,schemaFactory:schema,validateAuthoritative}));assert.equal(fs.existsSync(path.join(f.runtime,'partial-retries','completions',done.retry.assignment_id+'.json')),false);
});

test('Python strictly ingests fresh synthetic one-row context before Node records logical completion',async t=>{
 const env={...process.env,PYTHONDONTWRITEBYTECODE:'1',PYTHONPATH:path.resolve('tools/dual-review')};
 const made=JSON.parse(execFileSync('python3',['-c',`import json
from test_partial_recovery import PartialRecoveryTests
case=PartialRecoveryTests();case.setUp();case.temp._finalizer.detach();root=case.root.resolve()
(root/'configured-baseline.json').write_text(json.dumps(case.review.legacy_baseline))
(root/'node-state.json').write_text(json.dumps({'legacy_baseline':case.review.legacy_baseline}))
print(json.dumps({'root':str(root),'runtime':str(case.review.runtime.resolve()),'info':case.info,'reviewer':case.reviewer}))`],{stdio:['ignore','pipe','pipe'],encoding:'utf8',env}));
 t.after(()=>fs.rmSync(made.root,{recursive:true,force:true}));const baselinePin=pinPartialBaseline(made.root,'configured-baseline.json');env.CATALOG_LEGACY_SOURCE_BASELINE=baselinePin.path;env.CATALOG_LEGACY_SOURCE_BASELINE_SHA256=baselinePin.sha256;const runtime=made.runtime,job=made.info,execution=path.join(runtime,'executions',job.assignment_id),original=fs.readFileSync(path.join(execution,'answer.json'));
 put(path.join(execution,'schema.json'),schema(JSON.parse(fs.readFileSync(job.packet)),made.reviewer));
 const call=(kind,...args)=>JSON.parse(execFileSync('python3',['-c',`import json,pathlib,sys,os
from review import Review
import partial_recovery
root=pathlib.Path(sys.argv[1]);os.environ['CATALOG_LEGACY_SOURCE_BASELINE']=str(root/'configured-baseline.json');r=Review(root,integrity=True,legacy_baseline=json.loads((root/'node-state.json').read_text())['legacy_baseline']);kind=sys.argv[2];execution=sys.argv[3]
if kind=='inspect':v=partial_recovery.inspect_partial(r,execution)
elif kind=='mint':v=partial_recovery.retry_partial(r,execution,sys.argv[4])
elif kind=='check':v=partial_recovery.check_partial(r,execution,sys.argv[4],sys.argv[5])
elif kind=='ingest':v=r.ingest(sys.argv[4],sys.argv[5])
elif kind=='validate':v=r.validate_output(sys.argv[4],sys.argv[5])
else:raise ValueError('Unknown fixture command')
print(json.dumps(v))`,made.root,kind,execution,...args],{stdio:['ignore','pipe','pipe'],encoding:'utf8',env,maxBuffer:8*1024*1024}));
 const attempt=await inspectPartialAttempt(job,runtime,{root:made.root,groupExited:()=>true,schemaFactory:schema,inspectAuthoritative:()=>call('inspect')});assert.equal(attempt?.eligible,true);reservePartialRetry(attempt,{runtime});const retry=call('mint',attempt.proof.proof_sha256);recordPartialRetryLink(job,retry,attempt,{keys:[retryBindingKey(attempt.budgetPacket.records[0],'A')]},runtime);await checkPartialRetry(job,retry,attempt,runtime,{checkAuthoritative:(_e,p,packet)=>call('check',p,packet)});
 const packet=JSON.parse(fs.readFileSync(retry.packet)),source=packet.records[0],reviewer='codex-offline-synthetic-'+randomUUID(),thread='offline-synthetic-'+randomUUID();
 // New independently authored synthetic answer; no old invalid row is deduplicated.
 const row={...Object.fromEntries(RETRY_BINDINGS.map(k=>[k,source[k]])),pass:'A',assignment_id:retry.assignment_id,reviewer_id:reviewer,article_kind:'empirical',disposition:'supported',labels:[{term:'Shaping',kind:'process',role:'focal',finding:'implemented',locator:'Synthetic Methods',support:'Synthetic successive approximation criteria.'}],candidates:[],gaps:[],empty_reasons:{processes:'',principles:'No established relation.',other_tags:'No substantial measure.'},inspected_coverage:'Synthetic Methods and Results only.'};
 const folder=path.join(runtime,'executions',retry.assignment_id),answer={reviews:[row]},events=[{type:'thread.started',thread_id:thread},{type:'turn.started'},{type:'item.completed',item:{id:'fresh-final',type:'agent_message',text:JSON.stringify(answer)}},{type:'turn.completed',usage:{input_tokens:1,cached_input_tokens:0,output_tokens:1}}];
 put(retry.output,JSON.stringify(row)+'\n');put(path.join(folder,'answer.json'),answer);put(path.join(folder,'schema.json'),schema(packet,reviewer));put(path.join(folder,'events.jsonl'),events.map(e=>JSON.stringify(e)).join('\n')+'\n');put(path.join(folder,'stderr.log'),benign);
 assert.equal(call('ingest',retry.packet,retry.output).ingested,1);const validation=call('validate',retry.packet,retry.output);put(path.join(folder,'validation.json'),validation);put(path.join(folder,'valid-only.jsonl'),JSON.stringify(row)+'\n');
 put(path.join(folder,'receipt.json'),{assignment_id:retry.assignment_id,status:'complete',reviewer_id:reviewer,thread_ids:[thread],ingested:1,rejected:[],missing_uuids:[],process_group_pid:12346,supervisor:{reason:'complete',child_closed:true,process_group_pid:12346,process_group_exited:true,exit_code:0,exit_signal:null,signal_errors:[],timeout_kind:null}});
 const lock=path.join(runtime,'executor.lock'),owner={pid:process.pid,process_groups:[{process_group_pid:12346,process_group_exited:true,child_closed:true}]};createExecutorLock(lock,owner);
 const heldRow=fs.readdirSync(path.join(runtime,'reviews','A')).find(n=>n.startsWith(row.uuid+'-')),savedRowPath=path.join(runtime,'reviews','A',heldRow),savedRowBytes=fs.readFileSync(savedRowPath);
 const noteUnprovedGroup=state=>{owner.process_groups[0]={...owner.process_groups[0],...state};saveExecutorOwner(lock,owner);};
 await assert.rejects(recordPartialRetryCompletion(job,retry,attempt,runtime,{groupExited:()=>false,onUnprovedGroup:noteUnprovedGroup,schemaFactory:schema,validateAuthoritative:(task,output)=>call('validate',task.packet,output)}));assert.equal(finalizeExecutorLock(lock,owner),false);assert.equal(JSON.parse(fs.readFileSync(path.join(lock,'owner.json'))).status,'cleanup_required');assert.deepEqual(fs.readFileSync(savedRowPath),savedRowBytes);assert.equal(fs.existsSync(path.join(runtime,'partial-retries','completions',retry.assignment_id+'.json')),false);
 // A later explicitly proved fixture exit permits completion/cleanup; no row repair.
 owner.process_groups[0].process_group_exited=true;
 await recordPartialRetryCompletion(job,retry,attempt,runtime,{groupExited:()=>true,schemaFactory:schema,validateAuthoritative:(task,output)=>call('validate',task.packet,output)});assert.equal(finalizeExecutorLock(lock,owner),true);
 assert.equal(fs.readdirSync(path.join(runtime,'reviews','A')).length,20);assert.equal(JSON.parse(fs.readFileSync(path.join(execution,'receipt.json'))).status,'partial_rejected');assert.deepEqual(fs.readFileSync(path.join(execution,'answer.json')),original);const complete=JSON.parse(fs.readFileSync(path.join(runtime,'partial-retries','completions',retry.assignment_id+'.json')));assert.equal(complete.retry_reviewer_id,reviewer);assert.equal(complete.retry_thread_ids[0],thread);assert.equal(complete.retry_ingested,1);
});

for(const code of ['ESRCH','EPERM','EACCES','EINVAL','unknown'])test(`actual process-group probe treats only ESRCH as absence: ${code}`,()=>{
 let checked;const result=partialProcessGroupExited(12345,{kill:(pid,signal)=>{checked={pid,signal};throw Object.assign(Error('injected native probe'),{code});}});assert.deepEqual(checked,{pid:-12345,signal:0});assert.equal(result,code==='ESRCH');
});
test('group probe rejects live/invalid/unsupported states',()=>{
 assert.equal(partialProcessGroupExited(12345,{kill:()=>{}}),false);for(const pid of [0,-1,null,'123',NaN])assert.equal(partialProcessGroupExited(pid),false);assert.equal(partialProcessGroupExited(12345,{platform:'win32'}),false);
});
for(const state of ['live','unknown','throw','changed-after-proof'])test(`original eligibility requires current group exit proof: ${state}`,async t=>{
 const f=fixture(t);let probes=0,authoritative=0;const groupExited=()=>{probes++;if(state==='throw')throw Error('Unknown native state');return state==='changed-after-proof'&&probes===1;};assert.equal(await f.inspect({groupExited,inspectAuthoritative:()=>{authoritative++;return f.proof;}}),null);assert.equal(authoritative,state==='changed-after-proof'?1:0);
});
for(const state of ['live','unknown','throw','changed-after-validation'])test(`fresh logical completion requires current group exit proof: ${state}`,async t=>{
 const f=fixture(t),a=await f.inspect(),done=completedFixture(f,a);let probes=0;const groupExited=()=>{probes++;if(state==='throw')throw Error('Unknown native state');return state==='changed-after-validation'&&probes===1;};await assert.rejects(recordPartialRetryCompletion(f.job,done.retry,a,f.runtime,{schemaFactory:schema,validateAuthoritative:()=>done.validation,groupExited}));assert.equal(fs.existsSync(path.join(f.runtime,'partial-retries','completions',done.retry.assignment_id+'.json')),false);assert.equal(fs.existsSync(done.staged),true);
});
test('default native group probe refuses an actually live detached fixture process',async t=>{
 if(process.platform==='win32'){t.skip('POSIX process groups required');return;}
 const child=spawn(process.execPath,['-e','process.stdout.write("ready");setInterval(()=>{},1000)'],{detached:true,stdio:['ignore','pipe','ignore']});
 const closed=new Promise(resolve=>child.once('close',resolve));
 try{await new Promise((resolve,reject)=>{child.once('error',reject);child.stdout.once('data',resolve);});assert.equal(partialProcessGroupExited(child.pid),false);}
 finally{child.kill('SIGKILL');await closed;}
 let absent=false;try{process.kill(-child.pid,0);}catch(error){absent=error.code==='ESRCH';if(!absent)t.diagnostic('Native post-exit state is permission/unknown; absence correctly not credited.');}assert.equal(partialProcessGroupExited(child.pid),absent);
});

test('launch baseline pin is secure raw-byte constant, not recomputed with later edits',t=>{
 const f=fixture(t),file=path.join(f.runtime,'baseline.json');put(file,{continuity:'Synthetic fixture only.'});const bytes=fs.readFileSync(file),pin=pinPartialBaseline(f.runtime,file);assert.equal(pin.sha256,hash(bytes));assert.equal(Object.isFrozen(pin),true);fs.writeFileSync(file,Buffer.concat([bytes,Buffer.from('\n')]));assert.equal(pin.sha256,hash(bytes));assert.notEqual(pin.sha256,hash(fs.readFileSync(file)));
 fs.renameSync(file,file+'.real');fs.symlinkSync(path.basename(file)+'.real',file);assert.throws(()=>pinPartialBaseline(f.runtime,file),/artifact/);fs.unlinkSync(file);put(file,'{"key":1,"key":2}');assert.throws(()=>pinPartialBaseline(f.runtime,file),/Duplicate/);assert.throws(()=>pinPartialBaseline(f.runtime,path.join(f.runtime,'..','outside.json')),/outside/);
});

test('unproved original/fresh probes notify owner for actionable lock retention without rewriting originals',async t=>{
 const f=fixture(t),before=fs.readFileSync(path.join(f.execution,'receipt.json')),states=[];assert.equal(await f.inspect({groupExited:()=>false,onUnprovedGroup:state=>states.push(state)}),null);assert.equal(states[0].process_group_pid,f.receipt.process_group_pid);assert.equal(states[0].process_group_exited,false);
 const a=await f.inspect(),done=completedFixture(f,a);await assert.rejects(recordPartialRetryCompletion(f.job,done.retry,a,f.runtime,{groupExited:()=>false,onUnprovedGroup:state=>states.push(state),schemaFactory:schema,validateAuthoritative:()=>done.validation}));assert.equal(states.length,2);assert.equal(states[1].partial_recovery_probe,'fresh_exit_unproved');assert.deepEqual(fs.readFileSync(path.join(f.execution,'receipt.json')),before);
});

for(const state of ['live','unknown'])test(`original ${state} group prevents fresh child and retains actionable executor lock`,async t=>{
 const f=fixture(t),lock=path.join(f.runtime,'executor.lock'),owner={pid:process.pid,process_groups:[{process_group_pid:f.receipt.process_group_pid,process_group_exited:true,child_closed:true}]};createExecutorLock(lock,owner);let children=0;
 const noteUnprovedGroup=probe=>{owner.process_groups[0]={...owner.process_groups[0],...probe};saveExecutorOwner(lock,owner);};
 const a=await f.inspect(),config=callbacks(f,a,[]);config.inspectAttempt=()=>f.inspect({groupExited:pid=>partialProcessGroupExited(pid,{kill:()=>{if(state==='unknown')throw Object.assign(Error('native unknown'),{code:'EPERM'});}}),onUnprovedGroup:noteUnprovedGroup});
 await assert.rejects(runWithBoundedRecovery(f.job,undefined,{runAttempt:async()=>{children++;throw Error(errorText);},partial:config}));assert.equal(children,1);assert.equal(finalizeExecutorLock(lock,owner),false);const saved=JSON.parse(fs.readFileSync(path.join(lock,'owner.json')));assert.equal(saved.status,'cleanup_required');assert.equal(saved.process_groups[0].partial_recovery_probe,'original_exit_unproved');assert.equal(JSON.parse(fs.readFileSync(path.join(f.execution,'receipt.json'))).supervisor.process_group_exited,true);
});
