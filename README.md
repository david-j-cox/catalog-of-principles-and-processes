# Behavioral Process Catalog

A community catalog of behavioral processes and principles in JEAB,
Behavioural Processes, and JEP: Animal Learning & Cognition.

The working question is: *What is the total set of processes that combine to
create a behavioral system?* The catalog makes classifications inspectable,
correctable, and attributable. AI coding is a starting point, not evidence of
scientific accuracy or a substitute for reading the source.

## Current Status

The source contains **11,920 records**, of which **11,089 are included in the
public catalog** and 831 are retained as excluded records (40 of them ingestion duplicates marked on 2026-09-21). The map, table,
search, and statistics use the same included set. Every record has a persistent
UUID. Missing abstracts and uncertain classifications remain visible as such.

This checkout contains the new moderated contribution system. It is **not yet
a configured public service**. Without a backend, builds are read-only. The
[existing GitHub Pages site](https://david-j-cox.github.io/catalog-of-principles-and-processes/)
is the prior deployment; changing local files does not update it.

GitHub remains the home for code, review, issues, and reproducible releases.
The new serving architecture is a same-origin Cloudflare Worker with static
assets and Supabase Auth/PostgreSQL. GitHub Pages alone cannot run that backend.
Accounts, domain, email delivery, privacy decisions, and a real-user pilot must
be completed before enabling public contributions. See the
[launch checklist](docs/launch/checklist.md).

The selected website deployment name is
`catalog-of-behavioral-principles-and-processes`. The full public URL remains
pending hosting-account setup; this name is not a registered domain or live address.
Public contact: [cox.david.j@gmail.com](mailto:cox.david.j@gmail.com).

## Browse and Contribute

1. Open the Map of Articles or search/filter the Catalog Database.
2. Select an article to inspect its citation, tags, available text, equations,
   review evidence, and revision history.
3. On a configured deployment, sign in with an emailed code. An optional GitHub
   OAuth provider can be enabled by the operator. No personal access token is
   needed. Browsing does not require an account.
4. Suggest a correction or review the **specific version** you inspected.
   Record the source URL, evidence basis, location, and reasoning. Reviews can
   agree, disagree, or record insufficient evidence. Agreement requires full-text
   inspection. An abstract-only assessment is not full-text verification.
5. Track the pending/accepted/rejected receipt in My contributions. A separate
   moderator decides; submitted changes do not immediately rewrite public data.

Accepted edits create a new version. Old reviews remain in history but do not
endorse changed content. Three distinct accepted agreements mark a participation
milestone, not proof of truth. Historical signoffs are retained separately and
do not count as new authenticated reviews. Opted-in contributor names receive
credit for accepted work; submission volume alone earns no credit.

## Local Development

Use Node.js 24 LTS and npm:

```sh
npm ci
npm run build
npm run dev
```

Wrangler serves the development environment at `http://127.0.0.1:8787`.
Without local Supabase configuration it remains read-only. See
[Worker configuration](worker/README.md) for the exact variables and redirect
settings. Keep credentials in ignored local configuration or the hosting
provider's secret store, never in browser storage or the repository.

For a **read-only Node preview** if the Cloudflare emulator is unavailable:

```sh
npm run preview
```

This serves `http://127.0.0.1:8788` through the real Worker handler with a local
asset adapter. It does not emulate Cloudflare bindings or Supabase, and cannot
prove a live deployment works. Do not open the source `index.html` directly:
the app fetches generated index and article files over HTTP.

On a deliberately static archive host with no Worker, open `?snapshot=1` to
select the labeled read-only snapshot. Live API/configuration failures never
silently switch readers to historical data.

The repeatable build replaces only a verified generated `dist` directory.
`npm run build:release -- --out /absolute/fresh/directory` creates an immutable
snapshot and refuses existing output. Never deploy the repository root: it
contains private operational material and source-only files.

## Verification

```sh
npm test
npm run validate
npm run test:database
npx playwright install chromium
npm run test:browser
npm run deploy:check
```

Database tests require PostgreSQL binaries and use a disposable local database,
not a configured production database. They exercise permissions, concurrency,
idempotency, full-corpus import, and restoration. Browser checks use the
read-only Worker adapter plus explicitly mocked signed-in UI flows. Hosted
Supabase/PostgREST, actual email delivery, and Cloudflare deployment require
separate staging checks. CI performs no deployment.

Production preflight intentionally fails until required configuration and the
privacy gate are complete. `npm run deploy` additionally builds/verifies the
snapshot before invoking Wrangler. Run it only after the documented release
gates and operator approval; it is not needed for local work.

## Data and Operations

- [Data and snapshot contract](docs/launch/data-contract.md)
- [Database RPCs and import rules](supabase/README.md)
- [Deployment setup](docs/launch/deployment.md)
- [Backup and recovery](docs/launch/recovery.md)
- [Moderation and scientific governance](docs/launch/governance.md)
- [Pilot protocol](docs/launch/pilot.md)
- [Archiving and citation](docs/launch/archive.md)

`data.json` is the initial legacy source, not a live database backup. Importing
it preserves scientific fields, legacy provenance, exclusions, and UUIDs without
inventing authenticated reviews. Live state includes profiles, proposals,
reviews, and revisions and needs a private database backup. Static release
manifests include file digests and inventory checks. Do not archive private
backups, authentication material, or unpublished contribution records publicly.

## Rights and Citation

The prior README declared MIT for the software. Confirm the applicable copyright
notice before formalizing a release license. Software rights do not grant rights
to publishers' abstracts, articles, or other third-party material. Data and new
contribution terms require a separate documented decision before public launch.

Archive the approved public release with its actual authors, version, date, and
repository URL; add an archive DOI only after one is issued. The manuscript's
workflow description and screenshots must be updated to the deployed version
before submission. No production URL or DOI for the new service is implied here.
