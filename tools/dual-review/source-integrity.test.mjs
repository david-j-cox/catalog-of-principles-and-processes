import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';
import {verifyIndexedSource,fingerprint,sha,integrityHold} from './source-integrity.mjs';
import {requestedIdentity} from '../corpus/pubmed.mjs';import {acquire} from './acquire.mjs';
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'catalog-integrity-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 await fs.mkdir(path.join(root,'evidence'));const article={id:'one',title:'Synthetic source title',doi:'10.1234/one'};
 await fs.writeFile(path.join(root,'data.json'),JSON.stringify([article]));await fs.writeFile(path.join(root,'evidence/index.json'),'{}');
 return{root,article};
}
const evidence=(text='Synthetic unchanged primary source.')=>({sources:[{text,content_hash:sha(text),url:'https://primary.example/one',evidence_basis:'verified_abstract',identity:{verified:true},truncated:false}],gaps:[],attempts:[]});
const json=async file=>JSON.parse(await fs.readFile(file,'utf8'));

test('modern proof, current identity and exact source bytes must all agree without mutating originals',async t=>{
 const{root,article}=await fixture(t);const first=await acquire({root,execute:true,collector:async()=>evidence()});
 const item=(await json(path.join(root,'evidence/index.json'))).one;
 assert.equal((await verifyIndexedSource({root,article,item})).status,'modern_receipt_validated');
 assert.equal(await integrityHold({root,article:{...article,title:'Another title'},item}),'current_identity_hash_mismatch');
 assert.equal(await integrityHold({root,article,item,metadata:{pmid:'123'}}),'current_identity_hash_mismatch');
 const receiptPath=path.join(root,first.results[0].receipt),receipt=await json(receiptPath),saved=await fs.readFile(receiptPath);
 receipt.evidence.sources[0].text='Changed saved source';await fs.writeFile(receiptPath,JSON.stringify(receipt));
 assert.equal(await integrityHold({root,article,item}),'verified_acquisition_source_mismatch');
 await fs.writeFile(receiptPath,saved);await fs.writeFile(path.join(root,item.text),'Changed indexed bytes');
 assert.equal(await integrityHold({root,article,item}),'indexed_file_sha256_mismatch');
 assert.deepEqual((await json(path.join(root,'evidence/index.json'))).one,item);
});

for(const provider of ['pubmed','crossref','pmc'])test(`${provider} refuses promotion when rolling identity changes during collection`,async t=>{
 const{root}=await fixture(t);await fs.writeFile(path.join(root,'evidence/ids.json'),JSON.stringify({one:{pmid:'123',pmcid:'PMC123'}}));
 const before=await fs.readFile(path.join(root,'evidence/index.json'));
 await assert.rejects(acquire({root,provider,execute:true,collector:async()=>{
  if(provider==='pubmed'){const rows=await json(path.join(root,'data.json'));rows[0].title='Different current title';await fs.writeFile(path.join(root,'data.json'),JSON.stringify(rows));}
  else await fs.writeFile(path.join(root,'evidence/ids.json'),JSON.stringify({one:{pmid:provider==='crossref'?'456':'123',pmcid:provider==='pmc'?'PMC456':'PMC123'}}));
  return evidence();
 }}),/Catalog identity or citation changed/);
 assert.deepEqual(await fs.readFile(path.join(root,'evidence/index.json')),before);
 const names=await fs.readdir(path.join(root,'evidence/dual-review/sources'));
 const receipt=await json(path.join(root,'evidence/dual-review/sources',names.find(x=>x.endsWith('.json'))));
 assert.equal(receipt.error,'catalog_identity_or_citation_changed');assert.equal(receipt.promotion_prepared,false);
});

test('obsolete verified identity reopens recovery and fresh proof changes binding even for identical text',async t=>{
 const{root,article}=await fixture(t);const first=await acquire({root,execute:true,collector:async()=>evidence()});
 const before=(await json(path.join(root,'evidence/index.json'))).one,originalReceipt=await fs.readFile(path.join(root,first.results[0].receipt));
 await fs.writeFile(path.join(root,'data.json'),JSON.stringify([{...article,title:'Corrected source identity'}]));
 const plan=await acquire({root});assert.equal(plan.selected.length,1);assert.equal(plan.selected[0].source_integrity_hold,'current_identity_hash_mismatch');
 const next=await acquire({root,execute:true,collector:async()=>evidence()});assert.equal(next.upgraded,1);
 const after=(await json(path.join(root,'evidence/index.json'))).one;
 assert.equal(after.sha256,before.sha256);assert.notEqual(after.identity_hash,before.identity_hash);
 assert.deepEqual(await fs.readFile(path.join(root,first.results[0].receipt)),originalReceipt);
 assert.deepEqual((await json(path.join(root,next.results[0].receipt))).previous_index_entry,before);
 assert.equal((await acquire({root})).selected.length,0);
});

test('corrupted cache is preserved while fresh primary bytes get a new immutable path',async t=>{
 const{root}=await fixture(t);await acquire({root,execute:true,collector:async()=>evidence()});
 const before=(await json(path.join(root,'evidence/index.json'))).one;await fs.writeFile(path.join(root,before.text),'Corrupted original cache');
 assert.equal((await acquire({root})).selected[0].source_integrity_hold,'indexed_file_sha256_mismatch');
 const next=await acquire({root,execute:true,collector:async()=>evidence()});assert.equal(next.upgraded,1);
 const after=(await json(path.join(root,'evidence/index.json'))).one;
 assert.notEqual(after.text,before.text);assert.equal(await fs.readFile(path.join(root,before.text),'utf8'),'Corrupted original cache');
 assert.equal(sha(await fs.readFile(path.join(root,after.text))),after.sha256);
});

test('legacy continuity remains explicitly distinct from modern primary verification',async t=>{
 const{root,article}=await fixture(t);const text='Pinned legacy source',item={tier:'full_text',source:'legacy_library',text:'legacy.txt',sha256:sha(text)};
 await fs.writeFile(path.join(root,item.text),text);
 const legacyBaseline={schema_version:1,purpose:'legacy_continuity_not_primary_verification',entries:{one:{index_hash:fingerprint(item),file_sha256:item.sha256,requested_identity:requestedIdentity(article)}}};
 assert.equal((await verifyIndexedSource({root,article,item})).status,'legacy_without_identity_continuity');
 assert.equal((await verifyIndexedSource({root,article,item,legacyBaseline})).status,'legacy_continuity_only');
 assert.equal(await integrityHold({root,article:{...article,pmid:'123'},item,legacyBaseline}),'legacy_identity_differs_from_continuity_baseline');
 assert.equal(item.tier,'full_text');assert.equal(item.acquisition_receipt,undefined);
});


test('original v1 PubMed receipt without provider and exact UTF8 BOM bytes remain valid',async t=>{
 const{root,article}=await fixture(t);const result=await acquire({root,execute:true,collector:async()=>evidence('\ufeffSynthetic complete primary source.')});
 const item=(await json(path.join(root,'evidence/index.json'))).one,file=path.join(root,result.results[0].receipt),receipt=await json(file);
 delete receipt.provider;await fs.writeFile(file,JSON.stringify(receipt));
 assert.equal((await verifyIndexedSource({root,article,item})).status,'modern_receipt_validated');
 assert.equal((await acquire({root})).selected.length,0);
});
