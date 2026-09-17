# Launch Operations

These are preparation documents, not a record of a completed launch. No hosted
service was deployed, participant recruited, or production database restored.
Disposable local database checks are recorded separately in the evidence log.

| Document | Use |
| --- | --- |
| [Restart handoff](restart-handoff.md) | Current connection status, restart context, and next actions |
| [Release tools](release-tools.md) | Validate legacy data, build a public snapshot, check an archive |
| [Local check evidence](verification.md) | Recorded checks and their limits for the current candidate |
| [Data contract](data-contract.md) | Static schema, API transition, confirmed database import contract |
| [Launch checklist](checklist.md) | Evidence required before enabling public contributions |
| [Deployment gate](deployment.md) | Offline preflight and separately authorized deploy sequence |
| [Pilot protocol](pilot.md) | Observe 5-10 researchers using the catalog |
| [Governance and coding](governance.md) | Review evidence, decide proposals, resolve disagreements |
| [Privacy draft](privacy-draft.md) | Distinguish private authentication from public contribution records |
| [Backup and recovery](recovery.md) | Prepare an import, verify a backup, rehearse rollback |
| [Release archive](archive.md) | Prepare GitHub/Zenodo artifacts and a domain transition |

Author/business decisions remain open: who operates and moderates the service;
data redistribution rights; contribution terms;
privacy retention and removal policy; backup frequency and recovery objectives;
archive authorship and licensing; domain ownership. Record the actual decision,
decision date, and responsible person before describing any of these as settled.

On September 12, 2026, the author selected
`catalog-of-behavioral-principles-and-processes` as the website deployment name.
The author also selected [cox.david.j@gmail.com](mailto:cox.david.j@gmail.com)
as the public privacy/account contact. This does not configure an authentication
sender or grant moderator access. The full public pilot URL and any custom domain remain pending.
A free provider-supplied pilot address can be considered first; buying a custom
domain is optional. An address must actually be selected and configured before
setting `APP_ORIGIN`. Operator identity, retention and request-handling decisions remain
pending, so `PRIVACY_READY` must remain false. No pilot recruitment or hosted
authentication staging is represented as complete.

The root README identifies code as MIT. That statement does not establish a
license for third-party abstracts, equations, publisher metadata, or contributed
material. Resolve their distribution terms separately before publication.
