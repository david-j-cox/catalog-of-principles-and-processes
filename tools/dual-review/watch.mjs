// Conservative supervisor for the bounded dual-review runner. It never overlaps
// executors and never repairs or relaxes scientific judgments.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { lockOperation } from './lock-safety.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(here,'../..');
const args=process.argv.slice(2);
const separator=args.indexOf('--');
const watchArgs=separator<0?args:args.slice(0,separator);
const childArgs=separator<0?[]:args.slice(separator+1);
const option=(name,fallback)=>{const i=watchArgs.indexOf(name);return i<0?fallback:watchArgs[i+1];};
const runtime=path.resolve(option('--runtime',path.join(root,'evidence/dual-review')));
const intervalMs=Number(option('--interval-seconds','30'))*1000;
const backoffMs=Number(option('--backoff-seconds','30'))*1000;
const restartWindowMs=Number(option('--restart-window-minutes','15'))*60*1000;
const maxRestarts=Number(option('--max-restarts','4'));
const maxLoadPerCpu=Number(option('--max-load-per-cpu','1.5'));
const minFreeBytes=Number(option('--min-free-gib','1'))*1024**3;

export function processAlive(pid,{kill=process.kill}={}){
 if(!Number.isInteger(pid)||pid<1)return null;
 try{kill(pid,0);return true;}catch(error){return error.code==='ESRCH'?false:null;}
}
export function processGroupExited(pid,{kill=process.kill}={}){
 if(process.platform==='win32'||!Number.isInteger(pid)||pid<1)return null;
 try{kill(-pid,0);return false;}catch(error){return error.code==='ESRCH'?true:null;}
}
export function inspectExecutorLock(base,{isProcessAlive=processAlive,isGroupExited=processGroupExited}={}){
 const lock=path.join(base,'executor.lock'),ownerPath=path.join(lock,'owner.json');
 let current;
 try{current=lockOperation(lock,'inspect');}catch(error){return{status:error.message.includes('Mutation guard busy; defer')?'busy':'unsafe',reason:error.message.includes('Unexpected lock contents')?'unexpected_executor_lock_shape':error.message.includes('Mutation guard busy; defer')?'mutation_guard_busy':'unreadable_executor_lock',lock,ownerPath,error:error.message};}
 if(current.idle)return{status:'idle',lock,ownerPath};
 const {owner,snapshot}=current;
 const parent=isProcessAlive(owner.pid);
 const groups=owner.process_groups.map(group=>({process_group_pid:group?.process_group_pid,exited:isGroupExited(group?.process_group_pid)}));
 if(parent===true)return{status:'active',lock,ownerPath,owner,snapshot,parent_alive:true,groups};
 if(owner.pending_process_groups!==undefined&&(!Array.isArray(owner.pending_process_groups)||owner.pending_process_groups.length))return{status:'unsafe',reason:'unregistered_process_group',lock,ownerPath,owner,snapshot,parent_alive:parent,groups};
 if(parent!==false||groups.some(group=>group.exited!==true&&group.exited!==false))return{status:'unsafe',reason:'unknown_process_liveness',lock,ownerPath,owner,snapshot,parent_alive:parent,groups};
 if(groups.some(group=>group.exited===false))return{status:'unsafe',reason:'orphan_process_group_alive',lock,ownerPath,owner,snapshot,parent_alive:false,groups};
 return{status:'recoverable_stale',lock,ownerPath,owner,snapshot,parent_alive:false,groups};
}
export function restartBudget(restarts,{now=Date.now(),windowMs=15*60*1000,max=4}={}){
 const recent=restarts.filter(at=>Number.isFinite(at)&&now-at<windowMs);
 return{allowed:recent.length<max,recent};
}
export function resourceGate({load=os.loadavg()[0],cpus=os.cpus().length,free=os.freemem(),maxPerCpu=1.5,minFree=1024**3}={}){
 if(!Number.isFinite(load)||!Number.isInteger(cpus)||cpus<1||!Number.isFinite(free))return{allowed:false,reason:'unknown_resources'};
 if(load/cpus>maxPerCpu)return{allowed:false,reason:'load',load,cpus};
 if(free<minFree)return{allowed:false,reason:'memory',free,minFree};
 return{allowed:true,load,cpus,free};
}
export function reconcileStaleLock(state){
 if(state?.status!=='recoverable_stale')throw Error('Executor lock is not proved stale');
 // Preflight is only a candidate. The helper revalidates this exact incarnation
 // and freshly probes owner/all groups under the guard immediately before reap.
 const result=lockOperation(state.lock,'reap',{snapshot:state.snapshot});
 return path.join(path.dirname(state.lock),result.receipt);
}

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function appendEvent(event){
 const directory=path.join(runtime,'watchdog');fs.mkdirSync(directory,{recursive:true,mode:0o700});
 fs.appendFileSync(path.join(directory,'events.jsonl'),JSON.stringify({at:new Date().toISOString(),...event})+'\n',{mode:0o600});
}
function state(){return JSON.parse(execFileSync('python3',[path.join(here,'review.py'),'--runtime',runtime,'state'],{encoding:'utf8',maxBuffer:20*1024*1024}));}
function complete(){const current=state();return current.pending_A===0&&current.pending_B===0;}
export function acquireWatchdogLock(base=runtime){
 const lock=path.join(base,'watchdog.lock');
 const owner={pid:process.pid,started_at:new Date().toISOString(),lock_token:randomUUID()};
 const held=lockOperation(lock,'acquire_watchdog',{owner});
 return()=>lockOperation(lock,'release',{snapshot:held.snapshot});
}
async function main(){
 if(!Number.isFinite(intervalMs)||intervalMs<1000||!Number.isFinite(backoffMs)||backoffMs<1000||!Number.isFinite(restartWindowMs)||restartWindowMs<60000||!Number.isInteger(maxRestarts)||maxRestarts<1||!Number.isFinite(maxLoadPerCpu)||maxLoadPerCpu<=0||!Number.isFinite(minFreeBytes)||minFreeBytes<0)throw Error('Invalid watchdog bounds');
 if(!childArgs.length)throw Error('Pass the runner command after --');
 fs.mkdirSync(runtime,{recursive:true});const release=acquireWatchdogLock();let child=null,stopping=false,restarts=[];
 const stop=signal=>{stopping=true;appendEvent({event:'watchdog_signal',signal});if(child&&!child.killed)child.kill('SIGTERM');};
 process.on('SIGINT',()=>stop('SIGINT'));process.on('SIGTERM',()=>stop('SIGTERM'));
 try{
  appendEvent({event:'watchdog_started',pid:process.pid,command:childArgs});
  while(!stopping){
   const executor=inspectExecutorLock(runtime);
   if(executor.status==='busy'){await sleep(intervalMs);continue;}
   if(executor.status==='active'){await sleep(intervalMs);continue;}
   if(executor.status==='unsafe'){appendEvent({event:'watchdog_stopped_unsafe',reason:executor.reason});throw Error(`Unsafe executor state: ${executor.reason}`);}
   if(executor.status==='recoverable_stale'){const receipt=reconcileStaleLock(executor);appendEvent({event:'stale_lock_reconciled',receipt});}
   if(complete()){appendEvent({event:'catalog_complete'});break;}
   const budget=restartBudget(restarts,{windowMs:restartWindowMs,max:maxRestarts});restarts=budget.recent;
   if(!budget.allowed){appendEvent({event:'watchdog_stopped_restart_limit',recent_restarts:restarts.length});throw Error('Watchdog restart limit reached');}
   const resources=resourceGate({maxPerCpu:maxLoadPerCpu,minFree:minFreeBytes});
   if(!resources.allowed){appendEvent({event:'launch_deferred_resources',...resources});await sleep(intervalMs);continue;}
   const [command,...argv]=childArgs;restarts.push(Date.now());appendEvent({event:'runner_started',restart_count_window:restarts.length});
   child=spawn(command,argv,{cwd:root,stdio:'inherit'});
   const result=await new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));child=null;
   appendEvent({event:'runner_exited',...result});if(stopping)break;await sleep(backoffMs);
  }
 }finally{appendEvent({event:'watchdog_exited',stopping});release();}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{console.error(error.message);process.exitCode=1;});
