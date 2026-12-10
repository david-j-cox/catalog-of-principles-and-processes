import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inspectExecutorLock, processAlive, processGroupExited, reconcileStaleLock } from './watch.mjs';
import {createExecutorLock,finalizeExecutorLock,runWithExecutorOwnership,supervise,processGroupExited as runnerGroupExited} from './run.mjs';

const runUrl=new URL('./run.mjs',import.meta.url).href;
const watchUrl=new URL('./watch.mjs',import.meta.url).href;
const helper=fileURLToPath(new URL('./lock-safety.py',import.meta.url));
const fixture=t=>{const base=fs.mkdtempSync(path.join(os.tmpdir(),'catalog-lock-safety-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));return base;};
const child=(base,body)=>{
 const code=`import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createExecutorLock,saveExecutorOwner,finalizeExecutorLock} from ${JSON.stringify(runUrl)};import {inspectExecutorLock,reconcileStaleLock,acquireWatchdogLock} from ${JSON.stringify(watchUrl)};const base=${JSON.stringify(base)},lock=path.join(base,'executor.lock'),ownerPath=path.join(lock,'owner.json');const owner={pid:process.pid,started_at:new Date().toISOString(),process_groups:[]};${body}`;
 const result=spawnSync(process.execPath,['--input-type=module','-e',code],{encoding:'utf8',timeout:10000});
 assert.equal(result.error,undefined,result.error?.message);assert.equal(result.status,0,result.stderr||result.stdout);
};
const deadPid=()=>Number(execFileSync(process.execPath,['-e','console.log(process.pid)'],{encoding:'utf8'}).trim());
const legacy=(base,pid,groups=[])=>{const lock=path.join(base,'executor.lock');fs.mkdirSync(lock);fs.writeFileSync(path.join(lock,'owner.json'),JSON.stringify({pid,started_at:'legacy-without-token',process_groups:groups}));return lock;};

test('actual runner refuses foreign same-PID owner on both save and finalization',t=>{
 child(fixture(t),`createExecutorLock(lock,owner);const foreign={...owner,lock_token:'foreign-incarnation'};fs.unlinkSync(ownerPath);fs.writeFileSync(ownerPath,JSON.stringify(foreign));const before=fs.readFileSync(ownerPath,'utf8');assert.throws(()=>saveExecutorOwner(lock,owner),/ownership changed/);assert.throws(()=>finalizeExecutorLock(lock,owner),/ownership changed/);assert.equal(fs.readFileSync(ownerPath,'utf8'),before);`);
});

test('actual runner refuses a replaced directory even when owner bytes match',t=>{
 child(fixture(t),`createExecutorLock(lock,owner);const bytes=fs.readFileSync(ownerPath);fs.renameSync(lock,lock+'.previous');fs.mkdirSync(lock);fs.writeFileSync(ownerPath,bytes);assert.throws(()=>saveExecutorOwner(lock,owner),/ownership changed/);assert.throws(()=>finalizeExecutorLock(lock,owner),/ownership changed/);assert.deepEqual(fs.readFileSync(ownerPath),bytes);`);
});

test('actual runner does not recreate missing owners or follow replaced owner symlinks',t=>{
 child(fixture(t),`createExecutorLock(lock,owner);fs.unlinkSync(ownerPath);assert.throws(()=>saveExecutorOwner(lock,owner));assert.throws(()=>finalizeExecutorLock(lock,owner));assert.equal(fs.existsSync(ownerPath),false);const outside=path.join(base,'untouched');fs.writeFileSync(outside,'untouched');fs.symlinkSync(outside,ownerPath);assert.throws(()=>saveExecutorOwner(lock,owner));assert.throws(()=>finalizeExecutorLock(lock,owner));assert.equal(fs.readFileSync(outside,'utf8'),'untouched');assert.equal(fs.lstatSync(ownerPath).isSymbolicLink(),true);`);
});

test('actual watchdog rejects a stale snapshot replaced before reconciliation',t=>{
 const base=fixture(t),pid=deadPid(),lock=legacy(base,pid,[{process_group_pid:pid}]);
 const state=inspectExecutorLock(base);assert.equal(state.status,'recoverable_stale');
 fs.renameSync(lock,lock+'.previous');fs.mkdirSync(lock);
 const foreign=JSON.stringify({pid:process.pid,process_groups:[],lock_token:'replacement'});fs.writeFileSync(path.join(lock,'owner.json'),foreign);
 assert.throws(()=>reconcileStaleLock(state),/ownership changed/);
 assert.equal(fs.readFileSync(path.join(lock,'owner.json'),'utf8'),foreign);
});

test('reconciliation freshly probes actual owner and every group despite forged stale preflight',t=>{
 const base=fixture(t),lock=legacy(base,process.pid);
 const state=inspectExecutorLock(base,{isProcessAlive:()=>false});assert.equal(state.status,'recoverable_stale');
 assert.throws(()=>reconcileStaleLock(state),/alive or liveness unknown/);assert.equal(fs.existsSync(lock),true);
 const other=fixture(t),groupLock=legacy(other,deadPid(),[{process_group_pid:'unknown'}]);
 const groupState=inspectExecutorLock(other,{isGroupExited:()=>true});assert.equal(groupState.status,'recoverable_stale');
 assert.throws(()=>reconcileStaleLock(groupState),/alive or liveness unknown/);assert.equal(fs.existsSync(groupLock),true);
});

test('EPERM and unknown probes never establish absence, including inside the actual reap helper',t=>{
 for(const code of ['EPERM','EACCES','UNKNOWN']){
  const kill=()=>{throw Object.assign(Error(code),{code});};
  assert.equal(processAlive(1,{kill}),null);assert.equal(processGroupExited(1,{kill}),null);
 }
 const base=fixture(t),pid=deadPid(),lock=legacy(base,pid,[{process_group_pid:pid}]),state=inspectExecutorLock(base);
 const program=`import importlib.util,json,sys,errno\nspec=importlib.util.spec_from_file_location('safety',sys.argv[1]);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)\ndef denied(*args): raise PermissionError(errno.EPERM,'probe denied')\nm.os.kill=denied\ntry: m.execute(json.loads(sys.stdin.read()))\nexcept RuntimeError as error:\n print(str(error));sys.exit(3)\nsys.exit(9)`;
 const result=spawnSync('python3',['-c',program,helper],{input:JSON.stringify({base,kind:'executor',action:'reap',snapshot:state.snapshot}),encoding:'utf8',timeout:5000});
 assert.equal(result.status,3,result.stderr);assert.match(result.stdout,/liveness unknown/);assert.equal(fs.existsSync(lock),true);
});

test('inspection refuses directory symlinks, owner symlinks, missing owners and FIFO owners',t=>{
 const base=fixture(t),target=path.join(base,'target');fs.mkdirSync(target);fs.writeFileSync(path.join(target,'owner.json'),JSON.stringify({pid:deadPid(),process_groups:[]}));
 fs.symlinkSync(target,path.join(base,'executor.lock'));assert.equal(inspectExecutorLock(base).status,'unsafe');
 const missing=fixture(t);fs.mkdirSync(path.join(missing,'executor.lock'));assert.equal(inspectExecutorLock(missing).status,'unsafe');
 const fifo=fixture(t),lock=path.join(fifo,'executor.lock');fs.mkdirSync(lock);execFileSync('mkfifo',[path.join(lock,'owner.json')]);
 const start=Date.now();assert.equal(inspectExecutorLock(fifo).status,'unsafe');assert.ok(Date.now()-start<3000,'FIFO rejection must not block');
});

test('guard symlinks and hardlinks fail closed without redirecting mutations',t=>{
 for(const link of ['symbolic','hard']){
  const base=fixture(t),target=path.join(base,'guard-target');fs.writeFileSync(target,'untouched');
  if(link==='symbolic')fs.symlinkSync(target,path.join(base,'.executor.lock.guard'));else fs.linkSync(target,path.join(base,'.executor.lock.guard'));
  child(base,`assert.throws(()=>createExecutorLock(lock,owner));assert.equal(fs.existsSync(lock),false);`);
  assert.equal(fs.readFileSync(target,'utf8'),'untouched');
 }
});

test('actual watchdog release preserves a foreign incarnation',t=>{
 child(fixture(t),`const release=acquireWatchdogLock(base),watchLock=path.join(base,'watchdog.lock');fs.renameSync(watchLock,watchLock+'.previous');fs.mkdirSync(watchLock);const foreign=JSON.stringify({pid:process.pid,lock_token:'foreign'});fs.writeFileSync(path.join(watchLock,'owner.json'),foreign);assert.throws(release,/ownership changed/);assert.equal(fs.readFileSync(path.join(watchLock,'owner.json'),'utf8'),foreign);`);
});

test('initial publication failure aborts and drains the actual child before surfacing',async t=>{
 const base=fixture(t),lock=path.join(base,'executor.lock'),owner={pid:process.pid,process_groups:[]},controller=new AbortController();createExecutorLock(lock,owner);
 let pid,first=true,healthy=false;
 await assert.rejects(runWithExecutorOwnership(lock,owner,'synthetic-initial-publication',async(onState,assertHealthy,protect)=>{
  await supervise(process.execPath,['-e','setInterval(()=>{},1000)'],{signal:controller.signal,killGraceMs:30,proofWaitMs:100,
   onGroupState:protect(state=>{pid=state.process_group_pid;onState(state);if(first){first=false;throw Error('initial publication failed');}})});
  assertHealthy();healthy=true;
 },()=>controller.abort()),/initial publication failed/);
 assert.equal(healthy,false);assert.equal(runnerGroupExited(pid),true);assert.equal(owner.process_groups.at(-1).process_group_exited,true);assert.equal(finalizeExecutorLock(lock,owner),true);
});

test('final publication failure reaches the health gate before any ingestion step',async t=>{
 const base=fixture(t),lock=path.join(base,'executor.lock'),owner={pid:process.pid,process_groups:[]},controller=new AbortController();createExecutorLock(lock,owner);let ingested=false,pid;
 await assert.rejects(runWithExecutorOwnership(lock,owner,'synthetic-final-publication',async(onState,assertHealthy,protect)=>{
  await supervise(process.execPath,['-e','process.exit(0)'],{signal:controller.signal,onGroupState:protect(state=>{pid=state.process_group_pid;onState(state);if(state.child_closed)throw Error('final publication failed');})});
  assertHealthy();ingested=true;
 },()=>controller.abort()),/final publication failed/);
 assert.equal(ingested,false);assert.equal(runnerGroupExited(pid),true);assert.equal(finalizeExecutorLock(lock,owner),true);
});

test('failed group save plus unproved cleanup retains the durable unknown-launch fence',async t=>{
 const base=fixture(t),lock=path.join(base,'executor.lock'),ownerPath=path.join(lock,'owner.json'),owner={pid:process.pid,process_groups:[]},controller=new AbortController();createExecutorLock(lock,owner);let pid;
 await assert.rejects(runWithExecutorOwnership(lock,owner,'synthetic-unproved-publication',async(onState,assertHealthy,protect)=>{
  const fenced=fs.readFileSync(ownerPath);fs.unlinkSync(ownerPath);fs.writeFileSync(ownerPath,fenced);
  await supervise(process.execPath,['-e','setInterval(()=>{},1000)'],{signal:controller.signal,killGraceMs:20,proofWaitMs:20,groupExited:()=>false,
   onGroupState:protect(state=>{pid=state.process_group_pid;onState(state);})});assertHealthy();
 },()=>controller.abort()),/ownership changed/);
 assert.equal(runnerGroupExited(pid),true,'native fixture must be cleaned even while the injected proof remains unknown');
 const retained=JSON.parse(fs.readFileSync(ownerPath));assert.equal(retained.pending_process_groups.length,1);assert.equal(retained.pending_process_groups[0].assignment_id,'synthetic-unproved-publication');assert.equal(retained.process_groups.length,0);
 assert.equal(owner.pending_process_groups.length,1);assert.equal(owner.process_groups[0].process_group_exited,false);assert.throws(()=>finalizeExecutorLock(lock,owner),/ownership changed/);
 const state=inspectExecutorLock(base,{isProcessAlive:()=>false});assert.equal(state.reason,'unregistered_process_group');
 assert.throws(()=>reconcileStaleLock({...state,status:'recoverable_stale'}),/fence requires inspection/);assert.equal(fs.existsSync(lock),true);
});

test('legacy absent fences remain compatible while malformed or pending fences deny reaping',t=>{
 for(const pending of [null,{},'unknown',[{assignment_id:'unknown-launch'}]]){
  const base=fixture(t),lock=legacy(base,deadPid()),ownerPath=path.join(lock,'owner.json'),owner=JSON.parse(fs.readFileSync(ownerPath));owner.pending_process_groups=pending;fs.writeFileSync(ownerPath,JSON.stringify(owner));
  const state=inspectExecutorLock(base);assert.equal(state.reason,'unregistered_process_group');assert.throws(()=>reconcileStaleLock({...state,status:'recoverable_stale'}),/fence requires inspection/);assert.equal(fs.existsSync(lock),true);
 }
});

test('maintenance contents prevent save, finalization and stale reaping',t=>{
 child(fixture(t),`createExecutorLock(lock,owner);fs.writeFileSync(path.join(lock,'maintenance.json'),'preserved');const bytes=fs.readFileSync(ownerPath,'utf8');assert.throws(()=>saveExecutorOwner(lock,owner),/Unexpected lock contents/);assert.throws(()=>finalizeExecutorLock(lock,owner),/Unexpected lock contents/);assert.equal(fs.readFileSync(ownerPath,'utf8'),bytes);assert.equal(fs.readFileSync(path.join(lock,'maintenance.json'),'utf8'),'preserved');`);
 const base=fixture(t),lock=legacy(base,deadPid()),state=inspectExecutorLock(base);fs.writeFileSync(path.join(lock,'maintenance.json'),'preserved');
 assert.throws(()=>reconcileStaleLock(state),/Unexpected lock contents/);assert.equal(fs.readFileSync(path.join(lock,'maintenance.json'),'utf8'),'preserved');
});

test('shared inspection waits for a coherent write and bounded busy guards are never stolen',async t=>{
 for(const seconds of [0.25,2.4]){
  const base=fixture(t),lock=legacy(base,deadPid()),ownerPath=path.join(lock,'owner.json');
  const guardPath=path.join(base,'.executor.lock.guard');fs.writeFileSync(guardPath,'');const guardInode=fs.statSync(guardPath).ino;
  const program=`import fcntl,os,sys,time\nguard=open(sys.argv[1],'r+');fcntl.flock(guard,fcntl.LOCK_EX)\nowner=open(sys.argv[2],'r+');raw=owner.read();owner.seek(0);owner.truncate();owner.write('{');owner.flush()\nprint('held',flush=True);time.sleep(float(sys.argv[3]));owner.seek(0);owner.truncate();owner.write(raw);owner.flush();owner.close();guard.close()`;
  const writer=spawn('python3',['-u','-c',program,guardPath,ownerPath,String(seconds)],{stdio:['ignore','pipe','pipe']});
  const exit=new Promise((resolve,reject)=>{writer.once('error',reject);writer.once('exit',code=>resolve(code));});
  await new Promise(resolve=>writer.stdout.once('data',resolve));
  const result=inspectExecutorLock(base);
  assert.equal(result.status,seconds<2?'recoverable_stale':'busy',JSON.stringify(result));
  assert.equal(fs.statSync(guardPath).ino,guardInode);assert.equal(await exit,0);
  assert.equal(inspectExecutorLock(base).status,'recoverable_stale');
 }
});

test('two actual competing watchdog reacquirers allow one live owner and preserve its release',async t=>{
 const base=fixture(t),lock=path.join(base,'watchdog.lock');fs.mkdirSync(lock);fs.writeFileSync(path.join(lock,'owner.json'),JSON.stringify({pid:deadPid(),started_at:'legacy'}));
 const code=`import {acquireWatchdogLock} from ${JSON.stringify(watchUrl)};let release;process.send({ready:true});process.on('message',message=>{if(message==='go'){try{release=acquireWatchdogLock(${JSON.stringify(base)});process.send({acquired:true,pid:process.pid});}catch(error){process.send({acquired:false,error:error.message});}}else if(message==='finish'){try{release?.();process.send({finished:true});}catch(error){process.send({releaseError:error.message});}process.disconnect();}});`;
 const contenders=[0,1].map(()=>spawn(process.execPath,['--input-type=module','-e',code],{stdio:['ignore','pipe','pipe','ipc']}));
 t.after(()=>{for(const contender of contenders)if(contender.exitCode===null)contender.kill();});
 const next=contender=>new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('Fixture contender timeout')),5000);contender.once('message',message=>{clearTimeout(timeout);resolve(message);});});
 assert.deepEqual(await Promise.all(contenders.map(next)),[{ready:true},{ready:true}]);
 const responses=contenders.map(next);for(const contender of contenders)contender.send('go');
 const results=await Promise.all(responses);assert.equal(results.filter(result=>result.acquired).length,1,JSON.stringify(results));
 const winner=results.find(result=>result.acquired);assert.equal(JSON.parse(fs.readFileSync(path.join(lock,'owner.json'))).pid,winner.pid);
 const finished=contenders.map(next);for(const contender of contenders)contender.send('finish');
 assert.deepEqual(await Promise.all(finished),[{finished:true},{finished:true}]);assert.equal(fs.existsSync(lock),false);
 assert.equal(fs.existsSync(path.join(base,'.watchdog.lock.guard')),true,'persistent guard inode must remain');
});
