# Additional Source Routes

September 13, 2026. The author supplied `/Users/davidjcox/Dropbox/Articles/JEAB/`,
reported a personal Wiley journal subscription, and suggested OpenAlex and PubMed.
This authorizes source research, not purchases, password inspection, bulk publisher
scraping, or publication of copyrighted PDFs. Keep source files and extracts in
the private ignored review area, not the website or a Git commit.

## Local Library

`local-pdfs/inventory-20260913.json` in the main run records 832 files, 686 distinct
nonempty PDF byte hashes, 145 byte-identical extra copies, and one zero-byte file.
These are file counts, not unique-paper counts. Filename/header matching produced
305 candidate catalog UUIDs; none is an automatically verified identity. Some
matches are merely references within another article. The empty file is the 2000
Machado and Guilhardi psychometric-function paper in Volume 74, Issue 1.

`tools/corpus/local-pdfs.mjs` inventories and hashes files, extracts two-page
discovery headers, and can extract all PDF text pages. It does not classify or
verify identities. Extraction errors and duplicate copies remain in the inventory.
Publisher article DOI/title XMP parsing supports namespace-aware elements and
attributes; unrelated DOIs, journal DOIs and bibliography entries are not identity.

Before admitting a local PDF, inspect the complete relevant pages and text layer.
Record actual readability and identity verification, not a title/page-count guess.
`local-pdfs/body-inspections-20260913.json` preserves the first completed
inspection: the ten-page Herrnstein and Morse conjunctive-schedule paper.
The preserved v2 list adds Azrin's five-page punishment paper, Bijou's five-page
extinction paper, and Dinsmoor's two-page device note. The current
`local-pdfs/body-inspections-20260913-v3.json` preserves seven complete inspections,
adding Kelleher/Cook (nine pages), Hoffman/Fleshler (six), and Valenstein (seven).
The current `local-pdfs/body-inspections-20260913-v5.json` contains nine, adding
Weissman's17page drug study and Weiss/Laties's22page titration study (v4 added
Weissman alone). All nine now have fresh A/B/C versions in the main or linked run;
source inspection is not scientific acceptance. Kelleher/Cook, Valenstein and
Weissman required separate C rechecks. Parent has read all nine original papers;
the reviewers received full text, not page images. Check current-run.json for
the selected C revisions and newer parent-quality holds before scientific use.
Receipts bind article UUID/source hash, PDF byte hash, extraction text hash,
inspector and every inspected page. Preserve old receipt lists; save an expanded
version under a new filename and update current-run.json. Never generate approval
receipts for uninspected files, use old coding as source evidence, or supply a
shared scientific summary to blind reviewers.

`source-first.mjs` requires this inspection plus matching publisher article DOI,
title, first-page title and complete citation page extent. When actual visual
inspection finds that title footnotes have damaged extraction order, an optional
`first_page_title` receipt records `method: rendered_original_page`, `page: 1`,
the exact `transcription` without footnote markers, and a nonempty `reason`.
This is bound to the same article/PDF/extraction hashes and full-body inspection.
It cannot replace or relax publisher DOI/title agreement, page extent, or the
final PDF rehash. The original extraction stays unchanged. Bijou's title-footnote
case passed this narrow route after parent viewing of all original pages; the
earlier blocked receipt remains preserved. It rejects conflicts,
changed files, uninspected bodies and incomplete extraction. A matching PDF that
still needs body inspection stops the cycle before evidence persistence or AI
coding; the parent should perform that source check and resume the saved plan.
Missing metadata, citation defects, PMCID-only references, scans or ambiguous
versions require documented source-specific reconciliation, not global matching
relaxation. Title-only text and page numbers cannot count as a readable body.

## API Roles

- Europe PMC and PMC E-Utilities remain primary source routes. PubMed supplements
  them with identifier-verified primary abstracts, not full text.
- PubMed adapter: `tools/corpus/pubmed.mjs`. At most two requests per paper, bounded
  bytes/time, no redirects, no credentials, no title-only search; exact title and
  identifiers required. Actual hashes and HTTP/parse outcomes are preserved.
- All NCBI starts now use at least one-second spacing. A live four-request probe
  initially received one 429 despite 350 ms pacing. The one permitted slower retry
  succeeded: PMID 20676266 yielded its verified risky-choice abstract. The earlier
  failure remains saved. The 1958 conjunctive paper's PMID 13906871 was verified
  but has no PubMed abstract. Do not relabel transient failure as missing science.
- OpenAlex was successfully tested with two free DOI singleton lookups. It supplied
  publisher, PubMed and repository location leads for both early JEAB papers.
  Those leads and its reconstructed abstracts are not primary coding evidence.
  Its OA flag with a null license is not a reuse license. No content API downloads,
  purchases or credential changes were made. Further discovery and source retrieval
  must remain bounded and respect the selected host's documented access route.
- A targeted PMC EFetch metadata response for conference UUID
  `54d6dcac-da43-410d-aee3-706b19d81cac` confirmed PMCID1403951, publisher DOI
  `10.1901/jeab.1959.2-249`, exact indexed title and citation. The response had
  neither body nor abstract prose and explicitly restricted full-text XML
  downloading. The local20page PDF still differs from the indexed249-269extent;
  no source admission or review was made. Preserve the raw response and separate
  partial-reconciliation receipt in `followup-citations/`. Initial sandbox DNS
  failure and one authorized successful retry are distinct attempts. No new
  OpenAlex request or Wiley login was needed for this check.
- A Wiley subscriber login does not by itself settle automated text-mining access.
  Use the documented TDM route and applicable access agreement if needed. Do not
  read saved passwords, reuse browser sessions, purchase access or accept licensing
  terms on the author's behalf without the necessary authorization.

Official references: [NCBI E-Utilities](https://www.ncbi.nlm.nih.gov/books/NBK25497/),
[OpenAlex authentication](https://help.openalex.org/api/authentication/),
[OpenAlex singletons](https://help.openalex.org/api/get-single-entities/),
[OpenAlex full text](https://help.openalex.org/access/fulltext/),
[Wiley TDM](https://onlinelibrary.wiley.com/library-info/resources/text-and-datamining).

## Continue Source First

Use this wrapper for NEW main-run cycles after preparing body-inspection receipts:

```text
node tools/corpus/source-first-cycle.mjs --run-dir reports/corpus-review/corpus-v1-2026-09-13 --inventory reports/corpus-review/corpus-v1-2026-09-13/local-pdfs/inventory-20260913.json --inspections reports/corpus-review/corpus-v1-2026-09-13/local-pdfs/body-inspections-20260913-v5.json --max-articles BOUND --ids PREPARED_UUIDS
```

Replace BOUND and PREPARED_UUIDS with an actual bounded prepared selection after
deriving live status; they are deliberately not executable placeholders. All nine
v5sources have A/B/C, and no further local bodies are prepared at this checkpoint.
The next candidate leads include Green/Sanders/Squier
`d257a314-64cc-4491-b063-7cafabeb49ba`, Blough
`3dcd32f9-dc81-42b6-a32b-dec2cbabf1eb`, and Schlosberg
`9d5d8c27-5afa-409f-860b-0fcadd23dd59`. Inventory hits and apparent citation spans
are not verified identities or body inspections. Some frozen titles have damaged
spacing/footnotes; use documented reconciliation, not silent citation editing.
Other local bodies still require actual inspection. Increase
the bound only when actual packet sizes permit it. Add `--resume-cycle`
with the actual saved plan and preserve its original bound for interrupted work.
For a targeted linked-source upgrade, supply `--ids` with the intended manifest
UUIDs, including when resuming its plan. This narrows work selection only; it does
not alter the frozen denominator or any article's public exclusion status. Record
each new upgrade target in a separate immutable plan/receipt; do not revise an old
target list or launch an untargeted wholesale pass in the linked run.
The wrapper uses the existing immutable cycle/ledger and fresh A/B/C machinery.
It tries inspected local text first, then existing primary routes, then PubMed
when no verified primary text/abstract was found. PubMed shares NCBI pacing with
the primary collector. No OpenAlex or Wiley bulk retrieval is enabled by default.
Operational failures, service-error XML, missing body inspections and truncated
responses stop before incomplete evidence becomes an immutable review input.

Sealed earlier evidence is never replaced. A local-source improvement for an
already-reviewed UUID needs a linked new evidence run and fresh A/B/C. The first
such run is `reports/corpus-review/corpus-v1-local-2026-09-13`, run ID
`d58b65d5-efbc-402d-a050-846feb3eedc5`, with the same frozen 11,920-record snapshot.
Its initial target list contains only UUID `2f6a2468-e76e-4d8e-aba3-a8413965aec6`; do not
edit that immutable plan or start a second wholesale corpus pass there. That C was
initially parent-checked provisional: six processes, two measures, no principles.
A newer cross-record criteria audit has placed it on hold for a targeted recheck;
see current-run.json. The original result rejected two B labels
and retained source/codebook limitations. All ten original PDF pages and seven
figures were parent-inspected. The independent reviewers received full text but
not page images; do not claim independent visual review or upgrade to supported.
Parent receipt: `assignments/parent-verification.json` within that linked run.

A separate immutable plan, `source-upgrade-plan-bijou-dinsmoor-20260913.json`,
targets two more already-reviewed UUIDs in the linked run. Fresh A/B/C completed
on both full texts. Parent read all seven original pages and required fresh C
rechecks on the same evidence and exact A/B. Both selected revisions are
needs_human. See `assignments/bijou-dinsmoor-parent-verification-20260913.json`.
The main run likewise preserves a parent-requested Azrin C revision separately
from its original C. Revisions live in each run's `review-revisions/C/` and are
explicitly selected by path/hash in current-run.json. They do not overwrite
original reviews or add new UUIDs. Hoffman/Fleshler's original C records
provisional after parent inspection of all six pages and five figures, but its
disposition is now on hold for recheck under the central taxonomy-gap rule.

The main run now has88valid A/B/C records, not88fully coded papers: native
0supported,7provisional,81needs_human and11,832pending. Selected C revisions change
those recorded dispositions; consult progress.md and the final validated recount,
not the native totals alone. Four older selected proposals have new targeted
recheck holds, which are separate from immutable recorded disposition counts.
All three linked upgrades concern existing UUIDs and add no distinct articles.
No results were published, no human signoffs changed, and the original data hash
is unchanged. The independent software review and passing tests do not measure
scientific accuracy. Continue actual source recovery and reviews, not just counts.
