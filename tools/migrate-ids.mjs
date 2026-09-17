import { readFile, writeFile, rename } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';

const path = new URL('../data.json', import.meta.url);
const original = await readFile(path, 'utf8');
const records = JSON.parse(original);
const ids = new Set();
let added = 0;
const migrated = records.map(record => {
    const id = record.id || randomUUID();
    if (ids.has(id)) throw new Error(`Duplicate article ID: ${id}`);
    ids.add(id);
    if (!record.id) added++;
    return { id, ...record };
});
if (added) {
    const newline = original.includes('\r\n') ? '\r\n' : '\n';
    const indent = original.match(/\n([\t ]+)\{/)?.[1] || '  ';
    let json = JSON.stringify(migrated, null, indent);
    if (!/[^\x00-\x7f]/.test(original)) json = json.replace(/[^\x00-\x7f]/g, char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
    const next = json.replace(/\n/g, newline) + (original.endsWith('\n') ? newline : '');
    const temporary = new URL('../data.json.ids.tmp', import.meta.url);
    await writeFile(temporary, next, { flag: 'wx' });
    await rename(temporary, path);
}
console.log(JSON.stringify({ records: records.length, idsAdded: added,
    originalSha256: createHash('sha256').update(original).digest('hex'),
    behavioralFieldsChanged: 0 }));
