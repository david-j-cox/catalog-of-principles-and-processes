import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {acquire} from './acquire.mjs';
import {extractPdf} from '../corpus/local-pdfs.mjs';
import {requestedIdentity} from '../corpus/pubmed.mjs';
import {fingerprint} from './source-integrity.mjs';
import {localCitationHash} from './local-pdf.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const ID='11111111-1111-4111-8111-111111111111';
const execute=promisify(execFile);
const title='Choice and responding';
const primary=({doi='10.1234/choice',pmid='12345',pmcid='54321'}={})=>`<pmc-articleset><article><front><article-meta><article-id pub-id-type="doi">${doi}</article-id><article-id pub-id-type="pmid">${pmid}</article-id><article-id pub-id-type="pmc">${pmcid}</article-id><title-group><article-title>${title}</article-title></title-group><abstract><p>Complete primary abstract.</p></abstract></article-meta></front></article></pmc-articleset>`;
const pubmed=`<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>12345</PMID><Article><ArticleTitle>${title}</ArticleTitle><Abstract><AbstractText>Original modern abstract; never replaced in place.</AbstractText></Abstract></Article></MedlineCitation><PubmedData><ArticleIdList><ArticleId IdType="pubmed">12345</ArticleId><ArticleId IdType="doi">10.1234/choice</ArticleId><ArticleId IdType="pmc">PMC54321</ArticleId></ArticleIdList></PubmedData></PubmedArticle></PubmedArticleSet>`;

// A complete two-page synthetic PDF with real publisher-metadata/extraction
// plumbing. This tests the unchanged default adapter, not an injected collector.
function pdf({doi='10.1234/choice',pages=[title+'\nMethods and reported comparison.', 'Native OCR error qz#%7 is not repaired. FINAL-PAGE-SENTINEL']}={}){
 const xmp=`<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:pdfx="http://ns.adobe.com/pdfx/1.3/" xmlns:dc="http://purl.org/dc/elements/1.1/"><pdfx:WPS-ARTICLEDOI>${doi}</pdfx:WPS-ARTICLEDOI><dc:title>${title}</dc:title></rdf:Description></rdf:RDF></x:xmpmeta>`;
 const objects=['<< /Type /Catalog /Pages 2 0 R /Metadata 3 0 R >>',`<< /Type /Pages /Kids [${pages.map((_,i)=>`${5+i*2} 0 R`).join(' ')}] /Count ${pages.length} >>`,`<< /Type /Metadata /Subtype /XML /Length ${Buffer.byteLength(xmp)} >>\nstream\n${xmp}\nendstream`,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
 for(const [i,text] of pages.entries()){
  const lines=text.split('\n').map(line=>line.replace(/[\\()]/g,'\\$&'));
  const stream=`BT /F1 12 Tf 50 750 Td ${lines.map((line,j)=>`${j?'0 -18 Td ':''}(${line}) Tj`).join('\n')} ET`;
  objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents ${6+i*2} 0 R >>`,`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
 }
 let out='%PDF-1.4\n',offsets=[0];
 objects.forEach((object,i)=>{offsets.push(Buffer.byteLength(out));out+=`${i+1} 0 obj\n${object}\nendobj\n`;});
 const start=Buffer.byteLength(out);out+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n${offsets.slice(1).map(offset=>`${String(offset).padStart(10,'0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
 return Buffer.from(out);
}
async function writeJson(file,value){await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,JSON.stringify(value));}
async function readJson(file){return JSON.parse(await fs.readFile(file,'utf8'));}
async function assignment(root,pass='A',id='historical'){
 await writeJson(path.join(root,'evidence/dual-review/packets',id,'assignment.json'),{assignment_id:id,pass,created_at:'2000-01-01T00:00:00Z',uuids:[ID]});
}
async function pin(options,transform=value=>value){
 const {root,article}=options,index=await readJson(path.join(root,'evidence/index.json')),known=await readJson(path.join(root,'evidence/ids.json'));
 const value=transform({schema_version:1,purpose:'legacy_continuity_not_primary_verification',entries:{[ID]:{index_hash:fingerprint(index[ID]),file_sha256:index[ID].sha256,requested_identity:requestedIdentity({...article,metadata:known[ID]||{}})}}});
 const raw=JSON.stringify(value);await fs.writeFile(path.join(root,'baseline.json'),raw);
 options.legacySourceBaseline='baseline.json';options.legacySourceBaselineSha256=sha(raw);
}
async function fixture(t,{modern=false,tier='ocr_text'}={}){
 const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'catalog-pdf-upgrade-')));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const article={id:ID,title,doi:'10.1234/choice',pmid:'12345',pages:'1-2'};
 await writeJson(path.join(root,'data.json'),[article]);await writeJson(path.join(root,'evidence/ids.json'),{[ID]:{pmcid:'PMC54321'}});
 const text='Original immutable legacy abstract.',prior={tier:'verified_abstract',source:'legacy:primary',text:'old-abstract.txt',sha256:sha(text)};
 await fs.writeFile(path.join(root,'old-abstract.txt'),text);await writeJson(path.join(root,'evidence/index.json'),{[ID]:modern?{tier:'stored_abstract'}:prior});
 if(modern)assert.equal((await acquire({root,execute:true,fetchImpl:async()=>new Response(pubmed)})).upgraded,1);
 const dir=path.join(root,'evidence/dual-review/sources'),raw=primary();await fs.mkdir(dir,{recursive:true});
 const capture='evidence/dual-review/sources/primary.xml';await fs.writeFile(path.join(root,capture),raw);
 await writeJson(path.join(dir,'primary.json'),{provider:'pmc',uuid:ID,finished_at:'2000-01-01T00:00:00Z',captures:[{complete:true,path:capture,sha256:sha(raw)}]});
 const pdfDir=path.join(root,'pdfs'),pdfFile=path.join(pdfDir,'article.pdf'),pdfBytes=pdf(tier==='full_text'?{pages:[title+'\nMethods and reported comparison.','Complete native text. FINAL-PAGE-SENTINEL']}:{});await fs.mkdir(pdfDir);await fs.writeFile(pdfFile,pdfBytes);
 const extracted=await extractPdf(pdfFile),inspection={uuid:ID,citation_hash:localCitationHash(article),pdf_sha256:sha(pdfBytes),extraction_text_sha256:extracted.text_sha256,body_readable:true,inspector_id:'fixture-source-inspector-not-a-human-participant',inspected_pages:[1,2],evidence_tier:tier,extraction_method:tier==='ocr_text'?'publisher_pdf_ocr_layer':'publisher_pdf_text_layer',ocr_errors_observed:tier==='ocr_text',method:'Synthetic complete-page inspection fixture; no corpus contribution.',coverage_note:tier==='ocr_text'?'Page 2 contains materially unreliable native OCR; no repair or full-body absence claim.':'All native text supplied; figure images and original visual layout are not supplied.',native_text_unreliable_pages:tier==='ocr_text'?[2]:[]};
 await writeJson(path.join(root,'inventory.json'),{root:pdfDir,entries:[{sha256:sha(pdfBytes),paths:['article.pdf'],candidates:[{id:ID}]}]});
 await writeJson(path.join(root,'inspections.json'),[inspection]);
 const options={root,article,provider:'localpdf',upgradeAbstractsWithInspectedPdf:true,inventory:'inventory.json',inspections:'inspections.json',fetchImpl:async()=>{throw Error('No external request allowed');}};
 await pin(options);return{...options,pdfFile,pdfBytes,extracted,inspection};
}
async function saved(options,result){return readJson(path.join(options.root,result.results[0].receipt));}
async function originals(root){
 const index=await readJson(path.join(root,'evidence/index.json')),old=index[ID];
 return{index:await fs.readFile(path.join(root,'evidence/index.json')),data:await fs.readFile(path.join(root,'data.json')),entry:old,text:await fs.readFile(path.join(root,old.text)),receipt:old.acquisition_receipt?await fs.readFile(path.join(root,old.acquisition_receipt)):null};
}
async function unchanged(root,before,{index=true}={}){
 if(index)assert.deepEqual(await fs.readFile(path.join(root,'evidence/index.json')),before.index);
 assert.deepEqual(await fs.readFile(path.join(root,'data.json')),before.data);assert.deepEqual(await fs.readFile(path.join(root,before.entry.text)),before.text);
 if(before.receipt)assert.deepEqual(await fs.readFile(path.join(root,before.entry.acquisition_receipt)),before.receipt);
}

test('new mode is explicit localpdf-only, pinned, non-overridable and mutually exclusive; old modes unchanged',async t=>{
 const options=await fixture(t),before=await originals(options.root);
 for(const provider of ['pubmed','pmc','crossref'])await assert.rejects(acquire({...options,provider}),/requires --provider localpdf/);
 for(const patch of [{upgradeAbstractsWithInspectedPdf:'true'},{upgradeVerifiedAbstracts:true},{verifyLegacyFullTexts:true},{collector:async()=>({})},{legacyBaseline:{}},{legacySourceBaseline:undefined},{legacySourceBaselineSha256:undefined},{legacySourceBaselineSha256:'0'.repeat(64)},{inventory:undefined},{inspections:undefined}])await assert.rejects(acquire({...options,...patch}));
 await assert.rejects(acquire({...options,upgradeAbstractsWithInspectedPdf:false,upgradeVerifiedAbstracts:true}),/requires --provider pmc/);
 await assert.rejects(acquire({...options,upgradeAbstractsWithInspectedPdf:false}),/requires an opt-in source upgrade mode/);
 assert.equal((await acquire({...options,upgradeAbstractsWithInspectedPdf:false,legacySourceBaseline:undefined,legacySourceBaselineSha256:undefined})).selected.length,0);
 await unchanged(options.root,before);
});

test('modern receipt-backed abstract dry-run uses real PDF preflight without index or source writes',async t=>{
 const options=await fixture(t,{modern:true}),before=await originals(options.root),dir=path.join(options.root,'evidence/dual-review/sources'),files=await fs.readdir(dir);
 const plan=await acquire(options);
 assert.equal(plan.execute,false);assert.equal(plan.mode,'verified_abstract_to_inspected_pdf_body');assert.equal(plan.max_requests,0);assert.equal(plan.selected.length,1);assert.equal(plan.local_preflight.eligible,1,JSON.stringify(plan.local_preflight));assert.equal(plan.local_preflight.results[0].evidence_tier,'ocr_text');assert.equal(plan.legacy_source_baseline.sha256,options.legacySourceBaselineSha256);
 await unchanged(options.root,before);assert.deepEqual(await fs.readdir(dir),files);
 await assert.rejects(fs.lstat(path.join(dir,'acquisition.lock')),{code:'ENOENT'});
});

test('actual CLI exposes the separate flag and defaults to a write-free pinned preflight',async t=>{
 const options=await fixture(t),before=await originals(options.root),dir=path.join(options.root,'evidence/dual-review/sources'),files=await fs.readdir(dir);
 const {stdout}=await execute(process.execPath,[fileURLToPath(new URL('./acquire.mjs',import.meta.url)),'--root',options.root,'--provider','localpdf','--upgrade-abstracts-with-inspected-pdf','--inventory',options.inventory,'--inspections',options.inspections,'--legacy-source-baseline',options.legacySourceBaseline,'--legacy-source-baseline-sha256',options.legacySourceBaselineSha256,'--ids',ID,'--limit','1']);
 const result=JSON.parse(stdout);assert.equal(result.execute,false);assert.equal(result.max_requests,0);assert.equal(result.mode,'verified_abstract_to_inspected_pdf_body');assert.equal(result.local_preflight.eligible,1);await unchanged(options.root,before);assert.deepEqual(await fs.readdir(dir),files);
});

test('baseline path/hash cannot be substituted by symlinks, malformed JSON or ambient configuration',async t=>{
 const options=await fixture(t),before=await originals(options.root),raw=await fs.readFile(path.join(options.root,'baseline.json'));
 await fs.symlink('baseline.json',path.join(options.root,'baseline-link.json'));await assert.rejects(acquire({...options,legacySourceBaseline:'baseline-link.json'}),/cannot contain symlinks/);
 await assert.rejects(acquire({...options,legacySourceBaseline:'../baseline.json'}),/inside the repository/);
 const broken=Buffer.from('[]');await fs.writeFile(path.join(options.root,'bad-baseline.json'),broken);await assert.rejects(acquire({...options,legacySourceBaseline:'bad-baseline.json',legacySourceBaselineSha256:sha(broken)}),/Invalid legacy source continuity baseline/);
 const previous=process.env.CATALOG_LEGACY_SOURCE_BASELINE;process.env.CATALOG_LEGACY_SOURCE_BASELINE='baseline.json';
 try{await assert.rejects(acquire({...options,legacySourceBaseline:undefined,legacySourceBaselineSha256:undefined}),/requires explicit/);}finally{if(previous===undefined)delete process.env.CATALOG_LEGACY_SOURCE_BASELINE;else process.env.CATALOG_LEGACY_SOURCE_BASELINE=previous;}
 assert.deepEqual(await fs.readFile(path.join(options.root,'baseline.json')),raw);await unchanged(options.root,before);
});

for(const tier of ['ocr_text','full_text'])test(`strict ${tier} body upgrade preserves original modern source/receipt and private complete artifacts`,async t=>{
 const options=await fixture(t,{modern:true,tier}),before=await originals(options.root),result=await acquire({...options,execute:true}),receipt=await saved(options,result),index=await readJson(path.join(options.root,'evidence/index.json'));
 assert.equal(result.upgraded,1);assert.deepEqual(receipt.previous_index_entry,before.entry);assert.equal(index[ID].tier,tier);assert.deepEqual(index[ID].redistribution,{allowed:false,license:null});assert.equal(receipt.captures.length,0);await unchanged(options.root,before,{index:false});
 const source=await fs.readFile(path.join(options.root,index[ID].text),'utf8');assert.ok(source.includes('FINAL-PAGE-SENTINEL'));assert.ok(source.includes(options.inspection.coverage_note));assert.ok(source.includes('pdf_figures_tables_equations_not_supplied_as_images_to_reviewers'));
 if(tier==='ocr_text')assert.ok(source.includes('publisher_ocr_errors_observed'));
 for(const artifact of receipt.local_artifacts){const raw=await fs.readFile(path.join(options.root,artifact.path));assert.equal(sha(raw),artifact.sha256);assert.equal((await fs.stat(path.join(options.root,artifact.path))).mode&0o777,0o600);}
 const native=receipt.local_artifacts.find(row=>row.kind==='complete_original_text_layer');assert.equal(await fs.readFile(path.join(options.root,native.path),'utf8'),options.extracted.text);
 const inspection=await readJson(path.join(options.root,receipt.local_artifacts.find(row=>row.kind==='body_inspection').path));assert.deepEqual(inspection.native_text_unreliable_pages,tier==='ocr_text'?[2]:[]);assert.equal(inspection.coverage_note,options.inspection.coverage_note);assert.equal(inspection.inspector_id,options.inspection.inspector_id);
 assert.equal((await acquire(options)).selected.length,0,'body-tier result is never downgraded or repeated');
});

test('legacy baseline continuity is exact, mandatory for this mode, and not primary verification',async t=>{
 const options=await fixture(t),before=await originals(options.root);
 assert.equal((await acquire(options)).local_preflight.eligible,1);
 for(const field of ['index_hash','file_sha256','requested_identity']){
  await pin(options,value=>{value.entries[ID][field]=field==='requested_identity'?{title:'Wrong identity'}:'0'.repeat(64);return value;});
  assert.equal((await acquire(options)).selected.length,0,field);
 }
 await pin(options);assert.equal((await acquire({...options,execute:true})).upgraded,1);await unchanged(options.root,before,{index:false});
});

test('lower/equal stored, abstract repair holds and already-body inputs cannot enter the new upgrade queue',async t=>{
 for(const tier of ['title_only','stored_abstract','ocr_text','full_text']){
  const options=await fixture(t),index=await readJson(path.join(options.root,'evidence/index.json'));index[ID].tier=tier;await writeJson(path.join(options.root,'evidence/index.json'),index);await pin(options);
  assert.equal((await acquire(options)).selected.length,0,tier);
 }
 const options=await fixture(t);await fs.writeFile(path.join(options.root,'old-abstract.txt'),'Source corrupted, not a repair permission');
 assert.equal((await acquire(options)).selected.length,0);
});

test('incomplete or mismatched real PDF/inspection proof stays held with immutable failed attempts',async t=>{
 for(const kind of ['pages','text-hash','citation','tier-method','wrong-doi','changed-pdf','primary-id','primary-bytes']){
  const options=await fixture(t),before=await originals(options.root),inspections=[{...options.inspection}];
  if(kind==='pages')inspections[0].inspected_pages=[1];
  if(kind==='text-hash')inspections[0].extraction_text_sha256='0'.repeat(64);
  if(kind==='citation')inspections[0].citation_hash='0'.repeat(64);
  if(kind==='tier-method')inspections[0].evidence_tier='full_text';
  if(kind==='wrong-doi'){
   const bytes=pdf({doi:'10.1234/wrong'});await fs.writeFile(options.pdfFile,bytes);const inventory=await readJson(path.join(options.root,'inventory.json'));inventory.entries[0].sha256=sha(bytes);await writeJson(path.join(options.root,'inventory.json'),inventory);
  }
  if(kind==='changed-pdf')await fs.appendFile(options.pdfFile,'changed');
  if(kind==='primary-id'){
   const raw=primary({pmid:'99999'});await fs.writeFile(path.join(options.root,'evidence/dual-review/sources/primary.xml'),raw);const receipt=await readJson(path.join(options.root,'evidence/dual-review/sources/primary.json'));receipt.captures[0].sha256=sha(raw);await writeJson(path.join(options.root,'evidence/dual-review/sources/primary.json'),receipt);
  }
  if(kind==='primary-bytes')await fs.appendFile(path.join(options.root,'evidence/dual-review/sources/primary.xml'),'changed');
  await writeJson(path.join(options.root,'inspections.json'),inspections);
  assert.equal((await acquire(options)).local_preflight.eligible,0,kind);
  const result=await acquire({...options,execute:true}),receipt=await saved(options,result);assert.equal(result.upgraded,0,kind);assert.equal(receipt.promotion_hold,'inspected_pdf_body_required');assert.equal(receipt.promotion_prepared,false);assert.ok(receipt.evidence.gaps.length);await unchanged(options.root,before);
 }
});

test('historical A/B assignments and review filenames exclude without reading judgments',async t=>{
 for(const pass of ['A','B']){
  const options=await fixture(t);await assignment(options.root,pass);assert.equal((await acquire(options)).selected.length,0);
 }
 const options=await fixture(t),base=path.join(options.root,'evidence/dual-review');
 await writeJson(path.join(base,'packets/pending/packet.json'),{assignment:{uuids:[ID]}});await writeJson(path.join(base,'executor.lock/owner.json'),{process_groups:[{assignment_id:'pending',process_group_exited:false}]});assert.equal((await acquire(options)).selected.length,0);
 await fs.rm(path.join(base,'packets'),{recursive:true});await fs.rm(path.join(base,'executor.lock'),{recursive:true});
 const dir=path.join(base,'reviews/B');await fs.mkdir(dir,{recursive:true});await fs.writeFile(path.join(dir,`${ID}-0123456789abcdef.json`),'Not JSON: do not read this judgment');assert.equal((await acquire(options)).selected.length,0);
});

test('unknown packet, owner and review history fail closed without changing sources',async t=>{
 for(const kind of ['packet','owner','review']){
  const options=await fixture(t),before=await originals(options.root),base=path.join(options.root,'evidence/dual-review');
  const dir=path.join(base,kind==='packet'?'packets/partial':kind==='owner'?'executor.lock':'reviews/A');await fs.mkdir(dir,{recursive:true});if(kind==='review')await fs.writeFile(path.join(dir,'unknown.json'),'{}');
  await assert.rejects(acquire(options),/cannot establish coding exclusions/);await unchanged(options.root,before);
 }
});

test('dry-run rechecks assignment/source state after real preflight and stays write-free',async t=>{
 const options=await fixture(t),before=await originals(options.root),result=await acquire({...options,onCheckpoint:async phase=>{if(phase==='after_collect')await assignment(options.root);}});
 assert.equal(result.local_preflight.eligible,0);assert.ok(result.local_preflight.results[0].gaps.includes('coding_assignment_or_review_exists'));await unchanged(options.root,before);
});

test('before-collection assignment race writes only a held receipt and no PDF evidence',async t=>{
 const options=await fixture(t),before=await originals(options.root),result=await acquire({...options,execute:true,onCheckpoint:async phase=>{if(phase==='before_collect')await assignment(options.root);}}),receipt=await saved(options,result);
 assert.equal(result.upgraded,0);assert.equal(receipt.promotion_hold,'coding_assignment_or_review_exists');assert.equal(receipt.network_requested,false);assert.equal(receipt.evidence,undefined);await unchanged(options.root,before);
});

test('post-collection assignment, citation, identity, source, baseline and unknown-state races preserve the completed attempt',async t=>{
 for(const kind of ['assignment','citation','identity','index','bytes','baseline','unknown']){
  const options=await fixture(t),before=await originals(options.root),result=await acquire({...options,execute:true,onCheckpoint:async phase=>{
   if(phase!=='after_collect')return;
   if(kind==='assignment')await assignment(options.root);
   if(kind==='citation')await writeJson(path.join(options.root,'data.json'),[{...options.article,year:2027}]);
   if(kind==='identity')await writeJson(path.join(options.root,'evidence/ids.json'),{[ID]:{pmcid:'PMC99999'}});
   if(kind==='index')await writeJson(path.join(options.root,'evidence/index.json'),{[ID]:{...before.entry,at:'new pointer'}});
   if(kind==='bytes')await fs.writeFile(path.join(options.root,before.entry.text),'changed original');
   if(kind==='baseline')await fs.appendFile(path.join(options.root,'baseline.json'),' ');
   if(kind==='unknown')await fs.mkdir(path.join(options.root,'evidence/dual-review/packets/partial'),{recursive:true});
  }}),receipt=await saved(options,result);
  assert.equal(result.upgraded,0,kind);assert.equal(receipt.promotion_prepared,false);assert.equal(receipt.evidence.evidence_basis,'ocr_text');assert.ok(receipt.local_artifacts.some(row=>row.kind==='complete_original_text_layer'));assert.ok(receipt.promotion_hold,kind);
  if(['baseline','unknown'].includes(kind))assert.equal(receipt.promotion_hold,'upgrade_state_unknown');
  if(kind!=='index')assert.deepEqual(await fs.readFile(path.join(options.root,'evidence/index.json')),before.index);
 }
});

test('final prepared-receipt races refuse promotion, retaining originals and unrelated index writes',async t=>{
 for(const kind of ['assignment','citation','identity','index','bytes','baseline']){
  const options=await fixture(t),before=await originals(options.root);
  await assert.rejects(acquire({...options,execute:true,onCheckpoint:async phase=>{
   if(phase!=='prepared')return;
   if(kind==='assignment')await assignment(options.root);
   if(kind==='citation')await writeJson(path.join(options.root,'data.json'),[{...options.article,year:2027}]);
   if(kind==='identity')await writeJson(path.join(options.root,'evidence/ids.json'),{[ID]:{pmcid:'PMC99999'}});
   if(kind==='index')await writeJson(path.join(options.root,'evidence/index.json'),{[ID]:before.entry,other:{tier:'title_only',note:'retain unrelated write'}});
   if(kind==='bytes')await fs.writeFile(path.join(options.root,before.entry.text),'changed original');
   if(kind==='baseline')await fs.appendFile(path.join(options.root,'baseline.json'),' ');
  }}),/held before promotion|Concurrent evidence index change|changed before source promotion|Baseline SHA256/);
  const index=await readJson(path.join(options.root,'evidence/index.json'));assert.deepEqual(index[ID],before.entry);if(kind==='index')assert.equal(index.other.note,'retain unrelated write');
  const dir=path.join(options.root,'evidence/dual-review/sources'),receipts=await Promise.all((await fs.readdir(dir)).filter(name=>/^[a-f0-9-]{36}\.json$/.test(name)).map(name=>readJson(path.join(dir,name))));assert.equal(receipts.length,1);assert.equal(receipts[0].promotion_prepared,true);assert.deepEqual(receipts[0].previous_index_entry,before.entry);assert.equal((await fs.stat(path.join(dir,(await fs.readdir(dir)).find(name=>/^[a-f0-9-]{36}\.json$/.test(name))))).mode&0o777,0o600);
  await assert.rejects(fs.lstat(path.join(dir,'acquisition.lock')),{code:'ENOENT'});
 }
});

test('existing shared source lock rejects overlap before collection and preserves its owner',async t=>{
 const options=await fixture(t),before=await originals(options.root),lock=path.join(options.root,'evidence/dual-review/sources/acquisition.lock');await fs.mkdir(lock);await fs.writeFile(path.join(lock,'owner.json'),'other collector owner');
 await assert.rejects(acquire({...options,execute:true,onCheckpoint:()=>{throw Error('must not reach collector');}}),{code:'EEXIST'});assert.equal(await fs.readFile(path.join(lock,'owner.json'),'utf8'),'other collector owner');await unchanged(options.root,before);
});
