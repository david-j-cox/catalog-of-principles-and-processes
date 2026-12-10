import test from 'node:test';
import assert from 'node:assert/strict';
import { handleValidation } from '../../worker/validation.mjs';

const TASK='11111111-1111-4111-8111-111111111111', ARTICLE='22222222-2222-4222-8222-222222222222', REQUEST='33333333-3333-4333-8333-333333333333', H='a'.repeat(64), NOW='2026-12-04T12:00:00Z';
const scientific={article_kind:'empirical',disposition:'provisional',labels:[{term:'Shaping',kind:'process',role:'focal',finding:'implemented',locator:'Methods',support:'Successive approximations received contingent food.'}],candidates:[],empty_reasons:{processes:'',principles:'No functional comparison.',other_tags:'No measured pattern.'},gaps:[],inspected_coverage:'Primary abstract inspected.'};
const assessment={...scientific,evidence:{basis:'abstract',locator:'Abstract',source_url:'https://journal.example/paper',rationale:'The inspected primary abstract describes the shaping procedure.'},prior_exposure:{canonical:false,ai:true},source_alignment:'external_source',ai_feedback:['A','B'].map(pass=>({pass,review_hash:H,outcome:'agree',rationale:'The inspected source supports the proposed operations.'}))};
const receipt={id:REQUEST,task_id:TASK,phase:'ai_assisted_first',base_pass:'A',outcome:'confirmed',created_at:NOW};
const task={id:TASK,article_id:ARTICLE,article_version:1,binding_key:H,citation:{id:ARTICLE,title:'A scientific article',authors:['A. Author'],year:2020,url:'https://journal.example/paper'},source:{url:'https://journal.example/paper',tier:'verified_abstract',coverage:'Primary abstract only.',redistribution:{allowed:false,license:null},text:'Unlicensed secret text',path:'/Users/private/file'},method:{protocol:'Read the source.',codebook:{labels:{}},vocabulary:{Shaping:'process'}},bindings:{uuid:ARTICLE,title:'A scientific article',article_version:1,evidence_tier:'verified_abstract',...Object.fromEntries(['evidence_hash','citation_hash','vocabulary_hash','protocol_hash','codebook_hash'].map(k=>[k,H]))},exposed_at:NOW,stale:false,ai_assessments:['A','B'].map(pass=>({pass,review_hash:H,thread_id:'private-thread',review:{...scientific,reviewer_id:'private-reviewer',assignment_id:'private-assignment'}})),saved:null,raw:'private diagnostic'};
function invoke(name,{body={},query='',value,respond}={}){
 const calls=[];
 const fail=(status,code,message)=>{throw Object.assign(new Error(message),{status,code});};
 const fields=(x,keys)=>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).some(k=>!keys.includes(k)))fail(400,'INVALID_INPUT','Invalid fields');};
 const uuid=x=>{if(typeof x!=='string'||!/^[0-9a-f-]{36}$/.test(x))fail(400,'INVALID_INPUT','Invalid UUID');return x;};
 const rpc=async(n,a)=>{calls.push({name:n,args:a});return respond?respond(n,a):structuredClone(value);};
 return {calls,result:handleValidation({name,url:new URL('https://catalog.example/api/validation/task'+query),body,rpc,fail,uuid,fields})};
}
test('quick confirmation forwards only editable values and requires distinct workflow receipt',async()=>{
 const values={labels:['Shaping'],article_kind:'empirical',notes:''};
 const body={taskId:TASK,bindingKey:H,articleVersion:1,values,decision:'save',requestId:REQUEST};
 const x=invoke('validation_decision',{body,value:{...receipt,workflow:'quick_validation_v1'}});
 assert.equal((await x.result).status,201);assert.deepEqual(x.calls[0],{name:'save_validation_decision',args:{p_task_id:TASK,p_binding_key:H,p_article_version:1,p_values:values,p_decision:'save',p_request_id:REQUEST}});
 await assert.rejects(invoke('validation_decision',{body,value:receipt}).result,{status:503});
 for(const bad of [{...values,source_access:'full_text'},{...values,labels:['Shaping','Shaping']},{...values,notes:null}]){const x=invoke('validation_decision',{body:{...body,values:bad}});await assert.rejects(x.result,{status:400});assert.equal(x.calls.length,0);}
 await assert.rejects(invoke('validation_decision',{body:{...body,decision:'insufficient'}}).result,{status:400});
});
test('quick history remains distinct from scientific A/B evaluation',async()=>{
 const quick={workflow:'quick_validation_v1',decision:'save',labels:[{term:'Shaping',kind:'process'}],article_kind:'empirical',notes:'',ai_exposure:true,source_access:'not_reported',comparison_basis:'label_terms_and_article_kind'};
 const upstream={...structuredClone(task),saved:{...receipt,workflow:'quick_validation_v1',assessment:quick}};
 assert.deepEqual((await invoke('validation_task',{query:'?task_id='+TASK,value:upstream}).result).data.saved.assessment,quick);
 upstream.saved.assessment.source_access='full_text';await assert.rejects(invoke('validation_task',{query:'?task_id='+TASK,value:upstream}).result,{status:503});
});
test('next returns only curated science, source text withheld without pinned sharing',async()=>{
 const {result,calls}=invoke('validation_next',{value:task});const answer=(await result).data.task;
 assert.deepEqual(calls,[{name:'claim_validation_task',args:undefined}]);
 assert.equal(answer.id,TASK);assert.equal(answer.source.text,undefined);assert.equal(answer.source.path,undefined);
 assert.equal(answer.raw,undefined);assert.equal(answer.ai_assessments[0].thread_id,undefined);assert.equal(answer.ai_assessments[0].review.reviewer_id,undefined);assert.equal(answer.ai_assessments[0].review.assignment_id,undefined);
});
test('empty approved pool returns null, without simulated task or credit',async()=>assert.deepEqual((await invoke('validation_next',{value:null}).result).data,{task:null}));
test('claim refuses caller supplied user or credit before any RPC',async()=>{
 const x=invoke('validation_next',{body:{user_id:REQUEST,credit:20},value:task});await assert.rejects(x.result,{status:400});assert.equal(x.calls.length,0);
});
test('owned task result must match requested task identity',async()=>{
 const x=invoke('validation_task',{query:'?task_id='+REQUEST,value:task});await assert.rejects(x.result,{status:503});
});
test('task query rejects duplicate or unrelated selectors',async()=>{
 for(const query of ['?task_id='+TASK+'&user_id='+REQUEST,'?task_id='+TASK+'&task_id='+TASK]){const x=invoke('validation_task',{query,value:task});await assert.rejects(x.result,{status:400});assert.equal(x.calls.length,0);}
});
test('save forwards pinned binding, base pass, complete human judgment and idempotency only',async()=>{
 const body={taskId:TASK,bindingKey:H,articleVersion:1,basePass:'A',assessment,requestId:REQUEST};
 const x=invoke('validation_assessment',{body,value:receipt});assert.deepEqual(await x.result,{data:receipt,status:201});
 assert.deepEqual(x.calls,[{name:'save_validation_assessment',args:{p_task_id:TASK,p_binding_key:H,p_article_version:1,p_base_pass:'A',p_assessment:assessment,p_request_id:REQUEST}}]);
});
test('save cannot claim independent exposure or omit either AI evaluation',async()=>{
 for(const change of [{prior_exposure:{canonical:false,ai:false}},{ai_feedback:[assessment.ai_feedback[0]]},{ai_feedback:[assessment.ai_feedback[0],assessment.ai_feedback[0]]}]){
 const x=invoke('validation_assessment',{body:{taskId:TASK,bindingKey:H,articleVersion:1,basePass:'A',assessment:{...assessment,...change},requestId:REQUEST},value:receipt});await assert.rejects(x.result,{status:400});assert.equal(x.calls.length,0);}
});
test('scientific response containing local pointers fails closed',async()=>{
 const bad=structuredClone(task);bad.ai_assessments[0].review.gaps=['See /Users/private/notes'];await assert.rejects(invoke('validation_next',{value:bad}).result,{status:503});
});
test('stats verifies server buckets and never exposes upstream identity',async()=>{
 const x=invoke('validation_stats',{value:{completed:2,confirmed:1,changed:0,insufficient:1,articles:1,user_id:REQUEST}});
 assert.deepEqual((await x.result).data,{completed:2,confirmed:1,changed:0,insufficient:1,articles:1});
 await assert.rejects(invoke('validation_stats',{value:{completed:2,confirmed:1,changed:0,insufficient:0,articles:1}}).result,{status:503});
});

test('malformed citation, method and mismatched save receipts fail closed', async () => {
  for (const change of [{ citation: { ...task.citation, authors: { private: '/Users/private/owner' } } },
    { method: { ...task.method, vocabulary: { Shaping: 'invented-kind' } } }, { exposed_at: '2026-12-04T12:00Z' }]) {
    await assert.rejects(invoke('validation_next', { value: { ...structuredClone(task), ...change } }).result, { status: 503 });
  }
  const body = { taskId: TASK, bindingKey: H, articleVersion: 1, basePass: 'A', assessment, requestId: REQUEST };
  await assert.rejects(invoke('validation_assessment', { body, value: { ...receipt, base_pass: 'B' } }).result, { status: 503 });
});

test('withdrawal projects only owned saved work, with no released source or AI fallback', async () => {
  const upstream = { ...structuredClone(task), access_withdrawn: true, stale: true, saved: { ...receipt, assessment } };
  const result = (await invoke('validation_task', { query: '?task_id=' + TASK, value: upstream }).result).data;
  assert.equal(result.access_withdrawn, true); assert.deepEqual(result.saved.assessment, assessment);
  for (const key of ['source', 'method', 'citation', 'bindings', 'ai_assessments']) assert.equal(result[key], undefined);
  await assert.rejects(invoke('validation_task', { query: '?task_id=' + TASK, value: { ...upstream, stale: false } }).result, { status: 503 });
});
test('reviewer type changes are forwarded only for selected terms and valid types',async()=>{
 const values={labels:['Shaping'],article_kind:'empirical',notes:'',kind_overrides:{Shaping:'principle'}};
 const body={taskId:TASK,bindingKey:H,articleVersion:1,values,decision:'save',requestId:REQUEST};
 const x=invoke('validation_decision',{body,value:{...receipt,outcome:'changed',workflow:'quick_validation_v1'}});
 assert.equal((await x.result).status,201);assert.deepEqual(x.calls[0].args.p_values,values);
 for(const kind_overrides of [{Other:'principle'},{Shaping:'widget'},['Shaping'],{Shaping:null}]){const y=invoke('validation_decision',{body:{...body,values:{...values,kind_overrides}}});await assert.rejects(y.result,{status:400});assert.equal(y.calls.length,0);}
 const quick={workflow:'quick_validation_v1',decision:'save',labels:[{term:'Shaping',kind:'process'}],article_kind:'empirical',notes:'',ai_exposure:true,source_access:'not_reported',comparison_basis:'label_terms_and_article_kind',kind_overrides:{Shaping:'principle'}};
 const upstream={...structuredClone(task),saved:{...receipt,workflow:'quick_validation_v1',assessment:quick}};
 assert.deepEqual((await invoke('validation_task',{query:'?task_id='+TASK,value:upstream}).result).data.saved.assessment,quick);
 await assert.rejects(invoke('validation_task',{query:'?task_id='+TASK,value:{...upstream,saved:{...upstream.saved,assessment:{...quick,kind_overrides:{}}}}}).result,{status:503});
});
test('saved reviews may mark held terms that are among the labels',async()=>{
 const quick={workflow:'quick_validation_v1',decision:'save',labels:[{term:'Shaping',kind:'process'}],article_kind:'empirical',notes:'',ai_exposure:true,source_access:'not_reported',comparison_basis:'label_terms_and_article_kind',held_terms:['Shaping']};
 const upstream={...structuredClone(task),saved:{...receipt,workflow:'quick_validation_v1',assessment:quick}};
 assert.deepEqual((await invoke('validation_task',{query:'?task_id='+TASK,value:upstream}).result).data.saved.assessment,quick);
 for(const held_terms of [[],['Other'],'Shaping'])await assert.rejects(invoke('validation_task',{query:'?task_id='+TASK,value:{...upstream,saved:{...upstream.saved,assessment:{...quick,held_terms}}}}).result,{status:503});
});
