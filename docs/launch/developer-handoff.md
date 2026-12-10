# Catalog reviewer demo — developer handoff

To show David the site, use the no-login preview: `npm run demo`, then
http://127.0.0.1:54198/?validate=1 . No account, no email, nothing saved. Do not
send David to a login screen just to look at the site.

Real-account pilot (only for real saves): http://127.0.0.1:54197/?validate=1 (local computer only).
David signs in with email + password (set Dec 7).
It uses the real hosted Supabase pilot, email-code accounts and contribution
credit. The public Cloudflare staging site remains read-only. No public launch
or production deployment is authorized by this handoff.

Read `restart-handoff.md` and `verification.md` first. The newest Dec6 entries
supersede older UI instructions. Preserve the existing worktree; many files from
earlier project phases are uncommitted. Do not reset it or restart finished coding.

The requested UX is deliberately small: article on the left, AI-prefilled labels
and article type on the right, optional edits/notes, Confirm or Save changes,
then Next article. No AI starting-proposal choice or mandatory research survey.
Default values come from unchanged original A; unselected suggestions from the
other AI can be added individually. Publisher frame policies may prevent inline
reading; keep the external fallback and never strip publisher security headers.

Main files:

- `validation-workspace.js`, `styles.css`: reviewer UI and reader.
- `community.js`: session-scoped same-origin requests and stable retry IDs.
- `worker/validation.mjs`, `worker/index.mjs`: strict projection, quick/detailed
  contracts, auth/origin/privacy gates and routes.
- `supabase/validation-decisions.sql`: new quick-save RPC. Migration
  `20261205183816_add_quick_validation_decisions.sql` is already hosted; do not
  replay. Preserve `hosted-migration-map.json` and older hosted version mappings.
- `catalog-integrity.js`: readable DOI/PubMed/PMC navigation without changing
  pinned citation/source evidence.
- `tools/pilot-local.mjs`: loopback adapter to the real Worker and hosted database.

Quick saves use `quick_validation_v1`, compare label terms/article kind only,
and explicitly leave human source inspection unreported. They are assisted data
entry, not independent scientific audits. Keep original A/B judgments and legacy
human scientific assessments unchanged. Server-owned immutable receipts award one
credit per user/task. Do not submit invented human decisions as acceptance tests.

Start the local demo with `node tools/pilot-local.mjs --port 54197` after checking
that the port is idle. It reads an existing publishable key through the signed-in
Supabase CLI without logging it. The current CLI is temporarily at
`/private/tmp/catalog-hosted-20261204/supabase-cli/supabase` (official v2.117.0);
temporary files may disappear after reboot. Keep port54197 to preserve cookies.
`npm run build` replaces generated dist; static assets are read per request.
Worker/backend changes require a server restart. Do not overlap pilot servers.

Checks: `npm test`, `npm run build`, `node tests/browser.cjs`,
`bash tests/database/run-coding-local.sh`. Browser tests use synthetic accounts
and mocked API responses. Database tests are disposable local PostgreSQL fixtures.
Real hosted save/credit acceptance still requires David or another actual reviewer.

David is the operator. Moderator applications and operator appointment/revocation
are implemented. Privacy decisions are in `operator-decisions.md`. Public launch
still needs general student SMTP delivery, remaining provider recovery/retention
checks, real reviewer acceptance and an actual release decision.

Do not access Gmail/inboxes, retrieve sign-in codes, request the removed browser
extension, create schedules, purchase services, change accounts/models, deploy,
push Git, or enable public registration without a new explicit instruction.
