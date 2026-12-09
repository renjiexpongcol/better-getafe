# Getafe Pass phased implementation plan

## Phase 0 — Governance and discovery

Confirm system owner, DPO, legal review, PIC/PIP roles, initial departments and applications, lawful bases, notices, data-sharing agreements, retention and incident responsibilities. Inventory existing portal accounts and service dependencies without exporting personal data. Decide supported residency/visitor population and assisted-registration controls. **Exit:** signed decisions and approved data inventory.

**Status:** repository and auth boundary inspected; planning and privacy/security documents written. Municipal governance approvals remain open.

## Phase 1 — Provider and boundary spike

Run a non-production comparison of Keycloak and any other approved maintained OIDC provider. Verify Authorization Code + PKCE S256, discovery/JWKS rotation, refresh-token rotation/reuse detection, logout, MFA/passkey, recovery, admin RBAC, audit, availability, backup/restore and costs. Build contract tests with a synthetic OIDC client. Define registry API, issuer/client config and separate deployment. **Exit:** selected provider, threat review, reproducible local/staging topology.

**Status:** a provider-neutral OIDC resource-server verifier, synthetic OIDC/JWKS tests, and a loopback-only Keycloak/Mailpit evaluation stack are in the repository. The Keycloak image is pinned and the realm configures PKCE S256, email verification capture, and an API audience. Static configuration checks pass; Docker is unavailable in this environment, so container startup/import is not verified. Provider selection, operational comparison, and a running provider remain pending; this stack is strictly local and synthetic.

## Phase 2 — Registry foundation

Create isolated database and service credentials, migration pipeline, RLS/private schema, field/purpose authorization, append-only audit and outbox, privacy-safe observability, rate limits and versioned API. Implement self-service registration with minimal fields, PSGC identifiers, secure ID generation, contact verification and account recovery. No identity-document collection until its workflow and retention are approved. **Exit:** security tests, schema review, recovery and restore exercise.

**Status:** private schema migrations, authenticated self-registration, self-profile/verification reads, resident grant listing/revocation, versioned preferred-name correction, and synchronization of already-verified OIDC contacts are implemented and tested against synthetic PGlite records. Registration requires an active approved purpose and explicitly approved app scopes for every accepted field; client-submitted contacts remain unverified. Contact sync accepts no values from the client and uses only signed OIDC claims with verified flags. Profile corrections require approved scopes/purposes and optimistic version checks, and are atomically recorded in append-only history. OIDC issuer/signature validation, scoped profile projection, fail-closed policy checks, shared rate limiting, and access/revocation audits have synthetic coverage. Identity-provider challenge delivery, sensitive identity/residency change review, real DB credential isolation, schema rollout, backup and restore are not done.

## Phase 3 — Application/departments and consent

Register applications and environments; validate exact redirect/logout URLs; assign department owner, scopes and purposes; show clear consent/notice where consent applies; add revocation, client credential rotation, safe webhooks and audited application reads. Include role/purpose/record-level negative tests. **Exit:** no app can enumerate or exceed its approved data fields.

**Status:** residents can list their own currently connected applications/grants and revoke their own grant only when the purpose requires resident authorization. Platform-admin APIs can list departments/applications and create audited, disabled drafts after checking both a signed IdP role and an approved/enabled caller registration. Draft APIs do not activate records, grant scopes/purposes, or issue credentials. Resident grant creation/notices, application activation, credential rotation, webhook delivery, complete admin UI, and organizational approval workflows remain open.

## Phase 4 — Better Getafe as first client

Build a separate resident experience and OAuth/OIDC client registration. Integrate Authorization Code + PKCE, state/nonce validation, issuer/audience checks, account linking only after verified control of both accounts, secure server-side token storage/BFF where applicable, logout and profile autofill only with requested scopes. Keep CMS/staff auth independent. **Exit:** staging user journeys and account migration evidence using synthetic records.

**Implementation status:** A separate resident-app workspace now contains the first browser client using maintained OIDC client software, Authorization Code with PKCE, in-memory token storage, and session-only transaction state. It consumes the existing self-profile, connected-applications, and consent APIs. It is not registered with a live provider, does not link Better Getafe accounts, and has not been deployed. Exact provider registration, API CORS configuration, account-linking review, and end-to-end synthetic journeys remain required.

## Phase 5 — Verification, assisted registration and digital pass

After DPO/legal approval, implement identity and residency applications, controlled document upload/review, barangay confirmation, expirations and appeals. Build QR with short-lived opaque, single-use, verifier-bound tokens and minimal fields. Include accessible assisted workflows and human-only decisions. **Exit:** physical-process controls, red-team tests, retention and recovery procedures.

## Phase 6 — Pilot and expansion

Pilot with one or two approved departments, limited fields and synthetic-to-consented pilot population, support desk and incident rota. Observe reliability and fairness metrics without excessive personal tracking. Add departments only after separate purpose, contract, access test and cost review. **Exit:** formal pilot review and release authorization.

## Migration and release rules

No production migration, account import, custom-domain switch, DNS change, secret creation, IdP public registration or deployment is performed by this plan. Use reviewed reversible migrations, staged deployment, backups, rollback criteria and explicit operator actions. Existing accounts require proof of control; unverified email equality is insufficient. Keep staff/admin authentication separate.
