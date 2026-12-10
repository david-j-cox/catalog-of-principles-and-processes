import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { supervise, schema, dispatchPairs, reviewerArgs, processGroupExited, finalizeExecutorLock, createExecutorLock } from './run.mjs';
const methodHashes={vocabulary_hash:'a'.repeat(64),protocol_hash:'b'.repeat(64),codebook_hash:'c'.repeat(64)};

test('packet reviewers skip unrelated remote connector startup without changing model or sandbox',()=>{
 const argv=reviewerArgs('/schema.json','/last.json','Read packet');
 for(const server of ['cloudflare','cloudflare-docs','supabase'])assert.ok(argv.includes(`mcp_servers.${server}.enabled=false`));
 assert.ok(argv.includes('read-only'));
 assert.ok(argv.includes('model_reasoning_effort="high"'));
 assert.equal(argv.includes('--model'),false);
 assert.equal(argv.includes('--ignore-user-config'),false);
 assert.equal(argv.at(-1),'Read packet');
});

test('review supervisor accepts success and rejects nonzero exits',async()=>{
 await supervise(process.execPath,['-e','process.exit(0)']);
 await assert.rejects(supervise(process.execPath,['-e','process.exit(7)']),/Reviewer exit 7/);
});

test('review supervisor escalates a timeout when SIGTERM is ignored',async()=>{
 const start=Date.now();
 await assert.rejects(supervise(process.execPath,['-e',"process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"],{timeoutMs:150,killGraceMs:60}),/timed out/);
 assert.ok(Date.now()-start<3000,'Timeout must terminate without hanging');
});

test('supervisor records proved group exit after timeout and fails closed on unknown process state',async()=>{
 for(const groupExited of [processGroupExited,()=>false,()=>{throw Error('Process probe denied');}]){
  let error;
  try{await supervise(process.execPath,['-e','setInterval(()=>{},1000)'],{timeoutMs:50,killGraceMs:30,proofWaitMs:30,groupExited});}catch(caught){error=caught;}
  assert.equal(error.message,'Reviewer timed out');
  assert.equal(error.supervisor.reason,'timeout');assert.equal(error.supervisor.child_closed,true);
  assert.equal(error.supervisor.process_group_exited,groupExited===processGroupExited&&process.platform!=='win32');
 }
});

test('closed leader cannot cancel escalation for a descendant that ignores TERM',async t=>{
 if(process.platform==='win32'){t.skip('POSIX process-group ownership');return;}
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'review-descendant-'));
 const heartbeat=path.join(directory,'heartbeat');let group;
 t.after(()=>{if(group){try{process.kill(-group,'SIGKILL');}catch{}}fs.rmSync(directory,{recursive:true,force:true});});
 const descendant=`const fs=require('node:fs');process.on('SIGTERM',()=>{});setInterval(()=>fs.appendFileSync(${JSON.stringify(heartbeat)},'.'),10);`;
 const leader=`require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(descendant)}],{stdio:'ignore'});setInterval(()=>{},1000);`;
 let error;
 try{await supervise(process.execPath,['-e',leader],{timeoutMs:250,killGraceMs:80,proofWaitMs:150,onGroupState:state=>{group=state.process_group_pid;}});}catch(caught){error=caught;}
 assert.equal(error.message,'Reviewer timed out');assert.equal(error.supervisor.child_closed,true);
 assert.equal(error.supervisor.process_group_pid,group);
 const bytes=fs.readFileSync(heartbeat,'utf8').length;
 await new Promise(done=>setTimeout(done,70));
 assert.equal(fs.readFileSync(heartbeat,'utf8').length,bytes,'SIGKILL must stop the descendant even after its leader closes');
});

test('unproved groups retain actionable owner lock; proved groups release it',t=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'review-owner-')),lock=path.join(base,'executor.lock');
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const owner={pid:123,process_groups:[{process_group_pid:456,assignment_id:'a',receipt:'/receipt',process_group_exited:false}]};
 createExecutorLock(lock,owner);
 assert.equal(finalizeExecutorLock(lock,owner),false);
 const retained=JSON.parse(fs.readFileSync(path.join(lock,'owner.json'),'utf8'));
 assert.equal(retained.status,'cleanup_required');assert.equal(retained.process_groups[0].process_group_pid,456);
 assert.match(retained.action,/Prove owner and every recorded process group exited/);
 owner.process_groups[0].process_group_exited=true;
 assert.equal(finalizeExecutorLock(lock,owner),true);assert.equal(fs.existsSync(lock),false);
});

test('review supervisor waits for cleanup after cancellation',async()=>{
 const controller=new AbortController();
 const result=supervise(process.execPath,['-e',"process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"],{signal:controller.signal,killGraceMs:60});
 setTimeout(()=>controller.abort(),150);
 await assert.rejects(result,/interrupted/);
});

test('schema constrains reviewer/pass and expects inspected source coverage',()=>{
 const s=schema({vocabulary:{Extinction:'process'},codebook:{labels:{Extinction:{criteria:'synthetic criteria'}}},assignment:{uuids:['example'],pass:'B',assignment_id:'assignment',...methodHashes},records:[{uuid:'example',...methodHashes,evidence_hash:'d'.repeat(64),citation_hash:'e'.repeat(64)}]},'fresh-context');
 const branches=s.properties.reviews.items.anyOf;
 for(const row of branches){
  assert.deepEqual(row.properties.reviewer_id.enum,['fresh-context']);
  assert.deepEqual(row.properties.pass.enum,['B']);
  for(const key of ['evidence_hash','citation_hash']){
   assert.deepEqual(row.properties[key],{$ref:`#/$defs/${key}`});
   assert.deepEqual(s.$defs[key],{type:'string',enum:[(key==='evidence_hash'?'d':'e').repeat(64)]});
  }
  for(const [key,value]of Object.entries(methodHashes))assert.deepEqual(row.properties[key],{type:'string',enum:[value]});
  assert.ok(row.required.includes('inspected_coverage'));
  assert.equal(row.additionalProperties,false);
 }
 assert.equal(branches.length,7);
 for(const row of branches){
  if(row.properties.article_kind.enum.includes('empirical'))assert.equal(row.properties.labels.maxItems,undefined);
  else assert.equal(row.properties.labels.maxItems,0);
  if(row.properties.disposition.enum.includes('needs_human'))assert.equal(row.properties.candidates.maxItems,undefined);
  else assert.equal(row.properties.candidates.maxItems,0);
 }
 const limited=branches.find(row=>row.properties.evidence_tier.enum.includes('title_only'));
 assert.deepEqual(limited.properties.article_kind.enum,['undetermined']);
 assert.deepEqual(limited.properties.disposition.enum,['insufficient_source']);
 assert.equal(limited.properties.labels.maxItems,0);
 assert.equal(limited.properties.candidates.maxItems,0);
});

test('schema partitions actual canonical terms by kind and existing codebook eligibility',()=>{
 const vocabulary=JSON.parse(fs.readFileSync(new URL('../../.validation/label_kinds.json',import.meta.url),'utf8')).kinds;
 const codebook=JSON.parse(fs.readFileSync(new URL('../../docs/corpus-review/codebook.json',import.meta.url),'utf8'));
 const generated=schema({vocabulary,codebook,assignment:{uuids:['example'],pass:'A',assignment_id:'assignment',...methodHashes},records:[{uuid:'example',...methodHashes,evidence_hash:'d'.repeat(64),citation_hash:'e'.repeat(64)}]},'fresh-context');
 const reviewBranches=generated.properties.reviews.items.anyOf;
 const expectedKinds=['process','principle','phenomenon','measure','model'];
 let permitted=0,rejected=0;
 for(const row of reviewBranches){
  if(row.properties.labels.maxItems===0)continue;
  const supported=row.properties.disposition.enum.includes('supported');
  const expected=Object.keys(vocabulary).filter(term=>!codebook.labels[term]?.unresolved_boundary&&(!supported||!!codebook.labels[term]));
  const label=row.properties.labels.items;
  assert.equal(label.anyOf.length,5);
  const seen=new Set();
  for(const branch of label.anyOf){
   assert.equal(branch.type,'object');assert.equal(branch.additionalProperties,false);
   assert.deepEqual(branch.required,['term','kind','role','finding','locator','support']);
   assert.equal(branch.properties.kind.enum.length,1);assert.ok(branch.properties.term.enum.length);
   for(const term of branch.properties.term.enum){assert.equal(vocabulary[term],branch.properties.kind.enum[0]);assert.ok(!seen.has(term));seen.add(term);}
  }
  assert.deepEqual(seen,new Set(expected));
  for(const [term,kind] of Object.entries(vocabulary))for(const requestedKind of expectedKinds){
   const admitted=label.anyOf.some(branch=>branch.properties.term.enum.includes(term)&&branch.properties.kind.enum.includes(requestedKind));
   assert.equal(admitted,requestedKind===kind&&expected.includes(term),`${term}/${requestedKind}`);
   admitted?permitted++:rejected++;
  }
  if(!supported)assert.equal(label.anyOf.find(branch=>branch.properties.term.enum.includes('Vigilance')).properties.kind.enum[0],'measure');
 }
 assert.equal(vocabulary.Vigilance,'measure');
 assert.equal(permitted,120+193*2);
 assert.equal(rejected,Object.keys(vocabulary).length*expectedKinds.length*3-permitted);
});

test('small vocabularies omit empty enum branches and invalid kinds fail before reviewer dispatch',()=>{
 const packet={vocabulary:{Vigilance:'measure'},assignment:{uuids:['example'],pass:'B',assignment_id:'assignment',...methodHashes},records:[{uuid:'example',...methodHashes,evidence_hash:'d'.repeat(64),citation_hash:'e'.repeat(64)}]};
 const label=schema(packet,'fresh-context').properties.reviews.items.anyOf.find(row=>row.properties.labels.maxItems!==0).properties.labels.items;
 assert.equal(label.anyOf.length,1);assert.deepEqual(label.anyOf[0].properties.term.enum,['Vigilance']);
 assert.deepEqual(label.anyOf[0].properties.kind.enum,['measure']);
 assert.throws(()=>schema({...packet,vocabulary:{Vigilance:'unknown'}},'fresh-context'),/canonical terms/);
 assert.throws(()=>schema({...packet,vocabulary:{}},'fresh-context'),/canonical terms/);
});

const tick=()=>new Promise(resolve=>setImmediate(resolve));
function controlledJobs(){
 const controls=new Map(),started=[];let active=0,peak=0;
 const runJob=(job,signal)=>new Promise((resolve,reject)=>{
  started.push(job.assignment_id);active++;peak=Math.max(peak,active);
  const finish=(error)=>{active--;error?reject(error):resolve();};
  controls.set(job.assignment_id,{resolve:()=>finish(),reject:error=>finish(error)});
  signal?.addEventListener('abort',()=>finish(Error('cancelled')),{once:true});
 });
 return {controls,started,runJob,get peak(){return peak;},get active(){return active;}};
}
const pair=(n)=>Object.fromEntries(['A','B'].map(pass=>[pass,{assignment_id:`${n}-${pass}`,pass,uuids:[`article-${n}`]}]));

test('three workers fill a free slot before a slower paired reviewer finishes',async()=>{
 const work=controlledJobs(),excluded=[],complete=[];let minted=0;
 const result=dispatchPairs({workers:3,maxBatches:2,
  nextPair:blocked=>{excluded.push(blocked);return pair(++minted);},
  runJob:work.runJob,onBatch:progress=>complete.push(progress.batch)});
 await tick();
 assert.deepEqual(work.started,['1-A','1-B','2-A']);
 assert.deepEqual(excluded,[[],['article-1']]);
 work.controls.get('1-B').resolve();await tick();
 assert.deepEqual(work.started,['1-A','1-B','2-A','2-B']);
 work.controls.get('2-A').resolve();work.controls.get('2-B').resolve();await tick();
 assert.deepEqual(complete,[2],'Later complete pairs are persisted without waiting for the slow earlier pair');
 work.controls.get('1-A').resolve();
 assert.deepEqual(await result,{scheduledBatches:2,completedBatches:2,startedJobs:4});
 assert.equal(work.peak,3);assert.equal(work.active,0);
});

test('two-worker default also reuses capacity without duplicate UUID/pass assignments',async()=>{
 const work=controlledJobs(),excluded=[];let minted=0;
 const result=dispatchPairs({workers:2,maxBatches:2,
  nextPair:blocked=>{excluded.push(blocked);return pair(++minted);},runJob:work.runJob});
 await tick();assert.deepEqual(work.started,['1-A','1-B']);
 work.controls.get('1-B').resolve();await tick();
 assert.deepEqual(work.started,['1-A','1-B','2-A']);
 assert.deepEqual(excluded,[[],['article-1']]);
 work.controls.get('2-A').resolve();await tick();
 assert.deepEqual(work.started,['1-A','1-B','2-A','2-B']);
 work.controls.get('1-A').resolve();work.controls.get('2-B').resolve();
 await result;
 assert.equal(new Set(work.started).size,4);assert.equal(work.peak,2);
});

test('partial pairs dispatch only the missing pass and reserve it while other pairs start',async()=>{
 const work=controlledJobs(),excluded=[];let minted=0;
 const result=dispatchPairs({workers:3,maxBatches:2,nextPair:blocked=>{
  excluded.push(blocked);minted++;
  return minted===1?{A:null,B:pair(1).B}:pair(2);
 },runJob:work.runJob});
 await tick();
 assert.deepEqual(work.started,['1-B','2-A','2-B']);
 assert.deepEqual(excluded,[[],['article-1']]);
 for(const control of work.controls.values())control.resolve();
 assert.equal((await result).startedJobs,3);
});

test('failed output stops scheduling and drains a healthy sibling before rejecting',async()=>{
 const work=controlledJobs();let minted=0,settled=false;
 const result=dispatchPairs({workers:3,maxBatches:3,nextPair:()=>pair(++minted),runJob:work.runJob});
 const rejected=assert.rejects(result,/invalid original answer/).then(()=>{settled=true;});
 await tick();
 assert.deepEqual(work.started,['1-A','1-B','2-A']);
 work.controls.get('1-B').reject(Error('invalid original answer'));await tick();
 assert.equal(settled,false,'Executor retains its lock while siblings are still running');
 assert.deepEqual(work.started,['1-A','1-B','2-A'],'Pending 2-B and new pairs must not start after failure');
 work.controls.get('1-A').resolve();work.controls.get('2-A').resolve();
 await rejected;assert.equal(work.active,0);assert.equal(minted,2);
});

test('overlapping queued pair UUIDs are refused before duplicate dispatch',async()=>{
 const work=controlledJobs();let minted=0;
 const result=dispatchPairs({workers:3,maxBatches:2,nextPair:()=>{
  const jobs=pair(++minted);if(minted===2){jobs.A.uuids=['article-1'];jobs.B.uuids=['article-1'];}return jobs;
 },runJob:work.runJob});
 const rejected=assert.rejects(result,/overlaps pending\/running UUIDs/);
 await tick();assert.deepEqual(work.started,['1-A','1-B']);
 work.controls.get('1-A').resolve();work.controls.get('1-B').resolve();await rejected;
});

test('dispatcher cancellation reaches every active job and leaves queued jobs undispatched',async()=>{
 const work=controlledJobs(),controller=new AbortController();let minted=0;
 const result=dispatchPairs({workers:3,maxBatches:3,signal:controller.signal,nextPair:()=>pair(++minted),runJob:work.runJob});
 const rejected=assert.rejects(result,/cancelled|interrupted/);
 await tick();controller.abort();await rejected;
 assert.equal(work.active,0);assert.deepEqual(work.started,['1-A','1-B','2-A']);
});
