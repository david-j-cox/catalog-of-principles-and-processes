// One narrow original-preserving recovery: completed native outputs held only by
// current-thread shell snapshot cleanup ENOENT. Never rewrites failed receipts.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {inspectNative,expectedMissingSnapshot,assertNoOtherWriter} from './third-review.mjs';
const root='/Users/davidjcox/Documents/SideProjects/catalog-of-principles-and-processes';
const runtime=path.join(root,'evidence/dual-review/third-review');
const here=path.dirname(fileURLToPath(import.meta.url));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const assert=(condition,message)=>{if(!condition)throw Error(message);};
const write=(file,value)=>{const bytes=Buffer.from(JSON.stringify(value,null,2)+'\n');if(fs.existsSync(file))assert(fs.readFileSync(file).equals(bytes),'Conflicting recovery artifact');else fs.writeFileSync(file,bytes,{flag:'wx',mode:0o600});};
assert(!fs.existsSync(path.join(root,'evidence/dual-review/executor.lock')),'Existing executor owner; recovery held');assertNoOtherWriter(root);
const locking=await import(pathToFileURL(path.join(root,'tools/dual-review/run.mjs')));
const lock=path.join(root,'evidence/dual-review/executor.lock'),owner={pid:process.pid,started_at:new Date().toISOString(),status:'running',purpose:'blind-C-native-output-recovery',process_groups:[],pending_process_groups:[]};
locking.createExecutorLock(lock,owner);
try{
assertNoOtherWriter(root);
const ids=['c2aa284b-0038-460f-8503-19c3e3645d77','6c6b618f-273d-4634-9cc3-ec66a66833a2'];
for(const id of ids){
 const folder=path.join(runtime,'executions',id),originalPath=path.join(folder,'receipt.json'),raw=fs.readFileSync(originalPath),original=JSON.parse(raw);
 assert(original.status==='failed'&&original.error==='Unknown native stderr diagnostic; preserved and held','Not a qualifying original diagnostic hold');
 const sup=original.supervisor;assert(sup?.child_closed===true&&sup.process_group_exited===true&&sup.exit_code===0,'Native clean completion not proved');
 try{process.kill(-sup.process_group_pid,0);throw Error('Native group still present');}catch(error){if(error.code!=='ESRCH')throw error;}
 const answerBytes=fs.readFileSync(path.join(folder,'answer.json')),answer=JSON.parse(answerBytes),eventsBytes=fs.readFileSync(path.join(folder,'events.jsonl')),stderrBytes=fs.readFileSync(path.join(folder,'stderr.log'));
 const threads=inspectNative(eventsBytes.toString(),answer,stderrBytes.toString());
 assert(stderrBytes.toString().split('\n').some(line=>expectedMissingSnapshot(line,threads[0])),'Expected exact cleanup warning missing');
 const recoveryPath=path.join(folder,'recovery-native-receipt.json');
 const recoveredAt=fs.existsSync(recoveryPath)?JSON.parse(fs.readFileSync(recoveryPath)).recovery.recovered_at:new Date().toISOString();
 const derived={...original,status:'native_complete',thread_ids:threads,recovery:{original_receipt:originalPath,original_receipt_sha256:sha(raw),stderr_sha256:sha(stderrBytes),reason:'completed_native_missing_shell_snapshot_cleanup_ENOENT',recovered_at:recoveredAt}};
 write(recoveryPath,derived);
 const packet=path.join(runtime,'packets',id,'packet.json'),output=path.join(runtime,'packets',id,'output.jsonl');
 assert(original.packet_sha256===sha(fs.readFileSync(packet)),'Original packet bytes changed');
 const lines=Buffer.from(answer.reviews.map(row=>JSON.stringify(row)).join('\n')+'\n');
 if(fs.existsSync(output))assert(fs.readFileSync(output).equals(lines),'Existing original output changed');else fs.writeFileSync(output,lines,{flag:'wx',mode:0o600});
 const result=JSON.parse(execFileSync('python3',[path.join(here,'third_review.py'),'--root',root,'--runtime',runtime,'validate-output','--packet',packet,'--output',output,'--receipt',recoveryPath],{encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'},maxBuffer:4*1024*1024}));
 assert(fs.readFileSync(originalPath).equals(raw),'Original failed receipt changed');
 assert(fs.readFileSync(path.join(folder,'answer.json')).equals(answerBytes),'Original answer changed');
 write(path.join(folder,'cleanup-recovery-result.json'),{...result,original_failed_receipt_sha256:sha(raw),native_answer_sha256:sha(answerBytes),native_events_sha256:sha(eventsBytes),stderr_sha256:sha(stderrBytes),original_failed_status_preserved:true});
 console.log(JSON.stringify({event:'unchanged_C_originals_recovered',assignment_id:id,ingested:result.ingested,rejected:result.rejected,missing_uuids:result.missing_uuids}));
}
}finally{assert(locking.finalizeExecutorLock(lock,owner),'Recovery lock retained; inspect ownership');}
