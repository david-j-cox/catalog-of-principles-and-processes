import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { inspectBackup, recordBackup, verifyBackup } from './verify-backup.mjs';

test('backup receipts verify bytes, never claim a restore and contain no dump contents or paths', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'catalog-backup-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const options = { backup: path.join(directory, 'private.dump'), receipt: path.join(directory, 'private.receipt.json') };
  // This is a format-header fixture, deliberately not a database restore test.
  await writeFile(options.backup, 'PGDMP\0PRIVATE-PROFILE-CONTENT');
  const recorded = await recordBackup(options);
  assert.equal(recorded.restore_tested, false);
  assert.equal((await stat(options.receipt)).mode & 0o777, 0o600);
  assert.doesNotMatch(await readFile(options.receipt, 'utf8'), /PRIVATE|private\.dump/);
  assert.equal((await verifyBackup({ ...options, expectedSha256: recorded.receipt_sha256 })).verified, true);
  await assert.rejects(recordBackup(options), /EEXIST/);
  await assert.rejects(verifyBackup({ ...options, expectedSha256: '0'.repeat(64) }), /trusted digest/);
  await writeFile(options.backup, 'PGDMP\0CHANGED');
  await assert.rejects(verifyBackup(options), /mismatch/);
  await writeFile(options.backup, 'not a database');
  await assert.rejects(inspectBackup(options.backup), /custom-format/);
});
