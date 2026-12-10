// Complete local stdin transport, not evidence of model attention/comprehension.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {createStartupMonitor} from './startup-retry.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const assert=(ok,message)=>{if(!ok)throw Error(message);};
const json=value=>JSON.stringify(value,null,2)+'\n';
function directoryChain(directory){
 const absolute=path.resolve(directory);let current=path.parse(absolute).root;
 for(const part of absolute.slice(current.length).split(path.sep).filter(Boolean)){
  current=path.join(current,part);const stat=fs.lstatSync(current);assert(stat.isDirectory()&&!stat.isSymbolicLink(),'Unknown input directory ancestor');
 }
 return absolute;
}
const privateWrite=(file,bytes)=>{directoryChain(path.dirname(file));fs.writeFileSync(file,bytes,{flag:'wx',mode:0o600});};
function strictJSON(bytes){
 const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes),stack=[];
 for(let i=0;i<text.length;i++){
  if(text[i]==='{'||text[i]==='['){stack.push(text[i]==='{'?new Set():null);assert(stack.length<=64,'Unknown packet JSON depth');}
  else if(text[i]==='}'||text[i]===']')stack.pop();
  else if(text[i]==='"'){
   const start=i++;
   for(;i<text.length;i++){if(text[i]==='\\')i++;else if(text[i]==='"')break;}
   let next=i+1;while(next<text.length&&/\s/u.test(text[next]))next++;
   if(text[next]===':'){const k=JSON.parse(text.slice(start,i+1)),keys=stack.at(-1);assert(keys&&!keys.has(k),'Duplicate packet JSON key');keys.add(k);}
  }
 }
 return JSON.parse(text);
}
function regularBytes(file){
 directoryChain(path.dirname(file));
 const before=fs.lstatSync(file);assert(before.isFile()&&!before.isSymbolicLink(),'Unknown input artifact');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);let bytes,s;
 try{s=fs.fstatSync(fd);assert(s.isFile()&&s.ino===before.ino&&s.dev===before.dev,'Input artifact changed');bytes=fs.readFileSync(fd);}finally{fs.closeSync(fd);}
 directoryChain(path.dirname(file));const after=fs.lstatSync(file);assert(after.isFile()&&!after.isSymbolicLink()&&after.ino===s.ino&&after.dev===s.dev&&after.size===bytes.length,'Input artifact changed');return bytes;
}
export function preparePacketInput({folder,originalPacketBytes,packetBytes,instructions}){
 assert(Buffer.isBuffer(originalPacketBytes)&&Buffer.isBuffer(packetBytes)&&typeof instructions==='string'&&instructions,'Complete packet/instructions required');
 originalPacketBytes=Buffer.from(originalPacketBytes);packetBytes=Buffer.from(packetBytes);
 assert(Buffer.from(JSON.stringify(strictJSON(originalPacketBytes)),'utf8').equals(packetBytes),'Serialized stdin packet differs from complete sealed packet');
 directoryChain(folder);
 const dir=fs.lstatSync(folder);assert(dir.isDirectory()&&!dir.isSymbolicLink(),'Unknown input directory');
 const payload=path.join(folder,'stdin-packet.json'),instruction=path.join(folder,'stdin-instructions.txt'),manifestPath=path.join(folder,'stdin-input.json');
 privateWrite(payload,packetBytes);privateWrite(instruction,Buffer.from(instructions,'utf8'));
 const manifest={schema_version:1,mode:'stdin',transport:'native_cli_prompt_argument_plus_stdin_additional_context',packet_original_raw_sha256:sha(originalPacketBytes),packet_original_raw_bytes:originalPacketBytes.length,stdin_packet:{path:payload,sha256:sha(packetBytes),bytes:packetBytes.length},instruction_argument:{path:instruction,sha256:sha(Buffer.from(instructions,'utf8')),bytes:Buffer.byteLength(instructions)},whole_packet:true,truncated:false,attention_or_comprehension_proved:false,prepared_at:new Date().toISOString()};
 const manifestBytes=Buffer.from(json(manifest));privateWrite(manifestPath,manifestBytes);
 return{packetBytes,manifest,manifestPath,manifestSha256:sha(manifestBytes),deliveryPath:path.join(folder,'stdin-delivery.json')};
}
export function verifyPacketInput(plan){
 assert(sha(plan.packetBytes)===plan.manifest.stdin_packet.sha256&&plan.packetBytes.length===plan.manifest.stdin_packet.bytes,'Stdin memory bytes changed');
 assert(sha(regularBytes(plan.manifestPath))===plan.manifestSha256,'Input manifest changed');
 assert(regularBytes(plan.manifest.stdin_packet.path).equals(plan.packetBytes),'Stdin artifact changed');
 const instructions=regularBytes(plan.manifest.instruction_argument.path);assert(sha(instructions)===plan.manifest.instruction_argument.sha256&&instructions.length===plan.manifest.instruction_argument.bytes,'Instruction artifact changed');
 return true;
}
export function assertPacketDelivery(plan,state){
 verifyPacketInput(plan);
 assert(state?.status==='flushed'&&state.finish_observed===true&&!state.error&&state.intended_bytes===plan.packetBytes.length&&state.queued_bytes===plan.packetBytes.length&&state.locally_flushed_bytes===plan.packetBytes.length&&state.input_sha256===plan.manifest.stdin_packet.sha256,'Reviewer stdin delivery failed or unknown');
}
export function recordPacketDelivery(plan,state,supervisor){
 let verification={verified:true};try{verifyPacketInput(plan);}catch(error){verification={verified:false,error:error.message};}
 privateWrite(plan.deliveryPath,json({schema_version:1,mode:'stdin',manifest_path:plan.manifestPath,manifest_sha256:plan.manifestSha256,artifact_verification:verification,delivery:supervisor?.stdin_delivery||state||{status:'unknown'},supervisor:supervisor||null,recorded_at:new Date().toISOString(),attention_or_comprehension_proved:false}));
 assert(verification.verified,'Packet input artifact verification failed; delivery receipt retained');
}
export function createStdinDelivery(stream,bytes,{onFailure=()=>{},onState=()=>{},now=()=>new Date().toISOString()}={}){
 assert(stream&&typeof stream.end==='function'&&Buffer.isBuffer(bytes),'Writable stdin and complete Buffer required');
 bytes=Buffer.from(bytes); // Own asynchronous wire bytes; callers cannot mutate/revert them.
 const state={status:'pending',input_sha256:sha(bytes),intended_bytes:bytes.length,attempted_bytes:0,queued_bytes:0,locally_flushed_bytes:null,observed_consumed_bytes:null,finish_observed:false,close_observed:false,error:null,started_at:null,flushed_at:null};
 let terminal=false,started=false,reportedFailure=false,publishing=false,resolve;
 const done=new Promise(r=>{resolve=r;});
 const snapshot=()=>({...state,error:state.error?{...state.error}:null});
 const publish=()=>{if(publishing)return;publishing=true;try{onState(snapshot());}catch(error){fail('STDIN_RECEIPT_ERROR',error,false);}finally{publishing=false;}};
 const fail=(code,error,notify=true)=>{
  state.status='failed';state.error={code:code||error?.code||'STDIN_UNKNOWN_ERROR',message:error?.message||String(error||code)};
  if(notify)publish();
  if(!reportedFailure){reportedFailure=true;try{onFailure(snapshot());}catch(callbackError){state.failure_callback_error=callbackError.message;}}
  if(!terminal){terminal=true;resolve(snapshot());}
 };
 stream.on('error',error=>fail(error.code,error));
 stream.on('finish',()=>{
  state.finish_observed=true;
  if(state.status!=='failed'){
   if(sha(bytes)!==state.input_sha256){fail('STDIN_MEMORY_CHANGED');return;}
   state.status='flushed';state.locally_flushed_bytes=state.queued_bytes;state.flushed_at=now();publish();
  }
  if(!terminal){terminal=true;resolve(snapshot());}
 });
 stream.on('close',()=>{state.close_observed=true;if(!state.finish_observed&&state.status!=='failed')fail('STDIN_CLOSED_BEFORE_FINISH');else publish();});
 const abort=reason=>{if(!state.finish_observed&&state.status!=='failed')fail('STDIN_CANCELLED',Error(reason));if(!stream.destroyed)stream.destroy();};
 publish();
 return{done,snapshot,abort,
  start(){if(started||state.status==='failed')return;started=true;state.started_at=now();state.attempted_bytes=bytes.length;publish();if(state.status==='failed')return;
   try{stream.end(bytes);state.queued_bytes=bytes.length;publish();}catch(error){fail(error.code,error);}
  },
  childClosed(){if(!state.finish_observed&&state.status!=='failed')fail('CHILD_CLOSED_BEFORE_STDIN_FINISH');if(!stream.destroyed)stream.destroy();return snapshot();}
 };
}
export function inputProcessGroupExited(pid){
 if(process.platform==='win32'||!Number.isInteger(pid)||pid<1)return false;
 try{process.kill(-pid,0);return false;}catch(error){return error.code==='ESRCH';}
}

export function superviseWithInput(command, argv, {cwd, stdout, stderr, signal, timeoutMs=20*60*1000,startupTimeoutMs=0,startupCanStop=()=>true, killGraceMs=5000,proofWaitMs=1000,groupExited=inputProcessGroupExited,onGroupState=()=>{},input,onInputState=()=>{}}={}) {
 if(input!==undefined&&!Buffer.isBuffer(input))throw Error('Reviewer stdin requires complete Buffer');
 if(!Number.isFinite(startupTimeoutMs)||startupTimeoutMs<0)throw Error('Invalid startup watchdog timeout');
 return new Promise((resolve,reject)=>{
  const child=spawn(command,argv,{cwd,detached:process.platform!=='win32',stdio:[input===undefined?'ignore':'pipe','pipe','pipe']});
  let stopping=null, escalation,startupTimer,timeoutKind=null,signalErrors=[],delivery=null,callbackFailure=null;
  const startup=createStartupMonitor();
  const probe=()=>{try{return groupExited(child.pid)===true;}catch{return false;}};
  const kill=kind=>{try{if(process.platform==='win32')child.kill(kind);else if(child.pid)process.kill(-child.pid,kind);}catch(error){if(error.code!=='ESRCH')signalErrors.push({signal:kind,code:error.code||'unknown'});}};
  const stop=reason=>{if(stopping)return;stopping=reason;delivery?.abort(reason);kill('SIGTERM');escalation=setTimeout(()=>kill('SIGKILL'),killGraceMs);};
  const emitGroupState=state=>{try{onGroupState(state);}catch(error){callbackFailure ||= {code:error.code||'UNKNOWN_IO',message:error.message};if(state.child_closed!==true)stop('Reviewer execution receipt failed');}};
  const abort=()=>stop('Reviewer interrupted');
  const timer=setTimeout(()=>{if(!stopping)timeoutKind='hard';stop('Reviewer timed out');},timeoutMs);
  const observe=channel=>chunk=>{
   startup.observe(channel,chunk);
   if(startup.snapshot().status==='ineligible')clearTimeout(startupTimer);
  };
  if(startupTimeoutMs>0){
   child.stdout.on('data',observe('stdout'));child.stderr.on('data',observe('stderr'));
   startupTimer=setTimeout(()=>{
    let noArtifacts=false;try{noArtifacts=startupCanStop()===true;}catch{/* Unknown artifacts keep the hard cap. */}
    if(!stopping&&startup.eligible()&&noArtifacts&&(!delivery||delivery.snapshot().status==='flushed')){timeoutKind='startup';stop('Reviewer timed out');}
   },startupTimeoutMs);
  }
  if(stdout)child.stdout.pipe(stdout);else child.stdout.resume();
  if(stderr)child.stderr.pipe(stderr);else child.stderr.resume();
  if(child.pid)emitGroupState({process_group_pid:child.pid,process_group_exited:false,child_closed:false});
  signal?.addEventListener('abort',abort,{once:true});
  if(input!==undefined){
   delivery=createStdinDelivery(child.stdin,input,{onFailure:()=>stop('Reviewer stdin delivery failed'),onState:onInputState});
   if(signal?.aborted)abort();
   if(stopping)delivery.abort(stopping);else delivery.start();
  }else if(signal?.aborted)abort();
  const cleanup=()=>{clearTimeout(timer);clearTimeout(startupTimer);clearTimeout(escalation);signal?.removeEventListener('abort',abort);};
  const waitForExit=async duration=>{
   const end=Date.now()+duration;
   while(!probe()&&Date.now()<end)await new Promise(done=>setTimeout(done,Math.min(25,end-Date.now())));
   return probe();
  };
  child.once('error',error=>{delivery?.abort(error.message);cleanup();reject(error);});
  child.once('close',async(code,killedBy)=>{
   delivery?.childClosed();
   // A leader can close its pipes while descendants ignore TERM. Do not cancel
   // escalation or release ownership until bounded group cleanup has finished.
   clearTimeout(timer);clearTimeout(startupTimer);signal?.removeEventListener('abort',abort);
   let exited=probe();
   if(!exited){
    if(!stopping)stop('Reviewer left an unproved descendant process group');
    exited=await waitForExit(killGraceMs);
    if(!exited){kill('SIGKILL');exited=await waitForExit(proofWaitMs);}
   }
   cleanup();
   const inputState=delivery?.snapshot(),inputFailed=inputState&&inputState.status!=='flushed';
   const state={reason:inputFailed?'input_delivery_failed':stopping==='Reviewer timed out'?'timeout':stopping==='Reviewer interrupted'?'interrupted':stopping?'descendant_cleanup':'complete',child_closed:true,
    process_group_pid:child.pid,process_group_exited:exited,exit_code:code,exit_signal:killedBy,signal_errors:signalErrors,
    ...(inputState?{stdin_delivery:inputState}:{}),timeout_kind:timeoutKind,startup_watchdog:{timeout_ms:startupTimeoutMs,...startup.snapshot()}};
   emitGroupState(state);
   if(callbackFailure){state.reason='receipt_error';state.callback_error=callbackFailure;}
   if(stopping||inputFailed||callbackFailure){const error=Error(callbackFailure?'Reviewer execution receipt failed':inputFailed?'Reviewer stdin delivery failed':stopping);error.supervisor=state;reject(error);}
   else if(code!==0)reject(Error(`Reviewer exit ${code} (${killedBy||'no signal'})`));else resolve(code);
  });
 });
}

