# Catalog Database Contract

December 4, 2026: the user approved hosted review-schema setup and a staging
deployment while keeping public registration closed. Migration
`20261204121946_add_review_workspaces.sql` is now applied to the existing catalog
project after a rollback rehearsal and independent verification. The CLI generated
its version; its stored hosted statement matches the local file hash. It combines
the tested coding/validation candidates without importing reviews or releasing
articles. All eight new tables are private/RLS-protected and the pool remains empty.
See `hosted-migration-map.json` and `../evidence/hosted-setup-20261204.json`.

The three older local filenames differ from the already-applied hosted versions.
Their exact source hashes and hosted mapping were rechecked; do not run a blanket
CLI push, repair their history or replay those schema files. The hosted corpus
still has the original 11,920 version-1 articles /560 exclusions. The newer local
catalog is different and requires explicit reconciliation before article imports;
the schema setup did not change scientific content or versions.

Apply `migrations/202609120001_catalog.sql` once as a trusted database owner in
PostgreSQL 16+ or Supabase. It requires Supabase's `auth.users`, `auth.uid()`,
`anon`, and `authenticated`, including `auth.users.is_anonymous`; the local tests
supply isolated stubs. The migration
is transactional. It does not contain credentials or deploy itself.

Then apply `migrations/20260912224802_restrict_rls_helper.sql`. It removes browser
execution privileges from the optional Supabase automatic-RLS event helper,
without disabling the trigger or changing the catalog's explicit RPC grants.
It also works when the helper is absent. The local database suite checks both
cases and confirms that automatic RLS still protects newly created public tables.

Finally apply `migrations/20260913000421_set_based_catalog_index.sql`. It computes
review summaries once per article/version for the full index. The public payload
is unchanged and is checked against the canonical per-article projection across
the complete source and the moderation regression fixtures. Existing grants are
preserved; no role timeouts or source fields are changed.

All storage is in `catalog_private`. Keep that schema out of PostgREST's exposed
schemas. All six tables have RLS, no client policies, and no client grants.
Public RPCs use `SECURITY DEFINER SET search_path = ''`, qualified application
references, explicit execute grants, and trusted `auth.uid()` checks. Private
functions cannot be called by `anon` or `authenticated`. All signed-in RPCs
reject anonymous Supabase Auth accounts, even when called directly. No browser/worker needs
a service-role key for these RPCs; send the authenticated user's JWT.

## Import and Storage

`catalog_private.seed_catalog(p_records jsonb) -> {inserted, skipped}` is a
**SECURITY INVOKER, owner-only SQL function**, not a public RPC. Call it through
a trusted database connection after applying the migration. Input is the raw
JSON array of flat `{id, ...legacy fields}` records, including excluded records.
Use the source UUIDs unchanged. Do not pass a static public export back to seed.

- Each ID must parse as UUID. Every newly imported article starts at version 1.
- Maximum batch: 20,000 records and 134,217,728 bytes of JSONB text (128 MiB).
  Maximum record: 524,288 bytes of JSONB text (512 KiB). Empty batches are valid.
- `articles` stores `id uuid`, `version integer`, `data jsonb`,
  `legacy_provenance jsonb`, `legacy_review_count integer`, `excluded boolean`,
  and creation/update timestamps. One matching immutable `revisions` snapshot
  is inserted for each article. No profiles, proposals, or reviews are imported.
- Approved `data` retains every editable citation/content field and the
  import-only `doi`, `topics`, `unmapped`, `equation-provenance`, `ai-reviewed`,
  and `ai-signoffs` fields. Optional public audit fields `source`, `provenance`,
  `ai-provenance`, `ai-review-history`, and `source-provenance` are also supported
  as objects, arrays, or strings within the record limit. All current raw catalog
  fields are supported. Import only public scientific/source material in those
  audit fields; private profile/Auth material belongs in its separate tables.
- `legacy_provenance` preserves raw `signoffs`, `reviewed`, `correctors`,
  `review-history`, `contributor`, `needs-human`, and `excluded` when present.
  No legacy name is mapped to an authenticated identity. `legacy_review_count`
  is the **original signoffs array length**, including duplicates and blanks.
- Any nonempty exclusion reason string, including the string `"false"`, is
  excluded. Boolean `true` is excluded. Missing/null/false/empty-string values
  are included. Excluded rows are retained privately and omitted from all three
  public content RPCs: index, article, search.
- The original `needs-human` request flag remains in `legacy_provenance`.
  **Live public `needs-human` is the explicit legacy request flag OR an accepted
  current-version disagreement/insufficient review.** Merely lacking three
  agrees does not request attention. Static exports retain the explicit flag;
  live state can additionally flag newly accepted concerns. A content edit
  supersedes both agreement and concern status from older versions.
- Missing citation URLs are represented by `""` and empty author placeholders
  are preserved. Nonempty citation URLs must use http(s). Evidence always
  requires a nonempty http(s) source URL. Nothing invents a replacement citation.
- Exact repeat imports are skipped while the article remains at version 1
  with identical stored data/provenance/exclusion. Any difference or later
  version raises `23505`; imports never overwrite. Changed source IDs would
  create different records, so preserve the source UUIDs for every retry.
- A failure rolls back the **entire function call**, including earlier records
  in that batch. Wrap multiple batches in an explicit transaction for atomicity
  across the whole import. Failed transactions must be rolled back before reuse.

The current source contains 11,920 UUID records: 560 excluded, 11,360 public,
651 raw legacy signoffs. In an empty database, importing it creates 11,920
articles and 11,920 version-1 revisions, zero authenticated reviews, and returns
`{"inserted":11920,"skipped":0}`. An exact repeat returns the opposite counts.

Use the release agent's import generator to encode JSON into SQL safely. The
database-side call is:

```sql
begin;
-- Supply the raw array as one safely encoded jsonb value.
select catalog_private.seed_catalog(/* raw array */ '[]'::jsonb);
-- Inspect article/revision/exclusion/legacy counts before committing.
commit;
```

For a rehearsal, end the transaction with `ROLLBACK`. There is no seed endpoint
in `public`, no upsert/replace mode, and no automatic UUID generation for imports.

The import generator defaults to psql output. Use `--format sql` for
`supabase db query --linked --project-ref <ref> --file <path>` or another
trusted SQL-only executor. Both formats default to rollback, preserve the raw
records, and require explicit `--mode commit` to persist them. Never run a
psql-formatted artifact through a SQL-only executor.

For request-size-limited APIs, `tools/release/prepare-staged-import.mjs` prepares
bounded owner-only uploads followed by a full-file checksum check and atomic
seed. Its transient private table has RLS and no client grants; partial uploads
never enter the public catalog. See [the import runbook](../docs/launch/recovery.md#bounded-api-import).

## Public RPCs

Every result below is `jsonb`. Empty collections return `[]`.

| RPC and exact arguments | Access and result |
| --- | --- |
| `catalog_index()` | Public flat index records, with UUID `id`, `_version`, citation fields, `process/processes/principles`, derived review flags, AI markers, and legacy count. No abstracts/equations. |
| `catalog_article(p_id uuid)` | Public full content, current signoffs, selected legacy attribution, accepted historical reviews, revision entries with approved data, and corrections. Missing/excluded returns SQL null. Names appear only for opted-in authenticated profiles (legacy public names stay separate). |
| `catalog_search(p_query text)` | Public UUID array. Case-insensitive literal substring across editable citation/content fields plus DOI, including abstracts/equations. Null and over-200-character inputs fail; empty string returns all visible IDs. `%` and `_` are literal characters. No private provenance search. |
| `submit_proposal(p_article_id uuid, p_base_version integer, p_kind text, p_patch jsonb, p_evidence jsonb, p_outcome text, p_request_id uuid)` | Signed in. Receipt `{id,status,article_id,created_at}`. New proposals use null article/base version and receive an article UUID on acceptance. |
| `my_proposals()` | Signed in. Own proposals with receipt fields, title, kind, base_version, patch, evidence, outcome, moderator_note, decided_at. |
| `moderation_queue()` | Moderator only. Pending summaries plus can_decide, base_data (approved public content at base_version), and current_version. New proposals have null base_data/current_version. Own submissions remain visible with can_decide=false. |
| `decide_proposal(p_id uuid, p_decision text, p_note text)` | Moderator only. `accept` or `reject`; receipt. A repeated identical decision/note returns the existing receipt; different completed decisions fail. |
| `catalog_contributors()` | Public opted-in `{id,display_name,corrections,reviews,submissions,score}`. Accepted contributions only. Score is their sum and conveys participation, not scientific authority. |
| `update_catalog_profile(p_display_name text, p_public_credit boolean)` | Signed in. Updates only caller's name/opt-in, returns session profile. |
| `catalog_session_profile()` | Signed in. `{display_name,public_credit,role}`; role is `contributor` or `moderator`. Default name is empty and opt-in false. |

Public `signoffs` contains current accepted agree **review UUIDs**, scoped to
that article/version. Public reviews use these same independently generated
row IDs. Contributor IDs come from `profiles.public_id`, a separate random UUID
with a constraint preventing equality to that profile's Auth UUID. No public
projection exposes Auth user IDs, moderator IDs/notes, email, or private profile
fields. Counts and uniqueness use trusted user IDs internally.

Authenticated reviewer names are looked up at read time: opting out removes
them retroactively. Legacy attribution was already public and is separately
projected as `legacy_signoffs`, `legacy_reviewed`, and any imported `contributor`,
`correctors`, and `review-history`. It never becomes a new authenticated review.
Revision summaries expose version, kind, changed_fields, created_at, and `data`
containing the approved public citation/content/audit fields for inspection.
An optional `display_name` credits the opted-in accepted submitter of each
revision. The article's `corrections` array contains accepted content edits as
`{version,changed_fields,created_at,display_name?}` without account IDs. Both
revision/correction names disappear on opt-out; their content history remains.

## Validation and Moderation

The editable field allowlist matches `catalog-integrity.js` exactly:

```text
title, authors, url, journal, year, volume, issue, pages, abstract,
process, processes, principles, static-equation, static-equation-definitions,
recursive-equation, recursive-equation-definitions
```

Patches must be objects of at most 262,144 bytes. Unknown fields, identity,
provenance, roles, flags, and review counts are not editable. New articles require
title/authors/year/journal/url. Edit patches must make an actual change. Reviews
require `{}` patches. Year is an integer 1-9999; volume/issue accept null, strings
up to 100 characters, or nonnegative integers up to six digits. Arrays permit
at most 200 strings of 500 characters each. Blank authors preserve the existing
missing-author representation; classification labels cannot be blank. Title is
nonblank and at most 2,000 characters, journal nonblank and at most 500, URL at
most 2,048, abstract at most 100,000, equation fields at most 50,000, other text
at most 500. Display names are at most 100. Moderator notes require at least
10 characters after trimming and at most 4,000 characters before trimming.

Evidence has exactly `basis`, `locator`, `source_url`, and `rationale`, all
strings, at most 24,000 bytes total. Basis is `full_text|abstract|metadata|not_accessed`.
Locator allows 2,000 characters, source URL 2,048, rationale 10,000. Rationale
must be nonblank for every kind. `agree` requires full_text and a nonblank
locator. Review outcomes are `agree|disagree|insufficient`; edits/new use null.
Accepted disagreement/insufficient records persist without adding agreement.

The moderator checks and locks the proposal, locks its article, checks the
current version, and applies all changes in one transaction. Stale edits and
reviews fail at submission and acceptance. An accepted edit increments version
and writes a snapshot; prior reviews remain immutable history and no longer
count toward the three-distinct-reviewer milestone. Duplicate reviews are
prohibited per article/version/user, including pending and rejected proposals.
Users may submit another review after a version change. Two unique constraints
independently protect proposal submission and accepted reviews.

New-article acceptance checks normalized DOI, URL, and title/year/journal
identity against all stored articles, including exclusions. DOI is extracted
from an imported `doi` value or DOI-containing URL; matching is case-insensitive.
URL comparisons ignore case and trailing slashes. Citation comparisons
normalize case and repeated whitespace. A transaction advisory lock serializes
new/edit acceptance and import before these checks; nonunique expression indexes
preserve imported legacy duplicates. New duplicate acceptance raises `23505`
without deciding the proposal. This is a citation guard, not fuzzy scholarly
deduplication of differently cited works lacking shared identifiers.

When `processes` is absent, the public projection normalizes the legacy `process`
array by splitting commas and removing legacy brackets/quotes/asterisks. An
explicit `processes` array, even empty, takes precedence. Stored imported data
remains unchanged.

Request IDs are UUIDs unique per user. Identical JSONB content returns the
current receipt even after acceptance/version changes; reusing a key with any
different argument fails. JSON object key order is immaterial, array order is
material. Requests serialize on the authenticated user's profile row. This
also handles simultaneous retries before the first request commits.

Pilot abuse limits are enforced inside `submit_proposal`, including direct
Supabase RPC calls: each authenticated user may create at most **30 proposals
per rolling hour** across all kinds and statuses, and have at most **100 pending
proposals**. Checks run under that same profile lock, after an identical request
has returned its receipt. Exact retries, including accepted/rejected requests,
do not consume capacity. Accepted/rejected proposals still count toward the
hourly limit until they age out, but stop counting as pending. Denied attempts
insert nothing. Limits use server wall-clock creation times; indexed lookups
stop counting at the cap. Either quota raises `P0429` for the Worker to map to
HTTP 429. These pilot limits supplement the Worker's request limiter.

Assign/revoke moderators only with owner SQL against
`catalog_private.moderators(user_id)`, using a real `auth.users.id`. Editable
profile metadata never grants a role. A moderator cannot accept **or reject**
their own proposal. There is deliberately no role-assignment client RPC.

Stable error categories: `42501` permission/authentication denial, `22023`
invalid payload, `23505` duplicate review/import conflict, `40001` stale
version, `55000` immutable/completed decision, `P0429` proposal quota. Postgres argument parsing can
raise `22P02` before the RPC for malformed UUID/integer/JSON values.

## Backup, Restore, and Limits

Back up `catalog_private` with a trusted database backup, including all six
tables, functions, indexes, constraints, triggers, and grants. Back up the
catalog's public RPC definitions as part of database schema/version control.
Profiles/moderators refer to `auth.users`: restoring identity/profile data
requires corresponding Supabase Auth users with the **same UUIDs**. Preserve
those IDs and all proposal/review/revision relationships, including profile
public IDs. Prefer a complete logical schema-and-data restore to an empty
target, which orders foreign-key creation after table data. A naive data-only
restore into an already constrained schema cannot resolve the circular
article/proposal references; it needs a separate owner-managed constraint/load
procedure. Never treat seed as that restore procedure.
Do not expose a private dump or pass one to the static export builder.

The seed function is an initial legacy import, **not** backup/restore tooling
for live state. It cannot reconstruct moderated proposals, profiles, or review
history. Auth-account deletion removes the profile and moderator membership;
audit UUIDs in proposals/reviews survive, with names no longer public.

The SQL tests exercise a local PostgreSQL server with auth stubs, not hosted
Supabase JWT verification/PostgREST wiring. The API intentionally returns whole
arrays and substring search currently scans approved records; pagination,
rate limiting, and a search index are future operational work if traffic/data
volume requires them. Trusted owners can bypass/reconfigure database protections;
client access is the enforced boundary. Public source/legacy import fields and
evidence text are user-authored public
content after acceptance and must be rendered as text by consumers.

Run `bash tests/database/run-local.sh`; see `tests/database/README.md` for the
isolated test and independent-validation procedure.

Security and locking choices follow the official
[Supabase database-function guidance](https://supabase.com/docs/guides/database/functions),
[PostgreSQL function security guidance](https://www.postgresql.org/docs/current/sql-createfunction.html),
and [PostgreSQL row-lock behavior](https://www.postgresql.org/docs/current/explicit-locking.html).
