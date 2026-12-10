import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { inspectExecutorLock, restartBudget, resourceGate, reconcileStaleLock } from './watch.mjs';

const fixture=t=>{const runtime=fs.mkdtempSync(path.join(os.tmpdir(),'dual-watch-'));t.after(()=>fs.rmSync(runtime,{recursive:true,force:true}));return runtime;};
const owner=(runtime,value)=>{const lock=path.join(runtime,'executor.lock');fs.mkdirSync(lock);fs.writeFileSync(path.join(lock,'owner.json'),JSON.stringify(value));return lock;};

test('executor inspection distinguishes idle, active, safely stale, and unsafe groups',t=>{
 const idle=fixture(t);assert.equal(inspectExecutorLock(idle).status,'idle');
 const active=fixture(t);owner(active,{pid:10,process_groups:[]});assert.equal(inspectExecutorLock(active,{isProcessAlive:()=>true,isGroupExited:()=>true}).status,'active');
 const stale=fixture(t);owner(stale,{pid:10,process_groups:[{process_group_pid:20}]});assert.equal(inspectExecutorLock(stale,{isProcessAlive:()=>false,isGroupExited:()=>true}).status,'recoverable_stale');
 const orphan=fixture(t);owner(orphan,{pid:10,process_groups:[{process_group_pid:20}]});assert.equal(inspectExecutorLock(orphan,{isProcessAlive:()=>false,isGroupExited:()=>false}).reason,'orphan_process_group_alive');
 const unknown=fixture(t);owner(unknown,{pid:10,process_groups:[]});assert.equal(inspectExecutorLock(unknown,{isProcessAlive:()=>null,isGroupExited:()=>true}).reason,'unknown_process_liveness');
});

test('unexpected or unreadable lock contents always fail closed',t=>{
 const malformed=fixture(t),lock=path.join(malformed,'executor.lock');fs.mkdirSync(lock);fs.writeFileSync(path.join(lock,'owner.json'),'{');
 assert.equal(inspectExecutorLock(malformed).status,'unsafe');
 const extra=fixture(t);owner(extra,{pid:10,process_groups:[]});fs.writeFileSync(path.join(extra,'executor.lock','extra'),'x');
 assert.equal(inspectExecutorLock(extra,{isProcessAlive:()=>false,isGroupExited:()=>true}).reason,'unexpected_executor_lock_shape');
});

test('stale reconciliation requires proof, records evidence, and removes only the exact lock',t=>{
 const exitedPid=Number(execFileSync(process.execPath,['-e','console.log(process.pid)'],{encoding:'utf8'}).trim());
 const runtime=fixture(t),lock=owner(runtime,{pid:exitedPid,process_groups:[{process_group_pid:exitedPid}]});
 const state=inspectExecutorLock(runtime,{isProcessAlive:()=>false,isGroupExited:()=>true});
 const receipt=reconcileStaleLock(state,{now:()=>new Date('2026-11-18T10:00:00.000Z')});
 assert.equal(fs.existsSync(lock),false);assert.equal(JSON.parse(fs.readFileSync(receipt)).action,'removed_proved_stale_executor_lock');
 assert.throws(()=>reconcileStaleLock({status:'active'}),/not proved stale/);
});

test('restart budget uses a bounded rolling window',()=>{
 assert.equal(restartBudget([100,200],{now:300,windowMs:250,max:3}).allowed,true);
 assert.equal(restartBudget([100,200,250],{now:300,windowMs:250,max:3}).allowed,false);
 assert.deepEqual(restartBudget([1,250],{now:300,windowMs:100,max:3}).recent,[250]);
});

test('resource gate defers high load, low memory, and unknown measurements',()=>{
 assert.equal(resourceGate({load:2,cpus:4,free:2e9,maxPerCpu:1,minFree:1e9}).allowed,true);
 assert.equal(resourceGate({load:9,cpus:4,free:2e9,maxPerCpu:1,minFree:1e9}).reason,'load');
 assert.equal(resourceGate({load:2,cpus:4,free:5e8,maxPerCpu:1,minFree:1e9}).reason,'memory');
 assert.equal(resourceGate({load:NaN,cpus:4,free:2e9}).reason,'unknown_resources');
});
