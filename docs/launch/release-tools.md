# Local Release Tools

Run from the repository root with Node 22 or later. Data, build, import generation
and verification scripts use only Node builtins and do not connect to services.
Main owns package scripts and frontend integration; the direct commands below
do not require npm dependencies. The separate deployment wrapper uses the
project's installed Worker and Wrangler dependencies for offline preflight.

```sh
node --test tools/release/*.test.mjs
node tools/release/validate-data.mjs --expected-count 11920
node tools/release/build.mjs --snapshot-version pilot-candidate-1
node tools/release/verify-snapshot.mjs --dir dist --source data.json
```

The initial source inventory is 11,920 records, of which 560 have a truthy
`excluded` marker. These numbers are a checkpoint, not a permanent constraint.
Use an updated, reviewed `--expected-count` when the source inventory changes.
The validator reports critical schema/UUID/duplicate-ID errors separately from
warnings about citation duplicates and legacy review inconsistencies. Row
positions are zero-based. It does not decide whether a scientific label is right.

The builder requires IDs already present in the source. It never generates IDs,
edits data, or copies the source file into the release. All records, including
excluded records, are validated. Only nonexcluded records enter the index,
search asset, and article directory.

The approved frontend files are `index.html`, `styles.css`, `script.js`,
`catalog-integrity.js`, `community.js`, `math-config.js`, `article-popup.js`, and
`privacy.html`. The page script order is integrity, community, script, popup;
main owns that integration. No `security.txt` is currently approved.
Every approved file must exist and be a regular file. A newly required asset
needs main's confirmation and an explicit allowlist change in `common.mjs`.
Directories, docs, reports, `.validation`, environment files, source data and
unlisted files are never recursively copied. Symlinks are rejected.

The generated files are `catalog-index.json`, `catalog-search.json`,
`articles/<uuid>.json`, and `manifest.json`. The manifest records source and
publication counts, legacy review counts, byte totals, SHA-256 hashes, and the
snapshot version. `index_bytes` and `search_bytes` are actual UTF-8 bytes, before
HTTP compression. `total_without_manifest` excludes the manifest itself to avoid
a circular digest. The returned `manifest_sha256` covers the manifest file.

Without `--snapshot-version`, the version is derived from the source digest and
all published file hashes. Identical source and assets produce identical output;
timestamps are deliberately absent. Record the build time and source commit in
the release log. A custom version should identify one immutable candidate.

Default limits are 16 MiB for the index, 64 MiB for search, and 2 MiB per full
article. Override with `--max-index-bytes`, `--max-search-bytes`, and
`--max-article-bytes` only after reviewing the increase. The current source
projection is about 5.6 MB for the initial index and 13.9 MB for lazy search.
Those are transfer-size estimates before compression, not measured load times.

The default destination is `dist`. The builder refuses an existing destination;
it never merges an old article directory into a new release. For repeated local
checks, pass a fresh external directory whose parent already exists:

```sh
node tools/release/build.mjs --out /tmp/catalog-candidate-2
node tools/release/verify-snapshot.mjs --dir /tmp/catalog-candidate-2 --source data.json
```

Only `dist` is allowed as a destination inside the source tree. Do not use an
unrelated source directory as output. A failed build cleans up only its own
temporary staging directory. Existing releases remain untouched.

For repeatable UI development, use the separate wrapper:

```sh
node tools/release/dev-build.mjs
```

`npm run build` now calls this wrapper; `npm run build:release` preserves
`build.mjs` for immutable candidates. The wrapper replaces only `dist` directly inside
the project root, and only after validating the existing manifest, every file,
and exact inventory. It rejects symlinks, manual edits and extra files. It builds
and verifies a staged replacement before moving the previous directory aside.
The previous release is rechecked, and only its verified files are removed.
An unrecognized directory is never recursively deleted. A failed candidate
preserves the old `dist`; an unexpected change during cleanup retains the old
directory and reports its path.

Concurrent wrapper calls are blocked by `.catalog-dev-build.lock`. After a
crash, inspect the process state and any `.catalog-dev-build-*` workspace before
removing an empty stale lock. An interrupted swap may leave the previous release
inside that workspace; verify it before manual recovery. This wrapper is for
local development, not a zero-downtime production deployment mechanism.

On a deliberately bare static host with no Worker `/api/config` endpoint, open
the page with `?snapshot=1` (or add `&snapshot=1` to an existing query). This is
an explicit archive selection and displays a persistent "Archived snapshot"
banner; live updates and contributions are disabled. A bare static page URL
without that selection no longer silently loads static data when configuration
is unavailable. Preserve the query before any fragment when sharing an archive
article link.

Normal startup requires a valid `/api/config` response explicitly selecting
`live` or `readonly`. A configuration 503, failed request or invalid response is
an error, not permission to fall back to a snapshot. The loopback preview below
supplies its own explicit readonly configuration and does not require the
archive query for normal use.

For a local readonly browser preview, use:

```sh
npm run preview
```

The underlying `tools/preview.mjs` adapter listens on loopback (default
`http://127.0.0.1:8788`) and calls the actual Worker `fetch` handler with local
assets in readonly mode. `PORT` can select another free port. Build first if
invoking the adapter directly with `node tools/preview.mjs`. It is useful for UI
and Playwright checks when `wrangler dev` cannot start.

Main observed local Wrangler 4.131.1/workerd startup failing with `EBADF`,
including Node 24/26 attempts. The Node adapter does not emulate Cloudflare.
Successful browser tests through it do not verify workerd, deployed bindings,
Cloudflare routing or hosted authentication. Main reported a successful bundle
dry run with a gzip size of 161.98 KiB. This checks packaging; track actual
Wrangler runtime/CI validation separately until it passes.

Record the returned manifest digest outside the release directory. At recovery
or archive handoff, compare against that trusted value:

```sh
node tools/release/verify-snapshot.mjs --dir /tmp/catalog-candidate-2 --expected-sha256 "$CATALOG_MANIFEST_SHA256"
```

Verification checks hashes, exact file inventory, public IDs, exclusions, review
fields, search text, and byte/count totals. `--source data.json` additionally
checks the original file hash and every published article's provenance. Without
a trusted digest, verification establishes internal consistency; an attacker
could replace both a file and its manifest. It does not test browser behavior,
auth configuration, rights to distribute text, or a database restore.
