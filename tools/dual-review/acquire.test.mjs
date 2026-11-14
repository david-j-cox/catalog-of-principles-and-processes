import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {acquire} from './acquire.mjs';

async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'catalog-acquire-test-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 await fs.mkdir(path.join(root,'evidence'));
 const articles=[{id:'one',title:'Choice and responding',doi:'10.1234/choice',pmid:'12345',abstract:'Stored unverified wrong text',excluded:'review'}];
 await fs.writeFile(path.join(root,'data.json'),JSON.stringify(articles));
 await fs.writeFile(path.join(root,'evidence/index.json'),JSON.stringify({one:{tier:'stored_abstract',source:'catalog',text:'old.txt'}}));
 return root;
}
function xml({title='Choice and responding',doi='10.1234/choice',abstract='Responding increased during treatment.'}={}){
 return `<?xml version="1.0"?><PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>12345</PMID><Article><ArticleTitle>${title}</ArticleTitle>${abstract===null?'':`<Abstract><AbstractText>${abstract}</AbstractText></Abstract>`}</Article></MedlineCitation><PubmedData><ArticleIdList><ArticleId IdType="pubmed">12345</ArticleId><ArticleId IdType="doi">${doi}</ArticleId></ArticleIdList></PubmedData></PubmedArticle></PubmedArticleSet>`;
}
const fetchXml=(opts)=>async()=>new Response(xml(opts),{headers:{'content-type':'application/xml'}});

test('default dry-run has no network or filesystem mutations and includes reviewed article kinds',async t=>{
 const root=await fixture(t),before=await fs.readFile(path.join(root,'evidence/index.json'),'utf8');
 let calls=0;const result=await acquire({root,fetchImpl:async()=>{calls++;throw Error('unexpected');}});
 assert.equal(result.selected.length,1);assert.equal(calls,0);
 assert.equal(await fs.readFile(path.join(root,'evidence/index.json'),'utf8'),before);
 await assert.rejects(fs.stat(path.join(root,'evidence/dual-review')),{code:'ENOENT'});
});

test('primary abstract replaces pointer without concatenating catalog prose; raw immutable receipts retained',async t=>{
 const root=await fixture(t),original=await fs.readFile(path.join(root,'data.json'),'utf8');
 const result=await acquire({root,execute:true,fetchImpl:fetchXml()});
 assert.equal(result.upgraded,1);
 const index=JSON.parse(await fs.readFile(path.join(root,'evidence/index.json'),'utf8'));
 const text=await fs.readFile(path.join(root,index.one.text),'utf8');
 assert.match(text,/Responding increased/);assert.doesNotMatch(text,/Stored unverified wrong/);
 const receipt=JSON.parse(await fs.readFile(path.join(root,result.results[0].receipt),'utf8'));
 assert.equal(receipt.previous_index_entry.source,'catalog');assert.equal(receipt.captures[0].complete,true);
 assert.match(await fs.readFile(path.join(root,receipt.captures[0].path),'utf8'),/PubmedArticleSet/);
 assert.equal(await fs.readFile(path.join(root,'data.json'),'utf8'),original);
 const next=await acquire({root});assert.equal(next.selected.length,0);
});

for(const [name,fetchImpl] of [['title mismatch',fetchXml({title:'Different article'})],['DOI mismatch',fetchXml({doi:'10.1234/other'})],['no abstract',fetchXml({abstract:null})],['network failure',async()=>{throw Error('offline');}]]){
 test(`${name} preserves old evidence and remains retryable`,async t=>{
  const root=await fixture(t),before=await fs.readFile(path.join(root,'evidence/index.json'),'utf8');
  const result=await acquire({root,execute:true,fetchImpl});assert.equal(result.upgraded,0);
  assert.equal(await fs.readFile(path.join(root,'evidence/index.json'),'utf8'),before);
  assert.equal((await acquire({root})).selected.length,1);
  const receipt=JSON.parse(await fs.readFile(path.join(root,result.results[0].receipt),'utf8'));assert.equal(receipt.promotion_prepared,false);
 });
}

test('identifier conflicts prevent dispatch; duplicates and front matter excluded',async t=>{
 const root=await fixture(t),file=path.join(root,'data.json');
 const articles=JSON.parse(await fs.readFile(file,'utf8'));
 articles.push({...articles[0],id:'duplicate',excluded:'duplicate'},{...articles[0],id:'front',excluded:'front-matter'});
 await fs.writeFile(file,JSON.stringify(articles));
 await fs.writeFile(path.join(root,'evidence/ids.json'),JSON.stringify({one:{doi:'10.1234/conflict'}}));
 assert.deepEqual((await acquire({root})).selected,[]);
});

test('existing lock prevents simultaneous acquisition',async t=>{
 const root=await fixture(t);
 await fs.mkdir(path.join(root,'evidence/dual-review/sources/acquisition.lock'),{recursive:true});
 await assert.rejects(acquire({root,execute:true,fetchImpl:fetchXml()}),{code:'EEXIST'});
});
