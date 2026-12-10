// Primary-source evidence upgrades, serial and bounded. Dry-run unless --execute.
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { collectPubMedEvidence, requestedIdentity } from '../corpus/pubmed.mjs';
import { collectCrossrefEvidence } from './crossref.mjs';
import { integrityHold, identityHash, fingerprint } from './source-integrity.mjs';
import { collectPmcEvidence } from './pmc.mjs';
import { collectLocalPdfEvidence, localCitationHash } from './local-pdf.mjs';
import { verifyLegacyFullTexts } from './verify-fulltext.mjs';
import { retryAfter429 } from './source-backoff.mjs';

const rootDefault = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const rank = { title_only: 0, unavailable: 0, stored_abstract: 1, verified_abstract: 2, ocr_text: 3, full_text: 4 };
async function read(file, fallback) { try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch (e) { if(e.code === 'ENOENT')return fallback;throw e; } }
async function immutable(file, value) {
 await fs.mkdir(path.dirname(file), {recursive:true});
 await fs.writeFile(file, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value,null,2)+'\n', {flag:'wx',mode:0o600});
}
function assert(ok, message) { if(!ok)throw Error(message); }

// Explicitly pinned upgrade modes share this exact-file baseline loader.
// Environment/in-memory continuity claims cannot substitute for its reviewed bytes.
async function pinnedBaseline(root, file, expectedHash) {
 assert(typeof file==='string'&&file.trim()&&typeof expectedHash==='string'&&/^[a-f0-9]{64}$/.test(expectedHash),'Guarded source upgrade requires explicit --legacy-source-baseline and --legacy-source-baseline-sha256');
 const absolute=path.resolve(root,file),relative=path.relative(root,absolute);
 assert(relative&&relative!=='..'&&!relative.startsWith(`..${path.sep}`)&&!path.isAbsolute(relative)&&!file.split(/[\\/]/).includes('..'),'Baseline path must be inside the repository without parent components');
 let current=root,last;
 for(const part of relative.split(path.sep)){
  current=path.join(current,part);last=await fs.lstat(current);
  assert(!last.isSymbolicLink()&&(current===absolute?last.isFile():last.isDirectory()),'Baseline path must be regular and cannot contain symlinks');
 }
 assert(last.size<=64*1024*1024,'Baseline exceeds byte bound');
 const handle=await fs.open(absolute,constants.O_RDONLY|constants.O_NOFOLLOW);let bytes,opened;
 try{opened=await handle.stat();assert(opened.isFile()&&opened.ino===last.ino&&opened.dev===last.dev,'Baseline changed before read');bytes=await handle.readFile();}finally{await handle.close();}
 const after=await fs.lstat(absolute);
 assert(!after.isSymbolicLink()&&after.ino===opened.ino&&after.dev===opened.dev&&after.size===bytes.length&&bytes.length<=64*1024*1024&&sha(bytes)===expectedHash,'Baseline SHA256 mismatch or changed during read');
 const baseline=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 assert(baseline?.schema_version===1&&baseline.purpose==='legacy_continuity_not_primary_verification'&&baseline.entries&&typeof baseline.entries==='object'&&!Array.isArray(baseline.entries),'Invalid legacy source continuity baseline');
 return baseline;
}

// This opt-in pilot excludes all historical assignments, not just live/recent
// ones. Read assignment envelopes and review filenames; never inspect judgments.
// Immutable old envelopes are cached, while every check discovers new packets.
function codingExclusionReader(root) {
 const runtime=path.join(root,'evidence/dual-review'),seen=new Set(),excluded=new Set();
 const entries=async directory=>{try{return await fs.readdir(directory,{withFileTypes:true});}catch(error){if(error.code==='ENOENT')return[];throw error;}};
 return async()=>{
  for(const dir of await entries(path.join(runtime,'packets'))){
   assert(dir.isDirectory(),'Unknown packet entry; cannot establish coding exclusions');
   if(seen.has(dir.name))continue;
   const folder=path.join(runtime,'packets',dir.name);
   const assignment=await read(path.join(folder,'assignment.json'))||(await read(path.join(folder,'packet.json')))?.assignment;
   assert(assignment&&Array.isArray(assignment.uuids)&&assignment.uuids.length&&assignment.uuids.every(id=>typeof id==='string'&&id),'Incomplete packet; cannot establish coding exclusions');
   assignment.uuids.forEach(id=>excluded.add(id));seen.add(dir.name);
  }
  for(const stage of ['A','B'])for(const file of await entries(path.join(runtime,'reviews',stage))){
   const match=file.name.match(/^(.+)-[a-f0-9]{16}\.json$/);
   assert(file.isFile()&&match,'Unknown review artifact; cannot establish coding exclusions');
   excluded.add(match[1]);
  }
  const lock=path.join(runtime,'executor.lock'),owner=await read(path.join(lock,'owner.json'));
  if(owner){
   assert(Array.isArray(owner.process_groups),'Unknown executor owner; cannot establish coding exclusions');
   for(const group of owner.process_groups.filter(group=>group.process_group_exited!==true))
    assert(typeof group.assignment_id==='string'&&seen.has(group.assignment_id),'Unbound executor group; cannot establish coding exclusions');
  }else{
   try{await fs.lstat(lock);throw Error('Incomplete executor owner; cannot establish coding exclusions');}catch(error){if(error.code!=='ENOENT')throw error;}
  }
  return excluded;
 };
}

// Only structured, actually observed cooldowns participate. Historical 429
// statuses without saved headers are retained as history, never reconstructed.
function ncbiCooldownReader(root) {
 const directory=path.join(root,'evidence/dual-review/sources'),seen=new Set();let latest=null;
 return async()=>{
  let entries;try{entries=await fs.readdir(directory,{withFileTypes:true});}catch(error){if(error.code==='ENOENT')return latest;throw error;}
  for(const file of entries){
   if(!file.name.endsWith('.json')||/-response-\d+\.json$/.test(file.name)||seen.has(file.name))continue;
   assert(file.isFile()&&!file.isSymbolicLink(),'Unknown source receipt while checking NCBI cooldown');
   const row=await read(path.join(directory,file.name));
   if(row&&Object.hasOwn(row,'rate_limit')){
    const rate=row.rate_limit;
    try{
     assert(rate&&rate.scope==='ncbi_eutils'&&typeof rate.observed_at==='string'&&typeof rate.defer_until==='string','Unknown cooldown scope or time');
     const expected=retryAfter429(rate.retry_after_raw,rate.observed_at,{defaultSeconds:rate.default_seconds});
     assert(Object.entries(expected).every(([key,value])=>rate[key]===value),'Cooldown fields differ from observed Retry-After');
     assert(Array.isArray(row.captures)&&row.captures.some(capture=>capture.http_status===429),'Cooldown lacks an observed HTTP 429 capture');
    }catch(error){throw Error(`Invalid persisted NCBI HTTP 429 cooldown: ${error.message}`);}
    if(!latest||Date.parse(rate.defer_until)>Date.parse(latest.defer_until))latest={...rate,receipt:path.relative(root,path.join(directory,file.name))};
   }
   seen.add(file.name);
  }
  return latest;
 };
}

export async function acquire({root=rootDefault, limit=5, execute=false, ids, provider='pubmed',
 fetchImpl=globalThis.fetch, collector, scheduleRequest, inventory, inspections, legacyBaseline, upgradeVerifiedAbstracts=false,upgradeAbstractsWithInspectedPdf=false,
 verifyLegacyFullTexts:verifyFullTexts=false,legacySourceBaseline,legacySourceBaselineSha256,now=()=>new Date().toISOString(),onCheckpoint}={}) {
 assert(typeof verifyFullTexts==='boolean','--verify-legacy-full-texts must be boolean');
 if(verifyFullTexts){
  assert(!upgradeVerifiedAbstracts&&!upgradeAbstractsWithInspectedPdf&&!collector&&!inventory&&!inspections&&legacyBaseline===undefined,'Legacy full-text proof cannot combine other collection modes or collector overrides');
  return verifyLegacyFullTexts({root,provider,verifyLegacyFullTexts:true,legacySourceBaseline,legacySourceBaselineSha256,limit,ids,execute,fetchImpl,scheduleRequest,now,onCheckpoint});
 }
 assert(Number.isInteger(limit)&&limit>0&&limit<=100,'--limit must be 1..100');
 assert(['pubmed','crossref','pmc','localpdf'].includes(provider),'--provider must be pubmed, crossref, pmc, or localpdf');
 assert(typeof upgradeVerifiedAbstracts==='boolean'&&(!upgradeVerifiedAbstracts||provider==='pmc'),'--upgrade-verified-abstracts requires --provider pmc');
 assert(typeof upgradeAbstractsWithInspectedPdf==='boolean'&&(!upgradeAbstractsWithInspectedPdf||provider==='localpdf'),'--upgrade-abstracts-with-inspected-pdf requires --provider localpdf');
 assert(!upgradeAbstractsWithInspectedPdf||(!upgradeVerifiedAbstracts&&!collector&&legacyBaseline===undefined),'Inspected PDF upgrade cannot combine other upgrade modes, collector overrides or an in-memory baseline');
 const guardedUpgrade=upgradeVerifiedAbstracts||upgradeAbstractsWithInspectedPdf;
 const suppliedBaselineOptions=legacySourceBaseline!==undefined||legacySourceBaselineSha256!==undefined;
 assert(!suppliedBaselineOptions||guardedUpgrade,'Explicit baseline path/hash requires an opt-in source upgrade mode');
 const pinUpgradeBaseline=upgradeAbstractsWithInspectedPdf||(upgradeVerifiedAbstracts&&suppliedBaselineOptions);
 assert(!pinUpgradeBaseline||legacyBaseline===undefined,'Explicit baseline path/hash cannot combine an in-memory baseline');
 collector ||= {pubmed:collectPubMedEvidence,crossref:collectCrossrefEvidence,pmc:collectPmcEvidence,localpdf:collectLocalPdfEvidence}[provider];
 root=path.resolve(root);
 if(pinUpgradeBaseline)legacyBaseline=await pinnedBaseline(root,legacySourceBaseline,legacySourceBaselineSha256);
 let localInventory,localInspections,inventoryBytes,inspectionBytes,inventoryFile,inspectionFile;
 if(provider==='localpdf'){
  assert(typeof inventory==='string'&&inventory.trim()&&typeof inspections==='string'&&inspections.trim(),'localpdf requires explicit --inventory and --inspections paths');
  inventoryFile=path.resolve(root,inventory);inspectionFile=path.resolve(root,inspections);
  inventoryBytes=await fs.readFile(inventoryFile);inspectionBytes=await fs.readFile(inspectionFile);
  localInventory=JSON.parse(inventoryBytes);localInspections=JSON.parse(inspectionBytes);
  assert(Array.isArray(localInventory.entries)&&Array.isArray(localInspections),'Invalid local PDF inventory or inspection array');
 }
 const indexPath=path.join(root,'evidence/index.json');
 const data=await read(path.join(root,'data.json'),[]), index=await read(indexPath,{}), known=await read(path.join(root,'evidence/ids.json'),{});
 assert(new Set(data.map(r=>r.id)).size===data.length,'Duplicate catalog UUID');
 const privateDir=path.join(root,'evidence/dual-review/sources');
 const requested=ids ? new Set(ids) : null;
 if(requested)assert([...requested].every(id=>data.some(r=>r.id===id)),'Unknown requested UUID');
 const lastAttempt=new Map(),primaryReceipts=new Map();
 let receipts=[];try{receipts=await fs.readdir(privateDir);}catch(e){if(e.code!=='ENOENT')throw e;}
 for(const name of receipts.filter(x=>x.endsWith('.json')&&!/-response-\d+\.json$/.test(x))){
  const r=await read(path.join(privateDir,name));
  if((r.provider||'pubmed')===provider&&r.uuid&&r.finished_at)lastAttempt.set(r.uuid,[lastAttempt.get(r.uuid)||'',r.finished_at].sort().at(-1));
  if(provider==='localpdf'&&r.provider==='pmc'&&r.uuid&&r.finished_at&&(!primaryReceipts.has(r.uuid)||r.finished_at>primaryReceipts.get(r.uuid).receipt.finished_at))primaryReceipts.set(r.uuid,{receipt:r,path:path.join(privateDir,name)});
 }
 if(legacyBaseline===undefined&&process.env.CATALOG_LEGACY_SOURCE_BASELINE){legacyBaseline=await read(path.resolve(root,process.env.CATALOG_LEGACY_SOURCE_BASELINE));assert(legacyBaseline!==undefined,'Configured legacy source continuity baseline missing');}
 if(legacyBaseline!==undefined&&legacyBaseline!==null)assert(legacyBaseline.schema_version===1&&legacyBaseline.purpose==='legacy_continuity_not_primary_verification'&&legacyBaseline.entries&&typeof legacyBaseline.entries==='object','Invalid legacy source continuity baseline');
 const holds=new Map();
 for(const article of data){if((!requested||requested.has(article.id))&&(rank[index[article.id]?.tier]??-1)>=2){const reason=await integrityHold({root,article,item:index[article.id],metadata:known[article.id]||{},legacyBaseline});if(reason)holds.set(article.id,reason);}}
 const codingExclusions=guardedUpgrade?codingExclusionReader(root):null;
 const reserved=guardedUpgrade?await codingExclusions():new Set();
 const candidates=data.filter(r=>!['duplicate','front-matter'].includes(r.excluded)&&(!requested||requested.has(r.id))&&
  (guardedUpgrade?index[r.id]?.tier==='verified_abstract'&&!holds.has(r.id)&&!reserved.has(r.id):((rank[index[r.id]?.tier]??-1)<2||holds.has(r.id))))
  .map(r=>({article:r,identity:requestedIdentity({...r,metadata:known[r.id]||{}})}))
  .filter(({article:r,identity:i})=>i.title&&(provider==='localpdf'?(i.doi||i.pmid||i.pmcid)&&localInventory.entries.some(entry=>entry.candidates?.some(candidate=>candidate.id===r.id)):provider==='pmc'?i.pmcid:provider==='crossref'?i.doi:(i.doi||i.pmid))&&!i.invalid_identifiers&&!i.conflicting_identifiers)
  .sort((a,b)=>(lastAttempt.get(a.article.id)||'').localeCompare(lastAttempt.get(b.article.id)||'')||a.article.id.localeCompare(b.article.id))
  .slice(0,limit);
 const plan={provider,execute,limit,...(guardedUpgrade?{mode:upgradeAbstractsWithInspectedPdf?'verified_abstract_to_inspected_pdf_body':'verified_abstract_to_full_text',coding_exclusion_policy:'any_historical_assignment_or_saved_review'}:{}),...(pinUpgradeBaseline?{legacy_source_baseline:{path:path.relative(root,path.resolve(root,legacySourceBaseline)),sha256:legacySourceBaselineSha256}}:{}),selected:candidates.map(({article:r,identity:i})=>({uuid:r.id,title:r.title,doi:i.doi,pmid:i.pmid,...(['pmc','localpdf'].includes(provider)?{pmcid:i.pmcid}:{}),current_tier:index[r.id]?.tier||((r.abstract||'').trim()?'stored_abstract':'title_only'),...(guardedUpgrade?{previous_index_hash:fingerprint(index[r.id]),requested_identity_hash:fingerprint(i),citation_hash:localCitationHash(r)}:{}),...(holds.has(r.id)?{source_integrity_hold:holds.get(r.id)}:{})})),max_requests:candidates.reduce((n,x)=>n+(provider==='localpdf'?0:(provider!=='pubmed'||x.identity.pmid?1:2)),0)};
 const readCooldown=['pubmed','pmc'].includes(provider)?ncbiCooldownReader(root):null;
 let runRateLimit=null,deferred=null,cooldownError=null;
 const activeCooldown=async()=>{
  // Once observed, even Retry-After: 0 stops this invocation permanently.
  if(runRateLimit)return runRateLimit;
  const prior=await readCooldown?.();
  if(!prior)return null;
  const checkedAt=Date.parse(now());assert(Number.isFinite(checkedAt),'Valid clock required to check persisted NCBI cooldown');
  return Date.parse(prior.defer_until)>checkedAt?prior:null;
 };
 const mayRequest=async()=>{
  let blocked;
  try{blocked=await activeCooldown();}catch(error){cooldownError=error;throw error;}
  if(blocked){deferred=blocked;throw Error('Active NCBI HTTP 429 cooldown; new request deferred');}
 };
 const initiallyDeferred=await activeCooldown();
 if(initiallyDeferred)return{...plan,selected:[],upgraded:0,results:[],deferred:initiallyDeferred};
 const upgradeHold=async(article,identity)=>{
  if(pinUpgradeBaseline)await pinnedBaseline(root,legacySourceBaseline,legacySourceBaselineSha256);
  if((await codingExclusions()).has(article.id))return'coding_assignment_or_review_exists';
  const freshData=await read(path.join(root,'data.json'),[]),freshKnown=await read(path.join(root,'evidence/ids.json'),{}),freshIndex=await read(indexPath,{}),fresh=freshData.find(row=>row.id===article.id);
  if(!fresh||['duplicate','front-matter'].includes(fresh.excluded)||localCitationHash(fresh)!==localCitationHash(article)||fingerprint(requestedIdentity({...fresh,metadata:freshKnown[article.id]||{}}))!==fingerprint(identity))return'catalog_identity_or_citation_changed';
  if(fingerprint(freshIndex[article.id]??null)!==fingerprint(index[article.id]))return'indexed_source_changed';
  const hold=await integrityHold({root,article:fresh,item:freshIndex[article.id],metadata:freshKnown[article.id]||{},legacyBaseline});
  return hold?`source_integrity_hold:${hold}`:null;
 };
 const selectSource=evidence=>evidence.sources?.filter(s=>(upgradeVerifiedAbstracts?s.evidence_basis==='full_text':provider==='localpdf'?['ocr_text','full_text'].includes(s.evidence_basis):(s.evidence_basis==='verified_abstract'||(provider==='pmc'&&s.evidence_basis==='full_text')))&&s.identity?.verified&&s.text?.trim()&&!s.truncated).sort((a,b)=>(rank[b.evidence_basis]??-1)-(rank[a.evidence_basis]??-1))[0];
 const localOptions=article=>({root,inventory:localInventory,inspections:localInspections,primaryReceipt:primaryReceipts.get(article.id)?.receipt,catalogRecord:article});
 if(!execute){
  if(provider==='localpdf'){
   const checked=[];
   for(const{article,identity}of candidates){
    if(upgradeAbstractsWithInspectedPdf)await onCheckpoint?.('before_collect',{uuid:article.id,execute:false});
    const beforeHold=upgradeAbstractsWithInspectedPdf?await upgradeHold(article,identity):null;
    const evidence=beforeHold?{evidence_basis:'unavailable',sources:[],gaps:[]}:await collector({...article,metadata:known[article.id]||{}},localOptions(article));
    if(upgradeAbstractsWithInspectedPdf)await onCheckpoint?.('after_collect',{uuid:article.id,execute:false});
    const hold=beforeHold||(upgradeAbstractsWithInspectedPdf?await upgradeHold(article,identity):null);
    checked.push({uuid:article.id,evidence_tier:evidence.evidence_basis,eligible:upgradeAbstractsWithInspectedPdf?Boolean(selectSource(evidence)&&!hold):['ocr_text','full_text'].includes(evidence.evidence_basis),gaps:[...(evidence.gaps||[]),...(hold?[hold]:[])]});
   }
   return{...plan,local_preflight:{eligible:checked.filter(row=>row.eligible).length,results:checked}};
  }
  return plan;
 }
 await fs.mkdir(privateDir,{recursive:true,mode:0o700});
 const lock=path.join(privateDir,'acquisition.lock');
 await fs.mkdir(lock); // Do not steal another process's live or interrupted lock.
 await fs.writeFile(path.join(lock,'owner.json'),JSON.stringify({pid:process.pid,started_at:now()}));
 let nextStart=0;
 const paced=async request=>{await mayRequest();if(scheduleRequest)await scheduleRequest(request);const wait=Math.max(0,nextStart-Date.now());if(wait)await new Promise(resolve=>setTimeout(resolve,wait));await mayRequest();nextStart=Date.now()+1000;};
 const results=[];
 try {
  // Selection happened before locking: another supported collector may have
  // finished a rate-limited attempt while this invocation was being prepared.
  const lockedDeferred=await activeCooldown();
  if(lockedDeferred)return{...plan,selected:[],upgraded:0,results:[],deferred:lockedDeferred};
  for(const {article,identity} of candidates){
   const runId=randomUUID(),captures=[];let rateLimit=null;
   if(upgradeAbstractsWithInspectedPdf)await onCheckpoint?.('before_collect',{uuid:article.id,execute:true});
   if(guardedUpgrade){
    const hold=await upgradeHold(article,identity);
    if(hold){const receipt={schema_version:1,provider,mode:plan.mode,...(pinUpgradeBaseline?{legacy_source_baseline:plan.legacy_source_baseline}:{}),uuid:article.id,attempt_id:runId,requested_identity:identity,finished_at:now(),promotion_prepared:false,promotion_hold:hold,network_requested:false};
     await immutable(path.join(privateDir,`${runId}.json`),receipt);results.push({uuid:article.id,upgraded:false,receipt:path.relative(root,path.join(privateDir,`${runId}.json`)),gaps:[hold]});continue;}
   }
   const wrappedFetch=async (...args)=>{
    await mayRequest();
    const response=await fetchImpl(...args);
    const cap={url:String(args[0]),status:response.status,chunks:[],bytes:0,complete:false};captures.push(cap);
    if(readCooldown&&response.status===429){
     rateLimit=retryAfter429(response.headers.get('retry-after'),now());
     runRateLimit={...rateLimit,receipt:path.relative(root,path.join(privateDir,`${runId}.json`))};deferred=runRateLimit;
    }
    const reader=response.body?.getReader();
    return {status:response.status,ok:response.ok,url:response.url,redirected:response.redirected,headers:response.headers,
     body:reader?{getReader:()=>({read:async()=>{const r=await reader.read();if(r.done)cap.complete=true;else{cap.bytes+=r.value.byteLength;if(cap.bytes<=4*1024*1024)cap.chunks.push(Buffer.from(r.value));}return r;},cancel:()=>reader.cancel()}),cancel:()=>reader.cancel()}:null};
   };
   let evidence,error;
   try{evidence=await collector({...article,metadata:known[article.id]||{}},provider==='localpdf'?localOptions(article):{fetchImpl:wrappedFetch,scheduleRequest:paced,maxRequests:2,timeoutMs:15000,maxResponseBytes:4*1024*1024});}
   catch(e){error=e.message;evidence={evidence_basis:'unavailable',sources:[],attempts:[],gaps:['collector_error']};}
   if(upgradeAbstractsWithInspectedPdf)await onCheckpoint?.('after_collect',{uuid:article.id,execute:true});
   const captured=[];
   for(let n=0;n<captures.length;n++){
    const c=captures[n],bytes=Buffer.concat(c.chunks),file=path.join(privateDir,`${runId}-response-${n+1}.${provider==='crossref'?'json':'xml'}`);
    await immutable(file,bytes);captured.push({url:c.url,http_status:c.status,path:path.relative(root,file),sha256:sha(bytes),observed_bytes:c.bytes,saved_bytes:bytes.length,complete:c.complete&&bytes.length===c.bytes});
   }
   const localArtifacts=[];
   if(provider==='localpdf'){
    const save=async(name,value,contentType)=>{const bytes=Buffer.isBuffer(value)?value:typeof value==='string'?Buffer.from(value):Buffer.from(JSON.stringify(value,null,2)+'\n'),file=path.join(privateDir,`${runId}-local-${name}`);await immutable(file,bytes);return{path:path.relative(root,file),sha256:sha(bytes),bytes:bytes.length,content_type:contentType};};
    localArtifacts.push({kind:'inventory',...await save('inventory.json',inventoryBytes,'application/json')},{kind:'inspections',...await save('inspections.json',inspectionBytes,'application/json')});
    for(let i=0;i<(evidence.attempts||[]).length;i++){
     const attempt=evidence.attempts[i],prefix=`attempt-${i+1}`;
     if(attempt.pdf_input)localArtifacts.push({kind:'pdf_hash_manifest',...await save(`${prefix}-pdf.json`,attempt.pdf_input,'application/json')});
     if(typeof attempt.publisher_metadata?.raw_xml==='string')localArtifacts.push({kind:'publisher_xmp',...await save(`${prefix}-xmp.xml`,attempt.publisher_metadata.raw_xml,'application/xml')});
     if(typeof attempt.extraction?.text==='string')localArtifacts.push({kind:'complete_original_text_layer',...await save(`${prefix}-text.txt`,attempt.extraction.text,'text/plain; charset=utf-8')});
     if(attempt.body_inspection)localArtifacts.push({kind:'body_inspection',...await save(`${prefix}-inspection.json`,attempt.body_inspection,'application/json')});
    }
    const primary=primaryReceipts.get(article.id);
    if(primary){const raw=await fs.readFile(primary.path);localArtifacts.push({kind:'primary_receipt_reference',...await save('primary-reference.json',{path:path.relative(root,primary.path),sha256:sha(raw),captures:primary.receipt.captures},'application/json')});}
   }
   const source=selectSource(evidence);
   let upgraded=false;
   const receipt={schema_version:1,provider,uuid:article.id,attempt_id:runId,requested_identity:identity,finished_at:now(),evidence,error:error||null,captures:captured,...(rateLimit?{rate_limit:rateLimit}:{}),...(guardedUpgrade?{mode:plan.mode}:{}),...(pinUpgradeBaseline?{legacy_source_baseline:plan.legacy_source_baseline}:{}),...(provider==='localpdf'?{local_artifacts:localArtifacts}:{}),promotion_prepared:false};
   if(guardedUpgrade){
    if(!source)receipt.promotion_hold=upgradeAbstractsWithInspectedPdf?'inspected_pdf_body_required':'full_text_required';
    else try{receipt.promotion_hold=await upgradeHold(article,identity);}
    catch(error){
     // A concurrent half-written packet or unreadable rolling state is unknown,
     // never permission to promote. Preserve the complete fetched attempt before
     // returning the hold, including the original evidence and raw captures.
     receipt.promotion_hold='upgrade_state_unknown';
     receipt.promotion_check_error=error.message||String(error);
    }
   }
   if(deferred)receipt.promotion_hold='http_429_deferred';
   if(cooldownError){receipt.promotion_hold='ncbi_cooldown_state_unknown';receipt.cooldown_check_error=cooldownError.message;}
   if(source&&!receipt.promotion_hold){
    {
     const freshData=await read(path.join(root,'data.json'),[]),freshKnown=await read(path.join(root,'evidence/ids.json'),{}),fresh=freshData.find(row=>row.id===article.id);
     if(!fresh||['duplicate','front-matter'].includes(fresh.excluded)||localCitationHash(fresh)!==localCitationHash(article)
       ||JSON.stringify(requestedIdentity({...fresh,metadata:freshKnown[article.id]||{}}))!==JSON.stringify(identity)){
      receipt.error='catalog_identity_or_citation_changed';await immutable(path.join(privateDir,`${runId}.json`),receipt);
      throw Error('Catalog identity or citation changed during source acquisition; original attempt preserved, obtain a fresh bound inspection');
     }
    }
    // Save old index entry and exact raw response before replacing the source pointer.
    let textPath=path.join(privateDir,`${article.id}-${sha(source.text)}.txt`);
    try{await immutable(textPath,source.text);}catch(e){if(e.code!=='EEXIST')throw e;if(sha(await fs.readFile(textPath))!==sha(source.text)){textPath=path.join(privateDir,`${article.id}-${sha(source.text)}-${runId}.txt`);await immutable(textPath,source.text);}}
    const beforeBytes=await fs.readFile(indexPath), current=JSON.parse(beforeBytes);
    const priorHold=(rank[current[article.id]?.tier]??-1)>=2?await integrityHold({root,article,item:current[article.id],metadata:known[article.id]||{},legacyBaseline}):null;
    if(guardedUpgrade?(current[article.id]?.tier==='verified_abstract'&&!priorHold&&fingerprint(current[article.id])===fingerprint(index[article.id])):((rank[current[article.id]?.tier]??-1)<2||priorHold)){
     const entry={tier:source.evidence_basis,source:provider,identity_hash:identityHash({...article,metadata:known[article.id]||{}}),identity:provider==='localpdf'?'publisher_doi+title+primary_ids+complete_pdf_inspection':provider==='pmc'?'pmcid+title+all_supplied_identifiers':provider==='crossref'?'doi+title':'doi/pmid+title',text:path.relative(root,textPath),sha256:sha(source.text),chars:source.text.length,at:now(),source_url:source.url,acquisition_receipt:path.relative(root,path.join(privateDir,`${runId}.json`)),...(provider==='localpdf'?{redistribution:{allowed:false,license:null},extraction_method:source.extraction_method}:{} )};
     receipt.previous_index_entry=current[article.id]||null;receipt.new_index_entry=entry;receipt.promotion_prepared=true;
     await immutable(path.join(privateDir,`${runId}.json`),receipt);
     current[article.id]=entry;
     const temporary=path.join(path.dirname(indexPath),`.index-${runId}.tmp`);
     await fs.writeFile(temporary,JSON.stringify(current,null,1)+'\n',{flag:'wx',mode:0o600});
     if(upgradeAbstractsWithInspectedPdf)await onCheckpoint?.('prepared',{uuid:article.id,execute:true});
     assert(sha(await fs.readFile(indexPath))===sha(beforeBytes),'Concurrent evidence index change; receipt preserved, rerun acquisition');
     const finalData=await read(path.join(root,'data.json'),[]),finalKnown=await read(path.join(root,'evidence/ids.json'),{}),finalArticle=finalData.find(row=>row.id===article.id);
     assert(finalArticle&&!['duplicate','front-matter'].includes(finalArticle.excluded)&&localCitationHash(finalArticle)===localCitationHash(article)&&JSON.stringify(requestedIdentity({...finalArticle,metadata:finalKnown[article.id]||{}}))===JSON.stringify(identity),'Catalog identity or citation changed before source promotion; prepared receipt retained without index mutation');
     if(guardedUpgrade){
      const hold=await upgradeHold(article,identity);assert(!hold,`${upgradeAbstractsWithInspectedPdf?'Inspected PDF':'Full-text'} upgrade held before promotion: ${hold}; prepared receipt retained without index mutation`);
      assert(sha(await fs.readFile(indexPath))===sha(beforeBytes),'Concurrent evidence index change before full-text promotion; prepared receipt retained without index mutation');
     }
     await fs.rename(temporary,indexPath);upgraded=true;
    }
   }
   if(!receipt.promotion_prepared)await immutable(path.join(privateDir,`${runId}.json`),receipt);
   results.push({uuid:article.id,upgraded,receipt:path.relative(root,path.join(privateDir,`${runId}.json`)),gaps:[...(evidence.gaps||[]),...(receipt.promotion_hold?[receipt.promotion_hold]:[])]});
   if(cooldownError)throw Error(`${cooldownError.message}; original attempt preserved, stopping before another request`);
   if(deferred)break; // The original rate-limited attempt is durable before stop.
  }
 } finally {await fs.unlink(path.join(lock,'owner.json'));await fs.rmdir(lock);}
 return {...plan,upgraded:results.filter(r=>r.upgraded).length,results,...(deferred?{deferred}:{})};
}

// Explicit capture-only dispatch. Publisher HTML is never passed to evidence
// acquisition/promotion, and pilot flags cannot silently affect ordinary modes.
export function publisherPilotOptions(values){
 const pilot=values.provider==='publisher-pilot',manifest=values['publisher-pilot-manifest'],manifestSha256=values['publisher-pilot-manifest-sha256'];
 if(!pilot){assert(manifest===undefined&&manifestSha256===undefined,'Publisher pilot flags require --provider publisher-pilot');return null;}
 assert(typeof manifest==='string'&&manifest.trim()&&typeof manifestSha256==='string'&&/^[a-f0-9]{64}$/.test(manifestSha256),'Publisher pilot requires explicit manifest path and SHA256');
 assert(Number(values.batches??1)===1,'Publisher pilot allows exactly one batch, no automatic continuation');
 assert(Number.isInteger(Number(values.limit??3))&&Number(values.limit??3)>=1&&Number(values.limit??3)<=3,'Publisher pilot --limit must be1..3');
 for(const flag of ['inventory','inspections','legacy-source-baseline','legacy-source-baseline-sha256'])assert(values[flag]===undefined,'Publisher capture cannot use evidence-upgrade or legacy-baseline flags');
 for(const flag of ['upgrade-verified-abstracts','upgrade-abstracts-with-inspected-pdf','verify-legacy-full-texts'])assert(values[flag]===undefined||values[flag]===false,'Publisher capture cannot use evidence-upgrade or legacy-baseline flags');
 assert(values.execute===undefined||typeof values.execute==='boolean','Publisher execute must be boolean');
 return{root:values.root,manifest,manifestSha256,ids:values.ids?.split(','),limit:Number(values.limit??3),execute:values.execute??false};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const {values}=parseArgs({options:{root:{type:'string'},limit:{type:'string'},batches:{type:'string',default:'1'},execute:{type:'boolean',default:false},ids:{type:'string'},provider:{type:'string',default:'pubmed'},inventory:{type:'string'},inspections:{type:'string'},'upgrade-verified-abstracts':{type:'boolean',default:false},'upgrade-abstracts-with-inspected-pdf':{type:'boolean',default:false},'verify-legacy-full-texts':{type:'boolean',default:false},'legacy-source-baseline':{type:'string'},'legacy-source-baseline-sha256':{type:'string'},'publisher-pilot-manifest':{type:'string'},'publisher-pilot-manifest-sha256':{type:'string'}}});
 (async()=>{
  const pilot=publisherPilotOptions(values);
  if(pilot){const{publisherPilot}=await import('./publisher-pilot.mjs');console.log(JSON.stringify(await publisherPilot(pilot)));return;}
  const batches=Number(values.batches);
  assert(Number.isInteger(batches)&&batches>0&&batches<=100,'--batches must be 1..100');
  for(let batch=0;batch<batches;batch++){
   const result=await acquire({root:values.root,limit:Number(values.limit??5),execute:values.execute,ids:values.ids?.split(','),provider:values.provider,inventory:values.inventory,inspections:values.inspections,upgradeVerifiedAbstracts:values['upgrade-verified-abstracts'],upgradeAbstractsWithInspectedPdf:values['upgrade-abstracts-with-inspected-pdf'],verifyLegacyFullTexts:values['verify-legacy-full-texts'],legacySourceBaseline:values['legacy-source-baseline'],legacySourceBaselineSha256:values['legacy-source-baseline-sha256']});
   console.log(JSON.stringify(batches===1?result:{batch:batch+1,selected:result.selected.length,upgraded:result.upgraded||0,...(result.deferred?{deferred:result.deferred}:{})}));
   if(result.deferred)break;
   if(!values.execute||!result.selected.length)break;
   const networkFailures=result.results.filter(r=>r.gaps.some(g=>/network_error|timeout/.test(g))).length;
   if(networkFailures>result.selected.length/2)throw Error('Source service/network failures dominate; receipts preserved, stopping before another batch');
  }
 })().catch(error=>{console.error(error.message);process.exitCode=1;});
}
