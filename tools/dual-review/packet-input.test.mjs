import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {Writable,PassThrough} from 'node:stream';
import {preparePacketInput,verifyPacketInput,assertPacketDelivery,recordPacketDelivery,createStdinDelivery,superviseWithInput} from './packet-input.mjs';
import {startupRetryEligible} from './startup-retry.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const sink=()=>{const chunks=[];return{chunks,stream:new Writable({write(chunk,_encoding,done){chunks.push(Buffer.from(chunk));done();}})};};
function fixture(t,body='Complete synthetic αβ😀 source\nMethods and Results.'){
 const folder=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'stdin-source-fixture-')));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
 const packet={assignment:{assignment_id:'fixture',pass:'A'},protocol:'Unchanged synthetic protocol.',vocabulary:{Shaping:'process'},codebook:{labels:{Shaping:{criterion:'fixture'}}},records:[{uuid:'fixture-one',title:'Synthetic article',evidence:body,evidence_tier:'full_text'}]};
 const originalPacketBytes=Buffer.from(JSON.stringify(packet,null,2)+'\n'),packetBytes=Buffer.from(JSON.stringify(packet)),instructions='Read only the supplied synthetic evidence; no real scientific rating.';
 const plan=preparePacketInput({folder,originalPacketBytes,packetBytes,instructions});return{folder,packet,packetBytes,originalPacketBytes,instructions,plan};
}
const echoInput=`const crypto=require('node:crypto');const h=crypto.createHash('sha256');let n=0;process.stdin.on('data',b=>{n+=b.length;h.update(b)});process.stdin.on('end',()=>process.stdout.write(JSON.stringify({bytes:n,sha256:h.digest('hex')})));`;

test('one exact complete UTF8 Buffer is persisted; raw original formatting hash stays distinct',t=>{
 const f=fixture(t);assert.equal(verifyPacketInput(f.plan),true);assert.ok(fs.readFileSync(f.plan.manifest.stdin_packet.path).equals(f.packetBytes));assert.equal(f.plan.manifest.packet_original_raw_sha256,sha(f.originalPacketBytes));assert.equal(f.plan.manifest.stdin_packet.sha256,sha(f.packetBytes));assert.notEqual(sha(f.originalPacketBytes),sha(f.packetBytes));assert.deepEqual(JSON.parse(fs.readFileSync(f.plan.manifest.stdin_packet.path)),f.packet);assert.equal(f.plan.manifest.truncated,false);assert.equal(f.plan.manifest.attention_or_comprehension_proved,false);
 for(const name of ['stdin-packet.json','stdin-instructions.txt','stdin-input.json'])assert.equal(fs.statSync(path.join(f.folder,name)).mode&0o777,0o600);assert.throws(()=>preparePacketInput({...f}),/EEXIST/);assert.throws(()=>preparePacketInput({}),/required/);
});
for(const kind of ['memory','payload-file','instruction-file','manifest-file','symlink'])test(`input changed/unknown artifacts fail closed: ${kind}`,t=>{
 const f=fixture(t);if(kind==='memory')f.plan.packetBytes[0]=32;if(kind==='payload-file')fs.appendFileSync(f.plan.manifest.stdin_packet.path,' ');if(kind==='instruction-file')fs.appendFileSync(f.plan.manifest.instruction_argument.path,' ');if(kind==='manifest-file')fs.appendFileSync(f.plan.manifestPath,' ');if(kind==='symlink'){fs.renameSync(f.plan.manifest.stdin_packet.path,f.plan.manifest.stdin_packet.path+'.real');fs.symlinkSync(f.plan.manifest.stdin_packet.path+'.real',f.plan.manifest.stdin_packet.path);}assert.throws(()=>verifyPacketInput(f.plan));
});
test('delivery writer handles chunked backpressure and reports local flush only',async()=>{
 const bytes=Buffer.from('αβ😀'.repeat(300000)),seen=[];const stream=new Writable({highWaterMark:32,write(b,_e,done){setImmediate(()=>{seen.push(Buffer.from(b));done();});}});const states=[];const delivery=createStdinDelivery(stream,bytes,{onState:s=>states.push(s)});delivery.start();await delivery.done;assert.equal(delivery.snapshot().status,'flushed');assert.ok(Buffer.concat(seen).equals(bytes));assert.equal(delivery.snapshot().observed_consumed_bytes,null);assert.equal(delivery.snapshot().locally_flushed_bytes,bytes.length);assert.ok(states.some(s=>s.status==='pending'));
});
test('synchronous write error and EPIPE are handled before close without unhandled rejection',async()=>{
 for(const code of ['EPIPE','EIO']){let failures=0;const stream=new Writable({write(_b,_e,done){done(Object.assign(Error('synthetic write failure'),{code}));}});const delivery=createStdinDelivery(stream,Buffer.alloc(1024),{onFailure:()=>failures++});delivery.start();const state=await delivery.done;assert.equal(state.status,'failed');assert.equal(state.error.code,code);assert.equal(state.locally_flushed_bytes,null);assert.equal(state.observed_consumed_bytes,null);assert.equal(failures,1);}
});
test('closed/cancelled input is unknown rather than a fabricated zero-byte delivery',async()=>{
 const stream=new PassThrough({highWaterMark:1});const delivery=createStdinDelivery(stream,Buffer.alloc(1024*1024));delivery.start();delivery.abort('fixture cancellation');const state=await delivery.done;assert.equal(state.status,'failed');assert.equal(state.locally_flushed_bytes,null);assert.equal(state.observed_consumed_bytes,null);assert.equal(state.error.code,'STDIN_CANCELLED');
});
test('receipt I/O callback failure refuses input and still settles safely',async()=>{
 const stream=new PassThrough();let failed=0;const delivery=createStdinDelivery(stream,Buffer.from('payload'),{onState:()=>{throw Error('receipt disk failure');},onFailure:()=>{failed++;}});delivery.start();const result=await delivery.done;assert.equal(result.status,'failed');assert.equal(result.queued_bytes,0);assert.equal(result.error.code,'STDIN_RECEIPT_ERROR');assert.equal(failed,1);stream.destroy();
});

test('actual proposed supervisor sends every byte to a fake native reader',async t=>{
 const f=fixture(t,'🧪'.repeat(700000)),out=sink(),states=[];await superviseWithInput(process.execPath,['-e',echoInput],{input:f.packetBytes,stdout:out.stream,onInputState:s=>states.push(s)});const received=JSON.parse(Buffer.concat(out.chunks));assert.deepEqual(received,{bytes:f.packetBytes.length,sha256:sha(f.packetBytes)});assertPacketDelivery(f.plan,states.at(-1));recordPacketDelivery(f.plan,states.at(-1),{fixture:true});assert.equal(JSON.parse(fs.readFileSync(f.plan.deliveryPath)).attention_or_comprehension_proved,false);assert.equal(fs.statSync(f.plan.deliveryPath).mode&0o777,0o600);
});
test('large stdout/stderr drains concurrently with full stdin and does not deadlock',async()=>{
 const bytes=Buffer.alloc(2*1024*1024,65),out=sink(),err=sink();await superviseWithInput(process.execPath,['-e',`process.stdout.write('o'.repeat(1000000));process.stderr.write('e'.repeat(1000000));${echoInput}`],{input:bytes,stdout:out.stream,stderr:err.stream});const output=Buffer.concat(out.chunks).toString();assert.equal(output.slice(0,1000000),'o'.repeat(1000000));assert.deepEqual(JSON.parse(output.slice(1000000)),{bytes:bytes.length,sha256:sha(bytes)});assert.equal(Buffer.concat(err.chunks).length,1000000);
});
for(const code of [0,7])test(`large early-closed reader exit${code} cannot produce successful delivery`,async()=>{
 const input=Buffer.alloc(16*1024*1024,65);let error,last;try{await superviseWithInput(process.execPath,['-e',`process.stdin.destroy();setTimeout(()=>process.exit(${code}),10)`],{input,killGraceMs:30,proofWaitMs:50,onInputState:s=>last=s});}catch(e){error=e;}assert.ok(error);assert.match(error.message,/stdin delivery failed/);assert.equal(last.status,'failed');assert.equal(last.observed_consumed_bytes,null);assert.notEqual(last.locally_flushed_bytes,input.length);
});
test('an observable half-read with backpressure is retained as failed/unknown consumption',async()=>{
 const input=Buffer.alloc(16*1024*1024,65),out=sink();let last,error;try{await superviseWithInput(process.execPath,['-e',`process.stdin.once('data',b=>{process.stdout.write(String(b.length));process.stdin.destroy();setTimeout(()=>process.exit(0),10)});`],{input,stdout:out.stream,killGraceMs:30,proofWaitMs:50,onInputState:s=>last=s});}catch(e){error=e;}assert.ok(error);assert.ok(Number(Buffer.concat(out.chunks).toString())<input.length);assert.equal(last.status,'failed');assert.equal(last.observed_consumed_bytes,null);
});
test('tiny payload flush never claims actual child consumption or attention',async()=>{
 let last;await superviseWithInput(process.execPath,['-e','setTimeout(()=>process.exit(0),20)'],{input:Buffer.from('tiny'),onInputState:s=>last=s});assert.equal(last.status,'flushed');assert.equal(last.observed_consumed_bytes,null);assert.equal(last.locally_flushed_bytes,4);
});
test('pending stdin timeout fails transport and cannot masquerade as eligible startup timeout',async()=>{
 let error;try{await superviseWithInput(process.execPath,['-e',`process.on('SIGTERM',()=>{});process.stdin.pause();process.stdout.write('{"type":"thread.started","thread_id":"fake"}\\n{"type":"turn.started"}\\n');setInterval(()=>{},1000);`],{input:Buffer.alloc(16*1024*1024),timeoutMs:150,startupTimeoutMs:60,killGraceMs:30,proofWaitMs:50});}catch(e){error=e;}assert.equal(error.message,'Reviewer stdin delivery failed');assert.equal(error.supervisor.reason,'input_delivery_failed');assert.equal(error.supervisor.stdin_delivery.status,'failed');assert.equal(startupRetryEligible({receipt:{status:'failed',error:error.message,finished_at:'fixture',supervisor:error.supervisor},eventsText:'{"type":"thread.started","thread_id":"fake"}\n{"type":"turn.started"}\n',stderrText:'',answerExists:false,outputExists:false,validationExists:false}),false);
});
test('fully flushed input retains the reviewed short startup watchdog behavior',async()=>{
 let error;try{await superviseWithInput(process.execPath,['-e',`process.stdin.resume();process.stdin.once('end',()=>{process.stdout.write('{"type":"thread.started","thread_id":"fake"}\\n{"type":"turn.started"}\\n');setInterval(()=>{},1000);});`],{input:Buffer.from('complete'),timeoutMs:1000,startupTimeoutMs:100,killGraceMs:30,proofWaitMs:50});}catch(e){error=e;}assert.equal(error.message,'Reviewer timed out');assert.equal(error.supervisor.timeout_kind,'startup');assert.equal(error.supervisor.stdin_delivery.status,'flushed');
});
test('cancellation with pending input closes writer and respects bounded group cleanup',async()=>{
 const controller=new AbortController();let last,error;const run=superviseWithInput(process.execPath,['-e','process.stdin.pause();process.on("SIGTERM",()=>{});setInterval(()=>{},1000)'],{input:Buffer.alloc(16*1024*1024),signal:controller.signal,killGraceMs:30,proofWaitMs:50,onInputState:s=>last=s});setTimeout(()=>controller.abort(),80);try{await run;}catch(e){error=e;}assert.ok(error);assert.equal(error.supervisor.child_closed,true);assert.equal(last.status,'failed');
});
test('unknown descendant state remains actionable after stdin transport stops',async()=>{
 let error;try{await superviseWithInput(process.execPath,['-e','process.stdin.pause();setInterval(()=>{},1000)'],{input:Buffer.alloc(1024*1024),timeoutMs:60,killGraceMs:20,proofWaitMs:20,groupExited:()=>false});}catch(e){error=e;}assert.equal(error.supervisor.process_group_exited,false);assert.equal(error.supervisor.child_closed,true);assert.equal(error.supervisor.stdin_delivery.status,'failed');
});
test('failed artifact verification still preserves an immutable transport receipt',t=>{
 const f=fixture(t);fs.appendFileSync(f.plan.manifest.stdin_packet.path,'changed');assert.throws(()=>recordPacketDelivery(f.plan,{status:'failed',error:{code:'EPIPE'}},null),/receipt retained/);const saved=JSON.parse(fs.readFileSync(f.plan.deliveryPath));assert.equal(saved.artifact_verification.verified,false);assert.equal(saved.delivery.error.code,'EPIPE');
});

test('group receipt I/O failure terminates owned child and settles without an orphan',async()=>{
 for(const when of ['initial','final']){let last,error;try{await superviseWithInput(process.execPath,['-e',echoInput],{input:Buffer.from('source'),killGraceMs:20,proofWaitMs:30,onGroupState:state=>{last=state;if(when==='initial'||state.child_closed)throw Object.assign(Error('group receipt disk failure'),{code:'ENOSPC'});}});}catch(e){error=e;}assert.equal(error.message,'Reviewer execution receipt failed');assert.equal(error.supervisor.child_closed,true);assert.equal(error.supervisor.process_group_exited,true);assert.equal(error.supervisor.callback_error.code,'ENOSPC');assert.equal(last.child_closed,true);}
});

for(const kind of ['invalid-utf8','duplicate-key'])test(`ambiguous raw packet is rejected without replacement or repair: ${kind}`,t=>{
 const folder=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'stdin-invalid-')));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));const raw=kind==='invalid-utf8'?Buffer.from([123,34,120,34,58,34,255,34,125]):Buffer.from('{"x":1,"x":2}');const packetBytes=kind==='invalid-utf8'?Buffer.from('{"x":"�"}'):Buffer.from('{"x":2}');assert.throws(()=>preparePacketInput({folder,originalPacketBytes:raw,packetBytes,instructions:'No replacement.'}));assert.deepEqual(fs.readdirSync(folder),[]);
});
test('symlinked parent cannot redirect private source writes or artifact verification',t=>{
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'stdin-ancestor-'))),outside=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'stdin-outside-')));t.after(()=>{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(outside,{recursive:true,force:true});});fs.mkdirSync(path.join(outside,'run'));fs.symlinkSync(outside,path.join(root,'linked'));assert.throws(()=>preparePacketInput({folder:path.join(root,'linked','run'),originalPacketBytes:Buffer.from('{}'),packetBytes:Buffer.from('{}'),instructions:'Fixture'}),/ancestor/);assert.deepEqual(fs.readdirSync(path.join(outside,'run')),[]);
 const f=fixture(t),originalFolder=f.folder;fs.renameSync(originalFolder,originalFolder+'.moved');fs.symlinkSync(originalFolder+'.moved',originalFolder);assert.throws(()=>verifyPacketInput(f.plan),/ancestor/);fs.unlinkSync(originalFolder);fs.renameSync(originalFolder+'.moved',originalFolder);
});
test('mutate-and-restore caller Buffer cannot alter asynchronous owned wire bytes',async()=>{
 const caller=Buffer.from('original');let observed;const stream=new Writable({write(chunk,_encoding,done){setTimeout(()=>{observed=Buffer.from(chunk);done();},20);}});const delivery=createStdinDelivery(stream,caller);delivery.start();caller[0]=88;await new Promise(r=>setTimeout(r,10));caller[0]=111;await delivery.done;assert.equal(observed.toString(),'original');assert.equal(delivery.snapshot().input_sha256,sha(observed));assert.equal(delivery.snapshot().status,'flushed');
});
test('synchronous end throw records attempted but not accepted queued bytes',async()=>{
 const stream=new PassThrough();stream.end=()=>{throw Object.assign(Error('sync end failure'),{code:'EIO'});};const delivery=createStdinDelivery(stream,Buffer.from('abc'));delivery.start();const state=await delivery.done;assert.equal(state.status,'failed');assert.equal(state.attempted_bytes,3);assert.equal(state.queued_bytes,0);assert.equal(state.locally_flushed_bytes,null);stream.destroy();
});
test('late stream error supersedes an earlier local flush in final current state',async()=>{
 const stream=new PassThrough();stream.resume();const delivery=createStdinDelivery(stream,Buffer.from('complete'));delivery.start();await delivery.done;assert.equal(delivery.snapshot().status,'flushed');stream.emit('error',Object.assign(Error('late IO'),{code:'EIO'}));assert.equal(delivery.snapshot().status,'failed');assert.equal(delivery.snapshot().error.code,'EIO');assert.equal(delivery.childClosed().status,'failed');
});

test('immutable final receipt prefers authoritative terminal supervisor state over stale callback state',t=>{
 const f=fixture(t),stale={status:'flushed',finish_observed:true},terminal={status:'failed',error:{code:'STDIN_RECEIPT_ERROR'}};recordPacketDelivery(f.plan,stale,{stdin_delivery:terminal});assert.deepEqual(JSON.parse(fs.readFileSync(f.plan.deliveryPath)).delivery,terminal);
});
