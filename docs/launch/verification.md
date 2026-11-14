# Launch Verification

Verified September 12, 2026, at 21:49 UTC. These are engineering checks on a
local candidate, not approval to publish or evidence that the scientific labels
are correct. All agents' backend work was independently checked by the parent.

The candidate identifiers and browser/database results below describe the
original hardening baseline. The later contact update supersedes that build in
`dist`; see the content-update record at the end of this document.

## Results

| Check | Result |
| --- | --- |
| JavaScript, Worker/SDK, release tooling | 94 tests passed: nine integrity, 55 Worker, 30 release-tool tests. |
| PostgreSQL regression | Parent rerun: 175 assertions passed against the final migration. |
| Concurrent database sessions | Nine scenarios passed, including competing edits, duplicate reviews/new articles, idempotent retries, stale acceptance and the final hourly quota slot. |
| Full-catalog import | All 11,920 UUID records imported; 11,360 public and 560 excluded. Exact repeat skipped all 11,920. Transaction rolled back. |
| Generated import SQL | Parent executed the current-source SQL in a separate rollback transaction. Committed counts for all six tables were unchanged. |
| Local backup/restore | Full fixture schema/data round trip preserved the state fingerprint and denied anonymous private-table access. This used nine committed fixture articles and stub Auth, not hosted Supabase. |
| Browser | Full-corpus map, zoom, drag/pan, keyboard selection, desktop/390px/768px layouts, lazy loading, search, CSV, rendered MathJax, CSP, signed-out restrictions, mocked sign-in/correction/review/moderation, mobile review form, and nonoverlapping feedback passed. |
| Failure states | Configuration/network/JSON failures stop loading; live outages never silently load old snapshots. Explicit `?snapshot=1` has a visible archive banner and no account access. |
| Independent review | Anonymous identities, OAuth logout CSRF, public Auth UUID exposure, bootstrap fallback, and direct-RPC quota bypass addressed and rechecked. |
| Release verification | Current source, manifest, inventory, per-file hashes, provenance, exclusion rules and all eight frontend assets matched. |
| Original scientific data | Removing the added UUID field yields a deep-equal match to all original records in Git HEAD. Diff is exactly 11,920 inserted ID lines. |
| Cloudflare bundle | Final dry run passed: 811.23 KiB uncompressed, 162.03 KiB gzip. No deployment. |
| Production preflight | Correctly refuses deployment without a configured production origin; privacy gate remains false. |
| Code hygiene | JavaScript syntax checks and `git diff --check` passed. |

The import preserves 651 historical signoff markers without introducing any
authenticated reviews. Validation reports 119 preexisting AI-status
inconsistencies as warnings, not automatic scientific corrections.

Initial index: 5,624,586 bytes (1,262,481 with local gzip). Search data is loaded
only when requested: 13,892,525 bytes (4,612,089 with local gzip). These are
measured payload sizes, not production transfer-time or load-test guarantees.

## Candidate Identity

```text
source_sha256: 54864f3eaf701f55c700660258b776521b46d55e9daa51f1fb6b92f23192823f
snapshot_version: sha256-6ad18133937b456842acc0cf75c0ecd1dd2b5724ecdc40b3a74b27f2265a3ef8
manifest_sha256: 7229b3ceec73f7999e7f329ca47ab48122df3c3a2b379433694759edb4a208e7
migration_sha256: b3988f8490a0f80da5147fc8d8393074ad0a8c80b6713da4f089677fe4276de9
worker_sha256: 7881df5b1b731bc2163c2e756d8845aaabed76bbee42098b6ae5b9e2c31b057c
import_sql_sha256: 899b22313a5d07f35b386e970075a92070247ab360b3cc78fa60e6a4e0d1e8cd
restore_state_fingerprint: 2207347faf6245c9fb76717427cec64f
```

Artifacts: rebuilt `dist` (see update below); baseline screenshots in `test-results/browser`; parent DB
logs in `/tmp/catalog-db-test.AggA1F`; concurrency logs in
`/tmp/catalog-races.IjZD0n`; fixture restore in `/tmp/catalog-restore.9Go2Ek`;
generated rollback script in `/private/tmp/catalog-parent-import-20260912.sql`.
The test database was stopped. Temporary artifacts are not a durable archive.

The final database enforces 30 new proposals per rolling hour and 100 pending
proposals per user, including direct RPC calls. Exact retries return their
existing receipt before quota checks. These limits are safeguards for the pilot,
not protection against every abuse pattern.

## Still Required

- The intended Supabase project, schema, import, and anonymous public API are
  now verified; see the hosted records below. Select the pilot address and
  complete the Cloudflare deployment and authenticated application tests.
- Verify actual Cloudflare execution and hosted Supabase Auth/PostgREST end to
  end, including real email delivery, callback configuration and session expiry.
  Local Wrangler startup failed with `EBADF`; the successful bundle dry run is
  packaging evidence only. Browser tests used the real Worker handler through
  a read-only Node adapter; signed-in UI requests were explicitly mocked.
- Finalize operator identity, retention/removal policy and
  software/data/contribution rights. Keep `PRIVACY_READY=false` until done.
- Appoint moderators, conduct the 5-10-person researcher pilot, and test provider
  backup/restore and rollback procedures. A fixture restore is not production recovery.
- Complete a hosted CI run and release approval, then update manuscript URLs,
  workflow descriptions and screenshots to the deployed version before submission.

No commit, push, publication, archive DOI, or deployment is claimed by this log.
A subsequent code/data change requires fresh verification and candidate hashes.

## Contact Update

The author selected `catalog-of-behavioral-principles-and-processes` as the
website deployment name and `cox.david.j@gmail.com` as the public privacy/account
contact. The local notice and launch notes now record these decisions. The full
public URL, provider connection, retention policy and request-handling process
remain pending; `PRIVACY_READY=false` is unchanged.

After the contact-only frontend edit, all 94 automated tests passed. The build
and source-based snapshot verification passed, and a focused check confirmed
the built notice's exact mailto link and unchanged production privacy gate.
The database and full browser suites were not rerun for this content edit.

```text
snapshot_version: sha256-40f9a3dfab9f76bfe058aa0ad5f23fbe23c7d2fd00df4f5c245818cab49c52ff
manifest_sha256: 00e844b6761b38dde4e5914f37f23f048aa4702203712dce241bdd583d478f55
```

No email was sent, no sender service or account role was configured, and no
deployment was performed.

## Cloudflare Connection Update

Later on September 12, Wrangler login succeeded and `wrangler whoami` verified
the account. The main Codex Cloudflare MCP connection also completed OAuth;
`codex mcp list --json` with normal keychain access confirmed `o_auth`. Official
Cloudflare skills were installed. Only the authenticated main connection and
public documentation connection remain configured. Three redundant specialized
connections were removed after the user reported repetitive authorization flows.

This supersedes the earlier unauthenticated-account status, not the runtime,
Supabase, deployment, or release limitations above. See
[restart-handoff.md](restart-handoff.md) before resuming setup. No credentials
are stored in these project notes.

## Post-Restart and Supabase Update

After restart, the main Cloudflare MCP account request succeeded with HTTP 200.
The Workers subdomain request reported that no workers.dev subdomain exists yet;
no hosting address was created or enabled.

Supabase MCP authorization then succeeded through a URL launched in Chrome for
the author to complete. The CLI confirmed successful login and exited normally.
The default registration had rejected an unsupported scope list; the successful
attempt used explicit supported scopes and DCR, documented in the restart handoff.
No credentials or one-time authorization URLs are recorded here.

The next turn's tool inventory did not yet include Supabase. Project discovery,
hosted database access, migrations/imports, and end-to-end testing remain pending.
No scientific data, application code, deployment, or public-registration state
changed during these connection checks.

## Supabase Discovery After Reload

On the subsequent restart, Supabase tools loaded and both project and
organization listing succeeded with the existing authorization. The only listed
organization is `bds-lab`, containing three differently named projects and no
catalog project. No additional sign-in was needed. Organization selection, cost
approval, project creation, and hosted database access remain pending. Existing
project data and schemas were not inspected or modified.

## Separate Pro Organization Decision

After reviewing the two-active-project Free-plan limit and published pricing,
the author chose a separate Pro organization for the catalog, with an estimated
$25/month baseline for one Micro project before taxes, add-ons, and overages.
This supersedes the earlier intention to create the catalog inside `bds-lab`.
The existing organization and all its projects remain untouched.

The new-organization setup page was launched in Chrome for the author to create
the organization and approve billing. The available MCP tools do not expose
organization creation or subscription changes. No new organization, paid plan,
or catalog project is yet verified as created. See the restart handoff before
resuming; do not treat this decision or the browser launch as a completed purchase.

## Author-Reported Project Creation

The author's next screenshot showed the organization `Principles and Processes`
with a PRO badge, followed by their report that the project was created. The
organization/project settings have not yet been independently verified. Fresh
MCP listings still show only `bds-lab`, suggesting the saved grant may be limited
to that organization. Requested the new dashboard URL to test direct access
before starting another authorization flow. No hosted migrations, imports, or
configuration writes have occurred, and no existing project was changed.

While waiting for that URL, reran `npm test`: all 94 tests passed. Source
validation passed for 11,920 records, 11,360 public and 560 excluded; the existing
legacy AI-status warnings remain. The source and migration SHA-256 hashes still
match the recorded baseline. This is a local pre-import check, not hosted
database verification or validation of the scientific labels.

## Hosted Supabase Setup

Verified September 12, 2026, at 22:53 UTC. The author supplied project
`xwnyfpzepbwqnghsjqwm`. Direct MCP project/organization access succeeded with the
existing authorization, despite incomplete account-wide listings. No new MCP
login was required and no other project was inspected or changed.

- Actual project name: `david-j-cox's Project`.
- Organization: `Principles and Processes`, ID `ehepwnbrtjbchtcywuik`, plan `pro`.
- Region `us-west-2`, status `ACTIVE_HEALTHY`, PostgreSQL 17.6.
- API origin: `https://xwnyfpzepbwqnghsjqwm.supabase.co`.
- Initial state: no public/catalog application tables or migrations; zero Auth users.
- Compute size, spend controls, Auth signup/provider settings, and backup
  configuration were not independently verified.

Applied the already-tested catalog migration, followed by a focused permission
fix for the platform-created `public.rls_auto_enable()` event helper. Its
automatic-RLS trigger remains enabled; anon/authenticated EXECUTE is now revoked.
The fix makes no changes when that optional helper is absent.

| Local Migration | Hosted Version | SHA-256 |
| --- | --- | --- |
| `202609120001_catalog.sql` | `20260912223501` | `b3988f8490a0f80da5147fc8d8393074ad0a8c80b6713da4f089677fe4276de9` |
| `20260912224802_restrict_rls_helper.sql` | `20260912225038` | `6ae3a438864b042d631af2c5883a7d422342151047c37a62ee05cb345968c47a` |

The MCP migration tool allocated hosted versions. Reconcile migration history
before using CLI migration push; do not replay either migration blindly.

All six application tables have RLS, no anonymous SELECT permission, and no
authenticated INSERT/UPDATE/DELETE permission. The API exposes approved public
functions, not the private schema. Real HTTPS probes with the publishable client
key, without a user session, produced:

| Probe | Result |
| --- | --- |
| Index, search, contributors | HTTP 200; empty arrays, as expected before import. |
| Own proposals and session profile | HTTP 401, PostgreSQL `42501` permission denied. |
| Automatic-RLS helper | HTTP 401, `42501`; permission denied. |
| `catalog_private` schema request | HTTP 406, `PGRST106`; schema not exposed. |

The initial probe expected 404 for the helper; Supabase instead returns explicit
401/42501 denial. Corrected that expectation and reran all seven probes
successfully. This is anonymous API verification, not real authenticated
contribution/moderation or email/session verification.

Security advisors no longer flag the helper. Remaining findings are four
intentional public-read SECURITY DEFINER functions, ten intentional
authenticated callable functions, and six INFO notices for private RLS tables
without policies. These match the RPC-only design; they are not a claim of zero
warnings or comprehensive hosted security validation. Public function arguments,
identity guards, private grants, and fixed search paths are checked locally.

Fresh local results: 94 automated JavaScript/Worker/release tests; 175 database
regression assertions plus three helper assertions; all nine concurrency
scenarios; a full 11,920-record import/retry rehearsal rolled back; fixture
backup/restore passed. The helper test covers absence, repeated application,
revoked client access, an active RLS event trigger, and unchanged catalog grants.
Temporary local logs: `/tmp/catalog-db-test.ghc5gn`,
`/tmp/catalog-races.RWsQvP`, `/tmp/catalog-restore.n44L5H`. Test servers stopped.
The source hash remains `54864f3eaf701f55c700660258b776521b46d55e9daa51f1fb6b92f23192823f`.
No scientific fields changed; no browser suite or Cloudflare runtime was rerun.

### Import Blocker

The hosted database still contains **zero articles, revisions, reviews, and Auth
users**. No source records were uploaded. MCP `execute_sql` uses
`supabase_read_only_user` and read-only transactions; a no-row UPDATE failed
with `25006`, confirmed in the provider log. This is not an expired login or
Postgres recovery mode. No attempt was made to disable read-only settings,
escalate SQL roles, or bypass that restriction using a different tool.

The official CLI was downloaded and its connection options inspected. A query
with `--linked --project-ref xwnyfpzepbwqnghsjqwm` reports that its separate CLI
access token is absent. Requested permission to open a one-time CLI sign-in in
Chrome; none has started. No credentials, tokens, or keys are stored in this log.

Production `workers_dev` and `preview_urls` remain false, and `PRIVACY_READY`
remains false. No website deployment or application registration was enabled.
The live-data import, authenticated tests, privacy decisions, pilot, recovery
exercise, and release approval remain outstanding.

## Committed Hosted Import

Verified September 13, 2026, at 00:06 UTC (September 12 in New York). This
supersedes the preceding import blocker. The author approved and completed the
separate CLI sign-in in Chrome. Supabase CLI 2.117.0 now queries this project as
`postgres` with read-only mode off. The existing MCP connection was left intact;
there is no outstanding login, verification dialog, or import process.

The SQL-only full import exceeded the API request limit (HTTP 413); a fresh
count confirmed zero article rows. Added a bounded private staging generator.
It transferred 39 checksum-verified pieces, totaling all 20,434,110 original
source bytes. The complete hosted SHA-256 matched the local file. The hosted
rollback rehearsal then validated all 11,920 records, exclusions, historical
signoffs, import revisions and absence of synthetic authenticated reviews.
An independent read confirmed zero articles/revisions/reviews remained after
rollback and the private staging table remained available.

The subsequent commit ran the same checks and dropped staging atomically.
Independent post-commit queries found:

| Item | Verified Count |
| --- | ---: |
| Articles | 11,920 |
| Version-1 import revisions | 11,920 |
| Public articles | 11,360 |
| Excluded articles, retained privately | 560 |
| Historical signoff markers | 651 |
| Authenticated reviews, proposals, profiles, moderators, Auth users | 0 each |
| Revision/data/version mismatches | 0 |
| Remaining staging table | None |

Reconstructing every source record from its UUID, approved data, and historical
provenance produced the same canonical-record fingerprint locally and remotely.
This verifies storage fidelity, not the scientific validity of existing AI tags.
The 119 preexisting AI-status warnings remain; no source science fields changed.

```text
source_sha256: 54864f3eaf701f55c700660258b776521b46d55e9daa51f1fb6b92f23192823f
source_records_sha256: f55b1a02b6c75413c94e7072b29c8342064f20e15cbec710b1abfe289607eb38
staged_manifest_sha256: 4df3b3487115240c09a1a8f884d951a428530cf1e9b316531cc22d4f5ffc1734
staged_commit_sql_sha256: 33e99ae4cc1cfde553e3a9f5418c9b3e30dc154bc09d0318d8dce475e02f483e
```

The canonical-record fingerprint hashes each PostgreSQL JSONB record's UTF-8
text, concatenates those hexadecimal SHA-256 hashes in UUID order, then hashes
that concatenation. The exact-file hash additionally covers original whitespace
and escaped Unicode. Generated private artifacts are in
`/private/tmp/catalog-staged-upload-20260912-v2`; they contain raw scientific
data, not credentials, and are not a durable production backup.

The import additions passed all 100 JavaScript/Worker/release tests. The local
staging rehearsal also demonstrated missing-chunk rejection, per-chunk
corruption rejection, full-file corruption rejection, RLS/no client grants,
exact retry, full record comparison, and unchanged committed fixture counts
after rollback. A local SQL_ASCII test fixture initially rejected escaped Unicode;
the disposable database now explicitly uses UTF-8, matching the verified hosted
encoding. Successful staging logs: `/tmp/catalog-db-test.JJGZKm`.

## Hosted Index Fix

The first populated anonymous API test failed with HTTP 500 / SQLSTATE `57014`.
Provider logs confirmed a statement timeout; the anonymous role's timeout is
3 seconds. Measured DB execution for the original index was 3587.835 ms.
Changed only the index function to aggregate reviews by article/version once,
then join those summaries to the approved articles. The canonical detail
projection, authentication rules, exclusions, and source data are unchanged.

| Local Migration | Hosted Version | SHA-256 |
| --- | --- | --- |
| `20260913000421_set_based_catalog_index.sql` | `20260913000604` | `5144af8741f44993f06f6a0643b98cde6c671f0d1a2eb58313772486c46a00c4` |

The parent verified exact equality with the original canonical projection for
the complete imported corpus and after the regression suite's edits, reviews,
and moderation cases. All 176 database regression assertions, three optional
RLS-helper assertions, nine concurrency scenarios, full-catalog import/retry,
and fixture backup/restore passed on UTF-8. Final DB logs:
`/tmp/catalog-db-test.vxaqsA`; test database stopped.

Post-fix DB execution measured 923.543 ms. The real anonymous HTTPS checks passed:

- Index HTTP 200: all 11,360 expected UUIDs exactly, version 1, empty new review
  signoffs, false authenticated-reviewed flags, and matching per-row historical
  counts. The index request took 2233 ms including transfer/JSON parsing.
- Empty search returned exactly the same public UUID set; `reinforcement`
  returned 3,077 IDs, matching the local SQL result (175 ms and 654 ms requests).
- Sample historical-signoff detail preserved title/signoffs, one import revision,
  and zero new reviews. Excluded detail returned null. Contributors returned [].
- Signed-out own-proposal/profile requests and the internal RLS helper returned
  HTTP 401 / `42501`; the private schema returned HTTP 406 / `PGRST106`.

These are single-run measurements and functional checks, not traffic/load or
availability guarantees. No role timeouts or security grants were relaxed.
The MCP read-only role itself cannot execute `catalog_index`; its permission
denial was handled by querying private counts with that inspection role and
testing the actual application endpoint with the publishable client key.

Local CLI connection state under `supabase/.temp/` is now ignored by Git. No
verification codes, tokens, passwords, or keys were added to repository files.
No Cloudflare deployment, authenticated end-to-end application test, real email
delivery, production recovery exercise, or public-registration launch occurred.
Privacy/rights/operator decisions, moderation appointments, the researcher pilot,
hosted CI and release approval remain open. GitHub was not committed or pushed.

## Authorized Hosted Read-Only Preview

Verified September 13, 2026, at 00:29 UTC (September 12 in New York). The author,
on their phone, explicitly approved a hosted preview with editing/registration
disabled. This supersedes earlier no-deployment status, not live-launch gates.

URL:
https://catalog-of-behavioral-principles-and-processes-preview.behavioral-process-catalog.workers.dev

The separate `preview` Worker serves the verified static snapshot of all 11,360
public articles, not a live Supabase connection. No database write/migration,
account creation, custom-domain purchase or Cloudflare plan upgrade occurred.
Original top-level production routing/privacy settings remain unchanged.

| Check | Result |
| --- | --- |
| Unit/release tests | All 101 passed, including forced read-only preview despite otherwise valid live bindings/privacy readiness. |
| Release | Explicit readonly preflight, source/manifest verification and Wrangler bundle dry run passed. |
| Hosted configuration | MCP verified only assets and public preview variables; no Supabase URL/key. Preview guard true; privacy/GitHub flags false. |
| Routing | Named workers.dev route enabled; version preview URLs disabled; final recorded version deployed at 100%. |
| Real HTTPS | HTTP 200, CSP/security headers and noindex/nofollow/noarchive. TLS verification never disabled. |
| Data fidelity | Entire served index and representative detail match build bytes exactly; 11,360 public records. |
| Access limits | Tested excluded article denied via static/API routes. Raw source, local vars, Wrangler config, launch docs and CLI connection file return 404. |
| Account/contribution denials | Email/OTP/GitHub/callback, proposal, profile, moderation and decision probes return 503/READ_ONLY with no cookie; session returns null. |
| Hosted browser | Actual 1440px desktop and 390px touch-phone: all cells rendered, nonblank canvas, visible cursor, zoom/drag, real tap/click popup, lazy search, no overflow or JavaScript errors. |
| Phone correction | Screenshot inspection found centered overflow clipped the first tab. Left-aligned mobile scrolling/nonshrinking tabs fixed it; first-tab visibility and last-tab reachability checked. |
| Browser regression | Full local desktop/390px/768px suite passed after CSS change, including explicitly mocked authenticated workflows. |
| Hygiene | Syntax and diff checks passed. Scientific source hash unchanged. |

MCP reads worked, but subdomain creation returned 10000. The existing Wrangler
CLI login successfully registered the package-derived account subdomain and
deployed without another sign-in. The app origin was reconciled to the assigned
address and redeployed. New-host TLS handshake failures resolved by 00:25 UTC;
hosted tests then passed with normal certificate validation. Transient asset
upload retries succeeded. An absent pinned browser download was handled through
`CHROMIUM_EXECUTABLE` using cached headless Chromium build 1234, not the user's
Chrome session. All deployment/test processes and local test servers exited.

```text
worker_version: fafb8311-a000-418b-905d-696992ebf994
deployment_id: 6ab008e7-08fb-43a0-a0b5-38f1b6a962b4
source_sha256: 54864f3eaf701f55c700660258b776521b46d55e9daa51f1fb6b92f23192823f
worker_sha256: 638c42a892a23a09fbe0eb83a04c797a8f976c890ee34544446c166f15164fe8
wrangler_sha256: 8191260f8d56b02700169ba46bf51479911b57d36a905e78ef7b92b8e463b0ab
snapshot_version: sha256-a4ac56f05d1b437fedeed4b71750e3a53a22ba0f2160b95fe319588358db00ec
manifest_sha256: 67904d8892c0691a2b7fca9fbce004120a0d5a6ec767ac30e392b2c6510ea630
```

Hosted test: `tests/hosted-preview.cjs`. Visually inspected screenshots are in
`test-results/hosted-preview`; local regression images in `test-results/browser`.
No credentials were copied into project files. No Git commit/push occurred.

This is a public-link read-only snapshot, not private hosting, scientific label
validation, a load test, or a researcher pilot. It does not auto-sync database
changes. Authenticated/email flows, privacy/operator/rights decisions, moderation,
hosted CI, production recovery, live release approval and manuscript alignment
remain open. Database tests were not rerun for this Worker/CSS-only change;
the earlier evidence describes the unchanged database.

## Article Link and AI Coverage Correction

Verified September 13, 2026. The author's requested source-link change is live in
the read-only preview. `Open article` is a validated absolute HTTP(S) source link
with `target=_blank` and `rel=noopener noreferrer`. Missing/unsafe URLs are not
navigable. The old copy-to-clipboard action was removed. Hosted and local browser
checks passed for desktop and touch phone; the new-tab test intercepts publisher
navigation, so it tests the correct isolated destination, not publisher access.
Map legend now distinguishes recorded AI review from no recorded AI review;
classification logic and scientific data were not changed.

```text
worker_version: 74037388-a413-439d-ae36-c51b5b7a11ae
source_sha256: 54864f3eaf701f55c700660258b776521b46d55e9daa51f1fb6b92f23192823f
snapshot_version: sha256-95d4c28dac7277fff000e76b798bee726369adb63fabf2f1b5378d11a26861ef
manifest_sha256: 79b71e4a1d6653e747b039c6cd5b190748ed6341e8111d5a8c7453e0854b64a1
```

102 unit/release tests passed for that UI release. Hosted checks compared the
complete index and map status counts to source data and tested synthetic status
edge cases. Legacy labels alone do not establish an AI review. A later local
suite including the new corpus tools passed 182 tests, with one opt-in network
test skipped; that network test was separately enabled and passed. These are
engineering checks, not scientific coding accuracy measurements.

The coverage investigation found 817 recorded AI attempts in the 11,920-source
corpus, only 623 in the 11,360-public subset. Thus 10,737 public records have no
recorded AI attempt. The old paired pass/adversarial audit covers exactly 480
records (392 accept, 42 revise, 46 needs human). Their IDs/titles match the source;
they do not establish whole-corpus completion. 629 additional public records
have inherited labels without an AI-review flag. No provenance was fabricated
to make the map purple.

The new whole-corpus protocol, working codebook, immutable ledger, source
collector, blind packets and bounded reviewer executor live under
`docs/corpus-review/` and `tools/corpus/`. The active status file is the continuation
entry point. Six diagnostic source retrievals found four verified abstracts and
two title-only records; two fresh contexts are reviewing these blind. Europe's
full-text XML route returned 404 for five matched PMC records, so alternate
permitted source routes are still being checked. Retrieval is not coding, and
missing full text is not a scientific negative. Raw source artifacts and staged
judgments are ignored under `reports/corpus-review/` and are not public assets.
No new labels, exclusions, equations, human signoffs or database content have
been changed or promoted by this run. No Git commit/push occurred.

## Whole-Corpus Execution Checkpoint

Later September 13, 2026 checkpoint, superseding the six-packet setup status above.
Run `f53fc5a6-5cd6-49c3-a1b9-585fae18a6b2` has 42 valid A/B/C assessments out of
11,920 frozen records, with 11,878 pending and no invalid persisted artifacts.
Dispositions are zero supported, three provisional and 39 needs_human. Of the
560 inherited exclusions, ten have assessments, without any visibility changes.
This is not whole-corpus completion or 42 fully source-supported classifications.

Three real sequential cycles completed for 3, 10 and 20 records, alongside nine
diagnostic records. Parent read every C judgment, checked source-to-claim traces,
held two C attempts for shared unsupported claims, and required a fresh blind
replacement for a structurally rejected first-pass output. Immutable attempts,
actual reviewer/session identities, evidence hashes and A/B/C references remain
under the ignored run directory. Parent checks are in its `assignments/` files.

A completed live cycle resumed without another reviewer dispatch or duplicate
ingest. The executor uses fresh read-only contexts, bounds time and packet size,
rejects oversized packets before dispatch rather than truncating papers, and
stops on invalid/partial/failed outputs. It retains the configured model/account
and requests high reasoning effort for new CLI reviews, without changing global
settings, authentication, billing, resets or safety settings.

Final full suite: **223 tests, 221 passed, two opt-in network tests skipped**.
Real primary retrieval and real CLI runs were separately exercised. Parent
live rechecks verified a structured title-footnote fix and rejection of a
figure-only abstract placeholder. Body-only/abstract-only, missing graphics,
identity mismatch, malformed XML, interruption, resume, source blinding, held
labels, exact references and write integrity have focused regression coverage.
These engineering results do not measure scientific classification accuracy.

Hourly heartbeat `complete-catalog-corpus-review` is confirmed ACTIVE and now
instructed to execute up to three further bounded cycles per wake, parent-check
outputs, and work source/citation repairs alongside the main manifest. All known
workers exited and subagents were closed at checkpoint; the schedule resumes
work rather than a detached process being falsely described as still running.
Actual availability/capacity may interrupt local execution. No reset credits,
extra paid resources, automated commits or scientific publication are authorized.

`data.json` remains SHA-256
`54864f3eaf701f55c700660258b776521b46d55e9daa51f1fb6b92f23192823f`.
No new scientific changes were deployed or imported. See
`../corpus-review/current-run.json`, `progress.md`, `RUNBOOK.md` and
`source-followup.md` for concrete continuation and unresolved source/human gates.

## Local Sources and API Verification

Later September 13, 2026: the user supplied the local JEAB PDF library, reported
a Wiley subscription, and suggested OpenAlex/PubMed. Local inventory completed
832files,686nonempty distinct byte hashes,145identical extra copies and one
zero-byte file. It produced305candidate UUID matches, not305verified identities.
Source files and extracts remain private and ignored, never public web assets.

Two additional20-record main cycles completed; parent read all40new C judgments.
Main ledger is now82validABC,0supported,3provisional,79needs_human,11838pending,
errors0. All original82C judgments have parent checks, including earlier work.
Missing/contaminated stored abstracts were not converted to scientific labels.

The recovered ten-page Herrnstein/Morse conjunctive-schedule paper completed
fresh independent A/B plus adversarial C in linked run
`d58b65d5-efbc-402d-a050-846feb3eedc5`. Parent read all extracted text and viewed
every original page and all seven figures, tracing eight retained provisional
labels. C rejected B's Positive Reinforcement and Response Bout overreach.
Principle/codebook limits and the reviewers' lack of page images remain recorded.
The source discussion's Figure7 reference to the extinction curve conflicts with
Figure6; preserve it as a source inconsistency. No supported/human validation
claim is made. Selecting the linked version changes the same82UUIDs to4provisional
and78needs_human, not83distinct reviewed articles.

OpenAlex: two DOI singleton HTTP200responses yielded source-location leads, with
no paid content downloads. PubMed: one identity-verified record had no abstract;
a second hit429at350ms pacing. The failure remains preserved; a single later
retry at one-second spacing succeeded with a verified abstract. No new logins,
credentials, billing changes, resets, source scraping or license acceptance.

Independent code review found and prompted fixes for false full-text admission,
operational failures being cached as missing sources, bypassed identifiers, XMP
namespace/attribute handling and incorrect CLI success exits. Local admission now
requires a source/hash-bound actual body-inspection receipt. All supplied IDs
are checked against admitted primary results. New source-first continuation uses
the original immutable ledger/runner; targeted completed replay returned idle
without a new reviewer call. Final full suite:275tests,273passed,2opt-in network
tests skipped. Engineering checks do not measure scientific accuracy.

Hourly automation is ACTIVE and updated to the source-first workflow, actual
body inspection and targeted linked upgrades. Science/source work is incomplete.
See `../corpus-review/source-access.md` and current-run.json. Original data hash
remains `54864f3eaf701f55c700660258b776521b46d55e9daa51f1fb6b92f23192823f`.
No original/human contributions, database content, public snapshot, Git commits
or deployments were changed by this source work.

## Full-Text Continuation and Rechecks

Later September 13, 2026 checkpoint: three successful bounded cycles completed.
Main-run cycles `e01e7632-b6c5-45ce-bdb1-57ec409519d9` (Azrin) and
`5637fdc7-a313-496f-9f76-d126624e40f3` (Hoffman/Fleshler) add two assessed UUIDs.
Linked cycle `ca4cd720-b364-4c96-a120-ea7e007b6fc1` supplies new full-text A/B/C
versions for Bijou and Dinsmoor, adding no distinct records. Parent read all four
complete extracts and all 18 original pages. Reviewers received text, not page
images; parent inspection is not independent A/B/C visual or human validation.

Parent challenged three initial C judgments. Fresh C-only rechecks on unchanged
source packets and exact A/B removed unsupported labels and corrected source
interpretations for Azrin, Bijou and Dinsmoor. Each was read against originals,
passed `validateReview`, and was saved under a separate immutable
`review-revisions/C/` filename. No original `reviews/C/` file was overwritten.
Exact paths/hashes and parent receipts are in `../corpus-review/current-run.json`.
Selected dispositions for these three are needs_human, not forced agreement.
Hoffman/Fleshler C remains provisional after rejecting a shared fixed-time error
and percentages treated as response rate. Source-specific remaining holds are in
`../corpus-review/source-followup.md`.

Independently rederived native main status: A/B/C each 84, provisional 5,
needs_human 79, supported 0, pending 11,836, errors 0; 13 of 560 inherited excluded
records assessed without visibility changes. Native linked status: A/B/C each 3,
provisional 2, needs_human 1, supported 0, errors 0. Revalidating and selecting the
three linked versions plus the three C revisions by UUID yields **84 distinct
assessed, 5 provisional, 79 needs_human, 0 supported, 11,836 pending**. Equal
native-main and selected totals conceal different judgments; do not select by
count alone. Six nominal main verified abstracts include one earlier figure-only
placeholder rejected by A/B/C, not six usable abstracts.

Seven full-body inspection receipts are preserved in main-run
`local-pdfs/body-inspections-20260913-v3.json`. Two prepared papers remain
unreviewed: Kelleher/Cook and Valenstein. Their author discrepancies and Valenstein's
original 22/24-hour conflict and numerical OCR defects are explicit follow-ups.
The next command selects only these two UUIDs; other bodies still need inspection.

A narrow local-admission repair permits actual first-page visual title
transcription only within an already hash-bound complete-body inspection. It
does not override publisher DOI/title, page extent, extraction or final PDF hash
checks. Bijou's title-footnote ordering case passed; original blocked receipts
remain. Focused regression tests and an independent software review found no
remaining issue within the stated actual-inspection trust boundary. Final full
suite: **276 tests, 274 passed, two optional network skips**. These checks establish
engineering behavior, not scientific accuracy.

The initial Azrin sandbox launch failed before any review context because local
Codex state/app-server access was denied. Its saved failure was diagnosed; one
explicitly escalated fresh cycle completed with the same account/model and
read-only reviewer sandbox. No blind answers were copied or silently edited.
All known reviewer/test processes exited, subagents closed and cycle locks were
absent at checkpoint. Hourly automation `complete-catalog-corpus-review` was
independently confirmed ACTIVE, with source-first execution and quiet unchanged
status. A schedule does not mean a reviewer is currently running.

Final selected-hash validation and distinct recount passed. `data.json` remains
SHA-256 `54864f3eaf701f55c700660258b776521b46d55e9daa51f1fb6b92f23192823f`.
No Wiley login, fresh external-source API probes, purchases, model/account changes,
human signoffs, public labels, database writes, commits or deployments occurred.

## Source and Criteria Continuation

Checkpoint after September13's14:50UTC continuation. Three successful main cycles
completed:89f6a4f5-92b6-4a1b-a1df-7d2cae4fbd36 (Kelleher/Cook and Valenstein),
f47a7b5b-92be-45bc-9119-c49b767caeff (Weissman), and
2bb0680a-2ec6-4e16-9be4-5d72f489e241 (Weiss/Laties titration). Parent read all55
original pages/text and checked all original C claims. Four fresh C rechecks
removed unsupported labels, strengthened comparison evidence, corrected timing
and recording interpretations, and retained source/taxonomy disputes. All four
were parent-read, validated against exact evidence/A/B and saved separately under
`review-revisions/C/`; selected decisions are needs_human, not human approvals.
Exact hashes and parent receipts are listed in current-run.json.

Titration's first cycle89e85551-d007-4a27-ba19-f088685cbfd1 exited1 at A ingestion:
tested_not_demonstrated Post-Reinforcement Pause violated the affirmative-phenomenon
rule. No B/C was dispatched, and A was not counted. The reviewer schema had allowed
all findings for mixed other_tags despite the stricter ledger. The fix partitions
phenomena from measures/models; held labels remain excluded from both branches.
The prompt clarifies the unchanged criteria/null/role/overlap rules. Failed output
and execution receipts remain intact; the successful fresh retry used new contexts,
not a patched scientific answer. Focused64tests passed; independent reviewer found
no actionable software issue. Full suite:278tests,276passed,2optional network
skips. The software reviewer separately reported21reviewer tests,3ledger tests and
12,100in-memory comparisons. These are engineering checks, not scientific accuracy.

Independent recount: native main A/B/C each88,0supported,7provisional,81needs_human,
11,832pending,0invalid artifacts;13of560inherited exclusions assessed. Native linked
remains3A/B/C,2provisional,1needs_human. Three linked upgrades plus seven explicitly
selected C revisions yield88distinct,0supported,5provisional,83needs_human. Selected
evidence tiers:11fulltext,6nominal verified abstracts (one preserved figure-only
placeholder is unusable),54storedabstract,17titleonly. Upgrades/rechecks add no UUIDs.
Immutable final receipt: main-run `assignments/recount-20260913-1450.json`.

A cross-record criteria audit identified four earlier selections needing targeted
rechecks: conjunctive, Hoffman/Fleshler, risky choice and prairie voles. Their
original provisional decisions remain recorded but are suspended for scientific
use. Criteria/role gaps cannot be excused merely by calling a label provisional.
These newer holds override earlier parent acceptance; see current-run.json and
`assignments/cross-record-quality-holds-20260913-1450.json`. They are unresolved
verification tasks, not replacement C judgments or newly claimed source findings.

Nine complete local-body receipts are now in v5, and all nine PDF hashes were
rechecked unchanged. Titration's p23620second versus p235/23830second FR30 interval
conflict is present in originals. The parent initially misread p234as2seconds/FR10;
source-agent challenge and300dpi checks corrected this to20seconds. Preserve that
correction; do not invent a second source inconsistency. Conference source inspection
covered all20present pages; parent checked only pages1,2,20 for identity/extent.
One actual PMC EFetch metadata request succeeded after an initial sandbox DNS failure
and authorized retry. It explicitly links PMC1403951 to DOI10.1901/jeab.1959.2-249,
the exact indexed title and249-269citation. Raw response SHA-256:
`fb56228c081e01b64ed4cf930aee83e2379dd223b64beb5f06eadddd90a0c734`.
The XML contains no body or abstract prose and an explicit download restriction.
The local20page extent versus21indexed positions remains unresolved; no admission,
coding or inherited-exclusion change. No new OpenAlex request or Wiley login.

All known CLI/test sessions finished, subagents closed, cycle/writer locks absent,
and hourly continuation independently confirmed ACTIVE. Source, taxonomy, codebook
and protocol hashes remain frozen; data SHA-256 remains
`54864f3eaf701f55c700660258b776521b46d55e9daa51f1fb6b92f23192823f`.
No public labels, human contributions, database content, preview, account/model,
billing, Git commit, push or deployment changed. Processing/source/human review
remain incomplete; the next continuation must execute the documented work.

## Usage-Conservation Pause and Pipeline Finding

Later September 13, 2026, three more source-first cycles completed after local
source inspection of 21 original pages: Green et al. (`e340c5a4-...`), Blough
(`48cee44e-...`), and Schlosberg (`6f22a6e8-...`). Their exact A/B/C artifacts
and seals validate. Native main status is A/B/C each 91, 0 supported,
9 provisional, 82 needs_human, 11,829 pending, 0 errors; 11 records have full
text in the main ledger. The 12 source-bound body receipts are preserved in v6.

Parent source/C review found criterion-level schedule errors in Green and Blough.
Both original C outputs are preserved and suspended by targeted-recheck holds.
Schlosberg correctly records a non-empirical mechanical model, no affirmative
behavioral labels, and a human-required exclusion decision. There are now six
unresolved parent quality holds in total.

The user correctly identified that three long-context reviews plus parent
page-level verification for every article is not a viable production path for
11,920 records. The hourly automation was changed to PAUSED, no reset credit was
used, and no active process or lock remains. The next work should design and
validate a tiered pipeline: batched source-aware first-pass coverage, selective
blind duplication/adjudication, and a stratified qualified-human gold standard.
No public data, human contribution, database row, Git history, or deployment was
changed by this continuation.

## November 14, 2026 — independent coding and existing contributor portal

Repo is still on `overnight-validation`. Historical first-pass coverage remains
7,848 untouched among 11,514 canonical articles. The 1,487 distinct informed
audits are not independent B ratings. Scientific QA of the last 400 records found
old forced-tagging rules and 15 source-clipping cases. Originals are preserved;
all 400 UUIDs now have method-recoding holds in the separate hold artifact.
Parent confirmed the clipped abstract at idx530 and inspected the matching-
relation abstract at idx2367. Read `../corpus-review/quality-audit-20261114.md`
for the exact eight-record QA scope and its limits.

New `tools/dual-review/` stages independent A/B assessments with UUID, citation,
complete evidence, vocabulary, codebook and protocol binding. It does not change
catalog visibility or publish labels. It records actual CLI event logs, preserves
failed answers, checks immutable ingestion, and separates source-limited empty
pairs from label reliability. Source/citation/method changes reopen coverage.
Fresh ephemeral reviewer contexts receive only their own packet instructions;
read-only sandboxing is not a prohibition on all filesystem reads.

Live CLI initialization first failed at the workspace sandbox's app-server
boundary; an explicitly authorized retry used the existing signed-in connection,
with read-only reviewers and high effort. First live pilot was rejected for
non-empirical records carrying affirmative labels. The output schema now prevents
that combination. A second pilot exposed candidate/disposition inconsistency.
No failed row may count or be silently patched into a valid scientific judgment;
consult live state and receipts for later validated partial/retry progress.

Source acquisition uses the existing identity-checking PubMed collector, with
serial requests spaced at least one second, bounded batches and preserved raw
receipts. First sandbox lookups failed network access. An authorized five-source
retry upgraded three actual entries from stored to verified abstracts; parent
confirmed exactly three semantic index changes. Failed/missing-source attempts
remain retryable. A separate bounded 100-source continuation was launched; use
its private receipts/lock for actual completion counts. No paid source access,
new authentication, database row, human review or deployment changed.

The existing online article correction form now has process/principle chips.
Unknown legacy labels, no-op corrections, evidence notes, UUID/version binding,
authentication and moderation are preserved. Browser regression initially used
stale built assets, then found an Add-button hidden-input selector bug; both were
resolved. The full browser regression passed after rebuilding, including desktop,
mobile and mocked signed-in correction/review/moderation. Browser test command
now rebuilds first. Hosted sign-in is still unverified; preview remains read-only.

Checks: existing suite 278 tests,276passed,2optional network skips; new pipeline
11 tests passed; new executor4 and acquisition8 tests passed. Engineering tests
are not a scientific accuracy estimate. Operator/contact clarification remains
pending, with no identity or privacy readiness flag changed.

Later in this continuation: second pilot's original rows were validated separately,
without repairing their judgments. Six A rows and five B rows qualify, yielding
five current pairs (three identical label sets, two differing). These are five
diagnostic pairs, not a corpus accuracy estimate. Rejected candidate/disposition
rows remain untouched. The generator schema now prevents that inconsistent status;
the runner preserves a validation report and stages valid original rows while
holding rejected rows. All14pipeline tests and12executor/acquisition tests pass.

The first100-source continuation finished:82additional upgrades, for85verified
abstract upgrades across105actual externally permitted lookups. Five earlier
sandbox-network failures remain separately recorded. A sustained source run of
70bounded100-record batches and an independent coding run of600bounded20-record
batches have actually been launched. Both stop on failures and preserve progress;
neither constitutes completion. Inspect their real processes/locks/receipts before
describing them as currently running after a restart.
