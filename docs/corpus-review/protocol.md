# Whole-Corpus Review Protocol

Run contract v1, September 13, 2026 UTC. The author requested completion of the
entire corpus with adversarial scrutiny, prioritizing accuracy over speed.
This document is a protocol, not a claim that reviews are finished.

## Denominator and Evidence

Freeze all 11,920 UUID records, the taxonomy, this protocol, and the operational
codebook with SHA-256 digests. Include the 560 inherited exclusions. Neither
existing labels nor the earlier 480-record audited batch satisfies this new run.
Keep the original snapshot and all decisions; never overwrite scientific source
data or human reviews to make a coverage counter reach its target.

Working definition: a behavioral process is the series of actions or operations
that produces or maintains an environment-behavior pattern. Separate what was
arranged, what was measured, and what relation was actually reported. Principles
require evidence of a relation under stated conditions, not an inferred internal
mechanism. Measures, phenomena and models retain their declared taxonomy kinds.
These are working catalog rules, not a claim of field-wide consensus.

Use verified primary article content. Match a DOI/PMID/PMCID and consistent
citation before using a retrieved source. Title-only similarity, journal name,
old source maps, and previously generated summaries are not sufficient identity
or evidence. Do not silently substitute a different article or version.

Record every actual retrieval attempt, its result, time, resolved URL, source
identifier, source hash, and evidence gaps. Respect access restrictions and
provider rate limits. Do not bypass a paywall, disable TLS checks, bulk-download
unlicensed collections, or invent attempts. A failed request remains a retrieval
failure; it cannot be turned into an affirmative scientific classification.
Use additional legitimate primary routes when useful, including publisher,
PMC/Europe PMC and identified open repositories. No-PMC does not imply no source.

Evidence tiers:

- `full_text`: identity-verified readable article body, with actual methods and
  results inspected and limitations of extraction documented. A landing page or
  character count alone is not a full-text determination.
- `verified_abstract`: abstract retrieved from an identity-matched primary record.
  Only explicit operations/relations support provisional labels. Do not infer
  unreported procedures, absence, or exhaustive article coverage.
- `stored_abstract`: unverified catalog text; use as a retrieval lead, not a new
  source-supported label. Return an evidence request until verified.
- `title_only` or `unavailable`: no affirmative process/principle/topic labels.
  Return `needs_human` with actual attempts and a specific source-access next step.

Scanned or incomplete full text stays limited until its relevant pages can be
read. Inspect rendered pages for OCR-sensitive equations, tables and figures.
No equation absence claim is allowed from an abstract, keyword search alone,
or an inaccessible body. This run must not alter stored equations by inference.

## Three Required Stages

1. A independently reads a blind packet containing only identity metadata,
   admissible source content, codebook and this protocol. It extracts operations
   and labels without old tags, exclusion flags, signoffs or other reviews.
2. B independently reads the same blind material in a different agent context.
   It does not read A, legacy classifications, or a shared AI summary. Record
   accidental unblinding; invalidate and repeat that pass with a fresh reviewer.
3. C receives preserved A/B, the evidence and legacy fields. It adversarially
   checks EVERY proposed label, including A/B agreements, checks omissions and
   contradictory results, and records an adjudicated AI proposal or explicit
   deferral. It cites exact A/B result hashes. Its reviewer must differ from A/B.

C combines adversarial comparison and AI adjudication for this implementation.
Disputed scientific/scope/taxonomy judgments and changes to human-reviewed
content remain for qualified human adjudication; do not force a majority vote.
Different contexts are blind reviews, not statistically independent model
families. AI agreement is not a scientific accuracy estimate.

Each record must preserve its ID, article/source/taxonomy/protocol/codebook and
evidence hashes, reviewer identity, stage, evidence basis, empirical status,
decision, operations account, per-label evidence locators and reasoning, gaps
and exclusion rationale where relevant. C must explain substantive differences,
challenge plausible alternatives, and identify the evidence governing its
disposition. A bare "accept" or inherited confidence score is insufficient.

For every label state the experiment/phase, defining operation or result,
source locator and rationale. Distinguish focal, training and comparison uses.
Do not code an introduction/bibliography topic as a performed operation. Do not
assume reward delivery demonstrates reinforcement, a timing task demonstrates
discrimination, or a named phenomenon occurred when it was only tested. Include
null/contradictory results and multiple experiments. Empty categories are valid;
give the reason instead of filling a quota.

Use exact canonical names and kinds. The codebook contains working criteria,
not newly verified consensus definitions. A disputed/undocumented boundary is
an explicit taxonomy gap: do not force a label or silently change its kind.
Check relevant contrasts, specificity and parent/child co-tagging rather than
automatically adding parents. Put proposed new terms in notes for adjudication,
not in canonical arrays.

## Dispositions and Visibility

`supported` requires sufficient verified full text, reproducible evidence for
each claim, and no unresolved substantive contradiction. This means a supported
AI proposal about what a paper reports, not certification of that study.
`provisional` permits limited explicit verified-abstract support (or identified
full-text limitations); it must retain those limits. `needs_human` includes
missing source, ambiguous scope/taxonomy and unresolved interpretations.

An empirical article can have no supported canonical label. Reviews, mixed
articles, reanalyses, observational studies and modeling work must be assessed
from source, not title alone. Missing text or poor taxonomy fit never justifies
exclusion. Preserve existing visibility until an explicit source-backed decision
is independently approved; no AI run automatically deletes or hides records.
All proposed exclusions and conflicts with human contributions require human
review before publication.

## Integrity and Completion

Use immutable per-record artifacts, exact-retry-safe writes and source-bound
stage references. Hash/identity/schema failures, missing output, timeouts and
agent failures do not count as finished. Resume missing or invalid work from
the manifest, not the last array position or an optimistic batch total.
Changing evidence/codebook/protocol invalidates dependent results; never join
reviews performed under incompatible inputs.

Processing completion requires valid A, B and C results for EVERY manifest UUID.
Report supported, provisional, evidence-limited and disputed outcomes separately.
A corpus-wide processing pass can be complete while a source/human backlog
remains; that is not "fully source-coded" or "scientifically validated."
No promise of perfection, no conversion of AI outputs to human signoffs, and
no coloring unprocessed records purple.

Before promoting results, parent verification must check the exact denominator,
stage/reviewer independence, evidence identity, all result references, canonical
label kinds, sample source-to-claim traces across journals/eras/evidence tiers,
and every exclusion/human conflict. An identified systematic error triggers
review of all affected records, not just the sampled example. A separate blinded
human evaluation is needed for any quantitative scientific accuracy claim.

Validate the protocol on a diagnostic batch while preparing the whole queue;
that batch is not the endpoint. Address systematic failures, then keep processing
until the manifest is exhausted. Preserve an honest queue for evidence that
requires author/library access. Never obtain completion by bulk-generating
empty reviews for unread articles.
