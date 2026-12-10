# Privacy and Public Contributions: Draft

This draft describes the intended boundary for review before launch. Compare
every statement with the final auth provider, Worker, DB projection and public
`privacy.html`. It is not a claim that a legal review has occurred. The approved
operator, moderation and retention decisions are recorded in
`operator-decisions.md`; provider backup/log schedules and actual hosted removal
acceptance still need verification. Applicable contribution terms and source
redistribution grants remain separate from those decisions.

The author selected `cox.david.j@gmail.com` as the public privacy/account contact.
It is published in the local privacy notice. It is not an SMTP sender configuration
or an Auth UUID. David subsequently named himself operator and initial moderator;
actual role bootstrap still requires his independently verified Auth account.

The release gate is `PRIVACY_READY=true`. Leave it unset or false until the
actual operator, monitored privacy contact, retention schedule and account/data
request procedure have been approved and published. Main owns Worker enforcement
and configuration; test that real registration and contributions remain disabled
while the gate is false. The current page's unresolved operational details do
not meet the gate. Neither generating the page nor passing a build establishes
privacy readiness or approval to publish.

Reading the static catalog does not require a contribution account. When
contributions are enabled, authentication establishes who may submit or moderate.
Authentication email, provider credentials, session cookies, tokens, private
profile data and provider identifiers must remain outside public catalog
responses, search assets, release archives and ordinary application logs.

Article content, accepted contribution evidence, review outcome, article version,
revision history and public contribution counts may be visible and copied.
Evidence rationales should contain source-based reasoning, not private messages,
patient information, credentials or personal contact details. Explain what will
be public beside the contribution workflow before submission.

| Material | Intended visibility |
| --- | --- |
| Auth email, provider credentials, session cookies | Private authentication and authorized operations only |
| Pending/rejected proposals and moderator notes | Contributor and authorized moderators through the supported API |
| Accepted article content, review evidence and revision metadata | Public according to the approved public API projection |
| Optional display name/credit | Public only following an explicit attribution choice |
| Authentication UUIDs and moderation audit identities | Private; public review IDs and separate opted-in profile IDs do not expose auth UUIDs |
| Legacy public signoff names and source provenance | Preserved as legacy material in static full records; never relabeled as authenticated review |
| Full database backups | Restricted operational access; never GitHub or Zenodo release assets |
| AI-assisted validation assessment, source-access notes and rationale | The contributing account and authorized operations; not public through the validation API |
| Released A/B scientific proposals and permitted source text | Authenticated reviewers only for explicitly approved validation-pool items; native execution records remain private |
| AI-assisted validation contribution counts | Personal totals in the account; separate public counts only with explicit public-credit opt-in |

The validation workflow records contribution credit without approving catalog
changes. Withdrawing an article from the review pool closes its source and AI
content paths, including old task links; the contributor's own saved record and
credit remain available. Opting out of public attribution removes the public
listing while preserving personal credit. These implemented boundaries do not
determine provider-log or backup retention. David approved indefinite scientific
and minimal audit-record retention, removal of live account/profile/application
details and public attribution on verified deletion requests, and separate review
of exceptional personal-data removal requests. A private audit ID is pseudonymous.

The final DB contract uses scoped review IDs in `signoffs` and separate profile
`public_id` values for opted-in contributor listings. Authentication UUIDs must
not appear in those public responses. Public IDs can still link contributions
within their intended scope, even when they do not reveal an email. Optional
public credit must not expose a private profile or expand the evidence scope.
The detailed article projection includes approved revision data and selected
legacy public provenance, including legacy names; include those fields when
checking the final notice and archive policy.

Account removal and contribution removal are distinct operations. The current
schema retains contribution audit identities while some account/profile rows
can be deleted. Decide what removal means for published evidence, audit history,
backups and attribution before promising deletion. Previously distributed
archives may remain available from third parties; future releases and removal
requests require an explicit policy.

Document the actual third parties used for hosting and authentication and the
data each receives. Source links lead to external publisher sites. Any externally
loaded fonts or math scripts also result in third-party requests; inspect the
final frontend before publishing this notice. Do not assert that analytics are
absent or that a specific retention period applies without verifying settings.

Before enabling real contributions, confirm handling of contact requests, access roles,
retention periods, incident process, attribution controls, contribution terms,
and treatment of legacy public names. Demonstrate the stated privacy boundaries
with local tests and an isolated auth rehearsal, then record the review date.
