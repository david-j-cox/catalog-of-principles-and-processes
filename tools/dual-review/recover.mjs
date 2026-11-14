// Recover only unchanged original rows that pass all current sealed-packet checks.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url));
const packet=path.resolve(process.argv[2]||'');
if(!process.argv[2])throw Error('Pass an existing sealed packet.json path');
const output=path.join(path.dirname(packet),'output.jsonl');
const cli=(...args)=>JSON.parse(execFileSync('python3',[path.join(here,'review.py'),...args],{encoding:'utf8',maxBuffer:10*1024*1024}));
const validation=cli('validate-output','--packet',packet,'--output',output);
const selected=new Set(validation.valid_uuids);
const lines=fs.readFileSync(output,'utf8').split('\n').filter(line=>line.trim()&&selected.has(JSON.parse(line).uuid));
const derived=path.join(path.dirname(packet),'validated-original-rows.jsonl');
fs.writeFileSync(path.join(path.dirname(packet),'validation-recovery.json'),JSON.stringify(validation,null,2),{flag:'wx',mode:0o600});
fs.writeFileSync(derived,lines.join('\n')+'\n',{flag:'wx',mode:0o600});
console.log(JSON.stringify({validation,ingest:lines.length?cli('ingest','--packet',packet,'--output',derived):null}));
