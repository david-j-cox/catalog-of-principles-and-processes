# Rolling independent article review

The canonical corpus keeps growing. Each assessment binds to its UUID, citation,
exact complete evidence text/tier/source, vocabulary, codebook, and protocol hashes.
Source or method changes reopen coverage. Only duplicate records and journal front
matter are outside the denominator. Legacy assessments remain preserved in their own
ledgers; old dependent audits do not qualify as an independent B pass.

```sh
python3 tools/dual-review/review.py state
python3 tools/dual-review/review.py packet --pass A --size 20
python3 tools/dual-review/review.py packet --pass B --size 20 --ids UUID,UUID
python3 tools/dual-review/review.py ingest --packet ABS_PACKET_JSON --output ABS_OUTPUT_JSONL
python3 tools/dual-review/review.py compare
python3 -m unittest discover -s tools/dual-review -p 'test_*.py'
node --test tools/dual-review/run.test.mjs
```

For actual signed-in Codex execution, use `npm run review:run -- --batches 1
--size 20`. The runner starts two fresh read-only CLI contexts at high effort,
prioritizes articles without historical first-pass coverage, and stages judgments
only after validation. Increase the bounded batch count for sustained execution.
It uses the existing user model configuration and sign-in; it does not purchase
capacity, consume reset credits, change the global configuration, or use an API key.
It stops on a failed/invalid output and saves the failed answer and logs for diagnosis.
The generated schema pins the three shared vocabulary/protocol/codebook hashes
to their exact assignment values after checking every record agrees. Missing or
mixed method bindings fail before dispatch. Citation/evidence hashes are limited
to valid hashes actually present in the packet, preventing invented or mistyped
strings. Shared definitions keep those lists and assigned UUIDs compact across all branches;
[official Structured Outputs documentation](https://developers.openai.com/api/docs/guides/structured-outputs#definitions-are-supported)
supports this schema feature. Packet membership does not prove which UUID owns a
hash: the Python validator still enforces that exact binding at ingestion. A hash
from another article remains invalid, and no returned value is repaired.
Resume uses the missing member of a partial A/B pair instead of repeating both.
Use `--workers 3` to keep three independent review jobs busy. Pair reservations
cover queued and running UUIDs, so unequal reviewer durations do not cause duplicate
dispatch or leave a free slot idle. Healthy siblings finish before a failed run
releases its lock. Packet-only child invocations disable unused Cloudflare and
Supabase MCP startup locally, avoiding unrelated OAuth refreshes; the user's
global connector settings, model, account and sign-in are unchanged.
Valid original rows from a partly invalid batch can still be staged unchanged;
validation records identify every rejected row, and execution stops before another
batch. `recover.mjs ABS_PACKET_JSON` applies this same validation to a preserved
earlier output without modifying its scientific answers.

Future launches can opt into `--partial-retries 1` (default `0`) for one narrow
case: a complete 20-record answer with 19 unchanged valid originals already staged
and one row rejected only for one duplicate affirmative term. The diagnostic still
checks every other scientific criterion; the original row remains invalid and is
never deduplicated or repaired. Missing/foreign/duplicate UUIDs, other validation
errors, unknown diagnostics or failed tool commands do not qualify.

`--packet-input file` remains the default. The experimental `--packet-input stdin`
also sends the complete, unchanged packet as native CLI stdin additional context;
the instruction argument, read-only packet copy, schema, source bindings and coding
criteria stay the same. The CLI's [stdin documentation](https://learn.chatgpt.com/docs/non-interactive-mode#advanced-stdin-piping)
describes this prompt-plus-stdin behavior. Private manifests distinguish the original
packet file hash from the serialized stdin hash. Receipts record local pipe delivery,
never proof that the model read or understood the evidence. Failed or unknown input
delivery cannot ingest assessments or qualify for a startup retry.

Local tests and independent review have accepted this implementation, including
preservation of the original FILE supervisor. An inspected native A/B pilot completed
40 original, structurally valid assessments for 20 verified abstracts. Informed QA
checked all final claims and retained source and criterion concerns without repairing
judgments; this does not establish accuracy or superiority over FILE delivery.
Stdin is accepted for the next natural sustained resume. Follow the newest restart
handoff; never interrupt or overlap healthy work to adopt a delivery change. The real
pilot did not cover every larger full-body packet; preserve and diagnose any actual
input or service failure, and keep the reviewed FILE fallback available.

Recovery requires current source/citation/method bindings, original packet seals,
complete clean execution artifacts and actual process-group absence. With a
configured legacy continuity baseline, the driver pins its raw hash once at launch
and the partial commands securely reread that exact file at each guard. This is
continuity checking, not new primary-source verification. The driver passes
`CATALOG_LEGACY_SOURCE_BASELINE_SHA256` only in its Python child environment;
global settings are unchanged. Parent review must verify the launch baseline
against the reviewed hash in the restart handoff.

A qualifying retry keeps its original scheduler slot and UUID reservation, uses a
new sealed one-source packet and fresh same-pass context, and receives neither old
answers nor rejection hints. Startup and partial retries share the same persistent
per-binding/pass budget; neither can retry the other's retry. Cancellation or an
already failed sibling prevents fresh dispatch. Unknown or live process-group
probes retain an actionable executor lock; never remove it without exit proof.
The original partial receipt and 19 valid rows remain unchanged; the fresh row keeps
its actual new reviewer/thread identity. Separate immutable `partial-retries/links/`
and `partial-retries/completions/` receipts describe recovery. Logical job completion
is not corpus coverage: use integrity-enabled `state` and `compare` to recount
current source-bound assessments. Running processes retain their loaded code until
they exit; do not restart healthy work to adopt this option.

Future launches have a separate five-minute startup watchdog, measured from child
launch. It can stop a stalled child only while the complete observed stdout is the
exact two startup events, stderr contains only the recognized benign diagnostics,
and no answer/output/validation artifact exists. The first work event, unknown
event or diagnostic permanently disables this shorter timer. Partial lines or an
unknown artifact state at its deadline keep the ordinary twenty-minute hard cap;
silence before the two startup events also keeps that cap. This operational
watchdog does not shorten a working review. `--startup-timeout-seconds 0` disables
it; the default is 300, with an allowed range 0..1200. Receipts distinguish
`supervisor.timeout_kind` (`startup` or `hard`) and record the startup monitor
state without copying reviewer text. Both deadlines use the same bounded TERM/KILL
cleanup and process-group exit proof before recovery or lock release.

The runner permits one narrowly bounded automatic recovery for a timeout with no
observable reviewer work. Recovery requires the supervisor to prove the child and
its process group have exited, exactly the two startup events (`thread.started`
and `turn.started`), no answer/output/validation file, and only the recognized
benign startup diagnostics. Any tool/analysis/output event, capacity/authentication
error, unknown diagnostic, cancellation, partial answer or invalid judgment follows
the ordinary preserve-and-stop path. This rule does not classify a timeout as a
missing source or relax coding criteria.

An eligible retry gets a fresh sealed assignment and fresh reviewer context for
the same pass and identical current source/method bindings. Its scheduler slot and
UUID reservation remain held while healthy siblings continue. Original packets,
logs and failed receipts are unchanged; the new assignment's `retry_of` and private
`startup-retries/links/` receipt connect the attempts. The retry is nonrecursive:
another timeout or any other failure stops normal dispatch.
Future launches also suppress a fresh startup retry after a sibling has already
failed: existing attempts finish, then the parent can resume the missing ratings
without extending an inevitable drain with another context. Existing healthy
attempts are not cancelled. Hash fields have a compact64-lowercase-hex shape
constraint; exact article-specific values remain independently validated at ingest.
This never repairs a returned binding or changes scientific criteria.

The output schema also encodes existing deterministic codebook/source rules:
affirmative labels with unresolved boundaries are excluded; `supported` rows use
only terms with an existing nonempty codebook entry and full/ocr body evidence;
principles and phenomena require `finding: observed`. Non-supported rows retain
canonical terms without criteria, subject to the unchanged validator's explicit
gap/support requirements. Held terms can still be recorded as candidates. Seven
review branches partition these cases without per-article branches; empty-label
branches do not repeat vocabulary enums. The actual 20-record packet schema is
32,424 bytes versus the prior 46,200. Tests compare 27,000 term/kind/disposition/
finding/tier combinations and 264 source/article-kind cases against unchanged
`Review.validate`; final binding/evidence validation remains authoritative:
`node --test tools/dual-review/schema-criteria.test.mjs tools/dual-review/run.test.mjs`.

Exclusive private markers under `startup-retries/bindings/` limit automatic retry
to once per UUID/pass/exact citation/evidence/vocabulary/protocol/codebook binding,
including across restarts or regrouped batches. A crash or I/O failure after
reservation conservatively consumes the marker. Retry is enabled by default for
future launches; `--startup-retries 0` disables it. Hosts unable to prove process-
group exit cannot authorize automatic retry. Existing running processes do not
adopt these code changes until their next launch.

Inspect `evidence/dual-review/executions/*/receipt.json` for actual execution state
and `executor.lock/owner.json` before recovering an interrupted process. The CLI
event logs preserve actual reviewer session identities. Blinding uses fresh contexts
and packet-only instructions; the read-only sandbox does not prohibit all filesystem
reads. Inspect logs for accidental unblinding before using a pair scientifically.

For unattended local continuation, use the parent-reviewed `supervisor.mjs`.
Reviewed December1 supervisor SHA256: `6d4e1fe129c2fe1bb90591db60c2704bfe342a867b4c2aaf33fe60bb5a7f1680`.
The latest v3 historical acknowledgment is explicitly IDLE ONLY and pins TWO
closed manual histories. It archives both, charges their actual historical start
times, and reserves the third lifetime restart only at normal launch. Resource
deferral does not consume it. Follow the newest handoff; its historical31123 flags
identify a closed predecessor only in this explicit one-time idle migration.
Never repoint/replay an earlier live-target acknowledgment or reset budgets.
The one-time historical HOLD migration additionally requires a parent-reviewed
private `--acknowledge-hold ABS_ACK_JSON --acknowledge-hold-sha256 RAW_SHA256`.
It pins and archives the old state/status/HOLD and preserves retry history; it is
not a general unhold flag. Follow the latest restart handoff. Never replay it,
reset budgets, apply its historical witnesses to new contexts or infer liveness
from an installed file. Exact recovered retry warnings are accepted only after
complete native/output/current-source validation. The bounded authoritative
subprocess caches only already-validated prior-rating lookups, restores the real
reader and performs a fresh final global assessment scan.

The older `watch.mjs` remains the tested lock/resource utility; its blanket-restart
CLI is not the approved unattended entry point. A watchdog file or stale owner
record is not evidence that supervision is running.

The supervisor adopts an explicitly identified healthy executor without stopping
it or launching another runner. It polls every ten seconds and records status in
`evidence/dual-review/watchdog/supervisor-status.json`, persistent retry state in
`supervisor-state.json`, and immutable events in `supervisor-events/`. Check both
fresh status and actual process liveness. The `--health` mode performs read-only
health inspection with the same mandatory profile and code pins.

After a known hard/startup timeout, continuation requires closed native receipts,
no substantive answer or output, unchanged source/method/native bindings, and fresh
proof that the owner and every recorded process group exited. A regular zero-byte
answer placeholder is preserved and pinned; it earns no assessment credit.
Nonterminal native drafts may permit a fresh retry only when they bind to the same
packet and no completed turn/final marker exists. Every original draft remains
failed, unchanged and uncredited; it is never selected, staged, repaired or sent
as a hint. Fresh contexts receive only normal source packets. Three failure restarts per two hours
and three over the persisted monitor lifetime bound recovery; successful work does
not erase those limits. Capacity/authentication errors, unknown failures, changed
code/source bindings, incomplete/orphan groups, partially validated output artifacts and exhausted
budgets create a durable HOLD requiring inspection. Continuous mutation-guard
contention also becomes an actionable HOLD rather than an indefinitely fresh
heartbeat. Do not clear HOLDs or delete retry state to force continuation.

The supervisor pins the reviewed execution dependencies, its parent-reviewed own
SHA256, and the exact legacy continuity baseline bytes. Its runner profile remains
600 batches, size20, three workers, high-effort existing-account reviewers,
source-integrity enabled, stdin delivery and one partial retry. It does not change
scientific criteria, stage judgments, alter source identities, or enable accounts.
Before launching it, inspect the current executor and use its actual PID/token:

```sh
node tools/dual-review/supervisor.mjs --root ABSOLUTE_PROJECT_ROOT \
  --runtime ABSOLUTE_PROJECT_ROOT/evidence/dual-review \
  --baseline ABSOLUTE_REVIEWED_BASELINE_PATH \
  --baseline-sha256 fcb3e3c2b01cfe554b99dbc67e091865e4be5f2fbf31d69974ba4fdd01fb29e3 \
  --supervisor-sha256 PARENT_REVIEWED_SUPERVISOR_SHA256 \
  --adopt-pid ACTUAL_EXECUTOR_PID --adopt-token ACTUAL_EXECUTOR_TOKEN
```

Append `--health` for read-only inspection. Never start a separate runner while a
live supervisor owns continuation or has a launch pending. A stale/missing
supervisor heartbeat, HOLD, stopped supervisor or unknown liveness must be
investigated by the existing scheduled task; local monitoring does not survive a
computer shutdown, promise sleep-time execution, or install an OS service.

Runner and watchdog lock mutations now share persistent advisory guards:
`.executor.lock.guard` and `.watchdog.lock.guard`. Never unlink or replace these
guard files. Guarded inspection reads a coherent owner snapshot; create, save,
finalize and stale reconciliation bind the directory and owner-file identities,
owner bytes and a new-run token. Reconciliation repeats actual owner/group exit
checks under the guard. Foreign, missing, symlinked or unknown ownership fails
closed. This serializes cooperating patched processes; a legacy process or an
external program deleting lock files does not follow this protocol.

Before spawning a reviewer, the runner persists a `pending_process_groups` fence.
Successful group publication replaces that fence with the actual process group.
Unknown or malformed pending fences prohibit automatic stale removal, even when
the parent PID is absent. Publication failures abort and drain supervised children
and block ingestion. A crash before group registration can require manual
inspection; never invent a PID or exit proof to clear its fence. Use the guarded
inspection/reconciliation functions rather than restoring old owner JSON or
deleting a lock based on an earlier snapshot.

Packets and reviews live under ignored `evidence/dual-review/`. Dispatch A and B to
fresh separate contexts with only their packet; no prior answer or catalog label is
provided. Per-pass fresh packet reservations expire after 12 hours; explicit UUID
selection overrides reservations. Evidence is never truncated. A single article may
exceed the grouping character budget and must be given sufficient reviewer context.

Write each record immediately to the packet's output JSONL. Ingest validates every
submitted row before saving any, accepts interrupted partial output, preserves
immutable original answers, and rejects same-context A/B pairs or stale sources.
Coverage counts completed assessments, including explicit insufficient evidence;
it is not a count of articles with scientifically supportable affirmative labels.
No command edits `data.json`, changes visibility, publishes, or writes the database.

The comparison reports exact label-set agreement, Jaccard on nonempty unions, and
per-label binary Cohen kappa with positive counts and explicit denominators. Kappa
is null when its denominator degenerates. The historical `label_reliability` subset
excludes a pair whenever either coder chose `insufficient_source`. This conditions
the result on the coders' sufficiency judgments; the legacy `source_limited_pairs`
name does not mean the source text was physically unavailable. A separate
`readable_source_tier_label_reliability` includes every same-binding full text,
OCR text and verified abstract, retaining one-sided abstentions and associated label
disagreements. `source_limited_breakdown` separates physical stored/title-only/
unavailable tiers, joint abstentions and sufficiency disagreements on readable tiers.
A readable tier alone does not establish adequate scientific content. Both metric
sets have explicit denominators and per-label counts/kappa; empty-union Jaccard
remains separate. `readable_source_tier_abstentions` lists the affected UUIDs,
labels, candidates, kinds and dispositions for source review. Comparisons only
include valid, current same-source/version pairs.
AI agreement estimates reproducibility of the
coding method; student source review is needed to assess scientific correctness.

The private, offline [human/AI comparison tool](HUMAN-COMPARISON.md) reads genuine
local bridge records or an explicit owner-export snapshot. It keeps each actual
human, source tier, method, exposure and assisted phase separate, and reports zero
human evidence when no human records exist. It does not fetch hosted data or
create participant records.

The current codebook has unresolved label boundaries and does not cover every newer
vocabulary addition. Those cases remain held candidates or provisional assessments,
with a specific review gap. Adding names to the vocabulary does not resolve criteria.

## Upgrade source evidence

```sh
node tools/dual-review/acquire.mjs --limit 5
node tools/dual-review/acquire.mjs --limit 5 --execute
node --test tools/dual-review/acquire.test.mjs tools/dual-review/crossref.test.mjs
```

The default command only reports the next eligible UUIDs; it makes no requests or writes.
Execution uses the existing primary PubMed XML collector, serially with at least one
second between request starts and at most two requests per article. `--ids UUID,UUID`
restricts selection. Limits are 1–100 records; the default is five. No credentials or
purchase are needed. Previously attempted failures move behind untouched source requests,
remain retryable, and never mark the source permanently unavailable.

Only a DOI/PMID-and-title verified primary abstract can upgrade the index. Stored prose is
never combined with it. Sources, raw bounded XML responses, identity checks, failures, and
previous/new index entries remain in private immutable receipts under
`evidence/dual-review/sources/`. The receipt's `promotion_prepared` field records a prepared
index update; the current index pointer is authoritative for whether promotion completed.
Each accepted source is written before its index pointer is atomically replaced. A lock
prevents simultaneous wrapper runs and index changes detected during replacement abort the
run. Other evidence-index writers should remain stopped during acquisition.

Already verified abstracts and full texts are skipped. The wrapper changes evidence only,
never catalog labels, exclusions, human reviews, or a hosted database. Existing A/B judgments
automatically become stale when their bound evidence changes, prompting fresh paired coding.

An optional second route is available after the PubMed run has finished and its process
has exited: `node tools/dual-review/acquire.mjs --provider crossref --limit 5` previews
DOI-bearing candidates without requests or writes. Add `--execute` to use the same shared
acquisition lock, serial pacing, receipt retention, and index promotion rules. PubMed
remains the default provider. Retry ordering is separate for each provider.

Crossref makes one `/works/{doi}` singleton request per article. Promotion requires the
exact normalized DOI, one title matching after Unicode/case/whitespace normalization,
and a nonempty deposited `message.abstract`. It fetches no search snippets, publisher
pages, or generated summaries. Plain deposited text and supported JATS narrative markup
are preserved in full; malformed XML, custom entities/DTDs, unknown markup, title-only content,
and ambiguous identities fail closed. No stored catalog prose is appended. Abstracts
that include unsupported mathematical or table markup need another recovery route.
Sources are recorded as `crossref` with the API source URL and immutable raw JSON receipts;
they establish abstract evidence, not full-text access. A DOI lead does not establish
that Crossref has an abstract or that the title will match. API metadata documentation:
https://www.crossref.org/documentation/retrieve-metadata/rest-api/

The separate `--provider publisher-pilot` operation captures raw feasibility receipts
for only three explicitly reviewed publisher targets. It cannot parse/admit article
evidence or change sources, IDs, canonical records or labels. See the latest handoff
before use: attempted or blocked targets must not be blindly repeated.

```sh
node tools/dual-review/acquire.mjs --provider publisher-pilot \
  --publisher-pilot-manifest REVIEWED_PLAN.json \
  --publisher-pilot-manifest-sha256 EXPECTED_SHA256 --limit 3
```

Default dry-run validates the bound inputs without requests or writes; `selected`
alone does not prove untouched eligibility. Execution separately checks immutable
request-intent/history records and requires `--execute`. It permits only one batch,
at most three requests/one per exact host, anonymous GETs, manual redirects and
one-second serial starts. It never follows HTTP/meta/script redirects or replays
cookies, changes headers, retries, launches a browser or falls back to PDFs/APIs.
Access challenges/errors stop the run. Actual headers, complete or partial observed
body bytes and hashes remain private; Fetch-exposed bytes may be decompressed rather
than wire bytes. A failed over-limit boundary chunk is retained, never accepted as
truncated evidence. The shared source lock is released only with owned-lock and
request-quiescence proof. Input guards allow unrelated weekly additions; target
source/citation/ID/version changes hold the attempt. Legacy-upgrade/baseline flags
cannot be combined with this capture-only mode. A successful HTML response still
requires separate parent inspection, identity/content/rights checks and a tested
admission route before it could become scientific evidence.

An optional direct PMC route previews only source-limited records with a known PMCID
on the article, recognized catalog URL, or `evidence/ids.json` metadata:
`node tools/dual-review/acquire.mjs --provider pmc --limit 5`. Execution adds `--execute`
and uses the same shared acquisition lock. It makes one primary NCBI `db=pmc` EFetch
request per exact known PMCID; it performs no search or secondary retrieval.
The default queue skips already verified abstracts/full texts.

The separate opt-in PMC mode previews only verified abstracts with an existing
canonical, metadata or recognized URL PMCID lead:

```sh
node tools/dual-review/acquire.mjs --provider pmc --upgrade-verified-abstracts --limit 5 --ids UUID,UUID
node --test tools/dual-review/acquire-upgrade.test.mjs tools/dual-review/acquire.test.mjs tools/dual-review/pmc.test.mjs
```

For an explicitly reviewed legacy continuity binding, add both
`--legacy-source-baseline REVIEWED_PATH` and
`--legacy-source-baseline-sha256 EXACT_SHA256`. Supplying either requires both;
the exact regular file is checked before collection, after parsing and before
promotion. Plans and new attempt/held receipts retain the actual path/hash.
Environment or in-memory values cannot substitute when explicit options are used.
Calls without these options retain their existing behavior; ordinary collection
modes reject misplaced explicit baseline options. The separate legacy-full-text
proof mode handles its mandatory baseline through its own delegate. These are
continuity bindings, not retroactive primary-source verification.

This remains a dry run until `--execute` is explicitly added after review of a
bounded pilot. Other providers reject the option. Receipt-only identifier leads
are excluded; no identifier is inserted or changed. The mode excludes every UUID
with any historical assignment or saved A/B review, including stale/incomplete
work, and holds unknown packet/owner states. It reads assignment envelopes and
review filenames without inspecting judgments. The plan records exact citation,
identity and prior index hashes. Strict primary PMC body prose must establish
`full_text`; an abstract-only response, lower tier or integrity hold cannot replace
the verified abstract. Original source bytes, old receipts, and the complete prior
index pointer remain preserved.

The same acquisition lock and serial request pacing apply. Before retrieval and
again before promotion, current assignments/reviews, citation/identity, exact old
index entry and source bytes are checked; the whole index is rechecked before
rename. A new reservation/source change retains the original attempt without
promotion. Unknown post-request state records an explicit `upgrade_state_unknown`
hold and diagnostic while preserving the complete original evidence/raw-capture
receipt; it does not discard the completed attempt. These are optimistic
cross-process checks, not an atomic shared lock
with packet creation. A packet created after the final check is still rejected by
the normal stale-source binding checks; choose an audited bounded pilot away from
the current coding frontier. Do not describe this mode as eliminating that last
cross-process race. No live runner adopts collector changes or has its work
cancelled by this option.

PMC promotion requires the exact primary PMCID, a strict Unicode/case/whitespace title
match, and every supplied DOI/PMID independently present and matching in primary XML
metadata. Conflicting repeated IDs, multiple articles, internal DTDs/entities,
unsupported entities, malformed/truncated responses, and oversized text fail closed.
An allowlisted external NLM/JATS DTD declaration is removed before parsing and cannot
fetch or supply anything. Complete extracted paragraphs retain XML locators and inline
ordering; no stored catalog prose is appended or extracted text sliced. Body prose
supports `full_text`; otherwise a primary prose abstract may support `verified_abstract`.
Headings, captions, tables and math alone cannot establish either tier.

`full_text` means structured body text was extracted, not lossless paper coverage.
After body prose qualifies, embedded non-reference back matter is also extracted:
appendices, scientific/table footnotes, captions and available table cells retain
document order and XML locators. Back matter alone cannot establish full-text
access or enter an abstract fallback. References and external supplements cannot
supply primary identifiers or resolve extracted appendix/footnote targets.
Images, math/table layout, references and external supplements are recorded as
coverage gaps in both receipts and a marked source-text metadata preface visible to
reviewers. Raw XML, primary identity checks and old/new index entries remain immutable.
Accepted source changes reopen independent A/B coding under the existing bindings.
Mocks include the PMC/acquisition/upgrade tests above; no source service is called.

Saved primary PMC abstract captures have a separate **offline provenance replay**
tool. This does not change the full-text-only upgrade mode above. It accepts only
legacy `verified_abstract` records without any historical AI assignment or saved
A/B review, and only records listed in an explicitly reviewed receipt manifest.

```sh
node tools/dual-review/replay-primary.mjs --manifest evidence/dual-review/parent-checks/20261115T1429-pmc-upgrade-phase-one.json --manifest-sha256 MANIFEST_SHA256 --legacy-source-baseline REVIEWED_BASELINE_PATH --legacy-source-baseline-sha256 BASELINE_SHA256 --limit 5
node --test tools/dual-review/replay-primary.test.mjs tools/dual-review/source-integrity.test.mjs
```

Replace the three uppercase values with the exact parent-reviewed path and SHA256
values. Both explicit paths and expected raw-file hashes are required; the tool
does not use an environment baseline or silently discover additional receipts.
`--ids UUID,UUID` narrows a bounded pilot. Dry run is the default and writes
nothing. A separately reviewed import adds `--execute`, takes the existing shared
acquisition lock, and refuses any active collector/replay writer.

The exact complete, hash-checked saved XML is reparsed through the strict current
PMC parser using an in-memory transport. No external fetch or stored-text fallback
exists. Title and every supplied identifier must match; only a fresh
`verified_abstract` result can produce same-tier primary proof. Full-text, unknown
or invalid results are held. This strengthens source provenance; it adds neither
body availability nor scientific labels or independent review credit.

Current full citation, identity, exact index entry, source bytes, capture/receipt,
manifest/baseline and coding reservations are checked before replay, after parse
and before commit. Unsafe paths, symlinks and unknown states fail closed. Original
attempts/captures/source files remain immutable. Newly derived primary text is a
new evidence version, with the exact old pointer retained in its receipt; repeat
imports skip already-modern sources. The existing modern-source integrity checker
must validate a prepared new source before index replacement. Unknown post-parse
state retains complete held evidence; a prepared receipt that cannot commit gets
a separate immutable hold record.

Original observed/retrieval time and raw receipt/capture hashes are separate from
new replay time and actual replayed primary identity. The receipt explicitly says
`network_requested:false`. Fetch-shaped parser timestamps are not presented as a
new network observation. Old attempts did not record a complete citation/index
snapshot: current bindings are created afresh, never backdated or fabricated.
The final coder/collector checks are optimistic across processes; ordinary stale
source rejection remains necessary for a packet created after the final check.

Local publisher PDFs have a separate read-only preparation command:

```sh
node tools/dual-review/local-pdf.mjs --inventory reports/corpus-review/corpus-v1-2026-09-13/local-pdfs/inventory-20260913.json --inspections reports/corpus-review/corpus-v1-2026-09-13/local-pdfs/body-inspections-20260913-v6.json --limit 5
node --test tools/dual-review/local-pdf.test.mjs tools/corpus/local-pdfs.test.mjs
```

Use `--ids UUID,UUID` to prepare a bounded inspected pilot. This command has no
`--execute`, network, OCR execution, or index-writing path. The older inventory is
used only for PDF discovery, not its retired coding judgments. It rehashes the
original local PDF, requires exact primary publisher DOI/title XMP, independently
checks PDF page count against citation extent, and extracts every text-layer page.
Supplied PMID/PMCID values must additionally agree with an unchanged saved primary
PMC XML capture replayed through the strict identity parser; no ID is dropped.
Malformed metadata, wrong versions, conflicting identities, changed hashes,
missing pages and text limits remain explicit failures, never repaired/sliced.

Admission additionally requires genuine full-page inspection. New private inspection
files are JSON arrays of `{uuid,citation_hash,pdf_sha256,extraction_text_sha256,
body_readable,inspector_id,inspected_pages,method,evidence_tier,extraction_method,
ocr_errors_observed}`. Derive `citation_hash` using
the exported `localCitationHash(article)` and record the actual inspector and all
pages read. Preserve the original receipt and exact extraction. A source-bound
`first_page_title` visual transcription can explain footnote extraction order; it
cannot replace publisher DOI/title checks. Existing inspection facts can be reused
only with their exact original record/PDF/extraction/page bindings, not old judgments.

Image-only/empty text pages stop with an OCR/visual-review gap. No OCR text is
manufactured or credited by this tool. Any future OCR route needs preserved input
PDF/render/OCR hashes, every page, actual readability checks, `ocr_text` provenance,
and honest figure/table/equation limits. Local ownership does not grant public
redistribution: returned local sources default to `allowed:false,license:null`.
Complete source text and raw XMP are private preparation data, never release assets.

An inspected publisher PDF's existing OCR layer is explicitly supported as
`evidence_tier:"ocr_text",extraction_method:"publisher_pdf_ocr_layer"`. Record
`ocr_errors_observed:true` when visible errors exist and retain every original
character. `full_text` requires `publisher_pdf_text_layer` with no observed OCR
errors. Missing/conflicting tier/method declarations fail closed. A rendered title
transcription only verifies the printed title; it never edits the extracted body.
The source text preface carries the selected tier/method and OCR/image/layout gaps.
When a bound inspection includes a specific `coverage_note`, new source text also
shows that complete note as source-access metadata, separate from article prose.
This carries page-specific figure/OCR losses to text-only reviewers without editing
the original extraction or crediting the inspector with a scientific judgment.
Existing source versions are not rewritten by this change.

The optional acquisition provider uses the same preflight and shared lock:

```sh
node tools/dual-review/acquire.mjs --provider localpdf --inventory reports/corpus-review/corpus-v1-2026-09-13/local-pdfs/inventory-20260913.json --inspections evidence/dual-review/parent-pdf-inspections/20261114/inspections-parent-all.json --limit 2 --ids b05816b7-6896-4f6e-9538-92de0980f984,ff7c630b-cbb6-40f3-a2df-9d32be25e2a8
```

This is a read-only preflight with zero network requests. `--inventory` and
`--inspections` are required explicitly. An authorized inspected promotion adds
`--execute`; this writes private immutable input snapshots, PDF-hash manifests,
raw XMP/native text, body-inspection records and primary-receipt references before
an atomic source-pointer update. It preserves all failed attempts and prior index
entries, skips already verified sources, rechecks rolling citation/ID bindings
before promotion, and records `redistribution.allowed:false`. Source text changes
reopen fresh independent A/B coding. No download, OCR engine, canonical label,
human assessment or publication operation is performed by the provider.

The separate `--upgrade-abstracts-with-inspected-pdf` option admits a genuinely
inspected publisher PDF's complete existing native text above a current verified
abstract. It is localpdf-only and cannot combine with the PMC upgrade/full-text
proof options, collector overrides or an in-memory continuity baseline:

```sh
node tools/dual-review/acquire.mjs --provider localpdf --upgrade-abstracts-with-inspected-pdf \
  --inventory PRIVATE_INVENTORY_JSON --inspections PRIVATE_INSPECTION_ARRAY_JSON \
  --legacy-source-baseline REVIEWED_BASELINE_PATH \
  --legacy-source-baseline-sha256 EXACT_REVIEWED_FILE_SHA256 \
  --limit 3 --ids UUID1,UUID2,UUID3
node --test tools/dual-review/acquire-pdf-upgrade.test.mjs
```

This defaults to a write-free real PDF preflight, with zero network requests.
The explicit baseline file/hash is mandatory even when the old abstract already
has a modern receipt; environment configuration cannot substitute. Current source
integrity and exact original PDF/XMP/primary-ID/every-page inspection requirements
are unchanged. Every historical/pending A/B assignment or saved review excludes
the UUID. Rechecks cover source, citation, identity, index, baseline and coding
history before collection, after extraction and before rename. Unknown state
holds the attempt; prepared receipts and unrelated index writes remain preserved.
Only `ocr_text` or `full_text` can replace the verified abstract; OCR is never
silently promoted to lossless text. Page-specific unreliable OCR warnings travel
with the unchanged native text. After parent review, focused tests and an inspected
bounded pilot, authorized promotion adds `--execute`. Default limited-source and
PMC full-text-only queues keep their existing tier rules. The last-instant coding
race still relies on downstream stale-binding rejection, as described above.

Stopped reviewers receive bounded TERM/KILL process-group cleanup even when the leader closes its pipes first. Execution receipts and `executor.lock/owner.json` retain each group PID, assignment and receipt path. If group exit cannot be proved, the executor leaves an actionable `cleanup_required` lock; inspect actual owner and descendant-group liveness before removing it or launching another runner. Retry packets also verify protocol, codebook and vocabulary payload hashes against the current method, not only their copied binding strings.

## Source integrity and rolling identity (local candidate)

New runner launches pass `CATALOG_SOURCE_INTEGRITY=1` to the Python queue,
validation and ingestion commands (`--source-integrity 0` is an explicit diagnostic
override). The already-loaded runner retains its original environment and is not
restarted by code edits. Standalone read/check commands should explicitly enable
this candidate until parent acceptance determines the final default:

```sh
CATALOG_SOURCE_INTEGRITY=1 python3 tools/dual-review/review.py state
```

The read path checks exact indexed bytes against recorded SHA256 before decoding,
then checks modern acquisition UUID, requested title/DOI/PMID/PMCID (including
`evidence/ids.json`), full index receipt, provider and exact verified source bytes.
Original v1 receipts that omitted the then-only PubMed provider remain valid;
no original receipt is rewritten. Specific source-integrity holds are reported
in `state` and `next-pair`. Held UUIDs cannot produce/validate ratings, while
other queue items continue. Hash mismatches never become silent source fallback,
source-tier demotion or repaired judgments.

Collector selection now checks existing verified sources rather than trusting
tier alone. A held source can receive fresh primary recovery; every provider
rechecks rolling identity/citation before promotion, including a final check
before pointer replacement. Old pointers, bytes, receipts and failed attempts
remain. If a content-addressed cache file was corrupted, recovered primary bytes
use a new immutable path; the corrupt original is retained. New promotions bind
an `identity_hash` into their source version. Thus changed identity reopens A/B
coding even if newly verified text happens to be identical. Existing valid source
bindings do not change merely because this guard is enabled.

### Legacy provenance policy

Legacy verified-tier sources without modern acquisition receipts retain their
original explicit provenance and tier, with strict byte checks. Absence of a
modern receipt is not retrospectively converted into modern primary verification.
`state` reports how many legacy entries exist and whether optional identity
continuity is configured. Without a continuity baseline, their historic identity
cannot be reconstructed from index fields alone; this limitation stays explicit.

A separate, private continuity-only candidate can pin the currently observed
identity/index/file state without asserting scientific verification:

```sh
python3 tools/dual-review/prepare_source_continuity.py
python3 tools/dual-review/prepare_source_continuity.py --out /private/path/candidate.json
```

The command defaults to read-only validation. Output is exclusive mode0600,
contains metadata/hashes rather than source text, and says
`legacy_continuity_not_primary_verification`. It never activates itself or changes
index/ratings. Parent review can choose an immutable candidate for a later launch
using `--legacy-source-baseline /private/path/candidate.json` (or
`CATALOG_LEGACY_SOURCE_BASELINE` for standalone checks/collectors). A missing or
changed legacy identity/index binding then becomes a specific hold, not a silent
re-attestation. When extending an accepted candidate, pass `--previous`:
previously bound entries whose identity/source changed are refused and need
preserved primary identity reconciliation or fresh acquisition instead. New
weekly articles and modern source receipts continue through the rolling queue;
no corpus/database freeze is introduced.

Synthetic tests exercise byte/receipt corruption, metadata-only PMID/PMCID
changes, obsolete verified-source recovery, all-provider rolling identity races,
queue continuation, unchanged valid bindings, legacy continuity vs primary proof,
original cache preservation, exact UTF8 and cross-language identity parity. The
online owner import preparer also enables integrity checks explicitly.

Label output constraints now partition the canonical vocabulary into its five
kinds using nested `anyOf` object branches. A term can only be emitted with its
canonical kind (for example, Vigilance is currently a measure). This encodes an
existing ingest rule; it does not add labels, alter the codebook, repair failed
answers, or relax source/support checks. Empty label arrays and source-limited
empty-only branches remain unchanged. Empty kind partitions are omitted, while
empty/unsupported vocabulary mappings fail before dispatch. No per-article
schema branches or new Structured Outputs constructs were introduced.

For the225-term vocabulary and a20-UUID packet, compact schema size increased
from38,580to46,200UTF8bytes (+7,620;19.75%). Exhaustive local schema checks accept
all225canonical term/kind pairs and reject all900cross-kind alternatives,
including Vigilance/process. Independent local JSON Schema validation agrees;
actual model-service acceptance remains to be observed at a future natural
runner launch. Already-running reviewers retain their originally loaded schema.

### Explicit same-tier PMC proof for legacy full texts

`acquire.mjs --provider pmc --verify-legacy-full-texts` is a separate opt-in
collection mode delegated to `verify-fulltext.mjs`. Existing limited-source,
verified-abstract-to-full-text and offline abstract replay modes keep their
existing eligibility and tier rules. Default behavior is read-only planning:

```sh
node tools/dual-review/acquire.mjs --provider pmc --verify-legacy-full-texts \
  --legacy-source-baseline evidence/dual-review/source-continuity-candidates/REVIEWED.json \
  --legacy-source-baseline-sha256 EXACT_REVIEWED_FILE_SHA256 \
  --limit 5 --ids UUID1,UUID2,UUID3,UUID4,UUID5
```

Both the explicit immutable continuity baseline path and its exact SHA256 are
mandatory; environment configuration or an in-memory baseline cannot substitute.
Only current legacy `full_text` entries without modern acquisition receipts can
qualify. Current citation, all supplied identifiers, indexed source bytes and
baseline must agree. A known PMCID must already come from the canonical record,
metadata or a recognized URL. No DOI, license or identifier is injected from a
cached header. Every historical/pending rolling A/B assignment or saved review
excludes the UUID without inspecting the judgment. Any previous PMC request in
either `evidence/attempts.jsonl` or the modern source receipts excludes it too;
library origin alone does not establish an untouched article. Early explicit
PubMed-only receipt routes remain recognized, while unknown provider history
excludes its UUID conservatively. Missing or malformed history fails closed.
Unknown historical stages also exclude their UUID. Explicit PMC target URLs
count as prior PMC requests even under a known non-PMC stage; a PubMed-only
E-Utilities target or unrelated OA link does not become a PMC request.

After parent review and inspection of a bounded five-record real pilot,
separately authorized collection can add `--execute`. This uses the same source
writer lock and serial one-second request pacing. Strict primary title and every
supplied DOI/PMID/PMCID must match, and actual nontruncated body prose must establish
`full_text`. An abstract or unavailable/lower-tier result never replaces the old
full-text pointer. Failed identity checks remain explicit parent-review holds;
retrying the queue does not silently correct citations or repeat attempted UUIDs.

Current citation, identity, source/index, baseline, coding reservations, request
history and saved raw-capture hashes are checked before the request, after parsing,
and before final pointer replacement. Unknown concurrent packet/owner/index state
after a response preserves the complete immutable attempt and raw capture as a
hold. Prepared receipts are never rewritten; later holds get separate immutable
records. Original source bytes/index entry remain available. Pointer replacement
uses an optimistic whole-index comparison, not a transaction with the coding
packet writer; downstream stale-binding validation remains the final defense
against an assignment created in the last instant before rename.

This is same-tier primary provenance, not lossless coverage or a new body upgrade.
Receipts record old/new source character and byte counts, exact old source pointer,
and primary extraction gaps. PMC structured text can omit figure images, table
layout, notation, supplements or back matter found in the library copy. Counts
describe coverage rather than equivalence. Sources are never concatenated or
clipped to qualify. Raw successful responses must be complete and hash-bound;
failed oversized/unread/error-body captures record only actually observed bytes,
with `complete:false`, and cannot support promotion. Redistribution stays false
and license null until rights are separately decided.

An HTTP429 saves the actually observed `Retry-After` header (or null), its response
time, and a deferral receipt. Valid delay seconds and future HTTP dates are honored;
missing/invalid/expired headers use a bounded default60-second cooldown. The run
stops immediately after preserving that attempt, without sleeping or scheduling
another item/batch. Restarted full-text proof and ordinary PubMed/PMC collection
runs read the shared persisted NCBI cooldown and defer until it expires. Ordinary
routes also guard the scheduler and underlying fetch, so a DOI search/fetch
fallback cannot escape the stop latch; even `Retry-After: 0` stops that invocation.
Malformed structured cooldown state fails closed in ordinary routes. Only actual
observed envelopes participate: older statuses without headers are never used to
reconstruct a past retry deadline. Unread error bodies remain incomplete captures.
NCBI cooldown does not block local-PDF, offline replay or Crossref work. The
ordinary route tests include synthetic actual CLI multi-batch stop and cross-mode
receipt interoperability in `acquire-backoff.test.mjs`; no source network is used.

Fixture tests use the actual strict PMC parser with synthetic in-memory HTTP
responses, never source network calls. They cover CLI/default separation, both
request ledgers, source/identity/citation/index/baseline/capture races, assignments,
unknown states, symlinks/corruption, immutable originals, strict full-text-only
promotion, exact redistribution/coverage semantics, shared locks, serial pacing,
and429 stop/resume without real cooldown waits. A real five-ID dry run must still
show zero external calls and unchanged canonical/index/identifier hashes; it does
not establish live source availability or authorize sustained execution.

### Offline re-extraction of the inspected five-source pilot

`reextract-pmc.mjs` is a separate, explicit recovery tool for at most five modern
PMC full-text proof receipts. It reuses complete saved XML; it never requests the
source again, edits judgments or invents lost formatting. It is not a general
same-tier replay or a way to waive source identity checks.

```sh
node tools/dual-review/reextract-pmc.mjs --manifest REVIEWED_MANIFEST_JSON \
  --manifest-sha256 EXACT_MANIFEST_SHA256 \
  --legacy-source-baseline REVIEWED_BASELINE_PATH \
  --legacy-source-baseline-sha256 EXACT_REVIEWED_FILE_SHA256 --limit 5
node --test tools/dual-review/reextract-pmc.test.mjs tools/dual-review/pmc.test.mjs
```

The pinned manifest binds the original receipt/capture, current citation, all
supplied identifiers, index entry and new parser hash. Only a modern full-text
pilot receipt with its unchanged original library source can qualify; every past
or pending A/B assignment excludes it. Dry run performs the actual in-memory
reparse without writes. Parent-reviewed admission adds `--execute` and takes the
shared source writer lock. Guards recheck original/current sources, capture,
manifest, baseline, code, citation/IDs/index and coding history through rename.
Prepared receipts, code snapshots and held attempts are immutable; changed whole
index state is never overwritten. The original library text and first extraction
remain available. Source changes reopen normal A/B coverage.

New receipts identify the actual re-extraction tool, preserve the original network
observation/actor separately from extraction time, and say `network_requested:false`.
Known inspection gaps are explicitly manifest-bound metadata: absent quiz-answer
underlining cannot be reconstructed from otherwise readable answer options.
References, external materials, images, notation and table layout remain honest
limits. Embedded appendices/footnotes/cells are additional source content, not
new scientific assessments. Required metadata that exceeds the complete text
bound causes rejection rather than clipping. An exact repeated manifest is
idempotent; it does not fetch or replace the source again.
