# Operational Coding Guide: Review Notes

Date: September 12, 2026. Version: `2026-09-12-draft-2`.
Status: ready for parent freeze with unresolved label candidates held. The user
accepted conservative ambiguity flags as staged proposals, not field consensus.
The parent records the actual freeze/hash; this status does not promote labels.

The [codebook](codebook.json) makes the current taxonomy usable as a set of
decisions about what an article reports. It covers **all 152 canonical labels**:
22 principles, 59 processes, 31 measures, 33 phenomena and 7 models. The estimate
of approximately 172 labels does not match the two inspected taxonomy files;
both contain the same 152 labels. No labels, spellings or kinds were changed.
There are **32 entries with `unresolved_boundary: true`** and 120 with proposed
usable boundaries. Neither count is a count of coded articles or validated
scientific definitions.

These are proposed working definitions and decision rules developed with AI
assistance. They are not independently established consensus, approved statements
on behalf of the author, or a systematic review. The parent's full-corpus task
concerns 11,920 records; this deliverable supplies its draft vocabulary guide,
not article-level source coding or completion claims.

## Basis and Interpretation

The user's definition governs the process category: behavioral processes are
the series of actions or operations producing or maintaining an
environment-behavior pattern. First describe the series, its conditions and
the measured pattern. Then decide which label, if any, the evidence supports.
The operation can have been implemented even when the anticipated pattern did
not occur. Naturally occurring operations or operations examined in a reanalysis
must be described as such; do not invent experimenter manipulation. Eligibility
of those study types remains a separate parent scope decision.

The [methods review](methods-review.md) and
[governance policy](../launch/governance.md) provide the local evidence basis.
The [run protocol](protocol.md) and [ledger](../../tools/corpus/ledger.mjs)
provide the exact implementation enums used below, as requested by the user.
A principle requires a reported relation under stated conditions. A phenomenon
requires the defining observed pattern. A measure records a substantive input or
output. A model identifies the account used to analyze or evaluate data, even
when its predictions fail. Classification describes the evidence reported in
the target article; it does not certify internal validity, replication, a hidden
mechanism or generality beyond the tested conditions.

The taxonomy assigns `Motivating Operations`, `Deprivation` and `Satiation` to
principle. That assignment is preserved, but an operation alone cannot satisfy
it. Restricted food access is an operation. A comparison relating that restriction
to behavior or outcome effectiveness is additional evidence. A full motivational
claim also needs the value-altering and behavior-altering effects distinguished;
one response-rate difference must not be counted twice as independent evidence
for both. The precise acceptance thresholds remain held for human review.

The taxonomy also places stimulus types under measure and some conventional
theory names under other kinds. These are representational constraints, not
scientific verdicts. A source-designated discriminative cue can be recorded as
a manipulated candidate cue without asserting that discriminative control was
demonstrated. Similarly, conventional schedule and reinforcer names do not make
reinforcing function a demonstrated fact. Record putative versus demonstrated
function explicitly. Entries where that distinction remains inadequately defined
are flagged rather than silently retyped.

## How to Apply the JSON

`labels` is an object keyed by the exact canonical label. Each value contains
`kind`, `working_definition`, `inclusion_criteria`, `exclusions`,
`nearest_confusions`, `unresolved_boundary` and `notes`.
`nearest_confusions` contains objects with a canonical `label` and an operational
`distinction`; it is not a synonym or automatic co-tag list.

Apply `evidence_contract`, the appropriate `kind_rules` entry, `overlap_rules`
and the individual entry together. All required criteria are conjunctive unless
the criterion explicitly provides alternatives. Missing details remain missing.
An identity-verified abstract can provisionally support an explicit arrangement or result, but
omission of a detail from an abstract cannot establish that the detail was absent
from the procedure.

The JSON uses the protocol/ledger enum names exactly:

| Contract Field | Allowed Values |
| --- | --- |
| `evidence_bases` keys, used as `evidence_basis` | `full_text`, `verified_abstract`, `stored_abstract`, `title_only`, `unavailable` |
| `dispositions`, used as review `decision` | `supported`, `provisional`, `needs_human` |
| `roles`, used as label `role` | `focal`, `training`, `comparison` |
| `findings`, used as label `finding` | `implemented`, `observed`, `tested_not_demonstrated` |

`supported` requires sufficient verified full text and no unresolved gaps.
`provisional` permits explicit verified-abstract support or identified full-text
limitations, with gaps recorded. `needs_human` covers missing evidence and
unresolved scope, taxonomy or interpretation. Stored abstracts are retrieval
leads; stored-abstract, title-only and unavailable evidence permit no affirmative
labels. Insufficiency and contradiction are recorded in rationale/gaps, not as
additional dispositions. Background, absence and discussion also stay in
rationale; they are not role or finding values in affirmative output.

The ledger has a review-level `decision`; it does not accept new per-label
disposition or phase fields. Keep each label's source ID in `evidence_reference`
and its experiment/phase and operational rationale in the existing rationale
field. Retain candidate holds and unresolved alternatives in review rationale,
gaps and the parent's evidence account. Kind is determined by the canonical map
and the relevant output array, without extending the ledger schema.

1. Verify article identity and version against the parent's manifest and source
   references. A retrieved target paper or verified abstract must support the
   decision; a title, keyword, review article or this codebook cannot replace it.
2. Extract the operation sequence by experiment and phase: population,
   antecedents, response opportunities, consequences, timing and measured
   outcomes. Keep results and interpretations separate from methods.
3. For each candidate, record exact label/kind, evidence basis, source version,
   reproducible locator, short excerpt or faithful paraphrase, and an explanation
   of how the evidence meets the criteria. Principles and phenomena additionally
   need a result/comparison locator, direction, conditions and limitations.
4. Use role `focal`, `training` or `comparison` and finding `implemented`,
   `observed` or `tested_not_demonstrated`. Background discussion and absence
   claims belong only in rationale, not in additional enum values.
   An article-level union must not suggest that operations from different phases
   occurred together. Incidental preliminary training stays in the evidence
   account; promote it as a substantive tag only when its operations or effects
   are themselves analyzed. Background discussion supplies no affirmative tag.
5. Use review decision `supported`, `provisional` or `needs_human`, with evidence
   limits in rationale/gaps. These are AI proposal dispositions, never
   authenticated human review outcomes. Preserve contradictory and null results
   even if another phase supports a label.
6. Apply specificity rules, record justified co-tags and give a reason for empty
   categories. No process-plus-principle minimum, total-label quota or paradigm
   default is permitted. A vocabulary gap is an explicit gap, not an invitation
   to choose an unrelated term.

For a process with an unsuccessful outcome, retain the implementation and the
failed result. For a principle or phenomenon that was tested but not observed,
retain the test in rationale without exporting an affirmative label: the ledger
requires `observed` for all principle and phenomenon entries. Model evaluation
can support a model label when its predictions fail, because that label records
the account evaluated. Do not turn these local findings into whole-article
absence claims. Incomplete inspection, no source and failed retrieval all leave
evidence limits; none establishes absence or exclusion.

## Human Review Holds

`unresolved_boundary: true` identifies an unresolved vocabulary decision, not
an article's confidence score. **Every flagged label remains a staged candidate
held as `needs_human`, outside affirmative `processes`, `principles` and
`other_tags` arrays and outside promotion**, even if an AI considers it a clear
example. Preserve supporting evidence and competing readings in rationale/gaps.
Freezing this codebook does not clear the candidate holds. The parent and
qualified human reviewer must document an accepted boundary in a revised
version or a case-specific adjudication; AI agreement cannot clear it.
Independently supported unflagged labels may remain in the review's arrays, but
unresolved candidate gaps prevent a `supported` review decision. A false flag
means only that this draft proposes a usable boundary; any unresolved
article-specific ambiguity still requires `needs_human`.

The following inventory accounts for all 32 flagged entries. Each row specifies
what review must settle; a missing source cannot be repaired by approving a
definition.

| Label | Boundary Requiring a Decision |
| --- | --- |
| Additivity Theory | Which additive accounts of behavioral contrast belong to this model family? |
| Adjunctive Behavior | What comparison sufficiently distinguishes schedule induction or organization from incidental collateral behavior? |
| Alternative Reinforcement | Does the label cover only differential reinforcement of an alternative response or broader alternative-consequence arrangements? |
| Aversive Stimuli | Does a measure label admit source-designated aversiveness without a demonstrated aversive function? |
| Aversive Stimuli: Electric Shock | Can the physical shock input be coded without asserting the aversive function implied by the prefix? |
| Behavioral Momentum | Which persistence results fit the phenomenon, separately from theory use or a named request-sequence intervention? |
| Bias | What behavioral biases belong here rather than under Response Bias? |
| Changeover | When does switching constitute the studied series of operations required by process, rather than an event count? |
| Conditioned Inhibition | How should partial, combined or alternative inhibitory tests be evaluated? |
| Deprivation | Which demonstrated restriction-related relation is sufficient for the retained principle kind? |
| Differential Suppression | Which differential operations qualify when the source uses the term mainly for an outcome? |
| Discrimination | What distinguishes this principle from Stimulus Control for one differential-response result? |
| Habituation | What evidence sufficiently addresses fatigue, sensory adaptation and changed consequences? |
| Imitation | How should modeled correspondence be distinguished from trained matching and social facilitation? |
| Imprinting | Which developmental exposure and later selectivity relations fit the admitted usage? |
| Motivating Operations | What evidence supports both consequence-effectiveness and behavior-altering effects, including extensions beyond reinforcement? |
| Power Law | Which power-function model families fit the label, and when is a more specific model required? |
| Remembering | How broad is the term relative to learned behavior and the two memory subtypes? |
| Response Bias | How should detection criteria, matching intercepts and position preferences be represented? |
| Response Generalization | How are trained response classes and untrained variants separated? |
| Response Strength | What observed comparison is admitted without positing a unitary hidden strength? |
| Satiation | Which access/consumption-related results distinguish the principle from prefeeding or a generic response decrement? |
| Schedule: Alternating | What unique scope remains after distinguishing multiple, mixed and alternative schedules? |
| Schedule: Interdependent | Which component-dependency rules belong together, and how are social interdependencies handled? |
| Short-Term Memory | What temporal and functional scope separates this from Remembering and Working Memory? |
| Signal Detection | How can the process kind be applied without converting a theory-only use into an implemented procedure? |
| Stimulus Classes | Which functional-class relations qualify as principles, separately from perceptual groupings and formal equivalence? |
| Stimulus Control | What distinguishes this from Discrimination, and which overlapping uses should remain single-coded? |
| Stimulus Equivalence | What evidence suffices for reflexivity, symmetry and transitivity, including prerequisites and combined probes? |
| Stimulus Substitution | Can an observed response correspondence be specified separately from the theory bearing this name? |
| Unconditioned Stimulus | When is a source-designated input role sufficient without independently establishing an unlearned function? |
| Working Memory | How should trial-specific retention, updating and manipulation usages across research traditions be admitted? |

These holds do not authorize deleting existing labels, changing human
contributions, excluding records, or changing the canonical map. Preserve
competing interpretations, locators and the concrete evidence or definition
needed to resolve each case.

## Specificity and Co-Tagging

Use the most specific supported label for one operation or relation. Add a
broader label only for a separately supported analysis or another identified
phase. The JSON contains the operational rules; these examples clarify their
intended use.

| Evidence | Proposed Treatment |
| --- | --- |
| Sample removal, retention interval, then sample-dependent comparison choice | Delayed Matching to Sample; do not automatically add Matching to Sample, Conditional Discrimination or Discrimination Learning for that same episode. |
| Concurrent VI alternatives leading into terminal links | Concurrent Chains for the full arrangement; initial-link VI values stay in the phase record. Add a component schedule only if it is separately analyzed or studied. |
| All responses produce a consequence under FR-1 | Schedule: Continuous for that operation; no duplicate Fixed Ratio tag. No reinforcement principle without relation evidence. |
| A conjunctive FI-FR schedule | Conjunctive plus its actual component parameters in evidence; FI and FR become additional tags only for distinct component analyses or phases. |
| Tokens earned under a response rule and exchanged under a separately studied exchange rule | Token Reinforcement and Token Economy can both be justified, with separate rationales. Neither establishes Conditioned Reinforcement by itself. |
| Response-contingent event addition and a demonstrated increase | Positive Reinforcement rather than adding generic Reinforcement for the same relation. |
| An acquired consequence also demonstrably functions through addition | Conditioned Reinforcement and Positive Reinforcement may coexist when learning history and the addition relation each have evidence. |
| Response distribution across novel stimulus values plus a distinct transfer analysis | Generalization Gradient and Stimulus Generalization may coexist; explain what each contributes. |

Legacy merge entries are not evidence rules. In particular, a historical merge
of a schedule into schedule-plus-Reinforcement cannot supply the principle;
`Signal-Detection Theory` cannot supply a process; generic `Matching` cannot
choose between sample-based selection and Matching Law; and `Functional
Equivalence` cannot establish formal Stimulus Equivalence. Keep the source term
in the evidence account and resolve its actual use.

## Hypothetical Decision Checks

These are invented diagnostic cases for reviewing the rules. They are not
findings from corpus articles, scored pilot results or claims of empirical
validation. A supported candidate below still needs the source/phase evidence
and any global hold described above.

| Case | Expected Decision |
| --- | --- |
| Subjects are kept at a target body weight; deprivation is not compared or analyzed. | Record maintenance operations. No Deprivation or Motivating Operations principle. An empty principle category is permissible. |
| Each press produces food, but no acquisition, maintenance or comparison results are available. | The explicit every-response operation can support Continuous, provisionally if abstract-only. Food or the word reward cannot support Positive Reinforcement. |
| A timing paper names a peak procedure only in its introduction. | No implemented Peak Procedure, Temporal Stimulus or Discrimination follows from that mention. |
| Methods report extended no-outcome timing probes; no well-centered response peak develops. | Peak Procedure may be implemented. Preserve the failed result; do not invent temporal discrimination. |
| A 30-second timer delivers food regardless of responding. | Fixed Time. Do not code Fixed Interval or DRO. |
| A response after at least 30 seconds earns food; earlier responses reset the timer. | The described spaced-response DRL rule fits. A fixed 30-second value alone does not make it Fixed Interval. |
| A consequence occurs only when a target response was absent for the preceding interval. | DRO. Delivery is conditional on absence, so it is not response-independent Noncontingent Reinforcement. |
| A cue is paired with food; cue-directed responses are not required, and none develops. | Autoshaping can describe the implemented sequence. No acquired excitation or reinforcement principle is demonstrated by pairings alone. |
| High matching accuracy is reported for all directly trained sample-comparison pairs, with no emergent probes. | Matching to Sample may be supported. No Stimulus Equivalence principle. |
| A cue produces little responding after nonreinforced exposure. | Neither Conditioned Inhibition nor Latent Inhibition is established without the respective test/history comparisons. |
| A generalized matching model is fitted but predicts poorly. | Matching Law can describe the evaluated model. Poor fit alone establishes neither undermatching nor overmatching. |
| An abstract reports a discounting experiment but says only that choice was measured. | Delay Discounting remains insufficient; the defining value-reduction result is missing. |
| Prefeeding precedes a devaluation test, but outcome value does not change. | Reinforcer Devaluation can describe implementation with a failed manipulation check. No Satiation principle follows. |
| Suppressed responding returns after a context change, while outcomes and alternative reinforcement also change. | Preserve the recovery result and all triggers. Renewal, Reinstatement and Resurgence cannot be chosen confidently without separating the relevant phase relations; needs_human. |
| A citation or unavailable abstract is the only source. | Use title_only or unavailable evidence and needs_human, with no affirmative labels. A stored_abstract remains a retrieval lead until verified. Record the access gap and next action; do not exclude the article or validate inherited tags. |

## Limited Primary-Source Checks

Seven references in the JSON document limited checks of contested distinctions.
They support only the stated point, not every criterion in the corresponding
entry and not the entire taxonomy. No DOI was added. No paywall or bot check was
bypassed. Indexed abstracts were read where direct access failed; their access
limits are explicit. These checks cannot stand in for retrieval and inspection
of any target corpus article.

| ID | Primary Source and Inspected Passage | Limited Use |
| --- | --- | --- |
| R1 | Michael (1982), [Distinguishing between discriminative and motivational functions of stimuli](https://pmc.ncbi.nlm.nih.gov/articles/PMC1333126/), abstract on PMC. | Distinguishes effectiveness/evocation from discriminative availability. This is a primary conceptual proposal, not independent consensus or an empirical validation of this codebook. |
| R2 | Sidman and Tailby (1982), [Conditional discrimination vs. matching to sample](https://pmc.ncbi.nlm.nih.gov/articles/PMC1333115/), primary empirical abstract returned by indexed PMC search. Direct opening encountered a bot check. | Separates trained conditional relations from emergent relations; no full-text inspection claimed. |
| R3 | Nevin, Mandell and Atak (1983), [The analysis of behavioral momentum](https://pubmed.ncbi.nlm.nih.gov/16812312/), primary empirical abstract returned by indexed PubMed search. Direct opening encountered a bot check. | Describes persistence assessment following disruption; no full-text inspection claimed. |
| R4 | Bragason (2004), [Segmentation and the pairing hypothesis](https://pubmed.ncbi.nlm.nih.gov/15240049/), abstract on PubMed, Experiment 1 arrangement. | Verifies interdependent intervals sharing a combined duration. It does not establish one definition for all interdependent schedules. |
| R5 | Rider (1977), [Interlocking schedules](https://pmc.ncbi.nlm.nih.gov/articles/PMC1333612/), primary empirical abstract returned by indexed PMC search. | Distinguishes an interlocking arrangement from yoked ratio and interval comparisons. Exact algorithms still require the target methods. |
| R6 | Rescorla (1969), [Conditioned inhibition of fear resulting from negative CS-US contingencies](https://www.appstate.edu/~steelekm/classes/psy5150/Documents/Rescorla1969.pdf), printed p. 504, abstract and opening paragraphs in an openly accessible university-hosted paper. | Verifies retardation and summation tests as distinct assessments; does not resolve every admissible test variant. |
| R7 | Schwartz (1978), [Stimulus-reinforcer contingencies and local behavioral contrast](https://pmc.ncbi.nlm.nih.gov/articles/PMC1332758/), primary empirical abstract returned by indexed PMC search. Direct opening failed. | Checks a specific behavioral-contrast use of additivity theory and local contrast; no full-text inspection claimed. |

The remaining definitions are explicitly proposed operational rules constructed
from the current taxonomy, local methods/governance guidance and scientific
terminology. They have not received per-term primary-literature verification.
Scientific review may require changing a rule or documenting a vocabulary gap;
it must not silently change a label or its assigned kind.

## Checks and Parent Handoff

The source snapshots recorded in the JSON are:

| File | SHA-256 |
| --- | --- |
| `.validation/label_kinds.json` | `22cde6c72b0bf163f6cd96ca3f4de5d7b70e8c900a77e05fb87773ce896ded76` |
| `.validation/taxonomy.json` | `f9071d5e1fe98fcdcb76c3526009e35640b1f45ca436be7c6758e77dd69bfbc8` |

The completed freeze input is `codebook.json`, version
`2026-09-12-draft-2`, SHA-256
`03f4a711741e52d3d0832c041aac267c0d8c570d0c2bc058a379416fbea4fd52`.
This records the delivered file's digest; the parent owns the immutable run
snapshot and manifest freeze.

Final structural validation passed: valid JSON without duplicate object keys,
152/152 canonical labels, zero missing or extra labels, zero kind mismatches,
all required entry fields and types, nonempty criteria/exclusion/confusion lists,
valid neighbor references, explicit `needs_human` notes for all 32 flagged
entries, count agreement and unchanged source snapshot hashes. The notes' hold
inventory matches the JSON's 32 flagged labels. Reference metadata, ASCII text,
protocol/ledger enum alignment and readiness status checks also passed. These
checks establish artifact consistency, not scientific accuracy; the hypothetical
cases above were manually reviewed,
not run as an automated article classifier test.

The user has accepted the conservative holds as staged proposals. The parent
can freeze this bounded guide with those holds retained and proceed with the
protocol's actual source-backed reviews and diagnostic batch. Preserve the
frozen version and content hash with every coding attempt. Any subsequent
boundary revision should identify affected labels and trigger re-review of
affected decisions; do not overwrite earlier judgments or imply that a changed
rule retroactively validates them.

Only these two files belong to this deliverable:

- `docs/corpus-review/codebook.json`
- `docs/corpus-review/codebook-notes.md`

No article records, actualdata, source files, source ledger, UI, importers,
deployment configuration or git state were edited. No corpus labels were
promoted and no human review status was created.
