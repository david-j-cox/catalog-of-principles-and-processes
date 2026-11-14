# Restart Handoff

## November 14, 2026 continuation — supersedes older execution instructions

The database remains a growing corpus; do not freeze ingestion. The current user
priority is complete AI coverage and independent duplicate coding before the
student starts reviewing, with a meeting described as Wednesday. Use the existing
online contribution system (`community.js`, `article-popup.js`), not a separate
student site. User has requested high effort and parallel agents.

Historical `coverage.py state` has 11,514 canonical articles and 7,848 untouched;
2,896 distinct report UUIDs plus legacy flags account for its first-pass coverage.
There are 1,487 distinct informed-audit UUIDs. These audits exposed pass A and
cannot serve as independent B ratings. These figures are coverage, not accuracy.

Scientific QA found old forced tagging instructions and silent 80,000-character
truncation. All 400 batch-44/45 UUIDs have method-recoding holds; 15 sources were
clipped. See `../corpus-review/quality-audit-20261114.md` and
`reports/ai_first_pass/quality-holds-20261114.json`. Original reports and canonical
data remain preserved. The old generator/import commands now stop explicitly.

New continuation: `tools/dual-review/README.md`, `review.py state`, and
`review.py compare`. Independent judgments are source/method-bound, immutable,
and private under `evidence/dual-review/`. They do not auto-publish classifications
or change visibility. `run.mjs` uses fresh Codex CLI contexts at high effort;
bounded A/B workers share evidence but not answers. Full texts are not truncated.
Read `executor.lock/owner.json` and actual process state before recovery; never
delete a lock simply because the chat restarted. Failed attempts do not count.

The existing preview still disables accounts/contributions. The user has NOT yet
approved operator/retention policy choices or a live deployment. Asked what
operator/contact means; explain these are public privacy-page responsibility and
contact fields. The existing contact is already cox.david.j@gmail.com. Do not
silently add an operator identity or turn on readiness flags.

Verification: see newest entry in `verification.md`; refresh live dual-review
counts rather than copying any pilot count from this handoff.

Latest local checkpoint:6validA,5validB,5paired diagnostics. No estimate of corpus
accuracy;3of5paired label sets match exactly.85primary abstract upgrades recovered
from105externally permitted lookups; original sandbox network failures are separate.
New live commands launched: `node tools/dual-review/run.mjs --batches 600 --size 20`
and `node tools/dual-review/acquire.mjs --limit 100 --batches 70 --execute`.
They preserve private receipts and stop on errors. Confirm actual execution after
restart. Existing contributor chip UI passed browser regression after rebuilding.
No source classification, hosted database, human review or deployment was changed.

Updated September 13, 2026, after the source-link preview correction and the
start of a frozen whole-corpus review run. Coverage below is not completion.
Read this as a dated status record; verify current state and
follow the newest user request.

## Immediate Resume Point

**Newest status:** the whole-corpus review automation is PAUSED after the user
questioned the cost of the article-by-article A/B/C workflow. Main ledger:
91 valid A/B/C, 0 supported, 9 provisional, 82 needs_human, 11,829 pending,
0 errors. Selected linked/revised versions represent 91 distinct articles:
7 provisional and 84 needs_human. Six provisional proposals have active parent
quality holds. No reviewer process, source agent, cycle lock, or writer lock is
active; no reset credit was consumed.

Three newest full-text cycles cover Green et al., Blough, and Schlosberg. Parent
inspection of all 21 original pages placed Green and Blough on targeted C-recheck
holds for schedule-criteria problems. Schlosberg's non-empirical/needs_human C is
clean as an AI proposal. Before resuming broad coverage, redesign the pipeline
around batched first-pass classification, selective second review/adjudication,
and a stratified qualified-human gold standard. Do not reactivate the old hourly
automation by default. Exact hashes and resume instructions are in
`../corpus-review/current-run.json` and private receipt
`assignments/pause-checkpoint-20260913-1620.json`.

Latest checkpoint, after September13's14:50UTC continuation, supersedes the
historical counts below. Main ledger:88valid A/B/C,0supported,7provisional,
81needs_human,11,832pending. Selecting three linked upgrades and seven exact C
revisions gives88distinct,0supported,5provisional,83needs_human,11,832pending.
Four of the five recorded provisional proposals have NEW targeted-recheck holds;
earlier parent acceptance does not clear them. Read `parent_quality_holds` and
exact selected path/hash references in `../corpus-review/current-run.json`.
Processing counts are not supported coding or human validation.

Three successful bounded main cycles added four full-text UUIDs: Kelleher/Cook,
Valenstein, Weissman and Weiss/Laties titration. Parent read all55original pages
and required fresh C rechecks for all four. Each checked revision is separately
archived, validated and selected needs_human; originals are unchanged. Titration
cycle89e85551-d007-4a27-ba19-f088685cbfd1 failed before A ingestion because a null
phenomenon appeared in an affirmative array. The output schema was repaired to
match the existing ledger/codebook; the failed answer was preserved, not edited.
Fresh cycle2bb0680a-2ec6-4e16-9be4-5d72f489e241 completed with new identities,
unchanged source/account/model and read-only reviewer sandbox. Its original C
also required a fresh parent-requested recheck. No failed output counts.

Next: read source-access/source-followup and recheck the four named older holds
(conjunctive, Hoffman/Fleshler, risky choice, prairie voles), alongside continuing
new source-first cycles. The832file inventory is unchanged; v5 has nine complete
body inspections, all already reviewed. No further body is prepared. Three next
local candidate leads are in current-run.json; do actual identity/body inspection
before coding. Preserve original author/OCR/interval discrepancies. Titration's
p23620-versus30second FR30 inconsistency is real; a suspected p2342second FR10
reading was parent error, corrected to20seconds after300dpi source inspection.

One targeted PMC metadata response confirmed the conference PMCID/DOI/title link
but did not resolve20PDFpages versus the249-269indexed extent. It returned no
body/abstract prose and an explicit XML-download restriction. Preserve the raw
response and partial reconciliation; no conference review or admission occurred.
PubMed/OpenAlex were previously live-tested; no new OpenAlex call or Wiley login
was needed. Final suite278tests:276passed,2optional network skips; focused64passed
and independent schema review found no actionable issue. Tests do not measure
scientific accuracy. Final recount revalidates every selected artifact/hash;
nine PDF byte hashes and data/taxonomy/codebook/protocol hashes are unchanged.

All known CLI/test sessions exited, subagents closed and locks absent. Hourly
automation was independently confirmed ACTIVE; it is not a currently running
reviewer. No human contributions, public data, database, Git commit or deployment
changed. See the newest verification entry and immutable private parent receipts.

The newest priority is the author's third request to actually finish coding the
whole corpus with adversarial review. Read `../corpus-review/current-run.json`,
`../corpus-review/RUNBOOK.md`, and its frozen protocol before doing launch work.
All 11,920 UUIDs are frozen in run `f53fc5a6-5cd6-49c3-a1b9-585fae18a6b2`.
The live resumable executor has completed three bounded cycles plus two diagnostic
sets: 42 records have valid A/B/C, 11,878 remain pending. The 42 comprise zero
supported, three provisional and 39 needs_human outcomes, mostly source-limited.
Parent inspected all C judgments, caught shared errors and held rejected attempts,
and verified successful resume without duplicate dispatch/ingest. These are staged
AI assessments, not fully source-coded articles or human scientific validation.
Do not mistake setup, a completed batch, old AI flags, or the old 480-record audit
for whole-corpus completion. Read `../corpus-review/source-followup.md` for source
and citation repairs alongside the main queue. Next default manifest UUID is
`4116b027-fef7-46ab-82b9-b155d7edba1d`; derive live status rather than trusting it.
An hourly Codex heartbeat `complete-catalog-corpus-review` is active for recovery;
verify its state and actual persisted progress, not just the scheduler's presence.
It is instructed to execute up to three further bounded cycles per wake and
perform parent checks, not merely send updates. Do not buy capacity or consume
reset credits; preserve and resume after any actual capacity interruption.
No new scientific classifications have been published. The previous UI release
changes Copy Article Link to Open article in a separate tab, and clarifies the
legend as AI review recorded / No AI review recorded.

Both Cloudflare and Supabase tools are loaded and verified using existing
authorization. Cloudflare account GET returned HTTP 200; Supabase project and
organization listing succeeded after the latest restart. No further reload or
login is needed for the current setup. Do not repeat setup or OAuth merely
because of a restart. Reauthenticate only if the existing connection actually
fails authentication. A separate read-only preview is now deployed; registration
and contributions remain disabled. This supersedes older no-deployment notes.

The author is on their phone and explicitly approved this read-only preview:
https://catalog-of-behavioral-principles-and-processes-preview.behavioral-process-catalog.workers.dev

Use the `preview` Wrangler environment, not the unchanged top-level production
configuration. Current Worker version: `74037388-a413-439d-ae36-c51b5b7a11ae`.
It serves a verified static snapshot (11,360 public articles), not live Supabase
queries. It has no Supabase URL/key, `READONLY_PREVIEW=true`, `PRIVACY_READY=false`,
and `ENABLE_GITHUB_AUTH=false`. The preview guard blocks accounts even if live
bindings are accidentally supplied later. All responses carry noindex/nofollow/
noarchive directives; this is a public link, not private access control.

Real HTTPS/API and headless Chromium desktop/touch-phone checks passed. A clipped
first phone navigation tab was fixed and rechecked; the local browser regression
suite and all 101 unit/release tests passed. Initial TLS handshake failures
resolved after the new hosting address activated; never disable TLS checks or
repeat account setup. All deployment/test processes exited. See the final
preview record in `verification.md` for hashes, screenshots and remaining gates.

The author now chose a SEPARATE PRO ORGANIZATION for the catalog after reviewing
the approximately $25/month baseline for one Micro project, excluding taxes,
add-ons, and overages. This supersedes the earlier choice to put the catalog in
`bds-lab`. Keep `bds-lab` and all its projects unchanged on Free.

The author created the organization in Chrome. Their screenshot shows its actual
name as `Principles and Processes` with a PRO badge. They then reported `created`
after receiving project setup guidance. Do not create another project or request
another purchase. The recommended project name was
`catalog-of-behavioral-principles-and-processes`, Micro compute, Americas region,
Data API enabled, automatic table exposure disabled, and automatic RLS enabled.
These were recommendations, not independently verified submitted settings.

The author supplied project `xwnyfpzepbwqnghsjqwm`. Direct access WORKS with
the existing MCP authorization even though listings still show only `bds-lab`.
Do not restart or repeat MCP OAuth because of those incomplete listings.
Verified actual project name: `david-j-cox's Project`, organization
`Principles and Processes` (`ehepwnbrtjbchtcywuik`), plan `pro`, region
`us-west-2`, status `ACTIVE_HEALTHY`, PostgreSQL 17.6. Do not create a duplicate
project or alter the existing free organization. Compute size was not verified.

The catalog schema and the optional RLS-helper permission fix are now applied.
All six catalog tables have RLS and deny direct browser-role access. Hosted
public reads work; signed-out/private operations are denied. The import is now
COMMITTED and verified: 11,920 articles and version-1 revisions, 11,360 public,
560 excluded, 651 preserved historical signoffs, zero authenticated reviews,
proposals, profiles, moderators, or Auth users. Every reconstructed source
record matches the local source fingerprint. No scientific fields were changed.

The MCP `execute_sql` connection runs as `supabase_read_only_user`, with both
transaction/default read-only settings on. A no-row UPDATE failed with `25006`;
the server log confirms it. The MCP URL has no read_only parameter. Schema
migrations work through the separate `apply_migration` tool. Do not change roles,
disable read-only settings, or disguise an import as DDL to bypass that boundary.

Supabase CLI 2.117.0 is now AUTHENTICATED through the author's approved one-time
Chrome sign-in. `db query --linked --project-ref xwnyfpzepbwqnghsjqwm` works as
`postgres` with read-only mode off. Keep this separate supported write connection
and the existing MCP read connection; no new login or restart is needed.
Troubleshooting history only: the interactive login needed `--no-browser
--output-format text --agent no`; the verification prompt requires a carriage
return, not a newline. An exec PTY was not accessible through the app terminal
panel. A private Mac dialog and the CLI login have both exited; no input is
pending. Never record/reuse verification codes or login URLs, inspect saved
tokens, control Chrome, or log out the working connections.

The single 18.5 MB SQL API upload failed with HTTP 413 and saved nothing. A
checksum-verified, owner-only staging transfer then succeeded in 39 pieces.
Both hosted rollback and commit runs verified the exact original file and all
records. The staging table was dropped in the final commit. Do NOT import again
or recreate staging to resume. Temporary artifacts remain in
`/private/tmp/catalog-staged-upload-20260912-v2`; they are not public assets or a
backup. `supabase/.temp/` is ignored to keep local CLI connection state out of Git.

The populated public index initially exceeded the 3-second anonymous statement
timeout. A tested set-based index migration reduced measured DB execution from
3587.835 ms to 923.543 ms. The complete anonymous HTTPS suite now passes; its
index request took 2233 ms including transfer/JSON parsing. Role timeouts and
access controls were NOT relaxed. These are individual measurements, not a
load test. Authenticated website/email flows remain unverified.

All three migrations received server-generated versions. See the mapping in
`verification.md`; reconcile history before any future CLI migration push.
Do not replay the catalog migration against its existing schema.

## Cloudflare Setup

- Wrangler login succeeded and `wrangler whoami` verified the selected account.
- The main Codex MCP connection, `cloudflare`, completed OAuth. An unsandboxed
  `codex mcp list --json` confirmed `auth_status: o_auth` before this handoff.
- Only two Cloudflare MCP connections remain configured and enabled:
  `cloudflare` at `https://mcp.cloudflare.com/mcp` and public `cloudflare-docs`
  at `https://docs.mcp.cloudflare.com/mcp`. Documentation needs no login.
- Removed `cloudflare-bindings`, `cloudflare-builds`, and
  `cloudflare-observability` at the user's request after their separate login
  flows caused repetitive authorization prompts. Do not restore them by default.
  The main connection is the intended authenticated Cloudflare integration.
- Installed 14 official skills from `cloudflare/skills` into
  `/Users/davidjcox/.codex/skills` using the local skill installer with Git.
  The initial Python HTTPS download failed certificate validation; Git succeeded
  without disabling certificate checks.
- MCP configuration is in `/Users/davidjcox/.codex/config.toml`. Let Codex and
  Wrangler manage credentials; never copy tokens into project files, handoffs,
  logs, or chat. No account-management commands remain waiting for OAuth.
- Sandbox-only MCP listings reported authentication as `unknown`; that was not
  evidence of expired credentials. The normal keychain-access check verified
  the successful main login.
- Initially the subdomain lookup returned 10007 (not yet configured). During the
  authorized preview deploy, Wrangler registered `behavioral-process-catalog`.
  Its workers.dev address and preview routing are verified. Do not create another.
- MCP reads work, but its attempted subdomain creation returned 10000. The
  separately authorized, already logged-in Wrangler connection completed setup
  without another login. Do not repeat OAuth because of that MCP write limitation.

## Supabase Authorization and Browser Preference

- Added `supabase` at `https://mcp.supabase.com/mcp` in the personal Codex config.
- Default OAuth registration failed before sign-in because the advertised scope
  list included unsupported values. Explicit supported scopes with DCR succeeded:
  `organizations:read,projects:read,projects:write,database:read,database:write,analytics:read,environment:read,environment:write,secrets:read`.
- The successful command was `codex mcp login supabase --scopes <list above>
  --oauth-client-registration dcr`. This is troubleshooting history, not an
  instruction to run login again. The CLI confirmed
  `Successfully logged in to MCP server 'supabase'.` and exited normally.
- Opened the generated authorization URL in Google Chrome. The author completed
  sign-in and consent. Do not retain/reuse that one-time URL or its callback data.
- User explicitly wants authorization launched in Chrome so they can sign in
  themselves, not computer/browser automation. Use a browser launch only when
  needed; do not inspect or control Chrome, read saved passwords, or request
  Computer Use permissions for authentication.
- After the latest restart, project and organization listing both succeeded.
  The organization is `bds-lab` (`dpczptdfdgrimpaqkfdh`). Listed projects:
  `perturbation-of-behavioral-trajectories` (inactive), `published-landscape`
  (active/healthy), and `eigenvectors-eigenvalues` (active/healthy). No catalog
  project was found. No existing project data or schema was inspected.
- The author selected `bds-lab` and approved a separate project. `get_cost`
  returned `{type: project, recurrence: monthly, amount: 0}`. `get_organization`
  confirmed `plan: free`. `published-landscape` and `eigenvectors-eigenvalues`
  are both active/healthy; the third project is inactive. Supabase's
  [billing FAQ](https://supabase.com/docs/guides/platform/billing-faq) limits free
  accounts to two active free projects; paused projects do not count. The $0
  quote does not establish an available project slot. Paid subscriptions apply
  organization-wide, not to one selected project inside a free organization.
- The author subsequently chose a separate Pro organization for the catalog.
  The earlier $0 project quote applies only to `bds-lab` while on Free; do not
  reuse it as a quote for the new organization. Direct project/org verification,
  schema migrations, and hosted read/access checks are now complete, as recorded
  above. Import is complete; hosted application sign-in remains pending. No
  existing project was altered.
- Official `supabase` and `supabase-postgres-best-practices` skills were installed
  from `supabase/agent-skills` using the approved skill installer with Git.
  Read them for subsequent database work; do not reinstall or restart for this.

## Project Decisions

- Website deployment name: `catalog-of-behavioral-principles-and-processes`.
- Public privacy/account contact: `cox.david.j@gmail.com`.
- Supabase: separate Pro organization for the catalog only; leave `bds-lab`
  and its existing projects on Free. Approved baseline discussed: approximately
  $25/month for one Micro project, not authorization for extra paid resources,
  larger compute, add-ons, or disabling spend controls.
- The read-only preview uses the provider-supplied address above. No custom domain
  or Cloudflare plan upgrade was purchased. The eventual live URL remains open.
- Planned hosting: Cloudflare Worker and static assets; Supabase for Auth and
  PostgreSQL. Keep GitHub for source, review, CI, and release archives.
- The user approved implementation/review subagents only with parent verification
  and validation of their backend work. Earlier agents are finished and closed.
- Existing article edits/reviews require sign-in and happen in the article popup.
  Preserve the default Map of Articles, hover-wheel zoom, drag pan, visible cursor,
  and clear distinctions between AI coding and authenticated human review.
- Scientific accuracy and adversarial scrutiny matter. Never equate automated
  engineering checks or historical AI coding with validated scientific labels.

## Implemented and Checked

See [verification.md](verification.md) for evidence, hashes, and limitations.

- Worker APIs and secure Supabase session handling; authenticated proposals,
  reviews, moderation, revision history, rate limits, and privacy readiness gates.
- Database RLS/private tables, identity separation, evidence/version checks,
  idempotent retries, stale-edit rejection, no self-moderation, and proposal quotas.
- Static release tooling, source UUIDs, exclusion/provenance checks, CI definitions,
  browser contribution flows, and launch/governance/recovery documentation.
- Recorded checks: 94 automated tests, 175 local PostgreSQL assertions, nine
  concurrency scenarios, full-catalog import rehearsal, fixture backup/restore,
  desktop/mobile browser checks, and Wrangler bundle dry run.
- Source has 11,920 articles: 11,360 public and 560 excluded. The import preserves
  651 historical signoff markers without converting them to authenticated reviews.
  Validation warns about 119 preexisting AI-status inconsistencies. Original
  scientific fields were preserved when UUIDs were added.
- These are recorded prior results, not tests rerun while writing this handoff.

## Limits and Open Gates

- The Supabase schema/import/anonymous API and read-only Cloudflare snapshot
  deployment are complete. Real application sign-in/email, hosted CI, researcher
  pilot, and production recovery are unverified. Read-only approval is not live
  registration approval.
- Wrangler's actual local runtime failed with `EBADF`. A successful bundle is not
  a runtime test. Browser checks used a Node adapter with the actual Worker handler;
  signed-in API responses were mocked. Actual hosted read-only Cloudflare
  execution is now verified; authenticated hosted flows still need testing.
- Top-level production `APP_ORIGIN` is unset; its `workers_dev` and `preview_urls`
  are false. Only the separate `preview` environment enables a workers.dev route.
  `PRIVACY_READY=false` and `ENABLE_GITHUB_AUTH=false` remain intentional.
- Contact is selected, but operator identity, retention/removal policy,
  moderation responsibilities, and code/data/contribution rights remain open.
  Do not enable real contributions simply by changing the readiness flag.
- No launch-hardening commit, push, or merge has been performed. Only the
  explicitly approved read-only preview has been deployed.

## Next Work

1. Preserve the completed database setup. Do not repeat login, schema creation,
   or import. Read the hosted import evidence in `verification.md`. Reconcile
   the recorded migration-version mapping before any CLI migration push.
2. Preserve the working read-only preview. Confirm the eventual live host and
   Auth configuration; never ask the user to
   paste passwords, service keys, or access tokens into chat. Use the verified
   Supabase API origin and an official publishable key for the Worker; no
   service-role key is needed for application access.
3. Follow [deployment.md](deployment.md) and [checklist.md](checklist.md) before
   separately enabling authenticated staging. Read-only Cloudflare execution is
   verified; Auth/PostgREST, email/callback/session and moderation need end-to-end
   checks before real contributions.
4. Resolve the privacy/rights/operator decisions, run hosted CI and recovery checks,
   conduct the 5-10-person pilot, and obtain the actual release decision.
5. Update manuscript URLs, workflow descriptions, screenshots, and claims to match
   the verified deployed product before submission.

## Working Tree and Artifacts

- Current branch when saved: `overnight-validation`. Many tracked edits and
  untracked launch files are present. Inspect status before proceeding and preserve
  existing work, including unrelated `.validation/heartbeat.sh` and
  `.validation/launchd.err` changes. Never reset the worktree to resume.
- Prior readonly preview address: `http://127.0.0.1:8788`. Do not assume the process
  survives restart; check before using it. `npm run preview` starts the Node adapter,
  not the Cloudflare runtime.
- Launch docs: `docs/launch/`. Durable test summaries are in `verification.md`;
  temporary `/tmp` database logs and browser artifacts are not permanent archives.
- Writing style reference: `docs/david-cox-writing-style.md`; source analysis:
  `docs/david-cox-writing-style-sources.md`.
- Manuscript and Word artifacts: `docs/jeab-manuscript/`, including
  `manuscript.docx`, `title-page.docx`, `supplement-s1.docx`, Markdown sources,
  word counts, figures, and submission notes. Target: concise JEAB manuscript,
  approximately 1,500-2,000 words, APA 7, 12-point Times New Roman, double spacing.
  The author will finalize title-page author details.
