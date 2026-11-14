import test from 'node:test';
import assert from 'node:assert/strict';
import { supervise, schema } from './run.mjs';

test('review supervisor accepts success and rejects nonzero exits',async()=>{
 await supervise(process.execPath,['-e','process.exit(0)']);
 await assert.rejects(supervise(process.execPath,['-e','process.exit(7)']),/Reviewer exit 7/);
});

test('review supervisor escalates a timeout when SIGTERM is ignored',async()=>{
 const start=Date.now();
 await assert.rejects(supervise(process.execPath,['-e',"process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"],{timeoutMs:150,killGraceMs:60}),/timed out/);
 assert.ok(Date.now()-start<3000,'Timeout must terminate without hanging');
});

test('review supervisor waits for cleanup after cancellation',async()=>{
 const controller=new AbortController();
 const result=supervise(process.execPath,['-e',"process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"],{signal:controller.signal,killGraceMs:60});
 setTimeout(()=>controller.abort(),150);
 await assert.rejects(result,/interrupted/);
});

test('schema constrains reviewer/pass and expects inspected source coverage',()=>{
 const s=schema({vocabulary:{Extinction:'process'},assignment:{uuids:['example'],pass:'B',assignment_id:'assignment'},records:[{}]},'fresh-context');
 const branches=s.properties.reviews.items.anyOf;
 for(const row of branches){
  assert.deepEqual(row.properties.reviewer_id.enum,['fresh-context']);
  assert.deepEqual(row.properties.pass.enum,['B']);
  assert.ok(row.required.includes('inspected_coverage'));
  assert.equal(row.additionalProperties,false);
 }
 assert.equal(branches.length,5);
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
