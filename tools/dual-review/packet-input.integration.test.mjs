// Full proposed driver + fake native CLI on temporary synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync,spawnSync} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
const snapshot=path.resolve(process.env.CATALOG_STDIN_CANDIDATE||'tools/dual-review/run.mjs');
const source=fs.readFileSync(snapshot,'utf8'),sha=b=>createHash('sha256').update(b).digest('hex');
// Exact e8fca487c9ed4773d360d47cbf323a644569b290bc7e6a64f204fd85700d4225
// pre-install kernel, with only the private function name substituted. This
// independent digest must never be derived from the installed/candidate driver.
const originalFileKernelSha256='d20bbc9825a12010d55e7134f9c05bef450c424f687e0af51731df9ff545a798';
const put=(file,data)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,data,{mode:0o600});};
async function proposed(t){
 const local=path.resolve('tools/dual-review',`.stdin-supervisor-fixture-${randomUUID()}.mjs`);put(local,source);t.after(()=>fs.unlinkSync(local));return import(pathToFileURL(local).href);
}
function dataset(t){
 const env={...process.env,PYTHONDONTWRITEBYTECODE:'1',PYTHONPATH:path.resolve('tools/dual-review')};
 const made=JSON.parse(execFileSync('python3',['-c',`import json
from test_partial_recovery import PartialRecoveryTests
c=PartialRecoveryTests();c.setUp();c.temp._finalizer.detach();root=c.root.resolve()
(root/'baseline.json').write_text(json.dumps(c.review.legacy_baseline))
print(json.dumps({'root':str(root),'uid':c.uid,'runtime':str(c.review.runtime.resolve())}))`],{stdio:['ignore','pipe','pipe'],encoding:'utf8',env}));t.after(()=>fs.rmSync(made.root,{recursive:true,force:true}));
 const tools=path.join(made.root,'tools','dual-review');fs.mkdirSync(tools,{recursive:true});put(path.join(tools,'run.mjs'),source);
 for(const name of ['lock-safety.mjs','lock-safety.py','packet-input.mjs','startup-retry.mjs','partial-retry.mjs','startup-retry.candidate.mjs','review.py','partial_recovery.py','source_integrity.py','protocol.md']){const bytes=fs.readFileSync(path.join('tools','dual-review',name));put(path.join(tools,name),bytes);assert.equal(sha(fs.readFileSync(path.join(tools,name))),sha(bytes));}
 const bin=path.join(made.root,'fake-bin');fs.mkdirSync(bin);const shim=path.join(bin,'codex');
 put(shim,`#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');const args=process.argv.slice(2),opt=x=>args[args.indexOf(x)+1],schema=JSON.parse(fs.readFileSync(opt('--output-schema'))),folder=path.dirname(opt('--output-schema')),parts=[];
process.stdin.on('data',b=>parts.push(b));process.stdin.on('end',()=>{
 const bytes=Buffer.concat(parts),file=fs.readFileSync('packet.json'),packet=JSON.parse(bytes.length?bytes:file),branch=schema.properties.reviews.items.anyOf[0],reviewer=branch.properties.reviewer_id.enum[0];
 fs.writeFileSync(path.join(folder,'fake-input-observation.json'),JSON.stringify({bytes:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),same_as_cwd:bytes.length?bytes.equals(file):null,source_in_argv:args.some(a=>a.includes(packet.records[0].evidence))}),{mode:0o600});
 process.stdout.write(JSON.stringify({type:'thread.started',thread_id:crypto.randomUUID()})+'\\n'+JSON.stringify({type:'turn.started'})+'\\n');
 if(process.env.FAKE_SOURCE_MODE==='tamper-timeout'){fs.appendFileSync(path.join(folder,'stdin-input.json'),' ');setInterval(()=>{},1000);return;}
 if(process.env.FAKE_SOURCE_MODE==='receipt-timeout'){fs.mkdirSync(path.join(folder,'stdin-delivery.json'));setInterval(()=>{},1000);return;}
 const keys=['uuid','title','evidence_hash','citation_hash','vocabulary_hash','protocol_hash','codebook_hash','evidence_tier'];
 const reviews=packet.records.map(s=>({...Object.fromEntries(keys.map(k=>[k,s[k]])),pass:packet.assignment.pass,assignment_id:packet.assignment.assignment_id,reviewer_id:reviewer,article_kind:'empirical',disposition:'supported',labels:[{term:'Shaping',kind:'process',role:'focal',finding:'implemented',locator:'Synthetic Methods',support:'Synthetic successive approximation criteria.'}],candidates:[],gaps:[],empty_reasons:{processes:'',principles:'No canonical relation.',other_tags:'No other tag.'},inspected_coverage:'Synthetic fixture Methods/Results; this is not a real AI assessment.'}));
 const answer={reviews};fs.writeFileSync(opt('--output-last-message'),JSON.stringify(answer));process.stdout.write(JSON.stringify({type:'item.completed',item:{id:'fixture-final',type:'agent_message',text:JSON.stringify(answer)}})+'\\n'+JSON.stringify({type:'turn.completed',usage:{input_tokens:1,cached_input_tokens:0,output_tokens:1}})+'\\n');
});process.stdin.resume();
`);fs.chmodSync(shim,0o700);
 // The fake CLI must emit its startup prefix before the one-shot eligibility
 // check. Process startup plus guarded owner publication can exceed one second;
 // retain a bounded fixture budget without changing production deadlines.
 const run=(mode='file',fault='ok')=>spawnSync(process.execPath,[path.join(tools,'run.mjs'),'--batches','1','--size','20','--workers','2','--startup-retries','1','--startup-timeout-seconds','3','--legacy-source-baseline',path.join(made.root,'baseline.json'),'--ids',made.uid,...(mode==='default'?[]:['--packet-input',mode])],{stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:20000,env:{...env,PATH:bin+path.delimiter+process.env.PATH,FAKE_SOURCE_MODE:fault}});
 return{...made,run};
}
test('proposed public supervise dispatches stdin Buffer through actual new transport',async t=>{
 const api=await proposed(t),packet=Buffer.from('Complete synthetic packet 😀'),chunks=[];let state;await api.supervise(process.execPath,['-e',`const c=require('node:crypto').createHash('sha256');let n=0;process.stdin.on('data',b=>{n+=b.length;c.update(b)});process.stdin.on('end',()=>console.log(JSON.stringify({n,sha:c.digest('hex')})));`],{input:packet,onInputState:s=>state=s,stdout:new (await import('node:stream')).Writable({write(b,_e,done){chunks.push(Buffer.from(b));done();}})});assert.deepEqual(JSON.parse(Buffer.concat(chunks)),{n:packet.length,sha:sha(packet)});assert.equal(state.status,'flushed');
});
test('default FILE supervisor body remains exact and avoids new stdin lifecycle',async t=>{
 const api=await proposed(t),start=source.indexOf('function superviseFile('),end=source.indexOf('\nexport function supervise(',start);assert.ok(start>=0&&end>start);assert.equal(sha(source.slice(start,end)),originalFileKernelSha256);let calls=0;await api.supervise(process.execPath,['-e','process.exit(0)'],{onInputState:()=>calls++});assert.equal(calls,0);assert.throws(()=>api.supervise(process.execPath,[],{input:null}),/Buffer/);
});
for(const mode of ['default','stdin'])test(`complete proposed driver ${mode} mode strictly ingests only temporary synthetic rows`,t=>{
 const f=dataset(t),run=f.run(mode);assert.equal(run.status,0,run.stderr);const executions=path.join(f.runtime,'executions'),fresh=fs.readdirSync(executions).filter(id=>JSON.parse(fs.readFileSync(path.join(executions,id,'receipt.json'))).started_at);assert.equal(fresh.length,2);
 for(const id of fresh){const p=path.join(executions,id),r=JSON.parse(fs.readFileSync(path.join(p,'receipt.json'))),o=JSON.parse(fs.readFileSync(path.join(p,'fake-input-observation.json')));assert.equal(r.status,'complete');assert.equal(r.ingested,1);assert.equal(o.source_in_argv,false);if(mode==='stdin'){const manifest=JSON.parse(fs.readFileSync(path.join(p,'stdin-input.json'))),delivery=JSON.parse(fs.readFileSync(path.join(p,'stdin-delivery.json')));assert.equal(o.bytes,manifest.stdin_packet.bytes);assert.equal(o.sha256,manifest.stdin_packet.sha256);assert.equal(o.same_as_cwd,true);assert.equal(delivery.delivery.status,'flushed');assert.equal(delivery.delivery.observed_consumed_bytes,null);assert.equal(delivery.attention_or_comprehension_proved,false);}else{assert.equal(o.bytes,0);assert.equal(fs.existsSync(path.join(p,'stdin-input.json')),false);assert.equal(r.stdin_delivery,undefined);}}
 assert.equal(fs.existsSync(path.join(f.runtime,'executor.lock')),false);
});
for(const fault of ['tamper-timeout','receipt-timeout'])test(`actual proposed catch path ${fault} cannot turn input integrity/IO failure into startup retry`,t=>{
 const f=dataset(t),run=f.run('stdin',fault);assert.equal(run.error,undefined,`Synthetic driver exceeded its outer budget: ${run.error?.message}; ${run.stderr}`);assert.equal(run.status,1);const paths=fs.readdirSync(path.join(f.runtime,'executions')).map(id=>path.join(f.runtime,'executions',id)).filter(p=>JSON.parse(fs.readFileSync(path.join(p,'receipt.json'))).started_at);assert.equal(paths.length,2);for(const p of paths){const r=JSON.parse(fs.readFileSync(path.join(p,'receipt.json')));assert.equal(r.status,'failed');assert.equal(r.error,'Reviewer stdin delivery record failed');assert.equal(r.original_execution_error,'Reviewer timed out');assert.ok(r.input_receipt_error);assert.equal(r.supervisor.timeout_kind,'startup');assert.equal(r.supervisor.startup_watchdog.status,'startup_only');assert.equal(r.supervisor.child_closed,true);assert.equal(r.supervisor.process_group_exited,true);assert.equal(fs.existsSync(path.join(p,'validation.json')),false);}assert.equal(fs.existsSync(path.join(f.runtime,'startup-retries')),false);assert.equal(fs.readdirSync(path.join(f.runtime,'reviews','A')).length,19);assert.equal(fs.existsSync(path.join(f.runtime,'reviews','B')),false);
});
test('actual proposed owner-before-receipt callback retains lock on unproved stdin child despite receipt disk error',async t=>{
 const api=await proposed(t),root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'stdin-owner-')));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const lock=path.join(root,'executor.lock');const owner={pid:process.pid,process_groups:[]};api.createExecutorLock(lock,owner);const save=()=>api.saveExecutorOwner(lock,owner);
 const found=source.match(/onGroupState:protectGroupPublication\(state=>(\{[^]*?\})\)\}\);/);assert.ok(found);const receipt={},fn=new Function('receipt','onGroupState','fs','receiptPath','inputPlan','job','reviewer',`return state=>${found[1]}`)(receipt,state=>{const i=owner.process_groups.findIndex(g=>g.process_group_pid===state.process_group_pid);if(i<0)owner.process_groups.push(state);else owner.process_groups[i]={...owner.process_groups[i],...state};save();},{writeFileSync:()=>{throw Object.assign(Error('execution receipt disk failure'),{code:'ENOSPC'});}},path.join(root,'execution.json'),{},{assignment_id:'synthetic-owner'},'synthetic-reviewer');
 let error;try{await api.supervise(process.execPath,['-e','process.stdin.resume();setInterval(()=>{},1000)'],{input:Buffer.from('source'),onGroupState:fn,groupExited:()=>false,killGraceMs:20,proofWaitMs:20});}catch(e){error=e;}assert.equal(error.message,'Reviewer execution receipt failed');assert.equal(error.supervisor.process_group_exited,false);assert.equal(owner.process_groups.length,1);assert.equal(owner.process_groups[0].process_group_exited,false);assert.equal(api.finalizeExecutorLock(lock,owner),false);assert.equal(JSON.parse(fs.readFileSync(path.join(lock,'owner.json'))).status,'cleanup_required');
});
