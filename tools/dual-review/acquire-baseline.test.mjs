import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import syncFs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {acquire} from './acquire.mjs';
import {requestedIdentity} from '../corpus/pubmed.mjs';
import {fingerprint} from './source-integrity.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),json=x=>JSON.stringify(x,null,2)+'\n';
const xml=body=>`<pmc-articleset><article><front><article-meta><article-id pub-id-type="doi">10.1234/choice</article-id><article-id pub-id-type="pmid">12345</article-id><article-id pub-id-type="pmc">54321</article-id><title-group><article-title>Choice and responding</article-title></title-group><abstract><p>Original primary abstract.</p></abstract></article-meta></front><body>${body??'<p>Complete located primary body. FINAL-SENTINEL.</p>'}</body></article></pmc-articleset>`;
async function read(p){return JSON.parse(await fs.readFile(p,'utf8'));}
async function pin(f,change=x=>x){
 const entry=(await read(path.join(f.root,'evidence/index.json'))).one,known=(await read(path.join(f.root,'evidence/ids.json'))).one;
 f.baseline=change({schema_version:1,purpose:'legacy_continuity_not_primary_verification',entries:{one:{index_hash:fingerprint(entry),file_sha256:entry.sha256,requested_identity:requestedIdentity({...f.article,metadata:known})}}});
 const raw=json(f.baseline);await fs.writeFile(path.join(f.root,'baseline.json'),raw);f.legacySourceBaseline='baseline.json';f.legacySourceBaselineSha256=sha(raw);
}
async function fixture(t){
 const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'catalog-old-pmc-baseline-')));t.after(()=>fs.rm(root,{recursive:true,force:true}));await fs.mkdir(path.join(root,'evidence'));
 const article={id:'one',title:'Choice and responding',doi:'10.1234/choice',pmid:'12345'},text='Original immutable verified abstract.',prior={tier:'verified_abstract',source:'legacy:primary',text:'old.txt',sha256:sha(text)};
 await fs.writeFile(path.join(root,'data.json'),json([article]));await fs.writeFile(path.join(root,'evidence/ids.json'),json({one:{pmcid:'PMC54321'}}));await fs.writeFile(path.join(root,'evidence/index.json'),json({one:prior}));await fs.writeFile(path.join(root,'old.txt'),text);
 const f={root,article,prior,text,provider:'pmc',upgradeVerifiedAbstracts:true};await pin(f);return f;
}
async function unchanged(f,before){assert.deepEqual(await fs.readFile(path.join(f.root,'evidence/index.json')),before);assert.equal(await fs.readFile(path.join(f.root,'old.txt'),'utf8'),f.text);}
async function receipt(f,result){return read(path.join(f.root,result.results[0].receipt));}

test('old PMC upgrade explicitly pins path+SHA in dry run and actual CLI without requests or writes',async t=>{
 const f=await fixture(t),before=await fs.readFile(path.join(f.root,'evidence/index.json'));let calls=0;
 const plan=await acquire({...f,fetchImpl:async()=>{calls++;throw Error('No request in dry run');}});assert.equal(plan.selected.length,1);assert.equal(plan.mode,'verified_abstract_to_full_text');assert.deepEqual(plan.legacy_source_baseline,{path:'baseline.json',sha256:f.legacySourceBaselineSha256});assert.equal(calls,0);
 const {stdout}=await promisify(execFile)(process.execPath,[fileURLToPath(new URL('./acquire.mjs',import.meta.url)),'--root',f.root,'--provider','pmc','--upgrade-verified-abstracts','--legacy-source-baseline','baseline.json','--legacy-source-baseline-sha256',f.legacySourceBaselineSha256]);assert.deepEqual(JSON.parse(stdout).legacy_source_baseline,plan.legacy_source_baseline);await unchanged(f,before);
 await assert.rejects(fs.lstat(path.join(f.root,'evidence/dual-review/sources')),{code:'ENOENT'});
});

test('old PMC explicit baseline preserves exact originals and binds successful synthetic full-text receipt',async t=>{
 const f=await fixture(t),old=await fs.readFile(path.join(f.root,'baseline.json')),data=await fs.readFile(path.join(f.root,'data.json')),raw=xml();
 const result=await acquire({...f,execute:true,fetchImpl:async()=>new Response(raw)}),saved=await receipt(f,result);assert.equal(result.upgraded,1);assert.equal(saved.new_index_entry.tier,'full_text');assert.deepEqual(saved.legacy_source_baseline,{path:'baseline.json',sha256:f.legacySourceBaselineSha256});assert.deepEqual(saved.previous_index_entry,f.prior);assert.equal(await fs.readFile(path.join(f.root,'old.txt'),'utf8'),f.text);assert.deepEqual(await fs.readFile(path.join(f.root,'baseline.json')),old);assert.deepEqual(await fs.readFile(path.join(f.root,'data.json')),data);assert.equal(await fs.readFile(path.join(f.root,saved.captures[0].path),'utf8'),raw);assert.equal(saved.captures[0].complete,true);
});

test('explicit old-PMC baseline also accepts a modern receipt-backed abstract without rewriting its receipt/text',async t=>{
 const f=await fixture(t);await fs.writeFile(path.join(f.root,'evidence/index.json'),json({one:{tier:'stored_abstract'}}));
 const raw='<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>12345</PMID><Article><ArticleTitle>Choice and responding</ArticleTitle><Abstract><AbstractText>Exact old modern abstract.</AbstractText></Abstract></Article></MedlineCitation><PubmedData><ArticleIdList><ArticleId IdType="doi">10.1234/choice</ArticleId><ArticleId IdType="pubmed">12345</ArticleId><ArticleId IdType="pmc">PMC54321</ArticleId></ArticleIdList></PubmedData></PubmedArticle></PubmedArticleSet>';
 const acquired=await acquire({root:f.root,execute:true,fetchImpl:async()=>new Response(raw)});assert.equal(acquired.upgraded,1,JSON.stringify(acquired));const entry=(await read(path.join(f.root,'evidence/index.json'))).one,oldReceipt=await fs.readFile(path.join(f.root,entry.acquisition_receipt)),oldText=await fs.readFile(path.join(f.root,entry.text));await pin(f);
 const result=await acquire({...f,execute:true,fetchImpl:async()=>new Response(xml())});assert.equal(result.upgraded,1);assert.deepEqual(await fs.readFile(path.join(f.root,entry.acquisition_receipt)),oldReceipt);assert.deepEqual(await fs.readFile(path.join(f.root,entry.text)),oldText);
});

test('either explicit old-PMC baseline option requires both and refuses in-memory substitution',async t=>{
 const f=await fixture(t),before=await fs.readFile(path.join(f.root,'evidence/index.json'));
 for(const patch of [{legacySourceBaseline:undefined},{legacySourceBaselineSha256:undefined},{legacySourceBaseline:''},{legacySourceBaselineSha256:'bad'},{legacySourceBaselineSha256:'0'.repeat(64)},{legacyBaseline:f.baseline},{legacyBaseline:null}])await assert.rejects(acquire({...f,...patch}));await unchanged(f,before);
 const cli=[fileURLToPath(new URL('./acquire.mjs',import.meta.url)),'--root',f.root,'--provider','pmc','--upgrade-verified-abstracts','--legacy-source-baseline','baseline.json'];await assert.rejects(promisify(execFile)(process.execPath,cli),error=>/requires explicit/.test(error.stderr));
});

test('explicit baseline options are never silently accepted by ordinary collection modes',async t=>{
 const f=await fixture(t);
 for(const provider of ['pubmed','pmc','crossref','localpdf'])for(const patch of [{legacySourceBaseline:f.legacySourceBaseline},{legacySourceBaselineSha256:f.legacySourceBaselineSha256}])await assert.rejects(acquire({root:f.root,provider,...patch}),/requires an opt-in source upgrade mode/);
 const unpinned=await acquire({...f,legacySourceBaseline:undefined,legacySourceBaselineSha256:undefined});assert.equal(unpinned.selected.length,1);assert.equal(unpinned.legacy_source_baseline,undefined);
 const memory=await acquire({...f,legacySourceBaseline:undefined,legacySourceBaselineSha256:undefined,legacyBaseline:f.baseline});assert.equal(memory.selected.length,1,'old no-option in-memory behavior stays available');
});

test('explicit old-PMC baseline rejects missing, malformed, wrong-purpose, symlink and traversal files',async t=>{
 const f=await fixture(t),before=await fs.readFile(path.join(f.root,'evidence/index.json'));await fs.symlink('baseline.json',path.join(f.root,'baseline-link.json'));
 for(const p of ['missing.json','baseline-link.json','../baseline.json'])await assert.rejects(acquire({...f,legacySourceBaseline:p}));
 for(const raw of ['not JSON','[]',json({...f.baseline,purpose:'not continuity'})]){await fs.writeFile(path.join(f.root,'bad.json'),raw);await assert.rejects(acquire({...f,legacySourceBaseline:'bad.json',legacySourceBaselineSha256:sha(raw)}));}
 await pin(f,x=>{x.entries.one.requested_identity={title:'Different identity'};return x;});assert.equal((await acquire(f)).selected.length,0,'valid baseline file cannot bless a changed legacy identity');await unchanged(f,before);
});

test('explicit old-PMC baseline is checked again before the first request',async t=>{
 const f=await fixture(t),before=await fs.readFile(path.join(f.root,'evidence/index.json'));let calls=0,ticks=0;
 await assert.rejects(acquire({...f,execute:true,now:()=>{if(++ticks===1)syncFs.appendFileSync(path.join(f.root,'baseline.json'),' ');return'2026-11-15T16:40:00Z';},fetchImpl:async()=>{calls++;throw Error('Must not fetch');}}),/Baseline SHA256/);assert.equal(calls,0);await unchanged(f,before);await assert.rejects(fs.lstat(path.join(f.root,'evidence/dual-review/sources/acquisition.lock')),{code:'ENOENT'});
});

test('pre-request assignment hold records the actually loaded explicit baseline without a fabricated request',async t=>{
 const f=await fixture(t),before=await fs.readFile(path.join(f.root,'evidence/index.json'));let ticks=0,calls=0;
 const result=await acquire({...f,execute:true,now:()=>{
  if(++ticks===1){const dir=path.join(f.root,'evidence/dual-review/packets/new-assignment');syncFs.mkdirSync(dir,{recursive:true});syncFs.writeFileSync(path.join(dir,'assignment.json'),json({uuids:['one']}));}return'2026-11-15T16:40:00Z';
 },fetchImpl:async()=>{calls++;throw Error('Must not fetch');}}),saved=await receipt(f,result);
 assert.equal(calls,0);assert.equal(result.upgraded,0);assert.equal(saved.network_requested,false);assert.equal(saved.promotion_hold,'coding_assignment_or_review_exists');assert.deepEqual(saved.legacy_source_baseline,{path:'baseline.json',sha256:f.legacySourceBaselineSha256});assert.equal(saved.evidence,undefined);await unchanged(f,before);
});

test('post-request explicit baseline change preserves entire successful response as an unpromoted held attempt',async t=>{
 const f=await fixture(t),before=await fs.readFile(path.join(f.root,'evidence/index.json')),raw=xml();
 const result=await acquire({...f,execute:true,fetchImpl:async()=>{await fs.appendFile(path.join(f.root,'baseline.json'),' ');return new Response(raw);}}),saved=await receipt(f,result);assert.equal(result.upgraded,0);assert.equal(saved.promotion_hold,'upgrade_state_unknown');assert.match(saved.promotion_check_error,/Baseline SHA256/);assert.equal(saved.promotion_prepared,false);assert.equal(saved.evidence.evidence_basis,'full_text');assert.equal(saved.captures[0].complete,true);assert.equal(await fs.readFile(path.join(f.root,saved.captures[0].path),'utf8'),raw);assert.equal(saved.legacy_source_baseline.sha256,f.legacySourceBaselineSha256);await unchanged(f,before);
});

test('final explicit baseline change refuses promotion after immutable prepared receipt',async t=>{
 const f=await fixture(t),before=await fs.readFile(path.join(f.root,'evidence/index.json'));let ticks=0;
 await assert.rejects(acquire({...f,execute:true,fetchImpl:async()=>new Response(xml()),now:()=>{if(++ticks===3)syncFs.appendFileSync(path.join(f.root,'baseline.json'),' ');return'2026-11-15T16:40:00Z';}}),/Baseline SHA256/);await unchanged(f,before);
 const dir=path.join(f.root,'evidence/dual-review/sources'),files=await fs.readdir(dir),saved=await Promise.all(files.filter(x=>/^[a-f0-9-]{36}\.json$/.test(x)).map(x=>read(path.join(dir,x))));assert.equal(saved.length,1);assert.equal(saved[0].promotion_prepared,true);assert.deepEqual(saved[0].previous_index_entry,f.prior);assert.equal(saved[0].legacy_source_baseline.sha256,f.legacySourceBaselineSha256);await assert.rejects(fs.lstat(path.join(dir,'acquisition.lock')),{code:'ENOENT'});
});

test('explicit old-PMC baseline preserves current citation/identity/source race guards and strict full-only admission',async t=>{
 for(const kind of ['citation','identity','index','source','abstract']){
  const f=await fixture(t),before=await fs.readFile(path.join(f.root,'evidence/index.json'));
  const result=await acquire({...f,execute:true,fetchImpl:async()=>{
   if(kind==='citation')await fs.writeFile(path.join(f.root,'data.json'),json([{...f.article,year:2027}]));
   if(kind==='identity')await fs.writeFile(path.join(f.root,'evidence/ids.json'),json({one:{pmcid:'PMC99999'}}));
   if(kind==='index')await fs.writeFile(path.join(f.root,'evidence/index.json'),json({one:{...f.prior,note:'concurrent pointer change'}}));
   if(kind==='source')await fs.writeFile(path.join(f.root,'old.txt'),'Changed original bytes');
   return new Response(xml(kind==='abstract'?'<fig><graphic href="scan.jpg"/></fig>':undefined));
  }});assert.equal(result.upgraded,0,kind);const saved=await receipt(f,result);assert.equal(saved.promotion_prepared,false);assert.ok(saved.promotion_hold);if(kind==='abstract')assert.equal(saved.promotion_hold,'full_text_required');if(kind!=='index')assert.deepEqual(await fs.readFile(path.join(f.root,'evidence/index.json')),before);
 }
});
