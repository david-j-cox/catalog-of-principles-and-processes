# Formalization pilot 001: 20 most recent JEAB full texts

Date: 2026-09-19. Hand-extracted by Claude from `evidence/text/*.txt` (no
automation yet). One record per article in `pilot_001_jeab_recent20.jsonl`.
Nothing here is reviewed. Every `evidence` value was read from the article
text; where a value lived only in a table or figure that the text extraction
flattened, the field says "not captured" rather than guessing.

## Record shape used (v0)

    id, source_text, source_file, n, year, title
    article_kind        empirical | review | methods/position | bibliometric | ...
    experiments[]       label, preparation{species, population, n, response,
                        motivating_operation, design, setting},
                        contingency{procedure, manipulated[], theta_obs{}},
                        claims[]
    claims[]            type, statement, quantifier_domain,
                        evidence{w, g, magnitude}, provenance
    notes[]             where the schema failed for this article

## What the 20 articles contained

- 16 empirical, 1 empirical + model, 1 historical review, 1 methods/position
  paper, 1 bibliometric review. 3 of 20 have no behavioral claim at all.
- 60 claims. Type counts: ordinal 24, existence 15, parametric 5,
  null/absence 7, dynamic 2, invariance 2, other 5.
- `g` (fraction of subjects showing the relation) countable from the text for
  30 claims; not stated, not applicable, or only in a figure for 22.

## Where the thread's schema failed

1. Claim types. {ordinal, parametric, invariance} covers 31 of 60 claims.
   Missing: existence ("procedure X produces Y"), null/absence (including
   nulls used as support), dynamic (within-trial or within-session time
   course), negation-of-necessity, model-selection. Existence is the second
   most common type in this sample.
2. Between-subject and group-inferential designs. 7 of 17 empirical papers
   report group means with mixed ANOVA, mixed models, correlations, or
   permutation tests on medians. The w/g split does not apply; evidence is a
   coefficient plus n. Needs a separate evidence branch, not an exception.
3. theta is not always numeric. Trained/tested stimulus pairs (derived
   relations), phase sequences (relapse), cue sets (naming). Coverage over
   a combinatorial theta needs a different representation than a range.
4. Same claim, different g by occasion. First-probe vs later-probe (rec 15),
   met criterion eventually vs on first test (rec 1). The evidence record
   needs an occasion qualifier.
5. Within-paper disagreement. Rec 10 (Exp 1 vs Exp 2), rec 17 (rat vs
   human; statistical null with visual dissent). One verdict per claim per
   paper loses this.
6. Criterion-dependent claims. Rec 6 is significant at one mastery
   criterion and not at two others; the criterion belongs in theta.
7. Attrition as hidden domain restriction. Rec 2: 3 of 8 pigeons reached
   test; the claim holds for the subset that could learn the task.
8. Tables and figures. Values needed for `magnitude` were in tables whose
   row/column alignment the text extraction destroyed (recs 5, 6, 8, 13, 18)
   or only in figures (recs 3, 9, 19). Per-subject direction for group-mean
   papers is usually in appendix figures only (recs 3, 9).

## Cost

About 1.17M characters read for 20 articles. Roughly half of each text is
procedure description that contributes nothing to the record. A section
slicer that isolates Method: Subjects, Method: Design, and Results would cut
that substantially; headers are inconsistent (inline, mixed case) so the
slicer needs to be tolerant.

---

# Pilot 002: same 20 articles, schema v1

Date: 2026-09-19. Schema in `schema_v1.md`; records in
`pilot_002_jeab_recent20_v1.jsonl`; counts from `validate_v1.py`.

## What changed in the records

| | v0 | v1 |
|---|---|---|
| claim types in a closed set | no (15 ad hoc labels) | yes (10 types, 0 outside) |
| evidence items per claim | 1 | 83 items over 59 claims; 21 claims carry more than one |
| evidence level tagged subject/group | no | 41 subject, 42 group |
| subject items with a countable g | 30 of 52 (guessed from text) | 38 of 41 |
| group items with a stat | not tracked | 35 of 42 |
| items marked `supports: no` or `mixed` | 0 | 22 |
| within-paper disagreements recorded | 0 | 7 (recs 1, 6, 10, 13, 15, 17 x2) |
| gaps with a named location | free-text notes | 21 (9 table, 10 figure, 2 appendix) |
| theta kind | untyped | 12 numeric, 7 categorical, 3 combinatorial, 2 sequence, 1 mixed |
| attrition recorded | 1 note | 6 studies |
| data availability recorded | 2 notes | 23 of 25 studies |

## Failures from pilot 001, status after v1

1. Claim types: closed. Every claim fits one of 10 types. Existence (15) and
   ordinal (24) dominate; the thread's parametric/invariance pair covers 6.
2. Group-inferential designs: closed. `inference[]` on the study and
   `level` on each evidence item separate the two kinds of support without
   forcing one into the other's fields.
3. Non-numeric theta: closed at the record level. 8 of 25 studies have a
   non-numeric theta. Open question: how to compute coverage over a
   combinatorial or sequence theta at the corpus level.
4. Occasion-dependent g: closed. Rec 1 (1/3 first exposure vs 3/3 eventual)
   and rec 15 (5/6 first probe vs 2/6 sustained) are two evidence items each.
5. Within-paper disagreement: closed. 7 recorded.
6. Criterion-dependent claims: closed. Rec 6 carries three evidence items
   at three criteria (yes, no, no) plus a criterion field on theta.
7. Attrition as domain: closed. n_enrolled vs n_analyzed with a note.
8. Tables and figures: not closed by the schema; it only names where the
   value lives. 35 of 83 evidence items come from a table or figure. That is
   the extraction ceiling for text-only input.

## New problems surfaced by v1

- Null domain fields: attrition_note null for 19 of 25 studies (mostly
  because there was no attrition, which should be an explicit "none" rather
  than null); strain_sex null for 8; population null for 6.
- `theta_ref` on claims is free text. For coverage queries it needs to be a
  structured subset of the study's theta.
- The `stat` object is a loose dict. Fine for a pilot; a corpus-level
  aggregation would need typed fields (kind, value, df, p, bf, r2, n_points).
- Evidence for parametric claims should record the number of fitted points
  (rec 9: 5 group means; rec 13: 28-34 sessions per rat). Not yet a field.
- Three v0 gaps were recovered from the text on a second look (rec 18 VI
  values and Exp 2 n; rec 9 RaC2 VAC), so some "not captured" entries in a
  first pass are reading failures, not extraction failures.

## Extraction cost

Re-run used the already-read texts plus targeted greps; no full rereads.
The v1 record is roughly 2.5x the size of v0 per article (52 KB -> 130 KB
for 20).

---

# Loop protocol (from batch 002 on)

1. `slice.py` cuts each article to abstract + method + results + numeric
   discussion lines (handles publisher-HTML and PDF-derived texts).
2. Records are written against the current schema using
   `record_lib_v1_1.py` (asserts on vocabularies). Anything the extractor
   is unsure about becomes a `review_flags[]` entry with a question, the
   options, and the extractor's guess.
3. `validate.py <batch.jsonl>` prints coverage counts.
4. `review_tools.py queue <batch.jsonl> review/queue_NNN.tsv` writes the
   review queue. You fill `verdict` (an option, `accept`, `unsure`, or
   `other: ...`) and optionally `note`.
5. `review_tools.py apply <batch.jsonl> review/queue_NNN.tsv <out.jsonl>`
   writes verdicts back into the records.
6. `review_tools.py tally review/queue_*.tsv` shows agree/override by
   category and lists every override. Overrides drive the next schema
   revision and the extractor's defaults.

Batch 002 also revised the slicer mid-batch (records 23-25 were read from
the first slicer, 26-40 from the second).

---

# Batch 002: JEAB articles 21-40, schema v1.1

Date: 2026-09-19. `batch_002_jeab_v1.1.jsonl`; queue in
`review/queue_002.tsv` (34 flags). Batch 001 was migrated to v1.1 in
`batch_001_jeab_v1.1.jsonl` with 26 flags in `review/queue_001.tsv`.

## Counts

| | batch 001 (v1.1) | batch 002 (v1.1) |
|---|---|---|
| article kinds | 15 empirical, 2 empirical+model, 1 review, 1 methods, 1 bibliometric | 13 empirical, 3 empirical+model, 3 methods, 1 tutorial |
| studies / claims / evidence items | 25 / 59 / 83 | 26 / 70 / 98 |
| claim types outside the set | 0 | 0 |
| subject items with g | 38 of 41 | 53 of 60 |
| group items with stat | 35 of 42 | 32 of 38 |
| items from table or figure | 35 of 83 | 37 of 98 |
| items marked no or mixed | 22 | 22 |
| disagreements | 7 | 2 |
| gaps | 21 | 14 |
| review flags | 26 | 34 |

The claim-type set held: 70 new claims, none outside the ten types. The
distribution is stable (ordinal 27, existence 16, absence 8, parametric 6,
dynamic 4, equivalence 3, model-comparison 3, invariance 2, necessity 1).

## What batch 002 surfaced that v1.1 does not handle

1. Non-organism domains. Rec 40 has simulated Q-learning agents as a
   study; `species` has no vocabulary for that. (flag f40-2)
2. Methods and technical-report papers with validation claims are 3 of
   20 here (recs 27, 37, 40). They carry real evidence items; the
   `article_kind` gate needs a rule for whether they enter the claim
   corpus. (flags f27-1, f37-1, f40-1)
3. Hypothetical or survey preparations (recs 23, 38, and 19 in batch
   001) need a domain tag; "human" is not a sufficient domain. (f23-1,
   f38-1, f19-2)
4. Participants recycled across experiments (rec 35) and analysis
   restricted to "successful" pairs (rec 40) make `n_analyzed` ambiguous
   between people and person-condition exposures. (f35-1, f40-1)
5. Authors' own summary tables (rec 26 Table 8, rec 29 abstract counts)
   versus counts re-derived from per-subject prose can differ. Which is
   canonical needs a rule. (f26-2, f29-2)
6. Multi-experiment papers: rec 26 (six experiments) was collapsed into
   one study with per-experiment evidence items to keep the record
   readable; rec 29 kept three studies. No rule yet. (f26-1)
7. A "history" or "order" claim type may be needed: rec 39's order
   effect and rec 21's ascending/descending hysteresis were both filed as
   `dynamic`. (f39-1, f21-2)
8. Group-level pairwise results under one ordinal claim (rec 36: three
   contrasts, two significant, one null). One claim with three evidence
   items or three claims. (f36-1)

## Extraction notes

- The first slicer failed on PDF-derived texts (inline headers,
  watermarks, wrapped lines): references were not cut and the discussion
  filter dropped everything. The second slicer unwraps lines, strips
  watermarks, and cuts at the reference list. Abstract detection for PDF
  texts still fails when the abstract is on the same unwrapped line as
  the title block; abstracts were pulled separately.
- Slices averaged 45 KB against 65 KB raw (batch total 897 KB vs 1.30 MB).

---

# Schema v1.2 and batch 003 (JEAB articles 41-60)

Date: 2026-09-19. Per David: keep going without waiting for labels, since
the pipeline is still changing. v1.2 (`schema_v1_2.md`) turns the batch-002
questions into rules so the review queue only holds what a rule cannot
decide. Applying the rules retroactively resolved 53 of the 60 flags from
batches 001-002; 7 remain, plus 5 new in batch 003. All three batches are
now on v1.2 (`batch_00N_jeab_v1.2.jsonl`; `review/queue_00N.tsv`
regenerated). `summarize.py batch_*.jsonl` prints the cross-batch table.

## Cross-batch table

| field | 001 | 002 | 003 |
|---|---|---|---|
| articles in scope | 17 | 19 | 13 |
| studies / claims / evidence | 25 / 59 / 83 | 26 / 70 / 98 | 16 / 42 / 69 |
| subject-level items (with g) | 41 (38) | 60 (53) | 5 (0) |
| group-level items (with stat) | 42 (35) | 38 (32) | 64 (60) |
| items from figure/table/appendix | 35 | 37 | 12 |
| items no or mixed | 22 | 22 | 10 |
| open flags | 6 | 1 | 5 |

## What batch 003 showed

1. The per-subject evidence model nearly disappears. Batch 003 (volumes
   119-123, 2023-2024) has 5 subject-level items and none with a countable
   g; 60 of 64 group items carry a test statistic. The papers are
   behavioral-economic surveys (41, 47, 48), an EMA field study (44), rodent
   habit and resurgence work analyzed by ANOVA (45, 49, 50, 52, 53, 56, 58),
   and one Bayesian mixed-model study (42). Whether this is a volume effect
   or a sampling effect needs batch 004; if it holds, the corpus needs the
   group-inferential branch to be first-class, and the thread's w/g split
   describes the older literature, not the current one.
2. Non-empirical share rose: 7 of 20 (5 reviews, 1 bibliometric, 1
   interview). The kind gate (rule A2) worked without flags.
3. Rule C1 (null at the paper's alpha = absence) produced three edge
   cases where the authors report a "trend" or a moderate effect size
   with p between .05 and .10 (recs 55, 56, 58). Flagged; a v1.3 rule
   could add a `marginal` value to `supports`.
4. Secondary-data papers (50, 53) are common enough to want a
   `data_origin: primary | secondary` field; recorded in notes for now.
5. A new preparation value, `field`, was needed (rec 44, EMA with real
   abstinence incentives).
6. The claim-type set held again: 42 claims, 0 outside the 11 types.
   Across 171 claims: ordinal 73, existence 37, absence 19, parametric 15,
   dynamic 7, invariance 5, model-comparison 6, equivalence 5, history 2,
   necessity 2.

## Proposed v1.3 (not yet applied)

- `supports`: add `marginal` for .05 < p < .10 with a stated effect size.
- `domain.data_origin`: primary | secondary.
- Slicer: abstract detection for PDF texts whose abstract shares a line
  with the title block (batch 003 pulled abstracts separately).

---

# Batch 004 (JEAB articles 61-80, volumes 117-119, 2022-2023), schema v1.3

Date: 2026-09-19. v1.3 applied to all four batches (`batch_00N_jeab_v1.3.jsonl`).
Superseded v1.1/v1.2 files removed.

| field | 001 | 002 | 003 | 004 |
|---|---|---|---|---|
| in scope | 17 | 19 | 13 | 13 |
| studies / claims / evidence | 25/59/83 | 26/70/98 | 16/42/69 | 17/40/69 |
| subject items (with g) | 41 (38) | 60 (53) | 5 (0) | 24 (23) |
| group items (with stat) | 42 (35) | 38 (32) | 64 (60) | 45 (40) |
| figure/table-sourced items | 35 | 37 | 12 | 13 |
| open flags | 6 | 1 | 3 | 1 |

## What batch 004 showed

1. The batch-003 collapse of per-subject evidence was a sampling effect,
   not a trend: batch 004 has 24 subject-level items (23 with g), from the
   hen study (67), the ethanol study (68), the eye-tracking series (66),
   the horse PR study (71), the nodality study (69), and the TBZ study
   (80). The mix per batch is roughly 40-60% group-only papers; the corpus
   needs both branches at equal standing, which v1.1 already gives.
2. Seven of 20 are non-empirical (1 theoretical, 3 methods without data,
   2 reviews, 2 commentaries); the special issue on applied animal
   behavior contributed two commentaries. The kind gate handled all.
3. `history` (v1.2) was used twice more (recs 73, 75). One flag asks
   whether repeated exposure to the same sequence counts as history
   (f75-1); the current answer is yes.
4. Three new species (hen, horse, dog) and one `field` preparation
   (horses in a farm stall). The species field is free text; a controlled
   list is not yet needed.
5. Slicer: a PDF text with short wrapped lines and fewer than three
   watermark lines was not unwrapped (rec 75); records 75-77 and 80 were
   read by joining lines manually. The is_pdf test should also trigger on
   median line length.
6. `marginal` was used once (rec 80, p=.059 with d=0.80).

## Corpus so far

80 articles, 62 in scope, 84 studies, 211 claims, 319 evidence items.
Claim types across all batches: ordinal 96, existence 38, absence 22,
parametric 20, model-comparison 8, dynamic 8, invariance 7, equivalence 6,
history 4, necessity 2. Eleven open review flags in `review/queue_00N.tsv`.

---

# Batch 005 (JEAB articles 81-100, volumes 115-117, 2021-2022)

Date: 2026-09-19. `batch_005_jeab_v1.3.jsonl`. Ten empirical, five methods
(three with data), three reviews, one commentary, one empirical+model.
18 studies, 41 claims, 63 evidence items; 17 subject-level (11 with g),
46 group-level (37 with stat). No schema change. Zero new flags.

Volume 117(3) is a translational neuroscience special issue: many
pharmacology and neuroscience papers with group ANOVA designs and no
per-subject counts. Slicing was done with `mkbatch.py` (repo copy), which
prints abstracts for triage so non-empirical papers are classified from
the abstract without reading the body.

Reading method for group-inferential papers has shifted to targeted
extraction: unwrap the text, pull the Results section, and grep for test
statistics. Cost per empirical article is roughly 4-8k tokens this way,
versus 15-25k for a full read. Per-subject papers still need a fuller
read.

---

# Batch 006 (JEAB articles 101-120, volumes 113-115, 2020-2021)

`batch_006_jeab_v1.3.jsonl`. 13 empirical, 2 empirical+model, 1 methods
(with data), 2 reviews, 1 theoretical, 1 commentary. 20 studies, 37 claims,
56 evidence items; 23 subject-level (19 with g), 33 group-level (29 with
stat). Volume 113(1) is a relapse special issue: translational clinical
single-case work (recs 111, 112, 118, 120) returns per-child counts. No
schema change, no new flags.

---

# Batch 007 (JEAB articles 121-140, volumes 107-113, 2017-2020)

`batch_007_jeab_v1.3.jsonl`. 13 empirical, 2 empirical+model, 4 methods,
1 review. 21 studies, 30 claims, 49 evidence items; 16 subject-level (13
with g), 33 group-level (31 with stat). No schema change, no new flags.
The four methods papers are all methods-without-data (A2); the review is
a financial-incentives literature review, out of scope.

---

# Batch 008 (JEAB articles 141-160, volumes 103-106, 2015-2016)

`batch_008_jeab_v1.3.jsonl`. 17 empirical, 3 methods (no organism data).
20 studies, 57 claims, 96 evidence items; 54 subject-level (42 with g), 42
group-level (36 with stat); 50 of 96 items sourced from figures or
tables. No schema change. Two low-severity flags:

- rec 155 (human tramadol discrimination with monetary reinforcement):
  `preparation` laboratory vs translational-clinical. Guess: laboratory.
- rec 156: 38 rats enrolled but every test uses df=18 (n=20); attrition is
  not explained in the retrieved text. Recorded n_analyzed=20.

Observations:

- This batch has the highest per-subject share so far (54 of 96 items),
  driven by pigeon momentum/resurgence work (recs 146, 153), rhesus
  ethanol choice (147), rat drug discrimination (144), and olfactory
  symmetry (152). The 2015-2016 volumes look closer to the batch 001-002
  profile than to the 2020-2022 group-inferential profile.
- Rec 146 (three experiments, pigeons and children, signaled vs
  unsignaled DRA) needed three studies and a cross-experiment claim (c6)
  whose evidence is a between-study comparison. The record allows it as
  a group-level figure-sourced item; it should probably be typed as
  `source="cross-study"` in a later schema revision if it recurs.
- Rec 149 (15 spider species, one trial each) is the first between-groups
  design where the unit is an individual tested once; `n_unit` has no
  fitting value, so the detail went into `attrition_note`. Candidate
  `n_unit` value: "individuals-single-trial".
- Rec 148 is a direct model-failure paper (BMT resurgence model); the
  model-comparison claim carries `supports="no"` with the fit in a figure
  and parameters in a table. The R2/VAC gap is recorded.

Cost: the `rd.sh`/`occ.py` targeted-extraction pattern held at roughly
4-8k tokens per group-inferential paper; multi-experiment per-subject
papers (146, 152) cost 12-15k.

## Corpus so far (after batch 008)

160 articles, 127 in scope, 163 studies, 376 claims, 583 evidence items.
Thirteen open review flags in `review/queue_00N.tsv`.

---

# Batch 009 (JEAB articles 161-180, volumes 100-103, 2013-2015)

`batch_009_jeab_v1.3.jsonl`. 15 empirical, 3 reviews, 1 methods (no data),
1 commentary. 20 studies, 44 claims, 86 evidence items; 38 subject-level
(30 with g), 48 group-level (43 with stat). No schema change, no new flags.

Observations:

- Three Green/Myerson discounting papers (166, 169, 176) share a pattern:
  hyperboloid fits plus amount-effect tests via Fisher-z confidence
  intervals on per-participant correlations. Recorded as `parametric` for
  the fit and `invariance` (169) or `parametric` (176) for the amount
  relation. The CI-based null test maps to `absence`/`invariance` under
  C1 without a p value; `stat.ci` holds the interval text.
- Rec 167 (three experiments, timing) and 177 (two experiments,
  histamine punishment) are multi-experiment papers where per-experiment
  studies were kept (S1). Rec 173 has a `history` claim: a training
  change reverses symmetry into antisymmetry within subjects.
- Rec 168 (quail Pavlovian drug discrimination) has n=4 after 16 of 20
  were screened out; the attrition is recorded and the authors' own
  "preliminary" label is kept as a note.
- Rec 180 reports ED50s with 95% CIs per component and a group-level
  difference that the authors attribute to three of six pigeons; recorded
  as one group item plus a `mixed` subject item with g=3/6 (E4).
- The `mkbatch.py` repo copy writes slices to `<script dir>/b<N>/`, so it
  created `reports/formalization_pilot/b9/` before the directory was moved
  to the scratchpad. That path should be parameterized before the next
  batch so slices never land in the repo.

## Corpus so far (after batch 009)

180 articles, 142 in scope, 183 studies, 420 claims, 669 evidence items.
Thirteen open review flags.

---

# Batch 010 (JEAB articles 181-200, volumes 97-100, 2012-2013)

`batch_010_jeab_v1.3.jsonl`. 14 empirical, 1 empirical+model (simulated
agents, rec 196), 4 reviews, 1 theoretical. 25 studies, 59 claims, 100
evidence items; 38 subject-level (35 with g), 62 group-level (56 with
stat). One disagreement (rec 199: questionnaire vs contingency choice).
No schema change, no new flags. `mkbatch.py` now takes `PILOT_OUT` so
slices go to the scratchpad instead of the repo.

Observations:

- Volume 99(1) is a discounting special issue: four reviews/theory papers
  in a row (190-194) plus the Rung/Young and Green/Myerson empirical work.
- Rec 188 (cocaine vs food choice, five sub-experiments on one cohort)
  was kept as one study with seven claims (S1: shared design and cohort).
  Rec 198 (five experiments, dogs and wolves) became four studies because
  the populations differ. Rec 183 (three experiments, PPX) became three.
- Rec 199 is the first record with a cross-method disagreement inside one
  paper: the same participants prefer worsening sequences under
  contingencies and improving sequences on a questionnaire. Recorded as a
  `descriptive` claim plus a `disagreements` entry rather than as
  `contradicted`, since the authors treat the divergence as the finding.
- Rec 196 (virtual organisms) is `scope="claims"` with `kind="simulated"`;
  the claims are about the model's behavior, which is what the paper
  tests.
- Stat values truncated by the extraction regex (e.g. "F(1,10)=8.x") were
  at first recorded with an "x" placeholder; these were corrected after
  batch 011 (see that note).

## Corpus so far (after batch 010)

200 articles, 157 in scope, 208 studies, 479 claims, 769 evidence items.
Thirteen open review flags. Claim types: ordinal 198, existence 86,
absence 54, parametric 51, dynamic 19, model-comparison 17, invariance
15, descriptive 15, history 10, necessity 7, equivalence 7.

---

# Batch 011 (JEAB articles 201-220, volumes 95-97, 2011-2012)

`batch_011_jeab_v1.3.jsonl`. 15 empirical, 3 empirical+model, 2
theoretical. 26 studies, 51 claims, 87 evidence items; 47 subject-level
(45 with g), 40 group-level (30 with stat). No schema change, no new
flags. Per-subject share is the highest of any batch (47 of 87 items),
consistent with the 2011-2012 JEAB profile: small-n pigeon and rat
studies with per-subject figures (recs 202, 212, 213, 217, 218).

Observations:

- Rec 209 (switch hitting, archival baseball data) is the first
  `preparation="field"` with `data_origin="secondary"` in the JEAB set.
- Recs 201, 204, 211 are `empirical+model`: model fits are recorded as
  `model-comparison` claims with the fit statistic (r2, VAC, AIC) where
  the paper gives one and as figure-sourced `mixed` items where it does
  not (rec 201's per-pigeon r2 values were not all in the text).
- The `rd.sh` sentence regex split on decimal points, so several F/t
  values in batches 6-11 had been recorded with an "x" placeholder. A new
  helper, `sent.py` (sentence-level grep that keeps decimals), was used
  to re-extract them; recs 115, 134, 136, 167, 173, 176, 183, 187, 188,
  197, 201, 207, 211, 220 were corrected and the affected batch files and
  queues regenerated. Rec 136's phase F was also wrong (48.77 -> 48.22).
  No placeholders remain in any batch file.
- Rec 216 (three experiments, equivalence nodal structure) was recorded
  as two studies because Exp 2 and 3 share the three-comparison procedure
  and outcome (S1).

## Corpus so far (after batch 011)

220 articles, 175 in scope, 234 studies, 530 claims, 856 evidence items.
Thirteen open review flags.

---

# Batch 012 (JEAB articles 221-240, volumes 93-95, 2010-2011)

`batch_012_jeab_v1.3.jsonl`. 12 empirical, 1 empirical+model (simulated
agents, rec 234), 2 theoretical (model papers fitted to archival data,
A2), 2 commentaries, 2 book reviews, 1 tutorial. 18 studies, 37 claims,
55 evidence items; 25 subject-level (24 with g), 30 group-level (28 with
stat). No schema change, no new flags. All statistics were extracted with
`sent.py`; no placeholders.

Observations:

- Volume 95(1) carries a Moore/Baum book-review exchange (recs 223, 224,
  226) plus a Parfit review (238): four non-empirical items in one batch,
  the most since batch 3.
- Recs 221 (Shahan-Sweeney resurgence model) and 233 (decision model for
  concurrent chains) fit models to published data only. They are
  `theoretical` under A2. A later pass could give model papers a light
  record (equation, fitted datasets, VAC) so their quantitative claims
  are searchable; for now the VAC is in `notes`.
- Rec 240 (three experiments: children, rats, children) has the clearest
  cross-species chain in the corpus so far: a clinical observation,
  an animal model, then a clinical test. Recorded as three studies with
  the rat study carrying the mechanism claim.
- Rec 239 (matching analyses of clinical data) reports r2, slope, and
  intercept only inside figure panels; recorded as a `mixed` subject item
  with a figure gap.

## Corpus so far (after batch 012)

240 articles, 188 in scope, 252 studies, 567 claims, 911 evidence items.
Thirteen open review flags.

---

# Batch 013 (JEAB articles 241-260, volumes 92-93, 2009-2010)

`batch_013_jeab_v1.3.jsonl`. 15 empirical, 1 empirical+model (rec 259),
1 theoretical, 3 reviews. 19 studies, 38 claims, 69 evidence items; 37
subject-level (36 with g), 32 group-level (26 with stat). No schema
change, no new flags.

Observations:

- Three archival/secondary-data papers in one batch: rec 241 (NFL play
  selection) and recs 246-247 (Oregon Youth Study conversations). All
  recorded as `preparation="field"`, `data_origin="secondary"`. Rec 246
  treats the four data subsets as the unit (n_unit stays "participants"
  with the 420-boy total in n_enrolled); a later revision could add an
  `n_unit` value for aggregated-record analyses.
- Rec 260 (three experiments, equivalence with PTI) has enrollment counts
  only in flow-diagram figures; recorded with `n_enrolled=None` and a
  figure gap.
- Rec 254 (pigeons and humans, risky choice) and rec 240 in batch 12 are
  the two explicit cross-species replications in the 2009-2011 volumes;
  both got an `invariance` claim on the human study pointing at the
  animal result.

## Corpus so far (after batch 013)

260 articles, 204 in scope, 271 studies, 605 claims, 980 evidence items.
Thirteen open review flags.

---

# Batch 014 (JEAB articles 261-280, volumes 89-92, 2008-2009)

`batch_014_jeab_v1.3.jsonl`. 15 empirical, 2 empirical+model (recs 270,
274), 2 reviews, 1 historical commentary. 21 studies, 47 claims, 76
evidence items; 32 subject-level (all with g), 44 group-level (36 with
stat). No schema change, no new flags.

Observations:

- Human signal-detection and choice work (recs 261, 275, 278) reports
  per-participant regression parameters in tables; these were recorded as
  subject-level items with g over participants plus a group test where
  one was run. Table-sourced items are the highest share yet (18 of 76).
- Rec 276 (instructional effects) is a sequential-cohort comparison with
  no inferential statistics; recorded with a note rather than a flag,
  since the design is stated plainly in the paper.
- Rec 269 pools two experiments for one claim (contribution minus
  prediction, n=286); the evidence item carries the pooled n in `dv`
  text rather than a separate study, which is the S1 rule applied to a
  pooled analysis.

## Corpus so far (after batch 014)

280 articles, 221 in scope, 292 studies, 652 claims, 1056 evidence items.
Thirteen open review flags.

---

# Batch 015 (JEAB articles 281-300, volumes 86-89, 2006-2008)

`batch_015_jeab_v1.3.jsonl`. 14 empirical, 1 empirical+model (rec 287,
neural-network simulations), 1 theoretical (rec 294, model fitted to
archival pigeon data), 1 historical review, 3 commentaries (JEAB 50th
anniversary essays). 16 studies, 33 claims, 60 evidence items; 35
subject-level (33 with g), 25 group-level (16 with stat). Figure-sourced
items are the majority (33 of 60): the 2006-2007 Davison/Baum and
Aparicio/Baum papers report almost everything graphically. No schema
change, no new flags.

Observations:

- Rec 288 is a single-infant longitudinal study (n=1, 15-24 months);
  `n_enrolled=1` and g=1/1 items work without any schema change.
- Rec 292 is the first fMRI paper in the set; the `stat` field holds the
  SPM threshold text and the cluster tables are referenced as the source.
  A `neuroimaging` inference vocabulary value is not needed yet; the
  contrasts are group-frequentist.
- Rec 289 is the second `equivalence` claim type use since batch 2
  (procedure equivalence with paired t-tests on k and R2).

## Corpus so far (after batch 015)

300 articles, 236 in scope, 308 studies, 685 claims, 1116 evidence items.
Thirteen open review flags.

---

# Batch 016 (JEAB articles 301-320, volumes 83-85, 2005-2006)

`batch_016_jeab_v1.3.jsonl`. 14 empirical, 1 empirical+model (rec 306),
2 theoretical, 1 tutorial, 1 commentary, 1 book review. 18 studies, 46
claims, 62 evidence items; 41 subject-level (40 with g), 21 group-level
(14 with stat). No schema change, no new flags.

Observations:

- Rec 312 (mouse extinction with chlordiazepoxide) gives no group sizes
  or inferential statistics in the sliced text; recorded with
  `n_enrolled=None` and a gap. This is the first pharmacology paper in the
  set with purely descriptive group results.
- Three papers test named theories directly and record negative outcomes
  as `absence` claims: rec 301 (Sidman 2000 reinforcer-dropout
  prediction), rec 314 (Herrnstein's interpretation of re), rec 316
  (conditioned reinforcement rate and resistance to change). Each has a
  positive companion claim so the record is not only a null.
- `absence` is the second most common type in this batch (10 of 46);
  the 2005-2006 volumes have more theory-testing designs than the
  2015-2020 volumes did.

## Corpus so far (after batch 016)

320 articles, 251 in scope, 326 studies, 731 claims, 1178 evidence items.
Thirteen open review flags.

---

# Batch 017 (JEAB articles 321-340, volumes 80-82, 2003-2004)

`batch_017_jeab_v1.3.jsonl`. 10 empirical, 2 empirical+model (recs 328,
329), 1 methods (Monte Carlo, no organism data), 1 book review, 6
commentaries (2004 volume 82 carries several historical essays and a
Baum/Staddon/Shimp exchange). 12 studies, 28 claims, 47 evidence items;
31 subject-level (all with g), 16 group-level (7 with stat). Figure
items are 37 of 47. No schema change, no new flags.

Observations:

- The 2003-2004 Shull bout papers (recs 332, 333, 339) and the
  Davison/Baum local-preference papers (334, 340) are entirely graphical;
  the records carry one or two claims each with figure-sourced g counts.
- Rec 338 (four resurgence experiments) uses different pigeons per
  experiment with counts only in tables that the slicer collapsed;
  `n_enrolled=None` with a table gap.
- Non-empirical share is 8 of 20, the highest of any batch so far.

## Corpus so far (after batch 017)

340 articles, 263 in scope, 338 studies, 759 claims, 1225 evidence items.
Thirteen open review flags.

---

# Batch 018 (JEAB articles 341-360, volumes 77-80, 2002-2003)

`batch_018_jeab_v1.3.jsonl`. 9 empirical, 1 empirical+model (rec 348),
1 methods with a demonstration experiment (rec 352, scope validation),
1 theoretical, 1 review, 7 commentaries (the 2002 Harvard Pigeon Lab
retrospective issue). 11 studies, 24 claims, 39 evidence items; 23
subject-level (all with g), 16 group-level (10 with stat). One
disagreement (rec 350: abstract vs Results sensitivity values). No
schema change, no new flags.

Observations:

- Rec 350 (human group choice) treats a 12-person group as the unit of
  each data point; `n_unit` stays "participants" but the attrition note
  records the group-level unit. A `groups` value for `n_unit` would be
  cleaner if more group-foraging papers appear.
- Rec 352 is the first methods paper recorded with a study
  (`scope="validation"`) under A3: the camera demonstration produced
  organism data on topography.
- Non-empirical share is 9 of 20; with batch 17 this puts the 2002-2004
  volumes at roughly 40% non-empirical in the full-text set.

## Corpus so far (after batch 018)

360 articles, 274 in scope, 349 studies, 783 claims, 1264 evidence items.
Thirteen open review flags.

---

# Batch 019 (JEAB articles 361-380, volumes 76-77, 2001-2002)

`batch_019_jeab_v1.3.jsonl`. 17 empirical, 1 empirical+model, 1
theoretical (rec 370), 1 commentary (rec 361). 19 studies, 46 claims,
75 evidence items; 59 subject-level (57 with g), 16 group-level. No
schema change, no new flags.

Observations:

- Rec 378 (wheel running habituation) records four ANOVA-backed claims
  from a 6-rat repeated-measures design plus per-subject equation fits
  (r2 > 80% for 16 of 22); the fit claim uses `supports="mixed"` with
  g(16,22).
- Rec 379 (pREP equivalence) is between-participant with 4 per
  condition; the per-condition pass counts are the evidence items, with
  a note that Table 4 contradicts the abstract's emphasis on
  multiple-exemplar pretraining (Condition 2 also passed 4/4).
- Rec 380 (reinforcer accumulation) spans 10 rats across three
  experiments with figure-only data; recorded as one study with an
  attrition note giving the per-experiment split and a gap for the
  numerical values.
- Group-level evidence is 21% of items in this batch versus 52% across
  the corpus; the 2001-2002 volumes are dominated by within-subject
  figure-sourced designs.

## Corpus so far (after batch 019)

380 articles, 292 in scope, 368 studies, 829 claims, 1339 evidence items.
Thirteen open review flags.

---

# Batch 020 (JEAB articles 381-400, volumes 75-76, 2001)

`batch_020_jeab_v1.3.jsonl`. 10 empirical, 1 empirical+model (rec 396),
1 methods (rec 383, AUC for discounting, archival illustration only),
1 theoretical target article (rec 399, Dinsmoor on avoidance), 7
commentaries (the Dinsmoor exchange). 14 studies, 34 claims, 52
evidence items; 39 subject-level (38 with g), 13 group-level (9 with
stat). One gap. No schema change, no new flags.

Observations:

- Rec 382 (sea lions, n=2) is a per-subject binomial-test paper; every
  claim gets g(2,2) with the binomial p, and one first-exposure test
  where only Rocky passed is recorded as a mixed item with g(1,2).
- Rec 388 (group choice) is the second group-as-unit human paper (see
  rec 350); the evidence items are regression fits per group with slope
  and r2, and the per-participant data is a separate descriptive claim.
- Rec 391 (12 pigeons, 60 bird-condition cases, 57 above .50) is
  recorded with g(57,60) at the subject level; the unit there is a
  bird-condition case, not a bird, and the gap notes it.
- Rec 396 (engagement bouts) is empirical+model with the Part 1
  simulation folded into the rat study as a descriptive claim, since
  the simulation validates the measurement method rather than testing
  a behavioral hypothesis. This differs from the D2 handling of
  simulated agents that are themselves the subject of the claims.
- Rec 397's slice is 2.5k characters, so the commentary text is mostly
  missing; it is still classifiable from the header.

## Corpus so far (after batch 020)

400 articles, 303 in scope, 382 studies, 863 claims, 1391 evidence items.
Thirteen open review flags.

---

# Batch 021 (JEAB articles 401-420, volumes 74-75, 2000-2001)

`batch_021_jeab_v1.3.jsonl`. 16 empirical, 2 empirical+model (rec 406
PCA of response-strength measures; rec 419 neural-network simulations of
revaluation under D2), 1 review (rec 420), 1 commentary (rec 401). 20
studies, 47 claims, 92 evidence items; 58 subject-level (48 with g), 34
group-level (28 with stat). Two disagreements (rec 404: abstract "no
clear effect" vs significant trend tests in Exp 2; rec 408: abstract
"slopes above 1.2" vs reported mean 1.17). No schema change, no new
flags.

Observations:

- Rec 415 (yoked VR-VI, 144 undergraduates) is the first record to use
  `n_unit="pairs"`: the comparison of interest is within each yoked
  pair, so 72 pairs is the analytic count in Exp 1 and 6 pairs in Exp 2.
- Rec 417 (speech recognition) is recorded as `scope="validation"`
  under A3, like rec 352: the paper is a technology demonstration but
  reports a real transfer-of-function result (1/8 then 5/7).
- Rec 412 (2 participants with severe mental retardation) uses
  `preparation="translational-clinical"` with a laboratory setting.
- Rec 410 (12 pigeons across parts with 4-bird subsets) is one study
  with the subsets in the attrition note; the invariance claims carry
  mixed per-bird items because the direction differed across birds.
- Rec 411 combines group ANOVA (F values with Dunnett follow-ups) and a
  per-rat rate-dependency judgment (4 of 7), which is the typical E4
  shape for behavioral-pharmacology papers in this era.

## Corpus so far (after batch 021)

420 articles, 321 in scope, 402 studies, 910 claims, 1483 evidence items.
Thirteen open review flags.

---

# Batch 022 (JEAB articles 421-440, volumes 73-74, 2000)

`batch_022_jeab_v1.3.jsonl`. 18 empirical, 1 theoretical (rec 427,
Sidman), 1 book review (rec 422). 20 studies, 47 claims, 71 evidence
items; 56 subject-level (55 with g), 15 group-level (13 with stat). No
schema change, no new flags, no disagreements.

Observations:

- Rec 424 is the first non-rodent, non-pigeon, non-primate mammal in
  the corpus (three horses); `species="Equus caballus"` fits the
  existing domain field without change.
- Rec 428 (competitive contests) uses `n_unit="pairs"` like rec 415;
  the participant-level auditing claim keeps "12 participants" in the
  tested field.
- Rec 429 (minimally verbal participants) records exact probe counts
  (71/72, 72/72, 68/72) from the text rather than a summary judgment.
- Rec 437 has two studies because Exp 3 used 24 new birds in a 3 x 2
  between-group design while Exps 1-2 shared the 2 x 5 structure.
- Recs 430, 431, and 421 (Davison/Baum, Nevin/Grace) are fit-parameter
  papers; sensitivity means and ranges go in `stat` with the range in
  `note`, which is now the standing convention for generalized-matching
  results.

## Corpus so far (after batch 022)

440 articles, 339 in scope, 422 studies, 957 claims, 1554 evidence items.
Thirteen open review flags.

---

# Batch 023 (JEAB articles 441-460, volumes 71-73, 1999-2000)

`batch_023_jeab_v1.3.jsonl`. 17 empirical, 2 theoretical (rec 454
Davison and Nevin; rec 460 Staddon and Higa), 1 commentary (rec 459).
17 studies, 37 claims, 69 evidence items; 51 subject-level (45 with g),
18 group-level (all with stat). No schema change, no new flags.

Observations:

- Two theoretical target articles in this batch (454, 460) fit
  published data with new models; under A2 they carry no study. If
  David wants model-only papers to carry claims about fit quality, a
  light "model" record type would be needed (already listed as an open
  schema question).
- Rec 442 (hooded crows) and rec 446 (chimpanzees) add species; the
  chimpanzee record is a two-subject negative result with the
  trial counts in `magnitude`.
- Rec 447's g values count pigeon-condition data points (24 = 6 x 4),
  the same unit issue noted for rec 391; the note says so.
- Recs 448 and 451 (McDowell lab falsification papers) each carry a
  descriptive fit-quality claim plus the parametric k claim with mixed
  per-rat items, since the abstract's "roughly constant" and "varies"
  refer to different ranges of the same data.
- Rec 456 (3 humans) is recorded as a single history claim because the
  sensitivity change is tied to whether each participant observed.

## Corpus so far (after batch 023)

460 articles, 356 in scope, 439 studies, 994 claims, 1623 evidence items.
Thirteen open review flags.

---

# Batch 024 (JEAB articles 461-480, volumes 69-71, 1998-1999)

`batch_024_jeab_v1.3.jsonl`. 9 empirical, 3 empirical+model (recs 467,
468, 472), 2 theoretical (477, 479), 2 reviews (469 book review, 478),
4 commentaries (the Staddon-Higa timing exchange: 461, 462, 463, 465).
12 studies, 33 claims, 50 evidence items; 35 subject-level (33 with g),
15 group-level (10 with stat). No schema change, no new flags.

Observations:

- Non-empirical share is 8 of 20, the highest since the 2002 Harvard
  Pigeon Lab issue; the 1999 timing special section accounts for half.
- Rec 464 (alcohol and discounting, n=24) is a group-design human
  pharmacology paper; the null ethanol effect is recorded as an absence
  claim with the F-test summary in `note` since the paper reports the
  tests in an appendix.
- Rec 463 (Donahoe and Burgos commentary with simulations) is kept as a
  commentary rather than a D2 simulation study because the simulations
  illustrate an argument rather than test a claim.
- Rec 475 (nondeprived rats, wheel running as reinforcer) has
  `motivating_operation="none"` stated explicitly, the first record to
  do so.
- Rec 476 (rule control, 50 participants across three experiments) is
  one study with the per-experiment split in the attrition note; the
  claims are per-experiment.

## Corpus so far (after batch 024)

480 articles, 368 in scope, 451 studies, 1027 claims, 1673 evidence
items. Thirteen open review flags.

---

# Batch 025 (JEAB articles 481-500, volumes 65-69, 1996-1998)

`batch_025_jeab_v1.3.jsonl`. 18 empirical, 1 theoretical (rec 499,
Horne and Lowe naming target article), 1 commentary (rec 483). 19
studies, 40 claims, 64 evidence items; 32 subject-level (28 with g), 32
group-level (31 with stat). No schema change, no new flags.

Observations:

- Three papers (recs 484, 490, 492) run the same design on two species
  and pool or parallel the analyses. They are recorded as one study
  with `species="Rattus norvegicus; Columba livia"` (semicolon list)
  and the per-species split in the attrition note. A list-valued
  `species` would be the clean fix; deferred until more cases appear.
- Rec 484 (20 punishment conditions) is summarized with subject-
  condition counts as g (9/20 induction, 4/20 contrast), the same unit
  choice as recs 391 and 447; the note says so.
- Rec 493 adds Macaca fuscata; rec 486 (Machado) has 17 pigeons across
  three experiments with a Markov-chain descriptive claim.
- Group-level share is 50% in this batch, driven by the McSweeney lab
  within-session papers (490, 492, 495) and the Collier closed-economy
  paper (496), which report ANOVA F values on 3-8 subjects.
- From 1996 backward the slices come from scanned OCR; character-level
  errors (e.g., "Five Fv" in rec 497's subjects line, "651,389" in rec
  498's citation) did not block extraction in this batch.

## Corpus so far (after batch 025)

500 articles, 386 in scope, 470 studies, 1067 claims, 1737 evidence
items. Thirteen open review flags.

---

# Batch 026 (JEAB articles 501-520, volumes 62-65, 1994-1996)

`batch_026_jeab_v1.3.jsonl`. 12 empirical, 2 empirical+model (recs 507,
508: reanalyses of published data, `data_origin="secondary"`), 5
theoretical (the 1995 behavioral-economics special issue: 503, 504,
505, 509, 510), 1 commentary (501). 14 studies, 31 claims, 49 evidence
items; 33 subject-level (30 with g), 16 group-level (all with stat).
One gap (rec 507: number of monkeys not restated). No schema change,
no new flags.

Observations:

- Recs 507 and 508 are the first laboratory (not field) secondary-data
  records: reanalyses of Hoffmeister (1979) monkeys and Green et al.
  (1994) students. `data_origin="secondary"` with the source in the
  study label carries this; rec 507 has no n because the slice does
  not restate it.
- Rec 512 is another two-species study (rats and pigeons), making five
  such records (484, 490, 492, 512 plus the pooled 484). The semicolon
  species list remains the workaround.
- Rec 513's g in c1 counts bird-conditions (9/10, 14/14), following
  the convention noted for recs 391, 447, 484.
- Special-issue theory papers with reanalyses (503-505, 510) are A2
  theoretical records; a model-record type would let their fit claims
  be captured (open schema question, unchanged).

## Corpus so far (after batch 026)

520 articles, 400 in scope, 484 studies, 1098 claims, 1786 evidence
items. Thirteen open review flags.

---

# Batch 027 (JEAB articles 521-540, volumes 60-62, 1993-1994)

`batch_027_jeab_v1.3.jsonl`. 12 empirical, 2 theoretical (rec 528
contextual choice model; rec 534 Staddon target article), 1 review
(523), 5 commentaries (the Staddon exchange: 535, 536, 537, 539, 540).
12 studies, 23 claims, 34 evidence items; 29 subject-level (22 with g),
5 group-level (4 with stat). No schema change, no new flags.

Observations:

- Evidence per claim is lower here (1.5) than the corpus average (1.6)
  because the OCR slices for 1993-1994 lose statistics: rec 524 (Reed)
  reports ANOVAs the slice does not preserve, so its items are
  figure-sourced per-rat judgments only. Seven subject-level items
  have no g for the same reason.
- Rec 533 (Cohen et al., 42 rats and 10 pigeons over four experiments)
  is one two-species study; the split is in the attrition note and the
  claims are per arrangement (simple vs multiple), which is the
  paper's own contrast.
- Rec 532 adds Gallus gallus domesticus (hens).
- Rec 526's g (11/11) counts bird-replications, per the convention.

## Corpus so far (after batch 027)

540 articles, 412 in scope, 496 studies, 1121 claims, 1820 evidence
items. Thirteen open review flags.

---

# Batch 028 (JEAB articles 541-560, volumes 58-60, 1992-1993)

`batch_028_jeab_v1.3.jsonl`. 13 empirical, 1 empirical+model (rec 552,
Baum ratio-interval data and theory), 3 theoretical (544, 545, 550),
1 review (543), 2 commentaries (541, 542). 14 studies, 28 claims, 39
evidence items; 29 subject-level (23 with g), 10 group-level (8 with
stat). No schema change, no new flags.

Observations:

- Rec 546 adds Sturnus vulgaris (starlings), a between-pair
  cooperation design recorded with group F values.
- Rec 554 (Horne and Lowe, 30 humans) is a between-experiment
  classification paper; the descriptive claim carries g(13,30) for the
  share described by generalized matching.
- Rec 556 (preparedness) has no g values because the slice reports
  group-level narrative only; three claims are figure-sourced with
  no per-bird counts. This is the OCR-era pattern noted in batch 027.
- Rec 549 (nondeprived rats, wheel access) is the second
  `motivating_operation="none"` record (after rec 475).

## Corpus so far (after batch 028)

560 articles, 426 in scope, 510 studies, 1149 claims, 1859 evidence
items. Thirteen open review flags.

---

# Batch 029 (JEAB articles 561-580, volumes 56-58, 1991-1992)

`batch_029_jeab_v1.3.jsonl`. 8 empirical, 3 empirical+model (recs 570
nonlinear FI prediction, 572 Palya fine structure with simulator, 575
Shimp computational model under D2), 7 theoretical (the 1992 behavior
dynamics special issue: 565, 566, 567, 568, 571, 573, 574), 1 methods
(564), 1 review (561). 11 studies, 19 claims, 31 evidence items; 21
subject-level (13 with g), 10 group-level (5 with stat). One gap (rec
577 birds per group). No schema change, no new flags.

Observations:

- Non-empirical share is 9 of 20 (the dynamics issue), the highest so
  far. Several of the theoretical papers (565, 573) reanalyze published
  data quantitatively; they stay A2.
- Rec 576's slice dropped Experiment 1's Method entirely (59k to 26k
  characters); the subject count was recovered from the full text via
  evidence/index.json. Cause: OCR texts carry the first METHOD heading
  inline, so the slicer's first standalone heading was "EXPERIMENT 2".
  `slice.py` now backs up to the earliest line mentioning
  METHOD/EXPERIMENT 1/Subjects when the first standalone heading is
  EXPERIMENT 2+ (576 re-slices to 54k characters with Exp 1 intact).
  Earlier OCR-era slices were not regenerated; their subject counts
  were checked case by case during extraction.
- Rec 563 (Sidman, one rhesus monkey) is the first n=1 nonhuman record;
  g(1,1) with a per-pair figure source.
- g coverage for subject-level items (13 of 21) is the lowest of any
  batch; the OCR slices for 1992 often give "all birds" without counts
  per figure panel.

## Corpus so far (after batch 029)

580 articles, 437 in scope, 521 studies, 1168 claims, 1890 evidence
items. Thirteen open review flags.

---

# Batch 030 (JEAB articles 581-600, volume 56, 1991)

`batch_030_jeab_v1.3.jsonl`. 16 empirical, 2 reviews (584, 597), 2
historical commentaries (585, 586). Most of the batch is the 1991
behavioral pharmacology special issue (587-596). 16 studies, 33
claims, 45 evidence items; 36 subject-level (24 with g), 9 group-level
(3 with stat). One gap (rec 581 Exp 2 subject count). No schema
change, no new flags.

Observations:

- Evidence is 41 of 45 figure-sourced; the 1991 OCR slices carry few
  statistics in running text, and mkbatch's abstract finder pulled
  reference lists for six papers (584, 588, 593-596), so abstracts
  were read from the full texts via evidence/index.json. mkbatch's
  fallback (`flat.find('Abstract')`) should prefer the journal header
  line when the OCR has no "Abstract" label; noted for the next
  slicer pass.
- New species: Saimiri sciureus (rec 592) and a second Equus caballus
  record (rec 599). Rec 590 (64 rats, between-group pharmacology) is
  the largest nonhuman n so far.
- Rec 598 (Hayes et al.) has 60 participants across four experiments
  with 44 in Exp 4; recorded as one study with per-experiment claims.
- Claims in this batch are mostly qualitative dose-effect statements
  (parametric/existence); several have no g because the slice gives
  "all subjects" without counts.

## Corpus so far (after batch 030)

600 articles, 453 in scope, 537 studies, 1201 claims, 1935 evidence
items. Thirteen open review flags.

---

# Batch 031 (JEAB articles 601-620, volumes 52-55, 1989-1991)

`batch_031_jeab_v1.3.jsonl`. 18 empirical, 1 theoretical (614), 1
book review (607). 18 studies, 27 claims, 36 evidence items; 31
subject-level (24 with g), 5 group-level (2 with stat). No schema
change, no new flags.

Observations:

- mkbatch's abstract fallback now uses the journal header when the OCR
  lacks an "Abstract" label; all 18 abstracts in this batch came
  through in the manifest print, so extraction went straight from the
  full text (abstract + Subjects lines) rather than the slices for
  most records. Claims per record dropped to 1.5 as a result: the
  abstract-first pass captures the headline findings and the OCR
  slices rarely add statistics.
- Rec 608 (Moerk, one mother-child dyad, archival transcripts) is a
  field/secondary record with n=1 dyad; it fits the field convention
  used for recs 241/246/247.
- Rec 617 adds Cebus apella; rec 606 has children aged 1.5-4.5, the
  youngest participants so far.
- Rec 616 (Thomas and Schmidt, 40 pigeons over four experiments) and
  rec 619 (24 pigeons, three groups) are between-group designs
  recorded with group-level items; 619 carries the only F values in
  the batch.

## Corpus so far (after batch 031)

620 articles, 471 in scope, 555 studies, 1228 claims, 1971 evidence
items. Thirteen open review flags.

---

# Batch 032 (JEAB articles 621-640, volumes 49-52, 1988-1989)

`batch_032_jeab_v1.3.jsonl`. 16 empirical, 1 tutorial (624), 1 methods
(628, Monte Carlo), 1 theoretical (636), 1 book review (639). 16
studies, 26 claims, 35 evidence items; 21 subject-level (14 with g),
14 group-level (8 with stat). One gap (rec 627 Exp 1 group count). No
schema change, no new flags.

Observations:

- Extraction now runs abstract-first from the full text (journal
  header to "Key words") with Subjects lines and F-value regexes; the
  1988-1989 OCR keeps F values in running text more often than 1991-
  1993 did (recs 621, 622, 625, 631 all carry them).
- Rec 630 (one adolescent, classroom observation) is a field record
  with n=1 and a model-fit claim (63% VAC).
- Rec 631 (108 rats in eight groups, closed economy) is the largest
  nonhuman n in the corpus; the single-demand-curve claim carries the
  null group F values as its evidence.
- Two records (623, 629) use g to count conditions or permutations
  rather than subjects; each says so in `notes`, as before.
- Rec 634 spans two rat strains in one study; strain is in
  `strain_sex`, so no species-list issue arises.

## Corpus so far (after batch 032)

640 articles, 487 in scope, 571 studies, 1254 claims, 2006 evidence
items. Thirteen open review flags.

---

# Batch 033 (JEAB articles 641-660, volumes 46-49, 1986-1988)

`batch_033_jeab_v1.3.jsonl`. 18 empirical, 2 theoretical (643 Staddon
quasi-dynamic models; 652 Houston et al. rate maximization). 18
studies, 29 claims, 38 evidence items; 36 subject-level (30 with g), 2
group-level (none with stat). No schema change, no new flags.

Observations:

- The 1986-1988 texts report almost no inferential statistics in
  running prose; all but four items are figure-sourced. Claims are
  the abstract's headline findings with per-subject counts where the
  abstract or Subjects section gives them.
- Rec 654 (14 rhesus monkeys, PCP under satiation vs deprivation) is
  recorded with a null intake claim plus a positive within-session
  time-course item, following E4.
- Rec 655 (19 brain-stimulation rats, `motivating_operation="none"`)
  is the third ad-libitum-fed record.
- Rec 645 (Saunders et al., 6 participants with mental retardation)
  is a between-arrangement design with 3 per arrangement; recorded as
  one study with per-arrangement counts.
- `absx.py` (scratchpad) now prints abstract, Subjects lines, count
  sentences, and F values per article from the full text; this has
  replaced slice reading as the first pass for OCR-era batches.

## Corpus so far (after batch 033)

660 articles, 505 in scope, 589 studies, 1283 claims, 2044 evidence
items. Thirteen open review flags.

---

# Batch 034 (JEAB articles 661-680, volumes 44-46, 1985-1986)

`batch_034_jeab_v1.3.jsonl`. 16 empirical, 1 theoretical (675 Skinner
on verbal behavior), 2 commentaries (673 Skinner essay; 674 animal-care
guidelines), 1 book review (669). 16 studies, 27 claims, 38 evidence
items; 27 subject-level (21 with g), 11 group-level (7 with stat). No
schema change, no new flags.

Observations:

- Rec 679 (three-person microsociety, four groups) is another
  group-as-unit human paper; `n_unit` stays "participants" with the
  group structure in the attrition note (cf. recs 350, 388).
- Rec 661 (Logue et al., five experiments, up to 18 women) is one
  study with a single maximization claim because the abstract pools
  the experiments and the full text gives no per-experiment counts in
  running prose.
- Rec 666 (48 students, contiguity ratings) carries the largest set of
  F values in the batch; the 1986 texts alternate between well-
  reported ANOVAs (664, 665, 666, 676) and none at all.
- Rec 664 spans two rat strains across experiments; strain is in
  `strain_sex`.

## Corpus so far (after batch 034)

680 articles, 521 in scope, 605 studies, 1310 claims, 2082 evidence
items. Thirteen open review flags.

---

# Batch 035 (JEAB articles 681-700, volumes 40-44, 1983-1985)

`batch_035_jeab_v1.3.jsonl`. 12 empirical, 2 empirical+model (688
Silberberg and Ziriax with simulation; 697 Hinson and Staddon
reanalysis, `data_origin="secondary"`), 5 theoretical (686, 690, 692,
694, 696), 1 review (685). 14 studies, 18 claims, 22 evidence items;
21 subject-level (19 with g), 1 group-level. No schema change, no new
flags.

Observations:

- Claims per in-scope record are 1.3 here, the lowest so far. The
  1983-1985 texts are OCR with almost no statistics in prose, and
  several papers make one integrated claim (e.g., rec 684 interfood
  clock, rec 700 CS modality); the abstract-first pass records the
  headline finding with per-subject counts.
- Recs 681 and 693 (Rast et al., rumination in profoundly retarded
  residents) are translational-clinical records with 3-4 participants
  and parametric diet manipulations.
- Rec 689 (McDowell and Wood, 4 humans) has g counting data sets
  (7 of 8 subject x force), noted in the record.
- From volume 40 backward the abstract extractor still finds the
  journal header on every article; a few (687, 689) have OCR-damaged
  Subjects lines, so counts were confirmed from the Subjects sentence
  regex output.

## Corpus so far (after batch 035)

700 articles, 535 in scope, 619 studies, 1328 claims, 2104 evidence
items. Thirteen open review flags.

---

# Batch 036 (JEAB articles 701-720, volumes 36-40, 1981-1983)

`batch_036_jeab_v1.3.jsonl`. 17 empirical, 2 reviews (704 Williams on
contrast; 711 orienting reflex and autoshaping), 1 theoretical (716
Baum). 17 studies, 25 claims, 37 evidence items; 32 subject-level (23
with g), 5 group-level (2 with stat). Two gaps (707 group sizes; 719
Exp 2 count). No schema change, no new flags.

Observations:

- Rec 702 (5 rats, session-shortening as negative reinforcement)
  splits its single claim into clear/less-clear/insensitive per-rat
  items (2/2/1), which is how the abstract itself reports it.
- Rec 707 (Catania et al., "about 50" undergraduates) is the first
  record where the paper gives only an approximate n; recorded as 50
  with a gap.
- Rec 709's g in c2 counts choice instances (119 of 169), noted.
- The remaining 1981-1983 texts have essentially no statistics in
  prose (rec 720's two F values are the batch's only ones), so the
  evidence layer is figure-sourced per-subject judgments throughout.

## Corpus so far (after batch 036)

720 articles, 552 in scope, 636 studies, 1353 claims, 2141 evidence
items. Thirteen open review flags.

---

# Batch 037 (JEAB articles 721-740, volumes 31-36, 1979-1981)

`batch_037_jeab_v1.3.jsonl`. 19 empirical, 1 theoretical (727 Nevin
and Baum VI feedback function). 19 studies, 27 claims, 35 evidence
items; 28 subject-level (22 with g), 7 group-level (2 with stat). One
gap (734 infant count). No schema change, no new flags.

Observations:

- Rec 722 (autoshaping as a psychophysical paradigm) is recorded as
  `scope="validation"` (A3): a methods demonstration with organism
  data, like recs 352 and 417.
- Rec 734 (3-month-old infants, conjugate reinforcement) has the
  youngest participants in the corpus; only the Exp 1 Subjects line
  (5 infants) survived OCR, and the F df imply more.
- Rec 721 (40 pigeons in trace-interval groups) reports acquisition
  percentages by group in text; recorded as a group-level parametric
  claim with the percentages in `magnitude`.
- The 1979-1981 headers sometimes lack "JOURNAL OF THE EXPERIMENTAL
  ANALYSIS OF BEHAVIOR" as a clean string (OCR variants such as
  "ANALY'SIS"); absx.py's header find missed 721 and 722, and their
  abstracts were pulled by anchoring on "Key words" instead.

## Corpus so far (after batch 037)

740 articles, 571 in scope, 655 studies, 1380 claims, 2176 evidence
items. Thirteen open review flags.

---

# Batch 038 (JEAB articles 741-760, volumes 26-30, 1976-1978)

`batch_038_jeab_v1.3.jsonl`. 18 empirical, 2 theoretical (741 Rachlin
molar theory; 749 Davison and Tustin derivation). 18 studies, 24
claims, 34 evidence items; 25 subject-level (22 with g), 9 group-level
(3 with stat). Two gaps (753 rats per group; 756 bird count inferred
from df). No schema change, no new flags.

Observations:

- Rec 753 (Atnip, five rat groups) is the first record with no
  `n_enrolled`: the OCR lost the Subjects section entirely, so the
  domain carries species and setting only and a gap records the
  missing count. The validator accepts this (n fields are optional).
- Recs 742 (Macaca fascicularis) and 745 (Saimiri sciureus) add and
  repeat primate species.
- Rec 760 (Shimp, 18 pigeons) reports exact group means by retention
  interval in the abstract; recorded as a group parametric claim with
  the numbers in `magnitude`.
- The 1976-1978 OCR now regularly garbles the Subjects sentence (e.g.,
  "Subjects Condition Bird Per cent"); counts come from the abstract's
  first sentence when the Subjects line fails.

## Corpus so far (after batch 038)

760 articles, 589 in scope, 673 studies, 1404 claims, 2210 evidence
items. Thirteen open review flags.

# Batch 039 (JEAB articles 761-780, volumes 24-26, 1975-1976)

20 records, 19 in scope, 19 studies, 23 claims, 29 evidence items, 0
review flags.

Observations:
- Rec 774 (Skinner, "The shaping of phylogenic behavior") is
  theoretical under A2.
- Rec 772 (Hume and Irwin, signal detection) combines rats and pigeons
  across four experiments; recorded as one two-species study with the
  per-experiment split in `attrition_note`.
- Three OCR papers (767, 771, 773) report group designs whose group
  sizes are not recoverable from the scanned Method; gaps recorded and
  `n_enrolled` set to the recoverable subset (or left null for 773).
- Rec 766 (Exp I) gives a countable first-trial result (7 of 8 pecked),
  recorded as g(7,8) alongside the group figure evidence.
- Rec 776 adds Saimiri sciureus on VI shock presentation; the
  necessity of post-shock timeout is recorded as a parametric claim
  over timeout duration rather than a necessity claim, since the paper
  varies duration rather than removing timeout in isolation.

## Corpus so far (after batch 039)

780 articles, 608 in scope, 692 studies, 1427 claims, 2239 evidence
items. Thirteen open review flags.

# Batch 040 (JEAB articles 781-800, volumes 18-23, 1972-1975)

20 records, 19 in scope, 19 studies, 24 claims, 34 evidence items, 0
review flags.

Observations:
- Rec 798 is a book review (Blough on Stebbins' Animal Psychophysics);
  recorded as `review` with no study.
- Rec 781 (Karpicke and Hearst) is the first record with a large
  enrolled-vs-analyzed gap driven by design (61 started, 31 finished;
  birds dropped once they exceeded ~40 errors to fill errorless
  groups). `n_analyzed` follows the completing subset; the abstract's
  "most errorless birds" is recorded with a gap for the exact count.
- Rec 789 (Bilbrey and Winokur) reports six experiments in groups of
  three with the same conclusion; the necessity claim carries per-group
  g counts (0/3 random control, 3/3 paired, 1/3 VT 15-s). Total n is
  a gap because only three Subjects sentences survive OCR.
- Rec 792 (Jenkins and Moore) uses ten students as judges of response
  form; they are recorded in `attrition_note`, not as subjects.
- `ev()` has no `note` kwarg; qualifying text on an evidence item goes
  in `magnitude` (used in 781, 783, 785, 792).

## Corpus so far (after batch 040)

800 articles, 627 in scope, 711 studies, 1451 claims, 2273 evidence
items. Thirteen open review flags.

# Batch 041 (JEAB articles 801-820, volumes 12-18, 1969-1972)

20 records, 19 in scope, 19 studies, 22 claims, 35 evidence items, 0
review flags.

Observations:
- Rec 818 (Schoenfeld on Kantor) is an appreciation essay; recorded as
  `review` with no study.
- Rec 807 (Moody, Stebbins, Iglauer) uses one Macaca fascicularis and
  one Macaca nemestrina; recorded as a semicolon species list under the
  two-species convention, with one subject per species.
- Rec 814 (Sidman, delayed matching in neurological patients) presents
  data from seven patients without stating the number tested;
  `n_enrolled` is null with a gap and `n_analyzed=7`.
- Rec 809 (Touchette) is the first `translational-clinical` human study
  in the pre-1975 range (severely retarded adolescents, token
  reinforcement).
- Rec 817 records a 2-of-3 result directly as g(2,3) with
  supports="mixed".
- The 1969-1972 OCR keeps most Subjects sentences intact; abstract
  counts and the Method sentence agreed in every case checked.

## Corpus so far (after batch 041)

820 articles, 646 in scope, 730 studies, 1473 claims, 2308 evidence
items. Thirteen open review flags.

# Batch 042 (JEAB articles 821-840, volumes 9-12, 1966-1969)

20 records, 18 in scope, 18 studies, 22 claims, 32 evidence items, 0
review flags.

Observations:
- Rec 839 (Skinner, "What is the Experimental Analysis of Behavior?")
  is theoretical; rec 830 (Revusky's Rn statistic) is `methods` with
  illustrative examples only, so A2 applies and no study is recorded.
- Rec 827 (Catania and Reynolds, six experiments) is recorded as one
  study with three claims split by experiment group; the distinct
  subject count across experiments is a gap because later experiments
  reuse "four of the six" birds and add new groups of four.
- Rec 824 (Yarczower, Gollub, Dickson) has a garbled Subjects section;
  both n fields and strain are null with a gap. This is the first
  in-scope record with no recoverable count at all.
- Rec 832 (Hoffman, Selekman, Fleshler) is a five-year retention
  retest on four surviving birds; `n_enrolled=4` with the original six
  noted in `attrition_note`.
- Rec 835 (Herrnstein and Hineline) reports 15 acquisition curves from
  16 of 18 animals; `n_analyzed=16` with the g(15,16) count on the
  acquisition evidence.

## Corpus so far (after batch 042)

840 articles, 664 in scope, 748 studies, 1495 claims, 2340 evidence
items. Thirteen open review flags.

# Batch 043 (JEAB articles 841-860, volumes 4-9, 1961-1966)

20 records, 18 in scope, 18 studies, 22 claims, 29 evidence items, 0
review flags.

Observations:
- Rec 853 (Kelleher and Gollub review) is `review`; rec 856 (Skinner's
  "synthetic social relations" demonstrations) is `commentary`: it
  describes apparatus and a demonstration with no systematic data.
- Rec 859 (Lane, chicken vocalizing) adds Gallus gallus domesticus.
  The results are selected cumulative records from a dissertation, so
  the claim carries no g count and a gap notes the partial coverage.
- Rec 857 (Thomas and Mitchell) is a 100-participant human
  generalization study with group gradients only; recorded as
  `group-frequentist` inference with `preparation="laboratory"`.
- Rec 851 (Catania) pairs an absence claim (single VI insensitive to
  duration) with a parametric claim (concurrent VI proportional),
  following the C1/E4 pattern of one item per contrast.
- Rec 855 (Jenkins and Harrison) reports "some degree" of inhibitory
  control with broad, shallow gradients; recorded as supports="marginal".
- The 1961-1962 texts (volumes 4-5) lack abstracts entirely; the
  header-anchored fallback in absx.py returns the introduction, and
  counts come from Method sentences.

## Corpus so far (after batch 043)

860 articles, 682 in scope, 766 studies, 1517 claims, 2369 evidence
items. Thirteen open review flags.

# Batch 044 (JEAB articles 861-880, volumes 1-4, 1958-1961)

20 records, 15 in scope, 15 studies, 19 claims, 23 evidence items, 0
review flags.

Observations:
- Volumes 1-4 have no abstracts. Extraction used the opening
  paragraph, the RESULTS opening, and the SUMMARY section (present in
  most of these papers); the SUMMARY is cited as provenance where the
  quantitative statement lives there.
- Four apparatus/method notes (863, 864, 866, 869) are `methods` with
  no study under A2; rec 880 (Sidman on avoidance bursts) is
  `commentary` (incidental records, no tested claim).
- New species: Octopus vulgaris (872) and Pan troglodytes (871, 879).
  Rec 879 is a single-subject study (n=1) with a percentage magnitude.
- Rec 875 (Findley) has no recoverable subject count anywhere in the
  OCR text; both n fields are null with a gap.
- Rec 874 (Cumming and Schoenfeld) is a survey of cumulative records
  over ~2300 hours with no summarizing result sentence; recorded as
  a descriptive claim with a gap.
- Rec 873 (Bindra and Spinner) is the earliest record using group
  statistics ("statistically significant" on Table 1 means);
  inference recorded as `group-frequentist` without test values, since
  none are printed in prose.

## Corpus so far (after batch 044)

880 articles, 697 in scope, 781 studies, 1536 claims, 2392 evidence
items. Thirteen open review flags.

# Batch 045 (JEAB articles 881-888, volume 1, 1958)

8 records, 7 in scope, 7 studies, 7 claims, 9 evidence items, 0 review
flags. This batch closes the JEAB full-text tier.

Observations:
- Rec 883 (Blough's threshold method) is `methods` under A2.
- Rec 887 (Brady et al., "executive monkey") mixes four yoked pairs
  with five unpaired restraint controls; `n_unit` stays
  "participants" with the pairing in `attrition_note`, since the
  "pairs" unit would drop the controls.
- Rec 881 (Dinsmoor and Winograd) never states a subject count
  ("some two thousand rat-hours"); gap recorded.
- Rec 886 (Bijou) reports per-child extinction rates in prose; these
  are carried in `magnitude`.

## JEAB full-text tier complete (after batch 045)

888 articles, 704 in scope, 788 studies, 1543 claims, 2401 evidence
items. Thirteen open review flags. Years 1958-2026.

Article kinds: empirical 649, commentary 55, theoretical 53, review 50,
empirical+model 42, methods 33, tutorial 4, bibliometric 2.

Claim types: existence 487, ordinal 380, parametric 203, absence 154,
invariance 70, descriptive 68, model-comparison 58, dynamic 55,
history 35, equivalence 21, necessity 12.

Species (studies): Columba livia 290, Homo sapiens 226, Rattus
norvegicus 198, Macaca mulatta 16, simulated agents 8, Mus musculus 8,
Canis familiaris 5, two-species rat/pigeon 5, then single digits for
Gallus, Pan, Saimiri, Equus, and others.

Note on the corpus count: the "1,689 full texts" figure used earlier
is the full-text total across journals (JEAB 888, BP 618, JEP:ALC 182,
plus one JEAB entry stored under the journal's full name). The
remaining full-text tiers are BP and JEP:ALC; after those, the
abstract-only tiers (JEAB verified_abstract 2,520; BP stored_abstract
4,048; JEP:ALC stored_abstract 1,065; smaller verified/stored sets)
and title-only entries (JEAB 491, BP 669, JEP:ALC 555).

# Batch 046 (Behavioural Processes full text 1-20, 2023-2026)

First batch of the BP full-text tier (618 articles, 1976-2026, most
2010-2019). Files are `batch_0NN_bp_v1.4.jsonl`; records carry a
`journal` field ("BP"), and `n` restarts at 1 as the BP recency index.
`mkbatch.py` takes `JOURNAL=BP` (default JEAB). The corpus totals loop
now globs `batch_0*_v1.3.jsonl`.

20 records, 19 in scope, 19 studies, 34 claims, 74 evidence items, 0
review flags.

Observations:
- Modern BP texts carry statistics in prose, so evidence items return
  to the batch 1-18 density (about 4 per study). A new helper
  (`stx.py` in the scratchpad) prints subject sentences and stat
  sentences per article.
- Three simulation papers (3, 4, 7) take D2; rec 4 uses artificial
  neural networks as the species value, rec 3 ETBD artificial
  organisms with n inferred from ANOVA df.
- Rec 9 lists three primate species (rhesus; Bornean and Sumatran
  orangutans) as a semicolon list.
- Counts inferred from degrees of freedom (recs 3, 8, 13, 16) are
  placed in `n_analyzed` with the inference stated in `attrition_note`
  and a gap for the unstated enrolled count. This is a new convention:
  df-derived n is a derivation, not a guess, but the record says so.
- Rec 2 reports N=211 in the abstract and df=270 in a t-test; both
  kept, with a gap.
- Rec 1 is an SSRN preprint; noted in `notes`.
- Sentence splitting truncates some F values at decimal points (rec
  10, Exp 2); recorded as gaps rather than reconstructed.

## Corpus so far (after batch 046)

908 articles (888 JEAB + 20 BP), 723 in scope, 807 studies, 1577
claims, 2475 evidence items. Thirteen open review flags.

# Batch 047 (Behavioural Processes full text 21-40, 2021-2022)

20 records, 11 in scope, 11 studies, 19 claims, 39 evidence items, 0
review flags.

Observations:
- Nine of twenty are out of scope (six reviews, one tutorial, two
  theoretical), a higher proportion than any JEAB batch; the 2021-2022
  BP volumes include special issues of reviews.
- Rec 31 (monarch butterflies) adds Danaus plexippus and a
  field-derived mating-trial design; the unit is the individual
  (242 butterflies over 69 trials) with the filmed-trial subset in
  `attrition_note`.
- Rec 27 (antibiotics in selected mouse lines) analyzes with the
  selection line as the unit (df 1,6) although 99 mice were run; g
  counts are omitted and the note says why. This is the "g counts
  something other than subjects" issue again, now with n_unit still
  "participants" because the line is not one of the allowed values.
- Rec 21 (n-player cooperation game) is theoretical with numerical
  computation; the note repeats the open "model" record-type issue.
- Rec 29 (dogs) has 12 enrolled and 5 analyzed; a pooled binomial
  test over 30 probe trials is recorded with n_points=30.
- Rec 33 (pigeon resurgence over six iterations) uses Kendall's trend
  statistic on per-subject data; recorded as `per-subject-test`.

## Corpus so far (after batch 047)

928 articles (888 JEAB + 40 BP), 734 in scope, 818 studies, 1596
claims, 2514 evidence items. Thirteen open review flags.

# Batch 048 (Behavioural Processes full text 41-60, 2019-2021)

20 records, 17 in scope, 17 studies, 29 claims, 62 evidence items, 0
review flags.

Observations:
- New species: Anolis carolinensis (41), Canis lupus signatus (43,
  captive wolves, preparation "field"), Octodon degus (56), Microtus
  ochrogaster (57).
- Rec 41 is largely a comparative re-presentation of the authors'
  earlier lizard experiments; recorded as empirical with the group Ns
  as stated and a note.
- Rec 57 (prairie voles) reports chi-square statistics in a format
  ("X= 598.") that the sentence splitter truncates; the statistics and
  the pup count are gaps.
- Rec 54 (human resurgence) gives per-participant counts (18/18,
  17/18, 14/18) alongside ANOVAs; the existence claim uses g(71,72)
  from the counts and the ordinal claim uses the F tests.
- Rec 58 (Markov formulation of behavior systems) fits published rat
  data only; theoretical under A2, noted as a "model" candidate.
- BP human studies continue to dominate `preparation="survey"` and
  `laboratory` values; `translational-clinical` used for the
  treatment-seeking smokers (55).

## Corpus so far (after batch 048)

948 articles (888 JEAB + 60 BP), 751 in scope, 835 studies, 1625
claims, 2576 evidence items. Thirteen open review flags.

# Batch 049 (Behavioural Processes full text 61-80, 2019)

20 records, 7 in scope, 7 studies, 11 claims, 25 evidence items, 0
review flags.

Observations:
- Thirteen of twenty are out of scope: this run covers the Timberlake
  memorial issue (behavior systems theory papers) and a birdsong
  special issue with several reviews.
- New species: Pan paniscus (66), Zonotrichia leucophrys nuttalli
  (78), Melopsittacus undulatus (79), Taeniopygia guttata (80).
- Rec 80 (zebra finch ZENK) has a neural dependent variable; recorded
  as empirical with response="ZENK expression". The schema's
  `response` field is being used for the measured DV when no operant
  response exists; this is the same accommodation as for rec 887
  (ulcers) and the lizard monoamines (41).
- Rec 80 reports a d15 rhythmic-vs-arrhythmic contrast at p=0.020
  against a corrected alpha of 0.0167; recorded as supports="marginal"
  with the alpha in the note (C1 applies to the corrected alpha).
- Rec 66 (bonobos) combines a group-level Wilcoxon on first choices
  with a 6-of-7 subject count; both recorded.

## Corpus so far (after batch 049)

968 articles (888 JEAB + 80 BP), 758 in scope, 842 studies, 1636
claims, 2601 evidence items. Thirteen open review flags.

# Batch 050 (Behavioural Processes full text 81-100, 2019)

20 records, 5 in scope, 5 studies, 7 claims, 16 evidence items, 0
review flags.

Observations:
- Fifteen of twenty are out of scope: the 2019 "selection" special
  issue (recs 88-98) is entirely theoretical/philosophical.
- Rec 82 is the first BP record under A3 (conceptual methods paper
  with organism data; `methods` kind, scope "validation").
- Rec 81 is a review that presents the authors' unpublished
  second-tutor data with t-tests; recorded as empirical with a note.
  The line between "review with new data" and "empirical" is decided
  by whether tested claims on new data appear; this is consistent with
  rec 41 in batch 048.
- Rec 100 (mice, running-based food avoidance) exposed a splitter bug:
  "F (1, 14) = 26. Post hoc" was treated as a sentence end. stx.py now
  refuses to split after "= <digits>". Rec 100's values were re-pulled
  and corrected, as were rec 10 (batch 046) and rec 57 (batch 048);
  rec 57's "X =" values turned out to be model estimates with SEs,
  not chi-squares, and are now recorded as such.

## Corpus so far (after batch 050)

988 articles (888 JEAB + 100 BP), 763 in scope, 847 studies, 1643
claims, 2620 evidence items (after the rec 10/57 corrections). Thirteen open review flags.

# Batch 051 (Behavioural Processes full text 101-120, 2018-2019)

20 records, 18 in scope, 18 studies, 29 claims, 75 evidence items, 0
review flags. The corpus passes 1,000 articles.

Observations:
- Rec 110 (vigilance scans in fowl and flamingos) is a two-species
  field/aviary study analyzed at the group level; species recorded as
  a semicolon list, individual counts a gap.
- Rec 114 is the first BP record with a Bayes factor
  (`group-bayesian` inference alongside frequentist tests).
- Rec 118 reports linear-mixed-model estimates with CIs rather than
  test statistics; recorded as `st("estimate", value, p, ci)`.
- Rec 102 (Zentall) discusses the authors' own lever-vs-light rat
  experiment without a Method section; classified as `review`.
- Several BP human studies report exclusions at multiple stages
  (103, 115, 116, 117); `n_enrolled` is the recruited count and
  `n_analyzed` the final analysis count, with the stages in
  `attrition_note`.

## Corpus so far (after batch 051)

1008 articles (888 JEAB + 120 BP), 781 in scope, 865 studies, 1672
claims, 2695 evidence items. Thirteen open review flags.

# Batch 052 (Behavioural Processes full text 121-140, 2018)

20 records, 15 in scope, 15 studies, 24 claims, 59 evidence items, 0
review flags.

Observations:
- New species: Mantis religiosa and Stagmomantis limbata (127, as a
  two-species list), Papilio polytes (135), Danio rerio (138). Rec 121
  is a dog-owner questionnaire (preparation "survey" with a
  non-human species; the schema allows this combination).
- Rec 130 uses `n_unit="pairs"` (three subject-partner pairs) with
  the unrestrained rat as the responding subject.
- Recs 127 and 138 report results mainly in tables and figures with
  few statistics in prose; claims carry source="table"/"figure" and
  gaps for the values.
- Rec 131 (nine-month follow-up) records the durability result as a
  `history` claim, the second use of that type in the BP tier.
- Rec 129 (adaptive instruction algorithms) is `methods` without a
  study: the summary results are illustrative, not an analyzable
  design.

## Corpus so far (after batch 052)

1028 articles (888 JEAB + 140 BP), 796 in scope, 880 studies, 1696
claims, 2754 evidence items. Thirteen open review flags.

# Batch 053 (Behavioural Processes full text 141-160, 2017-2018)

20 records, 13 in scope, 13 studies, 18 claims, 40 evidence items, 0
review flags.

Observations:
- Seven out of scope: the 2017 behavioral-momentum special issue
  (153-157, 159) plus a model-comparison methods paper (145, A2).
- Rec 141 (horses) is the first `absence` claim in the BP tier whose
  primary evidence is a non-significant Mann-Whitney with no printed
  statistic; the Wilcoxon drop tests carry the values.
- Rec 146 combines dogs and wolves (semicolon list) with df-derived
  analyzed counts (5 per species) below the enrolled 12.
- Rec 160 is a review carrying two new experiments; recorded as
  empirical (same rule as recs 41 and 81). It also reports a JZS Bayes
  factor for a null, recorded in `bf` with `group-bayesian` inference.
- Rec 142 reports most contrasts in Table 2; only P values appear in
  prose, so evidence items carry notes and a gap for the F values.

## Corpus so far (after batch 053)

1048 articles (888 JEAB + 160 BP), 809 in scope, 893 studies, 1714
claims, 2794 evidence items. Thirteen open review flags.

# Batch 054 (Behavioural Processes full text 161-180, 2017)

20 records, 16 in scope, 16 studies, 25 claims, 54 evidence items, 0
review flags.

Observations:
- New species: Neolamprologus pulcher and Telmatochromis temporalis
  (163, cichlids, field plus laboratory), Evarcha culicivora (172,
  jumping spider; 3,300 spiders across three experiments, the largest
  non-human sample so far), Pimephales promelas (174).
- Rec 168 (adjusting-magnitude schedule with model simulation) is
  `empirical+model` with a model-comparison claim on the simulation.
- Rec 177 (occasion setting, "old ideas and new data") is a review
  carrying new rat data; recorded as empirical under the rule used for
  recs 41, 81, and 160.
- Rec 171's stored abstract is a "Highlights" bullet list rather than
  an abstract; the claim is built from the highlights and figures with
  a gap for statistics.
- Rec 164 reports Bayes factors supporting a null group difference
  (BF=0.51); recorded in `bf` on the absence evidence item.

## Corpus so far (after batch 054)

1068 articles (888 JEAB + 180 BP), 825 in scope, 909 studies, 1739
claims, 2848 evidence items. Thirteen open review flags.

# Batch 055 (Behavioural Processes full text 181-200, 2016-2017)

20 records, 18 in scope, 18 studies, 30 claims, 70 evidence items, 0
review flags. BP 1-200 done (a third of the BP tier).

Observations:
- New species: Gasterosteus aculeatus (184), Tursiops truncatus (189,
  two dolphins with per-subject t-tests over sessions), Petroica
  longipes (191, wild robins in the field).
- Rec 186 (COR simulations) is `empirical+model` under D2 with no
  organism data; rec 198 (EP50 re-analysis) is `empirical` with
  `data_origin="secondary"` and no recoverable sample size.
- Rec 187 (rhesus metacognition) prints statistics as "P =." fragments
  that survive neither splitter; integer parts kept with a gap.
- Rec 189 uses `per-subject-test` inference: the paper runs t-tests
  within each of two dolphins across sessions. This is the cleanest
  example so far of the level="subject" plus stat combination.
- Rec 190 reports structural-equation paths; recorded as
  `st("beta", ...)` with model fit in the note.

## Corpus so far (after batch 055)

1088 articles (888 JEAB + 200 BP), 843 in scope, 927 studies, 1769
claims, 2918 evidence items. Thirteen open review flags.

# Batch 056 (Behavioural Processes full text 201-220, 2016)

20 records, 18 in scope, 18 studies, 26 claims, 57 evidence items, 0
review flags.

Observations:
- Three simulation papers (218, 220 as `empirical+model` under D2;
  219 theoretical with archival fits).
- New species: Arvicanthis niloticus (214, with an `absence` claim
  across five outcome measures), Aphelocoma wollweberi and A.
  californica (215, wild field study; chi-square n_points are choice
  counts, not birds).
- Rec 216 (concurrent PR with reinforcer probability) has no Subjects
  sentence in the text the prose scan can find; both n fields null
  with a gap. Recs 202 and 205 use df-derived counts.
- Rec 210 (capuchins) carries an `equivalence` claim supported by a
  null F with eta2p=.02 alongside within-subject improvement t-tests.

## Corpus so far (after batch 056)

1108 articles (888 JEAB + 220 BP), 861 in scope, 945 studies, 1795
claims, 2975 evidence items. Thirteen open review flags.

# Batch 057 (Behavioural Processes full text 221-240, 2016)

20 records, 15 in scope, 15 studies, 22 claims, 53 evidence items, 0
review flags. Evidence items pass 3,000.

Observations:
- New species: Allobates femoralis (225, field detour task),
  Trichosurus vulpecula (226). Two records pair pigeons with humans in
  one study (236, 240) as a semicolon species list because the same
  task is run on both.
- Recs 228, 236, 237 lack a usable Subjects sentence in the prose
  scan (counts appear only as scattered "n = 8" fragments or in
  tables); n fields null with gaps. The prose scan misses Method
  sections that BP formats as numbered subsections ("2.1.1
  Subjects") followed by a sentence without a count word.
- Rec 234 is an `absence` record for a brief human resurgence
  procedure: target increases do not exceed inactive-response
  increases; no statistics in prose, so source="figure".
- Rec 232 (four humans) and rec 233 (three pigeons) use
  `per-subject-test` alongside visual inference.

## Corpus so far (after batch 057)

1128 articles (888 JEAB + 240 BP), 876 in scope, 960 studies, 1817
claims, 3028 evidence items. Thirteen open review flags.

# Batch 058 (Behavioural Processes full text 241-260, 2015-2016)

20 records, 20 in scope, 20 studies, 23 claims, 56 evidence items, 0
review flags. First batch since 001 with every record in scope.

Observations:
- Rec 259 (evolutionary robotics) is `empirical+model` under D2 with
  a truncated stored abstract and no prose statistics.
- Rec 243 (budgerigar vocalizations) computes tests over pooled calls
  (chi-square = 1308); g omitted and the pooling stated in notes, as
  with the mouse-line analyses in batches 047 and 053.
- Rec 249 (stay/switch equations) is `empirical+model` with an
  `equivalence` claim on variance accounted for between two
  descriptive equations.
- Four records (242, 250, 255, and the human sample in 257) lack a
  recoverable count or statistic in prose; gaps recorded. BP texts
  from 2015-2016 print "P < 0.001" thresholds without F values more
  often than later volumes.
- Rec 241 records an `equivalence` claim whose supporting evidence
  includes a significant interaction in the opposite direction from
  the hypothesis (commodities discounted less), following the
  abstract's framing.

## Corpus so far (after batch 058)

1148 articles (888 JEAB + 260 BP), 896 in scope, 980 studies, 1840
claims, 3084 evidence items. Thirteen open review flags.

# Batch 059 (Behavioural Processes full text 261-280, 2015)

20 records, 12 in scope, 12 studies, 17 claims, 37 evidence items, 0
review flags.

Observations:
- Eight out of scope: the SQAB 2014 philosophy papers (268-270), two
  Zentall-tribute reviews (276-278), a MeHg hypothesis review (264),
  and Baum's induction model (266, A2).
- Recs 263 and 265 are simulation-only `empirical+model` records (D2);
  rec 265 makes predictions without data, recorded as a
  `model-comparison` claim on predicted parameters.
- Rec 267 re-analyzes three archival human datasets
  (`data_origin="secondary"`), the first secondary human record in the
  BP tier.
- Rec 261: the abstract says AUC was higher for those with more
  partners; the Results report the opposite direction. Recorded from
  Results with a note; this is a candidate for a `disagreements`
  entry if the schema is revised to hold abstract-vs-results
  conflicts.
- New species: Vicugna vicugna (274, field). Rec 280 (chimpanzees)
  uses Fisher's exact counts as g(0,19) for the absence claim.

## Corpus so far (after batch 059)

1168 articles (888 JEAB + 280 BP), 908 in scope, 992 studies, 1857
claims, 3121 evidence items. Thirteen open review flags.

# Batch 060 (Behavioural Processes full text 281-300, 2014-2015)

20 records, 16 in scope, 16 studies, 19 claims, 55 evidence items, 0
review flags. Studies pass 1,000; BP 1-300 done.

Observations:
- New species: Corvus corone corone (287), Sapajus sp. (295,
  semi-free field population). Rec 297 pairs dogs and humans in one
  design (semicolon list; 149 subjects).
- Rec 286 (dog "guilty look") is a pure `absence` record with three
  null chi-square tests, following C1.
- Rec 289 (four chimpanzees) uses per-chimpanzee binomial tests and
  g(4,4) counts; rec 290 (eight rats) is visual with a 7-of-8 count.
- Rec 299 prints a probability-discounting F of 2.34 with p=0.023
  (inconsistent with the df); recorded "as printed" in the note
  rather than corrected.
- Rec 285 (sunk-cost review with a summarized human study) is
  classified `review` because no Method is recoverable, unlike recs
  41/81/160/177 where the new data had tests.

## Corpus so far (after batch 060)

1188 articles (888 JEAB + 300 BP), 924 in scope, 1008 studies, 1876
claims, 3176 evidence items. Thirteen open review flags.

# Batch 061 (Behavioural Processes full text 301-320, 2014)

20 records, 16 in scope, 16 studies, 21 claims, 46 evidence items, 0
review flags.

Observations:
- Rec 307 (white-throated sparrows) analyzes 517 songs as the unit
  with an unknown number of birds; n fields null, unit stated in
  `attrition_note`. Rec 302 (two crows) and rec 309 (four pigeons)
  are per-subject records.
- Rec 318 (fMRI in gamblers) has a neural DV; recorded like recs 80
  and 41 with `response="BOLD activation"`.
- Rec 320 (hens) reports demand parameters under three normalization
  methods; the claim keeps the Hursh 1988 parameters and one
  exponential-model Q0 value, leaving the other normalizations to the
  tables.
- Three records (303, 306, 309) carry gaps because GLMM coefficients
  or resistance-test outcomes are printed only as p thresholds or
  figures.

## Corpus so far (after batch 061)

1208 articles (888 JEAB + 320 BP), 940 in scope, 1024 studies, 1897
claims, 3222 evidence items. Thirteen open review flags.

# Batch 062 (Behavioural Processes full text 321-340, 2014)

20 records, 17 in scope, 17 studies, 21 claims, 51 evidence items, 0
review flags.

Observations:
- Corvid-heavy batch: Corvus corax (323, 331, 334), C. corone (323),
  C. moneduloides and C. monedula (334), plus Aphelocoma californica
  (330) and Troglodytes troglodytes (333, field playback). Rec 334
  carries a three-species semicolon list.
- New species: Bombina orientalis (332), Troglodytes troglodytes.
- Rec 335 is a single-pigeon study (n=1) with an `invariance` claim
  from a KS test on gene-value distributions.
- Rec 326 records a second `absence` claim (no renewal of RIF) with a
  Bayes factor mentioned in the note; the value is not printed in
  prose.
- Three corvid records (323, 331, 334) lack bird counts in the prose
  scan; gaps recorded.

## Corpus so far (after batch 062)

1228 articles (888 JEAB + 340 BP), 957 in scope, 1041 studies, 1918
claims, 3273 evidence items. Thirteen open review flags.

# Batch 063 (Behavioural Processes full text 341-360, 2013-2014)

20 records, 17 in scope, 17 studies, 22 claims, 52 evidence items, 0
review flags.

Observations:
- Two A3 methods records with validation studies (353, escape-from-
  fear recording system; 360, timeout-from-force reinforcer), both
  `scope="validation"`.
- Rec 348 (striatal beat frequency model) is D2 simulation only.
- Rec 349 records a fluoxetine `absence` claim alongside subset
  effects (5 of 15 rats) in a second claim; the subset counts are in
  `attrition_note`.
- Rec 356 (six pigeon experiments) has per-experiment counts only
  partly in prose; totals a gap.
- Rec 355 records `equivalence` from formal equivalence tests (the
  paper's stated method) rather than from null significance tests.

## Corpus so far (after batch 063)

1248 articles (888 JEAB + 360 BP), 974 in scope, 1058 studies, 1940
claims, 3325 evidence items. Thirteen open review flags.

# Batch 064 (Behavioural Processes full text 361-380, 2013)

20 records, 15 in scope, 15 studies, 22 claims, 46 evidence items, 0
review flags.

Observations:
- Three simulation records (361 with organism data plus a model, 363
  and 368 pure simulation). Rec 361 is the first Drosophila record
  and carries a `model-comparison` claim whose evidence is a null
  difference between simulation and data.
- Rec 377 (a single observed birth in wild snub-nosed monkeys) is
  `commentary`: a case report with no design.
- New species: Drosophila melanogaster, Cavia porcellus (378),
  Iberolacerta cyreni (379). Rec 372 (feral horses) is a field
  removal experiment with two bands as the unit and no statistics.
- Rec 362 (four participants with intellectual disability) is
  `translational-clinical` with per-participant visual analysis.
- Five records lack recoverable subject counts (361, 371, 372 field
  or genotype-level reporting; 371 group sizes; 372 bands).

## Corpus so far (after batch 064)

1268 articles (888 JEAB + 380 BP), 989 in scope, 1073 studies, 1962
claims, 3371 evidence items. Thirteen open review flags.

# Batch 065 (Behavioural Processes full text 381-400, 2012-2013)

20 articles, 17 in scope, 17 studies, 19 claims, 56 evidence items, 0
new flags.

Observations:

- Three out of scope: 385 (review of episodic and future memory in
  rats), 390 (editorial for the "Functional relationships" issue),
  391 (Wright's research-program overview).
- Rec 386 (rhesus priming) is an `absence` claim under C1: seven
  experiments give null priming while matching probes show
  recognition of the same images.
- Rec 387 (hippocampal lesions, 3 monkeys) is an `absence` claim
  supported only by per-monkey serial position functions (visual).
- Rec 394 pairs pigeons and humans in one study (semicolon species
  list); the pigeon search-slope F values are per bird and carry
  `g=2/2`.
- Rec 398 spans rats and pigeons; Exps 1-2 counts are not in prose
  (df-derived) and are recorded as a gap. Rec 399 (MTurk, n=904) puts
  the DD-PD correlation in a table only; gap recorded.
- Rec 383 is three online surveys pooled (n=1389) under
  `preparation="survey"`; 397 is a virtual-reality CPP/CPA study in
  undergraduates.

## Corpus so far (after batch 065)

1288 articles (888 JEAB + 400 BP), 1006 in scope, 1090 studies, 1981
claims, 3427 evidence items. Thirteen open review flags.

# Batch 066 (Behavioural Processes full text 401-420, 2012)

20 articles, 14 in scope, 14 studies, 15 claims, 54 evidence items, 0
new flags. Half of this batch is the 2012 extinction special issue.

Observations:

- Six out of scope: reviews 411 (nicotine stimulus; mentions
  unpublished data without a method), 412, 413; commentary 415;
  theoretical 416 (Nevin, momentum equations fitted to archival
  multiple-schedule data, A2) and 417.
- Rec 414 (DBERM extinction model) is `methods` under A3: the model
  is demonstrated on two archival rat datasets (N=12 and N=20), so it
  carries a `validation` study with `data_origin="secondary"` and a
  `model-comparison` claim evidenced from AICc tables.
- Rec 418 (Baum) and 419 (Balci review) both present new experiments
  and are recorded as `empirical` per the review-with-new-data
  convention; 418 is visual-only (per-pigeon medians).
- Rec 405 (three discounting procedures) is an `equivalence` claim.
  Rec 404 is `ordinal` (food preference ranking by Mann-Whitney U).
- Rec 420 has a `parametric` claim (Exp 1) and an `absence` claim
  (Exps 2-3: 8- to 16-fold trial differences with no extinction
  difference). Rec 408 (four rat experiments) and 410 (four mouse
  experiments) lack recoverable totals; gaps recorded.
- New species: Coturnix japonica (402, 45 male quail with 41 female
  partners).

## Corpus so far (after batch 066)

1308 articles (888 JEAB + 420 BP), 1020 in scope, 1104 studies, 1996
claims, 3481 evidence items. Thirteen open review flags.

# Batch 067 (Behavioural Processes full text 421-440, 2011-2012)

20 articles, 15 in scope, 15 studies, 16 claims, 52 evidence items, 0
new flags.

Observations:

- Five out of scope: reviews 421 (Bouton, instrumental relapse) and
  428 (NC crow tool use); commentary 423; theoretical 424 (Gallistel
  rationalist extinction) and 440 (Killeen trace-decay models, A2).
- Two secondary-data records: 438 (Odum reanalyzes her lab's
  published discounting samples across commodities) and 439
  (residual meta-analysis of six pigeon studies, 204/401 data points).
  439's unit is "data points", outside the allowed n_unit set; noted
  rather than forced.
- Rec 426 (free-ranging rhesus on Cayo Santiago) has no individual
  count; trials are the unit and the claim is a `parametric` linear
  indifference fit (slope 9, R2 .996). Rec 431 (six rooks) is an
  `absence` claim at the group level with per-bird binomial evidence
  (`g=1/6`) for the one learner.
- Rec 434 carries an `invariance` claim (session stability) plus an
  `existence` claim (age x domain). Rec 437 is `ordinal` (congruent >
  partially congruent > incongruent histories).
- Five studies lack recoverable counts: 425 (mouse subgroups only),
  426 (field), 433 (df-derived ~120), 438 (prior samples), 439 (data
  points). Rec 435 (14 smokers) has no test statistics in prose;
  gap recorded.

## Corpus so far (after batch 067)

1328 articles (888 JEAB + 440 BP), 1035 in scope, 1119 studies, 2012
claims, 3533 evidence items. Thirteen open review flags.

# Batch 068 (Behavioural Processes full text 441-460, 2011)

20 articles, 15 in scope, 15 studies, 16 claims, 49 evidence items, 0
new flags. Includes the 2011 SQAB special issue.

Observations:

- Five out of scope: commentary 444 (Catania on Berg and McDowell);
  reviews 445 (Zentall gambling; cites unpublished experiments), 446
  (genetics of discounting), 449 (mouse models tutorial); theoretical
  451 (Rachlin altruism).
- Rec 450 (Berg and McDowell simulations of Catania's operant
  reserve) is `empirical+model` under D2 with a simulated domain; the
  unit is 13 experiment sets. Rec 447 (five rats plus an
  arousal-mediated model) is `empirical+model` with a
  `model-comparison` claim evidenced by per-rat fits.
- Rec 442 (consumer panel brands) is `empirical+model` with
  `data_origin="secondary"`; the unit is brands, not households
  (n_unit issue noted again).
- Rec 460 (Chaser, one border collie, 1022 names) is a single-subject
  case with `per-subject-test` inference and `g=1/1`. Rec 448 is an
  `absence` claim (impulsive choice uncorrelated with gambling-like
  preference; the one-sample t is reported with df 15 for 15 rats,
  kept as printed).
- New species: Danio rerio larvae (458, 132 larvae across two
  designs), Vulpes vulpes (459, three selection strains), Saimiri
  sciureus (452; per-monkey table only, gap recorded), Canis
  familiaris (460).

## Corpus so far (after batch 068)

1348 articles (888 JEAB + 460 BP), 1050 in scope, 1134 studies, 2028
claims, 3582 evidence items. Thirteen open review flags.

# Batch 069 (Behavioural Processes full text 461-480, 2010-2011)

20 articles, 19 in scope, 19 studies, 20 claims, 61 evidence items, 0
new flags. Includes the Riley special issue (2010).

Observations:

- One out of scope: 469 (special-issue introduction, commentary).
- Rec 474 (prairie voles) is the first BP record to use the allowed
  `n_unit="pairs"` (42 breeding pairs). Rec 465 (220 infant pigtailed
  macaques) is a normative laboratory database with unequal task
  coverage; kept `primary`.
- Rec 467 spans four corvid species (semicolon list) with a
  regression of a relational index on life-history variables. Rec 479
  (Podlesnik and Shahan momentum review with new data) mixes pigeon
  experiments and three children with autism; recorded as one
  empirical study with a semicolon species list.
- Rec 471 (Blough random-walk fits) is `empirical+model` with
  `data_origin="secondary"`; 463 is an `equivalence` claim (titrating
  vs fixed sequence); 480 has an `invariance` claim (bias unchanged
  with delay) plus a `parametric` discounting claim.
- Four records lack prose statistics and carry gaps: 472 (symmetry
  probes, per-bird DRs), 473 (observing, 4 pigeons), 476 (sexual
  discounting comparisons in a table), 477 (fox call types in tables).
  464's participant counts are df-derived.
- New species: Corvus macrorhynchos (466), Cyanopica cyanus,
  Nucifraga columbiana, Gymnorhinus cyanocephalus, Aphelocoma
  californica (467), Macaca nemestrina (465), Microtus ochrogaster
  (474).

## Corpus so far (after batch 069)

1368 articles (888 JEAB + 480 BP), 1069 in scope, 1153 studies, 2048
claims, 3643 evidence items. Thirteen open review flags.

# Batch 070 (Behavioural Processes full text 481-500, 2010)

20 articles, 17 in scope, 17 studies, 17 claims, 48 evidence items, 0
new flags. Mostly the 2010 SQAB issue (quantitative analyses of
behavior).

Observations:

- Three out of scope: theoretical 487 (Mechner deception), 495
  (McDowell behavioral and neural Darwinism), 496 (tautology of the
  matching law; A2, examples cited from prior work).
- Model-heavy batch: four `empirical+model` records. 483 (starlings,
  Sequential Choice Model) and 484 (pigeons, ATM vs SET*,
  `model-comparison`) fit models to new data; 485 (Hamming distances
  in McDowell's model) is a D2 simulated-agent record; 493 (171
  undergraduates) is a reanalysis with `data_origin="secondary"`.
- Rec 481 (Moore's procedural-variables review) presents the author's
  own four-pigeon replication and is recorded as `empirical`,
  visual-only. Rec 494 (preference pulses) reanalyzes the authors'
  own experiment and is marked secondary.
- Rec 500 (Panzee, one chimpanzee) is a `parametric` claim over the
  number of defined foils with per-condition binomial tests
  (`g=1/1`).
- Three records with df-derived or missing counts: 490 (20 humans
  from t df), 483 (7 of 8 starlings analyzed), 485 (virtual
  organisms). 482 (four-alternative choice) lacks prose statistics;
  gap recorded.
- New species: Sturnus vulgaris (483), Pan troglodytes (500).

## Corpus so far (after batch 070)

1388 articles (888 JEAB + 500 BP), 1086 in scope, 1170 studies, 2065
claims, 3691 evidence items. Thirteen open review flags.

# Batch 071 (Behavioural Processes full text 501-520, 2009-2010)

20 articles, 17 in scope, 17 studies, 18 claims, 50 evidence items, 0
new flags.

Observations:

- Three out of scope, all reviews: 505 (Terrace memoir), 506
  (Metcalfe study-time allocation), 507 (Rovee-Collier infant
  memory).
- Rec 512 (bobwhite neonates) is the first `dynamic` claim in the BP
  tier: gradients shift from inhibitory to excitatory with training,
  evidenced per chick (`g=9/10`, `g=7/7`).
- Rec 509 (pigeon same/different) carries an `invariance` claim (icon
  size) and an `existence` claim (spatial grouping). Rec 517 (five
  rhesus, saccharin) is `parametric` with per-monkey hyperbolic fits.
- Rec 508 (two rhesus) is per-subject throughout; both monkeys tested
  with `g` on each item.
- Counts missing or inferred: 513 (prairie vole juveniles and pairs),
  514 (Experiment 1 pigeons), 519 (hamsters assumed four groups of
  10). 519 also lacks prose statistics; gap recorded.
- New species: Colinus virginianus (512), Mesocricetus auratus (519).

## Corpus so far (after batch 071)

1408 articles (888 JEAB + 520 BP), 1103 in scope, 1187 studies, 2083
claims, 3741 evidence items. Thirteen open review flags.

# Batch 072 (Behavioural Processes full text 521-540, 2009)

20 articles, 18 in scope, 18 studies, 18 claims, 55 evidence items, 0
new flags. Includes the 2009 SQAB issue.

Observations:

- Two out of scope: theoretical 527 (Wolfram's cellular automata) and
  review 539 (Stephens on patch-leaving choices).
- Two `methods` records under A3 with `scope="validation"`: 531
  (Guilhardi and Church, empirical vs theoretical explanations on
  existing rat and human timing data, secondary) and 536 (ARENA
  apparatus validated with five pigeons).
- `empirical+model` records: 523 (four discounting models, 64
  participants, `model-comparison`) and 525 (Baum and Davison local
  choice model on pooled archival pigeon data, secondary; VAF values
  not in prose, gap recorded).
- 524 (responses vs stimuli as time markers) is an `equivalence`
  claim on yoked pairs. Three `absence` claims: 537 (separation delay
  does not affect vole reproduction), 538 (rhesus do not plan for
  future thirst), 540 (three of four chimpanzees unaffected by work
  condition).
- Rec 537 uses `n_unit="pairs"`; exact pair counts are per sex only
  (gap). Rec 528 (three rat experiments) has df-derived counts for
  Exps 2-3. Rec 526 (46 pigeons, Fourier analyses) is visual/per-bird
  with no spectral statistics in prose (gap).

## Corpus so far (after batch 072)

1428 articles (888 JEAB + 540 BP), 1121 in scope, 1205 studies, 2101
claims, 3796 evidence items. Thirteen open review flags.

# Batch 073 (Behavioural Processes full text 541-560, 2008-2009)

20 articles, 20 in scope, 20 studies, 20 claims, 59 evidence items, 0
new flags. All records in scope (first such batch in the BP tier);
most of the 2008 SQAB issue.

Observations:

- Six `empirical+model` records: 548 (two-stage sequence model on
  archival pigeon and rat data, secondary), 551 (McDowell virtual
  organism log survivor plots, D2 simulated), 553 (route-finder
  model sensitivity to initial conditions, D2 simulated), 554
  (neural network plus 16 rats; recorded as the rat study with the
  network evidence attached), and, recorded as `empirical` with
  secondary data, 550 (residual meta-analysis of 20 studies, 886/774
  data points).
- `model-comparison` claims in 548, 550, 551, 552 (stay/switch model
  in six rats, per-rat fits `g=6/6`), and 560 (SET vs LeT, six
  pigeons).
- Rec 543 (45 C3H mice) is a `dynamic` claim over training sessions
  (spread and stop times change, start times do not). Rec 556 is an
  `absence` claim (strict summation fails).
- Counts: 544 (jackdaw adults not counted), 548 and 550 (archival),
  541 (13 of 67 dogs excluded). 545 (erotica discounting) puts the
  task-level tests in a table; gap recorded.
- New species: Corvus monedula (544).

## Corpus so far (after batch 073)

1448 articles (888 JEAB + 560 BP), 1141 in scope, 1225 studies, 2121
claims, 3855 evidence items. Thirteen open review flags.

# Batch 074 (Behavioural Processes full text 561-580, 2006-2008)

20 articles, 18 in scope, 18 studies, 18 claims, 52 evidence items, 0
new flags.

Observations:

- Two out of scope, both theoretical: 562 (fix-and-sample local
  matching model, A2, illustrated on one archival rat) and 571
  (quantitative behavior analysis and human values).
- `empirical+model`: 569 (McDowell virtual organisms show
  undermatching, D2 simulated, with ANOVA on exponents), 573 (SET vs
  LeT vs Packet on 12 rats, `model-comparison`), 576 (rats and
  pigeons plus a binary-counter model; pigeon counts not in prose,
  gap; uses `permutation` inference for resampling tests).
- Rec 564 (mixed VR/VI schedule discrimination) has four human
  subjects reported per subject in a table; visual-only.
- Rec 566 (five commodities, 128 undergraduates) is an `ordinal`
  claim (metabolic ordering) with pairwise statistics only in a
  table.
- Counts inferred from df: 575 (71 of 98 students analyzed), 577
  (10 of 15 pigeons in Exp 1). 572 and 574 (four pigeons; four rats)
  are visual-only with gaps for the sensitivity and indifference
  values.

## Corpus so far (after batch 074)

1468 articles (888 JEAB + 580 BP), 1159 in scope, 1243 studies, 2139
claims, 3907 evidence items. Thirteen open review flags.

# Batch 075 (Behavioural Processes full text 581-600, 2003-2006)

20 articles, 19 in scope, 19 studies, 19 claims, 45 evidence items, 0
new flags. Older PDF-derived texts; more visual-only records than
recent batches.

Observations:

- One out of scope: 592 (Baum, molar and molecular views).
- `empirical+model`: 585 (Catania's operant reserve simulation, D2
  simulated, visual) and 591 (methamphetamine and self-control in
  four pigeons with a matching-plus-discounting equation; parameter
  values not in prose, gap).
- Rec 584 (six students, real vs hypothetical rewards) is an
  `absence` claim under C1 with three Wilcoxon nulls.
- Rec 590 (Reynolds) reanalyzes two earlier samples and is
  `data_origin="secondary"`.
- Six records are visual or table-only with gaps for statistics: 581
  (nine rats, stay/switch fits), 583 (token-loss punishment, four
  pigeons), 587 (object exploration; counts also missing), 594 (four
  pigeons and five rats), 598 (group foraging, 110 students), 599
  (16 adults, three procedures).
- New species: Callithrix penicillata (582), Gromphadorhina
  portentosa (588; `g=10/12` habituated, `g=4/10` person-specific).

## Corpus so far (after batch 075)

1488 articles (888 JEAB + 600 BP), 1178 in scope, 1262 studies, 2158
claims, 3952 evidence items. Thirteen open review flags.

# Batch 076 (Behavioural Processes full text 601-618, 1976-2002)

18 articles (the tier's last, 601-618), 12 in scope, 12 studies, 12
claims, 31 evidence items, 0 new flags. The pre-2003 texts are OCR
scans; subject counts are often df-derived and marked as gaps.

Observations:

- Six out of scope: theoretical 602 (Nevin, measuring momentum on
  archival data, A2), 603 (Staddon, timing dynamics), 611 (Staddon and
  Zhang response selection); reviews 605 (Williams, contingency
  dimensions) and 610 (Mason, stereotypies); commentary 617 (book
  review).
- Rec 607 (Green et al., life-span discounting) is a reanalysis of
  individual data from two prior studies (`data_origin="secondary"`)
  and carries an `invariance` claim: one function fits all age
  groups.
- Rec 606 (Mazur, eight pigeons) and 612 (Killeen and Riggsford, five
  rats) are `parametric` claims from per-subject fits; 614 (blowflies,
  ITI) is `parametric` from group ANOVAs.
- Rec 618's stored text is a thesis-format document rather than the
  journal article; recorded from its results section with a note.
- New species: Amphibolurus muricatus (601), Meriones unguiculatus
  (613), Calliphora vomitoria (614), Gallus gallus domesticus (618).

## Corpus so far (after batch 076)

1506 articles (888 JEAB + 618 BP), 1190 in scope, 1274 studies, 2170
claims, 3983 evidence items. Thirteen open review flags.

## Behavioural Processes full-text tier complete (after batch 076)

618 BP articles (1976-2026), batches 046-076. 486 in scope, 486
studies, 627 claims, 1582 evidence items, 0 review flags raised in
the BP tier (the 13 open flags are all from JEAB batches).

Article kinds: empirical 444, review 66, theoretical 53,
empirical+model 36, commentary 10, methods 8, tutorial 1.

Claim types: existence 477, absence 54, model-comparison 23,
parametric 22, equivalence 14, ordinal 11, dynamic 10, invariance 10,
history 3, descriptive 3.

Species: 82 distinct species strings across 486 studies. Most common:
Rattus norvegicus 127, Homo sapiens 126, Columba livia 73, Mus
musculus 21, Canis familiaris 10, simulated agents 9, Macaca mulatta
9, Pan troglodytes 6, Microtus ochrogaster 5, Taeniopygia guttata 5,
Danio rerio 5. Relative to JEAB, BP has far more human and
non-laboratory species, more field preparations, and more
secondary-data and simulation records.

Recurring BP-specific patterns worth a schema decision before the
abstract-only tiers: (1) reviews that present new experiments are
recorded as `empirical` (rule applied ~10 times); (2) units other than
subjects (brands, data points, pairs, experiment sets) appear in
about a dozen records and the four allowed n_unit values do not cover
them; (3) semicolon species lists were needed in 14 studies.

Next: JEP:ALC full text (182 articles) with `JOURNAL=JEP:ALC`,
numbering restarting at 1.

# Batch 077 (JEP:ALC full text 1-20, 2022-2025)

First JEP: Animal Learning and Cognition batch (`journal: "JEP:ALC"`,
`n` restarts at 1, files `batch_0NN_jepalc_v1.3.jsonl`). 20 articles,
17 in scope, 17 studies, 17 claims, 56 evidence items, 0 new flags.

Observations:

- JEP:ALC papers are long multi-experiment reports (four to six
  experiments each is common). Each is recorded as one study whose
  procedure names the experiments, with three to five evidence items
  spanning them; per-experiment counts are summed where stated and
  otherwise noted as gaps. This is coarser than the JEAB/BP records
  and is the main thing to revisit if the JEP:ALC tier gets human
  review.
- Three reviews out of scope: 4 (Bevins, nicotine interoceptive
  conditioning), 15 (Grau, spinal conditioning), 20 (testing effect).
- Human online samples (Prolific) appear in 3, 10, 11; counts for
  several human experiments are df-derived (6, 8, 14, 18) and marked.
- Rec 14 (GluA1 knockouts) is `empirical+model` with a time-based
  Rescorla-Wagner analysis. Rec 12 (PIT) uses generalized linear
  mixed models; df in the hundreds reflect trial-level models, and no
  subject count is in the prose (gap).
- Rec 5 reports only p values in prose (F values in figures); gap.

## Corpus so far (after batch 077)

1526 articles (888 JEAB + 618 BP + 20 JEP:ALC), 1207 in scope, 1291
studies, 2187 claims, 4039 evidence items. Thirteen open review flags.

# Batch 078 (JEP:ALC full text 21-40, 2019-2022)

20 articles, 19 in scope, 19 studies, 19 claims, 58 evidence items, 0
new flags.

Observations:

- One out of scope: 36 (review of self-control interventions).
- Two `absence` claims: 28 (pigeons switch among four tasks without
  cost) and 33 (no rule-based vs information-integration difference
  in pigeons).
- Bouton-lab habit/renewal papers (25, 27, 30) each run four or five
  32-rat experiments; recorded as one study each with summed counts
  and the key devaluation contrasts. Rec 34 (five rat experiments on
  action-outcome correlation) lacks a restated total; gap.
- Rec 21 (blocking as renewal) reports Cohen's f with 95% CI; kept in
  st(note=). Rec 29 (milkshake bundles) reports an indifference-curve
  slope as the main estimate.
- Counts inferred from df: 35 (tardigrades), 39 (mice), 31 (Exp 2
  humans not stated). 37 (human resurgence) excluded most recruits on
  hunger criteria (57 analyzed of 201 recruited).
- New species: Dactylobiotus dispar (35).

## Corpus so far (after batch 078)

1546 articles (888 JEAB + 618 BP + 40 JEP:ALC), 1226 in scope, 1310
studies, 2206 claims, 4097 evidence items. Thirteen open review flags.

# Batch 079 (JEP:ALC full text 41-60, 2017-2019)

20 articles, 18 in scope, 18 studies, 18 claims, 48 evidence items, 0
new flags.

Observations:

- Two out of scope: 47 (Ratios and effect size; `methods` on simulated
  data sets, A2, no study) and 48 (review of individual differences).
- `empirical+model`: 53 (RL models of risky choice in 24 rats, AIC
  selection; trial-level t with df 135326 kept as printed) and 58
  (Kalafut and Church, compound-stimulus quantification).
- Rec 42 (PREE) is a `parametric` claim over proportion reinforced;
  41 (SHJ tasks in three pigeons) is `ordinal`; 52 (shock as a
  category feature) is an `absence` claim with three nulls.
- Rec 45 spans rhesus and capuchins (semicolon list). New species:
  Lasius niger (46; 71 ants, statistics not in prose, gap).
- Several JEP:ALC papers state key results only in figures or
  truncated sentences: 46, 50, 56, 58 carry statistics gaps; 43, 55,
  60 have df-derived or unstated counts.

## Corpus so far (after batch 079)

1566 articles (888 JEAB + 618 BP + 60 JEP:ALC), 1244 in scope, 1328
studies, 2224 claims, 4145 evidence items. Thirteen open review flags.

# Batch 080 (JEP:ALC full text 61-80, 2015-2016)

20 articles, 18 in scope, 18 studies, 18 claims, 50 evidence items, 0
new flags.

Observations:

- Two reviews out of scope: 67 (delay discounting across species) and
  73 (Zentall, suboptimal choice).
- `empirical+model`: 79 (probability-discounting magnitude effect in
  pigeons; statistics only in figures, gap) and 80 (Harris two-state
  switching model, per-rat BIC, `model-comparison` with `g=18/18`).
- Rec 62 uses Bayes factors alongside chi-square (inference lists
  both `group-frequentist` and `group-bayesian`); 68 reports a BF of
  1.43 on a marginal contrast; 77 uses a Bayes factor favoring the
  null with a power estimate (234 rats).
- Cross-species records: 74 (humans and rhesus) and 75 (humans,
  rhesus, capuchins; individual monkeys split on the Delboeuf
  illusion, `g=2/20`).
- Counts missing or partial: 69 (latent inhibition; groups of 16
  implied), 74 (monkeys). 66 (contextual cueing) and 79 have no prose
  statistics.

## Corpus so far (after batch 080)

1586 articles (888 JEAB + 618 BP + 80 JEP:ALC), 1262 in scope, 1346
studies, 2242 claims, 4195 evidence items. Thirteen open review flags.

# Batch 081 (JEP:ALC full text 81-100, 2014-2015)

20 articles, all in scope, 20 studies, 20 claims, 53 evidence items,
0 new flags.

Observations:

- Rec 95 (Kalafut, Freestone, Church) is `methods` under A3 with a
  rat demonstration and a `descriptive` claim; count not in prose.
- Cross-species records: 88 (two rhesus vs humans, `parametric`
  power-law exponents), 92 (60 rats and 15 humans on DRL), 94
  (humans and 12 rhesus, transitive inference), 98 (two rhesus and
  humans, cashout), 100 (rhesus and capuchins). Human sample sizes
  are missing from the prose scan in 88 and 98 (gaps).
- Rec 84 (13 chicks, face recognition) uses MCMC posteriors; recorded
  with `group-bayesian` inference and a gap for the estimates.
- Six records carry gaps for statistics that live only in figures or
  truncated sentences (82, 85, 86, 87, 89, 91, 93, 96). The JEP:ALC
  tier is producing more such gaps than JEAB or BP because effects
  are often reported as long sentences with MSE and CI that the
  extractor cuts.
- Rec 99 (chimpanzee music preference) count is df-derived (18).

## Corpus so far (after batch 081)

1606 articles (888 JEAB + 618 BP + 100 JEP:ALC), 1282 in scope, 1366
studies, 2262 claims, 4248 evidence items. Thirteen open review flags.

# Batch 082 (JEP:ALC full text 101-120, 2012-2014)

20 articles, 19 in scope, 19 studies, 19 claims, 49 evidence items, 0
new flags.

Observations:

- One out of scope: 101 (obesity as a learning and memory disorder,
  review).
- Rec 109 (genetic-algorithm search with one pigeon) is `methods`
  under A3 with a single-subject validation study (`g=1/1`).
- Rec 107 (suboptimal choice acquisition) is a `dynamic` claim
  (preference reverses across sessions); 112 (tamarin motor planning)
  is `ordinal`; 108 (change detection) is `parametric` over rate of
  change.
- Bouton-lab renewal/resurgence papers (102, 106, 111, 120) again
  report the critical contrasts in long sentences the extractor
  truncates; renewal test statistics are gaps in 102 and 106.
- Counts missing: 105 (later experiments), 108 (humans), 111 (Exp
  4), 114 (Exp 2), 119 (both species). Rec 105 uses a Bayes factor
  (7.41) for the null on global shape.
- New species: Cyanocitta cristata was already present (429); no new
  species this batch.

## Corpus so far (after batch 082)

1626 articles (888 JEAB + 618 BP + 120 JEP:ALC), 1301 in scope, 1385
studies, 2281 claims, 4297 evidence items. Thirteen open review flags.

# Batch 083 (JEP:ALC full text 121-140, 2010-2012)

20 articles, all in scope, 20 studies, 20 claims, 49 evidence items,
0 new flags. Pre-2013 JEP:ALC (then JEP: Animal Behavior Processes)
texts are PDF-derived; several lack recoverable statistics.

Observations:

- Rec 135 (peak-interval with gaps, individual-trial analysis) is
  `empirical+model` (stop vs reset models on trial statistics).
- `parametric` claims: 126 (distracter intensity), 140 (spontaneous
  recovery vs number of CS-alone exposures; seven 16-rat
  experiments).
- Statistics gaps in eight records (125, 130, 131, 136, 139, 140 and
  partial in 121, 134) where results are stated in figures or in
  sentences truncated by the extractor.
- Counts missing: 125 (pigeons), 129 (humans), 135 (df-derived),
  131 (Exp 3). Rec 123 pools three groups (35 rats) for a binomial
  test.

## Corpus so far (after batch 083)

1646 articles (888 JEAB + 618 BP + 140 JEP:ALC), 1321 in scope, 1405
studies, 2301 claims, 4346 evidence items. Thirteen open review flags.

# Batch 084 (JEP:ALC full text 141-160, 2009-2010)

20 articles, all in scope, 20 studies, 20 claims, 48 evidence items,
0 new flags. Thirteen of 20 studies lack an `n_enrolled` value: the
2009-2010 PDF texts frequently put subject counts in sentences the
extractor does not surface, and several papers report only the first
experiment's count.

Observations:

- `empirical+model`: 148 (geometric model of multidimensional
  generalization in pigeons) and 157 (Killeen-style state model of
  conditioning dynamics; count and fits in figures, gap).
- Three human-monkey comparisons from the Smith laboratory (144, 153,
  154) report human samples but not monkey counts in prose; gaps.
- Rec 141 (goldfish octavolateralis) adds Carassius auratus; counts
  not recovered.
- Per-subject binomial patterns: 150 (`g=6/6` numeral:dot; `g=3/4`
  behaviors), 155 (`g=2/4` wholeness bias).
- Counts df-derived: 148, 152, 159, 160. Statistics gaps: 141, 142,
  146, 156 (one contrast), 157.

## Corpus so far (after batch 084)

1666 articles (888 JEAB + 618 BP + 160 JEP:ALC), 1341 in scope, 1425
studies, 2321 claims, 4394 evidence items. Thirteen open review flags.

# Batch 085 (JEP:ALC full text 161-182, 1982-2009)

22 articles (the tier's last, 161-182), 21 in scope, 21 studies, 21
claims, 51 evidence items, 0 new flags. Pre-2009 texts are
PDF-derived.

Observations:

- One out of scope: 179 (Williams commentary on Shimp's model).
- `empirical+model`: 166 (progressive ratio schedules with MPR),
  172 (negative automaintenance dynamics), 178 (Shimp's behaving
  model with 64 humans).
- Rec 173 (rats, VI with linear feedback loop) is an `absence` claim
  (no molar sensitivity); 168 (reinforcer hold) and the earlier 42
  are `parametric`.
- Rec 176 (two chimpanzees, reverse reward with numerals) keeps
  chi-square values as printed with N=2 in the OCR text.
- Counts partly missing in 161, 162, 164, 171, 173, 175; statistics
  gaps in 162, 164, 169, 170, 171, 172, 181.
- Cross-species: 170 (rats and mice), 175 (rats and pigeons).

# Batch 086 (JEAB 889: the stray full text)

One article: Ayllon and Michael (1959), "The psychiatric nurse as a
behavioral engineer", stored in data.json under the journal's full
name rather than "JEAB". Recorded as JEAB n=889 (`journal: "JEAB"`)
so the full-text tier count matches the 1,689 figure. Empirical,
translational-clinical, 19 patients, visual single-case evidence.

## Corpus so far (after batch 086)

1689 articles (889 JEAB + 618 BP + 182 JEP:ALC), 1363 in scope, 1447
studies, 2343 claims, 4448 evidence items. Thirteen open review flags.

## Full-text tiers complete (after batch 086)

All 1,689 full texts are recorded (batches 001-086). No duplicate
article ids.

Article kinds: empirical 1253, review 124, theoretical 106,
empirical+model 89, commentary 66, methods 44, tutorial 5,
bibliometric 2.

Claim types: existence 1120, ordinal 394, parametric 231, absence 212,
model-comparison 83, invariance 80, descriptive 72, dynamic 66,
history 38, equivalence 35, necessity 12.

Species: 100 distinct species strings. Rattus norvegicus 397, Columba
livia 394, Homo sapiens 373, Mus musculus 38, Macaca mulatta 32,
simulated agents 17, Pan troglodytes 16, Canis familiaris 15.

JEP:ALC tier (182 articles, 1982-2025): 172 in scope, 462 evidence
items; empirical 159, empirical+model 11, review 8, methods 3,
commentary 1. Claim types are dominated by `existence` (155 of 172)
because each multi-experiment paper was recorded as one study with
one summary claim. 49 of 172 studies lack `n_enrolled` and 88 gaps
were recorded, mostly for statistics that the sentence extractor
truncates in APA-format results (long sentences with MSE, eta2p, and
CIs). If the JEP:ALC tier is reviewed, the first improvement is a
per-experiment split of the study field, which the JEAB and BP tiers
mostly have.

Remaining corpus: abstract-only tiers (JEAB verified_abstract 2,520;
JEAB stored_abstract 258; BP stored_abstract 4,048; BP
verified_abstract 39; JEP:ALC stored_abstract 1,065; JEP:ALC
verified_abstract 24; one JEAB entry under the full journal name) and
title-only tiers (JEAB 491; BP 669; JEP:ALC 555). Abstract-only
records cannot carry statistics, per-subject evidence, or attrition
notes; the plan is a scripted first pass (kind, species, preparation,
n where stated, one claim from the abstract's conclusion sentence,
evidence source="abstract") with the same validate/queue tooling, so
the human-review layer can flag records where the abstract
under-specifies the study.

# Batches 087-188 (abstract-only and title-only tiers, scripted first pass)

Produced by `absrec.py` (repo), one run per (journal, tier) slice of 100
entries, newest first. File names carry the tier: `_vabs_` (verified
abstract), `_sabs_` (stored abstract), `_title_` (title only). Records
carry `journal` and `tier` fields; evidence `source` is `abstract`.
`record_lib_v1_3.py` was changed to allow that source value and to
write `journal`/`tier` from the manifest (schema_v1_3.md has the note).

| Batches | Journal | Tier | Entries |
|---|---|---|---|
| 087-112 | JEAB | verified_abstract | 2,520 |
| 113-115 | JEAB | stored_abstract | 258 |
| 116 | JEAB (full journal name) | verified_abstract | 1 |
| 117-157 | BP | stored_abstract | 4,048 |
| 158 | BP | verified_abstract | 39 |
| 159-169 | JEP:ALC | stored_abstract | 1,065 |
| 170 | JEP:ALC | verified_abstract | 24 |
| 171-175 | JEAB | title_only | 491 |
| 176-182 | BP | title_only | 669 |
| 183-188 | JEP:ALC | title_only | 555 |

What the script does (and does not do):

- Kind by keyword rules: commentary/erratum/obituary words in the title;
  review words in the abstract or title; tutorial words; `theoretical`
  only when no subjects are named and no empirical markers appear;
  `empirical+model` when subjects are named and the abstract mentions
  fitting, simulation, or parameter estimates; otherwise `empirical`.
- Species from a Latin binomial in parentheses or a list of about 90
  common names (semicolon-joined when several match); generic fallbacks
  ("fish", "birds", "monkeys (species not stated)") only when nothing
  specific matched. 690 abstract records name no subjects and carry a
  `domain` review flag.
- n_enrolled from "<number> <noun>" patterns (1,877 of 7,582 studies);
  preparation from keywords (clinical, survey/online, field,
  hypothetical); design level from between/within phrases, else null.
- One claim per record: the abstract's concluding result sentence(s) as
  printed; type `absence` on null phrasing, `parametric` on
  "as a function of" phrasing, else `existence`. One evidence item
  (`source: abstract`, group level, supports yes/no). A standing gap
  for statistics. No theta values beyond the title's "Effects of X on
  Y" pattern.
- Title-only records have no study and one `article_kind` flag each
  (1,715 flags).

Abstract-tier results: 7,955 records; empirical 7,331, empirical+model
251, review 143, theoretical 134, commentary 88, tutorial 8; 7,582
studies; claim types existence 6,975, parametric 314, absence 293;
1,019 distinct species strings (Rattus norvegicus 1,429; Columba livia
1,398; Homo sapiens 804; not stated 690; Mus musculus 183).

Known weaknesses for review: kind rules cannot see reanalyses or
methods papers; species lists miss taxa without a binomial in the
abstract; the claim statement is a quotation, not a formalization;
multi-experiment abstracts collapse to one claim.

## Corpus complete (after batch 188)

11,359 records, one per entry in evidence/index.json (no duplicates):
1,689 full-text records (batches 001-086, hand-written from sliced
texts), 7,955 abstract-only records and 1,715 title-only records
(batches 087-188, scripted). Totals: 8,945 in scope, 9,029 studies,
9,925 claims, 12,030 evidence items, 2,418 open review flags (13 from
JEAB full texts, 690 species flags on abstracts, 1,715 kind flags on
titles). Review queues: review/queue_001.tsv through queue_188.tsv.

# Schema v1.4 migration (2026-09-20)

Decisions: (1a) reviews with a new experiment stay `empirical`; (1b)
`n_unit` gains `other` with a required `n_unit_label`, applied to 11
records (JEAB 388; BP 27, 439, 442, 450, 485, 550, 551, 553, 569, 585);
(1c) `species` is now a list. All 188 batch files were migrated and
renamed `_v1.4.jsonl`; `record_lib_v1_4.py` replaces the v1.3 library;
`absrec.py` writes v1.4. See schema_v1_4.md. Every batch still passes
validate.py.

# Accuracy check of the scripted abstract records (2026-09-20)

Method: 100 abstract records drawn at random (seed 20260920) were
hand-labeled for article kind, species, subject count, and claim type;
the script was tuned against them and then scored on a fresh 50-record
holdout (seed 777). Hand labels are the extractor's own reading of the
abstract, not an independent reviewer's. `absrec.py` was rerun over all
abstract batches after tuning (title-only batches unchanged).

| Field | Tuning sample (after fixes) | Holdout (50) |
|---|---|---|
| Article kind | 96/100 | 46/50 (92%) |
| Species (all named species, no extras) | 72/90 | 39/48 (81%) |
| Subject count (correct or correctly absent) | 82/90 | 46/48 (96%) |
| Claim type | 79/89 | ~45/48 (94%) |

Residual error sources: species named only by an English common name
outside the script's list (gazelle, harvestman, capybara); extra
species from comparison sentences ("with pigeons ... we tested
starlings"); "humans" mentioned in a non-human study; commentaries
and methods notes without a marker word in the title; `absence` claims
whose null phrasing sits in a sentence the statement heuristic skips.

Data-quality finding: JEAB entry "A Force-Transducing Manipulandum for
use with Dogs" (1965, id 6d4a1b7b) has a stored abstract that belongs
to a different article (pigeon observing responses). The scripted
record inherits the wrong abstract. A scan for title/abstract
mismatches has not been run.

After tuning: 7,955 abstract records; kinds empirical 7,351, empirical+model 155, review 143, theoretical 182, commentary 40, methods 76, tutorial 8; 7,506 studies, 2,008 with a subject count, 670 with no species and a review flag.

# JEP:ALC full-text tier redone with one study per experiment (2026-09-20)

Decision: David asked for one study record per experiment ("redo to one
experiment per entry"). The 182 JEP:ALC full-text records (batches
077-085) had been written with one study per paper; multi-experiment
papers are the norm in this journal, so most of those records collapsed
several experiments into one study with pooled counts.

Method: a scratch splitter located "Experiment N" headings in each full
text and printed the subjects sentence and the statistic sentences for
each segment; where a heading was missed (in-text mentions, unusual
formatting such as "F 1,11 =" or the ⫽ glyph for "="), a positional scan
of the whole text was used. Single-experiment papers, reviews,
commentaries, and one methods paper kept their existing record. The
rewritten records replace the old ones in place (same ids); the review
queues for 077-085 were regenerated.

| Batch | Studies before | Studies after | Evidence before | Evidence after | Studies with a subject count |
|---|---|---|---|---|---|
| 077 | 17 | 46 | 56 | 120 | 10 -> 43 |
| 078 | 19 | 46 | 58 | 150 | 15 -> 44 |
| 079 | 18 | 44 | 48 | 136 | 15 -> 43 |
| 080 | 18 | 53 | 50 | 157 | 16 -> 53 |
| 081 | 20 | 46 | 53 | 154 | 15 -> 42 |
| 082 | 19 | 48 | 49 | 160 | 15 -> 47 |
| 083 | 20 | 47 | 49 | 141 | 15 -> 45 |
| 084 | 20 | 50 | 48 | 138 | 7 -> 48 |
| 085 | 21 | 53 | 51 | 139 | 15 -> 52 |
| Total | 172 | 433 | 462 | 1,295 | 123 -> 417 |

Conventions used in the rewrite:

- Study label starts with the experiment label ("Experiment 2a: ...").
  Experiments that share a design and were analysed together, or whose
  segment the splitter did not find, are combined in one study with a
  combined label ("Experiments 3-4: ...") and a `gaps` entry naming the
  missing statistics.
- Subject counts come from the experiment's own Methods sentence; where
  only degrees of freedom were available the count is df-derived and
  labelled as such in the study label or a gap.
- F values whose decimal part was split off by sentence boundaries are
  entered with the integer part and `note: "value truncated"`.
- Claims stay at one per study (the record library's one-claim
  convention for this tier); evidence items carry the experiment's
  main tests.

Corrections found while rereading: batch 084 record 141 (vibratory
sources, octavolateralis systems) had the species as goldfish; the
subjects are mottled sculpin (Cottus bairdi). Fixed in the new record
with a note.

Not done: the abstract-tier and title-tier records are still one study
per entry, because abstracts rarely separate experiments; JEAB and BP
full-text records (batches 001-076, 086) were written one study per
paper as well and have not been split.

# JEAB and BP full-text tiers: multi-experiment papers split per experiment (2026-09-21)

Decision: David chose option (b): split only the multi-experiment
papers in the JEAB (001-045, 086) and BP (046-076) full-text tiers,
leaving single-experiment papers unchanged.

Selection: a heading scan (`Experiment N` / `Study N` / roman numerals
followed by a capitalized word) over each record's full text found
multi-experiment papers whose record had fewer studies than leaf
experiment labels. 189 records qualified (117 JEAB, 72 BP); a further
few dozen early JEAB records already had one study per experiment and
were left alone.

Method: unlike the JEP:ALC rewrite, these records were not rewritten
from scratch. Each new study is a copy of the old study (domain,
design, theta) with the experiment's own label, subject count, and
where the text gave it, sex/strain and attrition; the old record's
claims were distributed to the experiments they came from (most old
records already carried one claim per experiment), and a new claim was
written only where an experiment had none. Counts come from each
experiment's Subjects/Participants sentence; where the paper gives only
a total, the per-experiment count is left null with a `gaps` entry, or
inferred by subtraction with a `notes` entry saying so.

| Tier | Records split | Studies before | Studies after | Studies with a subject count |
|---|---|---|---|---|
| JEAB (001-045, 086) | 117 | 1,052 | 1,253 | 873 -> 1,062 |
| BP (046-076) | 72 | 486 | 590 | 415 -> 517 |

After this pass a re-scan finds no full-text record with two or more
leaf experiment headings and a single study. All 78 touched batch
files validate. Review queues are unchanged (no flags were added).

Scratch tools (session scratchpad, not in the repo): `jscan.py`
(per-experiment subjects and results sentences), `oldclaims.py` (old
record summary), `v12/esplit.py` (clone-and-split helper), `mergeall.py`
(replace records by id across batch files and validate).

# Catalog abstract mismatch and duplicate scan (2026-09-21)

Ran the scan the accuracy check had left open. Results and actions are
in `abstract_mismatch_scan.md`: 6 entries whose stored abstract belongs
to another article (their scripted studies were removed and a
high-severity `extraction` flag added in batches 113, 114, 140), 44
duplicate catalog entries (88 records; each got a note naming its
partner, nothing deleted), and 8 mistyped JEAB DOIs. The catalog
(`data.json`) was not edited; deduplication and abstract replacement
are catalog decisions.

# Null subject counts in full-text records (2026-09-21)

After the per-experiment split, 128 full-text studies (empirical,
empirical+model, methods) had no subject count. A sentence scan of each
paper's Methods filled 32 of them from explicit counts (each record
carries a "Count filled 2026-09-21" note quoting the source sentence).
Of the 96 still null, 24 are simulations or model runs (no subjects)
and 72 are organism studies where the count is in a table, a
reanalysed dataset, a field observation, or an experiment segment the
scan could not isolate.

# Running totals (after 2026-09-21)

11,359 records (every catalog entry); 9,515 studies; 10,332 claims;
13,287 evidence items; 3,924 studies with a subject count; 2,404 open
review flags (6 high-severity abstract mismatches, the rest species and
article-kind flags on abstract- and title-tier records). Full-text
tiers: 1,689 records, 2,276 studies (JEAB 1,253, BP 590, JEP:ALC 433).

# Audit of the JEAB/BP per-experiment split (2026-09-21)

A random sample of 12 studies from the 189 split records (seed
20260921) was checked against the experiment's own Subjects sentence
and results: 10 of 12 subject counts were right, 2 were wrong (both
cases where the count had been carried over from the paper total
instead of read from the experiment's Methods); claim assignment was
right in 12 of 12. A segment-aware cross-check of all 277 split studies
whose experiment segment contains a Subjects sentence then found 7 more
wrong counts and one mis-split record (JEAB 666, whose "Experiment 1"
had been taken from an introductory description of another author's
rat study; it is a human study of 48 students). All 10 corrections
carry an "audit 2026-09-21" note. Residual risk: split studies whose
count was inferred by subtraction from a paper total (about 10, each
noted) and combined-experiment studies.

# Catalog deduplication and abstract fixes (2026-09-21)

On David's instruction the 40 ingestion duplicates were marked
`excluded: "duplicate"` in `data.json` (reprints kept), the six wrong
abstracts were blanked, and the affected claim records were
regenerated: 40 duplicate records removed, 33 tiers raised to
`verified_abstract`, 6 records rewritten as title-only. Corpus is now
11,319 records = 11,319 evidence index entries. Details in
`abstract_mismatch_scan.md`.

# Audit of the JEP:ALC per-experiment rewrite (2026-09-22)

Same two-stage method as the JEAB/BP audit.

Stage 1, hand check of 12 random studies (seed 20260922): subject
counts right in 10 of 12 (one null that the paper does state, one
enrolled/analyzed conflation); claims right in 12 of 12 against the
paper's own results, with one claim omitting a stated exception (one
chimpanzee beat chance in one phase). Evidence statistics matched the
text in every case checked.

Stage 2, systematic cross-check of all 166 split studies whose
experiment segment contains a Subjects sentence: 7 wrong or incomplete
counts, now fixed (an experiment given its sibling's count; three
enrolled-vs-analyzed conflations; three nulls the papers do state).
Each carries an "audit 2026-09-22" note. The 12 remaining flagged
disagreements were checked by hand and are checker artifacts
(combined-experiment studies, multi-species totals, prose matches).

Measured error rate for this tier: 7 of 166 checkable counts (4%) were
wrong before the audit; claim assignment held up in the 12-study
sample.

Separately, 16 of 27 statistics recorded with "value truncated" (where
a sentence split had cut the decimal part) were recovered from the
source text by matching on degrees of freedom; 11 remain truncated
because the source has several statistics with the same df.

# Species flags on abstract records: matcher extension (2026-09-22)

666 abstract-tier records carried a `domain` flag because the scripted
pass found no species. `absrec.py` was extended: about 90 more common
names (marsupials, mustelids, ungulates, reptiles, amphibians, fish,
many invertebrate groups), a strict Latin-binomial matcher that works
anywhere in title plus abstract (genus capitalised, species ending in a
Latin suffix, with blacklists for English words such as "Alpine
chamois" or "Inhibitory stimulus"), a plant-genus filter, and more
human indicators (men, women, observers, preschoolers, adolescents,
"mentally retarded", and so on).

Result: species filled on 89 records (87 with one or two species; 2
comparative papers keep the flag with the species list as the guess).
A 15-record hand check found 14 right and 1 wrong (an obituary whose
"species" was the person being remembered); that record and one other
biographical piece were rewritten as commentary with no study.

583 records still carry the flag. They are abstracts that genuinely do
not name the subjects: 444 with no species wording at all, 95 that say
only "subjects" or "participants", and 44 that describe an apparatus
(key pecking, lever pressing, matching-to-sample). For 15 of those the
flag question now names the apparatus hint and offers the likely
species, so a reviewer can answer without opening the paper. No species
was inferred from apparatus wording, because that is a guess about the
paper rather than something the abstract states.

# Article kind on non-empirical abstract records (2026-09-22)

`absrec.py` assigns `article_kind` from title and abstract wording. Overall
agreement with a hand read is high (92% on a mixed sample), but the error is
concentrated in the records the rules call non-empirical, which is also where a
wrong kind is most costly: a non-empirical record gets no study extracted at
all. A hand check of 18 such records scored 13 right (72%). The misses were
apparatus papers pushed into `theoretical` by a too-narrow methods rule,
commentaries and tributes with no "comment on" in the title, and a few genuine
empirical reports whose abstracts read as discussion.

Rule changes:

- `METHODS_T` rewritten around equipment nouns (monochromator, electrode,
  transducer, photocell, plethysmograph, relay, oscillator and so on) plus a
  guarded adjective-and-noun pattern ("a simple/inexpensive/automatic ...
  apparatus/device/circuit/chamber"). The title guard that suppresses it was
  reduced to `effects of|as a function of|in response to`; the earlier guard
  list also knocked out real apparatus papers.
- New `TARGET` rule (the target article, the preceding paper, this brief
  commentary, we comment on) and `TRIBUTE` rule (played a major role, in memory
  of, his/her career), the latter fired either by a `Name: subtitle` title or by
  an abstract whose first words are a person's name. `COMMENT` now also matches
  "commentary on".
- `EMPIRICAL` extended only with unambiguous markers: was/were
  employed|conducted|administered, we ran|conducted|performed, the present
  study, we compared, in vitro. A wider list tried first (sessions, trials, we
  used, responses were) flipped theory papers such as a Rescorla-Wagner
  analysis and a neural-network simulation into empirical, and was dropped.

Applied in three rounds over the abstract and title tiers, skipping records
whose text is blank or title-only and those already hand-corrected: 30 kinds
re-derived (15, then 7, then 8). Records that became empirical were rebuilt
through `m.build()` so they carry a study; each changed record notes the old and
new kind. A 20-record sample drawn after round two scored 16 right; the four
misses were three commentaries and one empirical report, and all four are what
rounds two and three were written to catch, so that sample measures the rules
before the last fix, not after it.

Kind distribution on abstract-tier records after the changes: empirical 7329,
theoretical 160, review 143, empirical+model 155, methods 70, commentary 50,
tutorial 8.

436 `article_kind` review flags were then added to the remaining non-empirical
abstract records, asking whether the kind is right and offering the seven
values. The rules cannot be pushed much further on abstract text alone; the
residue needs a human read. Open flags across the corpus: 2,751 (article_kind
2,150, domain 592, claim_type 7, quantifier 2).

# Claims on abstract-tier records: one claim per result sentence (2026-09-22)

Until now every abstract-tier empirical record carried exactly one claim, built
by joining the last two result sentences into a single statement (median 289
characters, 71% of them more than one sentence). The consequences showed up in
the profile: 93% of those claims had `dv` "see abstract", 92% were typed
`existence`, and `supports` was `yes` unless the type was `absence`. A claim
like that cannot be reviewed, counted or compared; it is a copy of the abstract
with a type attached.

`absrec.py` now splits the result portion of an abstract into one claim per
sentence, up to four, and types each one on its own:

- `pick_results` takes result-bearing sentences from the second half of the
  abstract, drops method sentences (including ones behind a short leading
  adverbial such as "Here, we used ..."), discussion boilerplate, and sentences
  that report someone else's earlier finding, and falls back to the closing
  sentences with an `extraction` flag when nothing is left.
- `claim_type` reads the main clause, cutting a trailing concessive ("even
  though rates of reinforcement did not change"), and assigns invariance,
  absence, parametric, ordinal, dynamic or existence.
- `claim_supports` gives `no` for absence, `marginal` for hedged findings,
  `mixed` when a null result sits beside a positive one, `yes` otherwise.
- `dv_of` maps the sentence onto a dependent-variable lexicon (response rate,
  latency, accuracy, preference, discounting rate and so on) and falls back to
  the title's dependent variable; `quant` picks up a stated quantifier such as
  "four of five pigeons".

Applied to 7,480 records in 84 batch files: 7,480 claims became 14,731 (2,803
records with one claim, 2,545 with two, 1,690 with three, 442 with four). Types
on those records: existence 11,540, ordinal 1,599, absence 664, parametric 530,
dynamic 302, invariance 96. Supports: yes 13,580, no 664, mixed 376, marginal
111. Two records had no usable result sentence and carry an extraction flag.

Hand-scoring drove five rounds of fixes. A 10-record sample scored 23 of 27
claims right; a 12-record sample after that scored 15 of 21, and the six misses
were all of a kind: negations the rule did not know ("did not increase"), a
methods sentence behind "Here, we used", and sentences the splitter ran
together after an all-caps abbreviation ("during SQ. The third experiment").
Each was fixed and the five records were re-checked individually; four now read
correctly and one, a model-comparison claim ("not consistent with common error
term models"), is still typed existence. Since the samples informed the rules,
they measure the direction of the change, not a clean post-fix rate.

Corpus totals after this pass: 11,319 records, 9,493 studies, 17,561 claims,
20,516 evidence items, 2,753 open review flags.

# The supports convention on absence claims (2026-09-22)

A sweep of all 17,561 claims for internal inconsistency turned up one real
problem. `evidence.supports` says whether the item supports the claim as
written, so an `absence` claim whose null the paper reports is `supports:
yes`. The corpus held both readings: 250 full-text absence claims used `yes`
and 142 used `no`. Of the `no` ones, 44 are one occasion inside a claim that
also holds `yes` items, which is the intended per-occasion use; 51 had `no` as
their only value, and in 50 of those the reported p is above the paper's alpha,
which means the evidence confirms the absence. Those 50 were changed to `yes`.
The remaining one (batch 051, record 110, "The CV is not constant: slopes
exceed 1 in both species") has significant slopes and is better read as a
parametric claim; it was left alone.

The abstract-tier claim splitter had written `no` for every absence claim,
which is the same slip; 664 claims were changed to `yes` and `claim_supports`
in `absrec.py` now returns `yes` for absence. Supports across the corpus after
the change: yes 18,840, no 786, mixed 698, marginal 192.

The rest of the sweep was clean: no claim without evidence beyond one known
case, three statements under 25 characters (figure fragments in early
full-text records), two method sentences that reached a claim, and no
duplicate claim ids. The 218 repeated statements are the same claim tested in
several experiments of one paper, which is how per-experiment studies are
meant to read.

`schema_v1_4.md` now records both the supports convention and the per-sentence
claim rule.
