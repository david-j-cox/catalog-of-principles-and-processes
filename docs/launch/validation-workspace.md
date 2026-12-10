# Article validation workspace

The public catalog links to `?validate=1`. This separate workspace presents one
curator-released article and its pinned A/B proposals at a time. Reviewers sign in
or create an account using the existing email-code flow, see the AI suggestions
and an immediately editable decision form, confirm or correct labels, and record their own
source access, reasoning and evaluation of both proposals. The form never copies
the AI's claims of source access into the reviewer's evidence fields.

Saved reviews are immutable AI-assisted contributions. The server classifies them
as confirmed, changed or insufficient source. They earn account credit once and
appear separately from accepted corrections and approvals on the opt-in public
contributor table. They do not change canonical labels, become gold ratings or
resolve the owner-only disagreement queue automatically.

## Reviewer flow

1. Select **Validate articles**, then **Create account or sign in** when prompted.
   The same verified-email flow handles both new and returning accounts. A display
   name is optional unless public attribution is selected.
2. Open the assigned source or read text explicitly licensed for redistribution.
   Review the AI suggestions and enter your decision; there is no proposal chooser. All five label kinds
   remain editable, along with article kind, disposition, candidates, source
   locators, support, gaps and explanations for empty categories.
3. Record actual source access and coverage, prior catalog exposure, reasoning and
   feedback on A and B. Without sufficient source access, save an explicit
   insufficient-source review instead of affirming labels.
4. Save the review and check its receipt. The next-article action selects another
   available item. If a save response is lost, reload the same article and check
   the saved receipt before retrying. Repeated saves cannot multiply credit.
5. Review personal totals in the workspace or **My account**. Public attribution
   follows the current account preference; opting out keeps account credit.

## Local implementation and boundaries

- December5: the form opens immediately from the unchanged A proposal as an
  automatic edit/comparison reference. Reviewers do not choose an AI. Both original
  suggestions, their disagreements and the reviewer's explicit A/B feedback remain
  separate. No consensus assessment is fabricated and no scientific criteria or
  original judgments are changed. Saved comparison metadata stays in detailed
  history rather than being a required product-flow choice.
- Reader navigation prefers the pinned citation/publisher URL or DOI. If only an
  unambiguous PubMed/PMC efetch/esummary URL exists, it opens the readable record
  with that same identifier. Raw collection URLs/source hashes remain unchanged
  in the evidence and imported bindings; ambiguous API queries are not guessed.
- `validation-workspace.js` uses `CatalogCommunity.validation` and same-origin
  cookie-authenticated Worker routes: `POST /api/validation/next`,
  `GET /api/validation/task?task_id=…`, `POST /api/validation/assessment`, and
  `GET /api/validation/stats`. Neither browser credentials nor raw owner ledgers are
  stored in browser storage.
- `supabase/validation-review.sql` is the tested schema source. Its exact DDL and
  the coding schema were installed through CLI-generated hosted migration
  `20261204121946_add_review_workspaces.sql` on December4 after a rollback
  rehearsal. Independent reads verified grants, identity guards and unchanged
  existing articles. Preserve `supabase/hosted-migration-map.json`; do not replay
  or repair the older differently named migration history.
- The validation pool is an explicit owner-managed allowlist of pinned scientific
  imports. It starts empty. A private import or the completed corpus assessment
  count is not permission to release that material to reviewers.
- The source/citation/method binding and article version are authoritative. Changed
  or withdrawn items cannot receive a new review under a stale assignment. Raw
  source text requires an explicit matching redistribution grant; a source URL
  alone is not a grant. Native reviewer/context IDs, local paths and private C
  material are not student payloads.
- Withdrawing a pool entry or excluding the article also closes old task links:
  they return only task keys and that account's own saved work/receipt. Original
  source, citation, methods and AI proposals are withheld; personal credit remains.
- AI exposure is recorded per user/article before returning the proposals. A
  later baseline in `?coding=1` must disclose known exposure. The older assigned
  blind baseline → reveal → assisted workflow and its original judgments remain
  intact.
- `ENABLE_VALIDATION` defaults off and cannot override read-only or privacy gates.
  No deployed flags, real accounts, hosted data or email-provider settings were
  changed while implementing this workspace.

## Checks and activation

### December4 pilot preparation

Latest result: migration20261205010618 and the verified operator role are installed;
all20 items/40 unchanged A/B originals are imported, with20 pool bindings enabled.
Native receipts and exact byte verification: `evidence/pilot-activation-20261204.json`.
David completed real email sign-in, then closed the browser tab. Reopen the same
loopback origin in the same Chrome profile; do not require another signup. The
first real review/save/credit is still pending. No assistant-written human review
was submitted. Public staging/registration remain closed, and broad email delivery
still needs custom SMTP. No Gmail/extension connection is required or authorized.
The earlier preparation-only details below preserve the original stage history.

Read-only hosted reconciliation covered all11,920 UUIDs:11,888 exact citation
matches,32 citation differences,387 exclusion differences,10,942 compatible
visible articles. Difference counts overlap; they are held, not authorization to
overwrite the existing hosted catalog. Native receipt and exact source hash:
`evidence/hosted-catalog-comparison-20261204.json`.

A20-article pilot was prepared from compatible candidates with current validated
independent A/B originals, actual reviewer receipts, sealed source packets and
unchanged methods. Five AI packets contain full text and15 verified abstracts;
the pilot provides primary links only and copies no source text. The reviewed
legacy baseline establishes continuity only. Original A/B rows/identities are
preserved in the private manifest, not in public assets. No users are assigned.
The actual pilot imported successfully into a disposable local DB, with40 A/B
rows and20 disabled pool entries, then rolled back without remaining import rows.
Private files: `evidence/validation-pilot-20261204-manifest.json` and
`evidence/validation-pilot-20261204-summary.json`. No hosted pilot import occurred.

`supabase/email-code-template.html` is ready for the provider's Magic Link/OTP
template, with subject **Your catalog sign-in code**. It uses `{{ .Token }}` and
contains no tracking assets or authentication URL. The provider dashboard requested
sign-in during inspection; no login was repeated, setting changed, email sent or
real account created. Actual sender, numeric-code delivery, expiry and Auth
acceptance still need verification in the intended project. Official template
reference: https://supabase.com/docs/guides/auth/auth-email-templates .

### Next release package

The implementation tests have finished; there is no ongoing test run to wait for.
The approved read-only staging release and hosted schema setup are complete.
Remaining activation work is separate from that completed deployment:

| Step | Verified status | Remaining action |
| --- | --- | --- |
| Website | Read-only staging deployed; desktop/mobile hosted checks passed; manifest `55a7e0fd35f8969c5486fb8773fa07ea9227dbdac8e03be673b9d09af87495ed` | Keep registration closed until activation decisions and authenticated acceptance |
| Database | Review schemas installed; migration hashes/history and private access independently verified | Preserve existing catalog; reconcile current article versions before imports |
| Review articles | Pinned A/B import format and empty validation pool | Reconcile live article versions; approve specific article bindings and redistribution decisions before importing/releasing them |
| Email/accounts | Existing email-code signup/login and cookie session flow | Verify real provider template, sender/delivery, origin and privacy notice |
| Reviewer acceptance | Local browser and database scenarios completed | Run a real new-account → confirm/edit → receipt → credit → refresh pilot after authorized activation |

The remaining operator decisions are actual operator identity, moderator
responsibility, account/contribution retention and removal handling, and applicable
contribution/source rights. The selected contact remains `cox.david.j@gmail.com`.
No appointment, retention promise or rights grant is inferred from that contact.
Do not rerun the completed local suite merely while waiting for those decisions;
repeat affected checks when implementation, configuration or imported inputs change.

Focused commands are `npm test`, `npm run test:coding:database`,
`npm run test:browser`, `npm run test:coding:browser`, and
`npm run test:validation:browser`. The database harness creates a disposable local
PostgreSQL instance with Unix sockets and no remote connection. Browser checks use
the real built portal with mocked authenticated API responses; they do not prove
hosted email delivery or hosted authenticated database access. See
[verification.md](verification.md) for recorded results.

Before a separately authorized hosted activation:

1. Resolve the existing operator/privacy, retention/removal, moderation and rights
   decisions; reconcile the live catalog versions. Preserve the verified migration
   mapping without replaying the completed schema installation.
2. Review and import explicitly releasable pinned A/B items and populate the
   curated validation pool. Do not copy raw A/B/C owner
   ledgers or residual exports into public assets.
3. Verify Auth email delivery and the configured template: this UI expects a
   numeric email code, so the provider template must supply its token rather than
   only a magic-link URL. Confirm the intended origin and provider settings without
   sharing credentials in chat.
4. Test a real new account and returning account, opt-in/out attribution, save and
   refresh, interrupted-save recovery, stale-source refusal, cross-account denial
   and exact credit totals in authenticated staging.
5. Enable the feature only as part of that approved activation and conduct the
   reviewer pilot. Local browser and SQL tests do not replace hosted acceptance.
# Current Dec6 flow

The simple assisted data-entry form supersedes the detailed UI described below.
It seeds original A's labels/article type, offers other AI label suggestions,
accepts optional edits/notes and saves with one Confirm/Save action. The article
appears beside it as licensed text or a sandboxed external frame with fallback.
New records use `quick_validation_v1` via `save_validation_decision`: source access
is unreported, and confirmation compares label terms/article type only. No human
source inspection, coverage or explicit A/B scientific feedback is invented.
Original scientific APIs, validators and history remain separate and unchanged.
See `restart-handoff.md` for deployed pilot migration, tests and launch limits.

