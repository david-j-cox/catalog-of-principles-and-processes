// Private candidate: no scientific payload is edited and no model API is used.
import fs from 'node:fs';
import path from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
let inspectExecutorLock,processAlive,processGroupExited,acquireWatchdogLock,resourceGate,reconcileStaleLock;
const REVIEWED_EXECUTION_PINS=Object.freeze({"run.mjs":"c87b9414f2572e649b8db448853e3b8bc58f1495890e5acbbc817764d5509109","watch.mjs":"b9117b02caca52442cce0c29b2e8159658b65bc5771c413192cc9a6978bb7e6b","lock-safety.mjs":"b248474bce256bcfd308ce9afb78c23e2c9c514f70b9801c4db7f91dc1cd2440","lock-safety.py":"b33e6488b6772687d7757ce9689bf29d795eb5070cc709945d1f96cb0dfb4259","review.py":"6cdbb7fbc3ec9cce823d3e45d10ba4bee3eb0bd4e5121daa066cd94ca12b8da2","packet-input.mjs":"1851b74aaaa6f2e8a0edb9c9a0fbf3dff20b2a8ec7c496929d7fb98e048b95d1","startup-retry.mjs":"7c45c619195658a00c5607242bb598258bd7f71e7ccb18329653696739d15853","partial-retry.mjs":"428eca1c22e66ff605b04c3c043a8aed5ee7f5861a924d660c8b583a396a97bb","startup-retry.candidate.mjs":"407c9e9e4bb5cc785a7959364f396630886493e8d7d0fc176c70a067f8a3e325","partial_recovery.py":"f27b6e753aab6c8a0aa0c93aa328feccf6c8396e62f5351f384cdb64e2c91ed6","source_integrity.py":"915a5be5b615256554323be0314b3801c8b2da68706e47a7cda9d6d4e9565502","protocol.md":"1f93ed268ed33f68ef977643c50f8a265d7573fc89b199b9ad7ba2d9e9eae16b"});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const requireThat=(ok,message)=>{if(!ok)throw Error(message);};
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const baselineSHA='fcb3e3c2b01cfe554b99dbc67e091865e4be5f2fbf31d69974ba4fdd01fb29e3';
const ACK_FROM_SUPERVISOR_SHA='66c6c0020d7ecab54a896fefb99bc695f0b435a0e349141a071bc8f708902f95';
const ACK_EXTERNAL_IDENTITIES=Object.freeze([{"pid":98203,"lock_token":"96a1779e-577f-40ac-949f-4c6461d95734","started_at":"2026-11-30T10:08:17.844Z","directory":{"dev":16777229,"ino":53402361},"owner_file":{"dev":16777229,"ino":53402362}},{"pid":31123,"lock_token":"13fe1036-5aff-4ef1-820d-e0cec7ae98be","started_at":"2026-11-30T22:58:52.721Z"}]);
const timePattern='\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?Z';
const snapshotPattern='/Users/davidjcox/\\.codex/shell_snapshots/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\\.\\d+\\.sh';
const benignSnapshot=new RegExp('^'+timePattern+'[ \\t]+WARN codex_core::shell_snapshot: Failed to delete shell snapshot at (?:"'+snapshotPattern+'"|AbsolutePathBuf\\("'+snapshotPattern+'"\\)): Os \\{ code: 2, kind: NotFound, message: "No such file or directory" \\}$');
const recoveredTransport=new RegExp('^'+timePattern+'[ \\t]+WARN codex_core::responses_retry: stream disconnected - retrying sampling request \\(([1-5])/5 in (\\d{1,6})ms\\)\\.\\.\\. turn_id=([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}) retries=\\1 max_retries=5 sampling_error=stream disconnected before completion: IO error: received fatal alert: BadRecordMac$');
const benign=line=>/^(Reading additional input from stdin\.\.\.|\S+[ \t]+WARN codex_skills::interface: ignoring interface\.icon_(small|large): icon path with '\.\.' must resolve under plugin assets\/[ \t]*|\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z[ \t]+WARN codex_rollout::list: state db discrepancy during find_thread_path_by_id_str_in_subdir: falling_back)$/.test(line)||benignSnapshot.test(line);
const dangerous=/(?:usage\s*limit|rate[ -]?limit|(?:capacity|quota|credits?)\s*(?:exceeded|exhausted|unavailable)|(?:oauth|authentication)[^\n]{0,40}(?:failed|error|expired|required)|unauthori[sz]ed|(?:please|must|required to)\s+(?:sign[ -]?in|log[ -]?in)|http\s*(?:401|403|429)|(?:websocket|tls|ssl)[^\n]{0,40}(?:error|failed|closed)|(?:failed|unable)\s+to\s+(?:parse|read|open|load|authenticate|connect|continue|complete|proceed)|(?:fatal|internal|unexpected|unknown|authentication)\s+error|(?:error|failure)\s*:\s*\S|error\s+(?:parsing|reading|opening|loading|connecting))/i;
function directoryChain(directory){
 let current=path.parse(path.resolve(directory)).root;
 for(const part of path.resolve(directory).slice(current.length).split(path.sep).filter(Boolean)){
  current=path.join(current,part);const info=fs.lstatSync(current);requireThat(info.isDirectory()&&!info.isSymbolicLink(),'Unsafe directory '+current);
 }
}
export function regular(file,{optional=false,maxBytes=32*1024*1024}={}){
 directoryChain(path.dirname(file));let before;
 try{before=fs.lstatSync(file);}catch(error){if(optional&&error.code==='ENOENT')return null;throw error;}
 requireThat(before.isFile()&&!before.isSymbolicLink()&&before.nlink===1&&before.size<=maxBytes,'Unsafe artifact '+file);
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);let bytes,opened;
 try{opened=fs.fstatSync(fd);requireThat(opened.isFile()&&opened.nlink===1&&opened.dev===before.dev&&opened.ino===before.ino,'Artifact replaced '+file);bytes=fs.readFileSync(fd);}finally{fs.closeSync(fd);}
 const after=fs.lstatSync(file);
 requireThat(after.dev===opened.dev&&after.ino===opened.ino&&after.size===bytes.length&&after.mtimeMs===opened.mtimeMs&&after.ctimeMs===opened.ctimeMs,'Artifact changed '+file);
 return{file,bytes,sha256:sha(bytes),identity:{dev:after.dev,ino:after.ino,size:after.size,mtime_ms:after.mtimeMs,ctime_ms:after.ctimeMs}};
}
function parse(item){requireThat(item,'Missing artifact');return JSON.parse(item.bytes.toString('utf8'));}
function absent(file){requireThat(regular(file,{optional:true})===null,'Unexpected answer/output artifact '+file);}
function ensureDirectory(directory){
 try{fs.mkdirSync(directory,{mode:0o700});}catch(error){if(error.code!=='EEXIST')throw error;}
 directoryChain(directory);
}
function atomicJSON(file,value){
 directoryChain(path.dirname(file));regular(file,{optional:true});
 const temp=path.join(path.dirname(file),'.'+path.basename(file)+'.'+randomUUID());
 const fd=fs.openSync(temp,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_NOFOLLOW,0o600);
 try{fs.writeFileSync(fd,JSON.stringify(value,null,2)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
 fs.renameSync(temp,file);
}
const readJSON=(file,otherwise)=>{const item=regular(file,{optional:true});return item?parse(item):otherwise;};
export function newBudget(){return{version:1,failure_restart_total:0,consecutive_failures:0,failure_restarts:[],useful_assignments:[],launch_pending:false};}
export function guardBusySince(prior,status,now=Date.now()){
 if(status!=='busy')return undefined;
 requireThat(prior===undefined||Number.isFinite(prior)&&prior>=0,'Unknown guard-busy clock');
 const since=prior===undefined?now:prior;requireThat(now>=since&&now-since<90000,'Executor guard continuously busy for90s; manual inspection required');return since;
}
export function validateBudget(budget){
 requireThat(budget?.version===1&&Number.isInteger(budget.failure_restart_total)&&budget.failure_restart_total>=0&&Number.isInteger(budget.consecutive_failures)&&budget.consecutive_failures>=0&&budget.consecutive_failures<=budget.failure_restart_total&&Array.isArray(budget.failure_restarts)&&budget.failure_restarts.every(Number.isFinite)&&budget.failure_restarts.length===budget.failure_restart_total&&Array.isArray(budget.useful_assignments)&&budget.useful_assignments.every(x=>typeof x==='string')&&new Set(budget.useful_assignments).size===budget.useful_assignments.length&&typeof budget.launch_pending==='boolean','Unknown persistent restart budget');return budget;
}
export function reserveFailureRestart(budget,{now=Date.now(),useful=[]}={}){
 validateBudget(budget);const next=structuredClone(budget),fresh=useful.filter(id=>!next.useful_assignments.includes(id));
 if(fresh.length){next.consecutive_failures=0;next.useful_assignments.push(...fresh);}
 const recent=next.failure_restarts.filter(at=>now-at<2*60*60*1000);
 requireThat(recent.length<3&&next.failure_restart_total<3&&next.consecutive_failures<3,'Persistent recoverable-failure restart limit reached');
 next.failure_restart_total++;next.consecutive_failures++;next.failure_restarts.push(now);return next;
}
function noteUseful(budget,ids){const next=structuredClone(budget),fresh=ids.filter(id=>!next.useful_assignments.includes(id));if(fresh.length){next.consecutive_failures=0;next.useful_assignments.push(...fresh);}return next;}
export function profile(config){
 return[path.join(config.root,'tools/dual-review/run.mjs'),'--runtime',config.runtime,'--batches','600','--size','20','--workers','3','--source-integrity','1','--legacy-source-baseline',config.baseline,'--partial-retries','1','--packet-input','stdin'];
}
export function validateProfile(config){
 for(const name of ['root','runtime','baseline'])requireThat(typeof config[name]==='string'&&path.isAbsolute(config[name]),'Explicit absolute '+name+' required');
 directoryChain(config.root);directoryChain(config.runtime);
 requireThat(config.baselineSHA===baselineSHA,'Unapproved baseline SHA');
 requireThat(regular(config.baseline).sha256===config.baselineSHA,'Baseline raw SHA changed');
 requireThat(typeof config.supervisorSHA==='string'&&/^[a-f0-9]{64}$/.test(config.supervisorSHA)&&regular(fileURLToPath(import.meta.url)).sha256===config.supervisorSHA,'Parent-reviewed supervisor self SHA changed/missing');
 for(const [name,expected]of Object.entries(REVIEWED_EXECUTION_PINS))requireThat(regular(path.join(config.root,'tools/dual-review',name)).sha256===expected,'Reviewed execution dependency changed: '+name);
 for(const name of ['watch.mjs','lock-safety.mjs','lock-safety.py'])requireThat(regular(fileURLToPath(new URL('./'+name,import.meta.url))).sha256===REVIEWED_EXECUTION_PINS[name],'Imported execution dependency changed: '+name);
 // Leave headroom below30s for the bounded guarded inspection/helper call.
 requireThat(Number.isFinite(config.intervalMs)&&config.intervalMs>=50&&config.intervalMs<=15000,'Poll interval must be50..15000ms');
 requireThat(Number.isInteger(config.adoptPid)&&config.adoptPid>0&&typeof config.adoptToken==='string'&&config.adoptToken.length>0,'Exact initial executor PID/token required');
 return config;
}
export function incarnation(inspected){
 const {owner,snapshot}=inspected;
 requireThat(owner&&uuid(owner.lock_token)&&Number.isInteger(owner.pid)&&owner.pid>0&&typeof owner.started_at==='string'&&Number.isFinite(Date.parse(owner.started_at)),'Unknown executor incarnation');
 return{pid:owner.pid,lock_token:owner.lock_token,started_at:owner.started_at,directory:snapshot.directory,owner_file:snapshot.owner_file};
}
function ordered(value){return value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,ordered(value[key])])):Array.isArray(value)?value.map(ordered):value;}
function same(a,b){return JSON.stringify(ordered(a))===JSON.stringify(ordered(b));}
export function metadataSHA(value){return sha(Buffer.from(JSON.stringify(ordered(value))));}
export function profileFingerprint(config,supervisorSHA=config.supervisorSHA){return sha(Buffer.from(JSON.stringify({root:config.root,runtime:config.runtime,baseline:config.baseline,baselineSHA:config.baselineSHA,supervisorSHA,execution_pins:REVIEWED_EXECUTION_PINS,argv:profile(config)})));}
export function observe(previous,inspected){
 const identity=incarnation(inspected);
 requireThat(!previous||same(previous.identity,identity),'Executor incarnation changed while observed');
 requireThat(Array.isArray(inspected.owner.process_groups)&&Array.isArray(inspected.owner.pending_process_groups||[]),'Unknown executor owner shape');
 const groups=new Map((previous?.owner.process_groups||[]).map(group=>[group.process_group_pid,group]));
 for(const group of inspected.owner.process_groups){requireThat(Number.isInteger(group.process_group_pid)&&group.process_group_pid>0,'Unknown process group');groups.set(group.process_group_pid,{...groups.get(group.process_group_pid),...group});}
 return{identity,owner:{...inspected.owner,process_groups:[...groups.values()]},snapshot:inspected.snapshot};
}
function allExited(tracked){
 requireThat(processAlive(tracked.owner.pid)===false,'Owner is alive or liveness unknown');
 requireThat(Array.isArray(tracked.owner.pending_process_groups)&&!tracked.owner.pending_process_groups.length,'Unregistered group fence requires inspection');
 requireThat(tracked.owner.process_groups.length>0,'No observed native groups; disappearance unclassified');
 for(const group of tracked.owner.process_groups)requireThat(processGroupExited(group.process_group_pid)===true,'Recorded group alive or liveness unknown');
}
function nativeLogs(folder,expectedThread,{allowRecoveredTransport=false}={}){
 const eventsFile=regular(path.join(folder,'events.jsonl')),stderrFile=regular(path.join(folder,'stderr.log'),{maxBytes:1024*1024});
 const text=eventsFile.bytes.toString('utf8'),stderr=stderrFile.bytes.toString('utf8');
 const recovered=[];
 requireThat(text.endsWith('\n')&&stderr.split('\n').filter(x=>x.trim()).every(line=>{if(benign(line))return true;const match=allowRecoveredTransport&&line.match(recoveredTransport);if(!match)return false;recovered.push({line_sha256:sha(Buffer.from(line)),retry:Number(match[1]),max_retries:5,delay_ms:Number(match[2]),turn_id:match[3]});return true;}),'Capacity/auth/error/unknown native diagnostics');
 const events=text.split('\n').filter(Boolean).map(JSON.parse);
 requireThat(events[0]?.type==='thread.started'&&typeof events[0].thread_id==='string'&&events[0].thread_id&&events[1]?.type==='turn.started','Unknown native startup');
 if(expectedThread)requireThat(events[0].thread_id===expectedThread,'Native thread identity mismatch');
 requireThat(events.every(event=>event.type!=='error'&&event.type!=='turn.failed'),'Native error event');
 requireThat(events.every(event=>['thread.started','turn.started','turn.completed','item.started','item.completed'].includes(event.type)&&(!event.item||['agent_message','reasoning','analysis','command_execution'].includes(event.item.type))),'Unknown native event/item');
 return{events,eventsFile,stderrFile,recovered_transport_retries:recovered};
}
const ACK_COMMAND_HASHES=new Set(['40ca90fe6cc3902c88f49e1e352c4b01a75efdc69f7a0c0d352d28c702735526','2cde8944f7453773800840b1dab197d67c4ae172549014a8ce9029fc52176fb6','03a7f6b276f1e0c5e37d296f9b9c578e1f83c8de6176d36ea10a6d20c17bd155','177d996b9fbf5d5935e7c1eeb2a9bf38a39c6127ac03dea501ffbadf993f0e02','530418c0b9cd033925c5ba6fbeb4e9764d6ec3621107e0c9c1a53214f325c92c','2a2f7e65c2bccb1aa851ddfed6a3f9086782073a4e6db75403a2085184b54215','b9d90b84dc939b954ed122a3be3ac75daf89262c81f8d34d11b288778e5be830']);
function migrationWitness(config,collection,{receipt,receiptFile,packetFile,sealFile,payloadFile,packet}){
 if(!collection)return null;
 const complete=collection.complete_own_packet_jq_errors||[],progress=collection.failed_progress_draft;
 requireThat(Array.isArray(complete)&&complete.every(x=>['c3bd74a5-c8a2-4b91-82a4-8b89eaaced31','18d438ad-3c37-448b-ac39-fd465a177257'].includes(x.assignment_id))&&(!progress||progress.assignment_id==='7f4f7f64-c1b2-4b1d-977d-9e0421b7a2e0'),'Unknown one-time witness target');
 const witness=complete.find(x=>x.assignment_id===receipt.assignment_id)||(progress?.assignment_id===receipt.assignment_id?progress:null);if(!witness)return null;
 const eventsFile=regular(path.join(path.dirname(receiptFile.file),'events.jsonl'));
 requireThat(witness.receipt_sha256===receiptFile.sha256&&witness.events_sha256===eventsFile.sha256,'One-time witness receipt/events hash mismatch');
 if(witness===progress)return{kind:'exact_nonterminal_progress',data:witness};
 requireThat(receipt.status==='complete'&&receipt.ingested===20&&packet.records.length===20&&witness.native_final_rows===20&&witness.receipt_status==='complete'&&witness.sealed_packet_raw_sha256===packetFile.sha256&&witness.packet_seal_raw_sha256===sealFile.sha256,'One-time completed witness packet mismatch');
 const cwd=fs.realpathSync(receipt.cwd);requireThat(cwd===witness.blind_cwd&&same(fs.readdirSync(cwd),['packet.json'])&&same(witness.cwd_entries,['packet.json']),'One-time witness outside own blind packet');
 const local=regular(path.join(cwd,'packet.json'));
 requireThat(local.sha256===witness.local_packet?.sha256&&local.bytes.length===witness.local_packet.bytes&&witness.local_packet.nlink===1&&witness.local_packet.is_symlink===false&&local.bytes.equals(payloadFile.bytes)&&same(parse(local),packet)&&metadataSHA(packet)===witness.local_packet.semantic_digest,'One-time blind packet bytes/seal mismatch');
 const events=eventsFile.bytes.toString('utf8').split('\n').filter(Boolean).map(JSON.parse),pending=new Map(),done=[];
 for(const event of events){const item=event.item;if(item?.type!=='command_execution')continue;const commandHash=sha(Buffer.from(item.command));requireThat(ACK_COMMAND_HASHES.has(commandHash),'One-time witness command targets outside reviewed packet reads');if(event.type==='item.started'){requireThat(!pending.has(item.id)&&item.status==='in_progress'&&item.exit_code===null,'One-time command start mismatch');pending.set(item.id,commandHash);}else{requireThat(event.type==='item.completed'&&pending.get(item.id)===commandHash,'One-time command pairing mismatch');pending.delete(item.id);done.push({id:item.id,command_sha256:commandHash,aggregated_output_sha256:sha(Buffer.from(item.aggregated_output)),exit_code:item.exit_code,status:item.status});}}
 requireThat(!pending.size&&same(done,witness.all_completed_commands)&&done.filter(x=>x.exit_code===5&&x.status==='failed').length===2&&done.some(x=>x.exit_code===0&&x.status==='completed')&&done.every(x=>x.exit_code===0&&x.status==='completed'||x.exit_code===5&&x.status==='failed'),'One-time exact command/error witness mismatch');
 return{kind:'exact_completed_packet_jq_errors',data:witness,pin:local};
}
function timeoutWork(events,{packet,receipt,witness=null}){
 requireThat(events.length>=2&&Object.keys(events[0]).sort().join(',')==='thread_id,type'&&Object.keys(events[1]).join(',')==='type','Unknown timeout startup');
 const pending=new Map(),seen=new Set(),drafts=[];let analysis=0,commands=0;
 for(const event of events.slice(2)){
  requireThat(['item.started','item.completed'].includes(event.type)&&same(Object.keys(event).sort(),['item','type']),'Timeout contains terminal/unknown event');
  const item=event.item;requireThat(item&&typeof item.id==='string'&&item.id,'Unknown work item identity');
  if(item.type==='command_execution'){
   requireThat(same(Object.keys(item).sort(),['aggregated_output','command','exit_code','id','status','type'])&&typeof item.command==='string'&&item.command&&typeof item.aggregated_output==='string','Unknown work command');
   if(event.type==='item.started'){requireThat(item.status==='in_progress'&&item.exit_code===null&&!seen.has(item.id),'Unknown command start');seen.add(item.id);pending.set(item.id,item.command);}
   else{requireThat(item.status==='completed'&&item.exit_code===0&&pending.get(item.id)===item.command,'Failed/unmatched work command');pending.delete(item.id);commands++;}
  }else{
   requireThat(event.type==='item.completed'&&['reasoning','analysis','agent_message'].includes(item.type)&&typeof item.text==='string'&&!seen.has(item.id)&&[undefined,false].includes(item.final)&&[undefined,'analysis','commentary'].includes(item.phase)&&[undefined,'analysis','commentary'].includes(item.channel),'Timeout contains final/unknown message');
   requireThat(Object.keys(item).every(key=>['id','type','text','channel','phase','final'].includes(key)),'Unknown analysis message shape');
   let structured;try{structured=JSON.parse(item.text);}catch{}
   if(structured&&typeof structured==='object'){
    requireThat(item.type==='agent_message'&&!Array.isArray(structured)&&same(Object.keys(structured),['reviews'])&&Array.isArray(structured.reviews),'Timeout contains unknown structured/final/error message');
    const rows=structured.reviews,assignment=packet.assignment,records=new Map(packet.records.map(row=>[row.uuid,row])),bindings=['uuid','title','evidence_hash','citation_hash','vocabulary_hash','protocol_hash','codebook_hash','evidence_tier'];
    const fields=[...bindings,'pass','assignment_id','reviewer_id','article_kind','disposition','labels','candidates','empty_reasons','gaps','inspected_coverage'].sort();
    requireThat(rows.length===assignment.uuids.length&&new Set(rows.map(row=>row?.uuid)).size===rows.length&&same(rows.map(row=>row?.uuid).sort(),[...assignment.uuids].sort()),'Unbound structured draft record set');
    const progress=witness?.kind==='exact_nonterminal_progress'?witness.data:null;
    if(progress)requireThat(progress.receipt_status==='failed'&&progress.answer_bytes===0&&progress.turn_completed===false&&progress.output_exists===false&&progress.validation_exists===false&&progress.valid_only_exists===false&&rows.length===20&&progress.drafts?.length===1&&progress.drafts[0].item_id===item.id&&progress.drafts[0].text_sha256===sha(Buffer.from(item.text))&&progress.drafts[0].text_bytes===Buffer.byteLength(item.text)&&progress.drafts[0].row_count===20,'One-time progress draft hash/form mismatch');
    for(const row of rows){const source=records.get(row.uuid);requireThat(source&&same(Object.keys(row).sort(),fields)&&row.pass===assignment.pass&&row.assignment_id===assignment.assignment_id&&row.reviewer_id===receipt.reviewer_id&&bindings.every(key=>progress&&key==='title'?row.title==='Status update':row[key]===source[key]),'Unbound structured draft metadata');if(progress){requireThat(Array.isArray(row.labels)&&!row.labels.length&&Array.isArray(row.candidates)&&!row.candidates.length&&row.disposition==='provisional'&&['Interim update.','Starting local packet inspection; no external sources or files will be consulted.'].includes(row.inspected_coverage)&&Array.isArray(row.gaps)&&row.gaps.length===1&&['Final assessment pending complete packet inspection.','Final assessment pending.','Interim update only; final response will contain all required records.'].includes(row.gaps[0]),'One-time progress contains substantive/unknown judgments');requireThat(['{"other_tags":"Interim status only.","principles":"Interim status only.","processes":"Interim status only."}','{"other_tags":"No conclusions yet.","principles":"No conclusions yet.","processes":"Reading packet.json and validating all supplied records now."}'].includes(JSON.stringify(ordered(row.empty_reasons))),'One-time progress empty-reason form mismatch');}}
    // Metadata-only recognition: never validate/select/repair/stage these values.
    drafts.push({message_id:item.id,sha256:sha(Buffer.from(item.text,'utf8')),bytes:Buffer.byteLength(item.text),rows:rows.length,assessment_credit:0});
   }else{
    requireThat(!dangerous.test(item.text),'Capacity/auth/error analysis message');
    requireThat(!/```(?:json)?\s*[\[{]|"reviews"\s*:|"disposition"\s*:|"reviewer_id"\s*:/i.test(item.text),'Timeout contains fenced/structured final answer');analysis++;
   }
   seen.add(item.id);
  }
 }
 requireThat(!pending.size,'Unfinished native command');return{analysis_items:analysis,successful_commands:commands,nonterminal_drafts:drafts};
}
export function classify(config,tracked,{validateOutput=undefined,onProgress=()=>{},migrationWitnesses=null}={}){
 const pins=[],useful=[],classified=[];let recoverable=false;
 const pin=(...items)=>pins.push(...items.map(({file,sha256,identity})=>({file,sha256,identity})));
 requireThat(tracked.owner.process_groups.length>0,'No observed groups');
 for(const group of tracked.owner.process_groups){
  onProgress();
  const id=group.assignment_id;requireThat(uuid(id),'Missing group assignment');
  const folder=path.join(config.runtime,'executions',id),receiptPath=path.join(folder,'receipt.json');
  requireThat(group.receipt===receiptPath,'Group receipt path mismatch');
  const receiptFile=regular(receiptPath),receipt=parse(receiptFile),supervisor=receipt.supervisor;
  requireThat(receipt.assignment_id===id&&receipt.process_group_pid===group.process_group_pid&&typeof receipt.finished_at==='string'&&Number.isFinite(Date.parse(receipt.finished_at))&&typeof receipt.reviewer_id==='string'&&receipt.reviewer_id&&supervisor?.process_group_pid===group.process_group_pid&&supervisor.child_closed===true&&supervisor.process_group_exited===true&&Array.isArray(supervisor.signal_errors)&&!supervisor.signal_errors.length,'Unfinished/mismatched supervisor receipt');
  requireThat(Date.parse(receipt.started_at)>=Date.parse(tracked.owner.started_at),'Receipt predates executor');
  const packetFolder=path.join(config.runtime,'packets',id),packetFile=regular(path.join(packetFolder,'packet.json')),assignmentFile=regular(path.join(packetFolder,'assignment.json')),sealFile=regular(path.join(packetFolder,'packet-seal.json'));
  const packet=parse(packetFile),assignment=parse(assignmentFile);
  requireThat(same(packet.assignment,assignment)&&assignment.assignment_id===id&&['A','B'].includes(assignment.pass)&&Array.isArray(assignment.uuids)&&assignment.uuids.length>0&&Array.isArray(packet.records)&&packet.records.length===assignment.uuids.length,'Packet assignment mismatch');
  // Authoritative current-source checks below bind these untouched packet bytes;
  // the Python seal digest is verified by review.py validate-output itself.
  pin(receiptFile,packetFile,assignmentFile,sealFile);
  const output=path.join(packetFolder,'output.jsonl'),answer=path.join(folder,'answer.json');
  requireThat(receipt.packet_input?.mode==='stdin','Unapproved packet input mode');
  const manifestFile=regular(path.join(folder,'stdin-input.json')),payloadFile=regular(path.join(folder,'stdin-packet.json')),instructionsFile=regular(path.join(folder,'stdin-instructions.txt')),deliveryFile=regular(path.join(folder,'stdin-delivery.json'));
  const manifest=parse(manifestFile),delivery=parse(deliveryFile),wire=Buffer.from(JSON.stringify(packet),'utf8');
  requireThat(receipt.packet_input.manifest_sha256===manifestFile.sha256&&manifest.whole_packet===true&&manifest.truncated===false&&manifest.packet_original_raw_sha256===packetFile.sha256&&manifest.stdin_packet?.sha256===payloadFile.sha256&&manifest.stdin_packet.bytes===payloadFile.bytes.length&&payloadFile.bytes.equals(wire)&&manifest.instruction_argument?.sha256===instructionsFile.sha256&&delivery.manifest_sha256===manifestFile.sha256&&delivery.artifact_verification?.verified===true,'Unverified whole packet delivery');
  const sent=delivery.delivery;
  requireThat(sent?.status==='flushed'&&sent.finish_observed===true&&!sent.error&&sent.intended_bytes===wire.length&&sent.queued_bytes===wire.length&&sent.locally_flushed_bytes===wire.length&&sent.input_sha256===payloadFile.sha256,'Incomplete/unknown stdin delivery');
  pin(manifestFile,payloadFile,instructionsFile,deliveryFile);
  const witness=migrationWitness(config,migrationWitnesses,{receipt,receiptFile,packetFile,sealFile,payloadFile,packet});if(witness?.pin)pin(witness.pin);
  if(receipt.status==='failed'&&receipt.error==='Reviewer timed out'){
   requireThat(supervisor.reason==='timeout'&&['hard','startup'].includes(supervisor.timeout_kind)&&receipt.ingested===undefined&&supervisor.exit_code!==0&&['SIGTERM','SIGKILL'].includes(supervisor.exit_signal),'Unknown timeout receipt');
   const placeholder=regular(answer,{optional:true});
   if(placeholder){requireThat(placeholder.bytes.length===0,'Substantive answer bytes on timeout');pin(placeholder);}else pins.push({file:answer,absent:true});
   for(const file of [output,path.join(folder,'validation.json'),path.join(folder,'valid-only.jsonl')]){absent(file);pins.push({file,absent:true});}
   const logs=nativeLogs(folder),events=logs.events;
   if(witness?.kind==='exact_nonterminal_progress')requireThat(placeholder&&placeholder.sha256===witness.data.answer_sha256,'One-time progress answer placeholder mismatch');
   const work=timeoutWork(events,{packet,receipt,witness});
   requireThat(supervisor.timeout_kind!=='startup'||events.length===2,'Startup timeout has reviewer work');
   requireThat(receipt.packet_input?.mode==='stdin'&&receipt.stdin_delivery?.status==='flushed'&&supervisor.stdin_delivery?.status==='flushed','Unknown timeout stdin delivery');
   // Source binding verification remains authoritative, even with no answer.
   const checked=validateOutput?.({packetFile:packetFile.file,output:null,assignment,packet});
   requireThat(checked===true,'Timeout current source/method binding check required');
   pin(logs.eventsFile,logs.stderrFile);recoverable=true;classified.push({assignment_id:id,result:'recoverable_no_answer_'+supervisor.timeout_kind,empty_answer_placeholder:placeholder?{file:placeholder.file,sha256:placeholder.sha256,identity:placeholder.identity}:null,...work,...(witness?{one_time_operational_witness:witness.kind}:{} )});
  }else{
   requireThat(receipt.status==='complete'&&supervisor.reason==='complete'&&supervisor.exit_code===0&&supervisor.exit_signal===null&&supervisor.timeout_kind===null&&Number.isInteger(receipt.ingested)&&receipt.ingested>0&&Array.isArray(receipt.rejected)&&!receipt.rejected.length&&Array.isArray(receipt.missing_uuids)&&!receipt.missing_uuids.length&&Array.isArray(receipt.thread_ids)&&receipt.thread_ids.length===1,'Unknown/partial/validation/capacity failure: HOLD');
   const logs=nativeLogs(folder,receipt.thread_ids[0],{allowRecoveredTransport:true});requireThat(logs.events.at(-1)?.type==='turn.completed','Incomplete native turn');
   const answerFile=regular(answer),outputFile=regular(output),validationFile=regular(path.join(folder,'validation.json')),validOnly=regular(path.join(folder,'valid-only.jsonl'));
   const answerValue=parse(answerFile);requireThat(Array.isArray(answerValue.reviews)&&answerValue.reviews.length===assignment.uuids.length&&validOnly.bytes.equals(outputFile.bytes),'Answer/output shape mismatch');
   const outputRows=outputFile.bytes.toString('utf8').split('\n').filter(line=>line.trim()).map(JSON.parse);requireThat(same(answerValue.reviews,outputRows),'Native answer rows differ from actual output/staged rows');
   const final=logs.events.at(-2);requireThat(final?.type==='item.completed'&&final.item?.type==='agent_message'&&same(JSON.parse(final.item.text),answerValue),'Native final answer mismatch');
   requireThat(witness?.kind==='exact_completed_packet_jq_errors'||logs.events.every(event=>!event.item||event.item.type!=='command_execution'||event.type==='item.started'||event.item.status==='completed'&&event.item.exit_code===0),'Native command failure');
   const checked=validateOutput?.({packetFile:packetFile.file,output,assignment,packet});
   requireThat(checked?.rejected?.length===0&&checked?.missing_uuids?.length===0&&checked?.valid_uuids?.length===receipt.ingested&&receipt.ingested===assignment.uuids.length,'Authoritative current output validation mismatch');
   requireThat(same(parse(validationFile),checked),'Saved validation mismatch');
   pin(logs.eventsFile,logs.stderrFile,answerFile,outputFile,validationFile,validOnly);useful.push(id);classified.push({assignment_id:id,result:'complete',ingested:receipt.ingested,recovered_transport_retries:logs.recovered_transport_retries,...(witness?{one_time_operational_witness:witness.kind}:{})});
  }
 }
 return{recoverable,useful,classified,pins};
}
function authoritative(config,checks){
 validateProfile(config);
 const env={...process.env,PYTHONDONTWRITEBYTECODE:'1',CATALOG_SOURCE_INTEGRITY:'1',CATALOG_LEGACY_SOURCE_BASELINE:config.baseline,CATALOG_LEGACY_SOURCE_BASELINE_SHA256:config.baselineSHA};
 // Pure source/method/seal verification, never packet minting/staging/credit.
 const program=`import sys,json,pathlib,collections
sys.path.insert(0,sys.argv[1])
from review import Review,digest
r=Review(pathlib.Path(sys.argv[1]).parent.parent,sys.argv[2]);cache=collections.OrderedDict();source=r.source
def cached(aid):
 if aid not in cache:
  cache[aid]=source(aid)
  if len(cache)>256:cache.popitem(last=False)
 else:cache.move_to_end(aid)
 return cache[aid]
r.source=cached
checks=json.load(sys.stdin);current,invalid=r.assessments();assert not invalid;results=[]
assessment_reader=r.assessments
try:
 # Only the repeated prior-rating lookup uses this already strictly validated
 # subprocess-local snapshot. Each packet/source/seal/row is still validated.
 r.assessments=lambda:(current,invalid)
 for check in checks:
  file=pathlib.Path(check['packetFile']);p=json.loads(file.read_text());a=p['assignment']
  assert json.loads((file.parent/'assignment.json').read_text())==a
  assert json.loads((file.parent/'packet-seal.json').read_text())['sha256']==digest(p)
  assert p['protocol']==r.protocol and p['vocabulary']==r.vocab and p['codebook']==r.codebook
  assert all(a[k]==r.hashes[k] for k in r.hashes)
  assert all(x==r.source(x['uuid']) for x in p['records'])
  assert [x['uuid'] for x in p['records']]==a['uuids']
  if check['output']:
   rows=[json.loads(x) for x in pathlib.Path(check['output']).read_text().splitlines() if x.strip()]
   assert all(current[a['pass']].get(row['uuid'])==row for row in rows)
   results.append(r.validate_output(str(file),check['output']))
  else:results.append(True)
finally:
 r.assessments=assessment_reader
 cache.clear()
print(json.dumps({'results':results,'state':r.state()}))`;
 return JSON.parse(execFileSync('python3',['-c',program,path.join(config.root,'tools/dual-review'),config.runtime],{input:JSON.stringify(checks.map(({packetFile,output})=>({packetFile,output}))),env,encoding:'utf8',timeout:20000,maxBuffer:20*1024*1024}));
}
export function verifyPins(pins){for(const item of pins){if(item.absent)absent(item.file);else{const now=regular(item.file);requireThat(now.sha256===item.sha256&&(!item.identity||same(now.identity,item.identity)),'Final receipt/artifact identity changed before launch');}}}
export function launchRunner(config,onResult){
 const [runner,...argv]=profile(config);let result={};
 const child=spawn(process.execPath,[runner,...argv],{cwd:config.root,stdio:'inherit',env:{...process.env,CATALOG_SOURCE_INTEGRITY:'1',CATALOG_LEGACY_SOURCE_BASELINE:config.baseline,CATALOG_LEGACY_SOURCE_BASELINE_SHA256:config.baselineSHA}});
 child.unref();
 child.once('error',error=>{result={...result,error:error.message};onResult(result);});
 child.once('exit',(code,signal)=>{result={...result,code,signal};onResult(result);});return child;
}
export async function health(config){
 validateProfile(config);
 const watch=await import('./watch.mjs'),{lockOperation}=await import('./lock-safety.mjs');
 let status=null;try{status=readJSON(path.join(config.runtime,'watchdog','supervisor-status.json'),null);}catch(error){if(error.code!=='ENOENT')throw error;}
 const watchdog=lockOperation(path.join(config.runtime,'watchdog.lock'),'inspect');
 const alive=watchdog.idle?false:watch.processAlive(watchdog.owner.pid);
 const age=status?Date.now()-Date.parse(status.at):null;
 const executor=watch.inspectExecutorLock(config.runtime),statusOwnerMatches=!!status&&!watchdog.idle&&status.watchdog_pid===watchdog.owner.pid;
 const fresh=age!==null&&Number.isFinite(age)&&age>=0&&age<=45000;
 const identityMatches=executor.status==='active'&&!!status?.tracked&&['pid','lock_token','started_at'].every(key=>status.tracked[key]===executor.owner[key]);
 const transition=['POLLING','VERIFYING_CLOSED_RECEIPTS','WAIT_CHILD_EXIT','WAIT_OWNER_EXIT','WAIT_OWNER','LAUNCH_PENDING','RESOURCE_DEFERRED'];
 const phaseValid=status?.phase==='EXECUTOR_ACTIVE'||transition.includes(status?.phase);
 const coherent=statusOwnerMatches&&(executor.status==='active'?identityMatches:transition.includes(status?.phase));
 const active=alive===true&&fresh&&coherent&&phaseValid&&!status?.alert_needed;
 const alert=status?.phase!=='COMPLETE'&&(!active||status?.alert_needed===true);
 return{checked_at:new Date().toISOString(),read_only:true,watchdog:{idle:watchdog.idle===true,owner:watchdog.owner||null,actual_alive:alive},status,status_owner_matches:statusOwnerMatches,status_age_ms:age,status_fresh:fresh,executor_identity_matches:identityMatches,summary:{monitor_active:active,coherent,alert_needed:alert,phase:status?.phase||'MISSING_STATUS',guard_busy:status?.phase==='GUARD_BUSY',held:status?.phase==='HOLD',stopped:status?.phase==='STOPPED'},executor,local_process_only:true,boot_or_sleep_coverage:false};
}
function immutableCopy(file,bytes){
 const fd=fs.openSync(file,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_NOFOLLOW,0o600);
 try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
}
function validatedClosed(config,tracked,migrationWitnesses=null){
 allExited(tracked);const checks=[],expected=[];
 const disposition=classify(config,tracked,{migrationWitnesses,validateOutput:item=>{checks.push({packetFile:item.packetFile,output:item.output});const result=item.output?parse(regular(path.join(path.dirname(item.packetFile),'../../executions',item.assignment.assignment_id,'validation.json'))):true;expected.push(result);return result;}});
 const verified=authoritative(config,checks),s=verified.state;
 requireThat(same(verified.results,expected),'Acknowledgment current output validation mismatch');
 requireThat(s.source_integrity_enabled===true&&s.legacy_identity_continuity_enabled===true&&Array.isArray(s.invalid_or_stale)&&!s.invalid_or_stale.length&&Array.isArray(s.source_integrity_holds)&&!s.source_integrity_holds.length&&[s.pending_A,s.pending_B].every(x=>Number.isInteger(x)&&x>=0),'Acknowledgment current state/source hold');
 verifyPins(disposition.pins);allExited(tracked);return{disposition,state:s};
}
export function normalizedPins(pins){return pins.map(item=>item.absent?{file:item.file,absent:true}:{file:item.file,sha256:item.sha256}).sort((a,b)=>a.file.localeCompare(b.file));}
function externalClosedContinuation(config,ref,ackDirectory,saved,index,previous=null){
 requireThat(ref&&same(Object.keys(ref).sort(),['path','sha256'])&&path.dirname(ref.path)===ackDirectory&&/^[a-f0-9-]{36}\.manual-continuation\.json$/.test(path.basename(ref.path)),'Explicit exact manual continuation descriptor required');
 const info=fs.lstatSync(ref.path);requireThat(info.uid===process.getuid()&&(info.mode&0o077)===0,'Manual continuation descriptor must be operator-private');
 const file=regular(ref.path),descriptor=parse(file);
 requireThat(file.sha256===ref.sha256,'Manual continuation descriptor raw SHA mismatch');
 requireThat(same(Object.keys(descriptor).sort(),['version','kind','inventory_provenance','tracked','exit_observed_at','recorded_unified_exit_code','expected_group_count','expected_completed_count','recoverable_assignment_ids','artifact_pins'].sort())&&descriptor.version===1&&descriptor.kind==='closed_manual_continuation_v1'&&descriptor.inventory_provenance==='reconstructed_closed_receipts_not_final_owner_snapshot'&&descriptor.recorded_unified_exit_code===1,'Unknown reconstructed manual continuation descriptor');
 const tracked=descriptor.tracked,owner=tracked?.owner;
 requireThat(same(tracked?.identity,ACK_EXTERNAL_IDENTITIES[index])&&owner&&['pid','lock_token','started_at'].every(key=>owner[key]===tracked.identity[key]),'Historical manual owner identity mismatch');
 const began=Date.parse(owner.started_at),observed=Date.parse(descriptor.exit_observed_at);
 requireThat(Number.isFinite(began)&&Number.isFinite(observed)&&began>Date.parse(previous?previous.descriptor.exit_observed_at:saved.hold.at)&&observed>began&&observed<=Date.now(),'Historical manual chronology mismatch');
 const groups=index===0?15:21,completed=index===0?14:19,failed=index===0?1:2;
 requireThat(Array.isArray(owner.process_groups)&&owner.process_groups.length===groups&&descriptor.expected_group_count===groups&&descriptor.expected_completed_count===completed&&new Set(owner.process_groups.map(group=>group.assignment_id)).size===groups&&new Set(owner.process_groups.map(group=>group.process_group_pid)).size===groups,'Historical manual exact group inventory required');
 const earlier=[...saved.tracked.owner.process_groups,...(previous?.descriptor.tracked.owner.process_groups||[])];
 requireThat(owner.process_groups.every(group=>!earlier.some(old=>old.assignment_id===group.assignment_id)),'Manual continuation overlaps old receipt groups');
 for(const group of owner.process_groups){const receipt=parse(regular(group.receipt));requireThat(Date.parse(receipt.started_at)>=began&&Date.parse(receipt.finished_at)>=Date.parse(receipt.started_at)&&Date.parse(receipt.finished_at)<=observed,'Manual continuation receipt outside observed interval');}
 const checked=validatedClosed(config,tracked),d=checked.disposition;
 requireThat(d.recoverable&&d.classified.filter(item=>item.result==='complete').length===completed&&same(d.classified.filter(item=>item.result.startsWith('recoverable_no_answer_')).map(item=>item.assignment_id).sort(),[...descriptor.recoverable_assignment_ids].sort())&&descriptor.recoverable_assignment_ids.length===failed,'Historical manual strict closed disposition mismatch');
 requireThat(Array.isArray(descriptor.artifact_pins)&&same(normalizedPins(d.pins),normalizedPins(descriptor.artifact_pins))&&new Set(descriptor.artifact_pins.map(pin=>pin.file)).size===descriptor.artifact_pins.length,'Historical manual artifact pin inventory mismatch');
 return{file,descriptor,checked,charge_at:began};
}
export function acknowledgeHold(config,saved,oldState,{statePath,statusPath,events,profileHash}){
 requireThat(config.acknowledgeHold&&config.acknowledgeHoldSHA,'Explicit parent-reviewed acknowledgment path and raw SHA required');
 const ackDirectory=path.join(config.runtime,'watchdog','acknowledgements');
 requireThat(path.isAbsolute(config.acknowledgeHold)&&path.dirname(config.acknowledgeHold)===ackDirectory,'Acknowledgment must be in exact operator acknowledgements directory');
 const info=fs.lstatSync(ackDirectory),ackInfo=fs.lstatSync(config.acknowledgeHold);
 requireThat(info.isDirectory()&&!info.isSymbolicLink()&&info.uid===process.getuid()&&(info.mode&0o077)===0&&ackInfo.uid===process.getuid()&&(ackInfo.mode&0o077)===0,'Acknowledgment directory/file must be private and owned by current operator');
 const ackFile=regular(config.acknowledgeHold),ack=parse(ackFile);
 requireThat(ackFile.sha256===config.acknowledgeHoldSHA,'Acknowledgment raw SHA mismatch');
 const keys=['version','action','ack_id','approved_by','approved_at','old_supervisor_sha256','new_supervisor_sha256','old_state_sha256','old_profile_hash','old_hold_sha256','old_budget_sha256','old_status_sha256','old_watchdog_pid','hold_event','offending_completed','tracked_identity','expected_group_count','recoverable_assignment_ids','expected_completed_count','operational_witnesses','external_closed_continuations','adopt'].sort();
 requireThat(same(Object.keys(ack).sort(),keys)&&ack.version===3&&ack.action==='acknowledge_recovered_transport_hold_v3'&&ack.approved_by==='parent_review'&&uuid(ack.ack_id)&&path.basename(config.acknowledgeHold)===ack.ack_id+'.json','Unknown acknowledgment schema/authority');
 requireThat(ack.adopt===null&&Array.isArray(ack.external_closed_continuations)&&ack.external_closed_continuations.length===2,'This reviewed migration requires exact two closed histories and idle-only continuation');
 requireThat(saved.hold?.reason==='Capacity/auth/error/unknown native diagnostics'&&Number.isFinite(Date.parse(saved.hold.at))&&Number.isFinite(Date.parse(ack.approved_at))&&Date.parse(ack.approved_at)>=Date.parse(saved.hold.at),'Acknowledgment does not name exact known HOLD');
 requireThat(ack.old_supervisor_sha256===ACK_FROM_SUPERVISOR_SHA&&ack.new_supervisor_sha256===config.supervisorSHA&&ack.old_profile_hash===saved.profile_hash&&saved.profile_hash===profileFingerprint(config,ACK_FROM_SUPERVISOR_SHA),'Acknowledgment source/profile migration mismatch');
 validateBudget(saved.budget);requireThat(saved.budget.launch_pending===false,'Unknown previous launch disposition');
 requireThat(ack.old_state_sha256===oldState.sha256&&ack.old_hold_sha256===metadataSHA(saved.hold)&&ack.old_budget_sha256===metadataSHA(saved.budget)&&same(ack.tracked_identity,saved.tracked?.identity),'Acknowledgment state/HOLD/budget/owner mismatch');
 const oldStatus=regular(statusPath),status=parse(oldStatus);
 requireThat(oldStatus.sha256===ack.old_status_sha256&&status.phase==='HOLD'&&status.alert_needed===true&&status.reason===saved.hold.reason&&same(status.tracked,saved.tracked.identity)&&same(status.budget,saved.budget)&&status.watchdog_pid===ack.old_watchdog_pid,'Acknowledgment prior status mismatch');
 requireThat(Number.isInteger(ack.old_watchdog_pid)&&ack.old_watchdog_pid>0&&processAlive(ack.old_watchdog_pid)===false,'Prior watchdog alive or unknown');
 requireThat(path.dirname(ack.hold_event?.path||'')===events&&/^\d+-[a-f0-9-]{36}\.json$/.test(path.basename(ack.hold_event.path)),'Unknown HOLD event path');
 const holdFile=regular(ack.hold_event.path),holdEvent=parse(holdFile);
 requireThat(holdFile.sha256===ack.hold_event.sha256&&holdEvent.event==='hold_alert_needed'&&holdEvent.reason===saved.hold.reason&&Date.parse(holdEvent.at)>=Date.parse(saved.hold.at)&&Date.parse(holdEvent.at)-Date.parse(saved.hold.at)<5000,'Acknowledgment exact HOLD event mismatch');
 requireThat(ack.expected_group_count===saved.tracked.owner.process_groups.length&&ack.expected_group_count>0,'Acknowledgment group set mismatch');
 requireThat(ack.operational_witnesses&&typeof ack.operational_witnesses==='object'&&!Array.isArray(ack.operational_witnesses),'Unknown acknowledgment operational witnesses');
 const checked=validatedClosed(config,saved.tracked,ack.operational_witnesses),d=checked.disposition;
 const requestedWitnesses=[...(ack.operational_witnesses.complete_own_packet_jq_errors||[]),...(ack.operational_witnesses.failed_progress_draft?[ack.operational_witnesses.failed_progress_draft]:[])].map(x=>x.assignment_id).sort();
 requireThat(same(requestedWitnesses,d.classified.filter(x=>x.one_time_operational_witness).map(x=>x.assignment_id).sort()),'Acknowledgment witness set mismatch');
 const failures=d.classified.filter(x=>x.result.startsWith('recoverable_no_answer_')).map(x=>x.assignment_id).sort(),complete=d.classified.filter(x=>x.result==='complete');
 requireThat(d.recoverable&&same(failures,[...ack.recoverable_assignment_ids].sort())&&complete.length===ack.expected_completed_count,'Acknowledgment closed receipt disposition mismatch');
 const offending=ack.offending_completed,group=saved.tracked.owner.process_groups.find(x=>x.assignment_id===offending?.assignment_id),classified=complete.find(x=>x.assignment_id===offending?.assignment_id);
 requireThat(group&&classified?.recovered_transport_retries?.length>0,'Acknowledgment offending completed warning not verified');
 const folder=path.dirname(group.receipt),offendingFiles=[regular(group.receipt),regular(path.join(folder,'stderr.log')),regular(path.join(folder,'events.jsonl'))];
 requireThat(offendingFiles[0].sha256===offending.receipt_sha256&&offendingFiles[1].sha256===offending.stderr_sha256&&offendingFiles[2].sha256===offending.events_sha256,'Acknowledgment offending receipt/log pins mismatch');
 const first=externalClosedContinuation(config,ack.external_closed_continuations[0],ackDirectory,saved,0),last=externalClosedContinuation(config,ack.external_closed_continuations[1],ackDirectory,saved,1,first),external=[first,last];
 requireThat(config.adoptPid===last.descriptor.tracked.identity.pid&&config.adoptToken===last.descriptor.tracked.identity.lock_token,'Idle continuation selector must name exact last closed owner');
 const firstBudget=reserveFailureRestart(saved.budget,{now:first.charge_at,useful:d.useful});
 const charged=noteUseful(reserveFailureRestart(firstBudget,{now:last.charge_at,useful:first.checked.disposition.useful}),last.checked.disposition.useful);
 requireThat(inspectExecutorLock(config.runtime).status==='idle','Audited idle migration refuses active or non-idle executor');
 verifyPins(d.pins);allExited(saved.tracked);
 for(const item of external){verifyPins(item.checked.disposition.pins);allExited(item.descriptor.tracked);requireThat(regular(item.file.file).sha256===item.file.sha256,'Manual descriptor changed before commit');}
 requireThat(regular(statePath).sha256===oldState.sha256&&regular(statusPath).sha256===oldStatus.sha256&&regular(ack.hold_event.path).sha256===holdFile.sha256&&regular(config.acknowledgeHold).sha256===ackFile.sha256,'Acknowledgment inputs changed before commit');
 const final=inspectExecutorLock(config.runtime);
 requireThat(final.status==='idle','Executor changed before idle acknowledgment commit');
 const history=path.join(config.runtime,'watchdog','hold-history');ensureDirectory(history);const archive=path.join(history,ack.ack_id);fs.mkdirSync(archive,{mode:0o700});
 immutableCopy(path.join(archive,'old-supervisor-state.json'),oldState.bytes);immutableCopy(path.join(archive,'old-supervisor-status.json'),oldStatus.bytes);immutableCopy(path.join(archive,'acknowledgment.json'),ackFile.bytes);immutableCopy(path.join(archive,'old-hold-event.json'),holdFile.bytes);
 external.forEach((item,index)=>immutableCopy(path.join(archive,'external-closed-continuation-'+(index+1)+'.json'),item.file.bytes));
 const receipt={at:new Date().toISOString(),ack_id:ack.ack_id,ack_sha256:ackFile.sha256,old_state_sha256:oldState.sha256,old_profile_hash:saved.profile_hash,new_profile_hash:profileHash,old_budget:saved.budget,closed_disposition:d.classified,old_actual_absence_proved:true,external_closed_continuations:external.map(item=>({descriptor_sha256:item.file.sha256,identity:item.descriptor.tracked.identity,inventory_provenance:item.descriptor.inventory_provenance,exit_observed_at:item.descriptor.exit_observed_at,closed_disposition:item.checked.disposition.classified,actual_absence_proved:true})),adopted:null,next_supervised_charge_pending:true,failure_restart_charges:external.map(item=>({at:new Date(item.charge_at).toISOString(),kind:'historical_manual_continuation'}))};
 immutableCopy(path.join(archive,'migration-receipt.json'),Buffer.from(JSON.stringify(receipt,null,2)+'\n'));
 const next=structuredClone(saved);delete next.hold;delete next.guard_busy_since;delete next.lock_absent_since;next.profile_hash=profileHash;
 next.budget=charged;next.tracked=last.descriptor.tracked;
 next.migration={ack_id:ack.ack_id,ack_sha256:ackFile.sha256,history:archive,old_state_sha256:oldState.sha256,old_tracked_identity:saved.tracked.identity,charge_pending:true,charged_at:null,last_closed_identity:last.descriptor.tracked.identity,last_descriptor_sha256:last.file.sha256,last_descriptor_file:'external-closed-continuation-2.json',failure_restart_charges:receipt.failure_restart_charges};
 next.acknowledged_holds=[...(saved.acknowledged_holds||[]),{ack_id:ack.ack_id,ack_sha256:ackFile.sha256,history:archive}];
 return{next,receipt};
}
export async function runMonitor(config){
 validateProfile(config);
 ({inspectExecutorLock,processAlive,processGroupExited,acquireWatchdogLock,resourceGate,reconcileStaleLock}=await import('./watch.mjs'));
 const watch=path.join(config.runtime,'watchdog');ensureDirectory(watch);const events=path.join(watch,'supervisor-events');ensureDirectory(events);
 const release=acquireWatchdogLock(config.runtime),statePath=path.join(watch,'supervisor-state.json'),statusPath=path.join(watch,'supervisor-status.json');
 const profileHash=profileFingerprint(config);
 let saved={version:1,profile_hash:profileHash,budget:newBudget(),tracked:null,sequence:0},child=null,childResult=null,stateValid=false;
 const event=(type,detail={})=>{const record={at:new Date().toISOString(),event:type,...detail};fs.writeFileSync(path.join(events,Date.now()+'-'+randomUUID()+'.json'),JSON.stringify(record,null,2)+'\n',{flag:'wx',mode:0o600});};
 const persist=()=>atomicJSON(statePath,saved);
 const heartbeat=(phase,detail={})=>atomicJSON(statusPath,{at:new Date().toISOString(),watchdog_pid:process.pid,phase,alert_needed:phase==='HOLD',local_process_only:true,boot_or_sleep_coverage:false,tracked:saved.tracked?.identity||null,budget:saved.budget,...detail});
 const hold=error=>{if(config.acknowledgeHold&&!stateValid){console.error(error.message);return{held:true,reason:error.message};}saved.hold={at:new Date().toISOString(),reason:error.message};if(stateValid)persist();heartbeat('HOLD',{reason:error.message});event('hold_alert_needed',{reason:error.message});return{held:true,reason:error.message};};
 let stopping=false;const stop=()=>{stopping=true;};process.on('SIGINT',stop);process.on('SIGTERM',stop);
 try{
  const priorState=regular(statePath,{optional:true});
  requireThat(priorState||fs.readdirSync(events).length===0,'Persistent budget state missing after prior events; manual review required');
  saved=priorState?parse(priorState):saved;requireThat(saved.version===1,'Unknown monitor state');validateBudget(saved.budget);
  if(config.acknowledgeHold){requireThat(priorState&&saved.hold,'Acknowledgment is one-time and requires original held state');const migration=acknowledgeHold(config,saved,priorState,{statePath,statusPath,events,profileHash});saved=migration.next;stateValid=true;persist();event('hold_acknowledged',migration.receipt);}
  requireThat(saved.profile_hash===profileHash,'Unknown/changed monitor profile');stateValid=true;persist();
  if(saved.hold){heartbeat('HOLD',{reason:saved.hold.reason});return{held:true,reason:saved.hold.reason};}
  requireThat(!saved.budget.launch_pending,'Previous launch disposition unknown; inspect before any retry');
  event('watchdog_started',{profile:profile(config),adopt_pid:config.adoptPid});
  while(!stopping){
   heartbeat('POLLING');validateProfile(config);
   if(saved.guard_busy_since!==undefined)guardBusySince(saved.guard_busy_since,'busy');
   const inspected=inspectExecutorLock(config.runtime);
   saved.guard_busy_since=guardBusySince(saved.guard_busy_since,inspected.status);
   if(inspected.status==='busy'){persist();heartbeat('GUARD_BUSY');await new Promise(r=>setTimeout(r,Math.min(config.intervalMs,90000-(Date.now()-saved.guard_busy_since))));continue;}
   requireThat(inspected.status!=='unsafe','Unsafe executor: '+inspected.reason);
   if(inspected.status==='active'){
    delete saved.lock_absent_since;
    if(!saved.tracked){
     const current=incarnation(inspected);
     requireThat(child||current.pid===config.adoptPid&&current.lock_token===config.adoptToken,'Unexpected active executor; adoption not authorized');
     if(child)requireThat(current.pid===child.pid,'Launched child owner PID mismatch');
     saved.budget.launch_pending=false;event('executor_adopted',{identity:current});
    }
    saved.tracked=observe(saved.tracked,inspected);persist();heartbeat('EXECUTOR_ACTIVE',{observed_groups:saved.tracked.owner.process_groups.length});
    await new Promise(r=>setTimeout(r,config.intervalMs));continue;
   }
   requireThat(saved.tracked,'No exact observed executor; idle alone cannot authorize launch');
   if(inspected.status==='recoverable_stale')saved.tracked=observe(saved.tracked,inspected);
   const parentAlive=processAlive(saved.tracked.owner.pid);
   if(parentAlive===true){
    saved.lock_absent_since ||= Date.now();persist();
    requireThat(Date.now()-saved.lock_absent_since<=30000,'Owner still alive after lock disappearance; inspect');
    heartbeat('WAIT_OWNER_EXIT');await new Promise(r=>setTimeout(r,config.intervalMs));continue;
   }
   requireThat(parentAlive===false,'Owner liveness unknown after lock disappearance');
   allExited(saved.tracked);
   if(child&&!childResult){heartbeat('WAIT_CHILD_EXIT');await new Promise(r=>setTimeout(r,config.intervalMs));continue;}
   if(childResult?.error)throw Error('Runner spawn error: '+childResult.error);
   const checks=[],expected=[];
   let lastProgress=Date.now();
   let historicalWitnesses=null,pendingHistoricalPins=null;
   if(saved.migration?.charge_pending){const m=saved.migration,closedFile=regular(path.join(m.history,m.last_descriptor_file)),ackFile=regular(path.join(m.history,'acknowledgment.json'));requireThat(m.last_descriptor_file==='external-closed-continuation-2.json'&&closedFile.sha256===m.last_descriptor_sha256&&ackFile.sha256===m.ack_sha256&&same(saved.tracked,parse(closedFile).tracked)&&same(saved.tracked.identity,m.last_closed_identity),'Pending latest closed continuation changed');pendingHistoricalPins=parse(closedFile).artifact_pins;verifyPins(pendingHistoricalPins);historicalWitnesses=null;}
   const disposition=classify(config,saved.tracked,{migrationWitnesses:historicalWitnesses,onProgress:()=>{if(Date.now()-lastProgress>5000){heartbeat('VERIFYING_CLOSED_RECEIPTS');lastProgress=Date.now();}},validateOutput:item=>{checks.push({packetFile:item.packetFile,output:item.output});const result=item.output?parse(regular(path.join(path.dirname(item.packetFile),'../../executions',item.assignment.assignment_id,'validation.json'))):true;expected.push(result);return result;}});
   if(pendingHistoricalPins)requireThat(same(normalizedPins(disposition.pins),normalizedPins(pendingHistoricalPins)),'Pending historical artifact pin inventory changed');
   if(childResult)requireThat(disposition.recoverable?childResult.code===1&&!childResult.signal:childResult.code===0&&!childResult.signal,'Runner exit/receipt disposition mismatch');
   heartbeat('VERIFYING_CLOSED_RECEIPTS');const verified=authoritative(config,checks);
   requireThat(same(verified.results,expected),'Authoritative current receipt validation mismatch');
   const currentState=verified.state;
   requireThat(currentState.source_integrity_enabled===true&&currentState.legacy_identity_continuity_enabled===true&&Array.isArray(currentState.invalid_or_stale)&&!currentState.invalid_or_stale.length&&Array.isArray(currentState.source_integrity_holds)&&!currentState.source_integrity_holds.length&&[currentState.pending_A,currentState.pending_B].every(x=>Number.isInteger(x)&&x>=0),'State integrity/validation hold');
   verifyPins(disposition.pins);allExited(saved.tracked);
   const second=inspectExecutorLock(config.runtime);
   requireThat(second.status==='idle'||second.status==='recoverable_stale'&&same(second.snapshot,inspected.snapshot),'Executor changed before continuation');
   if(second.status==='recoverable_stale')reconcileStaleLock(second);
   saved.budget=noteUseful(saved.budget,disposition.useful);saved.sequence++;
   event('executor_disposition',{identity:saved.tracked.identity,disposition:disposition.classified,child_exit:childResult||{adopted_external:true}});
   if(currentState.pending_A===0&&currentState.pending_B===0){saved.tracked=null;persist();heartbeat('COMPLETE');event('catalog_complete');return{complete:true};}
   const resources=resourceGate();
   if(!resources.allowed){persist();heartbeat('RESOURCE_DEFERRED',resources);await new Promise(r=>setTimeout(r,config.intervalMs));continue;}
   if(disposition.recoverable){saved.budget=reserveFailureRestart(saved.budget,{useful:disposition.useful});if(saved.migration?.charge_pending){saved.migration.charge_pending=false;saved.migration.charged_at=new Date().toISOString();saved.migration.failure_restart_charges.push({at:saved.migration.charged_at,kind:'next_supervised_continuation'});}}
   saved.budget.launch_pending=true;saved.tracked=null;persist();heartbeat('LAUNCH_PENDING');validateProfile(config);verifyPins(disposition.pins);
   requireThat(inspectExecutorLock(config.runtime).status==='idle','Executor not idle at launch');
   childResult=null;child=launchRunner(config,result=>{childResult=result;});
   event('runner_started',{pid:child.pid,profile:profile(config),recoverable_failure:disposition.recoverable});
   // Adoption must succeed before anything can be classified or relaunched.
   for(let i=0;i<100&&!stopping;i++){
    const next=inspectExecutorLock(config.runtime);
    if(next.status==='active'&&next.owner.pid===child.pid){saved.tracked=observe(null,next);saved.budget.launch_pending=false;persist();break;}
    if(childResult)throw Error('Runner exited before ownership adoption: '+JSON.stringify(childResult));
    heartbeat('WAIT_OWNER');await new Promise(r=>setTimeout(r,Math.min(config.intervalMs,100)));
   }
   requireThat(saved.tracked,'Runner ownership adoption timed out');
  }
  heartbeat('STOPPED',{reason:'Watchdog stopped; executor left untouched'});event('watchdog_stopped_executor_untouched');return{stopped:true};
 }catch(error){return hold(error);}
 finally{process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);release();}
}
export function configuration(argv){
 const value=name=>{const at=argv.indexOf(name);return at<0?undefined:argv[at+1];};
 return{root:value('--root'),runtime:value('--runtime'),baseline:value('--baseline'),baselineSHA:value('--baseline-sha256'),supervisorSHA:value('--supervisor-sha256'),adoptPid:Number(value('--adopt-pid')),adoptToken:value('--adopt-token'),intervalMs:Number(value('--interval-ms')||10000),acknowledgeHold:value('--acknowledge-hold'),acknowledgeHoldSHA:value('--acknowledge-hold-sha256')};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const config=configuration(process.argv.slice(2));
 (process.argv.includes('--health')?health(config).then(result=>{console.log(JSON.stringify(result));}):runMonitor(config).then(result=>{if(result.held)process.exitCode=2;})).catch(error=>{console.error(error.message);process.exitCode=2;});
}
