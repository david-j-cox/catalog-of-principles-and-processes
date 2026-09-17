import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { lstat, open, writeFile } from 'node:fs/promises';
import { isMain, jsonBytes, parseArgs, readRegularFile, runCli, sha256 } from './common.mjs';

export async function inspectBackup(filename) {
  const stat = await lstat(filename);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size <= 5) throw new Error('Backup must be a nonempty regular custom-format dump.');
  const file = await open(filename, 'r');
  try {
    const magic = Buffer.alloc(5);
    await file.read(magic, 0, 5, 0);
    if (magic.toString('ascii') !== 'PGDMP') throw new Error('Expected a PostgreSQL custom-format dump.');
  } finally { await file.close(); }
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(filename)) { hash.update(chunk); bytes += chunk.length; }
  if (bytes !== stat.size) throw new Error('Backup changed during verification.');
  return { schema_version: 1, format: 'postgres-custom', bytes, sha256: hash.digest('hex') };
}

export async function recordBackup({ backup, receipt }) {
  const result = await inspectBackup(backup);
  const bytes = jsonBytes(result);
  await writeFile(receipt, bytes, { flag: 'wx', mode: 0o600 });
  return { recorded: true, ...result, receipt_sha256: sha256(bytes), restore_tested: false };
}

export async function verifyBackup({ backup, receipt, expectedSha256 }) {
  const bytes = await readRegularFile(receipt);
  if (expectedSha256 !== undefined && (!/^[a-f0-9]{64}$/.test(expectedSha256) || sha256(bytes) !== expectedSha256)) throw new Error('Receipt does not match the trusted digest.');
  let expected;
  try { expected = JSON.parse(bytes.toString('utf8')); }
  catch { throw new Error('Invalid backup receipt JSON.'); }
  const actual = await inspectBackup(backup);
  if (!expected || Object.keys(expected).sort().join(',') !== 'bytes,format,schema_version,sha256'
    || Object.keys(actual).some((key) => actual[key] !== expected[key])) throw new Error('Backup size, format or digest mismatch.');
  return { verified: true, ...actual, receipt_sha256: sha256(bytes), pinned_digest_checked: expectedSha256 !== undefined, restore_tested: false };
}

if (isMain(import.meta.url)) runCli(async () => {
  const [command, ...argv] = process.argv.slice(2);
  if (!['record', 'verify'].includes(command)) throw new Error('Usage: verify-backup.mjs record|verify --backup FILE --receipt FILE [--expected-sha256 RECEIPT_DIGEST]');
  const args = parseArgs(argv, ['backup', 'receipt', 'expected-sha256']);
  if (!args.backup || !args.receipt) throw new Error('Both --backup and --receipt are required.');
  if (command === 'record' && args['expected-sha256']) throw new Error('A trusted receipt digest is used only with verify.');
  const options = { backup: args.backup, receipt: args.receipt, expectedSha256: args['expected-sha256'] };
  console.log(JSON.stringify(await (command === 'record' ? recordBackup(options) : verifyBackup(options)), null, 2));
});
