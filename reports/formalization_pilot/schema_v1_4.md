# Claim record schema v1.3

Revised 2026-09-19 after batch 003. v1.2 plus:

- `evidence.supports` gains `marginal`: the paper's test gives .05 < p < .10
  (or a Bayesian P(delta) between .90 and .95) and the authors report an
  effect size or call it a trend. Rule C1 still files a null at the paper's
  alpha as `absence`; `marginal` is for items inside an ordinal or
  existence claim whose direction the authors assert.
- `domain.data_origin`: primary | secondary. Secondary = reanalysis of data
  collected for an earlier publication.
- Slicer: for PDF-derived texts, the abstract is located in the raw text
  and prepended when the unwrapped first line does not start with it.

## Abstract-only and title-only tiers (added after the full-text tiers, 2026-09-20)

- Evidence `source` gains the value `abstract` for records built from an
  abstract rather than a full text. Such records carry `tier`
  (`verified_abstract`, `stored_abstract`, `title_only`) next to `journal`.
- Abstract records have one study, `design.inference=[]`,
  `design.data_availability="abstract only"`, no statistics, no attrition
  note beyond "abstract only", and a standing gap
  `{"field":"statistics","lives_in":"full text"}`. Claim type is
  `existence` unless the abstract states a null (`absence`) or an
  "as a function of" relation (`parametric`). The claim statement is the
  abstract's concluding sentence(s) as printed.
- Title-only records have no study (`scope="none"`), an article kind
  guessed from the title, and a review flag of category `article_kind`.
- These records are a scripted first pass (`absrec.py`); the review queue
  is the place to correct kind, species, and claim type.

# v1.4 (2026-09-20, David's decisions after the coverage checkpoint)

- `domain.species` is a list of strings (was a string; semicolon lists
  split into elements). Empty list when no species is stated.
- `domain.n_unit` gains the value `other`, which requires
  `domain.n_unit_label` (free text: "brands", "selection lines", "data
  points from published studies", "simulated organisms", ...). Eleven
  full-text records use it.
- Reviews that report a new experiment stay `article_kind: "empirical"`
  with a note (rule confirmed; no field change).
- File names changed from `_v1.3.jsonl` to `_v1.4.jsonl`; all 11,359
  records were migrated in place. Library: `record_lib_v1_4.py`.
