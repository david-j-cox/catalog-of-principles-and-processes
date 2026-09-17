# Corpus Review Progress

## Paused September 13, 2026

The hourly continuation is **PAUSED at the user's request** to conserve weekly
model usage and redesign the workflow. The immutable main ledger now contains
91 valid A/B/C triples: 0 supported, 9 provisional, 82 needs_human, 11,829
pending, and no invalid artifacts. Selecting the documented linked upgrades and
earlier C revisions yields the same 91 distinct articles: 7 provisional and 84
needs_human. Six of those seven provisional proposals are suspended by parent
quality holds and must not be used as validated coding.

This wake added full-text cycles for Green et al., Blough, and Schlosberg after
source-only inspectors and the parent reviewed all 21 original PDF pages. Green
and Blough require fresh C-only criterion checks because the original C outputs
retained source-named schedules without all mechanics required by the frozen
codebook. Schlosberg cleanly records a non-empirical mechanical model with empty
labels and a human-required exclusion decision. Original C files remain intact.

Do not restart the article-by-article three-review pipeline as the production
coverage method. The next design should use a batched, source-aware first pass
for all records; reserve second blind review for uncertain/high-impact records
and a stratified quality-control sample; reserve adversarial C for disagreements
or publication-threshold decisions; and validate against a qualified-human gold
standard. Exact state and holds are in [current-run.json](current-run.json).

Checkpoint: September 13, 2026, after the 14:50UTC continuation's three successful
source-first cycles and four parent-requested C rechecks. This is not completion. The table
describes the immutable main-run ledger; selected revisions are explained below.

| Check | Recorded result |
| --- | ---: |
| Frozen corpus records | 11,920 |
| Inherited excluded records, still in scope | 560 |
| Valid blind A reviews | 88 |
| Valid blind B reviews | 88 |
| Valid adversarial C reviews | 88 |
| Records still pending A/B/C completion | 11,832 |
| Supported AI dispositions | 0 |
| Provisional AI dispositions | 7 |
| Needs source or human resolution | 81 |
| Invalid persisted review artifacts | 0 |

Three of these same UUIDs also have full-text source upgrades in the linked run:
Herrnstein/Morse, Bijou, and Dinsmoor. They add no distinct articles. Parent-selected
versions, including seven separately preserved C revisions, yield **88 distinct
assessed records: 5 provisional, 83 needs_human, 0 supported, and11,832pending**.
These are recorded dispositions, not publication-ready coding. Four of those five
provisional proposals now have targeted recheck holds: conjunctive, Hoffman/Fleshler,
risky choice and prairie voles. Newer holds override earlier parent acceptance.
Use current-run.json's exact revision paths/hashes and parent_quality_holds;
neither native nor selected counts alone establishes scientific acceptance.

This continuation completed fresh A/B/C on four new main-run papers: Kelleher/Cook,
Valenstein, Weissman and Weiss/Laties titration. Parent read all55original pages,
then required fresh C rechecks for all four. Every revision was source-checked,
validated and separately archived as needs_human; originals are unchanged.
One titration A attempt failed ingestion because a null phenomenon was placed in
an affirmative array. The schema mismatch was repaired/tested and a fresh cycle
with new reviewer identities completed. The failed answer remains preserved,
never edited or counted. Nine source-body receipts are now available in v5;
all nine have A/B/C versions, but no further local body is prepared. Independent
reviewers received text, not page images; parent visual inspection is neither
independent A/B/C visual review nor human validation. Read [source-access.md](source-access.md) for source
routes and [source-followup.md](source-followup.md) for citation and evidence holds.

Ten main-run cycles and two diagnostic sets have completed, plus two linked
source-upgrade cycles. All88main C, three linked C and seven selected C revisions
have parent checks; four newer cross-record holds remain unresolved.
Final full suite: **278 tests, 276 passed, two opt-in network tests skipped**.
Independent backend review found and prompted fixes for source admission,
identifier checking, temporary failures and XML namespace handling. These tests
do not estimate scientific accuracy. Prior diagnostics below remain historical.
The narrow source-bound visual-title transcription repair also passed focused
tests and independent software review. The new mixed-category schema correction
passed64focused tests and independent review. Original source bytes and frozen
hashes are unchanged; native/selected counts were independently revalidated.
One actual PMC metadata response repaired the conference PMCID/DOI/title link,
but the20page PDF versus249-269indexed extent remains unresolved and unreviewed.
No new OpenAlex request or Wiley login was needed. Known CLI/test sessions have
exited and subagents are closed; the hourly continuation remains ACTIVE.

The original 817 AI flags and 480 paired-audit records do not count toward this
new, source-bound run. No new scientific classifications have been published,
and original article fields, exclusions and human contributions remain unchanged.

The workflow has now run successfully end to end with real independent reviewers,
including the earlier three bounded cycles and two diagnostic sets. Parent inspection held
two adversarial attempts that repeated an unsupported procedural interpretation;
a fresh targeted reviewer corrected it. A separate blind output failed the
held-label gate and was repeated without copying the other blind review. All
original attempts and exact source/result hashes remain available in the run.

Restart behavior was tested on a completed live cycle: no new reviewer dispatch,
duplicate review or source mutation occurred. Hourly continuation is active and
instructed to execute further batches, inspect results, and resume from the actual
ledger rather than optimistic batch counters. Local availability and existing
account capacity can interrupt execution; a schedule is not evidence of progress.

Source access remains a substantial limit, especially for older scanned papers.
The source collector uses documented primary routes, records actual failures,
and separates verified content from inherited summaries. One original packet
had a nominal abstract consisting only of figure labels; all reviewers rejected
it as usable scientific evidence. Source/citation repairs and visual-inspection
requirements remain explicit in [source-followup.md](source-followup.md).

Completion requires every frozen record's valid reviews plus parent checks and
reconciliation of known repairable issues. AI processing, source-supported coding
and qualified human validation are different claims. No promise of perfection or
automatic recoloring of the remaining articles is justified.

Resume instructions: [RUNBOOK.md](RUNBOOK.md). Machine-readable entry point:
[current-run.json](current-run.json). Raw evidence and staged reviews remain in
the private, ignored `reports/corpus-review/corpus-v1-2026-09-13` directory and
are not included in website releases.
