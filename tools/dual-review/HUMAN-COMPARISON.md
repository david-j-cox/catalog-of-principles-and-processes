# Private human / AI comparison

`compare_human.py` reads local files only. It never contacts the Worker, Supabase,
Auth, or article providers; never creates human ratings; and never changes its
inputs. It produces an owner-only JSON report, not a participant screen, hosted
export endpoint, adjudication, accuracy estimate, or approval to publish labels.

Run the default read-only count check:

```sh
python3 tools/dual-review/compare_human.py
```

No human records means `human_records_n: 0`, `eligible_baseline_n: 0`, and no
comparison groups. Existing historical CSV/manual reviews are not silently
converted into this instrument or attributed to a new reviewer.

To save a report, choose a pre-existing private directory outside `dist`:

```sh
python3 tools/dual-review/compare_human.py \
  --out evidence/dual-review/student-preparation/human-comparison-OWNER-TIMESTAMP.json
```

Outputs use exclusive creation and mode `0600`. Existing files are never replaced.
The output includes actual supplied human identity, record references/hashes,
source and method bindings, original AI identities/hashes, and comparison strata.
Do not serve it through the participant interface or copy it into release assets.

## Genuine local bridge records

The default input is the existing ignored `evidence/dual-review/human` directory.
Local records are checked against their raw submissions, exact UUID/citation/source
and method bindings, original current validated A/B rows, sealed original packets,
and actual execution receipts. Reveal records must bind the unchanged saved
baseline and original AI hashes. Post-reveal notes remain free text; they are not
an assisted label set. A changed source/method or invalid historical artifact is
held, never rewritten or credited as current.

The v1 bridge records an actual self-identified local name, not an authenticated
account. It does not capture structured `source_alignment`. Its label comparisons
therefore appear only in `local_coverage_unconfirmed_descriptive` (or another
applicable exclusion stratum), even when prior exposure is recorded as `not_seen`.
Free-text coverage must not be silently interpreted as a same-evidence assertion.
Names are kept separate from online owner-export user IDs; no crosswalk is guessed.

Source-integrity checks are enabled for local records. When an explicit accepted
legacy continuity baseline is needed, pass `--legacy-baseline PATH` (or preserve
the existing `CATALOG_LEGACY_SOURCE_BASELINE` environment setting). This recognizes
legacy identity continuity only; it does not create a new primary-source receipt.

## Explicit private owner export contract

There is no new hosted export endpoint. A future separately authorized owner can
provide an offline, internally consistent snapshot of the existing private table
rows. `--owner-export FILE` may be repeated; `--no-local` excludes bridge records.
This is a file-format contract, not a command to query or write a hosted database:

```json
{
  "schema_version": 1,
  "export_type": "private_owner_coding_comparison",
  "snapshot_at": "ISO timestamp with timezone of the consistent owner snapshot",
  "tables": {
    "coding_items": [],
    "coding_ai": [],
    "coding_tasks": [],
    "coding_human": [],
    "articles": []
  }
}
```

Use actual rows from `catalog_private` in `supabase/coding-review.sql`:

| Array | Required existing columns |
| --- | --- |
| `coding_items` | `binding_key`, `article_id`, `article_version`, `payload`, `current` |
| `coding_ai` | `binding_key`, `pass`, `review_hash`, `review_bytes`, `assignment`, `reviewer_id`, `thread_id` |
| `coding_tasks` | `id`, `binding_key`, `user_id`, `created_at`, `revealed_at` |
| `coding_human` | `id`, `task_id`, `user_id`, `request_id`, `phase`, `assessment`, `created_at` |
| `articles` | `id`, `version`, `excluded` for every referenced article |

Other original columns can be retained. Include all referenced items, both AI
rows, owned tasks, baseline/assisted history, and article currentness from the same
snapshot. `payload` is the actual stored importer payload; preserve exact
`binding_bytes`, `method_bytes`, `source_evidence_bytes` when present, and original
AI `review_bytes`. Do not manufacture article versions, Auth UUIDs, import
permissions, missing human rows, request IDs, or source-alignment declarations.
An importer manifest alone is not evidence that a human assessment exists.

The public task response intentionally omits `user_id`; copying a logged-in
browser response is insufficient to establish this owner-export identity seam.
The tool preserves an exported user ID as an owner-supplied identity assertion; it
does not authenticate or revalidate the account. Export consistency and legitimate
owner access remain prerequisites. File bytes are hashed for provenance, not
digitally signed or proof of a hosted database state.

The report verifies exact binding bytes/hash, citation, pinned method bytes, full
canonical vocabulary, original A/B row hashes and distinct recorded identities,
and equality between `coding_ai` and the pinned importer pair. Human/task ownership,
phase, reveal ordering, request uniqueness, original feedback hashes, and source
permissions/text hash are checked. Duplicated identities, phases, or repeated
human/item/method observations across inputs are held instead of inflating `n`.

## Interpretation and denominators

The primary baseline stratum requires all of these recorded facts:

- Current item and current, nonexcluded article version **as of that export**.
- Baseline saved before reveal; no declared prior canonical or AI label exposure.
- `source_alignment: packet_text` with authorized pinned text matching the exact
  original AI evidence hash and the corresponding declared evidence basis.
- No source-limited disposition/tier, structural error, or duplicate observation.

This is a conservative reproducibility comparison, not proof of participant-wide
independence, reading completeness, source completeness, scientific accuracy, or
gold-standard labels. Baseline saved before this workflow's reveal can still have
prior exposure. Abstract/OCR/extraction limits remain visible in each record.

Every actual human is reported separately against A and B, partitioned by phase,
source tier and exact method hashes, including within stale/source-limited strata.
Exact set agreement uses affirmative canonical
terms. Jaccard excludes empty/empty unions and reports that denominator separately;
both-empty counts are explicit. Binary per-label Cohen kappa uses the **entire
pinned vocabulary**, with positive counts, agreement counts and `n`; undefined
kappa is `null`. Candidates, support quality, role/finding, and scientific omissions
require separate adjudication and are not declared correct by these metrics.

Assisted assessments, already-exposed baselines, external/unaccessed evidence,
stale snapshots, source-limited empty assessments, and local coverage-unconfirmed
baselines stay in separately named descriptive strata. Their comparisons must not
be pooled into independent IRR. Multiple strata can apply: each record retains all
exclusion reasons even though its summary uses one primary stratum. Structural
holds contribute no metrics. Snapshot age and later source changes require a new
owner snapshot; this tool performs no live freshness check.

Focused synthetic-fixture tests (no network/browser/database required):

```sh
python3 -m unittest discover -s tools/dual-review -p test_compare_human.py
```

An explicitly missing evidence URL is retained rather than fabricated or treated
as a structural failure only for the private coding contract: pinned source URL,
citation URL and DOI absent; no-access alignment; metadata/not-accessed basis;
empty labels and candidates; undetermined/insufficient-source judgment with gaps
and reasoning. The report preserves `human_evidence_source_url:null`, records
`no_recorded_source_url`, and keeps that row in the source-limited descriptive
stratum, excluded from primary baseline IRR. Null for an actual linked task or a
substantive-access claim, empty-string placeholders and unsafe URLs are held.

## Additional readable-source baseline comparisons

The historical fields, strata and metrics above retain their original values.
Their eligibility excludes an observation when the human, A or B selects
`insufficient_source`, including when the physical source tier is readable.
`comparison_scope` makes that outcome conditioning explicit.

The separate `readable_source_baseline_comparisons` retains those sufficiency
disagreements for otherwise eligible private-owner baselines with `full_text`,
`ocr_text` or `verified_abstract` evidence. It still requires authorized exact
`packet_text`, currentness as of the export, no declared canonical/AI exposure,
and every existing ownership, source, method, phase and duplicate check. Only
`source_limited` may remain among the original exclusion reasons. Local-v1,
assisted, exposed, external/unaccessed, stale and held records cannot enter this
supplement. A readable tier does not establish scientific adequacy.

These groups keep each human, source tier and exact method version separate.
They use the unchanged full-vocabulary metrics and report human/A/B, any-coder
and all-three `insufficient_source` counts. An empty label set alone is not an
abstention. Per-record `source_sufficiency` distinguishes physical tier from
disposition; incomplete validation leaves diagnostics unknown rather than
asserting missing text. `readable_source_baseline_eligible` is calculated after
both duplicate sweeps. The summary adds corresponding observation and identity
counts without changing `eligible_baseline_n`.

This supplement remains a reproducibility description, not accuracy, gold labels,
proof of reading or blinding, or permission to share source text. The owner-only
candidate queue with source-sharing rights recorded as false cannot supply an
authorized same-evidence comparison. No human records are created by reporting.

Run both synthetic regression suites:

```sh
python3 -m unittest discover -s tools/dual-review -p 'test_compare_human*.py'
```
