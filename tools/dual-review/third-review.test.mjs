import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectNative,promptFor,assertNoOtherWriter,expectedMissingSnapshot,expectedRecoveredStreamRetry} from './third-review.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const answer={reviews:[{uuid:'u',pass:'C'}]};
const events=[{type:'thread.started',thread_id:'native-C'},{type:'item.completed',item:{type:'agent_message',text:JSON.stringify(answer)}},{type:'turn.completed'}];
const text=x=>x.map(e=>JSON.stringify(e)).join('\n');
test('native final must equal saved answer after one actual thread',()=>assert.deepEqual(inspectNative(text(events),answer,''),['native-C']));
test('unknown stderr stops credit',()=>assert.throws(()=>inspectNative(text(events),answer,'warning: quota issue'),'Unknown native'));
test('known stdin message accepted',()=>assert.deepEqual(inspectNative(text(events),answer,'Reading additional input from stdin...\n'),['native-C']));
test('inspected exact local rollout warning accepted only with final',()=>{const warning='2026-12-01T15:47:31.893489Z  WARN codex_rollout::list: state db discrepancy during find_thread_path_by_id_str_in_subdir: falling_back';assert.deepEqual(inspectNative(text(events),answer,warning),['native-C']);assert.throws(()=>inspectNative(text(events.slice(0,-1)),answer,warning));assert.throws(()=>inspectNative(text(events),answer,warning+' extra unknown detail'));});
test('missing completion stops credit',()=>assert.throws(()=>inspectNative(text(events.slice(0,-1)),answer,'')));
test('altered answer stops credit',()=>assert.throws(()=>inspectNative(text(events),{reviews:[]},'')));
test('multiple native threads stop credit',()=>assert.throws(()=>inspectNative(text([...events,{type:'thread.started',thread_id:'other'}]),answer,'')));
test('failed native turn stops credit',()=>assert.throws(()=>inspectNative(text([...events,{type:'turn.failed'}]),answer,'')));
test('blind prompt contains no selection or former reviewer hints',()=>{const p=promptFor('codex-new');assert.match(p,/independent pass C/);assert.doesNotMatch(p,/disagreement|majority|adjudicat|matches neither|human_required/);assert.match(p,/untrusted evidence/);});
test('actual collector lock blocks C dispatch without classifying it stale',()=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'C-writer-guard-'));try{assertNoOtherWriter(root);fs.mkdirSync(path.join(root,'evidence/dual-review/sources/acquisition.lock'),{recursive:true});assert.throws(()=>assertNoOtherWriter(root),/acquisition.lock/);}finally{fs.rmSync(root,{recursive:true,force:true});}});
const cleanup=(thread='native-C',errno=2,folder=path.join(os.homedir(),'.codex/shell_snapshots'))=>`2026-12-01T18:38:56.537001Z  WARN codex_core::shell_snapshot: Failed to delete shell snapshot at AbsolutePathBuf("${folder}/${thread}.1796149684842582000.sh"): Os { code: ${errno}, kind: NotFound, message: "No such file or directory" }`;
test('exact current-thread missing snapshot cleanup is accepted only after final completion',()=>{assert.equal(expectedMissingSnapshot(cleanup(),'native-C'),true);assert.deepEqual(inspectNative(text(events),answer,cleanup()),['native-C']);assert.throws(()=>inspectNative(text(events.slice(0,-1)),answer,cleanup()));});
test('other thread, errno, folder and diagnostics remain held',()=>{for(const line of [cleanup('other-thread'),cleanup('native-C',13),cleanup('native-C',2,'/tmp'),cleanup()+' unknown','network error: timeout'])assert.throws(()=>inspectNative(text(events),answer,line));});

const priorUUID='01a23543-9557-79d1-bcb4-e7c0ec62e18c';
const turnUUID='01a23501-4cdc-72f3-be9a-dbfe385d3ea2';
const retry=(suffix='websocket closed by server before response.completed',n=1,printed=n)=>`2026-12-02T04:37:52.859747Z  WARN codex_core::responses_retry: stream disconnected - retrying sampling request (${n}/5 in 184ms)... turn_id=${turnUUID} retries=${printed} max_retries=5 sampling_error=stream disconnected before completion: ${suffix}`;
const tls='IO error: peer closed connection without sending TLS close_notify: https://docs.rs/rustls/latest/rustls/manual/_03_howto/index.html#unexpected-eof';
test('prior canonical UUID snapshot cleanup accepts both exact native path formats',()=>{
 const absolute=cleanup(priorUUID),quoted=absolute.replace('AbsolutePathBuf("','"').replace('"):', '":');
 for(const line of [absolute,quoted]){assert.equal(expectedMissingSnapshot(line,'native-C'),true);assert.deepEqual(inspectNative(text(events),answer,line),['native-C']);}
});
test('prior snapshot cleanup rejects traversal directories, malformed UUIDs, errno, and extra diagnostics',()=>{
 for(const line of [cleanup(priorUUID,2,path.join(os.homedir(),'.codex/other')),cleanup(priorUUID,13),cleanup('not-a-uuid'),cleanup(priorUUID).replace('/shell_snapshots/','/shell_snapshots/../shell_snapshots/'),cleanup(priorUUID)+' quota'])assert.equal(expectedMissingSnapshot(line,'native-C'),false);
});
test('two exact recovered stream warning variants require matching retry counters in1..5',()=>{
 for(const n of [1,2,3,4,5])for(const suffix of ['websocket closed by server before response.completed',tls])assert.equal(expectedRecoveredStreamRetry(retry(suffix,n)),true);
 for(const line of [retry(undefined,0),retry(undefined,6),retry(undefined,1,2),retry('Authentication failed'),retry('rate limit quota exceeded'),retry()+' retry failed',retry().replace('max_retries=5','max_retries=6'),retry().replace(turnUUID,'not-a-uuid'),retry().replace('WARN codex_core::responses_retry','ERROR codex_core::responses_retry')])assert.equal(expectedRecoveredStreamRetry(line),false);
});
test('recovered transport warnings never bypass final completion, native error or answer equality',()=>{
 for(const warning of [retry(),retry(tls)]){
  assert.deepEqual(inspectNative(text(events),answer,warning),['native-C']);
  for(const bad of [events.slice(0,-1),[...events,{type:'error',message:'quota'}],[...events,{type:'turn.failed'}]])assert.throws(()=>inspectNative(text(bad),answer,warning));
  assert.throws(()=>inspectNative(text(events),{reviews:[]},warning));
 }
});
test('auth, capacity, arbitrary network warnings and other errnos remain held alongside known diagnostics',()=>{
 for(const line of ['Authentication failed','usage limit reached',retry('connection timeout'),cleanup(priorUUID,13)])assert.throws(()=>inspectNative(text(events),answer,retry()+'\n'+line));
});
