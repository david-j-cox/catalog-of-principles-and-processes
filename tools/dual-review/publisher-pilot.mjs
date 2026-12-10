// Capture-only publisher feasibility. No source parser, source admission or IDs.
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {requestedIdentity} from '../corpus/pubmed.mjs';
import {fingerprint} from './source-integrity.mjs';
import {localCitationHash} from './local-pdf.mjs';

const defaultRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const assert=(ok,message)=>{if(!ok)throw Error(message);};
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const key=value=>typeof value==='string'?value.normalize('NFKC').replace(/\s+/gu,' ').trim().toLowerCase():'';
const json=value=>JSON.stringify(value,null,2)+'\n';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const operation='primary_publisher_capture_only';
const pilots=Object.freeze({
 '0e499cf4-95fd-45da-a45e-71c5c6f4e6c5':{host:'doi.apa.org',prefix:'10.1037',path:/^\/doi\/10\.1037\/[^?#]+$/u},
 '813c0716-d8cf-4a0c-b6be-796f9dbde9e0':{host:'linkinghub.elsevier.com',prefix:'10.1016',path:/^\/retrieve\/pii\/[A-Za-z0-9]+$/u},
 '92298e25-e619-41cb-bf8d-3ff9b4c2b6e0':{host:'onlinelibrary.wiley.com',prefix:'10.1901',path:/^\/doi\/10\.1901\/[^?#]+$/u}
});

function parseJson(bytes){
 const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes),stack=[];
 // Refuse JSON's last-key-wins ambiguity, including in identifier metadata.
 for(let i=0;i<text.length;i++){
  const ch=text[i];
  if(ch==='{'||ch==='['){stack.push(ch==='{'?new Set():null);assert(stack.length<=64,'JSON nesting exceeds bound');}
  else if(ch==='}'||ch===']')stack.pop();
  else if(ch==='"'){
   const start=i++;
   for(;i<text.length;i++){if(text[i]==='\\')i++;else if(text[i]==='"')break;}
   let next=i+1;while(next<text.length&&/\s/u.test(text[next]))next++;
   if(text[next]===':'){const k=JSON.parse(text.slice(start,i+1)),keys=stack.at(-1);assert(keys&&!keys.has(k),'Duplicate or malformed JSON key');keys.add(k);}
  }
 }
 return JSON.parse(text);
}
function relative(root,file){
 assert(typeof file==='string'&&file.trim()&&!file.split(/[\\/]/).includes('..'),'Explicit local path without parent components required');
 const absolute=path.resolve(root,file),name=path.relative(root,absolute);
 assert(name&&name!=='..'&&!name.startsWith(`..${path.sep}`)&&!path.isAbsolute(name),'Artifact path outside repository');
 return{absolute,relative:name};
}
async function checkPath(root,file,directory=false){
 const p=relative(root,file);let current=root,stat;
 const parts=p.relative.split(path.sep);
 for(const [i,part]of parts.entries()){
  current=path.join(current,part);stat=await fs.lstat(current);
  assert(!stat.isSymbolicLink()&&(i<parts.length-1||directory?stat.isDirectory():stat.isFile()),'Symlink or nonregular artifact refused');
 }
 assert(await fs.realpath(p.absolute)===p.absolute,'Artifact path changed');return{...p,stat};
}
async function secureRead(root,file,expected,max=64*1024*1024){
 if(expected!==undefined)assert(hex(expected),'Explicit SHA256 required');
 const before=await checkPath(root,file);assert(before.stat.size<=max,'Local artifact exceeds byte bound');
 const handle=await fs.open(before.absolute,constants.O_RDONLY|constants.O_NOFOLLOW);let bytes,opened;
 try{opened=await handle.stat();assert(opened.isFile()&&opened.ino===before.stat.ino&&opened.dev===before.stat.dev,'Artifact changed before read');bytes=await handle.readFile();}finally{await handle.close();}
 const after=await checkPath(root,file);
 assert(after.stat.ino===opened.ino&&after.stat.dev===opened.dev&&after.stat.size===bytes.length&&bytes.length<=max,'Artifact changed during read');
 if(expected!==undefined)assert(sha(bytes)===expected,'Artifact SHA256 mismatch');return bytes;
}
async function optionalJson(root,file){try{return parseJson(await secureRead(root,file));}catch(error){if(error.code==='ENOENT')return null;throw error;}}
async function entries(root,file){try{await checkPath(root,file,true);return fs.readdir(path.join(root,file),{withFileTypes:true});}catch(error){if(error.code==='ENOENT')return[];throw error;}}
async function ensureDirectory(root,file,{privateMode=false}={}){
 let current='';for(const part of file.split('/')){
  current=current?`${current}/${part}`:part;
  try{await fs.mkdir(path.join(root,current),{mode:0o700});}catch(error){if(error.code!=='EEXIST')throw error;}
  const p=await checkPath(root,current,true);
  if(privateMode&&current===file)assert((p.stat.mode&0o077)===0,'Existing pilot directory is not private');
 }
}
async function immutable(root,file,value){
 await checkPath(root,path.dirname(file),true);
 await fs.writeFile(path.join(root,file),Buffer.isBuffer(value)?value:typeof value==='string'?value:json(value),{flag:'wx',mode:0o600});
}
function reservationReader(root){
 return async()=>{
  const excluded=new Set(),seen=new Set();
  for(const d of await entries(root,'evidence/dual-review/packets')){
   assert(d.isDirectory()&&!d.isSymbolicLink(),'Unknown coding packet');
   const base=`evidence/dual-review/packets/${d.name}`,a=await optionalJson(root,`${base}/assignment.json`)??(await optionalJson(root,`${base}/packet.json`))?.assignment;
   assert(a&&Array.isArray(a.uuids)&&a.uuids.length&&a.uuids.every(id=>typeof id==='string'&&id),'Incomplete coding assignment');
   a.uuids.forEach(id=>excluded.add(id));seen.add(d.name);
  }
  for(const pass of ['A','B'])for(const f of await entries(root,`evidence/dual-review/reviews/${pass}`)){
   const match=f.name.match(/^(.+)-[a-f0-9]{16}\.json$/);assert(f.isFile()&&!f.isSymbolicLink()&&match,'Unknown coding review artifact');excluded.add(match[1]);
  }
  const lock='evidence/dual-review/executor.lock',owner=await optionalJson(root,`${lock}/owner.json`);
  if(owner){assert(Array.isArray(owner.process_groups),'Unknown coding owner');for(const group of owner.process_groups.filter(g=>g.process_group_exited!==true))assert(seen.has(group.assignment_id),'Unbound coding owner group');}
  else{try{await checkPath(root,lock,true);throw Error('Incomplete coding owner');}catch(error){if(error.code!=='ENOENT')throw error;}}
  return excluded;
 };
}
async function priorAttempts(root){
 const found=new Set();
 for(const d of await entries(root,'evidence/dual-review/publisher-pilots')){
  assert(d.isDirectory()&&!d.isSymbolicLink()&&/^[a-f0-9-]{36}$/u.test(d.name),'Unknown publisher pilot entry');
  const base=`evidence/dual-review/publisher-pilots/${d.name}`,files=await entries(root,base),names=new Set(files.map(f=>f.name));
  assert(names.has('run.json')&&names.has('manifest.json'),'Incomplete publisher run history');
  const run=parseJson(await secureRead(root,`${base}/run.json`));
  assert(run.operation===operation&&run.run_id===d.name&&run.execute===true&&Array.isArray(run.selected)&&run.selected.length<=3&&hex(run.manifest?.sha256),'Unknown publisher run history');
  await secureRead(root,`${base}/manifest.json`,run.manifest.sha256);
  if(names.has('completion.json')){const completion=parseJson(await secureRead(root,`${base}/completion.json`));assert(completion.operation===operation&&completion.run_id===d.name,'Unknown publisher completion');}
  for(const f of files){
   assert(f.isFile()&&!f.isSymbolicLink(),'Unknown publisher pilot artifact');
   if(['run.json','completion.json','manifest.json'].includes(f.name))continue;
   const match=f.name.match(/^([a-f0-9-]{36})(\.intent\.json|\.json|-response\.bin)$/u),id=match?.[1];
   assert(match&&Object.hasOwn(pilots,id)&&run.selected.some(r=>r.uuid===id),'Unknown publisher artifact filename');
   if(match[2]==='-response.bin'){assert(names.has(`${id}.json`)&&names.has(`${id}.intent.json`),'Unpaired publisher raw history');continue;}
   const row=parseJson(await secureRead(root,`${base}/${f.name}`));
   assert(row.operation===operation&&row.run_id===d.name&&row.uuid===id,'Unknown publisher attempt identity');
   if(match[2]==='.intent.json'){
    assert(row.kind==='request_intent'&&row.may_have_been_sent===true&&typeof row.reserved_at==='string'&&row.binding?.uuid===id&&row.exact_url===row.binding.url&&row.exact_url===run.selected.find(r=>r.uuid===id).url,'Unknown publisher request intent');
    found.add(id); // A crash after intent can never silently authorize a repeat.
   }else{
    assert(row.kind==='target_attempt','Unknown publisher attempt history');
    if(row.request_started_at||row.intent){
     assert(names.has(`${id}.intent.json`)&&row.intent?.path===`${base}/${id}.intent.json`&&hex(row.intent.sha256),'Missing publisher intent binding');
     await secureRead(root,row.intent.path,row.intent.sha256);found.add(id);
    }
    if(row.request_started_at){assert(object(row.raw)&&row.raw.path===`${base}/${id}-response.bin`&&names.has(`${id}-response.bin`),'Missing publisher response history');const raw=await secureRead(root,row.raw.path,row.raw.sha256,Number.MAX_SAFE_INTEGER);assert(raw.length===row.raw.saved_bytes&&raw.length===row.raw.observed_bytes,'Publisher response history mismatch');}
    else assert(!row.raw&&!names.has(`${id}-response.bin`),'Unpaired publisher response history');
   }
  }
 }
 return found;
}
function challenge(text){
 // One forward scan: never search across repeated opening tags with a regex.
 // Unknown overlong structures are conservative holds, not access approval.
 const access=/(?:log\s*in|sign\s*in|authentication required|access denied|purchase required|subscription required)/iu;
 let cursor=0,heading=null,headingText='';
 while(cursor<text.length){
  const start=text.indexOf('<',cursor),endText=start<0?text.length:start;
  if(heading){
   if(headingText.length+endText-cursor>4096)return'unrecognized_html_access_structure';
   headingText+=text.slice(cursor,endText);
   if(access.test(headingText))return'login_or_paywall_challenge';
  }
  if(start<0)break;
  const end=text.indexOf('>',start+1);
  if(end<0||end-start>4096)return'unrecognized_html_access_structure';
  const tag=text.slice(start+1,end),match=tag.match(/^\s*(\/?)\s*([a-z][a-z0-9]*)\b/iu);
  if(match){
   const closing=!!match[1],name=match[2].toLowerCase();
   if(name==='input'&&!closing&&/\btype\s*=\s*(?:"password"|'password'|password(?=\s|\/|$))/iu.test(tag))return'login_or_paywall_challenge';
   if(name==='title'||/^h[1-6]$/u.test(name)){
    if(!closing){heading=name;headingText='';}
    else if(heading===name){heading=null;headingText='';}
   }
  }
  cursor=end+1;
 }
 if(/captcha|verify you are human|robot check|checking your browser|challenge-platform|cf-chl-|access to this page has been denied/iu.test(text))return'captcha_or_access_challenge';
 if(/(?:log\s*in|sign\s*in)\s+(?:to|before)\s+(?:access|view|continue|read)|(?:must|please|need to)\s+(?:log\s*in|sign\s*in)\s+(?:to|before)\s+(?:access|view|continue)|requires? (?:a )?(?:subscription|payment)|(?:purchase|subscribe)(?: access)? to (?:view|read|access)/iu.test(text))return'login_or_paywall_challenge';
 return null;
}
class CaptureError extends Error{constructor(code,message=code){super(message);this.code=code;}}
async function capture(url,{fetchImpl,timeoutMs,maxResponseBytes,now,onHeaders}){
 const controller=new AbortController(),chunks=[],info={requested_url:url,request_started_at:now(),request_policy:{method:'GET',credentials:'omit',redirect:'manual',custom_headers:false},http_status:null,response_url:null,redirected:null,response_headers_observed:null,set_cookie_headers_observed:null,headers_representation:'Fetch Headers values, not raw wire capitalization/order.',body_bytes_representation:'Fetch-exposed body bytes; may be decompressed rather than original wire bytes.',response_observed_at:null,observed_bytes:0,saved_bytes:0,stream_end_observed:false,complete:false,utf8_valid:null,content_type:null,location:null,retry_after_raw:null,retry_after_missing_unknown:null,error:null,outcome:null,stop_run:false};
 let response,reader,timer,sealed=false,timedOut=false,settled=false;
 const alive=()=>{if(sealed||controller.signal.aborted)throw new CaptureError('request_aborted');};
 const request=(async()=>{
  response=await fetchImpl(url,{method:'GET',credentials:'omit',redirect:'manual',signal:controller.signal});
  if(sealed||controller.signal.aborted){void response.body?.cancel().catch(()=>{});alive();}
  info.http_status=response.status;info.response_url=response.url||null;info.redirected=response.redirected===true;info.response_headers_observed=[...response.headers.entries()];info.set_cookie_headers_observed=typeof response.headers.getSetCookie==='function'?response.headers.getSetCookie():null;info.response_observed_at=now();info.content_type=response.headers.get('content-type');info.location=response.headers.get('location');
  if(response.status===429){info.retry_after_raw=response.headers.get('retry-after');info.retry_after_missing_unknown=info.retry_after_raw===null;}
  await onHeaders?.();alive();
  if(response.redirected||(response.url&&response.url!==url))throw new CaptureError('redirect_policy_violation');
  const declared=response.headers.get('content-length');info.declared_content_length=declared;
  if(declared!==null&&/^\d+$/u.test(declared)&&Number(declared)>maxResponseBytes)throw new CaptureError('response_too_large_from_headers');
  if(response.body===null)info.stream_end_observed=true; // Fetch null body is an observed empty body, unlike an unread/malformed stream.
  else{
   if(!response.body?.getReader)throw new CaptureError('unreadable_body');reader=response.body.getReader();
   while(true){const part=await reader.read();alive();if(part.done){info.stream_end_observed=true;break;}info.observed_bytes+=part.value.byteLength;chunks.push(Buffer.from(part.value));if(info.observed_bytes>maxResponseBytes)throw new CaptureError('response_too_large');}
  }
  if(declared!==null&&!response.headers.get('content-encoding')&&(!/^\d+$/u.test(declared)||Number(declared)!==info.observed_bytes))throw new CaptureError('truncated_or_invalid_content_length');
  info.complete=true;
  if(response.status>=300&&response.status<400){info.outcome='redirect_hold_not_followed';return;}
  if([401,403,429].includes(response.status)){info.outcome=`http_${response.status}_stop`;info.stop_run=true;return;}
  if(response.status<200||response.status>=300)throw new CaptureError('http_error');
  if(!info.observed_bytes)throw new CaptureError('empty_body');
  let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));info.utf8_valid=true;}catch{info.utf8_valid=false;throw new CaptureError('invalid_utf8');}
  if(!/^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/iu.test(info.content_type||''))throw new CaptureError('not_html_content_type');
  const wall=challenge(text);if(wall){info.outcome=wall;info.stop_run=true;return;}
  info.outcome='captured_html_unreviewed';
 })().then(value=>{settled=true;return value;},error=>{settled=true;throw error;});
 const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{timedOut=true;controller.abort();reject(new CaptureError('timeout'));},timeoutMs);});
 try{await Promise.race([request,timeout]);}
 catch(error){info.error={code:timedOut?'timeout':error.code||'transport_error',name:error.name||'Error',message:error.message||String(error)};info.outcome=info.error.code;info.stop_run=true;}
 finally{
  sealed=true;clearTimeout(timer);controller.abort();
  let cancelSettled=true;const body=reader||response?.body;
  if(body){cancelSettled=false;try{const cancellation=body.cancel();await Promise.race([Promise.resolve(cancellation).then(()=>{cancelSettled=true;},()=>{cancelSettled=true;}),wait(100)]);}catch{cancelSettled=true;}}
  await Promise.race([request.then(()=>{},()=>{}),wait(100)]);
  info.request_quiescent=settled&&cancelSettled;info.abort_signaled=true;
 }
 const bytes=Buffer.concat(chunks);info.saved_bytes=bytes.length;info.raw_sha256=sha(bytes);info.finished_at=now();
 // A boundary chunk may exceed the admissible4MiB response limit: retain every
 // actually observed byte, flag failure, and never call the result successful.
 info.response_limit_bytes=maxResponseBytes;return{info,bytes};
}

export async function publisherPilot({root=defaultRoot,manifest,manifestSha256,ids,limit=3,execute=false,fetchImpl=globalThis.fetch,scheduleRequest,now=()=>new Date().toISOString(),timeoutMs=15000,maxResponseBytes=4*1024*1024,onCheckpoint}={}){
 assert(Number.isInteger(limit)&&limit>=1&&limit<=3,'--limit must be1..3');assert(typeof execute==='boolean','execute must be boolean');assert(hex(manifestSha256),'Explicit manifest SHA256 required');assert(Number.isInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=15000&&Number.isInteger(maxResponseBytes)&&maxResponseBytes>0&&maxResponseBytes<=4*1024*1024,'Capture bounds exceed15s/4MiB');
 root=await fs.realpath(path.resolve(root));manifest=relative(root,manifest).relative;const manifestBytes=await secureRead(root,manifest,manifestSha256),envelope=parseJson(manifestBytes);
 assert(Array.isArray(envelope.proposed_leads)&&envelope.proposed_leads.length<=1000,'Explicit proposed_leads manifest required');
 assert(envelope.proposed_leads.every(r=>object(r)&&typeof r.uuid==='string')&&new Set(envelope.proposed_leads.map(r=>r.uuid)).size===envelope.proposed_leads.length,'Duplicate or malformed manifest UUIDs');
 const requested=ids===undefined?Object.keys(pilots):ids;
 assert(Array.isArray(requested)&&requested.length>0&&requested.length<=3&&new Set(requested).size===requested.length&&requested.every(id=>Object.hasOwn(pilots,id)),'Only the three parent-selected pilot UUIDs are allowed');
 const selected=requested.slice(0,limit).map(id=>{const row=envelope.proposed_leads.find(r=>r.uuid===id);assert(row,'Selected UUID missing from manifest');return row;});
 const excluded=reservationReader(root),runId=randomUUID(),base=`evidence/dual-review/publisher-pilots/${runId}`,lock='evidence/dual-review/sources/acquisition.lock';
 const summary={schema_version:1,operation,execute,manifest:{path:manifest,sha256:manifestSha256},run_id:runId,limit,selected:[],results:[],network_requests:0,scientific_evidence_credit:false,source_or_index_or_ID_writes:false};
 const guard=async row=>{
  await secureRead(root,manifest,manifestSha256);
  const [data,known,index]=await Promise.all(['data.json','evidence/ids.json','evidence/index.json'].map(async p=>parseJson(await secureRead(root,p))));
  assert(Array.isArray(data)&&new Set(data.map(a=>a.id)).size===data.length&&object(known)&&object(index),'Unknown current catalog state');
  const article=data.find(a=>a.id===row.uuid),item=index[row.uuid];assert(article&&!['duplicate','front-matter'].includes(article.excluded),'Target no longer canonical');
  assert(localCitationHash(article)===row.citation_hash&&localCitationHash(row.citation)===row.citation_hash,'Current or manifest citation changed');
  const identity=requestedIdentity({...article,metadata:known[row.uuid]||{}});assert(!identity.invalid_identifiers&&!identity.conflicting_identifiers&&fingerprint(identity)===fingerprint(row.requested_identity),'Current supplied identity changed');
  assert(item&&fingerprint(item)===row.index_hash&&item.text===row.current_source_path&&item.sha256===row.current_source_sha256,'Current source/index binding changed');await secureRead(root,item.text,item.sha256);
  assert(!(await excluded()).has(row.uuid),'Target ever assigned or reviewed');
  const receiptRef=row.Crossref_receipt,captureRef=row.Crossref_capture;assert(object(receiptRef)&&hex(receiptRef.sha256)&&object(captureRef)&&hex(captureRef.sha256),'Original Crossref proof required');
  assert(/^evidence\/dual-review\/sources\/[a-f0-9-]{36}\.json$/u.test(receiptRef.path)&&/^evidence\/dual-review\/sources\/[a-f0-9-]{36}-response-[1-9]\d*\.json$/u.test(captureRef.path),'Unexpected Crossref artifact path');
  const original=parseJson(await secureRead(root,receiptRef.path,receiptRef.sha256));assert(original.schema_version===1&&original.provider==='crossref'&&original.uuid===row.uuid&&fingerprint(original.requested_identity)===fingerprint(identity),'Original Crossref receipt identity mismatch');
  assert(Array.isArray(original.captures)&&original.captures.some(c=>fingerprint(c)===fingerprint(captureRef))&&captureRef.complete===true&&captureRef.http_status===200,'Original complete Crossref capture mismatch');
  const bytes=await secureRead(root,captureRef.path,captureRef.sha256,4*1024*1024);assert(bytes.length===captureRef.saved_bytes&&bytes.length===captureRef.observed_bytes,'Original capture length mismatch');
  const response=parseJson(bytes),record=response.message;assert(response.status==='ok'&&response['message-type']==='work'&&object(record),'Original Crossref singleton shape mismatch');
  assert(Array.isArray(record.title)&&record.title.length===1&&key(record.title[0])===key(article.title)&&requestedIdentity({doi:record.DOI,title:record.title[0]}).doi===identity.doi,'Original Crossref DOI/title mismatch');
  const url=record.resource?.primary?.URL;assert(typeof url==='string'&&url===row.observed_landing_lead?.url,'URL not the exact observed resource.primary.URL');
  const parsed=new URL(url),policy=pilots[row.uuid];assert(parsed.protocol==='https:'&&parsed.hostname===policy.host&&!parsed.username&&!parsed.password&&!parsed.port&&!parsed.hash&&!parsed.search&&parsed.href===url&&policy.path.test(parsed.pathname)&&identity.doi?.startsWith(policy.prefix+'/'),'Publisher host/path/scheme is outside approved target');
  const originalAttempt=original.evidence?.attempts?.[0];
  assert(original.attempt_id===path.basename(receiptRef.path,'.json')&&captureRef.path.startsWith(`evidence/dual-review/sources/${original.attempt_id}-response-`)
   &&original.evidence.attempts.length===1&&originalAttempt?.route==='crossref_doi_singleton'&&originalAttempt.url===captureRef.url&&originalAttempt.http_status===200&&originalAttempt.content_hash===captureRef.sha256&&originalAttempt.observed_content_hash===captureRef.sha256&&originalAttempt.bytes===bytes.length,'Original Crossref request/capture provenance mismatch');
  const ledger=new TextDecoder('utf-8',{fatal:true}).decode(await secureRead(root,'evidence/attempts.jsonl'));
  for(const line of ledger.split('\n').filter(line=>line.trim())){
   const previous=parseJson(Buffer.from(line));if(previous.uuid!==row.uuid)continue;
   assert(!/403|401|captcha|login|paywall|forbidden|redirect|mismatch|conflict/iu.test(String(previous.status||'')),'Prior access/identity block forbids blind publisher retry');
   if(typeof previous.target==='string')try{const target=new URL(previous.target);assert(previous.target!==url&&target.hostname!==policy.host,'Publisher target/host already requested in historical ledger');}catch(error){if(error.message.includes('already requested'))throw error;}
  }
  return{uuid:row.uuid,url,host:policy.host,citation:row.citation,citation_hash:row.citation_hash,requested_identity:identity,index_entry:item,index_hash:row.index_hash,source_sha256:item.sha256,Crossref_receipt:receiptRef,Crossref_capture:captureRef};
 };
 for(const row of selected)summary.selected.push(await guard(row));assert(new Set(summary.selected.map(r=>r.host)).size===summary.selected.length,'At most one target per initial host');
 await onCheckpoint?.('selected',{selected:summary.selected,execute});
 if(!execute)return summary;
 let owned=false,lockStat,ownerBytes,quiescent=true,nextStart=0;
 try{
  await ensureDirectory(root,'evidence/dual-review/sources');await fs.mkdir(path.join(root,lock),{mode:0o700});owned=true;lockStat=await fs.lstat(path.join(root,lock));
  ownerBytes=Buffer.from(json({pid:process.pid,run_id:runId,operation,started_at:now()}));await immutable(root,`${lock}/owner.json`,ownerBytes);
  await ensureDirectory(root,'evidence/dual-review/publisher-pilots',{privateMode:true});await ensureDirectory(root,base,{privateMode:true});await immutable(root,`${base}/manifest.json`,manifestBytes);
  await immutable(root,`${base}/run.json`,{...summary,started_at:now(),owner_pid:process.pid,tool_sha256:sha(await fs.readFile(fileURLToPath(import.meta.url)))});
  await onCheckpoint?.('locked',{run_id:runId});
  const prior=await priorAttempts(root);
  for(const row of selected){
   const receiptPath=`${base}/${row.uuid}.json`,attempt={schema_version:1,kind:'target_attempt',operation,run_id:runId,uuid:row.uuid,manifest:summary.manifest,scientific_evidence_credit:false,source_or_index_or_ID_writes:false,request_started_at:null};
   let result;
   try{
    assert(!prior.has(row.uuid),'Prior publisher attempt exists; no automatic retry');await guard(row);
    if(scheduleRequest)await scheduleRequest({uuid:row.uuid,url:summary.selected.find(r=>r.uuid===row.uuid).url});
    const delay=Math.max(0,nextStart-performance.now());if(delay)await wait(delay);
    attempt.binding=await guard(row);await onCheckpoint?.('before_request',{uuid:row.uuid});attempt.binding=await guard(row);
    const intentPath=`${base}/${row.uuid}.intent.json`,intentBytes=Buffer.from(json({schema_version:1,kind:'request_intent',operation,run_id:runId,uuid:row.uuid,reserved_at:now(),may_have_been_sent:true,statement:'Durable reservation before fetch; does not prove a request was sent.',exact_url:attempt.binding.url,binding:attempt.binding}));
    await immutable(root,intentPath,intentBytes);attempt.intent={path:intentPath,sha256:sha(intentBytes)};await onCheckpoint?.('intent_saved',{uuid:row.uuid});await guard(row);
    nextStart=performance.now()+1000;summary.network_requests++;result=await capture(attempt.binding.url,{fetchImpl,timeoutMs,maxResponseBytes,now,onHeaders:()=>onCheckpoint?.('response_headers',{uuid:row.uuid})});
    Object.assign(attempt,result.info);quiescent&&=result.info.request_quiescent;
    await immutable(root,`${base}/${row.uuid}-response.bin`,result.bytes);attempt.raw={path:`${base}/${row.uuid}-response.bin`,sha256:sha(result.bytes),saved_bytes:result.bytes.length,observed_bytes:result.info.observed_bytes,complete:result.info.complete};
    await onCheckpoint?.('captured',{uuid:row.uuid});await guard(row);
   }catch(error){attempt.outcome=attempt.request_started_at?'post_capture_binding_or_artifact_hold':'pre_request_hold';attempt.hold=error.message;attempt.stop_run=true;}
   attempt.finished_at=now();await immutable(root,receiptPath,attempt);summary.results.push({uuid:row.uuid,receipt:receiptPath,outcome:attempt.outcome,request_started:!!attempt.request_started_at,http_status:attempt.http_status??null,complete:attempt.complete??false,hold:attempt.hold??null});
   if(attempt.stop_run||!quiescent)break;
  }
 }finally{
  if(owned){
   try{
    const current=await checkPath(root,lock,true);assert(current.stat.ino===lockStat.ino&&current.stat.dev===lockStat.dev,'Acquisition lock changed; retained');
    await secureRead(root,`${lock}/owner.json`,sha(ownerBytes));
    if(!quiescent){summary.cleanup={released:false,reason:'Request did not prove quiescence; owned lock retained',owner_pid:process.pid,run_id:runId};}
    else{const children=await fs.readdir(path.join(root,lock));assert(children.length===1&&children[0]==='owner.json','Unexpected acquisition lock contents; retained');await fs.unlink(path.join(root,lock,'owner.json'));await fs.rmdir(path.join(root,lock));summary.cleanup={released:true,owner_verified:true,owner_pid:process.pid,run_id:runId};}
   }catch(error){summary.cleanup={released:false,reason:error.message,owner_pid:process.pid,run_id:runId};}
   // Every summary is a private receipt; a retained lock is never called cleaned.
   if(await optionalJson(root,`${base}/run.json`))await immutable(root,`${base}/completion.json`,{...summary,finished_at:now()});
  }
 }
 return summary;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const{values}=parseArgs({options:{root:{type:'string'},manifest:{type:'string'},'manifest-sha256':{type:'string'},ids:{type:'string'},limit:{type:'string',default:'3'},execute:{type:'boolean',default:false}}});
 publisherPilot({root:values.root,manifest:values.manifest,manifestSha256:values['manifest-sha256'],ids:values.ids?.split(','),limit:Number(values.limit),execute:values.execute}).then(result=>console.log(JSON.stringify(result))).catch(error=>{console.error(error.message);process.exitCode=1;});
}
