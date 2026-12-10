import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {schema} from './run.mjs';
const root=new URL('../../',import.meta.url);
const vocabulary=JSON.parse(fs.readFileSync(new URL('.validation/label_kinds.json',root))).kinds;
const codebook=JSON.parse(fs.readFileSync(new URL('docs/corpus-review/codebook.json',root)));
const kinds=['process','principle','phenomenon','measure','model'];
const tiers=['full_text','ocr_text','verified_abstract'];
const dispositions=['supported','provisional','insufficient_source','needs_human'];
const findings=['implemented','observed'];
const methodHashes={vocabulary_hash:'a'.repeat(64),protocol_hash:'b'.repeat(64),codebook_hash:'c'.repeat(64)};
const uuids=JSON.parse(fs.readFileSync(new URL('data.json',root))).filter(r=>!['duplicate','front-matter'].includes(r.excluded)).slice(0,20).map(r=>r.id);
const packet={vocabulary,codebook,assignment:{uuids,pass:'A',assignment_id:'00000000-0000-4000-8000-000000000001',...methodHashes},records:uuids.map((uuid,n)=>({uuid,...methodHashes,evidence_hash:(n+1).toString(16).padStart(64,'0'),citation_hash:(n+101).toString(16).padStart(64,'0')}))};
const generated=schema(packet,'codex-00000000-0000-4000-8000-000000000002');
const base={uuid:uuids[0],title:'Synthetic evidence fixture, no scientific assessment',pass:'A',assignment_id:packet.assignment.assignment_id,
 reviewer_id:'codex-00000000-0000-4000-8000-000000000002',evidence_hash:packet.records[0].evidence_hash,citation_hash:packet.records[0].citation_hash,...methodHashes,
 evidence_tier:'full_text',article_kind:'empirical',disposition:'provisional',labels:[],candidates:[],empty_reasons:{processes:'Fixture empty category.',principles:'Fixture empty category.',other_tags:'Fixture empty category.'},gaps:['Synthetic source and criteria gaps explicitly recorded.'],inspected_coverage:'Synthetic fixture only.'};
const label=(term,kind,finding)=>({term,kind,finding,role:'focal',locator:'Fixture section.',support:'Synthetic fixture support.'});

// A general evaluator for the exact JSON Schema primitives emitted here. The
// scientific oracle below is the unchanged Python validator, not this builder.
function accepts(s,value,root=s.$defs?s:generated){
 if(s.$ref){assert.ok(s.$ref.startsWith('#/$defs/'));return accepts(root.$defs[s.$ref.slice('#/$defs/'.length)],value,root);}
 if(s.anyOf&&!s.anyOf.some(branch=>accepts(branch,value,root)))return false;
 if(s.enum&&!s.enum.includes(value))return false;
 if(s.type==='string')return typeof value==='string'&&(!s.pattern||new RegExp(s.pattern).test(value));
 if(s.type==='array')return Array.isArray(value)&&(s.minItems===undefined||value.length>=s.minItems)&&(s.maxItems===undefined||value.length<=s.maxItems)&&value.every(item=>accepts(s.items,item,root));
 if(s.type==='object')return value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  (s.required||[]).every(key=>Object.hasOwn(value,key))&&
  (s.additionalProperties!==false||Object.keys(value).every(key=>Object.hasOwn(s.properties,key)))&&
  Object.entries(s.properties).every(([key,child])=>!Object.hasOwn(value,key)||accepts(child,value[key],root));
 return true;
}

test('all225 canonical terms/kinds/dispositions/findings/usable tiers match the unchanged Python validator',()=>{
 assert.equal(Object.keys(vocabulary).length,225);
 const edges=[];
 for(const article_kind of ['review','biographical','other','undetermined'])for(const evidence_tier of tiers)for(const disposition of dispositions)
  for(const labels of [[],[label('Extinction','process','implemented')]])edges.push({...base,article_kind,evidence_tier,disposition,labels});
 for(const article_kind of ['empirical','simulation','mixed','review','biographical','other','undetermined'])for(const evidence_tier of ['stored_abstract','title_only','unavailable'])for(const disposition of dispositions)
  for(const labels of [[],[label('Extinction','process','implemented')]])edges.push({...base,article_kind,evidence_tier,disposition,labels});
 const script=`import sys,json,itertools\nfrom pathlib import Path\nsys.path.insert(0,str(Path.cwd()/'tools/dual-review'))\nfrom review import Review\np=json.load(sys.stdin); r=object.__new__(Review);r.vocab=p['vocabulary'];r.codebook=p['codebook']\ndef valid(row):\n try:r.validate(row,p['assignment'],source=row);return '1'\n except (ValueError,KeyError,TypeError):return '0'\nbits=[]\nfor term,kind,disposition,finding,tier in itertools.product(p['vocabulary'],p['kinds'],p['dispositions'],p['findings'],p['tiers']):\n row=dict(p['base'],disposition=disposition,evidence_tier=tier,labels=[dict(term=term,kind=kind,role='focal',finding=finding,locator='Fixture section.',support='Synthetic fixture support.')]);bits.append(valid(row))\nprint(json.dumps({'matrix':''.join(bits),'edges':''.join(valid(row) for row in p['edges'])}))\n`;
 const oracle=spawnSync('python3',['-c',script],{cwd:root,encoding:'utf8',input:JSON.stringify({vocabulary,codebook,kinds,dispositions,findings,tiers,base,assignment:packet.assignment,edges}),maxBuffer:1024*1024});
 assert.equal(oracle.status,0,oracle.stderr);const expected=JSON.parse(oracle.stdout),rowSchema=generated.properties.reviews.items;
 let index=0,allowed=0,prohibited=0;
 for(const term of Object.keys(vocabulary))for(const kind of kinds)for(const disposition of dispositions)for(const finding of findings)for(const evidence_tier of tiers){
  const row={...base,disposition,evidence_tier,labels:[label(term,kind,finding)]},actual=accepts(rowSchema,row),wanted=expected.matrix[index++]==='1';
  assert.equal(actual,wanted,`${term}/${kind}/${disposition}/${finding}/${evidence_tier}`);actual?allowed++:prohibited++;
 }
 assert.equal(index,27000);assert.ok(allowed>0&&prohibited>allowed);
 edges.forEach((row,index)=>assert.equal(accepts(rowSchema,row),expected.edges[index]==='1',`edge ${row.article_kind}/${row.evidence_tier}/${row.disposition}/${row.labels.length}`));
 assert.equal(edges.length,264);
 const rows=uuids.map(uuid=>({...base,uuid}));assert.equal(accepts(generated,{reviews:rows}),true);
 assert.equal(accepts(generated,{reviews:rows.slice(1)}),false);assert.equal(accepts(generated,{reviews:[...rows,base]}),false);
});

test('criteria presence/holds and observed-result rules handle small/empty eligibility partitions without enum explosion',()=>{
 const small={...packet,vocabulary:{Covered:'principle',Missing:'measure',Empty:'model',Held:'phenomenon'},codebook:{labels:{Covered:{criteria:'fixture'},Empty:{},Held:{unresolved_boundary:true}}}};
 const s=schema(small,base.reviewer_id).properties.reviews.items;
 for(const disposition of dispositions){
  for(const [term,kind]of Object.entries(small.vocabulary))for(const finding of findings){
   const actual=accepts(s,{...base,disposition,labels:[label(term,kind,finding)]});
   assert.equal(actual,term!=='Held'&&(disposition!=='supported'||term==='Covered')&&(kind!=='principle'||finding==='observed'),`${term}/${disposition}/${finding}`);
  }
 }
 const held=schema({...small,vocabulary:{Held:'phenomenon'}},base.reviewer_id);
 assert.equal(accepts(held.properties.reviews.items,{...base,labels:[]}),true);
 assert.equal(accepts(held.properties.reviews.items,{...base,labels:[label('Held','phenomenon','observed')]}),false);
 assert.equal(JSON.stringify(held).includes('"anyOf":[]'),false);assert.equal(JSON.stringify(held).includes('"enum":[]'),false);
 assert.equal(generated.properties.reviews.items.anyOf.length,7);
 assert.ok(Buffer.byteLength(JSON.stringify(generated))<46200,'compact schema must remain below previous20-record size');
});

test('each shared method binding is exact in all seven branches, including empty source-limited rows',()=>{
 const branches=generated.properties.reviews.items.anyOf;assert.equal(branches.length,7);
 for(const branch of branches){
  const valid={...base,evidence_tier:branch.properties.evidence_tier.enum[0],article_kind:branch.properties.article_kind.enum[0],disposition:branch.properties.disposition.enum[0]};
  assert.equal(accepts(branch,valid),true);
  for(const [key,value]of Object.entries(methodHashes)){
   assert.deepEqual(branch.properties[key],{type:'string',enum:[value]});
   for(const wrong of ['d'.repeat(64),value.slice(1),null])assert.equal(accepts(branch,{...valid,[key]:wrong}),false,`${key}/${valid.evidence_tier}/${valid.disposition}`);
   assert.equal(accepts(generated.properties.reviews.items,{...valid,[key]:'d'.repeat(64)}),false,'another branch cannot admit a wrong method hash');
  }
 }
 const previous=structuredClone(generated);delete previous.$defs;for(const row of previous.properties.reviews.items.anyOf){row.properties.uuid={type:'string',enum:uuids};for(const key of ['citation_hash','evidence_hash'])row.properties[key]={type:'string',pattern:'^[a-f0-9]{64}$'};}
 assert.equal(Buffer.byteLength(JSON.stringify(previous)),34483);
 const old=structuredClone(generated);for(const row of old.properties.reviews.items.anyOf)for(const key of Object.keys(methodHashes))row.properties[key]={type:'string',pattern:'^[a-f0-9]{64}$'};
 for(const row of old.properties.reviews.items.anyOf){row.properties.uuid={type:'string',enum:uuids};for(const key of ['citation_hash','evidence_hash'])row.properties[key]={type:'string',pattern:'^[a-f0-9]{64}$'};}delete old.$defs;
 assert.equal(Buffer.byteLength(JSON.stringify(old)),33454);assert.equal(Buffer.byteLength(JSON.stringify(previous))-Buffer.byteLength(JSON.stringify(old)),1029);
});

test('shared UUID definitions avoid enum explosion through the maximum100-record packet',()=>{
 const extra=Array.from({length:80},(_,n)=>({uuid:`e0000000-0000-4000-8000-${String(n).padStart(12,'0')}`,...methodHashes,evidence_hash:(n+201).toString(16).padStart(64,'0'),citation_hash:(n+401).toString(16).padStart(64,'0')}));
 const records=[...packet.records,...extra],large=schema({...packet,assignment:{...packet.assignment,uuids:records.map(r=>r.uuid)},records},base.reviewer_id);
 let enums=0;const count=value=>{if(value&&typeof value==='object'){if(Array.isArray(value.enum))enums+=value.enum.length;Object.values(value).forEach(count);}};count(large);
 assert.ok(enums<=1000,`actual enum count${enums}`);assert.equal(large.$defs.uuid.enum.length,100);
 assert.equal(accepts(large,{reviews:records.map(record=>({...base,...record}))}),true);
 for(const row of large.properties.reviews.items.anyOf)assert.deepEqual(row.properties.uuid,{$ref:'#/$defs/uuid'});
 for(const transform of [p=>p.records.pop(),p=>p.records[1].uuid=p.records[0].uuid,p=>p.records[1].uuid='outside',p=>p.assignment.uuids.push('outside')]){const bad=structuredClone(packet);transform(bad);assert.throws(()=>schema(bad,base.reviewer_id),/record UUIDs/);}
});

test('schema rejects missing, malformed, or mixed assignment/record method bindings instead of inferring defaults',()=>{
 for(const key of Object.keys(methodHashes)){
  for(const value of [undefined,null,'a'.repeat(63),'a'.repeat(65),'A'.repeat(64),'g'.repeat(64),123,{}]){
   const bad=structuredClone(packet);if(value===undefined)delete bad.assignment[key];else bad.assignment[key]=value;
   for(const row of bad.records)row[key]=value;
   assert.throws(()=>schema(bad,base.reviewer_id),new RegExp(key),`${key}/${String(value)}`);
  }
  const mixed=structuredClone(packet);mixed.records.at(-1)[key]='d'.repeat(64);assert.throws(()=>schema(mixed,base.reviewer_id),new RegExp(key));
  const missing=structuredClone(packet);delete missing.records.at(-1)[key];assert.throws(()=>schema(missing,base.reviewer_id),new RegExp(key));
  const assignmentMismatch=structuredClone(packet);assignmentMismatch.assignment[key]='d'.repeat(64);assert.throws(()=>schema(assignmentMismatch,base.reviewer_id),new RegExp(key));
 }
 for(const records of [[],null,undefined])assert.throws(()=>schema({...packet,records},base.reviewer_id),/nonempty packet records/);
 for(const record of [null,[],123,'unknown'])assert.throws(()=>schema({...packet,records:[...packet.records,record]},base.reviewer_id),/shared assignment binding/);
});

test('distinct article citation/evidence hashes remain schema-valid and Python exact binding checks remain authoritative',()=>{
 const rows=[{...base},{...base,uuid:uuids[1],evidence_hash:packet.records[1].evidence_hash,citation_hash:packet.records[1].citation_hash}];
 for(const row of rows)assert.equal(accepts(generated.properties.reviews.items,row),true);
 const cases=[];for(const source of rows){cases.push({row:source,source,valid:true});for(const key of ['citation_hash','evidence_hash']){const wrong=packet.records.find(record=>record[key]!==source[key])[key];const swapped={...source,[key]:wrong};assert.equal(accepts(generated.properties.reviews.items,swapped),true,'packet membership does not prove UUID ownership');cases.push({row:swapped,source,valid:false});assert.equal(accepts(generated.properties.reviews.items,{...source,[key]:'f'.repeat(64)}),false);}}
 const script=`import sys,json\nfrom pathlib import Path\nsys.path.insert(0,str(Path.cwd()/'tools/dual-review'))\nfrom review import Review\np=json.load(sys.stdin);r=object.__new__(Review);r.vocab=p['vocabulary'];r.codebook=p['codebook'];out=[]\nfor case in p['cases']:\n try:r.validate(case['row'],p['assignment'],source=case['source']);out.append(True)\n except (ValueError,KeyError,TypeError):out.append(False)\nprint(json.dumps(out))\n`;
 const oracle=spawnSync('python3',['-c',script],{cwd:root,encoding:'utf8',input:JSON.stringify({vocabulary,codebook,assignment:packet.assignment,cases})});assert.equal(oracle.status,0,oracle.stderr);assert.deepEqual(JSON.parse(oracle.stdout),cases.map(c=>c.valid));
 const more=Array.from({length:20},(_,n)=>({uuid:`e0000000-0000-4000-8000-${String(n).padStart(12,'0')}`,...methodHashes,evidence_hash:(n+201).toString(16).padStart(64,'0'),citation_hash:(n+301).toString(16).padStart(64,'0')}));
 const many=schema({...packet,assignment:{...packet.assignment,uuids:[...uuids,...more.map(row=>row.uuid)]},records:[...packet.records,...more]},base.reviewer_id);
 assert.equal(many.properties.reviews.items.anyOf.length,7);for(const row of many.properties.reviews.items.anyOf)for(const key of Object.keys(methodHashes))assert.deepEqual(row.properties[key],{type:'string',enum:[methodHashes[key]]});
});

test('packet hash definitions reject malformed inputs and mistyped hashes without per-article branches',()=>{
 for(const key of ['citation_hash','evidence_hash']){
  assert.equal(generated.$defs[key].enum.length,20);
  for(const bad of [undefined,null,'a'.repeat(63),'A'.repeat(64),'g'.repeat(64),17]){
   const broken=structuredClone(packet);broken.records[3][key]=bad;assert.throws(()=>schema(broken,base.reviewer_id),new RegExp(key));
  }
  for(const branch of generated.properties.reviews.items.anyOf){
   const valid={...base,evidence_tier:branch.properties.evidence_tier.enum[0],article_kind:branch.properties.article_kind.enum[0],disposition:branch.properties.disposition.enum[0]};
   assert.equal(accepts(branch,valid),true);
   assert.equal(accepts(branch,{...valid,[key]:'f'.repeat(64)}),false);
  }
 }
 const duplicated=structuredClone(packet);duplicated.records[1].evidence_hash=duplicated.records[0].evidence_hash;
 assert.equal(schema(duplicated,base.reviewer_id).$defs.evidence_hash.enum.length,19,'identical real source hashes remain permitted');
 assert.equal(generated.properties.reviews.items.anyOf.length,7);
});
