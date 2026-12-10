// All mutations share a persistent kernel flock; the guard inode is never
// unlinked. Python supplies flock and descriptor-relative, no-follow operations
// absent from Node's filesystem API. This module never launches review work.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const helper=fileURLToPath(new URL('./lock-safety.py',import.meta.url));
export function lockOperation(lock,action,options={}){
 const kind=path.basename(lock)==='executor.lock'?'executor':path.basename(lock)==='watchdog.lock'?'watchdog':null;
 if(!kind)throw Error('Unsupported catalog lock pathname');
 try{return JSON.parse(execFileSync('python3',[helper],{input:JSON.stringify({...options,base:path.dirname(lock),kind,action}),encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:10000,maxBuffer:4*1024*1024}));}
 catch(error){let detail;try{detail=JSON.parse(error.stdout).error;}catch{}throw Error(`Catalog lock refused ${action}: ${detail||error.message}`);}
}
