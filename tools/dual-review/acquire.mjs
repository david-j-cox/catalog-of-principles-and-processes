// Primary PubMed abstract upgrades, serial and bounded. Dry-run unless --execute.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { collectPubMedEvidence, requestedIdentity } from '../corpus/pubmed.mjs';

const rootDefault = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const rank = { title_only: 0, unavailable: 0, stored_abstract: 1, verified_abstract: 2, ocr_text: 3, full_text: 4 };
async function read(file, fallback) { try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch (e) { if(e.code === 'ENOENT')return fallback;throw e; } }
async function immutable(file, value) {
 await fs.mkdir(path.dirname(file), {recursive:true});
 await fs.writeFile(file, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value,null,2)+'\n', {flag:'wx',mode:0o600});
}
function assert(ok, message) { if(!ok)throw Error(message); }

export async function acquire({root=rootDefault, limit=5, execute=false, ids,
 fetchImpl=globalThis.fetch, collector=collectPubMedEvidence, scheduleRequest, now=()=>new Date().toISOString()}={}) {
 assert(Number.isInteger(limit)&&limit>0&&limit<=100,'--limit must be 1..100');
 root=path.resolve(root);
 const indexPath=path.join(root,'evidence/index.json');
 const data=await read(path.join(root,'data.json'),[]), index=await read(indexPath,{}), known=await read(path.join(root,'evidence/ids.json'),{});
 assert(new Set(data.map(r=>r.id)).size===data.length,'Duplicate catalog UUID');
 const privateDir=path.join(root,'evidence/dual-review/sources');
 const requested=ids ? new Set(ids) : null;
 if(requested)assert([...requested].every(id=>data.some(r=>r.id===id)),'Unknown requested UUID');
 const lastAttempt=new Map();
 let receipts=[];try{receipts=await fs.readdir(privateDir);}catch(e){if(e.code!=='ENOENT')throw e;}
 for(const name of receipts.filter(x=>x.endsWith('.json'))){const r=await read(path.join(privateDir,name));if(r.uuid&&r.finished_at)lastAttempt.set(r.uuid,[lastAttempt.get(r.uuid)||'',r.finished_at].sort().at(-1));}
 const candidates=data.filter(r=>!['duplicate','front-matter'].includes(r.excluded)&&(!requested||requested.has(r.id))&&(rank[index[r.id]?.tier]??-1)<2)
  .map(r=>({article:r,identity:requestedIdentity({...r,metadata:known[r.id]||{}})}))
  .filter(({identity:i})=>i.title&&(i.doi||i.pmid)&&!i.invalid_identifiers&&!i.conflicting_identifiers)
  .sort((a,b)=>(lastAttempt.get(a.article.id)||'').localeCompare(lastAttempt.get(b.article.id)||'')||a.article.id.localeCompare(b.article.id))
  .slice(0,limit);
 const plan={execute,limit,selected:candidates.map(({article:r,identity:i})=>({uuid:r.id,title:r.title,doi:i.doi,pmid:i.pmid,current_tier:index[r.id]?.tier||((r.abstract||'').trim()?'stored_abstract':'title_only')})),max_requests:candidates.reduce((n,x)=>n+(x.identity.pmid?1:2),0)};
 if(!execute)return plan;
 await fs.mkdir(privateDir,{recursive:true});
 const lock=path.join(privateDir,'acquisition.lock');
 await fs.mkdir(lock); // Do not steal another process's live or interrupted lock.
 await fs.writeFile(path.join(lock,'owner.json'),JSON.stringify({pid:process.pid,started_at:now()}));
 let nextStart=0;
 const paced=async request=>{if(scheduleRequest)await scheduleRequest(request);const wait=Math.max(0,nextStart-Date.now());if(wait)await new Promise(resolve=>setTimeout(resolve,wait));nextStart=Date.now()+1000;};
 const results=[];
 try {
  for(const {article,identity} of candidates){
   const runId=randomUUID(),captures=[];
   const wrappedFetch=async (...args)=>{
    const response=await fetchImpl(...args);
    const cap={url:String(args[0]),status:response.status,chunks:[],bytes:0,complete:false};captures.push(cap);
    const reader=response.body?.getReader();
    return {status:response.status,ok:response.ok,url:response.url,redirected:response.redirected,headers:response.headers,
     body:reader?{getReader:()=>({read:async()=>{const r=await reader.read();if(r.done)cap.complete=true;else{cap.bytes+=r.value.byteLength;if(cap.bytes<=4*1024*1024)cap.chunks.push(Buffer.from(r.value));}return r;},cancel:()=>reader.cancel()}),cancel:()=>reader.cancel()}:null};
   };
   let evidence,error;
   try{evidence=await collector({...article,metadata:known[article.id]||{}},{fetchImpl:wrappedFetch,scheduleRequest:paced,maxRequests:2,timeoutMs:15000,maxResponseBytes:4*1024*1024});}
   catch(e){error=e.message;evidence={evidence_basis:'unavailable',sources:[],attempts:[],gaps:['collector_error']};}
   const captured=[];
   for(let n=0;n<captures.length;n++){
    const c=captures[n],bytes=Buffer.concat(c.chunks),file=path.join(privateDir,`${runId}-response-${n+1}.xml`);
    await immutable(file,bytes);captured.push({url:c.url,http_status:c.status,path:path.relative(root,file),sha256:sha(bytes),observed_bytes:c.bytes,saved_bytes:bytes.length,complete:c.complete&&bytes.length===c.bytes});
   }
   const source=evidence.sources?.find(s=>s.evidence_basis==='verified_abstract'&&s.identity?.verified&&s.text?.trim()&&!s.truncated);
   let upgraded=false;
   const receipt={schema_version:1,uuid:article.id,attempt_id:runId,requested_identity:identity,finished_at:now(),evidence,error:error||null,captures:captured,promotion_prepared:false};
   if(source){
    // Save old index entry and exact raw response before replacing the source pointer.
    const textPath=path.join(privateDir,`${article.id}-${sha(source.text)}.txt`);
    try{await immutable(textPath,source.text);}catch(e){if(e.code!=='EEXIST')throw e;assert(sha(await fs.readFile(textPath))===sha(source.text),'Existing source hash mismatch');}
    const beforeBytes=await fs.readFile(indexPath), current=JSON.parse(beforeBytes);
    if((rank[current[article.id]?.tier]??-1)<2){
     const entry={tier:'verified_abstract',source:'pubmed',identity:'doi/pmid+title',text:path.relative(root,textPath),sha256:sha(source.text),chars:source.text.length,at:now(),source_url:source.url,acquisition_receipt:path.relative(root,path.join(privateDir,`${runId}.json`))};
     receipt.previous_index_entry=current[article.id]||null;receipt.new_index_entry=entry;receipt.promotion_prepared=true;
     await immutable(path.join(privateDir,`${runId}.json`),receipt);
     current[article.id]=entry;
     const temporary=path.join(path.dirname(indexPath),`.index-${runId}.tmp`);
     await fs.writeFile(temporary,JSON.stringify(current,null,1)+'\n',{flag:'wx',mode:0o600});
     assert(sha(await fs.readFile(indexPath))===sha(beforeBytes),'Concurrent evidence index change; receipt preserved, rerun acquisition');
     await fs.rename(temporary,indexPath);upgraded=true;
    }
   }
   if(!receipt.promotion_prepared)await immutable(path.join(privateDir,`${runId}.json`),receipt);
   results.push({uuid:article.id,upgraded,receipt:path.relative(root,path.join(privateDir,`${runId}.json`)),gaps:evidence.gaps||[]});
  }
 } finally {await fs.unlink(path.join(lock,'owner.json'));await fs.rmdir(lock);}
 return {...plan,upgraded:results.filter(r=>r.upgraded).length,results};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const {values}=parseArgs({options:{root:{type:'string'},limit:{type:'string',default:'5'},batches:{type:'string',default:'1'},execute:{type:'boolean',default:false},ids:{type:'string'}}});
 (async()=>{
  const batches=Number(values.batches);
  assert(Number.isInteger(batches)&&batches>0&&batches<=100,'--batches must be 1..100');
  for(let batch=0;batch<batches;batch++){
   const result=await acquire({root:values.root,limit:Number(values.limit),execute:values.execute,ids:values.ids?.split(',')});
   console.log(JSON.stringify(batches===1?result:{batch:batch+1,selected:result.selected.length,upgraded:result.upgraded||0}));
   if(!values.execute||!result.selected.length)break;
   const networkFailures=result.results.filter(r=>r.gaps.some(g=>/network_error|timeout/.test(g))).length;
   if(networkFailures>result.selected.length/2)throw Error('Source service/network failures dominate; receipts preserved, stopping before another batch');
  }
 })().catch(error=>{console.error(error.message);process.exitCode=1;});
}
