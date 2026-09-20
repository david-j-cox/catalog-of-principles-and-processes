# Claim record schema v1

Revised 2026-09-19 from the eight failures in pilot 001 (see README.md).
Changes from v0 are marked [F#] with the failure number they answer.

## Record

    id, source_text, source_file, n, year, title
    article_kind      empirical | empirical+model | model-only | review |
                      methods | bibliometric | commentary | theoretical
                      [F1: gate. Non-empirical kinds have studies = [] and
                      at most one 'descriptive' claim.]
    studies[]         one per experiment or condition set
    disagreements[]   [F5] pairs of claim/evidence ids inside the paper that
                      point different ways, with a note
    gaps[]            [F8] {field, lives_in: table|figure|appendix|
                      supplement|not_reported, ref}
    notes[]

## Study

    label
    domain
      species, strain_sex, population
      n_enrolled, n_analyzed, attrition_note   [F7]
      response, motivating_operation, setting
    design
      level          within | between | mixed
      replication    {reversals, phases, conditions, sessions_per_condition,
                      exposures_per_subject}
      inference      list of: visual | per-subject-test | group-frequentist |
                      group-bayesian | permutation | model-fit   [F2]
      power_analysis {target_effect, n_required} or null
      data_availability  osf | supplement | on-request | none
    contingency
      procedure, manipulated[]
    theta                                       [F3, F6]
      kind           numeric | categorical | combinatorial | sequence | mixed
      values         {} (numeric: list per parameter; combinatorial: the
                      trained and tested sets; sequence: list of sequences)
      criterion      the mastery/yield criterion when claims depend on it
    claims[]

## Claim

    claim_id         paper-local, e.g. c1
    type             existence | absence | ordinal | parametric | invariance |
                     dynamic | equivalence | necessity | model-comparison |
                     descriptive                       [F1]
    statement        one sentence, formal where possible
    dv               the measure the claim is about, with its unit  [rec 14]
    quantifier       {stated: what authors assert, tested: the domain the
                      evidence covers}
    theta_ref        the subset of theta this claim spans
    evidence[]       one item per occasion x level              [F2, F4, F5]
      ev_id
      occasion       e.g. "first probe", "all probes", "P3 session 1"
      level          subject | group
      w              within-subject replications for this item (int or null)
      g              {k, n} subjects showing the relation, or null
      stat           {kind, value, df, p, bf, ci, r2, ...} or null
      magnitude      raw numbers as reported, string
      source         text | table | figure | appendix | supplement
      supports       yes | no | mixed
    provenance       section / figure / table

## Rules

- A field that the paper does not give is null, and a gaps[] entry names
  where it might live. No imputation.
- One claim may hold both a group-level evidence item and a per-subject
  item; they are not merged.
- A claim's `supports: no` item is retained even when the authors discount
  it (rec 17).
