// OFFLINE provenance import only. No network transport, model, or judgment writes.
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {collectPmcEvidence} from './pmc.mjs';
import {requestedIdentity} from '../corpus/pubmed.mjs';
import {fingerprint,identityHash,verifyIndexedSource} from './source-integrity.mjs';
import {localCitationHash} from './local-pdf.mjs';

const here=path.dirname(fileURLToPath(import.meta.url)),defaultRoot=path.resolve(here,'../..');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const assert=(ok,message)=>{if(!ok)throw Error(message);};
const jsonBytes=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
const parseJson=bytes=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
const citationKeys=['id','title','authors','year','journal','volume','issue','pages','url','doi'];
const citation=article=>Object.fromEntries(citationKeys.map(key=>[key,article[key]??null]));

function relativeFile(root,file){
 assert(typeof file==='string'&&file.trim(),'Explicit local path required');
 const absolute=path.resolve(root,file),relative=path.relative(root,absolute);
 assert(relative&&!relative.startsWith(`..${path.sep}`)&&relative!=='..'&&!path.isAbsolute(relative),'Path outside repository');
 assert(!file.split(/[\\/]/).includes('..'),'Parent path components refused');
 return {absolute,relative};
}
async function checkPath(root,file,{directory=false}={}){
 const resolved=relativeFile(root,file),parts=resolved.relative.split(path.sep);let current=root,last;
 for(let i=0;i<parts.length;i++){
  current=path.join(current,parts[i]);last=await fs.lstat(current);
  assert(!last.isSymbolicLink(),'Symlink path refused');
  assert(i<parts.length-1||directory?last.isDirectory():last.isFile(),'Nonregular source path refused');
 }
 assert(await fs.realpath(resolved.absolute)===resolved.absolute,'Changed source path refused');
 return {...resolved,stat:last};
}
async function secureRead(root,file,expectedHash,maxBytes=64*1024*1024){
 const before=await checkPath(root,file);assert(before.stat.size<=maxBytes,'Local artifact exceeds byte bound');
 const handle=await fs.open(before.absolute,constants.O_RDONLY|constants.O_NOFOLLOW);
 let bytes,opened;try{opened=await handle.stat();assert(opened.isFile()&&opened.ino===before.stat.ino&&opened.dev===before.stat.dev,'Artifact changed before read');bytes=await handle.readFile();}finally{await handle.close();}
 const after=await checkPath(root,file);
 assert(after.stat.ino===opened.ino&&after.stat.dev===opened.dev&&after.stat.size===bytes.length&&bytes.length<=maxBytes,'Artifact changed during read');
 if(expectedHash!==undefined)assert(hex(expectedHash)&&sha(bytes)===expectedHash,'Artifact SHA256 mismatch');
 return bytes;
}
async function secureJson(root,file,expectedHash){return parseJson(await secureRead(root,file,expectedHash));}
async function optionalJson(root,file){try{return await secureJson(root,file);}catch(error){if(error.code==='ENOENT')return null;throw error;}}
async function directoryEntries(root,relative){
 try{await checkPath(root,relative,{directory:true});return await fs.readdir(path.join(root,relative),{withFileTypes:true});}
 catch(error){if(error.code==='ENOENT')return[];throw error;}
}
async function ensureDirectory(root,relative){
 let current='';for(const part of relative.split('/')){current=current?`${current}/${part}`:part;try{await fs.mkdir(path.join(root,current),{mode:0o700});}catch(error){if(error.code!=='EEXIST')throw error;}await checkPath(root,current,{directory:true});}
}
async function immutable(root,relative,value){
 await ensureDirectory(root,path.dirname(relative));
 await fs.writeFile(path.join(root,relative),Buffer.isBuffer(value)?value:typeof value==='string'?value:jsonBytes(value),{flag:'wx',mode:0o600});
}
function reservationReader(root){
 const seen=new Set(),excluded=new Set(),runtime='evidence/dual-review';
 return async()=>{
  for(const folder of await directoryEntries(root,`${runtime}/packets`)){
   assert(folder.isDirectory()&&!folder.isSymbolicLink(),'Unknown packet directory');if(seen.has(folder.name))continue;
   const base=`${runtime}/packets/${folder.name}`,a=await optionalJson(root,`${base}/assignment.json`)??(await optionalJson(root,`${base}/packet.json`))?.assignment;
   assert(a&&Array.isArray(a.uuids)&&a.uuids.length&&a.uuids.every(uuid),'Incomplete or unknown packet assignment');a.uuids.forEach(id=>excluded.add(id));seen.add(folder.name);
  }
  for(const stage of ['A','B'])for(const file of await directoryEntries(root,`${runtime}/reviews/${stage}`)){
   const match=file.name.match(/^([a-f0-9-]{36})-[a-f0-9]{16}\.json$/);assert(file.isFile()&&!file.isSymbolicLink()&&match&&uuid(match[1]),'Unknown review artifact');excluded.add(match[1]);
  }
  const lock=`${runtime}/executor.lock`,owner=await optionalJson(root,`${lock}/owner.json`);
  if(owner){assert(Array.isArray(owner.process_groups),'Unknown executor owner');for(const group of owner.process_groups.filter(group=>group.process_group_exited!==true))assert(seen.has(group.assignment_id),'Unbound executor group');}
  else{try{await checkPath(root,lock,{directory:true});throw Error('Incomplete executor owner');}catch(error){if(error.code!=='ENOENT')throw error;}}
  return excluded;
 };
}
function sourcePath(relative,kind){
 const pattern=kind==='receipt'?/^evidence\/dual-review\/sources\/[a-f0-9-]{36}\.json$/:/^evidence\/dual-review\/sources\/[a-f0-9-]{36}-response-[1-9]\d*\.xml$/;
 assert(typeof relative==='string'&&pattern.test(relative),'Unexpected original PMC artifact path');return relative;
}
function observedAt(original,capture){
 const attempt=original.evidence?.attempts?.[0],time=attempt?.retrieved_at;
 assert(original.evidence.attempts.length===1&&attempt.route==='ncbi_eutils_pmc_efetch'&&attempt.outcome==='verified_abstract'&&attempt.http_status===200&&attempt.url===capture.url&&attempt.content_hash===capture.sha256,'Original primary observation mismatch');
 assert(typeof time==='string'&&/^\d{4}-\d\d-\d\dT/.test(time)&&Number.isFinite(Date.parse(time)),'Original observation timestamp missing');return time;
}

export async function replayPrimary({root=defaultRoot,manifest,manifestSha256,legacySourceBaseline,legacySourceBaselineSha256,limit=5,ids,execute=false,now=()=>new Date().toISOString(),onCheckpoint=async()=>{}}={}){
 assert(Number.isInteger(limit)&&limit>0&&limit<=100,'--limit must be 1..100');assert(typeof execute==='boolean','execute must be boolean');
 assert(hex(manifestSha256)&&hex(legacySourceBaselineSha256),'Explicit expected manifest/baseline SHA256 values required');
 root=await fs.realpath(path.resolve(root));manifest=relativeFile(root,manifest).relative;legacySourceBaseline=relativeFile(root,legacySourceBaseline).relative;
 const manifestBytes=await secureRead(root,manifest,manifestSha256),baselineBytes=await secureRead(root,legacySourceBaseline,legacySourceBaselineSha256);
 const envelope=parseJson(manifestBytes),baseline=parseJson(baselineBytes);
 assert(Array.isArray(envelope.rows)&&envelope.rows.length&&envelope.rows.length<=100000,'Explicit receipt manifest rows required');
 assert(baseline.schema_version===1&&baseline.purpose==='legacy_continuity_not_primary_verification'&&baseline.entries&&typeof baseline.entries==='object','Reviewed legacy continuity baseline required');
 assert(envelope.rows.every(row=>uuid(row.uuid)&&hex(row.sha256)&&sourcePath(row.receipt,'receipt')),'Malformed receipt manifest row');
 assert(new Set(envelope.rows.map(row=>row.uuid)).size===envelope.rows.length&&new Set(envelope.rows.map(row=>row.receipt)).size===envelope.rows.length,'Duplicate/conflicting receipt manifest rows');
 const requested=ids?new Set(ids):null;if(requested)assert([...requested].every(id=>envelope.rows.some(row=>row.uuid===id)),'Requested UUID outside explicit receipt manifest');
 const excluded=reservationReader(root),privateDir='evidence/dual-review/sources',lock=`${privateDir}/acquisition.lock`,runId=randomUUID(),actor='tool:tools/dual-review/replay-primary.mjs';
 const code={replay_tool_sha256:sha(await fs.readFile(fileURLToPath(import.meta.url))),primary_parser_sha256:sha(await fs.readFile(path.join(here,'pmc.mjs'))),identity_parser_sha256:sha(await fs.readFile(path.join(here,'../corpus/pubmed.mjs')))};
 const summary={schema_version:1,operation:'offline_pmc_same_tier_primary_proof',execute,network_requested:false,manifest:{path:manifest,sha256:manifestSha256},legacy_continuity_baseline:{path:legacySourceBaseline,sha256:legacySourceBaselineSha256},limit,selected:[],results:[],skipped:[],promoted:0};
 let acquired=false;
 try{
  if(execute){await ensureDirectory(root,privateDir);await fs.mkdir(path.join(root,lock),{mode:0o700});acquired=true;await immutable(root,`${lock}/owner.json`,{pid:process.pid,run_id:runId,operation:summary.operation,network_requested:false,started_at:now()});}
  const state=async()=>{
   const [data,known,indexBytes]=await Promise.all([secureJson(root,'data.json'),secureJson(root,'evidence/ids.json'),secureRead(root,'evidence/index.json')]);
   assert(Array.isArray(data)&&new Set(data.map(r=>r.id)).size===data.length,'Unknown canonical data');return{data,known,index:parseJson(indexBytes),indexBytes};
  };
  for(const row of envelope.rows){
   if(requested&&!requested.has(row.uuid))continue;if(summary.selected.length>=limit)break;
   let original,capture,bytes,initial,article,item,identity;
   try{
    initial=await state();article=initial.data.find(r=>r.id===row.uuid);item=initial.index[row.uuid];
    if(!article||['duplicate','front-matter'].includes(article.excluded)||item?.tier!=='verified_abstract'||item.acquisition_receipt){summary.skipped.push({uuid:row.uuid,reason:item?.acquisition_receipt?'already_modern_or_nonlegacy':'not_legacy_verified_abstract'});continue;}
    if((await excluded()).has(row.uuid)){summary.skipped.push({uuid:row.uuid,reason:'ever_assigned_or_reviewed'});continue;}
    original=await secureJson(root,sourcePath(row.receipt,'receipt'),row.sha256);
    assert(original.schema_version===1&&original.uuid===row.uuid&&uuid(original.attempt_id)&&path.basename(row.receipt)===`${original.attempt_id}.json`&&original.provider==='pmc'&&original.mode==='verified_abstract_to_full_text'&&original.promotion_prepared===false&&original.error===null,'Original upgrade attempt binding mismatch');
    if(original.evidence?.evidence_basis!=='verified_abstract'){summary.skipped.push({uuid:row.uuid,reason:'original_not_verified_abstract'});continue;}
    identity=requestedIdentity({...article,metadata:initial.known[row.uuid]||{}});
    assert(identity.pmcid&&!identity.invalid_identifiers&&!identity.conflicting_identifiers&&fingerprint(identity)===fingerprint(original.requested_identity),'Current identity differs from original observation');
    assert((await verifyIndexedSource({root,article,item,metadata:initial.known[row.uuid]||{},legacyBaseline:baseline})).status==='legacy_continuity_only','Exact reviewed legacy continuity required');
    await secureRead(root,item.text,item.sha256);
    assert(original.captures?.length===1,'Exactly one complete primary capture required');capture=original.captures[0];
    assert(capture.complete===true&&capture.http_status===200&&hex(capture.sha256),'Incomplete original primary capture');
    bytes=await secureRead(root,sourcePath(capture.path,'capture'),capture.sha256,4*1024*1024);
    assert(bytes.length===capture.observed_bytes&&bytes.length===capture.saved_bytes,'Original capture length mismatch');observedAt(original,capture);
    const prior=original.evidence.sources?.[0];
    assert(original.evidence.sources?.length===1&&prior.evidence_basis==='verified_abstract'&&prior.identity?.verified===true&&!prior.truncated&&prior.url===capture.url&&prior.response_content_hash===capture.sha256&&sha(prior.text)===prior.content_hash,'Original primary abstract provenance mismatch');
   }catch(error){summary.skipped.push({uuid:row.uuid,reason:'input_hold',error:error.message});continue;}
   const binding={citation: citation(article),citation_hash:localCitationHash(article),index_entry:item,index_hash:fingerprint(item),requested_identity:identity,identity_hash:fingerprint(identity),source_sha256:item.sha256};
   const replayId=randomUUID(),receiptPath=`${privateDir}/${replayId}.json`,originalTime=observedAt(original,capture);
   const receipt={schema_version:1,provider:'pmc',operation:summary.operation,uuid:row.uuid,attempt_id:replayId,replay_actor:actor,network_requested:false,started_at:now(),requested_identity:identity,current_binding:binding,
    original_observation:{receipt:row.receipt,receipt_sha256:row.sha256,attempt_id:original.attempt_id,capture:{...capture},observed_at:originalTime,original_finished_at:original.finished_at,
     original_full_citation_or_index_binding_recorded:['citation_hash','citation','previous_index_entry','new_index_entry','current_binding'].some(key=>Object.hasOwn(original,key)),
     original_citation_or_index_fields_observed:['citation_hash','citation','previous_index_entry','new_index_entry','current_binding'].filter(key=>Object.hasOwn(original,key)),
     binding_note:'Current full citation/index/source binding was created at replay; no unrecorded original bindings were reconstructed.'},
    replay_context:{manifest:summary.manifest,legacy_continuity_baseline:summary.legacy_continuity_baseline,...code},captures:[{...capture}],promotion_prepared:false};
   summary.selected.push({uuid:row.uuid,original_receipt:row.receipt,original_receipt_sha256:row.sha256,original_observed_at:originalTime,current_citation_hash:binding.citation_hash,current_index_hash:binding.index_hash});
   const guard=async()=>{
    await secureRead(root,manifest,manifestSha256);await secureRead(root,legacySourceBaseline,legacySourceBaselineSha256);
    await secureRead(root,row.receipt,row.sha256);await secureRead(root,capture.path,capture.sha256,4*1024*1024);
    const current=await state(),fresh=current.data.find(r=>r.id===row.uuid);
    assert(fresh&&!['duplicate','front-matter'].includes(fresh.excluded)&&localCitationHash(fresh)===binding.citation_hash,'Current citation changed');
    assert(fingerprint(requestedIdentity({...fresh,metadata:current.known[row.uuid]||{}}))===binding.identity_hash,'Current supplied identity changed');
    assert(fingerprint(current.index[row.uuid]??null)===binding.index_hash,'Current indexed source changed');
    await secureRead(root,item.text,item.sha256);
    assert((await verifyIndexedSource({root,article:fresh,item:current.index[row.uuid],metadata:current.known[row.uuid]||{},legacyBaseline:baseline})).status==='legacy_continuity_only','Current source continuity changed');
    assert(!(await excluded()).has(row.uuid),'New coding assignment or saved review');return current;
   };
   try{
    await onCheckpoint('selected',{uuid:row.uuid,receiptPath});await guard();
    let memoryRequests=0;
    const parsed=await collectPmcEvidence({...article,metadata:initial.known[row.uuid]||{}},{scheduleRequest:async()=>{},fetchImpl:async url=>{
     memoryRequests++;assert(memoryRequests===1&&url===capture.url,'Unexpected offline parser request');return new Response(bytes,{status:200,headers:{'content-length':String(bytes.length),'content-type':'application/xml'}});
    }});
    const replayedAt=now();
    // Parser fetch-shaped timestamps describe this in-memory execution, not a
    // new observation. Retain the original network time explicitly on sources.
    receipt.replay_validation={replayed_at:replayedAt,transport:'in_memory_exact_saved_xml',in_memory_requests:memoryRequests,identity:parsed.attempts[0]?.identity_checks?.[0]??null,outcome:parsed.evidence_basis,gaps:parsed.gaps};
    receipt.evidence={...parsed,sources:parsed.sources.map(source=>({...source,retrieved_at:originalTime,replayed_at:replayedAt,redistribution:{allowed:false,license:null}})),attempts:[{route:'offline_pmc_capture_replay',replayed_at:replayedAt,network_requested:false,original_observed_at:originalTime,original_url:capture.url,bytes:bytes.length,content_hash:capture.sha256,outcome:parsed.evidence_basis,identity_checks:parsed.attempts[0]?.identity_checks||[]}]};
    assert(memoryRequests===1&&parsed.evidence_basis==='verified_abstract'&&parsed.sources.length===1&&parsed.sources[0].identity?.verified===true&&!parsed.sources[0].truncated,'Fresh primary replay did not establish verified abstract');
    const source=receipt.evidence.sources[0];assert(source.url===capture.url&&source.response_content_hash===capture.sha256&&sha(source.text)===source.content_hash,'Replayed primary source binding mismatch');
    await onCheckpoint('parsed',{uuid:row.uuid,receiptPath});await guard();
    if(execute){
     const textPath=`${privateDir}/${row.uuid}-${source.content_hash}-${replayId}.txt`;await immutable(root,textPath,source.text);
     const entry={tier:'verified_abstract',source:'pmc',identity:'offline_saved_pmc_primary_identity',identity_hash:identityHash({...article,metadata:initial.known[row.uuid]||{}}),text:textPath,sha256:source.content_hash,chars:source.text.length,at:replayedAt,source_url:capture.url,acquisition_receipt:receiptPath,redistribution:{allowed:false,license:null}};
     receipt.previous_index_entry=item;receipt.new_index_entry=entry;receipt.promotion_prepared=true;receipt.finished_at=now();await immutable(root,receiptPath,receipt);
     assert((await verifyIndexedSource({root,article,item:entry,metadata:initial.known[row.uuid]||{}})).status==='modern_receipt_validated','New primary provenance failed current integrity validator');
     await onCheckpoint('prepared',{uuid:row.uuid,receiptPath});const final=await guard();
     const updated={...final.index,[row.uuid]:entry},temporary=`evidence/.index-offline-${replayId}.tmp`;await immutable(root,temporary,updated);
     await onCheckpoint('pre_rename',{uuid:row.uuid,receiptPath});
     await guard();
     assert(sha(await secureRead(root,'evidence/index.json'))===sha(final.indexBytes),'Concurrent whole-index change before commit');
     await fs.rename(path.join(root,temporary),path.join(root,'evidence/index.json'));summary.promoted++;
    }
    summary.results.push({uuid:row.uuid,status:execute?'promoted':'eligible_dry_run',network_requested:false,evidence_tier:'verified_abstract',source_sha256:source.content_hash,original_receipt:row.receipt,original_observed_at:originalTime,...(execute?{receipt:receiptPath}:{})});
   }catch(error){
    receipt.promotion_hold='offline_replay_hold';receipt.promotion_check_error=error.message;receipt.finished_at=now();
    if(execute){
     if(!receipt.promotion_prepared)await immutable(root,receiptPath,receipt);
     else await immutable(root,`${privateDir}/replay-holds/${replayId}.json`,{attempt_id:replayId,receipt:receiptPath,network_requested:false,hold:error.message,at:receipt.finished_at});
    }
    summary.results.push({uuid:row.uuid,status:'held',network_requested:false,reason:error.message,...(execute?{receipt:receiptPath}:{})});
   }
  }
 }finally{if(acquired){await fs.unlink(path.join(root,lock,'owner.json'));await fs.rmdir(path.join(root,lock));}}
 return summary;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const {values}=parseArgs({options:{root:{type:'string'},manifest:{type:'string'},'manifest-sha256':{type:'string'},'legacy-source-baseline':{type:'string'},'legacy-source-baseline-sha256':{type:'string'},limit:{type:'string',default:'5'},ids:{type:'string'},execute:{type:'boolean',default:false}}});
 replayPrimary({root:values.root,manifest:values.manifest,manifestSha256:values['manifest-sha256'],legacySourceBaseline:values['legacy-source-baseline'],legacySourceBaselineSha256:values['legacy-source-baseline-sha256'],limit:Number(values.limit),ids:values.ids?.split(','),execute:values.execute}).then(result=>console.log(JSON.stringify(result))).catch(error=>{console.error(error.message);process.exitCode=1;});
}
