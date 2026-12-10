// One narrowly bounded recovery for a timeout with no observable reviewer work.
// These markers are operational receipts, never scientific assessments.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

export const RETRY_BINDINGS = ['uuid','title','evidence_hash','citation_hash','vocabulary_hash','protocol_hash','codebook_hash','evidence_tier'];
const policy='one_startup_timeout_retry_per_bound_record_v1';
const json=value=>JSON.stringify(value,null,2)+'\n';
const exactKeys=(value,keys)=>JSON.stringify(Object.keys(value).sort())===JSON.stringify([...keys].sort());
export const benignStartupDiagnostic=line=>/^(Reading additional input from stdin\.\.\.|\S+\s+WARN codex_skills::interface: ignoring interface\.icon_(small|large): icon path with '\.\.' must resolve under plugin assets\/\s*)$/.test(line);
const startupEvent=(event,index)=>index===0?event?.type==='thread.started'&&typeof event.thread_id==='string'&&!!event.thread_id&&exactKeys(event,['type','thread_id']):index===1&&event?.type==='turn.started'&&exactKeys(event,['type']);
function artifactExists(file,{lstatSync=fs.lstatSync}={}) {
 try{lstatSync(file);return true;}catch(error){if(error.code==='ENOENT')return false;throw error;}
}
export function startupArtifactsAbsent(files,options) {
 try{return files.every(file=>!artifactExists(file,options));}catch{return false;}
}

// Observe only the bounded startup prefix, never retain source/tool/model text.
// Partial chunks are normal while streaming; an incomplete line at the deadline
// cannot establish the exact no-work prefix and must keep the ordinary hard cap.
export function createStartupMonitor() {
 let status='waiting',events=0;
 const pending={stdout:'',stderr:''};
 const disable=()=>{status='ineligible';pending.stdout='';pending.stderr='';};
 return {
  observe(channel,chunk){
   if(status==='ineligible')return;
   const incoming=chunk.toString('utf8');
   if(!['stdout','stderr'].includes(channel)||Buffer.byteLength(pending[channel]+incoming)>65536){disable();return;}
   pending[channel]+=incoming;
   let end;
   while((end=pending[channel].indexOf('\n'))>=0){
    const line=pending[channel].slice(0,end);pending[channel]=pending[channel].slice(end+1);
    if(!line.trim())continue;
    if(channel==='stderr'){if(!benignStartupDiagnostic(line)){disable();return;}}
    else{
     let event;try{event=JSON.parse(line);}catch{disable();return;}
     if(!startupEvent(event,events)){disable();return;}
     events++;status=events===2?'startup_only':'waiting';
    }
   }
  },
  eligible:()=>status==='startup_only'&&!pending.stdout.trim()&&!pending.stderr.trim(),
  snapshot:()=>({status,events,partial_stdout:!!pending.stdout.trim(),partial_stderr:!!pending.stderr.trim()})
 };
}

export function startupRetryEligible(attempt,{signalAborted=false}={}) {
 if(signalAborted||!attempt)return false;
 const {receipt:r,eventsText,stderrText}=attempt;
 if(!r||r.status!=='failed'||r.error!=='Reviewer timed out'||!r.finished_at||r.ingested)return false;
 const exit=r.supervisor;
 if(!exit||exit.reason!=='timeout'||exit.child_closed!==true||exit.process_group_exited!==true)return false;
 if(attempt.answerExists||attempt.outputExists||attempt.validationExists)return false;
 if(typeof eventsText!=='string'||typeof stderrText!=='string')return false;
 let events;try{events=eventsText.split('\n').filter(line=>line.trim()).map(JSON.parse);}catch{return false;}
 if(events.length!==2||!events.every(startupEvent))return false;
 // Unknown diagnostics fail closed, even if they do not look like a rate/auth error.
 return stderrText.split('\n').filter(line=>line.trim()).every(benignStartupDiagnostic);
}

export function retryBindingKey(record,stage) {
 if(!['A','B'].includes(stage)||!RETRY_BINDINGS.every(key=>typeof record[key]==='string'&&record[key]))throw Error('Invalid startup retry binding');
 const bound=Object.fromEntries(RETRY_BINDINGS.map(key=>[key,record[key]]));
 return createHash('sha256').update(JSON.stringify({pass:stage,...bound})).digest('hex');
}

export function reserveAutomaticRetry(packet,{runtime,family='startup_timeout',now=()=>new Date().toISOString(),lstatSync=fs.lstatSync,writeFileSync=fs.writeFileSync}={}) {
 if(!['startup_timeout','partial_duplicate_term'].includes(family))throw Error('Unknown automatic retry family');
 const assignment=packet?.assignment;
 if(!assignment?.assignment_id||assignment.retry_of||!['A','B'].includes(assignment.pass)||!Array.isArray(packet.records)||!packet.records.length)throw Error('Invalid retry packet');
 const keys=packet.records.map(record=>retryBindingKey(record,assignment.pass));
 if(new Set(keys).size!==keys.length)throw Error('Duplicate retry record binding');
 // Both recovery families use the historical keyspace. Old startup markers
 // consume the shared budget, and old runners also recognize partial markers.
 const base=fs.realpathSync(runtime);
 if(!lstatSync(path.resolve(runtime)).isDirectory()||lstatSync(path.resolve(runtime)).isSymbolicLink())throw Error('Invalid retry runtime');
 let directory=base;
 for(const name of ['startup-retries','bindings']){
  directory=path.join(directory,name);
  try{fs.mkdirSync(directory,{mode:0o700});}catch(error){if(error.code!=='EEXIST')throw error;}
  const stat=lstatSync(directory);if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('Unsafe retry budget directory');
 }
 if(keys.some(key=>artifactExists(path.join(directory,`${key}.json`),{lstatSync})))return {allowed:false,reason:'retry_budget_exhausted',keys};
 // Exclusive markers survive restarts, regrouping and crashes. Partial reservation
 // on an I/O failure deliberately consumes its markers rather than permitting repeats.
 for(let i=0;i<keys.length;i++){
  const marker={schema_version:1,policy:family==='startup_timeout'?policy:'one_automatic_retry_per_bound_record_v1',
   ...(family==='startup_timeout'?{}:{retry_family:family}),original_assignment_id:assignment.assignment_id,
   pass:assignment.pass,binding_key:keys[i],binding:Object.fromEntries(RETRY_BINDINGS.map(key=>[key,packet.records[i][key]])),reserved_at:now()};
  try{writeFileSync(path.join(directory,`${keys[i]}.json`),json(marker),{flag:'wx',mode:0o600});}
  catch(error){if(error.code==='EEXIST')return {allowed:false,reason:'retry_budget_exhausted',keys};throw error;}
 }
 return {allowed:true,keys};
}

export function reserveStartupRetry(packet,options) {
 return reserveAutomaticRetry(packet,{...options,family:'startup_timeout'});
}

function limitedText(file) {
 const stat=fs.lstatSync(file);
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size>65536)throw Error('Startup diagnostics are absent, nonregular or oversized');
 return fs.readFileSync(file,'utf8');
}

export function inspectStartupAttempt(job,runtime,artifactOptions) {
 const folder=path.join(runtime,'executions',job.assignment_id);
 try{return {receipt:JSON.parse(limitedText(path.join(folder,'receipt.json'))),
  eventsText:limitedText(path.join(folder,'events.jsonl')),stderrText:limitedText(path.join(folder,'stderr.log')),
  answerExists:artifactExists(path.join(folder,'answer.json'),artifactOptions),outputExists:artifactExists(job.output,artifactOptions),
  validationExists:artifactExists(path.join(folder,'validation.json'),artifactOptions)};}
 catch{return null;}
}

export function recordStartupRetryLink(job,retry,attempt,reservation,runtime) {
 const directory=path.join(runtime,'startup-retries','links');fs.mkdirSync(directory,{recursive:true,mode:0o700});
 const events=attempt.eventsText.split('\n').filter(line=>line.trim()).map(JSON.parse);
 fs.writeFileSync(path.join(directory,`${retry.assignment_id}.json`),json({schema_version:1,policy,
  original_assignment_id:job.assignment_id,original_reviewer_id:attempt.receipt.reviewer_id,
  original_thread_id:events[0].thread_id,retry_assignment_id:retry.assignment_id,
  pass:job.pass,binding_keys:reservation.keys,created_at:new Date().toISOString()}),{flag:'wx',mode:0o600});
}

export async function runWithStartupRetry(job,signal,{runAttempt,inspectAttempt,reserve,createRetry,recordLink,shouldRetry=()=>true}={}) {
 try{return await runAttempt(job,signal);}
 catch(originalError){
  if(signal?.aborted||!shouldRetry()||originalError.message!=='Reviewer timed out')throw originalError;
  const attempt=await inspectAttempt(job);
  if(!startupRetryEligible(attempt,{signalAborted:signal?.aborted})||!shouldRetry())throw originalError;
  const reservation=await reserve(job,attempt);
  if(!reservation.allowed)throw originalError;
  if(signal?.aborted||!shouldRetry())throw originalError;
  const retry=await createRetry(job,attempt);
  if(retry.assignment_id===job.assignment_id||retry.pass!==job.pass||
     !Array.isArray(retry.uuids)||JSON.stringify([...retry.uuids].sort())!==JSON.stringify([...job.uuids].sort()))throw Error('Retry must be a fresh assignment for the identical pass and records');
  await recordLink(job,retry,attempt,reservation);
  if(signal?.aborted||!shouldRetry())throw originalError;
  // Deliberately nonrecursive: a second timeout, invalid judgment, capacity/auth
  // error, or other failure propagates to the normal drain-and-stop path.
  return runAttempt(retry,signal);
 }
}
