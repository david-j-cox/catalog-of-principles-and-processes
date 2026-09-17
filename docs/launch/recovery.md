# Import, Backup and Recovery

These commands are operator templates, not executed operations. Use local,
disposable databases for rehearsals. A checksum check is not a restore test.
Never attach database dumps, auth data, connection strings, `.pgpass`, service
configuration or raw query output to a public release.

## Connection Preparation

Use PostgreSQL service definitions and a protected password file outside the
repository. The example service names `catalog_import`, `catalog_backup` and
`catalog_restore_test` are placeholders, not configured services. Confirm their
host, database and role privately before use; do not put passwords in commands,
shell tracing, copied terminal output or environment dumps. Select pg tools
compatible with the source database version.

## Initial Import

Use the [confirmed import contract](data-contract.md). Import
the complete raw legacy array, including excluded records, into the private
schema. Do not seed from the public index or per-article projection: those omit
excluded records and intentionally reset authenticated review fields.

```sh
node tools/release/validate-data.mjs --expected-count 11920
node tools/release/prepare-import.mjs --out "$CATALOG_IMPORT_REHEARSAL_SQL" --expected-count 11920
psql -X --set=ON_ERROR_STOP=1 --dbname=service=catalog_import --file=supabase/migrations/202609120001_catalog.sql
psql -X --set=ON_ERROR_STOP=1 --dbname=service=catalog_import --file="$CATALOG_IMPORT_REHEARSAL_SQL"
```

Set `CATALOG_IMPORT_REHEARSAL_SQL` to a new file in a restricted directory outside
the repository. The generator safely dollar-quotes the raw array, enables
`ON_ERROR_STOP`, and supplies its own explicit transaction ending in `ROLLBACK`.
The SQL prints summary counts and mode; the generator reports `executed: false`.
No credentials or connection string are required to generate it. Do not use
`psql --single-transaction` around this already-transactional script. Treat counts
from a rollback rehearsal as provisional, and check the psql exit status.

After the rehearsal and operator decision, generate a separate commit artifact:

```sh
node tools/release/prepare-import.mjs --out "$CATALOG_IMPORT_COMMIT_SQL" --mode commit --expected-count 11920
psql -X --set=ON_ERROR_STOP=1 --dbname=service=catalog_import --file="$CATALOG_IMPORT_COMMIT_SQL"
```

Both SQL files include the raw legacy records and must stay out of public
artifacts. The generator refuses an existing output file. Record its SQL and
source digests; line-ending changes alter the source digest even when values do
not change. Do not concatenate raw JSON into shell arguments or SQL literals.
Apply the migration only
to its intended clean/schema-compatible target; it is not a repeatable reset.
The import role must be the trusted DB owner with access to the private seed
function, never a browser client or authenticated end-user role.

For a committed import into an initially empty database and the current source,
expect 11,920 article
rows, 560 exclusions, 11,360 public records and 11,920 version-1 import revisions.
There must be zero authenticated reviews from this import. Verify exact UUID
coverage, legacy counts, original reviewed flags, evidence/source fields and
exclusion reasons against the original source. Repeat the same import in the
isolated rehearsal to test skip counts; deliberately change one fixture to
verify conflict rollback. Do not describe these expectations as observed results.

## Bounded API Import

The Supabase CLI can execute SQL through its separately authenticated connection:
`supabase db query --linked --project-ref <ref> --file <path>`. Use
`prepare-import.mjs --format sql` for SQL-only executors. A single full-catalog
request exceeded the hosted API's size limit (HTTP 413); do not retry the same
oversized request or weaken database permissions to work around it.

`prepare-staged-import.mjs --out <new-private-directory> --expected-count 11920`
generates bounded upload artifacts without connecting or executing anything.
They contain raw catalog data and must remain outside public release assets.
The default chunks hold at most 512 KiB of original source bytes. The generated
directory is mode 0700, files are 0600, and existing output is never overwritten.

1. Verify the intended project and current catalog state. Record the manifest
   and source hashes; verify each artifact against its manifest before execution.
2. Execute `setup.sql` once. It creates a source-specific transient table inside
   `catalog_private`, enables RLS, and revokes all browser-role permissions.
   It deliberately fails if that staging table already exists; inspect it before
   resuming instead of recreating or dropping it blindly.
3. Execute the numbered `chunk-*.sql` files sequentially. Each validates a SHA-256
   checksum. Exact retries are harmless; conflicting retries fail and never
   overwrite a staged chunk. Stop on any nonzero CLI exit status.
4. Execute `verify.sql`. Confirm chunk count, original file byte count, and exact
   source SHA-256 against the manifest. Partial uploads create no article rows.
5. Execute `rehearsal.sql`. It locks the staging table, verifies the complete
   original file, seeds in a transaction, compares every reconstructed record
   against the source, checks exclusions/legacy counts/import revisions, and
   rejects unexpected authenticated reviews on the imported articles. It rolls
   everything back, including staging-table deletion. Verify committed counts
   remain unchanged afterward.
6. After the rehearsal and operator decision, execute `commit.sql`. It performs
   the same checks and removes its staging table in the same commit. Confirm
   article/revision/public/exclusion counts, full-content fingerprint, zero
   synthetic authenticated reviews, and public/private API behavior separately.

If a request times out or disconnects during finalization, inspect live counts,
content, and staging-table existence before retrying. The seed contract refuses
to overwrite changed records. This is initial import tooling, not a restore of
live accounts, proposals, reviews, or moderation history.

The generated `rehearsal-psql.sql` is a **local-test-only** harness. It creates
staging, tests missing/corrupt pieces and private grants, retries a piece, runs
the rollback rehearsal, and removes staging. Run it with
`bash tests/database/run-local.sh <path>` against that script's disposable UTF-8
database, never against the hosted production project.

## Private Backup

Choose an approved restricted directory outside the repository, confirm it is
not cloud-synced publicly, and set the variables below to new file paths there.
Never reuse an existing backup filename. A full logical dump is needed because
`catalog_private` tables depend on public functions and auth identities. A
schema-only selection is insufficient for complete recovery. Document provider
configuration, role/grant recreation, extensions, and auth-provider recovery
separately; `pg_dump` does not capture every service setting or cluster role.

```sh
umask 077
pg_dump --format=custom --dbname=service=catalog_backup --file="$CATALOG_BACKUP_FILE"
node tools/release/verify-backup.mjs record --backup "$CATALOG_BACKUP_FILE" --receipt "$CATALOG_BACKUP_RECEIPT"
pg_restore --list "$CATALOG_BACKUP_FILE"
```

Stop if `pg_dump` fails; never record or retain a partial dump as a valid backup.
Record the receipt digest separately. Restrict access to `pg_restore --list`
output because it may reveal schema details. The receipt contains format, size
and SHA-256 only. The tool checks the custom-dump header and hashes all bytes;
it does not parse PostgreSQL contents or assert that auth data can be restored.
Encrypt private backups using the operator's approved process, with recovery
keys stored separately. Set retention, frequency, recovery-point and
recovery-time objectives through an explicit business decision.

```sh
node tools/release/verify-backup.mjs verify --backup "$CATALOG_BACKUP_FILE" --receipt "$CATALOG_BACKUP_RECEIPT" --expected-sha256 "$CATALOG_RECEIPT_SHA256"
```

If encrypted, verify the archived encrypted object's digest as well as the
decrypted dump receipt. A receipt stored only beside the dump is an integrity
check, not an independently trusted authenticity record.

## Isolated Restore Test

Provision a separate empty compatible database with required roles/extensions
and the agreed auth recovery prerequisites. Disable outbound email, production
callbacks and real-user login. Verify the `catalog_restore_test` service points
there. Do not use `--clean`, production credentials, or the live database for
this rehearsal.

```sh
pg_restore --exit-on-error --single-transaction --no-owner --dbname=service=catalog_restore_test "$CATALOG_BACKUP_FILE"
```

The restore role must be able to recreate the required objects and grants.
Do not pre-apply the catalog migration when restoring its full schema from the
dump. Provider-managed auth schemas may require a provider-specific restore
procedure; agree that procedure before running this template. `--no-owner`
changes object ownership, so test the restored owner and execute privileges.
Preserve the original `auth.users` UUIDs for `profiles` and `moderators` foreign
keys; creating replacement accounts with new IDs does not restore those links.

Compare counts from the backup's consistent database snapshot for `articles`,
`proposals`, `reviews`, `revisions`, `profiles`, and `moderators`; also compare
exclusions, UUID sets, versions, accepted/pending decisions and current agreement
totals. Capture counts during a controlled write pause or through a coordinated
PostgreSQL snapshot, not from a later changing database. Report aggregates only.
Check foreign keys, unique constraints, immutable-history triggers, RLS and RPC
grants. Test private-table denial, anonymous public reads, authenticated proposal
submission, retry idempotency, stale-version rejection and moderator decisions
with test identities. Confirm excluded records and private profile fields remain
unavailable through public endpoints.

Record backup hash, DB/tool versions, target identifier, start/end times,
expected/actual counts, failed checks, and recovery steps in a restricted drill
log. Mark the restore successful only after all checks pass. Restore duration
and data loss are measured outcomes of the drill, not promised service levels.

## Rollback

1. Record the incident, current code/database versions and last verified public
   snapshot. Preserve current private state before any recovery changes.
2. Pause contributions through the supported operational mode. Confirm write
   routes actually reject requests; hiding forms alone is insufficient.
3. Verify the previous public release against its trusted manifest digest. Use
   an explicit readonly mode that shows the snapshot identity. Treat live API
   failure as failure until an operator intentionally selects this mode.
   For a bare static archive host with no `/api/config`, use `?snapshot=1` and
   confirm the persistent "Archived snapshot" banner. A configuration 503 must
   not trigger an implicit fallback. The archive query restores browsing only.
4. Restore privately into a separate target and complete the checks above.
   Determine which accepted writes occurred after the backup and how to
   reconcile them. Do not blindly replay proposals or overwrite a live DB.
5. Test compatible Worker/API/schema versions and update origins/callbacks if
   needed. Switch service only through the approved operational procedure.
6. Reopen contributions after checking auth, writes, review/version integrity
   and the moderation queue. Record what was restored, lost or reconciled.

A static snapshot restores browsing only. It cannot recover profiles, private
proposals, authentication, immutable revisions, or accepted live review history.
