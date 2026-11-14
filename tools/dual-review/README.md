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
Resume uses the missing member of a partial A/B pair instead of repeating both.
Valid original rows from a partly invalid batch can still be staged unchanged;
validation records identify every rejected row, and execution stops before another
batch. `recover.mjs ABS_PACKET_JSON` applies this same validation to a preserved
earlier output without modifying its scientific answers.

Inspect `evidence/dual-review/executions/*/receipt.json` for actual execution state
and `executor.lock/owner.json` before recovering an interrupted process. The CLI
event logs preserve actual reviewer session identities. Blinding uses fresh contexts
and packet-only instructions; the read-only sandbox does not prohibit all filesystem
reads. Inspect logs for accidental unblinding before using a pair scientifically.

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
is null when its denominator degenerates. Source-limited empty pairs are reported
separately and excluded from label reliability. Comparisons only include valid,
current same-source/version pairs. AI agreement estimates reproducibility of the
coding method; student source review is needed to assess scientific correctness.

The current codebook has unresolved label boundaries and does not cover every newer
vocabulary addition. Those cases remain held candidates or provisional assessments,
with a specific review gap. Adding names to the vocabulary does not resolve criteria.

## Upgrade source evidence

```sh
node tools/dual-review/acquire.mjs --limit 5
node tools/dual-review/acquire.mjs --limit 5 --execute
node --test tools/dual-review/acquire.test.mjs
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
