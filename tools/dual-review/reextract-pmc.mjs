// OFFLINE modern PMC full-text re-extraction only; no source network or judgment writes.
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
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

// Read at module evaluation and checked again before every source operation.
// The PMC parser is separately imported with a fresh cache key from pinned bytes.
const loadedToolBytes=await fs.readFile(fileURLToPath(import.meta.url));
const knownInspectionGaps=new Set(['quiz_answer_underlining_unavailable_in_saved_primary_xml']);
function inputPath(relative,kind){
 const pattern=kind==='receipt'?/^evidence\/dual-review\/sources\/[a-f0-9-]{36}\.json$/:/^evidence\/dual-review\/sources\/[a-f0-9-]{36}-response-[1-9]\d*\.xml$/;
 assert(typeof relative==='string'&&pattern.test(relative),'Unexpected original primary artifact path');return relative;
}

export async function reextractPmc({root=defaultRoot,manifest,manifestSha256,legacySourceBaseline,legacySourceBaselineSha256,
 limit=5,ids,execute=false,now=()=>new Date().toISOString(),onCheckpoint=async()=>{}}={}){
 assert(Number.isInteger(limit)&&limit>0&&limit<=5,'--limit must be 1..5');assert(typeof execute==='boolean','execute must be boolean');
 assert(hex(manifestSha256)&&hex(legacySourceBaselineSha256),'Explicit manifest and baseline SHA256 values required');
 root=await fs.realpath(path.resolve(root));manifest=relativeFile(root,manifest).relative;legacySourceBaseline=relativeFile(root,legacySourceBaseline).relative;
 const envelope=await secureJson(root,manifest,manifestSha256),baseline=await secureJson(root,legacySourceBaseline,legacySourceBaselineSha256);
 assert(envelope.schema_version===1&&envelope.purpose==='offline_pmc_full_text_reextraction'&&Array.isArray(envelope.rows)&&envelope.rows.length>0&&envelope.rows.length<=5,'Explicit bounded full-text re-extraction manifest required');
 assert(envelope.legacy_continuity_baseline?.path===legacySourceBaseline&&envelope.legacy_continuity_baseline?.sha256===legacySourceBaselineSha256,'Manifest baseline binding mismatch');
 assert(baseline.schema_version===1&&baseline.purpose==='legacy_continuity_not_primary_verification'&&baseline.entries&&typeof baseline.entries==='object','Reviewed legacy continuity baseline required');
 assert(envelope.rows.every(row=>uuid(row.uuid)&&hex(row.receipt_sha256)&&hex(row.current_index_hash)&&hex(row.current_citation_hash)&&hex(row.requested_identity_hash)&&inputPath(row.receipt,'receipt')&&inputPath(row.capture?.path,'capture')&&hex(row.capture?.sha256)&&Array.isArray(row.inspection_gaps)&&new Set(row.inspection_gaps).size===row.inspection_gaps.length&&row.inspection_gaps.every(gap=>knownInspectionGaps.has(gap))),'Malformed re-extraction manifest row');
 assert(new Set(envelope.rows.map(row=>row.uuid)).size===envelope.rows.length&&new Set(envelope.rows.map(row=>row.receipt)).size===envelope.rows.length,'Duplicate/conflicting re-extraction manifest rows');
 const requested=ids?new Set(ids):null;if(requested)assert(requested.size===ids.length&&[...requested].every(id=>envelope.rows.some(row=>row.uuid===id)),'Requested UUID outside manifest');
 const excluded=reservationReader(root),privateDir='evidence/dual-review/sources',lock=`${privateDir}/acquisition.lock`,runId=randomUUID();
 const parserFile=path.join(here,'pmc.mjs'),identityFile=path.join(here,'../corpus/pubmed.mjs');
 const parserBytes=await secureRead(defaultRoot,'tools/dual-review/pmc.mjs'),identityBytes=await secureRead(defaultRoot,'tools/corpus/pubmed.mjs');
 const code={tool_sha256:sha(loadedToolBytes),primary_parser_sha256:sha(parserBytes),identity_parser_sha256:sha(identityBytes)};
 assert(envelope.reextraction_parser_sha256===code.primary_parser_sha256,'Explicit re-extraction parser SHA256 required');
 const codeGuard=async()=>{
  assert(sha(await secureRead(defaultRoot,'tools/dual-review/reextract-pmc.mjs'))===code.tool_sha256,'Loaded re-extraction tool changed');
  assert(sha(await secureRead(defaultRoot,'tools/dual-review/pmc.mjs'))===code.primary_parser_sha256&&sha(await secureRead(defaultRoot,'tools/corpus/pubmed.mjs'))===code.identity_parser_sha256,'Pinned primary/identity parser changed');
 };
 await codeGuard();const {collectPmcEvidence}=await import(pathToFileURL(parserFile).href+`?offline_reextraction=${runId}`);await codeGuard();
 const summary={schema_version:1,operation:'offline_pmc_full_text_reextraction',execute,network_requested:false,limit,
  manifest:{path:manifest,sha256:manifestSha256},legacy_continuity_baseline:{path:legacySourceBaseline,sha256:legacySourceBaselineSha256},code,selected:[],results:[],skipped:[],promoted:0};
 const state=async()=>{
  const[data,known,indexBytes]=await Promise.all([secureJson(root,'data.json'),secureJson(root,'evidence/ids.json'),secureRead(root,'evidence/index.json')]);
  assert(Array.isArray(data)&&new Set(data.map(row=>row.id)).size===data.length,'Unknown canonical data');const index=parseJson(indexBytes);assert(index&&typeof index==='object'&&!Array.isArray(index),'Unknown evidence index');return{data,known,index,indexBytes};
 };
 let acquired=false;
 try{
  if(execute){await ensureDirectory(root,privateDir);await fs.mkdir(path.join(root,lock),{mode:0o700});acquired=true;await immutable(root,`${lock}/owner.json`,{pid:process.pid,run_id:runId,operation:summary.operation,network_requested:false,started_at:now()});}
  for(const row of envelope.rows){
   if(requested&&!requested.has(row.uuid))continue;if(summary.selected.length>=limit)break;
   let initial,article,item,original,raw,capture,identity,originalTime;
   try{
    initial=await state();article=initial.data.find(a=>a.id===row.uuid);item=initial.index[row.uuid];
    assert(article&&!['duplicate','front-matter'].includes(article.excluded),'Current canonical article required');
    if((await excluded()).has(row.uuid)){summary.skipped.push({uuid:row.uuid,reason:'ever_assigned_or_reviewed'});continue;}
    assert(item?.tier==='full_text'&&item.source==='pmc'&&item.acquisition_receipt,'Current modern PMC full text required');
    assert(localCitationHash(article)===row.current_citation_hash&&fingerprint(requestedIdentity({...article,metadata:initial.known[row.uuid]||{}}))===row.requested_identity_hash,'Current exact citation/identity differs from manifest');
    if(item.acquisition_receipt!==row.receipt){
     const currentReceipt=await secureJson(root,inputPath(item.acquisition_receipt,'receipt'));
     if(currentReceipt.operation===summary.operation&&currentReceipt.manifest?.sha256===manifestSha256&&currentReceipt.original_observation?.receipt===row.receipt&&currentReceipt.original_observation?.receipt_sha256===row.receipt_sha256&&currentReceipt.code?.primary_parser_sha256===code.primary_parser_sha256&&
       (await verifyIndexedSource({root,article,item,metadata:initial.known[row.uuid]||{}})).status==='modern_receipt_validated'){
      summary.skipped.push({uuid:row.uuid,reason:'already_reextracted_exact_manifest'});continue;
     }
     throw Error('Current source receipt differs from explicit manifest');
    }
    original=await secureJson(root,row.receipt,row.receipt_sha256);
    assert(original.schema_version===1&&original.provider==='pmc'&&original.mode==='legacy_full_text_primary_proof'&&original.uuid===row.uuid&&uuid(original.attempt_id)&&path.basename(row.receipt)===`${original.attempt_id}.json`&&original.promotion_prepared===true&&original.network_requested===true&&original.error===null,'Original primary proof receipt mismatch');
    assert(fingerprint(item)===row.current_index_hash&&fingerprint(original.new_index_entry)===row.current_index_hash&&localCitationHash(article)===row.current_citation_hash&&original.current_binding?.citation_hash===row.current_citation_hash,'Current exact citation/index binding mismatch');
    identity=requestedIdentity({...article,metadata:initial.known[row.uuid]||{}});
    assert(fingerprint(identity)===row.requested_identity_hash&&fingerprint(original.requested_identity)===row.requested_identity_hash,'Current all-identifier binding mismatch');
    await secureRead(root,item.text,item.sha256);
    assert((await verifyIndexedSource({root,article,item,metadata:initial.known[row.uuid]||{}})).status==='modern_receipt_validated','Current primary source integrity required');
    assert((await verifyIndexedSource({root,article,item:original.previous_index_entry,metadata:initial.known[row.uuid]||{},legacyBaseline:baseline})).status==='legacy_continuity_only','Original library source must match reviewed continuity baseline');
    await secureRead(root,original.previous_index_entry.text,original.previous_index_entry.sha256);
    assert(original.captures?.length===1,'Exactly one original capture required');capture=original.captures[0];
    assert(capture.path===row.capture.path&&capture.sha256===row.capture.sha256&&capture.complete===true&&capture.http_status===200,'Exact complete original capture required');
    raw=await secureRead(root,inputPath(capture.path,'capture'),capture.sha256,4*1024*1024);
    assert(raw.length===capture.observed_bytes&&raw.length===capture.saved_bytes,'Original capture length mismatch');
    const source=original.evidence?.sources?.[0],attempt=original.evidence?.attempts?.[0];
    assert(original.evidence?.evidence_basis==='full_text'&&original.evidence.sources.length===1&&source.evidence_basis==='full_text'&&source.identity?.verified===true&&!source.truncated&&source.url===capture.url&&source.response_content_hash===capture.sha256&&sha(source.text)===source.content_hash,'Original complete primary source binding mismatch');
    assert(original.evidence.attempts.length===1&&attempt.route==='ncbi_eutils_pmc_efetch'&&attempt.outcome==='full_text'&&attempt.http_status===200&&attempt.content_hash===capture.sha256&&attempt.url===capture.url,'Original network observation binding mismatch');
    originalTime=attempt.retrieved_at;assert(typeof originalTime==='string'&&Number.isFinite(Date.parse(originalTime))&&source.retrieved_at===originalTime,'Original primary observation time required');
   }catch(error){summary.skipped.push({uuid:row.uuid,reason:'input_hold',error:error.message});continue;}
   const attemptId=randomUUID(),receiptPath=`${privateDir}/${attemptId}.json`,binding={citation:citation(article),citation_hash:row.current_citation_hash,index_entry:item,index_hash:row.current_index_hash,requested_identity:identity,identity_hash:row.requested_identity_hash,source_sha256:item.sha256};
   const receipt={schema_version:1,provider:'pmc',operation:summary.operation,uuid:row.uuid,attempt_id:attemptId,actor:'tool:tools/dual-review/reextract-pmc.mjs',network_requested:false,started_at:now(),requested_identity:identity,current_binding:binding,manifest:summary.manifest,legacy_continuity_baseline:summary.legacy_continuity_baseline,code,
    original_observation:{receipt:row.receipt,receipt_sha256:row.receipt_sha256,attempt_id:original.attempt_id,actor:original.actor??null,observed_at:originalTime,capture:{...capture}},previous_index_entry:item,legacy_origin_index_entry:original.previous_index_entry,inspection_gaps:row.inspection_gaps,captures:[{...capture}],promotion_prepared:false};
   let preparedReceiptHash;
   const guard=async()=>{
    await codeGuard();await secureRead(root,manifest,manifestSha256);await secureRead(root,legacySourceBaseline,legacySourceBaselineSha256);
    await secureRead(root,row.receipt,row.receipt_sha256);await secureRead(root,capture.path,capture.sha256,4*1024*1024);await secureRead(root,item.text,item.sha256);await secureRead(root,original.previous_index_entry.text,original.previous_index_entry.sha256);
    const current=await state(),fresh=current.data.find(a=>a.id===row.uuid);
    assert(fresh&&!['duplicate','front-matter'].includes(fresh.excluded)&&localCitationHash(fresh)===binding.citation_hash,'Current citation changed');
    assert(fingerprint(requestedIdentity({...fresh,metadata:current.known[row.uuid]||{}}))===binding.identity_hash,'Current supplied identity changed');
    assert(fingerprint(current.index[row.uuid]??null)===binding.index_hash,'Current indexed source changed');
    assert((await verifyIndexedSource({root,article:fresh,item:current.index[row.uuid],metadata:current.known[row.uuid]||{}})).status==='modern_receipt_validated','Current modern source integrity changed');
    assert((await verifyIndexedSource({root,article:fresh,item:original.previous_index_entry,metadata:current.known[row.uuid]||{},legacyBaseline:baseline})).status==='legacy_continuity_only','Original legacy source continuity changed');
    assert(!(await excluded()).has(row.uuid),'New coding assignment or saved review');
    if(preparedReceiptHash){await secureRead(root,receiptPath,preparedReceiptHash);await secureRead(root,receipt.new_index_entry.text,receipt.new_index_entry.sha256);for(const snapshot of receipt.code_snapshots)await secureRead(root,snapshot.path,snapshot.sha256);}
    return current;
   };
   summary.selected.push({uuid:row.uuid,original_receipt:row.receipt,original_receipt_sha256:row.receipt_sha256,current_index_hash:row.current_index_hash,current_citation_hash:row.current_citation_hash,original_observed_at:originalTime});
   try{
    await onCheckpoint('selected',{uuid:row.uuid,receiptPath});await guard();let memoryRequests=0;
    const parsed=await collectPmcEvidence({...article,metadata:initial.known[row.uuid]||{}},{scheduleRequest:async()=>{},fetchImpl:async url=>{
     memoryRequests++;assert(memoryRequests===1&&url===capture.url,'Unexpected offline parser request');return new Response(raw,{status:200,headers:{'content-type':'application/xml','content-length':String(raw.length)}});
    }});
    receipt.reextraction_validation={at:now(),transport:'in_memory_exact_saved_xml',in_memory_requests:memoryRequests,outcome:parsed.evidence_basis,gaps:parsed.gaps,inspection_gaps:row.inspection_gaps};
    receipt.parser_diagnostics={network_requested:false,transport:'in_memory_exact_saved_xml',evidence_basis:parsed.evidence_basis,attempts:parsed.attempts,gaps:parsed.gaps};
    assert(memoryRequests===1&&parsed.evidence_basis==='full_text'&&parsed.sources.length===1&&parsed.sources[0].identity?.verified===true&&!parsed.sources[0].truncated,'Fresh offline parser must establish actual full_text');
    const source=parsed.sources[0];assert(source.url===capture.url&&source.response_content_hash===capture.sha256&&sha(source.text)===source.content_hash,'Re-extracted primary source binding mismatch');
    receipt.reextraction_validation.unannotated_parser_text_sha256=source.content_hash;
    if(row.inspection_gaps.length){
     source.text=`[Primary XML inspection gaps; metadata, not article prose]\n${row.inspection_gaps.join('\n')}\n\n${source.text}`;
     source.content_hash=sha(source.text);source.source_id=sha(`${source.evidence_basis}\n${source.url}\n${source.content_hash}`);source.extraction_gaps=[...new Set([...source.extraction_gaps,...row.inspection_gaps])];
    }
    assert(source.text.length<=500000,'Annotated primary text exceeds source limit; no clipping permitted');
    receipt.evidence={...parsed,gaps:[...new Set([...parsed.gaps,...row.inspection_gaps])],sources:[{...source,retrieved_at:originalTime,reextracted_at:receipt.reextraction_validation.at,redistribution:{allowed:false,license:null}}],attempts:[{route:'offline_pmc_full_text_reextraction',network_requested:false,reextracted_at:receipt.reextraction_validation.at,original_observed_at:originalTime,original_url:capture.url,bytes:raw.length,content_hash:capture.sha256,outcome:'full_text',identity_checks:parsed.attempts[0]?.identity_checks||[]}]};
    receipt.coverage={previous_source:{path:item.text,sha256:item.sha256,chars:original.evidence.sources[0].text.length},new_source:{chars:source.text.length,sha256:source.content_hash},gaps:receipt.evidence.gaps,old_source_retained:true,concatenated:false,truncated:false,comparison:'same_primary_xml_reextraction_not_lossless_paper_coverage'};
    await onCheckpoint('parsed',{uuid:row.uuid,receiptPath});await guard();
    if(execute){
     const codeDir=`${privateDir}/reextraction-code/${attemptId}`;receipt.code_snapshots=[];
     for(const[name,bytes]of [['reextract-pmc.mjs',loadedToolBytes],['pmc.mjs',parserBytes],['pubmed.mjs',identityBytes]]){const file=`${codeDir}/${name}`;await immutable(root,file,bytes);receipt.code_snapshots.push({path:file,sha256:sha(bytes),bytes:bytes.length});}
     const textPath=`${privateDir}/${row.uuid}-${source.content_hash}-${attemptId}.txt`;await immutable(root,textPath,source.text);
     const entry={tier:'full_text',source:'pmc',identity:'offline_reextracted_pmc_primary_identity',identity_hash:identityHash({...article,metadata:initial.known[row.uuid]||{}}),text:textPath,sha256:source.content_hash,chars:source.text.length,at:receipt.reextraction_validation.at,source_url:capture.url,acquisition_receipt:receiptPath,redistribution:{allowed:false,license:null}};
     receipt.new_index_entry=entry;receipt.promotion_prepared=true;receipt.finished_at=now();await codeGuard();preparedReceiptHash=sha(jsonBytes(receipt));await immutable(root,receiptPath,receipt);
     assert((await verifyIndexedSource({root,article,item:entry,metadata:initial.known[row.uuid]||{}})).status==='modern_receipt_validated','Re-extracted modern source integrity failed');
     await onCheckpoint('prepared',{uuid:row.uuid,receiptPath});const final=await guard();
     const temporary=`evidence/.index-reextract-${attemptId}.tmp`;await immutable(root,temporary,{...final.index,[row.uuid]:entry});
     await onCheckpoint('pre_rename',{uuid:row.uuid,receiptPath});await guard();assert(sha(await secureRead(root,'evidence/index.json'))===sha(final.indexBytes),'Concurrent whole-index change before commit');
     await fs.rename(path.join(root,temporary),path.join(root,'evidence/index.json'));summary.promoted++;
    }
    summary.results.push({uuid:row.uuid,status:execute?'promoted':'eligible_dry_run',network_requested:false,original_observed_at:originalTime,new_source_sha256:source.content_hash,coverage:receipt.coverage,...(execute?{receipt:receiptPath}:{})});
   }catch(error){
    receipt.promotion_hold='offline_reextraction_hold';receipt.promotion_check_error=error.message;receipt.finished_at=now();
    if(execute){if(!receipt.promotion_prepared)await immutable(root,receiptPath,receipt);else await immutable(root,`${privateDir}/reextraction-holds/${attemptId}.json`,{attempt_id:attemptId,receipt:receiptPath,network_requested:false,hold:error.message,at:receipt.finished_at});}
    summary.results.push({uuid:row.uuid,status:'held',network_requested:false,reason:error.message,...(execute?{receipt:receiptPath}:{})});
   }
  }
 }finally{if(acquired){await fs.unlink(path.join(root,lock,'owner.json'));await fs.rmdir(path.join(root,lock));}}
 return summary;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const {values}=parseArgs({options:{root:{type:'string'},manifest:{type:'string'},'manifest-sha256':{type:'string'},'legacy-source-baseline':{type:'string'},'legacy-source-baseline-sha256':{type:'string'},limit:{type:'string',default:'5'},ids:{type:'string'},execute:{type:'boolean',default:false}}});
 reextractPmc({root:values.root,manifest:values.manifest,manifestSha256:values['manifest-sha256'],legacySourceBaseline:values['legacy-source-baseline'],legacySourceBaselineSha256:values['legacy-source-baseline-sha256'],limit:Number(values.limit),ids:values.ids?.split(','),execute:values.execute}).then(result=>console.log(JSON.stringify(result))).catch(error=>{console.error(error.message);process.exitCode=1;});
}
