# Whole-Corpus Continuation

The current author request is to finish all records accurately, not another
small batch. Read current-run.json and protocol.md on every continuation.
Current scope is 11,920 records including 560 inherited exclusions. Old AI flags
and the 480-record audit are baseline evidence only, never new-run completion.

Newest source update: read [source-access.md](source-access.md). The author supplied
a local JEAB PDF library and suggested OpenAlex/PubMed. Prepare and inspect local
source bodies, then use `source-first-cycle.mjs` for new cycles. Do not knowingly
send available but uninspected local bodies through another title-only review.
Keep targeted linked source upgrades separate from distinct corpus counts.

## Safety and Concurrency

Use only this run's frozen UUID/source/taxonomy/protocol/codebook evidence.
Do not execute the old .validation/RUNBOOK.md or heartbeat: it uses a different
method and includes automatic commits. Never inspect scheduler credentials.
Leave unrelated work and provider configurations intact. Do not commit/push or
publish new scientific changes merely to show progress. The read-only preview
can continue serving its prior verified snapshot while this run is staged.

Before assigning a record, inspect persisted stage artifacts and current active
agent assignments. Do not duplicate a still-running assignment. Query known
agents only when needed; close completed ones. When a process/agent is lost,
verify files before reassigning. Exact retries are allowed, conflicting results
must be preserved and reconciled, not overwritten. Record the new reviewer ID.
Save assignment IDs and paths here or in current-run.json for the next wake.

## Initialization and Reentry

1. If status is preparing, finish and parent-verify tools/corpus/ledger.mjs,
   sources.mjs and the codebook. Review tests and the methods review; do not
   assume agent success proves correctness. Freeze the complete data source,
   label-kind taxonomy, protocol and codebook into the configured run directory.
   Refuse a denominator other than all current 11,920 frozen UUIDs.
2. Derive coverage from validated per-record artifacts, never an optimistic batch
   counter. Maintain separate counts for evidence collection, A, B, C, supported,
   provisional, needs-human and missing/invalid work. Preserve source-access gaps.
3. Source collection and blinding are not classifications. Each source packet
   must contain actual retrieved content, matched identity, hashes and attempts.
   A/B packets must omit inherited tags, exclusion decisions, previous reasoning
   and signoffs. Do not supply a shared AI summary in place of original evidence.
4. Assign a diagnostic batch across journals/eras/evidence tiers, validate its
   process, then continue the entire queue. Use manageable batches (smaller for
   long full text) and separate A/B reviewer contexts. Do not treat running out
   of turn time or completing the pilot as completing the corpus.
5. Validate A/B files before handing their exact preserved hashes and original
   evidence to a separate C reviewer. C challenges agreements too and records
   an evidence-based AI disposition. Human disagreements, exclusions and source
   limitations remain explicit queues; no forced positive labels or consensus.
6. Parent-inspect evidence-to-label traces, including agreements and negative
   outcomes. Correct systematic protocol/collector errors before scaling.
   If a frozen input changes, create a new version and repeat dependent work;
   do not silently mix versions.
7. Save actual artifacts/status, next unassigned batch, active agent IDs and
   blockers before yielding. A recurrence should resume this work, not just
   send a status message. If capacity is exhausted, record it and resume when
   available without spending reset credits or changing plans automatically.

The recurring continuation is a recovery aid, not proof that a computer/service
will stay available. Check the real scheduled state and recorded artifact times.
If progress stalls, diagnose it and report the concrete failure/action needed.
Never repeatedly say work is running without saved outputs or active agents.

## Completion Gate

All UUIDs must have valid source-bound A/B/C artifacts with distinct reviewers
and exact result references. Invalid output, timeout, missing output, or failed
retrieval never substitutes for review. Evidence-limited dispositions require
actual reviewer assessment and explicit reasons; do not automatically emit them
for the remainder to empty the queue.

After the whole ledger validates, independently recount every UUID and stage,
inspect representative source claims and every high-risk issue, and report the
real supported/provisional/human/source-access counts. Distinguish complete AI
processing from complete source-supported coding and independent human validation.
Only then may the continuation stop. Publication/integration must preserve prior
human contributions, uncertainty, provenance and exclusion review requirements;
do not bypass those gates or call the science perfect.

Notify the author only on meaningful milestones, actionable blockers or actual
completion. Keep unchanged non-actionable state quiet. No email or provider
account changes are required for this run.

## Verified Commands

Commands run from the repository root. `RUN` below means the path in
current-run.json, presently reports/corpus-review/corpus-v1-2026-09-13.

```text
npm run test:corpus
node tools/corpus/ledger.mjs status --run-dir RUN
node tools/corpus/queue.mjs collect --run-dir RUN --limit 10
node tools/corpus/queue.mjs packet --run-dir RUN --stage A --ids UUID,UUID --out RUN/packets/NAME-A.json
node tools/corpus/queue.mjs packet --run-dir RUN --stage B --ids UUID,UUID --out RUN/packets/NAME-B.json
node tools/corpus/queue.mjs ingest --run-dir RUN --packet RUN/packets/NAME-A.json --file RUN/incoming/NAME-A.json --reviewer ASSIGNED_ID
node tools/corpus/queue.mjs packet --run-dir RUN --stage C --ids UUID,UUID --out RUN/packets/NAME-C.json
```

Do not literally substitute the string RUN or reuse NAME/reviewer IDs. C packet
creation requires sealed, validated A and B. Preserve A/B judgments for comparison
without certifying their claims; scientific errors and disagreements belong in C.
Parent must read C before acceptance or promotion and hold unsupported source
claims even if its schema passes. Preserve a rejected C attempt and rerun with
documented feedback under a new reviewer ID; never overwrite the earlier file.
New source content invalidates dependent reviews; preserve prior evidence/results
and stage any changed-evidence review in a new explicitly linked run/version.

When the original C was already ingested, preserve it at `reviews/C/`. Validate a
fresh C-only recheck against the unchanged evidence and exact A/B using
`validateReview`, then archive it under a new immutable `review-revisions/C/`
filename after parent inspection. Record the prior and selected hashes, reviewer
identity, rationale and parent receipt, and explicitly select the revision in
current-run.json. Never substitute a revision without these checks. Canonical
ledger totals may still describe rejected first-C dispositions; recompute the
latest selected set by UUID across linked upgrades and C revisions. A revision
adds neither a new corpus record nor a human review.

Inspect `parent_quality_holds` as well as selected C paths. A newer source or
criteria audit can suspend an earlier parent-checked proposal without changing
its immutable recorded disposition. These holds prohibit scientific use until
the specified targeted recheck and parent verification are complete. Report the
pending recheck count separately; recorded provisional totals are not a count of
parent-approved proposals. Four such holds were added in the September13 14:50UTC
continuation; their exact original hashes and reasons are preserved in
`assignments/cross-record-quality-holds-20260913-1450.json` in the main run.

`reviewer.mjs` provides a bounded fresh CLI context per packet, captures actual
session/result/usage metadata, and writes only incoming output. Its 17 mock tests
initially passed, including a synthetic ledger-ingest integration. Real CLI
reviews and two complete live cycles have now succeeded. Resuming the completed
three-record cycle made no new reviewer calls or duplicate writes. The current
reviewer tests also enforce exclusion of held labels from generated schemas.
New calls request high reasoning effort through a single per-call override;
the configured model, account, approval rules and read-only sandbox are retained.
Do not infer scientific correctness from a successful process. Never read auth
files, repeat OAuth without an actual auth failure, or buy credits to run.

## Execute the Queue

Use the live, parent-reviewed cycle runner after checking active assignments:

For NEW cycles, prefer the source-first wrapper and exact paths in source-access.md.
The base runner below remains useful for exact old-plan recovery; it does not
automatically consult the author's local PDFs or the new PubMed fallback.

```text
node tools/corpus/cycle.mjs --run-dir RUN --max-articles 20
node tools/corpus/cycle.mjs --run-dir RUN --max-articles SAVED_BOUND --resume-cycle RUN/cycles/CYCLE_UUID/plan.json
```

Substitute actual paths and bounds, not literal placeholders. Use smaller batches
for lengthy source text. A cycle selects the next unfinished manifest UUIDs,
collects evidence and runs fresh A, B and C contexts sequentially. It stores
validated reviews only in the private staging ledger, not the catalog. Its
`cycle_complete` status describes that selection only. Inspect C, including
agreements, exclusions and negative outcomes, before accepting it for promotion.
The executor refuses packets over 768 KiB before dispatch; this conservative
byte guard is not an exact tokenizer budget. If hit, preserve the failed plan
and cached evidence, record the failure, and create a smaller bounded cycle with
fresh reviewer identities. Never truncate source text to fit or call an oversized
single article completely inspected; it requires a documented within-article
review plan that retains all sections and cross-experiment comparisons.

On each recurring wake, finish any known live cycle, inspect its actual outputs,
and then execute up to three additional bounded cycles if capacity and time
allow. Do not merely rewrite a status report. Update current-run.json with actual
process/agent identifiers and plans before yielding. Take source-repair work
from source-followup.md alongside the main queue; avoid a queue of preventable
source failures. The source collector must be globally serialized to respect
provider pacing; do not launch overlapping collectors from different processes.

The cycle lock is exclusive. Never steal/delete an orphan lock or blindly repeat
an expensive attempt: inspect ownership and process state first. Saved successful
outputs can resume exact ingest after interruption. A saved failed attempt is
not automatically retried; diagnose it, preserve its files and document any
fresh reviewer assignment. A parser/schema failure must be repaired and tested,
not worked around by editing the failed scientific answer into a passing one.
The reviewer CLI needs access to its ordinary local Codex state and signed-in
service. A local sandbox launch on September 13 failed before creating any review
context because that state was read-only and app-server initialization was denied.
One explicitly escalated replacement succeeded without changing the reviewer's
read-only sandbox, account, model, or authorization. Use the approved command
permission route when required; do not edit auth/config files or repeat login.
If the existing account reaches its usage limit, preserve pending work and resume
after availability returns without credits, resets, billing or model changes.

Actual counts come from ledger status. Parent checks and source-access follow-up
are separate from the machine-valid A/B/C count. Do not call needs_human entries
fully coded or imply that all source routes have failed after one endpoint error.
Before whole-run completion, reconcile every known parent hold and repairable
source/citation issue. Report any remaining author/library/human requirements
explicitly; do not convert deferrals into artificial scientific completion.

Primary-source access must use documented lawful routes. The September 2026
[PMC dataset guidance](https://pmc.ncbi.nlm.nih.gov/tools/textmining/) permits
automated retrieval through its Cloud, OAI-PMH, E-Utilities and BioC services,
not systematic scraping of article HTML. Legacy dataset delivery changed in
August 2026. A failed Europe PMC XML request does not prove the article has no
legitimate full-text source. Check alternate routes and retain access limitations.
