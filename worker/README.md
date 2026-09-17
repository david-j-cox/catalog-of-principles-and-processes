# Catalog Worker

`index.mjs` exports both a default Worker `{ fetch }` and a named `fetch`. It uses
`@supabase/ssr` and `@supabase/supabase-js`, installed by the main project. It does
not need a service-role key, GitHub PAT, browser Supabase client, or browser token
storage. No deployment or account provisioning is performed by these files.

## Configuration

| Setting | Required behavior |
| --- | --- |
| `ENVIRONMENT` | `production` for deployment. Only the exact value `development` permits HTTP on localhost, 127.0.0.1 or ::1. An omitted value applies production runtime restrictions. |
| `APP_ORIGIN` | Exact application origin, without a trailing slash, credentials, path, query or fragment. HTTPS is required outside explicit loopback development. Local example: `http://localhost:8787`. |
| `SUPABASE_URL` | Project HTTPS origin. Local Supabase HTTP is allowed only on loopback in development. |
| `SUPABASE_PUBLISHABLE_KEY` | Modern `sb_publishable_...` key. Legacy JWT keys and secret/service-role keys are deliberately rejected. |
| `ENABLE_GITHUB_AUTH` | Exact string `true` enables GitHub OAuth; omitted or `false` disables it. |
| `PRIVACY_READY` | Exact string `true` is required to enable accounts outside explicit loopback development. Set only after finalizing the privacy notice's operator identity, retention policy and contact details. |
| `AUTH_LIMITER` | Required Cloudflare rate limiter binding for live mode, including local Wrangler. Binding failures reject the request. |
| `ASSETS` | Static assets binding for the built frontend and public catalog snapshots. |

When both Supabase settings are absent, `/api/config` returns
`{"mode":"readonly","authEnabled":false,"githubEnabled":false}`. Session is
`{"user":null}`; contributors is `[]`; auth and private routes return HTTP 503
with error code `READ_ONLY`. Missing just one setting, unsafe origins, enabled
GitHub without Supabase, and a missing live limiter return HTTP 503
`CONFIGURATION_ERROR`. They never fall back to a simulated login. Live APIs
require the request URL itself to use `APP_ORIGIN`, including preview requests.

**Pending launch gate:** the pilot privacy notice does not yet finalize its
operator, retention and request-handling details. The public contact is now
`cox.david.j@gmail.com`; that selection alone does not complete the gate. Production must therefore leave
`PRIVACY_READY` unset or `false`. Even with otherwise complete Supabase settings,
the Worker then reports `mode:readonly`, `authEnabled:false`, and
`githubEnabled:false`, uses public snapshots, and returns 503 `PRIVACY_NOT_READY`
for account/contribution actions without contacting Auth. Only
`ENVIRONMENT=development` together with a loopback `APP_ORIGIN` bypasses this
gate. An explicit privacy flag does not bypass any other configuration check.
An exact-origin JSON logout can still clear existing browser cookies while
authentication is disabled; no Supabase revocation is attempted in readonly mode.

Set Wrangler `main` to `worker/index.mjs`, and configure a dedicated public build
directory as `assets.directory`, `assets.binding` as `ASSETS`, and
`assets.run_worker_first` as **true**. All traffic must pass through the Worker
so API requests cannot become SPA HTML and HTML receives the security headers.
Do not publish the repository root as the asset directory. See Cloudflare's
[Worker-first asset routing](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/).

Declare `AUTH_LIMITER` under Wrangler `ratelimits`; use a unique positive integer
string for `namespace_id`. A starting policy is `simple: { limit: 30, period: 60 }`.
The Worker checks separate hashed buckets for trusted Cloudflare client IPs,
email addresses on code send/verify, and verified user IDs on private data
routes. IP buckets are shared across auth and private endpoints; missing IPs
share an `unknown` bucket. Shared-network users can share the IP budget.
Cloudflare limits are approximate and local to each Cloudflare location; keep
Supabase's own email, OTP verification and abuse limits enabled. See the official
[rate limiter binding documentation](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/).

## Supabase Auth

1. Enable email authentication and use the email OTP workflow. Update the Magic
   Link email template to display `{{ .Token }}`; the frontend asks for that code.
   Configure delivery and expiry in the intended project, and retain Auth rate
   limits. The Worker uses `signInWithOtp` with `shouldCreateUser: true`; unknown
   addresses can register through the same verified email flow. Sending a code
   returns `{ok:true}` and never a session. Account-specific errors use the same
   response. See [email OTP](https://supabase.com/docs/guides/auth/auth-email-passwordless)
   and [email templates](https://supabase.com/docs/guides/auth/auth-email-templates).
2. Set the Supabase Site URL to `APP_ORIGIN`. Add only the exact
   `APP_ORIGIN/api/auth/callback` URL to the redirect allowlist for each intended
   environment. Do not use production wildcard redirect allowlists. See
   [redirect URL configuration](https://supabase.com/docs/guides/auth/redirect-urls).
3. For optional GitHub auth, configure its OAuth application in Supabase, using
   the Supabase callback URL shown in that project's provider configuration.
   The GitHub application secret belongs in Supabase, not the browser or Worker.
   Enable `ENABLE_GITHUB_AUTH` only after this configuration is complete. See
   [Supabase GitHub auth](https://supabase.com/docs/guides/auth/social-login/auth-github).
4. Apply and verify the separate catalog database migration and its RPC grants.
   The Worker calls `getUser()` and `catalog_session_profile()` before trusting
   identity or catalog roles. It never authorizes from cookie claims,
   `getSession()`, Auth metadata, client IDs, or browser-supplied roles. Public
   reads use a separate anonymous SDK client. Private RPCs use the same SSR
   client as the verified session. Database authorization remains authoritative.
   Provider users with `is_anonymous:true` are rejected before any catalog
   profile or private RPC runs; `/api/session` reports `user:null` for them.
   Supabase anonymous sign-ins can carry the authenticated database role, so
   this check also applies after OTP and OAuth exchanges. See
   [anonymous sign-in access control](https://supabase.com/docs/guides/auth/auth-anonymous).

The SSR SDK owns session encoding, cookie chunking, PKCE, and refresh. The Worker
uses the official cookie parser/serializer and forces host-only `Path=/`,
`HttpOnly`, `SameSite=Lax` cookies, with `Secure` on HTTPS. The HTTPS cookie base
is `__Host-catalog-auth`; development HTTP uses `catalog-auth`. Auth tokens exist
only in these protected session cookies and server-to-Supabase traffic; they
are never returned in JSON, redirected to the frontend, or exposed to browser
JavaScript. Each request creates its own Supabase clients and cookie state.
Every API response is private/no-store, including refreshes, redirects and
errors. See [SSR client configuration](https://supabase.com/docs/guides/auth/server-side/creating-a-client)
and [SSR session/caching guidance](https://supabase.com/docs/guides/auth/server-side/advanced-guide).

## Browser Contract

Use same-origin `fetch` and browser cookies; do not send Authorization headers.
Every POST/PATCH requires the exact Origin and `Content-Type: application/json`,
including logout with `{}`. Bodies are limited to 128 KiB by their actual UTF-8
byte size, regardless of Content-Length. Uploads have a 5-second deadline,
upstream fetches 8 seconds, and API handlers 15 seconds. Outbound fetches are
aborted when the handler ends or times out. A timed-out proposal might have
committed in the database; retry the same `requestId` and identical content.

| Route | Success response / RPC |
| --- | --- |
| `GET /api/config` | `{mode,authEnabled,githubEnabled}` |
| `GET /api/health` | `{status:'ok',mode}`; configuration errors are 503 |
| `GET /api/session` | `{user:null}` or `{user:{id,email,displayName,publicCredit,role}}` |
| `POST /api/auth/email` | `{ok:true}`; body `{email}` |
| `POST /api/auth/verify` | `{user}`; body `{email,token}`, token is a string |
| `GET /api/auth/github` | 303 to Supabase OAuth with PKCE; initiate by navigating from the app |
| `GET /api/auth/callback` | Exchanges code with the browser's verifier, verifies identity/profile, then 303 to `/` |
| `POST /api/auth/logout` | `{ok:true}`; local-session revocation and cookie deletion |
| `GET /api/catalog` | Array from `catalog_index()` |
| `GET /api/articles/:uuid` | Flat record from `catalog_article({p_id})`, or 404 |
| `GET /api/search?q=...` | UUID array from `catalog_search({p_query})`; required nonblank query, maximum 200 characters |
| `POST /api/proposals` | HTTP 201 receipt from `submit_proposal(p_article_id,p_base_version,p_kind,p_patch,p_evidence,p_outcome,p_request_id)` |
| `GET /api/proposals` | `my_proposals()` |
| `GET /api/moderation` | `moderation_queue()` after catalog moderator check |
| `POST /api/proposals/:uuid/decision` | `decide_proposal({p_id,p_decision,p_note})`; body `{decision:'accept'|'reject',note}` |
| `GET /api/contributors` | Array from `catalog_contributors()` |
| `PATCH /api/profile` | Fresh `{user}` after `update_catalog_profile({p_display_name,p_public_credit})`; body `{displayName,publicCredit}` |

New proposals require `articleId:null`, `baseVersion:null`, a nonempty patch and
`outcome:null`. Edit/review proposals require an article UUID and positive integer
base version. Reviews require an empty patch and `agree`, `disagree`, or
`insufficient` outcome. Evidence has exactly `basis`, `locator`, `source_url`,
and `rationale`. Supported bases are `full_text`, `abstract`, `metadata`, and
`not_accessed`. The database performs the final evidence, immutability, stale
version, idempotency, review uniqueness, locking and moderation checks.

GitHub initiation requires `Sec-Fetch-Site: same-origin`, or for legacy clients
a same-origin Referer. The callback is the only cross-site auth transition and
requires the SDK's existing verifier cookie. Both redirects are fixed; supplied
`next` or redirect URLs are ignored. Callback errors return JSON and do not echo
provider descriptions. Malformed or unsolicited callbacks do not change cookies.
After an attempted exchange, only the pending verifier is cleaned up on failure.
Session-cookie updates are held until identity and profile verification succeeds;
failed callbacks, including timeouts, preserve the browser's established session.
Logout clears all known session/verifier chunks even if
Supabase revocation fails; that failure still returns a generic error.

Errors have shape `{error:{code,message}}`. Authentication failures are 401 on
private routes; authorization failures 403; validation errors 400; conflicts
409; rate limits 429 with `Retry-After`; upstream failures 503/504. Recognized
SQLSTATE codes are retained without database messages, details or hints. In
particular `40001`, `23505`, and `55000` remain conflicts. Unknown `/api` routes
always return JSON 404 and unsupported methods return 405.

## Readonly Assets And CSP

Bundle a public-only array at `/catalog-index.json` and flat complete records at
`/articles/<uuid>.json`. The Worker requests these through ASSETS using fixed
paths and validates article UUIDs and returned IDs. HTML SPA fallbacks cannot
masquerade as JSON. Readonly `/api/search` returns 503; the browser owns local
search through the separately bundled `/catalog-search.json`.

Public RPCs and snapshots must omit private email and account metadata. The
Worker additionally removes email/token/secret identity properties recursively
from public API JSON. Publish only approved public records and opt-in public
contributor names in the static build; directly served snapshots must already
be sanitized by the build process.

CSP permits same-origin scripts, the pinned MathJax 3.2.2 ES5 CDN path, Google
Fonts, inline styles needed by the existing renderer, and HTTPS/data images.
It blocks inline scripts and event-handler attributes, framing, plugins and
cross-origin browser API connections. The main frontend must externalize
MathJax configuration and font `onload` handlers. The Worker also sets HSTS on
HTTPS, no-referrer, nosniff, frame denial and restricted permissions.

## Offline Verification And Deployment Gate

Run from the repository root:

```sh
node --test tests/worker/*.test.mjs
```

Tests inject clients/bindings and mock HTTP even when exercising the installed
SDKs. They use no real credentials, accounts or network writes. `createWorker`
accepts `createServerClient`, `createClient`, `fetch`, `timeoutMs`,
`upstreamTimeoutMs`, and `bodyTimeoutMs` for tests. An injected `rateLimiter` is
accepted only in explicit development; production always needs `AUTH_LIMITER`.

Before any separately authorized production deployment, the deployment tooling
should pass its parsed, effective production Wrangler configuration to
`validateDeploymentConfig` from `worker/preflight.mjs`. The caller must resolve
the selected Wrangler environment first; the function does not parse JSONC or
read credentials. Pass separately resolved environment settings as `variables`.
It rejects development origins, a missing limiter declaration, missing live
Supabase variables, an incorrect entry point, and asset routing that skips
Worker headers. An intentional static deployment requires `allowReadonly:true`.
Live deployment also requires `PRIVACY_READY='true'`; passing preflight does not
itself establish that the notice is complete.
It performs no network or deployment action and returns only public mode flags.

```js
import { validateDeploymentConfig } from './worker/preflight.mjs';

const result = validateDeploymentConfig(effectiveProductionWranglerConfig, {
  variables: resolvedDeploymentVariables,
  allowReadonly: false,
});
```

The runtime independently validates the actual limiter binding and config.
`/api/health` is a configuration liveness check, not a database or SMTP readiness
probe. SQL/Worker integration, real email delivery, provider configuration and
the final production origin must be verified by the main deployment workflow.
