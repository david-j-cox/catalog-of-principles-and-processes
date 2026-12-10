// Opt-in operational recovery only. This module never repairs scientific answers.
// It is deliberately not imported by the live runner until separate parent review.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {benignStartupDiagnostic,RETRY_BINDINGS,reserveAutomaticRetry,startupRetryEligible} from './startup-retry.candidate.mjs';
export {reserveStartupRetry as reserveSharedStartupRetry} from './startup-retry.candidate.mjs';

const family='single_duplicate_affirmative_term';
const partialError='Reviewer has 1 rejected and 0 missing rows; 19 valid originals preserved';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const assert=(ok,message)=>{if(!ok)throw Error(message);};
const exactKeys=(value,keys)=>object(value)&&JSON.stringify(Object.keys(value).sort())===JSON.stringify([...keys].sort());
const canonical=value=>JSON.stringify(value,(_,v)=>object(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const same=(a,b)=>canonical(a)===canonical(b);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const canonicalFile=file=>path.join(fs.realpathSync(path.dirname(path.resolve(file))),path.basename(file));
export function partialProcessGroupExited(pid,{kill=process.kill,platform=process.platform}={}){
 if(platform==='win32'||!Number.isInteger(pid)||pid<1)return false;
 try{kill(-pid,0);return false;}catch(error){return error.code==='ESRCH';}
}
function proveGroupExit(receipt,groupExited,onUnprovedGroup,stage){
 let exited=false;try{exited=groupExited(receipt.process_group_pid)===true;}catch{/* Unknown is never absence. */}
 if(!exited){
  onUnprovedGroup({process_group_pid:receipt.process_group_pid,process_group_exited:false,partial_recovery_probe:`${stage}_exit_unproved`,observed_at:new Date().toISOString()});
  throw Error('Partial reviewer group exit is not proved now');
 }
}

function parseJSON(bytes){
 const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes),stack=[];
 for(let i=0;i<text.length;i++){
  const ch=text[i];
  if(ch==='{'||ch==='['){stack.push(ch==='{'?new Set():null);assert(stack.length<=64,'Unknown JSON depth');}
  else if(ch==='}'||ch===']')stack.pop();
  else if(ch==='"'){
   const start=i++;
   for(;i<text.length;i++){if(text[i]==='\\')i++;else if(text[i]==='"')break;}
   let next=i+1;while(next<text.length&&/\s/u.test(text[next]))next++;
   if(text[next]===':'){const k=JSON.parse(text.slice(start,i+1)),keys=stack.at(-1);assert(keys&&!keys.has(k),'Duplicate JSON key');keys.add(k);}
  }
 }
 return JSON.parse(text);
}
function artifact(runtime,file,max=64*1024*1024){
 const base=fs.realpathSync(runtime),absolute=path.resolve(file),relative=path.relative(base,absolute);
 assert(relative&&!relative.startsWith(`..${path.sep}`)&&relative!=='..'&&!path.isAbsolute(relative),'Artifact outside runtime');
 let current=base;
 for(const part of relative.split(path.sep)){
  current=path.join(current,part);const stat=fs.lstatSync(current);
  assert(!stat.isSymbolicLink()&&(current===absolute?stat.isFile():stat.isDirectory()),'Unknown artifact path');
 }
 const before=fs.lstatSync(absolute);assert(before.size<=max,'Artifact exceeds bound');
 const fd=fs.openSync(absolute,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);let bytes,opened;
 try{opened=fs.fstatSync(fd);assert(opened.isFile()&&opened.ino===before.ino&&opened.dev===before.dev,'Artifact changed before read');bytes=fs.readFileSync(fd);}finally{fs.closeSync(fd);}
 const after=fs.lstatSync(absolute);
 assert(after.isFile()&&!after.isSymbolicLink()&&after.ino===opened.ino&&after.dev===opened.dev&&after.size===bytes.length&&bytes.length<=max,'Artifact changed during read');
 return{path:absolute,sha256:hash(bytes),bytes};
}
// Call once at an explicitly enabled driver's launch. The resulting raw SHA is
// constant for every Python child, including the first partial inspection.
export function pinPartialBaseline(root,configuredPath){
 assert(typeof configuredPath==='string'&&configuredPath.trim(),'Explicit partial baseline path required');
 const pinned=artifact(root,path.resolve(root,configuredPath));
 assert(object(parseJSON(pinned.bytes)),'Unknown baseline payload');
 return Object.freeze({path:pinned.path,sha256:pinned.sha256});
}
function successfulExit(receipt){
 const s=receipt.supervisor;
 return s?.reason==='complete'&&s.child_closed===true&&s.process_group_exited===true&&s.exit_code===0&&s.exit_signal===null&&
  Array.isArray(s.signal_errors)&&s.signal_errors.length===0&&s.timeout_kind===null&&Number.isInteger(s.process_group_pid)&&s.process_group_pid>0&&s.process_group_pid===receipt.process_group_pid;
}

// Known event shape is not a filesystem isolation proof. Commands remain subject
// to the existing packet-only instructions and independent execution audits.
export function cleanPartialTrace(eventsText,stderrText,receipt,answer){
 try{
  assert(typeof eventsText==='string'&&eventsText.endsWith('\n')&&typeof stderrText==='string','Incomplete diagnostics');
  assert(stderrText.split('\n').filter(line=>line.trim()).every(benignStartupDiagnostic),'Unknown diagnostic');
  const events=eventsText.split('\n').filter(line=>line.trim()).map(line=>parseJSON(Buffer.from(line)));
  assert(events.length>=4&&exactKeys(events[0],['type','thread_id'])&&events[0].type==='thread.started'&&events[0].thread_id===receipt.thread_ids[0],'Unknown thread prefix');
  assert(exactKeys(events[1],['type'])&&events[1].type==='turn.started','Unknown turn prefix');
  const pending=new Map(),seen=new Set();let finalMessage;
  for(const [i,event]of events.entries()){
   if(i<2)continue;
   if(event.type==='turn.completed'){
    assert(i===events.length-1&&exactKeys(event,['type','usage'])&&exactKeys(event.usage,['input_tokens','cached_input_tokens','output_tokens'])&&Object.values(event.usage).every(n=>Number.isInteger(n)&&n>=0)&&pending.size===0,'Unknown completed turn');
    continue;
   }
   assert(['item.started','item.completed'].includes(event.type)&&exactKeys(event,['type','item']),'Unknown event');
   const item=event.item;assert(object(item)&&typeof item.id==='string'&&item.id,'Unknown item');
   if(item.type==='agent_message'){
    assert(event.type==='item.completed'&&exactKeys(item,['id','type','text'])&&typeof item.text==='string'&&!seen.has(item.id),'Unknown agent message');seen.add(item.id);finalMessage=item.text;continue;
   }
   assert(item.type==='command_execution'&&exactKeys(item,['id','type','command','aggregated_output','exit_code','status'])&&typeof item.command==='string'&&item.command&&typeof item.aggregated_output==='string','Unknown command item');
   if(event.type==='item.started'){
    assert(item.status==='in_progress'&&item.exit_code===null&&!seen.has(item.id),'Unknown command start');seen.add(item.id);pending.set(item.id,item.command);
   }else{
    assert(item.status==='completed'&&item.exit_code===0&&pending.get(item.id)===item.command,'Failed/unmatched command');pending.delete(item.id);
   }
  }
  assert(events.at(-1).type==='turn.completed'&&events.at(-2)?.type==='item.completed'&&events.at(-2)?.item?.type==='agent_message'&&same(parseJSON(Buffer.from(finalMessage)),answer),'Final answer differs from completed context');
  return true;
 }catch{return false;}
}

export async function inspectPartialAttempt(job,runtime,{root:catalogRoot=path.resolve(runtime,'../..'),schemaFactory,inspectAuthoritative,groupExited=partialProcessGroupExited,onUnprovedGroup=()=>{}}={}){
 try{
  assert(uuid(job.assignment_id)&&['A','B'].includes(job.pass)&&!job.retry_of,'Unknown original job');
  const base=fs.realpathSync(runtime),execution=path.join(base,'executions',job.assignment_id),folder=path.join(base,'packets',job.assignment_id);
  assert(canonicalFile(job.packet)===path.join(folder,'packet.json')&&canonicalFile(job.output)===path.join(folder,'output.jsonl'),'Unknown job paths');
  const files=[...['receipt.json','answer.json','schema.json','validation.json','valid-only.jsonl','events.jsonl','stderr.log'].map(f=>path.join(execution,f)),...['packet.json','assignment.json','packet-seal.json','output.jsonl'].map(f=>path.join(folder,f))];
  const snapshots=files.map(file=>artifact(base,file));
  const get=name=>snapshots.find(s=>s.path===path.join(execution,name));
  const receipt=parseJSON(get('receipt.json').bytes),answer=parseJSON(get('answer.json').bytes),packet=parseJSON(snapshots.find(s=>s.path===path.join(folder,'packet.json')).bytes);
  assert(receipt.assignment_id===job.assignment_id&&receipt.status==='partial_rejected'&&receipt.error===partialError&&receipt.ingested===19&&typeof receipt.reviewer_id==='string'&&receipt.reviewer_id&&typeof receipt.finished_at==='string'&&Number.isFinite(Date.parse(receipt.finished_at)),'Unknown partial receipt');
  assert(successfulExit(receipt)&&Array.isArray(receipt.thread_ids)&&receipt.thread_ids.length===1&&typeof receipt.thread_ids[0]==='string'&&receipt.thread_ids[0],'Unproved clean context');
  proveGroupExit(receipt,groupExited,onUnprovedGroup,'original');
  assert(Array.isArray(receipt.rejected)&&receipt.rejected.length===1&&receipt.rejected[0].reason==='Duplicate affirmative label'&&uuid(receipt.rejected[0].uuid)&&Array.isArray(receipt.missing_uuids)&&receipt.missing_uuids.length===0,'Unsupported rejection family');
  assert(packet.assignment?.assignment_id===job.assignment_id&&packet.assignment.pass===job.pass&&!packet.assignment.retry_of&&Array.isArray(packet.records)&&packet.records.length===20&&packet.assignment.uuids.length===20&&new Set(packet.assignment.uuids).size===20,'Unknown original assignment');
  assert(Array.isArray(job.uuids)&&same([...job.uuids].sort(),[...packet.assignment.uuids].sort()),'Changed job targets');
  assert(cleanPartialTrace(get('events.jsonl').bytes.toString('utf8'),get('stderr.log').bytes.toString('utf8'),receipt,answer),'Unclean partial trace');
  assert(typeof schemaFactory==='function'&&get('schema.json').bytes.equals(Buffer.from(JSON.stringify(schemaFactory(packet,receipt.reviewer_id)))),'Captured schema differs from pinned builder');
  const proof=await inspectAuthoritative(execution);
  const target=receipt.rejected[0].uuid,record=packet.records.find(r=>r.uuid===target);
  assert(proof?.eligible===true&&proof.family===family&&hex(proof.proof_sha256)&&proof.original_assignment_id===job.assignment_id&&proof.pass===job.pass&&same(proof.uuids,[target])&&proof.staged_originals===19&&proof.original_reviewer_id===receipt.reviewer_id&&same(proof.original_thread_ids,receipt.thread_ids),'Unknown authoritative partial proof');
  assert(Array.isArray(proof.selected_bindings)&&proof.selected_bindings.length===1&&same(proof.selected_bindings[0],Object.fromEntries(RETRY_BINDINGS.map(k=>[k,record[k]]))),'Changed partial binding');
  assert(object(proof.artifact_hashes)&&Object.keys(proof.artifact_hashes).length&&Object.values(proof.artifact_hashes).every(hex),'Unknown proof artifacts');
  const catalog=fs.realpathSync(catalogRoot);
  for(const before of snapshots)assert(proof.artifact_hashes[path.relative(catalog,before.path)]===before.sha256,'Authority did not pin original artifact bytes');
  for(const before of snapshots)assert(artifact(base,before.path).sha256===before.sha256,'Partial artifact changed during inspection');
  proveGroupExit(receipt,groupExited,onUnprovedGroup,'original');
  return{eligible:true,execution,proof,receipt,packet,budgetPacket:{assignment:packet.assignment,records:[record]},artifacts:Object.fromEntries(snapshots.map(s=>[s.path,s.sha256]))};
 }catch{return null;}
}

export function reservePartialRetry(attempt,{runtime,...options}={}){
 assert(attempt?.eligible===true,'No authoritative partial recovery proof');
 return reserveAutomaticRetry(attempt.budgetPacket,{...options,runtime,family:'partial_duplicate_term'});
}
export async function checkPartialRetry(job,retry,attempt,runtime,{checkAuthoritative}={}){
 assert(attempt?.eligible===true&&uuid(retry.assignment_id)&&retry.retry_of===job.assignment_id&&retry.pass===job.pass&&same(retry.uuids,attempt.proof.uuids),'Unknown partial retry');
 const base=fs.realpathSync(runtime),folder=path.join(base,'packets',retry.assignment_id);
 assert(canonicalFile(retry.packet)===path.join(folder,'packet.json')&&canonicalFile(retry.output)===path.join(folder,'output.jsonl')&&canonicalFile(retry.operational_receipt)===path.join(folder,'partial-recovery.json'),'Unknown fresh packet paths');
 const files=['packet.json','assignment.json','packet-seal.json','partial-recovery.json'].map(p=>artifact(base,path.join(folder,p))),fresh=parseJSON(files[0].bytes),assignment=parseJSON(files[1].bytes),seal=parseJSON(files[2].bytes);
 assert(files[3].sha256===retry.operational_receipt_sha256,'Fresh operational receipt hash changed');
 assert(exactKeys(fresh,['assignment','protocol','vocabulary','codebook','records'])&&same(fresh.assignment,assignment)&&hex(seal.sha256),'Unknown sealed fresh packet');
 assert(exactKeys(assignment,[...Object.keys(attempt.packet.assignment),'retry_of'])&&assignment.assignment_id===retry.assignment_id&&assignment.retry_of===job.assignment_id&&same(assignment.uuids,attempt.proof.uuids)&&Number.isFinite(Date.parse(assignment.created_at)),'Fresh packet assignment changed');
 for(const key of Object.keys(attempt.packet.assignment).filter(k=>!['assignment_id','created_at','uuids','evidence_chars','oversized_single_article'].includes(k)))assert(same(assignment[key],attempt.packet.assignment[key]),'Fresh method assignment changed');
 for(const key of ['protocol','codebook','vocabulary'])assert(same(fresh[key],attempt.packet[key]),'Fresh method payload changed');
 assert(same(fresh.records,attempt.budgetPacket.records)&&fresh.records.length===1,'Fresh source differs from sealed original');
 const chars=[...fresh.records[0].evidence].length;
 assert(assignment.evidence_chars===chars&&assignment.oversized_single_article===(chars>240000),'Fresh evidence coverage metadata changed');
 const absent=file=>{try{fs.lstatSync(file);throw Error('Fresh execution already has artifacts');}catch(error){if(error.code!=='ENOENT')throw error;}};
 absent(retry.output);absent(path.join(base,'executions',retry.assignment_id));
 assert(typeof checkAuthoritative==='function','Authoritative pre-dispatch check required');
 const checked=await checkAuthoritative(attempt.execution,attempt.proof.proof_sha256,retry.packet);
 assert(checked?.eligible===true&&checked.proof_sha256===attempt.proof.proof_sha256&&checked.original_assignment_id===job.assignment_id&&checked.retry_assignment_id===retry.assignment_id&&checked.pass===job.pass&&same(checked.uuids,attempt.proof.uuids),'Fresh current-state proof changed');
 for(const before of files)assert(artifact(base,before.path).sha256===before.sha256,'Fresh packet changed during pre-dispatch check');
 for(const [file,sha]of Object.entries(attempt.artifacts))assert(artifact(base,file).sha256===sha,'Original artifact changed before fresh dispatch');
 absent(retry.output);absent(path.join(base,'executions',retry.assignment_id));
 return checked;
}
function privateDirectory(runtime,parts){
 let directory=fs.realpathSync(runtime);
 for(const part of parts){directory=path.join(directory,part);try{fs.mkdirSync(directory,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}const s=fs.lstatSync(directory);assert(s.isDirectory()&&!s.isSymbolicLink()&&(s.mode&0o077)===0,'Unsafe partial receipt directory');}
 return directory;
}
export function recordPartialRetryLink(job,retry,attempt,reservation,runtime){
 assert(uuid(job.assignment_id)&&uuid(retry.assignment_id)&&attempt?.eligible===true,'Unknown partial link identity');
 const directory=privateDirectory(runtime,['partial-retries','links']);
 fs.writeFileSync(path.join(directory,`${retry.assignment_id}.json`),JSON.stringify({schema_version:1,family,original_assignment_id:job.assignment_id,original_reviewer_id:attempt.receipt.reviewer_id,original_thread_ids:attempt.receipt.thread_ids,retry_assignment_id:retry.assignment_id,pass:job.pass,uuids:attempt.proof.uuids,proof_sha256:attempt.proof.proof_sha256,binding_keys:reservation.keys,original_artifacts:attempt.artifacts,created_at:new Date().toISOString()},null,2)+'\n',{flag:'wx',mode:0o600});
}
export async function recordPartialRetryCompletion(job,retry,attempt,runtime,{schemaFactory,validateAuthoritative,groupExited=partialProcessGroupExited,onUnprovedGroup=()=>{}}={}){
 assert(uuid(job.assignment_id)&&uuid(retry.assignment_id)&&attempt?.eligible===true,'Unknown partial completion identity');
 const folder=path.join(runtime,'executions',retry.assignment_id),packetFolder=path.join(runtime,'packets',retry.assignment_id);
 const files=[...['receipt.json','answer.json','events.jsonl','stderr.log','schema.json','validation.json','valid-only.jsonl'].map(p=>artifact(runtime,path.join(folder,p))),...['packet.json','assignment.json','packet-seal.json','output.jsonl'].map(p=>artifact(runtime,path.join(packetFolder,p)))];
 const get=name=>files.find(f=>f.path===path.join(fs.realpathSync(runtime),'executions',retry.assignment_id,name));
 const current=parseJSON(get('receipt.json').bytes);
 assert(current.assignment_id===retry.assignment_id&&current.status==='complete'&&!Object.hasOwn(current,'error')&&current.ingested===1&&successfulExit(current)&&current.reviewer_id!==attempt.receipt.reviewer_id&&typeof current.reviewer_id==='string'&&current.reviewer_id&&Array.isArray(current.thread_ids)&&current.thread_ids.length===1&&typeof current.thread_ids[0]==='string'&&current.thread_ids[0]&&!attempt.receipt.thread_ids.includes(current.thread_ids[0])&&current.rejected?.length===0&&current.missing_uuids?.length===0,'Fresh partial recovery did not complete');
 proveGroupExit(current,groupExited,onUnprovedGroup,'fresh');
 const answer=parseJSON(get('answer.json').bytes),fresh=parseJSON(files.find(f=>f.path===path.join(fs.realpathSync(runtime),'packets',retry.assignment_id,'packet.json')).bytes);
 assert(exactKeys(answer,['reviews'])&&Array.isArray(answer.reviews)&&answer.reviews.length===1&&exactKeys(fresh,['assignment','protocol','vocabulary','codebook','records'])&&exactKeys(fresh.assignment,[...Object.keys(attempt.packet.assignment),'retry_of'])&&fresh.assignment.assignment_id===retry.assignment_id&&fresh.assignment.retry_of===job.assignment_id&&fresh.assignment.pass===job.pass&&same(fresh.assignment.uuids,attempt.proof.uuids)&&same(fresh.records,attempt.budgetPacket.records),'Fresh recovery is not the exact selected assignment');
 for(const key of ['protocol','codebook','vocabulary'])assert(same(fresh[key],attempt.packet[key]),'Fresh completed method payload changed');
 for(const key of Object.keys(attempt.packet.assignment).filter(k=>!['assignment_id','created_at','uuids','evidence_chars','oversized_single_article'].includes(k)))assert(same(fresh.assignment[key],attempt.packet.assignment[key]),'Fresh completed method assignment changed');
 const row=answer.reviews[0];
 assert(row.uuid===attempt.proof.uuids[0]&&row.pass===job.pass&&row.assignment_id===retry.assignment_id&&row.reviewer_id===current.reviewer_id&&RETRY_BINDINGS.every(key=>row[key]===attempt.budgetPacket.records[0][key]),'Fresh answer binding or identity mismatch');
 const lines=file=>file.bytes.toString('utf8').split('\n').filter(line=>line.trim()).map(line=>parseJSON(Buffer.from(line)));
 assert(same(lines(get('valid-only.jsonl')),[row])&&same(lines(files.find(f=>f.path===path.join(fs.realpathSync(runtime),'packets',retry.assignment_id,'output.jsonl'))),[row]),'Fresh saved output differs from original answer');
 const expected={assignment_id:retry.assignment_id,expected:1,valid_uuids:attempt.proof.uuids,rejected:[],missing_uuids:[]};
 assert(same(parseJSON(get('validation.json').bytes),expected),'Fresh validation did not accept the exact row');
 assert(typeof schemaFactory==='function'&&get('schema.json').bytes.equals(Buffer.from(JSON.stringify(schemaFactory(fresh,current.reviewer_id)))),'Fresh schema differs from pinned builder');
 assert(cleanPartialTrace(new TextDecoder('utf-8',{fatal:true}).decode(get('events.jsonl').bytes),new TextDecoder('utf-8',{fatal:true}).decode(get('stderr.log').bytes),current,answer),'Fresh recovery has unknown diagnostics or incomplete trace');
 const rowHash=hash(canonical(row)),saved=artifact(runtime,path.join(runtime,'reviews',job.pass,`${row.uuid}-${rowHash.slice(0,16)}.json`));
 const staged=parseJSON(saved.bytes);assert(staged.review_hash===rowHash&&same(staged.review,row)&&same(staged.assignment,fresh.assignment),'Fresh validated row was not staged unchanged');
 assert(typeof validateAuthoritative==='function','Fresh completion requires authoritative strict validation');
 assert(same(await validateAuthoritative(retry,path.join(folder,'valid-only.jsonl')),expected),'Fresh current strict validation failed');
 for(const before of [...files,saved])assert(artifact(runtime,before.path).sha256===before.sha256,'Fresh artifacts changed during completion proof');
 proveGroupExit(current,groupExited,onUnprovedGroup,'fresh');
 const directory=privateDirectory(runtime,['partial-retries','completions']);
 fs.writeFileSync(path.join(directory,`${retry.assignment_id}.json`),JSON.stringify({schema_version:1,family,logical_status:'complete_after_fresh_context_retry',original_assignment_id:job.assignment_id,original_status:'partial_rejected',original_staged:19,retry_assignment_id:retry.assignment_id,retry_reviewer_id:current.reviewer_id,retry_thread_ids:current.thread_ids,retry_ingested:1,pass:job.pass,uuids:attempt.proof.uuids,fresh_validated_review:{path:saved.path,sha256:saved.sha256,review_hash:rowHash},fresh_artifacts:Object.fromEntries(files.map(f=>[f.path,f.sha256])),finished_at:new Date().toISOString()},null,2)+'\n',{flag:'wx',mode:0o600});
}

// One decision tree, not nested recovery wrappers. Any fresh attempt's failure
// propagates directly; neither family can retry the other's retry.
export async function runWithBoundedRecovery(job,signal,{runAttempt,shouldRetry=()=>true,startup,partial,onRecovered=()=>{}}={}){
 try{return await runAttempt(job,signal);}
 catch(originalError){
  const allowed=()=>!signal?.aborted&&shouldRetry()===true&&!job.retry_of;
  if(!allowed())throw originalError;
  let config,attempt,targets;
  if(startup&&originalError.message==='Reviewer timed out'){
   attempt=await startup.inspectAttempt(job);if(!startupRetryEligible(attempt,{signalAborted:signal?.aborted}))throw originalError;
   config=startup;targets=job.uuids;
  }else if(partial&&originalError.message===partialError){
   assert(typeof partial.preflightRetry==='function'&&typeof partial.recordCompletion==='function','Partial recovery requires authoritative pre-dispatch and completion checks');
   attempt=await partial.inspectAttempt(job);if(attempt?.eligible!==true)throw originalError;
   config=partial;targets=attempt.proof.uuids;
  }else throw originalError;
  if(!allowed())throw originalError;
  const reservation=await config.reserve(job,attempt);
  if(!reservation.allowed||!allowed())throw originalError;
  const retry=await config.createRetry(job,attempt);
  assert(uuid(retry.assignment_id)&&retry.assignment_id!==job.assignment_id&&retry.retry_of===job.assignment_id&&retry.pass===job.pass&&Array.isArray(retry.uuids)&&same([...retry.uuids].sort(),[...targets].sort()),'Recovery must use one fresh same-pass sealed target set');
  if(!allowed())throw originalError;
  await config.recordLink(job,retry,attempt,reservation);
  if(!allowed())throw originalError;
  await config.preflightRetry?.(job,retry,attempt);
  if(!allowed())throw originalError;
  const value=await runAttempt(retry,signal);
  await config.recordCompletion?.(job,retry,attempt);
  await onRecovered({family:config===partial?family:'startup_timeout',original_assignment_id:job.assignment_id,retry_assignment_id:retry.assignment_id,pass:job.pass,uuids:targets});
  return value;
 }
}
