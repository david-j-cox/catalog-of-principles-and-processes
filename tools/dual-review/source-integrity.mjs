// Provenance checks only: no retrieval, relabeling, repair or source mutation.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {requestedIdentity} from '../corpus/pubmed.mjs';
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const ordered=value=>Array.isArray(value)?value.map(ordered):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,ordered(value[key])])):value;
export const fingerprint=value=>sha(JSON.stringify(ordered(value)));
export const identityHash=article=>fingerprint(requestedIdentity(article));
export class SourceIntegrityError extends Error {
 constructor(uuid,reason){super(`Source integrity hold ${uuid}: ${reason}`);this.uuid=uuid;this.reason=reason;}
}
export async function verifyIndexedSource({root,article,item,metadata={},legacyBaseline=null}) {
 root=await fs.realpath(root);
 const check=(ok,reason)=>{if(!ok)throw new SourceIntegrityError(article.id,reason);};
 const read=async(relative,reason)=>{
  check(typeof relative==='string'&&relative,'indexed_file_missing_or_unreadable');
  const file=await fs.realpath(path.resolve(root,relative)).catch(()=>null);
  check(file&&path.relative(path.resolve(root),file)!=='..'&&!path.relative(path.resolve(root),file).startsWith(`..${path.sep}`),'path_outside_repository_or_missing');
  try{return await fs.readFile(file);}catch{throw new SourceIntegrityError(article.id,reason);}
 };
 const raw=await read(item.text,'indexed_file_missing_or_unreadable');
 check(typeof item.sha256==='string'&&/^[a-f0-9]{64}$/.test(item.sha256),'missing_or_invalid_index_sha256');
 check(sha(raw)===item.sha256,'indexed_file_sha256_mismatch');
 let text;try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw);}catch{throw new SourceIntegrityError(article.id,'indexed_file_not_utf8');}
 const identity=requestedIdentity({...article,metadata});
 if(item.identity_hash!==undefined)check(item.identity_hash===fingerprint(identity),'current_identity_hash_mismatch');
 if(item.acquisition_receipt){
  let receipt;try{receipt=JSON.parse(await read(item.acquisition_receipt,'acquisition_receipt_missing_or_unreadable'));}catch(error){if(error instanceof SourceIntegrityError)throw error;throw new SourceIntegrityError(article.id,'acquisition_receipt_invalid_json');}
  check(receipt?.uuid===article.id,'acquisition_receipt_uuid_mismatch');
  check(!identity.invalid_identifiers&&!identity.conflicting_identifiers,'current_identity_invalid_or_conflicting');
  check(fingerprint(receipt.requested_identity??null)===fingerprint(identity),'current_identity_differs_from_acquisition');
  check(fingerprint(receipt.new_index_entry??null)===fingerprint(item)&&receipt.promotion_prepared===true,'index_differs_from_acquisition_receipt');
  // Original v1 receipts omitted the then-only PubMed provider.
  check((receipt.provider===undefined?'pubmed':receipt.provider)===item.source,'acquisition_provider_mismatch');
  check(Array.isArray(receipt.evidence?.sources),'acquisition_sources_invalid');
  check(receipt.evidence.sources.some(s=>s?.evidence_basis===item.tier&&s.content_hash===item.sha256&&s.identity?.verified===true&&!s.truncated&&s.text===text&&sha(s.text)===item.sha256&&s.url===item.source_url),'verified_acquisition_source_mismatch');
 }else if(legacyBaseline){
  check(legacyBaseline.schema_version===1&&legacyBaseline.purpose==='legacy_continuity_not_primary_verification','legacy_continuity_baseline_invalid');
  const bound=legacyBaseline.entries?.[article.id];check(bound,'legacy_continuity_binding_missing');
  check(bound.index_hash===fingerprint(item)&&bound.file_sha256===item.sha256,'legacy_source_differs_from_continuity_baseline');
  check(fingerprint(bound.requested_identity??null)===fingerprint(identity),'legacy_identity_differs_from_continuity_baseline');
 }
 return {status:item.acquisition_receipt?'modern_receipt_validated':legacyBaseline?'legacy_continuity_only':'legacy_without_identity_continuity',text};
}
export async function integrityHold(options){try{await verifyIndexedSource(options);return null;}catch(error){if(error instanceof SourceIntegrityError)return error.reason;throw error;}}
