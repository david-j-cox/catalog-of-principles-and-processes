// Explicit PMC same-tier legacy full-text primary proof. Invoked by acquire.mjs.
// Dry run never requests sources or mutates artifacts; existing modes are separate.
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {collectPmcEvidence} from './pmc.mjs';
import {requestedIdentity} from '../corpus/pubmed.mjs';
import {fingerprint,identityHash,verifyIndexedSource} from './source-integrity.mjs';
import {localCitationHash} from './local-pdf.mjs';
import {retryAfter429} from './source-backoff.mjs';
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

// A library-origin source may nevertheless have an older failed PMC request.
// Both ledgers are required; missing/unknown history is not absence of history.
function explicitPmcTarget(target){
 if(typeof target!=='string')return false;
 let url;try{url=new URL(target);}catch{return false;}
 if(!['http:','https:'].includes(url.protocol))return false;
 const host=url.hostname.toLowerCase();
 if(host==='pmc.ncbi.nlm.nih.gov')return true;
 const ncbi=['ncbi.nlm.nih.gov','www.ncbi.nlm.nih.gov'].includes(host);
 if(ncbi&&/^\/pmc(?:\/|$)/i.test(url.pathname))return true;
 return(ncbi||host==='eutils.ncbi.nlm.nih.gov')&&/(?:^|\/)eutils(?:\/|$)/i.test(url.pathname)&&
  url.searchParams.getAll('db').some(value=>value.toLowerCase()==='pmc');
}
function requestHistoryReader(root){
 const seen=new Set(),excluded=new Set(),directory='evidence/dual-review/sources';
 const read=async(ignoreReceipt)=>{
  const ledger=await secureRead(root,'evidence/attempts.jsonl');
  for(const line of new TextDecoder('utf-8',{fatal:true}).decode(ledger).split('\n').filter(line=>line.trim())){
   const row=JSON.parse(line);assert(uuid(row.uuid)&&typeof row.stage==='string','Unknown historical request row');
   if(row.stage==='pmc'||!['local','meta','oa','dropbox','demote'].includes(row.stage)||explicitPmcTarget(row.target))excluded.add(row.uuid);
  }
  for(const file of await directoryEntries(root,directory)){
   if(!/^[a-f0-9-]{36}\.json$/.test(file.name))continue;
   const relative=`${directory}/${file.name}`;if(relative===ignoreReceipt||seen.has(file.name))continue;
   assert(file.isFile()&&!file.isSymbolicLink(),'Unknown primary receipt artifact');
   const row=await secureJson(root,relative);assert(uuid(row.uuid),'Unknown primary receipt history');
   if(row.rate_limit?.scope==='ncbi_eutils'){
    assert(typeof row.rate_limit.defer_until==='string'&&Number.isFinite(Date.parse(row.rate_limit.defer_until)),'Unknown source cooldown state');
    if(!read.cooldown||Date.parse(row.rate_limit.defer_until)>Date.parse(read.cooldown.defer_until))read.cooldown={...row.rate_limit,receipt:relative};
   }
   // Early receipts predate the provider field. Explicit PubMed-only routes
   // establish that legacy case; otherwise unknown provider history excludes
   // that UUID conservatively rather than inventing an untouched classification.
   const routes=row.evidence?.attempts?.map(attempt=>attempt.route);
   const legacyPubmed=row.provider===undefined&&routes?.length&&routes.every(route=>['ncbi_eutils_pubmed_efetch','ncbi_eutils_pubmed_esearch'].includes(route));
   if(row.provider==='pmc'||routes?.some(route=>route==='ncbi_eutils_pmc_efetch')||(!legacyPubmed&&!['pubmed','crossref','localpdf'].includes(row.provider)))excluded.add(row.uuid);seen.add(file.name);
  }
  return excluded;
 };
 return read;
}

export async function verifyLegacyFullTexts({root=defaultRoot,provider,verifyLegacyFullTexts=false,
 legacySourceBaseline,legacySourceBaselineSha256,limit=5,ids,execute=false,
 fetchImpl=globalThis.fetch,scheduleRequest,now=()=>new Date().toISOString(),onCheckpoint=async()=>{}}={}){
 assert(provider==='pmc'&&verifyLegacyFullTexts===true,'Explicit --provider pmc --verify-legacy-full-texts required');
 assert(Number.isInteger(limit)&&limit>0&&limit<=100,'--limit must be 1..100');assert(typeof execute==='boolean','execute must be boolean');
 assert(hex(legacySourceBaselineSha256),'Explicit expected legacy baseline SHA256 required');
 root=await fs.realpath(path.resolve(root));legacySourceBaseline=relativeFile(root,legacySourceBaseline).relative;
 const baseline=parseJson(await secureRead(root,legacySourceBaseline,legacySourceBaselineSha256));
 assert(baseline.schema_version===1&&baseline.purpose==='legacy_continuity_not_primary_verification'&&baseline.entries&&typeof baseline.entries==='object','Reviewed legacy continuity baseline required');
 const privateDir='evidence/dual-review/sources',lock=`${privateDir}/acquisition.lock`,runId=randomUUID();
 const excluded=reservationReader(root),priorRequests=requestHistoryReader(root),requested=ids?new Set(ids):null;
 if(requested)assert(requested.size===ids.length&&[...requested].every(uuid),'Unique exact UUIDs required');
 const summary={schema_version:1,provider,mode:'legacy_full_text_primary_proof',execute,limit,
  network_requested:false,legacy_continuity_baseline:{path:legacySourceBaseline,sha256:legacySourceBaselineSha256},
  coding_exclusion_policy:'any_historical_assignment_or_saved_review',request_exclusion_policy:'any_pmc_request_in_either_ledger',
  selected:[],results:[],skipped:[],upgraded:0,max_requests:0};
 const code={tool_sha256:sha(await fs.readFile(fileURLToPath(import.meta.url))),primary_parser_sha256:sha(await fs.readFile(path.join(here,'pmc.mjs'))),identity_parser_sha256:sha(await fs.readFile(path.join(here,'../corpus/pubmed.mjs')))};
 const state=async()=>{
  const[data,known,indexBytes]=await Promise.all([secureJson(root,'data.json'),secureJson(root,'evidence/ids.json'),secureRead(root,'evidence/index.json')]);
  assert(Array.isArray(data)&&new Set(data.map(row=>row.id)).size===data.length,'Unknown canonical data');
  const index=parseJson(indexBytes);assert(index&&typeof index==='object'&&!Array.isArray(index)&&known&&typeof known==='object','Unknown rolling source state');
  return{data,known,index,indexBytes};
 };
 let acquired=false,nextStart=0;
 try{
  // Shared writer lock is acquired before building an executable queue. Never
  // steal a live/interrupted lock, and never touch it in a read-only dry run.
  if(execute){await ensureDirectory(root,privateDir);await fs.mkdir(path.join(root,lock),{mode:0o700});acquired=true;await immutable(root,`${lock}/owner.json`,{pid:process.pid,run_id:runId,operation:summary.mode,started_at:now()});}
  const initial=await state();if(requested)assert([...requested].every(id=>initial.data.some(row=>row.id===id)),'Unknown requested UUID');
  const reserved=await excluded(),attempted=await priorRequests();
  if(priorRequests.cooldown&&Date.parse(priorRequests.cooldown.defer_until)>Date.parse(now())){summary.deferred=priorRequests.cooldown;return summary;}
  const candidates=initial.data.filter(article=>!['duplicate','front-matter'].includes(article.excluded)&&(!requested||requested.has(article.id)))
   .sort((a,b)=>a.id.localeCompare(b.id));
  for(const article of candidates){
   if(summary.selected.length>=limit)break;
   const id=article.id,item=initial.index[id];let identity,oldBytes;
   if(item?.tier!=='full_text'||item.acquisition_receipt){if(requested)summary.skipped.push({uuid:id,reason:'not_legacy_full_text'});continue;}
   if(reserved.has(id)){summary.skipped.push({uuid:id,reason:'ever_assigned_or_reviewed'});continue;}
   if(attempted.has(id)){summary.skipped.push({uuid:id,reason:'prior_pmc_request'});continue;}
   try{
    identity=requestedIdentity({...article,metadata:initial.known[id]||{}});
    assert(identity.title&&identity.pmcid&&!identity.invalid_identifiers&&!identity.conflicting_identifiers,'Current supplied identity has no exact valid PMCID');
    oldBytes=await secureRead(root,item.text,item.sha256);
    assert((await verifyIndexedSource({root,article,item,metadata:initial.known[id]||{},legacyBaseline:baseline})).status==='legacy_continuity_only','Exact reviewed legacy continuity required');
   }catch(error){summary.skipped.push({uuid:id,reason:'input_hold',error:error.message});continue;}
   const binding={citation:citation(article),citation_hash:localCitationHash(article),index_entry:item,index_hash:fingerprint(item),requested_identity:identity,identity_hash:fingerprint(identity),source_sha256:item.sha256};
   const attemptId=randomUUID(),receiptPath=`${privateDir}/${attemptId}.json`,captures=[];
   const receipt={schema_version:1,provider,mode:summary.mode,uuid:id,attempt_id:attemptId,actor:'tool:tools/dual-review/verify-fulltext.mjs',started_at:now(),requested_identity:identity,current_binding:binding,
    previous_index_entry:item,legacy_continuity_baseline:summary.legacy_continuity_baseline,code,network_requested:false,captures:[],promotion_prepared:false,
    redistribution:{allowed:false,license:null}};
   summary.selected.push({uuid:id,title:article.title,pmcid:identity.pmcid,pmid:identity.pmid,doi:identity.doi,current_tier:'full_text',previous_index_hash:binding.index_hash,citation_hash:binding.citation_hash,requested_identity_hash:binding.identity_hash,previous_source_sha256:item.sha256,previous_source_chars:new TextDecoder('utf-8',{fatal:true}).decode(oldBytes).length});
   summary.max_requests++;
   const guard=async()=>{
    await secureRead(root,legacySourceBaseline,legacySourceBaselineSha256);const current=await state(),fresh=current.data.find(row=>row.id===id);
    assert(fresh&&!['duplicate','front-matter'].includes(fresh.excluded)&&localCitationHash(fresh)===binding.citation_hash,'Current citation changed');
    assert(fingerprint(requestedIdentity({...fresh,metadata:current.known[id]||{}}))===binding.identity_hash,'Current supplied identity changed');
    assert(fingerprint(current.index[id]??null)===binding.index_hash,'Current indexed source changed');await secureRead(root,item.text,item.sha256);
    assert((await verifyIndexedSource({root,article:fresh,item:current.index[id],metadata:current.known[id]||{},legacyBaseline:baseline})).status==='legacy_continuity_only','Current source continuity changed');
     assert(!(await excluded()).has(id),'New coding assignment or saved review');assert(!(await priorRequests(receiptPath)).has(id),'New prior PMC request');
     assert(!priorRequests.cooldown||Date.parse(priorRequests.cooldown.defer_until)<=Date.parse(now()),'Active NCBI HTTP 429 cooldown');
    for(const capture of receipt.captures)await secureRead(root,capture.path,capture.sha256,4*1024*1024);
    return current;
   };
   if(!execute){await guard();continue;}
   try{
    await onCheckpoint('selected',{uuid:id,receiptPath});await guard();
    const paced=async request=>{
     if(scheduleRequest)await scheduleRequest(request);
     const wait=Math.max(0,nextStart-Date.now());if(wait)await new Promise(resolve=>setTimeout(resolve,wait));nextStart=Date.now()+1000;
     // Scheduling can wait: recheck immediately before any actual source fetch.
     await guard();
    };
    const wrappedFetch=async(...args)=>{
     assert(captures.length===0,'Unexpected repeated primary request');await guard();receipt.network_requested=true;summary.network_requested=true;
     const response=await fetchImpl(...args),capture={url:String(args[0]),http_status:response.status,chunks:[],observed_bytes:0,complete:false};captures.push(capture);
     if(response.status===429)receipt.rate_limit=retryAfter429(response.headers.get('retry-after'),now());
     const reader=response.body?.getReader();return{status:response.status,ok:response.ok,url:response.url,redirected:response.redirected,headers:response.headers,
      // Keep every actually observed chunk, including the chunk that makes the
      // strict parser refuse its byte limit. Never slice the failed artifact.
      body:reader?{getReader:()=>({read:async()=>{const result=await reader.read();if(result.done)capture.complete=true;else{capture.observed_bytes+=result.value.byteLength;capture.chunks.push(Buffer.from(result.value));}return result;},cancel:()=>reader.cancel()}),cancel:()=>reader.cancel()}:null};
    };
    let parserError;
    try{receipt.evidence=await collectPmcEvidence({...article,metadata:initial.known[id]||{}},{fetchImpl:wrappedFetch,scheduleRequest:paced,timeoutMs:15000,maxResponseBytes:4*1024*1024});}
    catch(error){parserError=error;receipt.error=error.message;receipt.evidence={evidence_basis:'unavailable',sources:[],attempts:[],gaps:['collector_error']};}
    for(let n=0;n<captures.length;n++){
     const capture=captures[n],bytes=Buffer.concat(capture.chunks),relative=`${privateDir}/${attemptId}-response-${n+1}.xml`;
     await immutable(root,relative,bytes);receipt.captures.push({url:capture.url,http_status:capture.http_status,path:relative,sha256:sha(bytes),observed_bytes:capture.observed_bytes,saved_bytes:bytes.length,complete:capture.complete&&bytes.length===capture.observed_bytes});
    }
    receipt.evidence.sources=receipt.evidence.sources.map(source=>({...source,redistribution:{allowed:false,license:null}}));
    if(parserError)throw parserError;
    if(receipt.evidence.attempts.some(attempt=>attempt.outcome==='identity_mismatch')){
     receipt.parent_review_required=true;receipt.promotion_hold='primary_identity_conflict_parent_review';
    }
    await onCheckpoint('parsed',{uuid:id,receiptPath});
    // All checks after a response run within this receipt-preserving catch.
    // A half-written packet or malformed rolling index is an explicit hold.
    await guard();
    if(receipt.parent_review_required)throw Error('Primary identity conflict requires explicit parent review');
    const source=receipt.evidence.sources[0],capture=receipt.captures[0];
    assert(receipt.evidence.evidence_basis==='full_text'&&receipt.evidence.sources.length===1&&source.evidence_basis==='full_text'&&source.identity?.verified===true&&!source.truncated&&source.text?.trim(),'Actual strict primary full_text required; lower-tier result cannot replace old source');
    assert(receipt.captures.length===1&&capture.complete===true&&capture.http_status===200&&source.url===capture.url&&source.response_content_hash===capture.sha256&&sha(source.text)===source.content_hash,'Complete exact primary capture required');
    receipt.coverage={previous_source:{path:item.text,sha256:item.sha256,chars:new TextDecoder('utf-8',{fatal:true}).decode(oldBytes).length,bytes:oldBytes.length},new_source:{chars:source.text.length,bytes:Buffer.byteLength(source.text),sha256:source.content_hash},
     gaps:source.extraction_gaps||receipt.evidence.gaps||[],comparison:'same_tier_primary_proof_not_lossless_coverage',old_source_retained:true,concatenated:false,truncated:false,
     limits:'Primary structured text can omit figure images, table layout, notation, supplements and back matter present in the old library text. Character counts describe coverage; they do not establish equivalence or completeness.'};
    const textPath=`${privateDir}/${id}-${source.content_hash}-${attemptId}.txt`;await immutable(root,textPath,source.text);
    const entry={tier:'full_text',source:'pmc',identity:'pmcid+title+all_supplied_identifiers',identity_hash:identityHash({...article,metadata:initial.known[id]||{}}),text:textPath,sha256:source.content_hash,chars:source.text.length,at:now(),source_url:source.url,acquisition_receipt:receiptPath,redistribution:{allowed:false,license:null}};
    receipt.new_index_entry=entry;receipt.promotion_prepared=true;receipt.finished_at=now();receipt.error=null;await immutable(root,receiptPath,receipt);
    assert((await verifyIndexedSource({root,article,item:entry,metadata:initial.known[id]||{}})).status==='modern_receipt_validated','New primary provenance failed current integrity validation');
    await onCheckpoint('prepared',{uuid:id,receiptPath});const final=await guard();
    const temporary=`evidence/.index-fulltext-proof-${attemptId}.tmp`;await immutable(root,temporary,{...final.index,[id]:entry});
    await onCheckpoint('pre_rename',{uuid:id,receiptPath});await guard();
    assert(sha(await secureRead(root,'evidence/index.json'))===sha(final.indexBytes),'Concurrent whole-index change before commit');
    await fs.rename(path.join(root,temporary),path.join(root,'evidence/index.json'));summary.upgraded++;
    summary.results.push({uuid:id,upgraded:true,status:'primary_proof_promoted',receipt:receiptPath,gaps:receipt.evidence.gaps||[]});
   }catch(error){
    receipt.promotion_hold||='legacy_full_text_primary_proof_hold';receipt.promotion_check_error=error.message;receipt.finished_at=now();
    // Preserve complete failed/held attempts, and never rewrite a prepared receipt.
    if(!receipt.promotion_prepared)await immutable(root,receiptPath,receipt);
    else await immutable(root,`${privateDir}/fulltext-proof-holds/${attemptId}.json`,{attempt_id:attemptId,receipt:receiptPath,hold:error.message,at:receipt.finished_at});
    summary.results.push({uuid:id,upgraded:false,status:'held',receipt:receiptPath,reason:error.message,gaps:[...(receipt.evidence?.gaps||[]),receipt.promotion_hold]});
    if(receipt.rate_limit){summary.deferred={...receipt.rate_limit,receipt:receiptPath};break;}
   }
  }
 }finally{if(acquired){await fs.unlink(path.join(root,lock,'owner.json'));await fs.rmdir(path.join(root,lock));}}
 return summary;
}
