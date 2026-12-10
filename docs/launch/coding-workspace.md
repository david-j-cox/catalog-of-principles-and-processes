# Assigned source-review workspace

For the separate AI-first confirm/edit contribution mode, see
[validation-workspace.md](validation-workspace.md). The assigned workflow described
here still saves its initial assessment before revealing A/B. When the account
already received AI proposals for this article elsewhere, the source form records
that exposure and cannot describe the new initial assessment as blind. Original
saved assessments and exact receipt replays are preserved.

The existing portal now has an explicit `?coding=1` startup mode. This is a
locally tested implementation candidate, not an enabled hosted service. The
default coding, account, privacy, deployment, and database-readiness gates remain
unchanged. No tasks, accounts, human assessments, or private AI records have been
written to a hosted service by these frontend changes.

In this mode the application skips canonical catalog/index/detail/search loads
entirely. It uses the existing same-origin cookie-backed account session and email
sign-in-code flow. Public contribution activity and moderation controls are hidden
in the coding view; their normal portal behavior remains available elsewhere.
OAuth navigation is omitted within coding mode because its normal callback would
return to the public catalog. No new credential storage or browser Supabase client
is introduced.

The workspace stays visibly unavailable unless the runtime explicitly reports
`codingEnabled: true` and authentication is enabled. An authenticated reviewer
then receives only their assigned citation summaries. The queue uses bounded
cursor pages, shows loaded/current/historical counts separately, and offers
**Load more assigned tasks**. **Next unreviewed assignment** follows additional
pages as needed; it has no fixed corpus cutoff. Historical tasks remain viewable
as source/history records and cannot receive new assessments or AI reveals.

Each current task supplies pinned source/citation/method/version bindings and
working criteria. Full source text is displayed only when a server-side import
explicitly recorded redistribution permission for that exact evidence hash.
Otherwise the reviewer opens the source link separately and reports external
access or unavailable evidence. Source tier, extraction limits, and actual
inspected sections remain distinct from the AI packet's scope.

When neither the pinned source/citation nor its DOI records a link, coding alone
permits a null evidence URL for an empty-label, empty-candidate, undetermined,
insufficient-source assessment with no substantive source accessed and a metadata
or unavailable evidence basis. The form explains this narrow exception; it never
requires an invented URL. A recorded URL/DOI or any substantive coding keeps the
normal real-source URL requirement. Public contribution forms are unchanged.

The reviewer starts with empty affirmative-label and held-candidate chip pickers.
All five vocabulary kinds are supported. Each affirmative label records its role,
operation/result finding, source locator, and supporting observations. A bulk
button can copy the reviewer's own evidence locator/reasoning into still-empty
label-support fields; it does not add labels or AI judgments. Held terms,
uncertainty, empty categories, source alignment, and prior catalog/AI exposure
must be reported explicitly.

The server saves the initial assessment immutably before AI reveal. The interface
says **saved before AI reveal in this workflow** and does not infer wider blinding
or independence from the interface sequence. After a separately recorded reveal,
the student can compare unchanged A/B labels, support, locators, candidates, gaps,
actual reviewer identities, and disagreements. One separate immutable assisted
assessment records the student's final labels and specific feedback on both
pinned AI reviews. These research records do not publish canonical labels, count
as public community approvals, or bypass contribution moderation.

Task, source, method, and article-version changes are rejected rather than silently
rebound. The UI freezes a stale submission and offers a queue reload while keeping
already saved records. Closing/reopening a task, changing authenticated sessions,
or receiving delayed responses cannot attach the old result to a different task.
Only an authoritative stale-task error changes source status. Duplicate/phase or
serialization conflicts instead offer a reload of the reviewer's own saved task
and history; that reload does not automatically reveal AI answers.

## Engineering verification

```sh
npm run test:coding:browser
```

The browser contract test uses the real built portal and an isolated loopback
preview, with mocked config/auth/tasks/source/assessment responses. It never
calls a hosted database, sends email, signs into a real account, or invokes a
model. It covers default-off readiness, email-code session reuse, no canonical
response loads, delayed responses, source changes, historical read-only tasks,
bounded paging, immutable initial/assisted assessments, and mobile/keyboard use.
Use an existing Chromium installation through `CHROMIUM_EXECUTABLE` when needed;
normal sandbox approval may be required to bind the loopback test server.

Generic UI code is a normal release asset. Private source text, AI assessments,
human records, import plans, SQL, and receipts stay outside `dist` and its manifest.
Dev rebuilding can replace the explicit previously verified eight-asset snapshot
with the new nine-asset candidate after validating the complete old inventory,
hashes, provenance, and new candidate. Publication verification still requires the
current nine-asset profile. This compatibility path does not permit arbitrary
missing/extra assets or a modified old snapshot.

The separate private loopback review option remains documented in
[`tools/dual-review/LOCAL-REVIEW.md`](../../tools/dual-review/LOCAL-REVIEW.md).
Actual online activation still requires the authorized account/privacy decisions,
reviewed database/import work, hosted end-to-end verification, and release decision.
