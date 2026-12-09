# Getafe Pass implementation tasks

| ID | Work | Dependency | Deliverable / acceptance |
| --- | --- | --- | --- |
| GP-001 | Name system owner, DPO, legal and operations approvers | None | RACI, escalation and incident contacts |
| GP-002 | Approve data-purpose, lawful-basis, field, recipient and retention matrix | GP-001 | DPO/legal-approved inventory and notices |
| GP-003 | Validate organizational chart and department ownership | GP-001 | Configurable approved department directory |
| GP-004 | Compare IdP options, operations, cost and recovery | GP-001 | Decision record and synthetic OIDC test report |
| GP-005 | Define environment/issuer/domain and key lifecycle | GP-004 | Separate dev/stage/prod config contract |
| GP-006 | Threat model and privacy impact assessment | GP-002, GP-004 | Signed mitigations and accepted residual risks |
| GP-007 | Registry database isolation, migration and backup/restore | GP-002, GP-006 | No app credential reaches DB; restore drill evidence |
| GP-008 | Registry API authentication, scope and purpose decision layer | GP-005, GP-007 | Deny-by-default field/purpose tests |
| GP-009 | Resident minimal registration, contact verification and GTP ID | GP-002, GP-008 | Unique random ID; no sensitive fields required |
| GP-010 | Profile correction, change history and risk-based re-verification | GP-002, GP-008 | Sensitive changes require verification; audit history |
| GP-011 | App/client/department enrollment and credential rotation | GP-003, GP-008 | Exact redirect allowlist, environment-separated clients |
| GP-012 | Consent/purpose and revocation UI/API | GP-002, GP-011 | Residents can inspect and revoke optional grants |
| GP-013 | Audit/outbox/webhook signatures and replay protection | GP-008 | Tamper-evident records and idempotent delivery |
| GP-014 | Private document upload/review/retention workflow | GP-002, GP-006, GP-007 | Quarantined uploads, no public blob URL, retention job |
| GP-015 | Verification roles, assisted intake and human review | GP-003, GP-014 | No automated approval; traceable review/appeal |
| GP-016 | Short-lived QR issue/verification | GP-006, GP-008 | Opaque one-time token; replay and audience tests |
| GP-017 | Standalone resident portal | GP-008, GP-009 | Workspace no longer imports main `src/main.jsx` |
| GP-018 | Better Getafe OIDC integration and secure account linking | GP-004, GP-011 | PKCE; verified proof of both identities; CMS separate |
| GP-019 | Account migration rehearsal and reconciliation | GP-018 | Synthetic rehearsal; duplicates quarantined, no auto merge |
| GP-020 | Accessibility, localization and low-bandwidth review | GP-017 | Keyboard/screen reader/mobile and offline/error evidence |
| GP-021 | Security, privacy, load, failure and recovery testing | GP-006–020 | Release gate report; no critical/high unresolved findings |
| GP-022 | Limited pilot readiness and operating procedure | GP-001, GP-021 | Support, incident, backup and rollback owners signed |
| GP-023 | Production readiness decision | All prior tasks | Explicit municipal release decision; deployment runbook |

## Repository implementation status

- GP-008: initial self-profile/verification policy and API slice implemented; authorization intersection and allow/deny auditing have synthetic tests.
- GP-009: minimal self-registration foundation implemented for an already-authenticated OIDC subject, gated by an enabled app, department, approved scope, and approved processing purpose. Signed OIDC verified-contact claims are preserved; user-supplied contact values remain unverified. Contact-change challenges and assisted registration remain open.
- GP-012: resident grant listing and owner-checked revocation are implemented with purpose-based revocation gating and transactional append-only audit. Grant creation, notices, UI, and full lawful-basis management remain open.
- GP-004/005: provider-neutral verifier, synthetic OIDC/JWKS tests, and local Keycloak/Mailpit evaluation configuration exist. Static config checks pass; provider selection, operations comparison, and live local runtime verification remain open (Docker is unavailable in this environment).
- GP-011: platform-admin-gated department/application listing and disabled-draft creation exist. OIDC role claim and approved caller-app permission are both required; actions are audited. Drafts grant no scopes and issue no secrets. Activation, scope/purpose approval, IdP credential provisioning/rotation, organizational approval, and complete developer UI remain open.
- GP-010: residents can directly correct their preferred name with an ETag/If-Match version check, an approved scope and active self-service purpose; signed IdP verified contacts can be synchronized through a separate no-input endpoint and policy. Changes, prior values, and audit metadata are recorded transactionally in append-only history. Challenge delivery, legal-name/date-of-birth/residency verification/review, and approved history retention remain open.
- GP-017: a standalone Vite/React resident portal now builds independently of the Better Getafe entry point. It supports configured OIDC sign-in, approved profile summary and preferred-name correction, connected applications, and resident grant revocation. OIDC access tokens remain in memory; only sign-in transaction state is stored in sessionStorage. Provider/client/CORS approval, accessibility review, and remaining self-service workflows are still open.
- GP-018: the standalone SPA uses `oidc-client-ts` Authorization Code with PKCE and configurable issuer/client/redirect values. Account linking and Better Getafe client rollout remain unimplemented pending provider and migration approvals.
- All other tasks remain open unless separately evidenced here. The implementation is not production-ready; the governance and deployment gates above still apply.

Never use production resident information in test environments. All tasks touching actual records require a separate reviewed change and approved operator.
