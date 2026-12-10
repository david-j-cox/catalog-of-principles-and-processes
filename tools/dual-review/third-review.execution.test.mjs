import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {executeJob} from './third-review.mjs';

function fixture({partial=false,supervisorFailure=false,diagnostic=''}={}){
 const runtime=fs.mkdtempSync('/private/tmp/catalog-C-driver-fixture-');
 fs.chmodSync(runtime,0o700);
 const packetPath=path.join(runtime,'packet.json');
 const packet={assignment:{pass:'C',assignment_id:'synthetic-C-assignment'},protocol:'Independent source-only fixture.',vocabulary:{},codebook:{},records:[{uuid:'synthetic-article',evidence:'Complete synthetic source text.'}]};
 fs.writeFileSync(packetPath,JSON.stringify(packet),{mode:0o600});
 const job={assignment_id:packet.assignment.assignment_id,pass:'C',packet:packetPath,output:path.join(runtime,'output.jsonl')};
 const observed={cli:0,delivery:0,cwd:null,originalAnswer:null};
 const inputApi={
  preparePacketInput({originalPacketBytes,packetBytes,instructions}){
   assert.deepEqual(JSON.parse(originalPacketBytes),JSON.parse(packetBytes));
   assert.doesNotMatch(instructions,/disagreement|majority|adjudicat/);
   return {packetBytes,manifestPath:path.join(runtime,'synthetic-input-manifest.json'),manifestSha256:'fixture'};
  },
  verifyPacketInput(){return true;},recordPacketDelivery(){observed.delivery++;},
  assertPacketDelivery(plan,state){assert.equal(state.status,'flushed');}
 };
 const api={
  schema(packet,reviewer){return {properties:{reviews:{items:{properties:{pass:{enum:['C']},reviewer_id:{enum:[reviewer]}}}}}};},
  reviewerArgs(schema,last,prompt){return {schema,last,prompt};},
  startupArtifactsAbsent(){return true;},
  async supervise(command,args,options){
   assert.equal(command,'codex');observed.cwd=options.cwd;
   assert.deepEqual(fs.readdirSync(options.cwd),['packet.json']);
   const supplied=JSON.parse(fs.readFileSync(path.join(options.cwd,'packet.json')));
   assert.deepEqual(supplied,packet);
   assert.deepEqual(JSON.parse(options.input),packet);
   const reviewer=JSON.parse(fs.readFileSync(args.schema)).properties.reviews.items.properties.reviewer_id.enum[0];
   const answer={reviews:[{uuid:packet.records[0].uuid,pass:'C',reviewer_id:reviewer}]};
   observed.originalAnswer=JSON.stringify(answer);
   fs.writeFileSync(args.last,observed.originalAnswer,{mode:0o600});
   options.onInputState({status:'flushed'});
   const supervisor={child_closed:true,process_group_exited:true,exit_code:supervisorFailure?1:0,process_group_pid:123456};
   options.onGroupState(supervisor);
   if(supervisorFailure){const error=Error('Synthetic native failure');error.supervisor=supervisor;throw error;}
   const events=[{type:'thread.started',thread_id:'synthetic-native-C'},
    {type:'item.completed',item:{type:'agent_message',text:observed.originalAnswer}},{type:'turn.completed'}];
   options.stdout.end(events.map(e=>JSON.stringify(e)).join('\n')+'\n');
   options.stderr.end(diagnostic);
  }
 };
 const cli=(...args)=>{
  observed.cli++;
  assert.equal(args[0],'validate-output');
  const receipt=JSON.parse(fs.readFileSync(path.join(runtime,'executions',job.assignment_id,'receipt.json')));
  assert.equal(receipt.status,'native_complete');
  assert.deepEqual(receipt.thread_ids,['synthetic-native-C']);
  assert.equal(receipt.supervisor.process_group_exited,true);
  assert.deepEqual(fs.readdirSync(observed.cwd),['packet.json']);
  return partial?{ingested:1,rejected:[{uuid:'synthetic-invalid',reason:'Synthetic validation rejection'}],missing_uuids:[]}:
   {ingested:1,rejected:[],missing_uuids:[]};
 };
 return {job,runtime,api,inputApi,observed,cli,signal:new AbortController().signal,onGroupState:()=>{},assertHealthy:()=>{},protect:fn=>fn};
}
function cleanup(f){if(f.observed.cwd)fs.rmSync(f.observed.cwd,{recursive:true,force:true});fs.rmSync(f.runtime,{recursive:true,force:true});}

test('executeJob presents source-only cwd and native_complete receipt before scientific validation',async()=>{
 const f=fixture();
 try{
  const result=await executeJob(f);
  assert.equal(result.ingested,1);assert.equal(f.observed.cli,1);assert.equal(f.observed.delivery,1);
  const execution=path.join(f.runtime,'executions',f.job.assignment_id);
  const receipt=JSON.parse(fs.readFileSync(path.join(execution,'receipt.json')));
  assert.equal(receipt.status,'complete');
  assert.equal(fs.readFileSync(path.join(execution,'answer.json'),'utf8'),f.observed.originalAnswer);
 }finally{cleanup(f);}
});
test('partial validation retains original native answer and partial_rejected receipt',async()=>{
 const f=fixture({partial:true});
 try{
  await assert.rejects(executeJob(f),/valid originals preserved/);
  const execution=path.join(f.runtime,'executions',f.job.assignment_id);
  const receipt=JSON.parse(fs.readFileSync(path.join(execution,'receipt.json')));
  assert.equal(receipt.status,'partial_rejected');assert.equal(receipt.ingested,1);
  assert.equal(fs.readFileSync(path.join(execution,'answer.json'),'utf8'),f.observed.originalAnswer);
  assert.equal(f.observed.cli,1);
 }finally{cleanup(f);}
});
test('native supervisor failure never calls scientific ingestion',async()=>{
 const f=fixture({supervisorFailure:true});
 try{
  await assert.rejects(executeJob(f),/Synthetic native failure/);
  assert.equal(f.observed.cli,0);
  const receipt=JSON.parse(fs.readFileSync(path.join(f.runtime,'executions',f.job.assignment_id,'receipt.json')));
  assert.equal(receipt.status,'failed');assert.equal(receipt.supervisor.exit_code,1);
  assert.equal(f.observed.delivery,1);
 }finally{cleanup(f);}
});
test('unknown diagnostic preserves artifacts and never calls scientific ingestion',async()=>{
 const f=fixture({diagnostic:'Synthetic unknown warning\n'});
 try{
  await assert.rejects(executeJob(f),/Unknown native stderr diagnostic/);
  assert.equal(f.observed.cli,0);
  const execution=path.join(f.runtime,'executions',f.job.assignment_id);
  assert.equal(fs.readFileSync(path.join(execution,'answer.json'),'utf8'),f.observed.originalAnswer);
  assert.equal(JSON.parse(fs.readFileSync(path.join(execution,'receipt.json'))).status,'failed');
 }finally{cleanup(f);}
});
