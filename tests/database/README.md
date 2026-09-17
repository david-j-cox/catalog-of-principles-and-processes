# Local Database Regression

Run from the repository root:

```sh
bash tests/database/run-local.sh
```

Requirements: installed PostgreSQL 16+ binaries (`pg_config`, `initdb`, `pg_ctl`,
`psql`, `pg_dump`, `pg_restore`, `createdb`), Bash 3.2+, and Node.js. Set
`PG_BINDIR` to the PostgreSQL binary directory to choose a specific installation.
No npm packages, containers, extension downloads, real credentials, or hosted
services are needed. PostgreSQL may need permission outside a restricted process
sandbox to allocate its shared-memory segment.

The runner always creates a **new disposable cluster** under
`/tmp/catalog-db-test.XXXXXX`, with socket directory matching that path, port
55439, database `postgres`, and fake local owner `catalog_test_owner`. TCP is
disabled (`listen_addresses=''`). The random private socket directory permits
parallel runs even when the numeric port is the same. It overrides connection
environment variables and does not connect to an existing server.

An exit trap stops the cluster, including on failed assertions. Data and logs
remain at the printed temporary path for inspection. No cluster remains running
after the script completes. The test login/claim functions are **fixtures only**;
never install `bootstrap.sql` or the test helpers in Supabase/production.

## Files and Coverage

| File | Purpose |
| --- | --- |
| `bootstrap.sql` | Local `anon`/`authenticated` roles, `auth.users` with is_anonymous and private email/metadata, and `auth.uid()` reading stub JWT claims. |
| `regression.sql` | Transactional allow/deny assertions, ends with ROLLBACK. Raises on any unexpected success or wrong SQLSTATE. |
| `concurrency.sql` | Committed fixtures needed by separate test connections. |
| `concurrency.sh` | Nine simultaneous-session scenarios with observed lock waits. |
| `catalog-data-check.cjs` | Imports the current raw data.json with its real UUIDs, checks counts/exclusions/legacy markers/revisions, repeats exactly, searches, and rolls back. Does not edit the source. |
| `restore.sh` | Dumps catalog schemas plus stub Auth, restores into a second empty local database, compares all catalog data/public projections by fingerprint, and tests restored anonymous permissions. |
| `run-local.sh` | Isolates cluster startup/shutdown and runs every check. |

Regression coverage includes strict field/type/length/evidence validation;
unsafe source URLs; anonymous-role and anonymous-identity rejection; private
profile/role/proposal permissions; forged metadata; self-moderation; immutable
proposal/history rows; exact/different-content request retries; rejected-review
retries; replay after version advance; independent accepted-review uniqueness;
all review outcomes; the three-distinct-reviewer milestone; superseding prior
review state; legacy counts including duplicates/blanks; exclusion truthiness;
public legacy/source provenance and approved historical data; opt-in and opt-out;
opaque public identifiers with no Auth UUID leakage; direct-RPC hourly/pending
quotas with capacity-neutral retries and stable `P0429` denials; new DOI/URL/citation guards;
process fallback; search limits and literal `%`/`_`; and RLS defense even after
an accidental table SELECT grant.

Concurrency scenarios verify:

1. Two different request IDs cannot submit duplicate reviews.
2. Two identical concurrent requests create one proposal.
3. Concurrent reuse of a request ID with different content fails.
4. Submission waiting behind an edit rejects the stale version.
5. Review acceptance waiting behind an edit rejects the stale version.
6. Two moderators accepting one review store it once.
7. Competing content edits increment the version once.
8. Competing new proposals with the same DOI create one article.
9. Competing submissions for the last hourly quota slot create one proposal.

Each race holds the first transaction at an advisory-lock barrier, observes the
second connection actually waiting, then releases the first. Assertions inspect
committed state afterward. The controller terminates only its own dedicated
`catalog-race-gate` connection in this disposable server to release the barrier.
Race fixtures commit for cross-session visibility; the whole test cluster is
then stopped. Ordinary regression and full catalog fixtures roll back.

## Generated Import Rehearsal

To additionally execute a trusted release-generator rehearsal file, supply its
absolute path. It must end with ROLLBACK, not COMMIT:

```sh
bash tests/database/run-local.sh /private/tmp/catalog-import-rehearsal-20260912.sql
```

The file executes with `psql -X -v ON_ERROR_STOP=1` in the same disposable test
database. The runner compares all six table counts before and afterward and
fails if the rehearsal leaves committed rows. Its result is saved as
`generated-import-rehearsal.log`. Counts from committed concurrency fixtures
are expected; an empty database is not required for the rehearsal.

## Independent SQL Execution

For a separately created disposable database, as its owner:

```sh
psql -X -v ON_ERROR_STOP=1 -f tests/database/bootstrap.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/202609120001_catalog.sql
psql -X -v ON_ERROR_STOP=1 -f tests/database/regression.sql
bash tests/database/concurrency.sh
node tests/database/catalog-data-check.cjs
bash tests/database/restore.sh
```

These commands inherit the chosen local connection environment. The bootstrap
intentionally fails when roles/auth already exist. Use `run-local.sh` to avoid
affecting an existing database. A regression failure exits psql and aborts the
open transaction. Stable permission denials assert SQLSTATE `42501` rather than
matching server error wording.

The suite verifies database behavior, including a logical backup/restore with
stub identities. It does not test hosted Supabase Auth issuance, PostgREST's
exposed-schema configuration, service infrastructure, or production backup
permissions. Those require deployment-stage checks; no deployment is performed.

## Executed Validation

On 2026-09-12, PostgreSQL 16.14 (Homebrew), the final suite exited 0:

- 175 SQL assertions, with rollback of ordinary fixtures, including direct-RPC
  hourly/pending caps and quota-neutral idempotent retries.
- Nine real concurrency scenarios, with observed lock waits, including competing
  submissions for the last hourly quota slot.
- All 11,920 current source UUID records imported, 11,360 public, 560 excluded,
  651 legacy signoff markers, and 11,920 revision snapshots. No imported
  authenticated reviews. Exact retry skipped all 11,920. Both calls rolled back.
- The release-generated `/private/tmp/catalog-import-rehearsal-20260912.sql`
  returned `inserted=11920, skipped=0`, then rolled back. Committed counts before
  and after matched across all six tables: 9 articles, 12 revisions, 1 review,
  41 proposals, 6 profiles, 2 moderators (the concurrency fixtures).
- Full logical backup/restore preserved all six catalog tables and public
  projections byte-for-byte by JSON fingerprint, including opaque public IDs,
  and retained anonymous permission denial. This round trip used the committed
  concurrency fixtures, not a committed full-catalog import or real Auth users.

Run logs: `/tmp/catalog-db-test.vCBMVO`; race logs:
`/tmp/catalog-races.8jAg3U`; restore archive/log:
`/tmp/catalog-restore.cF82mK`. The disposable cluster was stopped. These temporary
artifacts are local evidence and may be removed by the operating system.
The release source SHA-256 was
`5d14deab6a9eee143b503048b42bf2bbf5af339189d462db904dfe3efc2191ff`.
