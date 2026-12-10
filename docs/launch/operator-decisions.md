# Operator decisions and pilot account

David's explicit decisions, December4 (New York):

- Operator: David J. Cox personally, not an institutional operator inferred from
  an email address. Initial moderator: David J. Cox.
- David can appoint interested contributors as moderators; contributors can
  apply. Applications alone grant no role. Appointed moderators review catalog
  contributions but do not appoint other moderators. Existing self-approval
  prohibition remains in force.
- Account deletion removes the live login/profile and public attribution.
  Scientific labeling records remain under private audit identifiers, with
  indefinite retention intended for research reproducibility. Such identifiers
  are pseudonymous, not a promise of complete anonymization.
- Operational removal/contact: cox.david.j@gmail.com. Verify ownership before
  deleting an account; remove its moderator/application/profile records, revoke
  sessions, and verify identity guards reject its old access. Scientific/audit
  records remain unless a separately reviewed exception requires action. Do not
  promise immediate deletion from provider backups or third-party releases.
- Pilot: use cox.david.j@gmail.com, one of the addresses David supplied for a
  test sign-in. Other supplied addresses need not be copied into public assets.

Implementation: private operator role, application submission/status, paged
operator queue, appointment/decline/revocation and immutable role events. Operator
bootstrap requires the actual independently verified Auth UUID; do not hard-code
an email or use user_metadata to grant access. The new migration starts with no
operators and gives no one access on its own. After David completed the actual
pilot sign-in, the exact verified Auth UUID was bootstrapped as sole operator in
the hosted setup. Migration bytes/grants and identity were independently checked;
see `evidence/pilot-activation-20261204.json`. No other moderator was appointed.

Research retention rationale: retained judgments and versions support auditing
the scientific record. Retain only the identity linkage needed for that purpose,
keep access restricted and handle justified exceptions. The policy does not
extend indefinite retention to login emails, passwords, application narratives
after account deletion or routine provider logs. Provider backup/log schedules
still require verification before public activation.

References checked: [ICO storage limitation and research retention](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/data-protection-principles/a-guide-to-the-data-protection-principles/storage-limitation/),
[Supabase user deletion and outstanding tokens](https://supabase.com/docs/guides/auth/managing-user-data).
These inform implementation; they do not establish which jurisdiction's rules
apply to this project or a blanket research exemption.
