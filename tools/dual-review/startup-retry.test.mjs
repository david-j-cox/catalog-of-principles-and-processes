import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { startupRetryEligible, retryBindingKey, reserveStartupRetry, inspectStartupAttempt,
 recordStartupRetryLink, runWithStartupRetry } from './startup-retry.mjs';
import { dispatchPairs } from './run.mjs';

const benign="Reading additional input from stdin...\n2026-11-14T15:38:53Z  WARN codex_skills::interface: ignoring interface.icon_small: icon path with '..' must resolve under plugin assets/\n";
const fixture=()=>({receipt:{status:'failed',error:'Reviewer timed out',finished_at:'2026-11-14T16:00:00Z',reviewer_id:'original-reviewer',supervisor:{reason:'timeout',child_closed:true,process_group_exited:true}},
 eventsText:'{"type":"thread.started","thread_id":"old-thread"}\n{"type":"turn.started"}\n',stderrText:benign,
 answerExists:false,outputExists:false,validationExists:false});
const record=(uuid='one')=>({uuid,title:'Article',evidence_hash:'evidence',citation_hash:'citation',vocabulary_hash:'vocabulary',protocol_hash:'protocol',codebook_hash:'codebook',evidence_tier:'verified_abstract'});
const packet=()=>({assignment:{assignment_id:'original',pass:'A'},records:[record()]});
const job=()=>({assignment_id:'original',pass:'A',uuids:['one'],packet:'original/packet.json',output:'original/output.jsonl'});
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('eligibility is limited to proved-exit startup timeout without any output or work',()=>{
 assert.equal(startupRetryEligible(fixture()),true);
 const variants=[];
 for(const error of ['usage limit exceeded','rate_limit_exceeded','unauthorized','Reviewer interrupted','Reviewer exit 1'])variants.push({...fixture(),receipt:{...fixture().receipt,error}});
 for(const diagnostic of ['HTTP 429','OAuth refresh failed','capacity exhausted','Unrecognized warning'])variants.push({...fixture(),stderrText:benign+diagnostic});
 for(const event of [{type:'item.started'},{type:'item.completed'},{type:'error',message:'capacity'},{type:'turn.failed'},{type:'turn.completed'}])variants.push({...fixture(),eventsText:fixture().eventsText+JSON.stringify(event)+'\n'});
 for(const field of ['answerExists','outputExists','validationExists'])variants.push({...fixture(),[field]:true});
 variants.push({...fixture(),eventsText:'{bad json'}, {...fixture(),receipt:{...fixture().receipt,ingested:1}});
 variants.push({...fixture(),receipt:{...fixture().receipt,supervisor:{...fixture().receipt.supervisor,child_closed:false}}});
 variants.push({...fixture(),receipt:{...fixture().receipt,supervisor:{...fixture().receipt.supervisor,process_group_exited:false}}});
 variants.push({...fixture(),receipt:{...fixture().receipt,supervisor:undefined}});
 variants.push({...fixture(),eventsText:'{"type":"thread.started","thread_id":"old","error":"capacity"}\n{"type":"turn.started"}\n'});
 variants.push({...fixture(),eventsText:'{"type":"thread.started","thread_id":"old"}\n{"type":"turn.started","usage":{"output_tokens":1}}\n'});
 for(const attempt of variants)assert.equal(startupRetryEligible(attempt),false);
 assert.equal(startupRetryEligible(fixture(),{signalAborted:true}),false);
});

test('immutable retry budget survives restarts and regrouped batches while binding exact pass/source/method',t=>{
 const runtime=fs.mkdtempSync(path.join(os.tmpdir(),'startup-retry-test-'));t.after(()=>fs.rmSync(runtime,{recursive:true,force:true}));
 const result=reserveStartupRetry(packet(),{runtime});assert.equal(result.allowed,true);
 const markerPath=path.join(runtime,'startup-retries','bindings',`${result.keys[0]}.json`);
 const bytes=fs.readFileSync(markerPath,'utf8');assert.equal(JSON.parse(bytes).original_assignment_id,'original');
 const regrouped={assignment:{assignment_id:'regrouped',pass:'A'},records:[record(),record('two')]};
 assert.equal(reserveStartupRetry(regrouped,{runtime}).allowed,false);
 assert.equal(fs.readFileSync(markerPath,'utf8'),bytes);
 assert.notEqual(retryBindingKey(record(),'A'),retryBindingKey(record(),'B'));
 for(const key of ['evidence_hash','citation_hash','protocol_hash','vocabulary_hash','codebook_hash','evidence_tier'])assert.notEqual(retryBindingKey(record(),'A'),retryBindingKey({...record(),[key]:'changed'},'A'));
 assert.equal(reserveStartupRetry({...packet(),assignment:{assignment_id:'opposite',pass:'B'}},{runtime}).allowed,true);
});

test('diagnostic inspection preserves artifacts and denies absent or oversized logs',t=>{
 const runtime=fs.mkdtempSync(path.join(os.tmpdir(),'startup-inspect-test-'));t.after(()=>fs.rmSync(runtime,{recursive:true,force:true}));
 const current=job(),folder=path.join(runtime,'executions',current.assignment_id);fs.mkdirSync(folder,{recursive:true});
 assert.equal(inspectStartupAttempt(current,runtime),null);
 const attempt=fixture();fs.writeFileSync(path.join(folder,'receipt.json'),JSON.stringify(attempt.receipt));
 fs.writeFileSync(path.join(folder,'events.jsonl'),attempt.eventsText);fs.writeFileSync(path.join(folder,'stderr.log'),attempt.stderrText);
 assert.equal(startupRetryEligible(inspectStartupAttempt(current,runtime)),true);
 fs.writeFileSync(path.join(folder,'answer.json'),'');
 assert.equal(startupRetryEligible(inspectStartupAttempt(current,runtime)),false);
 fs.writeFileSync(path.join(folder,'events.jsonl'),'x'.repeat(65537));
 assert.equal(inspectStartupAttempt(current,runtime),null);
});

test('retry inspection preserves known artifact states and denies unknown access, including dangling symlinks',t=>{
 const runtime=fs.mkdtempSync(path.join(os.tmpdir(),'startup-artifact-inspect-'));t.after(()=>fs.rmSync(runtime,{recursive:true,force:true}));
 const current={...job(),output:path.join(runtime,'output.jsonl')},folder=path.join(runtime,'executions',current.assignment_id);
 fs.mkdirSync(folder,{recursive:true});const attempt=fixture();
 fs.writeFileSync(path.join(folder,'receipt.json'),JSON.stringify(attempt.receipt));
 fs.writeFileSync(path.join(folder,'events.jsonl'),attempt.eventsText);fs.writeFileSync(path.join(folder,'stderr.log'),attempt.stderrText);
 const files={answerExists:path.join(folder,'answer.json'),outputExists:current.output,validationExists:path.join(folder,'validation.json')};
 assert.equal(startupRetryEligible(inspectStartupAttempt(current,runtime)),true);
 for(const [field,file] of Object.entries(files)){
  for(const dangling of [false,true]){
   if(dangling)fs.symlinkSync(path.join(runtime,'missing-target'),file);else fs.writeFileSync(file,'original');
   const observed=inspectStartupAttempt(current,runtime);
   assert.equal(observed[field],true);assert.equal(startupRetryEligible(observed),false);
   fs.unlinkSync(file);
  }
  for(const code of ['EACCES','EPERM','EIO','ENOTDIR']){
   const observed=inspectStartupAttempt(current,runtime,{lstatSync:candidate=>{
    if(candidate===file)throw Object.assign(Error('unknown artifact access'),{code});
    return fs.lstatSync(candidate);
   }});
   assert.equal(observed,null,`${field}/${code}`);assert.equal(startupRetryEligible(observed),false);
  }
 }
 assert.equal(startupRetryEligible(inspectStartupAttempt(current,runtime)),true);
});

test('one fresh same-pass retry links original identity without modifying failed artifacts',async t=>{
 const runtime=fs.mkdtempSync(path.join(os.tmpdir(),'startup-run-test-'));t.after(()=>fs.rmSync(runtime,{recursive:true,force:true}));
 const attempt=fixture(),current=job(),calls=[],originalBytes=JSON.stringify(attempt);
 const dependencies={
  runAttempt:async task=>{calls.push(task.assignment_id);if(task.assignment_id==='original')throw Error('Reviewer timed out');return 'complete';},
  inspectAttempt:()=>attempt,reserve:()=>reserveStartupRetry(packet(),{runtime}),
  createRetry:()=>({...current,assignment_id:randomUUID(),retry_of:'original'}),
  recordLink:(...args)=>recordStartupRetryLink(...args,runtime)
 };
 assert.equal(await runWithStartupRetry(current,undefined,dependencies),'complete');
 assert.equal(calls.length,2);assert.notEqual(calls[0],calls[1]);
 const links=fs.readdirSync(path.join(runtime,'startup-retries','links'));
 const link=JSON.parse(fs.readFileSync(path.join(runtime,'startup-retries','links',links[0])));
 assert.equal(link.original_reviewer_id,'original-reviewer');assert.equal(link.original_thread_id,'old-thread');
 assert.equal(link.retry_assignment_id,calls[1]);assert.equal(link.pass,'A');
 assert.equal(JSON.stringify(attempt),originalBytes);
 await assert.rejects(runWithStartupRetry({...current,assignment_id:'regrouped'},undefined,{...dependencies,runAttempt:async()=>{throw Error('Reviewer timed out');}}),/timed out/);
 assert.equal(calls.length,2);
});

test('a retry timeout is not recursive; capacity/validation/cancellation cannot trigger recovery',async()=>{
 let executions=0,reservations=0;
 const dependencies={runAttempt:async()=>{executions++;throw Error('Reviewer timed out');},inspectAttempt:fixture,
  reserve:()=>{reservations++;return {allowed:true};},createRetry:()=>({...job(),assignment_id:'fresh'}),recordLink:()=>{}};
 await assert.rejects(runWithStartupRetry(job(),undefined,dependencies),/timed out/);
 assert.equal(executions,2);assert.equal(reservations,1);
 for(const message of ['usage limit exceeded','rate_limit_exceeded','unauthorized','Duplicate affirmative label']){
  let inspected=false;
  await assert.rejects(runWithStartupRetry(job(),undefined,{...dependencies,runAttempt:async()=>{throw Error(message);},inspectAttempt:()=>{inspected=true;return fixture();}}),new RegExp(message));
  assert.equal(inspected,false);
 }
 const controller=new AbortController();controller.abort();
 await assert.rejects(runWithStartupRetry(job(),controller.signal,dependencies),/timed out/);
 assert.equal(reservations,1);
});

test('same assignment or changed retry target cannot launch another reviewer',async()=>{
 let calls=0;
 const base={runAttempt:async()=>{calls++;throw Error('Reviewer timed out');},inspectAttempt:fixture,reserve:()=>({allowed:true}),recordLink:()=>{}};
 for(const retry of [job(),{...job(),assignment_id:'new',pass:'B'},{...job(),assignment_id:'new',uuids:['other']}])await assert.rejects(runWithStartupRetry(job(),undefined,{...base,createRetry:()=>retry}),/fresh assignment/);
 assert.equal(calls,3);
});

test('a sibling failure drains the existing attempt without launching a fresh startup retry',async()=>{
 let inspected=0,reserved=0;
 await assert.rejects(runWithStartupRetry(job(),undefined,{
  runAttempt:async()=>{throw Error('Reviewer timed out');},shouldRetry:()=>false,
  inspectAttempt:()=>{inspected++;return fixture();},reserve:()=>{reserved++;return {allowed:true};}
 }),/timed out/);
 assert.equal(inspected,0);assert.equal(reserved,0);
 let eligible;
 const run=dispatchPairs({workers:2,maxBatches:1,nextPair:()=>({A:{...job(),assignment_id:'bad'},B:{...job(),assignment_id:'sibling',pass:'B'}}),
  runJob:async(task,signal,recovery)=>{
   if(task.assignment_id==='bad')throw Error('Invalid original output');
   await tick();eligible=recovery.allowStartupRetry();
  }});
 await assert.rejects(run,/Invalid original output/);assert.equal(eligible,false);
});

test('retry retains its dispatcher reservation while a healthy sibling frees another slot',async()=>{
 const controls=new Map(),started=[],blocked=[];let minted=0;
 const pair=n=>Object.fromEntries(['A','B'].map(pass=>[pass,{assignment_id:`${n}-${pass}`,pass,uuids:[`article-${n}`]}]));
 const runAttempt=task=>{
  started.push(task.assignment_id);
  if(task.assignment_id==='1-A')return Promise.reject(Error('Reviewer timed out'));
  return new Promise(resolve=>controls.set(task.assignment_id,resolve));
 };
 const run=dispatchPairs({workers:2,maxBatches:2,nextPair:excluded=>{blocked.push(excluded);return pair(++minted);},
  runJob:(task,signal)=>runWithStartupRetry(task,signal,{runAttempt,inspectAttempt:fixture,reserve:()=>({allowed:true}),createRetry:original=>({...original,assignment_id:'1-A-retry'}),recordLink:()=>{}})});
 await tick();assert.deepEqual(started,['1-A','1-B','1-A-retry']);
 controls.get('1-B')();await tick();
 assert.deepEqual(blocked,[[],['article-1']]);assert.ok(started.includes('2-A'));
 controls.get('2-A')();await tick();controls.get('1-A-retry')();controls.get('2-B')();
 await run;assert.equal(started.filter(x=>x==='1-B').length,1);
});
