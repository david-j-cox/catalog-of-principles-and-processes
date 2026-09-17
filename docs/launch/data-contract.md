# Data Contract

The legacy source is an array with an immutable UUID `id` on every record.
Publication follows the existing frontend's `Boolean(record.excluded)` rule:
nonempty reason strings and `true` are excluded. Empty strings, `false`, `null`,
or missing markers are included. Exclusion does not delete the source record.

## Static Projection

`catalog-index.json` is an array of flattened objects containing:

```text
id, _version, title, authors, journal, year, volume, issue, pages, url,
process, processes, principles, signoffs, legacy_review_count, reviewed,
ai-reviewed, ai-signoffs, needs-human
```

`_version` starts at `1`. Citation values and separate process/principle arrays
remain as supplied; missing arrays use the existing frontend's process fallback.
The release tools do not reclassify labels. Bibliographic filters retain volume,
issue, year, journal, and author metadata. Abstracts and equations are absent.

`signoffs` is `[]` and `reviewed` is `false`: the initial export makes no new
authenticated review claims. `legacy_review_count` is the original signoff
array's length, including duplicates. Existing AI fields and `needs-human` are
preserved with false/zero defaults when absent. This keeps source AI work
distinguishable from authenticated human review.

Each `articles/<id>.json` contains the full original record plus these computed
review fields and `_version`. Original `signoffs` moves to `legacy_signoffs`;
original `reviewed` moves to `legacy_reviewed` (null when absent). All other
source/provenance fields, including original exclusion reasons where present,
are retained. These legacy names were already public; they are not authenticated
reviews. Reserved export fields in raw input are rejected to prevent an exported
record from accidentally being imported again as original legacy data.

`catalog-search.json` is an array of `{id,text}`. `text` is the lowercased,
space-joined title, authors, journal, process, processes, principles, abstract,
static/recursive equations, and their definitions. It never includes provenance,
legacy names, arbitrary extra fields, or private profile material. Its ID set
must exactly match the index and article files. In readonly mode the browser
loads it on first typed search. The initial index remains lightweight.

## Live Transition

Once live, the DB API supplies current index, article and review state, and
`/api/search` supplies search results. Static files represent a named historical
snapshot. Do not merge an old static review state into a newer DB article, or
silently fall back to it during a live API failure. An intentional readonly
rollback must disclose its snapshot version and suspend contributions.

Startup must receive a valid explicit mode from `/api/config`. An unavailable
or malformed configuration, including HTTP 503, is surfaced as an error without
an implicit static fallback. Deliberately bare static archives use the explicit
`?snapshot=1` selection and a persistent "Archived snapshot" banner. That mode
disables live reads and contributions; it is not an automatic recovery path.

`build.mjs` accepts the legacy source only. It is not an exporter for live
authenticated reviews. A future live archival export needs the DB's approved
public projection and a separate versioned contract. Never feed a private table
dump into the static builder.

## Confirmed Import

The DB agent confirmed the contract in `supabase/README.md`. The migration at
`supabase/migrations/202609120001_catalog.sql` defines
`catalog_private.seed_catalog(p_records jsonb)`. It accepts the complete raw
legacy array, including excluded records, as the trusted database owner; it
returns `inserted` and `skipped` counts. It creates version-1 articles and import
revisions, preserves legacy provenance separately, and creates no authenticated
reviews. Repeating identical source skips existing imports; differing data or a
subsequent article version causes a conflict rather than an overwrite.

The final seed function preserves the raw signoff array length, including
duplicates/blanks, and matches exclusion truthiness even for the nonempty string
`"false"`. All current source fields are supported. Empty citation URLs and
author placeholders are retained. Unknown fields fail import rather than being
discarded. The full static projection remains broader for future provenance
fields; review any addition against the DB import allowlist before importing it.
The confirmed source fields include `source`, `provenance`, `ai-provenance`,
`ai-review-history`, and `source-provenance`; those support object, array or
string values under DB validation and remain excluded from the lazy search text.

The original `needs-human` flag stays in `legacy_provenance`. The final live
contract uses that explicit request flag or an accepted current-version
`disagree`/`insufficient` review to request a human check. Fewer than three
agreements alone do not set it. The static export preserves the legacy request
flag because it contains no new authenticated reviews. Main and the DB agent
own the final live projection and its regression checks.

Live `signoffs` contains current accepted review IDs, not authentication UUIDs.
Opted-in contributor listings use a separate profile public ID. Full live
details retain `legacy_signoffs`, `legacy_reviewed`, selected legacy attribution,
and approved public source/AI provenance; revisions include approved content for
inspection. Public names still require the applicable attribution policy.

The owner-only function is `SECURITY INVOKER`. Limits are 20,000 records and
128 MiB of PostgreSQL JSONB text per call, and 512 KiB per record. A single
failed call rolls back all records in that call. Exact repeats at version 1
skip; differences or later versions raise `23505`. The seed creates neither
profiles, moderator memberships, proposals nor authenticated reviews.

`tools/release/prepare-import.mjs` now generates executable SQL for this exact
contract. Its default transaction ends with `ROLLBACK`; `--mode commit` produces
an import transaction. Generation never contacts a database, never prints the
source payload, and refuses existing output files. It checks raw validation,
inventory, import field names, and compact JSON size; PostgreSQL additionally
enforces its exact JSONB-text and per-field limits. See [recovery](recovery.md)
for execution and verification. A prepared SQL artifact is not an executed
import or a tested database restore.
