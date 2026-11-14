# Scientific QA of batches 44 and 45

Date: November 14, 2026. Author: AI scientific QA agent; parent verification pending.
Read-only inspection of existing judgments and source extracts. No canonical labels,
visibility, human reviews, database rows, or original report rows were changed.

## Finding

The reported clean structural checks are not evidence of clean scientific coding.
The packet method used for these 400 records retains instruction-level risks that
the September methods review explicitly identified. Several sampled signoffs need
source or taxonomy rechecking. There is no defensible numerical accuracy estimate
from this small, deliberately spread inspection.

All 400 report UUIDs are proposed for method recoding in
`reports/ai_first_pass/quality-holds-20261114.json`. This is a systematic method hold,
not an assertion that every label is wrong and not a retraction of original files.
It must not clear or replace any human judgment. The JSON separately records the
15 cases affected by source clipping, with original report hashes and row locations.

## Method conflicts

- `.validation/coverage.py` FRAME says "Tag both for every empirical article,"
  describes principles as invisible explanatory components, and instructs timing
  studies to receive Discrimination automatically (lines 194–198). Those instructions
  conflict with the operations/result distinction and no-quota requirements in
  `methods-review.md` and the per-label codebook.
- The generated packets include the kind vocabulary, not the operational codebook.
  Their schema asks for one short collective note, not a source locator and evidence
  mapping for each label. Labels added since the codebook snapshot can lack criteria.
- `has_first` still credits a legacy `ai-reviewed` flag as coverage (line 122).
  Thus "first pass present" is not synonymous with a valid, source-bound assessment
  under one method. A new pair must report its own explicit validated denominators.
- The legacy audit packet reveals the first-pass labels and reasoning. It is a
  dependent audit, not a blinded second rating suitable for an independent A/B
  reliability claim.
- Source text is clipped at 80,000 characters (lines 111–112), retaining the
  `full_text` tier. Whether clipping omits only references or substantive body is
  source-specific. A whole-article absence/exclusion claim needs that check first.

## Deterministic eight-record inspection

Selection: read batch 044 worker files in filename order, followed by batch 045;
retain empirical rows with `needs_human=false`; split into full-text and verified
abstract pools; choose positions `0`, `floor(n/3)`, `floor(2n/3)`, `n-1` from each.
This spreads the check across the files but is not random sampling. The reviewed
report locations are preserved below. Full-text checks used targeted Methods and
Results passages, not a fresh complete visual PDF reading.

| idx at review | Original report location | Source-based finding |
| --- | --- | --- |
| 8135 | `batch_044_w01.jsonl:1` | Discrete choice trials and whole/broken food comparisons are clearly supported. Experiment 1 §2.1.3 describes food choice followed by delivery, not a separate correct/incorrect discrimination-training criterion. `Discrimination Learning` therefore needs an explicit training rationale rather than inference from successful quantity choice. `Stimulus Control` is also a held overlap in the existing codebook. |
| 8617 | `batch_044_w05.jsonl:9` | Mixed modeling/empirical treatment is appropriate: the paper does report new pigeon data. However the collective note describes a null PIT prediction while the array affirms `Behavioral Momentum`. The abstract says "failure to find effects of stimulus-correlated reinforcer rates"; §5 says the direct evaluation "failed decisively to show the expected effects." The paper also models prior persistence datasets, so the label is not automatically false, but the row must distinguish model use/secondary data from a demonstrated new momentum phenomenon. It gives no phase-level provenance for this distinction. |
| 8844 | `batch_044_w09.jsonl:5` | Search→detection chain, VI/FR contingencies and extinction comparisons are directly described in §§2.1.3, 2.2 and Experiment 2. `Conditioned Reinforcement` needs separate support: a chain link and target cue leading to food do not alone establish its acquired reinforcing function. Work-phase comparison removes target cue and food together, so that comparison alone cannot isolate cue function. The row also duplicates `Discrimination`/`Stimulus Control` without the codebook's overlap qualification. |
| 11708 | `batch_044_w14.jsonl:8` | Binary milkshake choices, probabilistic payout, component magnitudes and fitted preference functions are source-supported. Positive Reinforcement still needs a behavioral change/maintenance comparison beyond an instructed task with contingent payout. The row does not locate such evidence. Source length is 81,417 characters and the packet was capped at 80,000; inspect the omitted tail before claiming complete source inspection. The clipping may be references rather than a missing experiment. |
| 530 | `batch_044_w15.jsonl:1` | The abstract supports DRL and IRT comparisons but visibly ends mid-sentence: "a downturn in the vicinity of DRL 30". The row gives confidence .94 and clean signoff without acknowledging the incomplete abstract. `Response Rate` is not explicitly established as count/time by the supplied abstract; IRT and reinforcer rate are explicit. `Stimulus Control` requires the actual relation rationale, not the timing shortcut. |
| 2233 | `batch_045_w01.jsonl:16` | Remember/forget cue effects on matching accuracy are explicit. `Discrimination` and `Stimulus Control` duplicate the same cue comparison without qualification. `Response Produced Stimuli` appears as the authors' explanatory contextual account; the abstract does not identify an independently manipulated response-produced event. Distinguish interpretation from demonstrated experimental measure. |
| 2367 | `batch_045_w03.jsonl:22` | The abstract describes taught arbitrary matches and unreinforced derived probes. It does not state the contingent event addition required to affirm `Positive Reinforcement`. `Stimulus Equivalence` needs the formal probe criteria/assumptions and is explicitly held for taxonomy review; the row's .98 confidence and unqualified signoff do not supply those missing details. Matching and derived-relation findings themselves are supported. |
| 2491 | `batch_045_w05.jsonl:40` | The abstract directly supports discrete-trial sound-position training and binaural-condition accuracy comparisons. Main issue is duplicated `Discrimination`/`Stimulus Control` for one relation and the codebook hold; core auditory/spatial coding is well supported. |

All report files above are under `reports/ai_first_pass/`. Source extracts are
`evidence/text/<uuid>.txt`; UUIDs and exact report-file hashes are in the JSON hold
file. There was no new external retrieval or visual inspection in this audit.

## Source clipping cases

The 15 affected indices and source character lengths are:

| idx | Source characters | Original equation decision | Original non-empirical decision |
| --- | ---: | --- | --- |
| 8140 | 99,067 | present | no |
| 8179 | 88,979 | present | review |
| 8525 | 150,352 | none | review |
| 8543 | 80,914 | none | no |
| 8613 | 129,327 | none | review |
| 8618 | 147,962 | present | other |
| 8646 | 85,662 | none | no |
| 8678 | 80,068 | present | no |
| 8967 | 112,656 | none | review |
| 8968 | 119,280 | none | review |
| 8969 | 109,541 | none | review |
| 8971 | 92,738 | present | other |
| 8981 | 96,290 | none | other |
| 9092 | 101,296 | present | review |
| 11708 | 81,417 | present | no |

Fourteen received clean AI signoff; 8678 already needed human review for a vocabulary
gap. Ten received review/other classifications. These are source-inspection holds,
not proof that ten classifications or any equation decision is wrong.

## Consequence for the next run

Use separate blinded A/B contexts with the same evidence and explicit rule hashes.
Require per-label locators and mapped evidence; preserve null findings and uncertainty.
Keep non-empirical decisions as proposals until human/source adjudication. Do not
silently clip sources, infer precision from confidence, credit historical flags as
new coverage, or count the dependent audit as an independent rating. Compare A/B
only when both validated ratings bind to the same article and evidence version.
