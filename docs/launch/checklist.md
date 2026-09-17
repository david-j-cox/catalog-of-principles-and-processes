# Launch Checklist

Status: proposed gates. Leave a checkbox open until supporting evidence exists.
Record the candidate commit, snapshot version, source hash, manifest digest,
check date, and actual reviewer alongside the results.

- [ ] Validate every source UUID, duplicate check and inventory; review warnings
  without treating them as failed scientific classification.
- [ ] Run release unit tests and verify the built snapshot against its source.
  Confirm excluded IDs cannot be fetched and no unlisted file is public.
- [ ] Confirm index, article and lazy-search schemas with frontend and Worker.
  Check search by an abstract-only phrase and an equation-definition term.
- [ ] Test the browser on desktop/mobile, keyboard navigation, readable focus,
  filtered empty states, article links, math rendering, and navigation back to
  results. Capture initial index/search request timing and transfer sizes.
- [ ] Record which runtime was tested. `npm run preview` uses the loopback
  readonly Node adapter and actual Worker handler; it does not verify Cloudflare
  workerd. Resolve or separately validate the reported local `EBADF` startup
  failure in the Wrangler runtime/CI path. A successful bundle dry run alone is
  not a runtime test.
- [ ] Complete the DB import contract review and an isolated import rehearsal;
  record article/revision/exclusion counts and zero new authenticated reviews.
- [ ] Test readonly and live behavior independently. Live API failures must be
  visible; stale static data must not appear as a current successful live read.
  Include bootstrap `/api/config` HTTP 503, network failure and invalid JSON;
  none may silently fetch the static catalog. Check deliberate bare archives
  using `?snapshot=1` and verify the persistent "Archived snapshot" banner and
  disabled contributions. Normal readonly startup needs explicit valid config.
- [ ] In an isolated auth setup, test login/logout, session expiry, callback
  rejection, authorization, CSRF defenses, rate limits, and network retries.
  Verify tokens, cookies and emails are absent from public responses and logs.
- [ ] Exercise proposal submission, duplicate retry, stale version rejection,
  moderator authorization, no self-approval, accepted/rejected receipts,
  immutable revision history, and review counts tied to the current version.
- [ ] Confirm privacy text matches implemented exposure, including public
  evidence text and optional attribution. Resolve contact, retention and removal
  decisions before enabling forms for real participants.
- [ ] Keep `PRIVACY_READY` unset or false until the actual operator identity,
  monitored privacy contact, retention schedule and request/removal process are
  finalized, published in `privacy.html`, and checked against the implementation.
  Set `PRIVACY_READY=true` only after recording that evidence and the approving
  decision. Verify the Worker keeps real registration/contributions disabled
  when the gate is not ready. A placeholder page or a successful build does not
  satisfy this gate, and setting the flag alone does not make the release ready.
- [ ] Assign actual moderation and incident responsibilities; agree on evidence
  coding, conflicts of interest, appeals, and conditions for pausing submissions.
- [ ] Resolve code/data/contribution rights separately and review every file in
  the proposed public archive.
- [ ] Conduct the 5-10-person [pilot](pilot.md); record failures and repeat the
  affected tasks after fixes. Do not report a pilot as completed from a plan.
- [ ] Verify a private backup receipt and complete an isolated restoration with
  table counts, constraints, permissions and representative workflows checked.
- [ ] Rehearse readonly rollback and a return to live service; identify writes
  after the backup that would need reconciliation.
- [ ] Choose and configure the public pilot address; a provider-supplied free
  address may be used without a custom-domain purchase. Check canonical URLs,
  auth callback origins, cookie scope, cache behavior, archive links and a
  rollback path. Apply redirect/domain-migration checks only if changing an
  existing origin. The selected deployment name is
  `catalog-of-behavioral-principles-and-processes`; the full URL remains pending.
  The selected public contact is `cox.david.j@gmail.com`.
- [ ] Obtain the author's release decision with the unresolved decisions listed.
  Publishing and enabling real services remain separate operator actions.

The pilot thresholds and performance observations support a release decision;
they are not a service-level agreement or a scientific validation of the labels.
