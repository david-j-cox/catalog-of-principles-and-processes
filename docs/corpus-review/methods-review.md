# Methods Review for the Full-Corpus AI Coding Run

Date: September 12, 2026. Status: proposed acceptance contract for implementation
and review. Requirements below describe the recommended run, not checks already
performed or scientific validity already established. Scope: all 11,920 records,
including records currently excluded, previously attempted, or carrying AI flags.
The parent task owns the UUID/source-hash manifest and integration; this review
specifies evidence and decision requirements without changing those components.

## Basis and Working Definitions

This review examined [the first-pass report](../../reports/ai_first_pass/README.md),
[the legacy prompt and orchestration](../../.validation/tpl_entry.mjs),
[the label-kind map](../../.validation/label_kinds.json), and
[the draft governance policy](../launch/governance.md). It did not inspect or
recategorize individual articles. Reported legacy counts are release snapshots,
not an independent recount of the current working data. No external scientific
references are asserted here; examples below are hypothetical decision tests.

The user's defining concept governs this review: **behavioral processes are the
series of actions or operations producing or maintaining an environment-behavior
pattern.** Describe the series, its conditions, and the pattern separately. A
process label identifies that series at a useful level of specificity. A paper
can document an implemented operation without demonstrating the anticipated
effect; record that distinction explicitly.

For this run, use the governance definition of a principle: a relation supported
by evidence under specified conditions. Assigning a principle requires evidence
of the relevant relation, not a plausible account of an invisible mechanism.
Measures specify manipulated inputs or recorded outcomes; phenomena identify
patterns; models identify formal accounts. These are catalog working categories.
Their presence in a controlled vocabulary does not settle a scientific dispute.

## Legacy Risks and Required Corrections

| Risk and local evidence | Consequence | Required correction |
| --- | --- | --- |
| The template defines a process as the pattern arranged, and a principle as an invisible fundamental component (lines 42-76). | Operations, outcomes, and explanations can be collapsed. | Extract operations and results separately; use the working definitions above. |
| "Tag both for every article" and "Most articles support at least one of each" appear alongside permission to leave fields empty (lines 42, 78-82, 125-130). | Reviewers can fill quotas with speculative principles. | Remove label quotas. Require evidence per label and a reason for each empty category. |
| A timing study is automatically assigned `Discrimination` and `Temporal Stimulus` (lines 63-67). | A subject area becomes a substitute for demonstrating the relation. | Require the actual timing operations, measured behavior, and relevant comparison. No automatic paradigm-to-principle mapping. |
| Current tags are supplied to both initial reviewers (lines 101-107, 125-132, 209-213). | Both outputs can inherit the same legacy error. | Blind A and B to legacy labels, exclusions, confidence, and review status. Reveal them during comparison. |
| A second reviewer is conditional on the first reviewer's uncertainty (lines 203-213). | Confident shared errors receive no independent check. | Run A, B, and adversarial comparison C for every manifest record. |
| Bibliographic recovery may rely on knowledge of the paper; most coding has no mandatory source fetch (lines 110-113). | A correct-looking title or remembered abstract can replace source examination. | Require a retrieved source and locator for factual changes; title-only evidence cannot support substantive labels. |
| The non-empirical decision has no unknown state and stops tagging (lines 23, 114-123). | Missing evidence can become an exclusion, including for mixed articles. | Separate article type, eligibility, and source access; allow undetermined eligibility. Require source-backed human resolution before changing visibility. |
| Source identity verification appears within the equation task (lines 133-151). | Other fields can be coded from the wrong article. | Verify identity before using any source for any field. |
| An equation reference is treated as sufficient, and no PMC route triggers a skip (lines 143-145, 169-179). | References to another paper's equation can create false positives; accessible publisher copies can be missed. | Locate the qualifying displayed equation itself; treat access routes as alternatives, and distinguish failed retrieval from absence. |
| The output schema has free-text notes but no required per-label evidence or scope-uncertainty field (lines 11-35). | Schema-valid output can remain scientifically unsupported. | Require the evidence records and separate decision axes below. |
| The template returns `reviewed` and `signoffs` from AI confidence or agreement (lines 181-200). | Downstream code can mistake AI agreement for human review. | AI outputs must not write authenticated human review status. Preserve existing human records through the parent integration. |
| The report describes second-AI acceptance and integrity checks, while explicitly acknowledging title/abstract limits. | Acceptance totals and allowed vocabulary can be mistaken for accuracy. | Report coverage, source support, disagreement, and human validation separately. |

The report states that its importers preserved human signoffs. The signoff risk
above concerns the template's output contract; it is not a finding that those
reported imports changed human reviews. Likewise, the template's conditional
second pass and the report's separate 480-record audit are different workflows.

## Evidence Contract

### Source Identity and Access

Use the parent manifest's article/version and source references throughout.
Do not identify a record by array position or title alone. For each accessed
source, record the resolved URL, retrieval outcome/time, identity match, content
reference, and readable sections/pages. Match an identifier such as DOI, PMID,
or PMCID and check citation consistency. When identifiers are unavailable, compare
title, authors, year, journal, and available volume/pages; unresolved conflicts
prevent using the source. Corrected titles or identifiers remain explicit
proposals supported by bibliographic evidence.

Source reachability, downloading, text extraction, and reading are distinct
events. An existing `source_status`, a long response, or an AI assertion of
full-text access is insufficient. A landing page, references list, truncated
body, or unreadable scan must not be represented as a complete paper. Preserve
partial access even when a complete artifact was downloaded. A and B inspect
the source content; they must not rely on a shared AI-generated summary.

Use the four governance evidence bases, separately for each claim:

| Basis | Permitted use | Limit |
| --- | --- | --- |
| `full_text` | Operations, relations, results, and equations actually located in the article. | Record sections inspected and extraction gaps. Seeing one page does not support a whole-article absence claim. |
| `abstract` | A provisional label when the abstract explicitly describes the defining operations or relation. | No inference about omitted methods, unreported outcomes, absence, or exhaustive coverage. Record provenance of a stored abstract; an unverified stored abstract remains a lead. |
| `metadata` | Source-backed bibliographic correction, retrieval, and article-type screening. | A title, keyword, journal, or article-type label cannot establish a process, principle, phenomenon, or final exclusion. |
| `not_accessed` | An evidence request or retrieval failure record. | No affirmative source-backed classification. Existing labels are not newly validated. |

Use available primary article copies, including publisher, PMC/Europe PMC, and
identified repository versions. Log a bounded retrieval policy and actual failed
routes; after those attempts, return insufficient evidence and a next action.
Do not retry until a favorable classification appears. Another article or a
search-result snippet cannot replace the target paper. Retrieval failure is an
access outcome, never evidence that a process or equation is absent.

### Required Evidence Per Decision

Each pass must preserve the following information in a machine-checkable review
artifact; the parent may choose field names and storage. This is a semantic
contract, not a replacement manifest/schema implementation.

- Article/version and source references supplied by the manifest; run, pass,
  model/version, prompt/codebook version, and review attempt identifiers.
- Article type and scope decision with rationale, evidence basis, and unresolved
  scope questions. Keep article type separate from empirical eligibility.
- An operations account: experiment/phase, organism or population, antecedents,
  available responses, action/operation sequence, contingency or arrangement,
  timing/parameters needed to distinguish labels, and measured outcomes.
  Mark unreported details explicitly; do not supply canonical task defaults.
- For each proposed label: exact term, canonical kind, evidence basis, source
  locator, short supporting excerpt or faithful paraphrase, experiment/phase,
  and a rationale mapping evidence to the label's defining features.
- For each label: role (`focal`, `training`, `comparison`, or `background`) and
  whether it was implemented, tested, observed, absent in a reported test, or
  discussed. Background discussion cannot become a substantive classification.
- For a principle or observed phenomenon: result/comparison locator, direction
  and conditions of the reported relation, limitations or contradictory results,
  and whether the source reports the relation or only interprets it.
- Per-label disposition: supported by full text, provisional abstract support,
  insufficient, or contradicted. Separate supported labels from candidates;
  never export an insufficient candidate as an affirmative tag.
- Per-category empty reason: insufficient source, no supported label located,
  vocabulary gap, or not applicable under the documented scope decision.
- Evidence for every metadata change, label removal, exclusion proposal, and
  equation verdict. Optional confidence describes uncertainty per decision; it
  does not waive any evidence requirement or represent calibrated probability.

An excerpt match establishes that words occur in a source, not that they entail
the label. Validate both existence and interpretation. Locators must identify
page/section/paragraph, table/figure, or an equivalent stable location in the
specific source version; "the article" and a bare URL are inadequate. Inspect
rendered pages when OCR, tables, figures, or equation notation affect a decision.
Preserve conflicting and null results; do not summarize only supportive phases.

### Decision Tests

| Proposed classification | Evidence needed | Insufficient shortcut |
| --- | --- | --- |
| A schedule or other process | The defining sequence and contingencies were implemented or examined in an identified phase. | A schedule name in the title, introduction, or cited study. |
| `Positive Reinforcement` | A reported functional relation between contingent stimulus addition and increased or maintained responding, with the comparison or maintenance evidence and conditions stated. | Food delivery, the word "reward," or an intended training consequence alone. |
| `Discrimination` or `Stimulus Control` | The relevant stimulus conditions and evidence of differential behavior under those conditions. | A light/tone in the apparatus or a paper about timing. |
| A phenomenon such as `Delay Discounting` | The defining behavioral pattern is reported in the relevant conditions. | Merely testing for the pattern. Preserve "tested; not demonstrated" separately. |
| A measure | The source identifies the manipulated input or measured output and its operational role. | Every incidental stimulus or duration mentioned anywhere in the article. |
| A model such as `Matching Law` | The model was fitted, evaluated, or substantively used to analyze the article's data, with a locator. | A bibliography entry or passing theoretical mention. |

These tests govern assignment in this run. A source-supported label says what
the paper reports; it does not certify the study's internal validity, replication,
or the generality of the relation. Evidence of an operation remains reportable
when the expected outcome was not obtained, with that outcome qualification.

## Taxonomy Constraints

Freeze and record the version of `label_kinds.json` used by the run. Every term
must match its spelling and declared kind. The current map assigns, for example,
`Extinction` to process, `Delay Discounting` to phenomenon, `Matching Law` to
model, and `Temporal Stimulus` to measure. The current map also treats
`Deprivation`, `Satiation`, and `Motivating Operations` as principles. Their
appearance as operations in a paper does not by itself establish the additional
relation needed for a principle assignment. Record a taxonomy issue when a
source's use cannot be represented faithfully; do not silently retype the term.

Before production labeling, the codebook must give every label operational
inclusion criteria, exclusions/counterexamples, and neighboring terms that can
be confused. A names-and-kinds map alone is insufficient. Undocumented boundaries
remain explicit vocabulary questions rather than decisions improvised by each
reviewer. Criteria and examples are working rules subject to source review.

Use the most specific supported term, without guessing missing details. A
broader allowed label is acceptable when its own defining operations are
supported and subtype information is unavailable. Do not substitute a broad
paradigm for an unrepresented procedure or force a narrow child label from topic
alone. Do not automatically add every parent: define parent/child co-tagging
rules before the run, especially for schedules, matching-to-sample tasks,
reinforcement, and token procedures. Unsettled overlaps require adjudication.

An article can have multiple supported labels across experiments. Keep each
label attached to its phase so that their article-level union does not imply
that all operations co-occurred. Report substantive study procedures separately
from incidental preliminary training. Never change the vocabulary merely to
reach a coverage target. A proposed label needs a definition, closest existing
terms, differentiating operations, target source evidence, and a reason it is
reusable; until adjudicated, retain it outside canonical tag arrays.

## Inclusion and Exclusion Safeguards

Apply the intended empirical-catalog scope as a documented rule, not as a guess
from title or genre. A review-like title, long introduction, missing abstract,
unavailable full text, absence of a fitting tag, or existing exclusion flag is
insufficient to exclude a record. A mixed article with an eligible empirical
component remains eligible for coding that component.

Keep potentially ambiguous classes visible as scope questions: reanalyses of
existing observations, observational reports, quantitative syntheses,
simulations, methods papers with demonstrations, and theoretical papers with
new data. Describe what data and operations they contain. Their treatment must
follow an explicit scope rule; the legacy assertion that such articles arrange
nothing is not a substitute. An unresolved rule does not prevent recording the
source evidence, but prevents a final exclusion decision.

Every exclusion proposal must cite source evidence of article type and explain
why no component qualifies under the scope rule. A negative whole-article claim
requires examination sufficient to find any empirical component. All exclusions,
including inherited exclusions, receive A, B, and C review. Require an independent
human source check and documented decision before a new AI proposal changes
visibility or removes content. Inherited exclusions remain auditable and
unvalidated until rechecked; they cannot be omitted from the denominator.

Retain contested source terminology and existing human contributions for review.
Neither an empty AI array nor disagreement with an existing tag authorizes
deleting it. Proposed removals need evidence and adjudication. Potential
duplicates, corrections, or publication-version conflicts are identity/scope
issues to resolve against the parent manifest, not reasons to silently drop rows.

## Review Workflow

1. **Pilot and freeze.** Exercise the proposed prompt and codebook on a diverse
   diagnostic pilot covering readable full text, scans, abstract-only records,
   title-only records, mixed article types, legacy exclusions, empty fields, and
   disputed taxonomy boundaries. Manually inspect evidence traces and fix
   systematic ambiguity before scaling. Record the pilot selection and revised
   rules. Pilot agreement is not an accuracy estimate; pilot records still need
   all required passes under the frozen production contract.
2. **First pass A.** Independently extract evidence and propose classifications
   for every record. Supply identity metadata, source content, and the frozen
   codebook. Hide existing labels, exclusion decisions, AI/human signoffs,
   previous reasoning, and pass B. Unsupported fields remain explicitly open.
3. **Blinded pass B.** Independently extract and label every record using the
   same admissible source availability and codebook, without A's output or
   legacy classifications. Use a separate context; record any accidental
   unblinding and repeat the affected pass. A different model family is useful
   when available, but does not establish statistical independence. Neither
   pass should inherit a shared AI extraction that could determine both answers.
4. **Adversarial comparison C.** After A and B are preserved, expose both and
   the legacy record to a separate reviewer. Check every proposed label against
   source evidence, including agreements; inspect the source for omitted
   operations and empirical components. Challenge wrong identity, topic-only
   coding, inferred principles, negative findings treated as positive, omitted
   experiments, vocabulary coercion, incomplete text, and unsupported exclusions.
   Record a specific source-backed finding or an explicit evidence limit, not
   just "accept." Check existing human-tag conflicts at this stage.
5. **Adjudication D.** Resolve flagged fields against sources and codebook
   criteria. Preserve A/B/C, alternatives, locators, rule applied, and the reason
   for the disposition. Use additional source retrieval when it can resolve the
   issue. A model adjudicator may recommend a result; disputed scientific or
   scope judgments, unsupported claims, taxonomy changes, and changes to human
   contributions require an independent qualified human decision. Record
   unresolved cases with a concrete next action instead of forced consensus.

All 11,920 records need A, B, and C artifacts, even when the correct result is
insufficient evidence. A missing source can produce three explicit insufficiency
assessments; it cannot produce three positive classifications. C is an unblinded
adversarial audit, not a third independent labeling replicate. A and B remain
the paired judgments for agreement measurement. If a reviewer gains a materially
different source version, record the difference and re-review affected decisions
before treating them as agreement on the same evidence.

### Adjudication Rubric

Apply each row to the affected field. Strength in one row cannot compensate for
failure in another; do not reduce the rubric to a summed confidence score.

| Criterion | Accept as source-supported AI proposal | Revise, defer, or escalate |
| --- | --- | --- |
| Identity and version | The source belongs to the manifest article/version. | Mismatch or unresolved identity: reject the source for this record; investigate all dependent decisions. |
| Evidence and coverage | Reproducible locators support each claim; inspected coverage suits the claim. | Missing text/locator or unverified stored abstract: obtain evidence or mark insufficient. Abstract-only support stays provisional. |
| Operations | Defining actions, sequence, and conditions support the process. | Topic, canonical-task assumption, or background-only procedure: remove from the proposed supported set; preserve a candidate only when useful. |
| Relation and outcome | The reported relation supports the principle/phenomenon, with conditions and contrary results represented. | Intended consequence, speculative mechanism, or absent effect: qualify or withhold the label. |
| Vocabulary | Exact allowed kind, justified specificity, and documented overlap rules. | Wrong kind: correct under the codebook. Unsettled meaning or missing term: taxonomy adjudication. |
| Scope and omissions | All relevant components inspected; inclusion/exclusion rule and study-phase coverage explicit. | Mixed/uncertain article type or incomplete inspection: retain scope uncertainty; no automatic exclusion. |
| Provenance and human conflict | AI proposal remains distinct from prior human/versioned decisions. | Human-tag change, exclusion, or unresolved substantive dispute: route for independent human resolution. |

Disposition options are accept as an AI proposal, revise with evidence, defer for
source access, or request human adjudication. Agreement alone never decides the
outcome. A confident majority cannot overrule a contradictory methods passage.
For remaining alternatives, state what specific evidence or scope decision would
distinguish them. Preserve the dissent and the resolution history.

For equations, `present` requires the displayed qualifying model equation and
its locator. A reference to an equation elsewhere does not qualify. `none`
requires adequate inspection of the complete relevant body, including rendered
pages when extraction could miss displays; otherwise return `unknown`. Treat
character counts and keyword matches as retrieval diagnostics only. Preserve
reported notation and distinguish transcription from reconstruction.

## Completion and Scientific Validation Gates

| Gate | Required evidence | Permitted statement |
| --- | --- | --- |
| Run readiness | Frozen scope, operational codebook, prompts, retrieval policy, review roles, and parent manifest references; pilot problems addressed. | Ready to run under the recorded contract. |
| Processing coverage | Exactly the 11,920 manifest records accounted for; A/B/C artifacts for each, no orphan/missing records, and a recorded D disposition wherever required. Retries and failures reconciled; structural/provenance checks pass. Unresolved evidence/science cases remain explicit. | AI processing complete for 11,920 records, with the unresolved and provisional counts stated. |
| Source-supported AI coding | Every promoted label/change has adequate evidence and locators, the correct kind and phase, and no unresolved contradictory audit finding. Coverage suffices for any completeness/absence claim. | The specified records or fields have source-supported AI proposals. Abstract-only and missing-source cases are reported separately. |
| Human review milestone | The current governance contract is met for the exact article version: three distinct authenticated, accepted full-text agreements with locators. | The recorded human review milestone is met for that version. This is agreement, not a guarantee of validity. |
| Scientific validation | Independently source-checked human judgments, prespecified evaluation methods and error tolerances, measured errors/uncertainty, and corrective review of discovered systematic errors. | Only the specific performance estimate and scope supported by that evaluation. No corpus-wide certification from AI agreement. |

The governance policy is a draft; its milestone is stated here as the documented
contract, not a new implementation claim. AI attempts, AI acceptance, legacy
`reviewed`/`signoffs`, and authenticated human review remain distinct. None of
the former counts can supply the latter's required identities or source checks.

Do not call the corpus fully source-coded while some records have only metadata,
missing text, or unresolved operations. Processing complete can include an
explicit evidence backlog; scientific completion cannot be created by renaming
that backlog. A schema error, timeout, missing reviewer output, or silently
filtered result is an operational failure and does not count as a completed
review. Evidence-limited terminal outcomes require actual assessment and a reason.

### Evaluation and Reporting

Before examining validation outcomes, record the human evaluation's sampling
frame, random selection method/seed, sample size rationale, error tolerances,
metrics, interval method, and failure/remediation rule. Have human validators
extract and label from sources before seeing AI conclusions; independently
resolve human disagreements. Include a probability sample of the entire run,
including AI agreements and existing exclusions. Supplement it with all proposed
exclusions, human-tag conflicts, and unresolved high-risk cases. A purposeful
risk sample alone cannot estimate corpus-wide accuracy. Account for unequal
sampling probabilities and article-level clustering of labels when estimating
errors; report unavailable-source cases instead of replacing them silently.

Report at least:

- Coverage with denominator 11,920: A/B/C complete, failures, unresolved
  adjudications, and final dispositions. Also show source-access strata and
  newly examined versus inherited evidence; flags are not additive categories.
- Pre-adjudication A/B exact label-set agreement by kind, positive-label overlap,
  and scope-decision agreement. Show jointly empty sets and shared abstentions
  separately; they must not inflate positive-label agreement. State how any
  overlap statistic handles two empty sets and excluded/insufficient cases.
- Human-checked false label additions, missing labels, wrong-kind assignments,
  unsupported principles, citation/identity failures, and false exclusions, with
  explicit article/label denominators and uncertainty. Report results by source
  access and relevant journal/era strata where sample size permits.
- The number and reasons for A/B agreement overturned by C or a human reviewer,
  all proposed/executed exclusions, unresolved vocabulary issues, and changes
  to previously human-reviewed content routed for a new versioned decision.

No scientific-validation gate passes until tolerances are specified and met.
Any confirmed false exclusion, wrong-source use, or fabricated evidence blocks
promotion of affected decisions and triggers review of every record exposed to
the same failure route. A prompt/codebook repair requires re-review of affected
records, not just correction of sampled examples. Retain the earlier outputs
and report the resulting change in error estimates and evidence coverage.

## Minimum Parent Integration Requirements

Consume the parent's durable identities and source references. Keep A and B
blind, preserve A/B/C outputs, and require per-decision evidence. Export only
eligible supported proposals with their evidence status; keep provisional
abstract labels, unresolved candidates, exclusion proposals, and human decisions
distinguishable. Require explicit reasons for empty outputs and access failures.
Reject invalid kinds, untraceable claims, silent record loss, and conversion of
AI review into human signoff. Produce the gate counts above before describing
the run as complete. This document makes no data, manifest, deployment, or UI
changes.
