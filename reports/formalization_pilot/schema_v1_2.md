# Claim record schema v1.2

Revised 2026-09-19 after batch 002. v1.1 plus the rules below. Each rule
replaces a class of review flags with a default; flags are now raised only
when the rule does not decide the case.

## Domain (v1.2 additions)

    domain.kind         organism | human | simulated
    domain.preparation  laboratory | translational-clinical | hypothetical |
                        survey | field
    domain.n_unit       participants | participant-condition-exposures |
                        pairs | sessions
                        (what n_enrolled / n_analyzed count)

Rule D1. Hypothetical-choice and survey studies stay in the corpus with
`preparation` = hypothetical or survey. Coverage queries can filter on it.
Rule D2. Simulated agents are allowed with `kind` = simulated; they never
count toward organism-level generality.
Rule D3. When participants are recycled across experiments or analysis is
restricted to a subset (e.g., "successful pairs"), `n_unit` says what was
counted and `attrition_note` says why the subset exists.

## Article kind gate

Rule A1. `empirical` and `empirical+model` always enter the claim corpus.
Rule A2. `methods`, `tutorial`, `review`, `bibliometric`, `commentary`,
`theoretical` enter only if they report new organism data; then they keep
their kind and their claims are tagged `scope: validation`.
Rule A3. Model-only papers (`model-only`) enter with claims of type
`model-comparison` only.

## Claim types (v1.2 set, 11)

    existence | absence | ordinal | parametric | invariance | dynamic |
    history | equivalence | necessity | model-comparison | descriptive

`history`: an effect of the order or prior sequence of conditions (order
effects, hysteresis across ascending/descending series, behavioral history
effects). Previously filed under `dynamic`, which is now reserved for
within-trial or within-session time course.

Rule C1. A null result at the paper's own alpha is `absence`, with the
point estimate and p in `stat`. It is not an ordinal claim with
`supports: no`.
Rule C2. Several pairwise contrasts that answer one question (is strategy
X better than control) are one claim with one evidence item per contrast.
Contrasts that answer different questions are separate claims.
Rule C3. A fitted function with a reported fit statistic is `parametric`;
a stated match to a law without a fit statistic is `invariance`.
Rule C4. A demonstration that a procedure produces a performance is
`existence`, even when the performance is defined by a difference score
(e.g., symmetry as no-conflict minus conflict accuracy).

## Studies

Rule S1. One study per experiment. Exception: when more than four
experiments share one design and differ only in stimuli or participants,
one study with one evidence item per experiment, and `notes` says so.

## Evidence

Rule E1. Per-subject counts (g) are taken from the authors' prose or
per-subject tables. If the authors also give a summary table, it is a
second evidence item with `source: table`. If the two differ, add a
`disagreements[]` entry; neither is canonical.
Rule E2. Group-level items from prose describing a figure keep
`source: figure`; they are accepted, not flagged.
Rule E3. Occasion-dependent g (first probe vs sustained) is always two
items; the corpus reports both. Not flagged.
Rule E4. A statistical null with a visual claim of support from the
authors is two items (`supports: no`, `supports: yes`) plus a
`disagreements[]` entry. Not flagged.

## When to flag (v1.2)

Flag only: a claim that fits two types under the rules above; a domain the
vocabularies cannot express; an evidence value that could not be read at
all; a quantifier the authors state that the design cannot support; a
schema change proposal.
