# Release Archive and Domain Migration

This is a publication procedure to review before execution. No GitHub release,
Zenodo deposit, DOI, domain registration or deployment is created by these tools.

## Prepare the Archive

Freeze a candidate commit and record its source hash, snapshot version and
trusted manifest digest. Verify the built directory against both the manifest
and source before packaging. Keep private DB backups and authentication material
in the restricted recovery system, outside the public artifact set.

```sh
node tools/release/verify-snapshot.mjs --dir "$CATALOG_SNAPSHOT_DIR" --source data.json --expected-sha256 "$CATALOG_MANIFEST_SHA256"
tar -czf "$CATALOG_PUBLIC_ARCHIVE" -C "$CATALOG_SNAPSHOT_DIR" .
shasum -a 256 "$CATALOG_PUBLIC_ARCHIVE"
```

Use a new archive filename outside the snapshot directory. Freeze the directory
between verification and packaging. Extract into a new temporary directory and
run `verify-snapshot.mjs` there with the same pinned digest. Record the archive
digest independently. Byte-identical tar files are not promised; the manifest
verifies the extracted payload independent of archive metadata.

For a bare static archive host without a Worker, link to the page with
`?snapshot=1` so readers explicitly select the archive. Keep that parameter when
sharing article links. The persistent "Archived snapshot" banner must remain
visible, and live updates/contributions must stay disabled. Without this query,
a missing or failed `/api/config` endpoint is a startup error. A live service's
configuration failure must never silently masquerade as an archive read.

Review rights at the file/field level. The initial snapshot includes article
abstracts and equations, so an open code license alone is insufficient to
authorize its redistribution. Record permitted reuse, third-party limitations,
and a removal/correction contact. If rights remain unresolved, withhold the
affected data artifact until an approved distribution plan exists.

## GitHub and Zenodo

Prepare release notes with the exact commit/tag, source coverage and exclusions,
changes from the previous version, known limitations, coding/review definitions,
validation results, archive hashes and reproduction commands. State that legacy
signoffs and AI flags do not count toward new authenticated review milestones.
Credit only confirmed contributors; authorship order and attribution are author
decisions. Do not assign a license to third-party material by inference.

After approval, the operator creates an immutable GitHub release and uploads only
reviewed public artifacts. Prepare a Zenodo draft with the same version and
checksums; inspect repository integration settings so unrelated files or private
material cannot be deposited automatically. Enter the approved title, authors,
description, rights and related identifiers. Verify the draft before publishing.
Record an actual DOI only once the repository has issued it; never invent one.
Use repository versioning for later corrections and record both version-specific
and collection-level identifiers if supplied by the archive service.

Retain the build instructions, manifest and field definitions with the archival
record. The public archive is for inspection and citation, not a backup of live
accounts or contribution queues. After live launch, use an approved DB public
export to archive current contributions; rebuilding the legacy source does not
capture them.

## Domain Transition

The website deployment name is `catalog-of-behavioral-principles-and-processes`;
the full pilot URL and any custom domain remain pending. A provider-supplied free
pilot address may be evaluated first; purchasing a custom domain is optional.
The steps below apply when changing an existing origin, not as a requirement
to buy a domain before a pilot. Confirm the selected pilot origin separately
from the selected public contact (`cox.david.j@gmail.com`) and still-pending privacy decisions.

Confirm who controls the old and new domains and their hosting configuration.
Do not announce a new canonical address until ownership and routing work. Make
a path map for the home page, article UUID links, privacy page, API routes and
static assets, including any old repository subpath.

Rehearse on an isolated origin: relative asset resolution, TLS, canonical/share
URLs, auth redirect allowlists, OAuth/magic-link callbacks, cookie scope, CSRF
origin checks, email links, caching and logout. Expect some users to need a fresh
login when the origin changes; never copy session tokens between domains.
Keep archive identifiers and historical snapshot links stable.

At the approved transition, coordinate DNS, hosting routes, auth callback
settings and canonical metadata. Configure redirects for supported old URLs
only after testing their destinations, and keep the old domain under controlled
ownership for the agreed transition period. Duration, cost and responsibility
are business decisions. Verify article links, search, privacy text and an
authorized contribution through the new origin. Record actual results and keep
the previous origin configuration available for the tested rollback procedure.
