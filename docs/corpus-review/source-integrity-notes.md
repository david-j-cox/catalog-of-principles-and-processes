# Source Identity Follow-Up

September 13, 2026. Non-destructive inventory checks against source SHA-256
54864f3eaf701f55c700660258b776521b46d55e9daa51f1fb6b92f23192823f.
The review denominator remains all 11,920 records, not a claimed count of
11,920 distinct scientific articles. No records have been merged or deleted.

One duplicate DOI group was found among 8,310 DOI keys extracted from catalog
URLs (decoded pathname, case normalized). Both records point to
10.1901/jeab.1958.1-145:

- fe214c6b-932b-4b1e-a52c-af2fc3a5d8d7
- da79081c-21f8-4b1b-aab8-e00147ed403a

A title/year screen (Unicode normalization, case-folding and removal of
non-letter/non-number characters) identified 39 candidate pairs, including
DOI-versus-PMC versions. Generic repeated titles are not necessarily duplicates;
this is a candidate screen, not a verified deduplicated denominator. Examples
include the 1958 extended-exposure fixed-interval article, the 1960 pre-time-out
stimulus article, and several 1965 technical reports. One apparent title pair
has different DOI suffixes (1-67 versus 1-67o) and requires primary-record review.

Maintain all UUIDs and provenance while resolving identity. Do not infer shared
scientific labels from title similarity, transfer human signoffs between IDs,
or remove an entry to make a coverage counter match. Before any catalog cleanup,
match primary identifiers and citations, distinguish corrections/versions from
duplicates, and document the approved merge with preserved record history.

Title extraction differences can also cause conservative retrieval failures.
The collector requires both an identifier and consistent title. A failed match
needs source-identity follow-up; it is not evidence that an article is irrelevant
or does not contain a behavioral process.
