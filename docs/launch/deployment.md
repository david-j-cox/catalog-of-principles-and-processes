# Deployment Gate

## December 4 staging release

The user-approved separate staging environment is deployed and verified at
https://catalog-of-behavioral-principles-and-processes-staging.behavioral-process-catalog.workers.dev
Worker version `cd086870-b396-4626-b1e9-539aa8290ed5`. Production and the older
preview were not redeployed. Staging uses READONLY_PREVIEW=true, PRIVACY_READY=false,
disabled GitHub/coding/validation and no Supabase bindings. Hosted schema setup
does not enable accounts or release the empty validation pool.

The verified release command was
`node tools/release/deploy.mjs --execute --env staging --allow-readonly`.
`node tests/hosted-preview.cjs <exact staging origin>` passed desktop/mobile API
and browser checks, including the closed validation page. Full observed evidence:
`evidence/hosted-setup-20261204.json`; see `verification.md` for limits and inputs.
The earlier pilot-origin/setup discussion below is historical and does not revoke
this completed narrow authorization or authorize later public activation.

## Release checks

`tools/release/deploy.mjs` runs the offline `validateDeploymentConfig` check from
`worker/preflight.mjs`. It defaults to checking only; it does not build or contact
a provider unless explicitly invoked with `--execute`. The deployment wrapper
uses the project's installed Wrangler parser for JSONC and environment
resolution. It installs no packages and accepts no arbitrary shell command.

```sh
node tools/release/deploy.mjs --check
node tools/release/deploy.mjs --check --env production
```

Use `--env` only for an environment actually defined in the Wrangler config.
With no selection, the top-level configuration is used. Production must have a
valid HTTPS `APP_ORIGIN`, the intended Worker entry point, `ASSETS` bound to the
project's generated `dist`, and `run_worker_first: true`. Live mode additionally
requires the Supabase URL, modern publishable key, declared auth rate limiter,
and `PRIVACY_READY=true`. A custom Wrangler build command is rejected because
this wrapper owns and verifies the build. Unknown or incomplete configuration
fails before a build or deployment starts.

The author selected `catalog-of-behavioral-principles-and-processes` as the
website deployment name on September 12, 2026. It is configured as the production
Worker name, with `-development` appended for local development. This selection
does not register a domain, reserve a provider address, or enable deployment.

The full pilot address still requires account setup. `APP_ORIGIN` means the exact HTTPS address
where participants will use the catalog; it does not require buying a domain.
A free provider-supplied address is an option to evaluate before a later custom
domain. Do not invent an origin or enable a hosting route merely to pass this
check. The public privacy/account contact is `cox.david.j@gmail.com`.
Operator identity, retention and request-handling decisions remain pending.

`PRIVACY_READY=true` is an operational attestation, not a substitute for a
completed notice. Finalize and publish the actual operator, monitored contact,
retention schedule and request/removal procedure first. Record the approving
decision and verify the runtime gate. The current placeholders do not establish
readiness. Other launch checks, provider setup and distribution rights remain
separate requirements even when preflight passes.

The wrapper reads only these application overrides from the process environment:
`ENVIRONMENT`, `APP_ORIGIN`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`,
`ENABLE_GITHUB_AUTH`, and `PRIVACY_READY`. Every checked override is passed to
Wrangler as an argument so validation and deployment use the same values.
Credential environment variables are not printed or copied into application
configuration. Configure provider credentials through the operator's existing
protected mechanism. Do not place service-role keys in application settings.

Main owns the package scripts and CI. The package commands are now wired as:

```text
npm run build -> node tools/release/dev-build.mjs
npm run deploy:check -> node tools/release/deploy.mjs --check
npm run deploy -> node tools/release/deploy.mjs --execute
```

An authorized operator invocation of `--execute` performs preflight, builds a
replacement with the dev wrapper, verifies the manifest and source, rechecks the
configuration digest, then runs the installed `wrangler deploy` without a shell
or an `npx` install. A failed build or changed configuration stops deployment.
Do not run development rebuilds concurrently with a production deployment;
freeze the release inputs and use the deployment pipeline's concurrency lock.

An intentional readonly production release requires `--allow-readonly` in
addition to `--execute`. It still requires a valid production origin and Worker
asset routing, and must keep registration/contributions disabled. This explicit
exception does not declare privacy readiness or permission to distribute data.

A Worker-backed readonly deployment returns explicit readonly configuration.
A bare static archive with no Worker instead requires `?snapshot=1` and displays
a persistent archive banner. Missing/failed configuration, including HTTP 503,
does not silently select static data. These modes must be chosen deliberately.

The wrapper's default checks and unit tests make no deployments. A successful
preflight checks configuration, not DNS, SMTP, provider permissions, database
contents, a completed restore, or the author's release approval.

The checked-in CI workflow runs tests, source/snapshot verification, database
checks, browser checks and a Wrangler bundle dry run. It does not deploy. A
workflow definition is not evidence of a successful CI run; record its actual
result separately.

## Authorized Read-Only Preview

The author approved a read-only phone preview on September 12, 2026 (New York):
https://catalog-of-behavioral-principles-and-processes-preview.behavioral-process-catalog.workers.dev

```sh
node tools/release/deploy.mjs --check --env preview --allow-readonly
node tools/release/deploy.mjs --execute --env preview --allow-readonly
node tests/hosted-preview.cjs https://catalog-of-behavioral-principles-and-processes-preview.behavioral-process-catalog.workers.dev
```

Execution is an actual deployment. The preview uses verified static assets, no
Supabase URL/key, and `READONLY_PREVIEW=true`. That guard forces read-only behavior
even if future live bindings/privacy flags are supplied accidentally. It also
adds noindex/nofollow/noarchive response headers. This does not make the address
private: anyone with the link can browse. Database changes do not automatically
update the snapshot; updating it requires a deliberate verified build/deploy.

Wrangler registered `behavioral-process-catalog.workers.dev` through the existing
CLI login, without another sign-in, domain purchase or plan upgrade. Version
preview URLs remain disabled. Privacy/GitHub gates remain false. The top-level
production configuration is unchanged. The preview intentionally omits an auth
limiter because no auth client is created; Wrangler warns that the top-level
limiter is not inherited, but none is needed or deployed here.

The hosted test checks HTTPS/read-only mode before probing blocked account routes,
then checks source-matched assets, exclusions/private files, security headers,
desktop/touch-phone rendering, popups, zoom/pan, search and disabled controls.
`CHROMIUM_EXECUTABLE` can select an installed headless browser when the pinned
Playwright download is absent. See `verification.md` for tested versions/evidence.
