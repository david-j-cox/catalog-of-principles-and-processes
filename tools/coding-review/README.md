# Private online coding backend — local candidate

December4 status: the exact coding and validation schemas are installed in the
authorized hosted project through migration20261204121946. Preserve the mapping in
`supabase/hosted-migration-map.json`; the older local-candidate narrative below is
historical. Registration and the validation pool remain closed. No actual corpus
review rows have been imported into the hosted project.

## Read-only catalog reconciliation and prepared pilot

`reconcile_catalog.py` prepares a READ ONLY, repeatable-read comparison transaction;
it never connects to a database. It compares all local UUIDs, exact citation arrays
and exclusions against existing hosted articles, and reports current versions and
bindings for the first50 compatible visible candidates. The SQL contains only UUIDs,
hashes and booleans, not source/title strings. Python/PostgreSQL Unicode, quoting,
array and null formatting are checked in the disposable database harness. Unhandled
object/float citation values are rejected rather than normalized silently.

```sh
python3 tools/coding-review/reconcile_catalog.py --out /private/path/comparison.sql
python3 -m unittest discover -s tools/coding-review -p 'test_reconcile_catalog.py'
bash tests/database/run-coding-local.sh --pilot-only /private/path/pilot-manifest.json
```

The last command accepts an already prepared, links-only, unassigned version1 pilot.
It creates a disposable Unix-socket-only database, imports original A/B rows,
checks a disabled pool and zero users/tasks/text copies, rolls back, and checks
restoration. It does not read linked provider configuration or contact hosted DBs.

December4 actual comparison: all11,920 UUIDs exist in both catalogs;11,888 exact
citation matches,32 citation differences,387 exclusion differences,10,942 visible
exact-citation candidates. Difference counts can overlap. These are import
compatibility counts, not scientific agreement or source-access counts. No source
identities or exclusions were silently changed to make articles eligible.

Prepared pilot:20 articles,40 unchanged current independently validated A/B rows,
five full-text and15 verified-abstract AI source packets. Human access remains to
be recorded separately. No source text copies, user assignments or pool release.
Private manifest: `evidence/validation-pilot-20261204-manifest.json`; summary and
exact bindings in `evidence/validation-pilot-20261204-summary.json`. Both remain
outside the public build. Actual local import/disabled-pool/rollback passed.
This is preparation for later approved import, not permission to enable accounts.

This extends the existing catalog with assigned, authenticated research coding.
It does not publish AI labels, replace canonical proposals/moderation, enable
accounts, or deploy itself. The companion `supabase/coding-review.sql` is a
reviewable local schema extension, not an applied hosted migration. Existing
migration history must be reconciled separately before any authorized rollout.

## Local preparation and validation

Read the Supabase and Postgres skills before changing this database code. Public
Supabase changelog, database-function and RLS documentation were consulted;
no hosted project, Auth configuration or credentials were inspected.

```sh
python3 -m unittest discover -s tools/dual-review -p 'test_online_import.py'
bash tests/database/run-coding-local.sh
```

The second command starts disposable PostgreSQL using a temporary Unix socket
with TCP disabled, auth stubs and synthetic A/B contexts. It applies the existing
catalog schema and this extension, checks private grants/ownership/immutability,
then runs actual concurrent baseline, reveal, assisted-save and source-update
transactions. It never reads linked Supabase state or connects to a hosted DB.
Sandbox shared-memory denial requires ordinary approval for that narrow local
command. Logs remain in its reported temporary directory; the server stops on exit.
These checks validate engineering boundaries, not scientific accuracy or real
Supabase JWT/PostgREST behavior.

## Owner-only import plan

Use exact canonical article UUIDs, an explicitly obtained current hosted article
version, and actual Auth user UUIDs supplied through an authorized owner export.
Do not infer a user identity from a name/email, mint replacement article IDs, or
repeat the legacy catalog seed to fill missing articles. Missing/excluded or
citation/version-mismatched hosted articles cause the entire import to roll back;
resolve canonical synchronization separately.

```json
{"schema_version":1,"articles":[{
  "uuid":"20000000-0000-0000-0000-000000000081",
  "article_version":1,
  "user_ids":["10000000-0000-0000-0000-000000000081"],
  "expected_current":null
}]}
```

```sh
python3 tools/dual-review/prepare_online.py --plan /private/path/plan.json
python3 tools/dual-review/prepare_online.py --plan /private/path/plan.json --out /private/path/import.sql
```

No output path means validation-only. SQL preparation never executes SQL, refuses
existing outputs, uses mode 0600, and ends with `ROLLBACK` by default. Explicit
`--mode commit` prepares a commit transaction; execution still requires separate
authorization. Source strings are hex-encoded bytes, never interpolated SQL.
The generator revalidates selected A/B originals, artifact hashes, sealed evidence
and method payloads, assignment receipts, and actual reviewer/thread identities.
It rechecks sources/methods after preparation to detect concurrent changes. Old
stale artifacts are counted but never imported or edited; a selected item must
have two current independent valid ratings. No row or judgment is repaired.
Maximum batch: 1,000 selected articles and 64 MiB of manifest bytes.

Default source display is a primary link plus evidence tier/coverage. Full source
text is omitted. To include text, the plan must explicitly supply
`redistribution:{allowed:true,license:"permission or license basis",evidence_hash:"exact current hash"}`.
The DB verifies the hash of the exact source bytes as well as the permission.
This is a recorded owner permission assertion, not a legal verification service.
Original A/B label support strings remain unchanged private annotations returned
only after reveal. Original-review strings containing local filesystem pointers are rejected unchanged
by both generator and DB; they are never redacted into different judgments.
No source copies, receipts, paths or research tables enter the
public static release allowlist. Never place an import or DB dump in `dist`.

The import verifies all catalog citation values against the existing DB article,
all original source/method bindings, distinct A/B identities and exact digests.
Exact replay skips immutable rows. Conflicting originals, duplicate articles,
superseded replay or an unexpected current binding are rejected atomically.
To supersede a source/method/version, prepare fresh current A/B ratings with
`expected_current` equal to the last imported binding key. The old item, baseline,
AI records and exposure history remain; a new assigned task starts blank. New
users can be assigned to the same unchanged item without changing its contents.
This tracks the latest **imported** source state: local weekly additions/source
changes do not magically update hosted state. Future authorized synchronization
must import those bindings before online work can claim freshness.

## RPC seam for the existing Worker and popup

All tables stay in unexposed `catalog_private`, with RLS and no browser grants.
Only five public authenticated RPCs expose assigned data; every one rejects
anonymous Auth accounts and checks actual `auth.uid()`. No service-role client,
metadata roles or client-supplied reviewer identity is used.

- `coding_tasks(p_after_task_id default null,p_limit default 100)` returns
  `{tasks:[summaries],next_cursor:UUID|null,total}` with limits 1..100 and stable
  `(created_at,id)` order. Cursors must belong to the current assigned user.
  Continue until `next_cursor` is null; there is no corpus-size cutoff. Summaries: `id`, `article_id`,
  `article_version`, `binding_key`, `citation`, `baseline_saved`, `revealed_at`, `stale`.
- `coding_task(p_task_id)` adds exact `bindings`, `source`, decoded scientific
  `method`, and this user's own immutable `human_assessments`. No A/B labels.
- `save_coding_baseline(p_task_id,p_binding_key,p_article_version,p_assessment,p_request_id)`
  stores an immutable baseline and returns `{id,task_id,phase,created_at}`.
- `reveal_coding_ai(p_task_id,p_binding_key,p_article_version)` requires that
  baseline, records the first exposure timestamp once, then returns
  `{task_id,binding_key,article_version,revealed_at,assessments:[{pass,assignment_id,reviewer_id,review_hash,review}]}`.
- `save_coding_assisted(...)` has the same arguments as baseline, requires prior
  baseline/reveal, and saves a distinct immutable AI-assisted judgment.

Task IDs and request IDs are UUIDs; binding keys are lowercase SHA-256 hex.
Saves/reveal serialize on the task and lock article before item, so source/version
supersession cannot race past validation. Exact saved-request retries return their
original receipt, even after supersession; a different payload conflicts. Both
phases record the assigned Auth identity server-side, surviving account deletion
as private audit UUIDs. Moderators do not gain access to another user's task.
No history is silently reattributed or credited as a canonical signoff.

Assessment keys are exactly `labels,candidates,article_kind,disposition,
empty_reasons,gaps,inspected_coverage,evidence,prior_exposure,source_alignment,
ai_feedback`. Labels use the AI label shape and current vocabulary/codebook,
including held-boundary and evidence requirements. Evidence uses the existing
`basis,locator,source_url,rationale` contract. `prior_exposure` contains truthful
`canonical` and `ai` booleans. `source_alignment` is `packet_text` (only with
licensed packet text), `external_source`, or `not_accessed`. Baseline feedback
must be `[]`; assisted feedback has one A and one B entry with exact `review_hash`,
`outcome` (`agree|disagree|insufficient`) and substantive `rationale`. Assisted
phase requires `prior_exposure.ai=true`. Exposure outside this workflow is not
observable; any baseline reporting prior AI exposure must be excluded from
independent-human estimates. Different source access/coverage must remain visible
in reliability denominators.

The Worker must preserve existing verified sessions, same-origin mutation checks,
no-store responses, privacy/read-only gates and rate limits. Coding UI must skip
canonical index/detail loads before baseline; hiding fetched labels is insufficient.
Saving an AI-assisted research judgment does not publish changes. A later
correction uses the existing evidence-backed proposal and independent moderation
workflow; this extension does not change canonical `reviews` semantics.

Remaining rollout gates: local parent review, Worker/UI acceptance, separately
authorized owner migration/import, exact DB/source reconciliation, privacy/operator
policy, account authorization and real hosted Auth/PostgREST/end-to-end tests.

The narrow public `SECURITY DEFINER` RPCs deliberately follow this catalog's
existing private-table RPC boundary: definitions, `PUBLIC`/`anon` revokes and
authenticated-only grants occur inside one transaction; every public entry point
calls `require_user` directly or via the ownership helper, uses an empty search
path and qualified objects, and grants no private schema/table/helper access.
Public-invoker/private-definer wrappers would require granting private-schema
usage and helper execution to browser roles, broadening the existing boundary;
that alternative was not introduced. Direct RPC/security tests exercise the
actual grants; hosted advisors are not run by this local candidate.

Each task has at most two human rows by `(task_id,phase)` uniqueness and the
`baseline|assisted` constraint, so own task history is bounded without clipping.
Old tasks remain in the paged queue; assigned users may read their stale task
packet/history, while stale saves and new AI reveal are denied. A fresh source
creates a fresh task; no old baseline or exposure timestamp is overwritten.

The assigned task's own human-history rows now include their saved `request_id`
for narrow transport replay recognition. The Worker only allows a stale or
post-reveal save to reach SQL when task, source binding, article version, phase,
request UUID and complete assessment match that exact immutable row. JSON object
key order is ignored, while array order/types/values remain exact. SQL rechecks
ownership and the original saved receipt; new or conflicting writes still use
all existing source/phase guards, and stale AI reveal remains forbidden. Request
identifiers never enter public articles, other users' tasks or release assets.

Private coding has one narrow URL exception for an actually unlinked task. If
both pinned source/citation URLs and the DOI are absent, `evidence.source_url` may
be explicit JSON `null` only with `source_alignment:not_accessed`, evidence basis
`metadata|not_accessed`, no affirmative labels or candidates, undetermined article
kind, insufficient-source disposition, a gap and actual reasoning. Empty strings
are not a substitute for null; known links/DOIs and substantive-access assessments
still require a safe actual URL. Null remains null in immutable own history,
replays and assisted records. No fallback URL is invented. The public contribution
evidence helper is unchanged. This records unavailable source access, not a
scientific completion or an independent accuracy observation.
