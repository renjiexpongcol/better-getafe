# Existing account migration and linking plan

## Existing account stores

Better Getafe currently has separate resident (`portal_users` / `resident_profiles`) and CMS (`users`, staff profiles, roles/groups) accounts in PostgreSQL. The login/session implementation is custom and Redis is authoritative for production session validation/revocation. Existing accounts and services must keep working until staged cutover. CMS super-admin and staff identities never become resident identities automatically.

## Principles

- No password export, plaintext credential transfer or password reuse into the IdP. A credential migration is only permitted through an IdP-supported, reviewed mechanism; otherwise require a secure reset on first linking/sign-in.
- Matching email is only a candidate signal. Require proof of control of both authenticated accounts and verified contact, then bind the immutable IdP `(issuer, subject)` to the existing resident UUID.
- Keep existing record IDs and department service ownership. Create a mapping table, not a copy of all service applications/payments into the identity registry.
- Ambiguous, duplicate, unverified, shared-family, inaccessible and conflicting accounts go to a staffed recovery/manual review queue. No fuzzy auto-merge.
- Preserve staff/admin authentication and privileges in the existing CMS security boundary until separately approved; do not consume resident tokens for admin access.

## Stages

1. **Inventory without exporting PII:** document account count ranges, schema, verification flags, Google-linked status, email/mobile verification, duplicate constraints and service foreign keys. Use aggregate reports only.
2. **Define mapping and eligibility:** choose immutable source IDs, verification requirements, merge ownership and rollback. Have DPO/legal approve notices, migration purpose and retention.
3. **Synthetic rehearsal:** run migration against fake records; test collision handling, Unicode names, missing contact, repeated execution, rollback and account recovery. No production DB in CI.
4. **Optional pilot enrollment:** users opt into linking by authenticating both old and new accounts, or use assisted recovery. Write one mapping atomically and notify. Existing login remains available.
5. **Dual operation, not dual write:** Getafe Pass is authoritative for newly approved identity/profile data; Better Getafe may read approved attributes through API. Existing service records continue to reference their current owner IDs with an explicit link resolver. Avoid simultaneous mutation of both profile copies.
6. **Reconcile and support:** daily aggregate reconciliation for mapping conflicts and failures; help desk supports unlink/account recovery; no automatic deletion.
7. **Cutover decision:** after staging/pilot success, decide whether a route-level redirect or phased client migration is appropriate. Maintain rollback to existing sign-in without dropping mappings.
8. **Decommission:** only after usage/ownership/legal sign-off; revoke old sessions/tokens, archive mappings under approved retention, remove obsolete auth paths with reviewed migration and support notice.

## Rollback

Before each stage, take approved encrypted backup and prove restore. Roll back client routing/config without deleting verified identity links. Revoke newly issued tokens if issuer configuration is compromised. If mapping integrity is uncertain, disable linking and queue cases for human review; never guess or merge. Record migration version, counts, conflicts and operator approvals without logging personal values.
