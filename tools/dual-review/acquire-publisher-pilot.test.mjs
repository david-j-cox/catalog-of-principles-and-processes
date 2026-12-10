import test from 'node:test';
import assert from 'node:assert/strict';
import {publisherPilotOptions} from './acquire.mjs';

// Argument-routing tests only; no transport, source or account access.
const values={provider:'publisher-pilot','publisher-pilot-manifest':'evidence/plan.json','publisher-pilot-manifest-sha256':'a'.repeat(64)};
test('publisher dispatch is explicit, dry-run by default and bounded to3',()=>{
 const options=publisherPilotOptions(values);
 assert.equal(options.execute,false);assert.equal(options.limit,3);
 assert.equal(options.manifest,values['publisher-pilot-manifest']);
 assert.equal(options.manifestSha256,values['publisher-pilot-manifest-sha256']);
 assert.equal(publisherPilotOptions({...values,execute:true,limit:'1',ids:'one'}).execute,true);
 assert.deepEqual(publisherPilotOptions({...values,ids:'one,two'}).ids,['one','two']);
});
for(const provider of ['pubmed','pmc','crossref','localpdf'])test(`ordinary ${provider} is unchanged and rejects misplaced pilot proofs`,()=>{
 assert.equal(publisherPilotOptions({provider}),null);
 for(const flag of ['publisher-pilot-manifest','publisher-pilot-manifest-sha256'])assert.throws(()=>publisherPilotOptions({provider,[flag]:values[flag]}),/require --provider/);
});
for(const [name,change]of Object.entries({
 missing_manifest:{'publisher-pilot-manifest':undefined},missing_hash:{'publisher-pilot-manifest-sha256':undefined},bad_hash:{'publisher-pilot-manifest-sha256':'bad'},
 continuation:{batches:'2'},zero_batches:{batches:'0'},fractional_batches:{batches:'1.1'},large_limit:{limit:'4'},zero_limit:{limit:'0'},fractional_limit:{limit:'1.2'},execute_string:{execute:'true'},
 inventory:{inventory:'other'},inspections:{inspections:'other'},baseline:{'legacy-source-baseline':'other'},baseline_hash:{'legacy-source-baseline-sha256':'a'.repeat(64)},
 abstract_upgrade:{'upgrade-verified-abstracts':true},pdf_upgrade:{'upgrade-abstracts-with-inspected-pdf':true},legacy_fulltext:{'verify-legacy-full-texts':true}
}))test(`publisher dispatch fails closed before transport: ${name}`,()=>assert.throws(()=>publisherPilotOptions({...values,...change})));
