# Citation Reconciliation

Later source update: the author supplied local JEAB PDFs. Parent opened the
original first pages for all three records below; each visually confirms the
catalog/Crossref title wording and authors. The source-specific variant question
therefore no longer needs a title-page lookup. Their complete scientific review
still requires verified whole-article evidence and fresh dependent A/B/C; do not
relax matching globally or treat title confirmation as coding completion. See
[source-access.md](source-access.md). The findings below preserve the earlier
metadata-only stage of this investigation.

September 13, 2026. Parent compared three flagged records against freshly fetched
Crossref deposits and Europe PMC core metadata. Six HTTP 200 responses, actual
retrieval times, complete parsed metadata and response hashes are preserved in
the run's `followup-citations/` directory. These checks concern bibliographic
identity, not full-text access or scientific labels.

## Findings

| Record / DOI suffix | Crossref deposit | Europe PMC metadata | Disposition |
| --- | --- | --- | --- |
| `6438736a-f9f7-4781-a7c7-11ba48e3a6bd` / `1-25` | Title agrees with the catalog's "Fixed-Interval Schedules" wording; author Sidney W. Bijou; JEAB 1(1), 1958, 25-29. Superscript footnote markers are present in deposited markup. | Uses "Fixed-interval Reinforcement"; same DOI, author, journal, year, volume, issue and pages; PMC1403884. | Do not replace the catalog title merely to satisfy the index. This is a cross-source title variant with corroborating citation fields, not proof of a catalog mistake. |
| `929e8c9c-f0d2-45cf-964a-996e323b9130` / `1-57` | Title agrees with "A Device for Measuring and Programming the Speed of Execution of a Single Response"; James A. Dinsmoor; JEAB 1(1), 1958, 57-58. | Uses "A Simple System for Recording and Programming the Speed of Wheel Turning"; same DOI, author, journal, year, volume, issue and pages; PMC1403880. | Preserve catalog title; the missing space in PROGRAMMINGTHE is a separate formatting candidate. Do not treat the very different index wording as the preferred title without original-page inspection. |
| `6e559925-9b44-4b82-ae06-a26b6d0874c2` / `1-69` | Agrees with the catalog's "Gastroduodenal Ulcers" title and all four authors; JEAB 1(1), 1958, 69-72. | Search metadata also agrees on Gastroduodenal and authors/year/volume/pages; the earlier NCBI XML response used "Duodenal Ulcers". | Preserve catalog wording. The conflict is between primary metadata routes, not evidence that the catalog title is wrong. |

Crossref source records: [Bijou](https://api.crossref.org/works/10.1901%2Fjeab.1958.1-25),
[Dinsmoor](https://api.crossref.org/works/10.1901%2Fjeab.1958.1-57),
[Brady and colleagues](https://api.crossref.org/works/10.1901%2Fjeab.1958.1-69).
The paired Europe PMC URLs and metadata are in the saved response receipts.

## Review Consequences

No original title, author list, identifier, evidence packet or review was changed.
There is now corroboration for specific cross-source citation variants, but no
new readable body and no clearance of scientific/source-access holds. Do not
relax global title matching, substitute a title from a search result, infer that
the original stored summary is verified, or apply aliases to unrelated records.

A future identity-reconciliation mechanism must preserve the original citation,
explicit source-specific variants, all matched DOI/PMCID/author/year/page fields,
supporting receipts and parent decision. Any new content still needs a linked
evidence revision and fresh dependent A/B/C review. Original-page confirmation
is particularly important when words differ substantively rather than by typed
footnote markup. This report resolves the mistaken assumption that an index
title mismatch necessarily means the catalog needs correction; it does not claim
the source-access task is finished.
