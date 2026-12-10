import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStartupMonitor } from './startup-retry.mjs';
import { supervise, startupArtifactsAbsent } from './run.mjs';

const prefix='{"type":"thread.started","thread_id":"fresh-thread"}\n{"type":"turn.started"}\n';
const emit=`process.stdout.write(${JSON.stringify(prefix)});`;
test('actual artifact probe accepts only ENOENT, including dangling links and unknown I/O',t=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'startup-artifacts-'));
 t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const absent=path.join(directory,'absent'),file=path.join(directory,'answer.json'),link=path.join(directory,'dangling');
 fs.writeFileSync(file,'{}');fs.symlinkSync(absent,link);
 assert.equal(startupArtifactsAbsent([absent]),true);
 assert.equal(startupArtifactsAbsent([absent,file]),false);
 assert.equal(startupArtifactsAbsent([link]),false,'lstat must see a dangling symlink as present');
 for(const code of ['EACCES','EPERM','EIO','ENOTDIR'])assert.equal(startupArtifactsAbsent([absent],{
  lstatSync:()=>{throw Object.assign(Error('unknown artifact state'),{code});}
 }),false,code);
 assert.equal(startupArtifactsAbsent([absent],{lstatSync:()=>{throw Object.assign(Error('absent'),{code:'ENOENT'});}}),true);
});
test('startup monitor accepts split exact startup prefix and only known benign diagnostics',()=>{
 const monitor=createStartupMonitor();
 monitor.observe('stdout',prefix.slice(0,25));assert.equal(monitor.eligible(),false);
 monitor.observe('stdout',prefix.slice(25));
 monitor.observe('stderr','Reading additional input from stdin...\n');
 assert.equal(monitor.eligible(),true);
 monitor.observe('stdout','{"type":"item.started","item":{"type":"command_execution"}}\n');
 assert.equal(monitor.eligible(),false);
 monitor.observe('stdout',prefix);assert.equal(monitor.eligible(),false,'never rearm after any work');
});
test('unknown, malformed, extra, partial, capacity/auth and oversized data never establish startup eligibility',()=>{
 for(const [channel,value] of [
  ['stdout','{"type":"unknown"}\n'],['stdout','oops\n'],['stdout','{'],
  ['stdout','{"type":"turn.started"}\n'],['stdout',' '.repeat(65537)],
  ['stderr','usage limit reached\n'],['stderr','authentication failed\n'],['stderr','unknown diagnostic\n'],['stderr','partial diagnostic']
 ]){
  const monitor=createStartupMonitor();monitor.observe('stdout',prefix);monitor.observe(channel,value);
  assert.equal(monitor.eligible(),false,JSON.stringify([channel,value.slice(0,80)]));
 }
 for(const value of [
  '{"type":"thread.started","thread_id":"fresh","extra":true}\n{"type":"turn.started"}\n',
  '{"type":"thread.started","thread_id":""}\n{"type":"turn.started"}\n',
  '{"type":"turn.started"}\n{"type":"thread.started","thread_id":"fresh"}\n'
 ]){const monitor=createStartupMonitor();monitor.observe('stdout',value);assert.equal(monitor.eligible(),false);}
});

test('exact startup-only stall uses separate deadline and proves ignored-TERM group cleanup',async()=>{
 let error;const start=Date.now();
 try{await supervise(process.execPath,['-e',`${emit}process.on('SIGTERM',()=>{});setInterval(()=>{},1000);`],
  {startupTimeoutMs:180,timeoutMs:1600,killGraceMs:50,proofWaitMs:100});}catch(caught){error=caught;}
 assert.equal(error?.message,'Reviewer timed out');assert.equal(error.supervisor.reason,'timeout');
 assert.equal(error.supervisor.timeout_kind,'startup');assert.equal(error.supervisor.exit_signal,'SIGKILL');
 assert.equal(error.supervisor.process_group_exited,process.platform!=='win32');
 assert.equal(error.supervisor.startup_watchdog.status,'startup_only');
 assert.ok(Date.now()-start<1300,'must use short startup deadline rather than hard cap');
});

test('first actual reviewer work cancels startup watchdog while ordinary hard deadline remains',async()=>{
 const working=`${emit}setTimeout(()=>process.stdout.write('{"type":"item.started","item":{"type":"command_execution"}}\\n'),50);`;
 let final;
 await supervise(process.execPath,['-e',`${working}setTimeout(()=>process.exit(0),300);`],
  {startupTimeoutMs:180,timeoutMs:1600,onGroupState:state=>{final=state;}});
 assert.equal(final.reason,'complete');assert.equal(final.startup_watchdog.status,'ineligible');assert.equal(final.timeout_kind,null);
 let error;
 try{await supervise(process.execPath,['-e',`${working}setInterval(()=>{},1000);`],
  {startupTimeoutMs:180,timeoutMs:350,killGraceMs:30});}catch(caught){error=caught;}
 assert.equal(error.supervisor.timeout_kind,'hard');
});

test('unknown or partial output/diagnostics, and absent startup events, retain hard cap',async()=>{
 for(const extra of [
  `process.stdout.write('{"type":"unknown"}\\n');`,
  `process.stdout.write('{"type":');`,
  `process.stderr.write('capacity reached\\n');`,
  `process.stderr.write('auth failed\\n');`,
  `process.stderr.write('unknown diagnostic');`
 ]){
  let final;
  await supervise(process.execPath,['-e',`${emit}${extra}setTimeout(()=>process.exit(0),270);`],
   {startupTimeoutMs:160,timeoutMs:1400,onGroupState:state=>{final=state;}});
  assert.equal(final.reason,'complete');assert.equal(final.timeout_kind,null);
 }
 let final;
 await supervise(process.execPath,['-e','setTimeout(()=>process.exit(0),270);'],
  {startupTimeoutMs:160,timeoutMs:1400,onGroupState:state=>{final=state;}});
 assert.equal(final.startup_watchdog.status,'waiting');assert.equal(final.reason,'complete');
});

test('known artifacts, unknown artifact state and explicit disable cannot trigger startup stop',async()=>{
 for(const startupCanStop of [()=>false,()=>{throw Error('cannot inspect output');}]){
  let final;
  await supervise(process.execPath,['-e',`${emit}setTimeout(()=>process.exit(0),270);`],
   {startupTimeoutMs:160,timeoutMs:1400,startupCanStop,onGroupState:state=>{final=state;}});
  assert.equal(final.reason,'complete');assert.equal(final.timeout_kind,null);
 }
 let final;
 await supervise(process.execPath,['-e',`${emit}setTimeout(()=>process.exit(0),270);`],
  {startupTimeoutMs:0,timeoutMs:1400,onGroupState:state=>{final=state;}});
 assert.equal(final.reason,'complete');assert.equal(final.startup_watchdog.timeout_ms,0);
});
