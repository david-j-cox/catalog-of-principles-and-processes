// Self-service AI-assisted work is separate from assigned independent coding.
const HASH=/^[a-f0-9]{64}$/, UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SCIENCE=['article_kind','disposition','labels','candidates','empty_reasons','gaps','inspected_coverage'];
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const text=(x,n=20000,empty=false)=>typeof x==='string'&&x.length<=n&&!x.includes('\0')&&(empty||!!x.trim());
const instant=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(x)&&Number.isFinite(Date.parse(x));
const version=x=>Number.isInteger(x)&&x>0&&x<=2147483647;
const local=x=>/file:\/\/|(?:^|[\s"'(])\/(?:Users|home|private|tmp|var|Volumes|mnt|etc)\/|[A-Za-z]:\\/i.test(x);
const safe=x=>{if(x===null||x==='')return true;try{const u=new URL(x);return text(x,2048)&&['http:','https:'].includes(u.protocol)&&!u.username&&!u.password&&u.hostname.includes('.')&&!u.hostname.includes(':')&&!/(?:^|\.)(?:localhost|local)$/.test(u.hostname)&&!/^[\d.]+$/.test(u.hostname);}catch{return false;}};

export async function handleValidation({name,url,body,rpc,fail,uuid,fields}){
 const invalid=()=>fail(400,'INVALID_INPUT','The validation request contains invalid values.');
 const ensure=ok=>{if(!ok)fail(503,'INVALID_VALIDATION_RESPONSE','The validation service returned an invalid response.');};
 const exact=(x,keys,check=invalid)=>{if(!object(x)||keys.some(k=>!Object.hasOwn(x,k))||Object.keys(x).some(k=>!keys.includes(k)))check();};
 function science(x,check=invalid){
  if(!object(x)||!['empirical','simulation','mixed','review','biographical','other','undetermined'].includes(x.article_kind)||!['supported','provisional','insufficient_source','needs_human'].includes(x.disposition)||!Array.isArray(x.labels)||x.labels.length>200||!text(x.inspected_coverage))check();
  for(const l of x.labels){exact(l,['term','kind','role','finding','locator','support'],check);if(!text(l.term,500)||!['process','principle','phenomenon','measure','model'].includes(l.kind)||!['focal','comparison','training'].includes(l.role)||!['implemented','observed'].includes(l.finding)||!text(l.locator,4000)||!text(l.support))check();}
  for(const k of ['candidates','gaps'])if(!Array.isArray(x[k])||x[k].length>200||!x[k].every(v=>text(v,10000)))check();
  exact(x.empty_reasons,['processes','principles','other_tags'],check);if(!Object.values(x.empty_reasons).every(v=>text(v,10000,true)))check();
  return Object.fromEntries(SCIENCE.map(k=>[k,x[k]]));
 }
 function assessment(x){
  exact(x,[...SCIENCE,'evidence','prior_exposure','source_alignment','ai_feedback']);science(x);exact(x.evidence,['basis','locator','source_url','rationale']);exact(x.prior_exposure,['canonical','ai']);
  if(!['full_text','abstract','metadata','not_accessed'].includes(x.evidence.basis)||!text(x.evidence.locator,4000,true)||!text(x.evidence.rationale)||!safe(x.evidence.source_url)||x.evidence.source_url===''||typeof x.prior_exposure.canonical!=='boolean'||x.prior_exposure.ai!==true||!['packet_text','external_source','not_accessed'].includes(x.source_alignment)||!Array.isArray(x.ai_feedback)||x.ai_feedback.length!==2)invalid();
  const passes=new Set();for(const f of x.ai_feedback){exact(f,['pass','review_hash','outcome','rationale']);if(!['A','B'].includes(f.pass)||passes.has(f.pass)||!HASH.test(f.review_hash)||!['agree','disagree','insufficient'].includes(f.outcome)||!text(f.rationale))invalid();passes.add(f.pass);}
 }
 // Optional kind_overrides: reviewer places a selected term under a different type than the vocabulary.
 function overridesOk(o,labels){return object(o)&&Object.keys(o).length<=200&&Object.entries(o).every(([t,k])=>labels.includes(t)&&labelKind(k));}
 function decisionValues(x,check=invalid){exact(x,Object.hasOwn(x||{},'kind_overrides')?['labels','article_kind','notes','kind_overrides']:['labels','article_kind','notes'],check);if(Object.hasOwn(x,'kind_overrides')&&(!Array.isArray(x.labels)||!overridesOk(x.kind_overrides,x.labels)))check();if(!Array.isArray(x.labels)||x.labels.length>200||!x.labels.every(t=>text(t,500))||new Set(x.labels).size!==x.labels.length||!['empirical','simulation','mixed','review','biographical','other','undetermined'].includes(x.article_kind)||!text(x.notes,4000,true))check();}
 function savedAssessment(x){
  if(x?.workflow!=='quick_validation_v1'){assessment(x);return;}
  const keys=['workflow','decision','labels','article_kind','notes','ai_exposure','source_access','comparison_basis'];exact(x,[...keys,...['kind_overrides','held_terms'].filter(k=>Object.hasOwn(x,k))]);
  if(Object.hasOwn(x,'held_terms')&&(!Array.isArray(x.held_terms)||!x.held_terms.length||!Array.isArray(x.labels)||!x.held_terms.every(t=>x.labels.some(l=>l?.term===t))))invalid();
  if(Object.hasOwn(x,'kind_overrides')&&(!Array.isArray(x.labels)||!overridesOk(x.kind_overrides,x.labels.map(l=>l.term))||!Object.keys(x.kind_overrides).length))invalid();
  if(!Array.isArray(x.labels)||!x.labels.every(l=>object(l)&&Object.keys(l).length===2&&labelKind(l.kind)))invalid();
  decisionValues({labels:x.labels.map(l=>l.term),article_kind:x.article_kind,notes:x.notes});
  if(!['save','insufficient'].includes(x.decision)||x.ai_exposure!==true||x.comparison_basis!=='label_terms_and_article_kind'||x.source_access!==(x.decision==='insufficient'?'not_accessed':'not_reported')||x.decision==='insufficient'&&(x.labels.length||x.article_kind!=='undetermined'))invalid();
 }
 function labelKind(x){return ['process','principle','measure','phenomenon','model','apparatus'].includes(x);}
 function receipt(x,id){ensure(object(x)&&UUID.test(x.id)&&UUID.test(x.task_id)&&(!id||id===x.task_id)&&x.phase==='ai_assisted_first'&&['A','B'].includes(x.base_pass)&&['confirmed','changed','insufficient'].includes(x.outcome)&&instant(x.created_at)&&(x.workflow===undefined||x.workflow==='quick_validation_v1'));return Object.fromEntries(['id','task_id','phase','base_pass','outcome','created_at',...(x.workflow?['workflow']:[])].map(k=>[k,x[k]]));}
 function task(x){
  ensure(object(x)&&UUID.test(x.id)&&UUID.test(x.article_id)&&version(x.article_version)&&HASH.test(x.binding_key)&&instant(x.exposed_at)&&typeof x.stale==='boolean');
  ensure(x.access_withdrawn===undefined||typeof x.access_withdrawn==='boolean');
  if(x.access_withdrawn===true){
   ensure(x.stale===true);let saved=null;
   if(x.saved!==null){saved=receipt(x.saved,x.id);try{savedAssessment(x.saved.assessment);ensure((x.saved.workflow??null)===(x.saved.assessment.workflow??null));}catch{ensure(false);}saved.assessment=x.saved.assessment;}
   return{id:x.id,article_id:x.article_id,article_version:x.article_version,binding_key:x.binding_key,exposed_at:x.exposed_at,stale:true,access_withdrawn:true,saved};
  }
  ensure(object(x.citation)&&x.citation.id===x.article_id&&text(x.citation.title,4000)&&safe(x.citation.url??null));
  const citation=Object.fromEntries(['id','title','authors','year','journal','volume','issue','pages','url','doi'].map(k=>[k,x.citation[k]??null])),s=x.source,m=x.method,b=x.bindings;
  for(const [key,item] of Object.entries(citation)) ensure(item===null||text(item,10000,true)||(typeof item==='number'&&Number.isFinite(item))||(key==='authors'&&Array.isArray(item)&&item.length<=100&&item.every(author=>text(author,500,true))));
  ensure(object(s)&&safe(s.url)&&['full_text','ocr_text','verified_abstract','stored_abstract','title_only','unavailable'].includes(s.tier)&&text(s.coverage)&&!local(s.coverage)&&object(s.redistribution)&&typeof s.redistribution.allowed==='boolean'&&(s.redistribution.license===null||text(s.redistribution.license,2000))&&(!s.redistribution.allowed||text(s.redistribution.license,2000)));
  const source={url:s.url,tier:s.tier,coverage:s.coverage,redistribution:{allowed:s.redistribution.allowed,license:s.redistribution.license}};
  if(s.redistribution.allowed&&s.text!=null){ensure(text(s.text,2000000));source.text=s.text;}
  ensure(object(m)&&text(m.protocol,200000)&&object(m.vocabulary)&&object(m.codebook)&&JSON.stringify(m.vocabulary).length<=1000000&&JSON.stringify(m.codebook).length<=1000000&&Object.values(m.vocabulary).every(kind=>['process','principle','measure','phenomenon','model','apparatus'].includes(kind)));
  ensure(object(b)&&b.uuid===x.article_id&&b.title===citation.title&&b.article_version===x.article_version&&b.evidence_tier===s.tier&&['evidence_hash','citation_hash','vocabulary_hash','protocol_hash','codebook_hash'].every(k=>HASH.test(b[k])));
  ensure(Array.isArray(x.ai_assessments)&&x.ai_assessments.length===2);const passes=new Set();
  const ai_assessments=x.ai_assessments.map(a=>{ensure(object(a)&&['A','B'].includes(a.pass)&&!passes.has(a.pass)&&HASH.test(a.review_hash));passes.add(a.pass);const review=science(a.review,()=>ensure(false));ensure(!local(JSON.stringify(review)));return{pass:a.pass,review_hash:a.review_hash,review};});
  let saved=null;if(x.saved!==null){saved=receipt(x.saved,x.id);try{savedAssessment(x.saved.assessment);ensure((x.saved.workflow??null)===(x.saved.assessment.workflow??null));}catch{ensure(false);}saved.assessment=x.saved.assessment;}
  return{id:x.id,article_id:x.article_id,article_version:x.article_version,binding_key:x.binding_key,citation,source,method:{protocol:m.protocol,codebook:m.codebook,vocabulary:m.vocabulary},bindings:Object.fromEntries(['uuid','title','article_version','evidence_tier','evidence_hash','citation_hash','vocabulary_hash','protocol_hash','codebook_hash'].map(k=>[k,b[k]])),exposed_at:x.exposed_at,stale:x.stale,ai_assessments,saved};
 }
 const allowed=name==='validation_task'?['task_id']:[];if([...url.searchParams.keys()].some(k=>!allowed.includes(k)||url.searchParams.getAll(k).length!==1))invalid();
 if(name==='validation_stats'){const s=await rpc('validation_stats');ensure(object(s)&&['completed','confirmed','changed','insufficient','articles'].every(k=>Number.isSafeInteger(s[k])&&s[k]>=0)&&s.completed===s.confirmed+s.changed+s.insufficient&&s.articles<=s.completed);return{data:Object.fromEntries(['completed','confirmed','changed','insufficient','articles'].map(k=>[k,s[k]])),status:200};}
 if(name==='validation_task'){const id=uuid(url.searchParams.get('task_id')),t=task(await rpc('validation_task',{p_task_id:id}));ensure(t.id===id);return{data:t,status:200};}
 if(name==='validation_next'){fields(body,[]);const x=await rpc('claim_validation_task');return{data:{task:x===null?null:task(x)},status:200};}
 if(name==='validation_decision'){
  fields(body,['taskId','bindingKey','articleVersion','values','decision','requestId']);
  const id=uuid(body.taskId),request=uuid(body.requestId);if(!HASH.test(body.bindingKey||'')||!version(body.articleVersion)||!['save','insufficient'].includes(body.decision))invalid();decisionValues(body.values);
  if(body.decision==='insufficient'&&(body.values.labels.length||body.values.article_kind!=='undetermined'))invalid();
  const saved=receipt(await rpc('save_validation_decision',{p_task_id:id,p_binding_key:body.bindingKey,p_article_version:body.articleVersion,p_values:body.values,p_decision:body.decision,p_request_id:request}),id);ensure(saved.workflow==='quick_validation_v1'&&saved.base_pass==='A');return{data:saved,status:201};
 }
 if(name!=='validation_assessment')invalid();fields(body,['taskId','bindingKey','articleVersion','basePass','assessment','requestId']);
 const id=uuid(body.taskId),request=uuid(body.requestId);if(!HASH.test(body.bindingKey||'')||!version(body.articleVersion)||!['A','B'].includes(body.basePass))invalid();assessment(body.assessment);
 const saved=receipt(await rpc('save_validation_assessment',{p_task_id:id,p_binding_key:body.bindingKey,p_article_version:body.articleVersion,p_base_pass:body.basePass,p_assessment:body.assessment,p_request_id:request}),id);ensure(saved.base_pass===body.basePass);return{data:saved,status:201};
}
