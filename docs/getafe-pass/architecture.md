# Getafe Pass architecture

## Goals and boundaries

Getafe Pass is a standalone identity provider, resident registry and integration gateway. Better Getafe is its first OAuth/OIDC client. Connected municipal applications call versioned Getafe Pass APIs; they do not receive PostgreSQL credentials or connect to the registry database. Each department remains authoritative for its case files, health, scholarship, payment and other service-specific records.

## Existing baseline inspected

- `server/index.js` exports the Express app used by local Node and the Vercel function. Authentication, policies, user lookup, and most business routes live in this modular monolith.
- `portal_users` and `resident_profiles` are in the current Supabase PostgreSQL database. `users` and the role/group permission tables support CMS staff accounts. Do not merge these identities based on an unverified matching email.
- Production session validation, renewal and revocation depend on Redis. Existing sign-in and MFA are custom portal flows, not an OIDC authorization server.
- `apps/resident-app` currently imports the main portal bundle. `services/api` documents the Express runtime as the actual API owner and warns against a second writer until ownership is explicit.
- Better Getafe uses Supabase PostgreSQL (session pooler for advisory locks), Redis, Azure private Blob Storage, and Vercel for the current portal. These are existing services, not approved Getafe Pass environments.
- An initial `services/getafe-pass` workspace now provides self-registration and read-only self-profile/verification APIs. It validates externally issued OIDC access tokens using `jose`, checks approved app/purpose/grant field policies against its own registry schema, uses shared Redis rate limiting, and audits operations. Its schema has only been exercised in PGlite; no external registry DB is configured. A loopback-only Keycloak/Mailpit evaluation stack exists in source but has not been started because Docker is unavailable; no production client or issuer is configured.

## Proposed deployable components

1. **Identity provider (IdP):** run an established OIDC provider as its own service, initially evaluate Keycloak. It owns credentials, authenticators/passkeys, SSO sessions, client authentication and protocol tokens. Configure Authorization Code + PKCE S256 for public clients; do not build a token issuer or JWT signing system in this app. Client credentials are server-only. Keep issuer URL configurable and stable per environment.
2. **Resident Registry API:** the separate `services/getafe-pass` boundary and private PostgreSQL schema are established. Implemented slices cover scoped resident profile/verification reads, minimal self-registration, preferred-name correction and verified-contact synchronization with versioned append-only history, consent listing/revocation, and role-gated listing plus disabled drafts for departments/applications. Contact values are synchronized from signed OIDC claims only; the identity provider must complete verification first. Admin draft APIs require both a signed platform-admin IdP role and an approved/enabled caller application permission. They do not activate records or provision credentials. Other sensitive profile changes, reviewer workflows, privacy requests and full administration remain to be implemented. The service maps a verified IdP subject to a registry UUID and does not own departmental service records.
3. **Integration Gateway:** versioned API in front of registry data. Validates issuer, audience, signature, expiry, scopes and application status; intersects app, department, staff, approved purpose, lawful basis and record/field policies. Performs rate limiting, pagination, anti-enumeration, audit and event outbox operations.
4. **Resident portal:** independently built mobile-responsive UI for pass/profile/verification/consents/sessions/privacy. It calls the Registry API; it never queries the database directly. Separate it from `src/main.jsx` before treating `apps/resident-app` as deployable.
5. **Administrative portal:** controlled registry/verification/application/department/policy tools; high-risk actions require MFA, scoped duties, dual review where configured, and append-only audit.
6. **Document storage:** private Azure Blob container or equivalent with server-issued short-lived upload/download grants, malware scanning/quarantine, strict MIME/size controls, retention, and no public URLs. Store metadata and access checks in the registry.
7. **Notifications and events:** transactional outbox; send only minimum required event fields. Webhooks are signed, replay-protected, allowlisted, retried and revocable.

### Identity-provider selection

Keycloak is the provisional candidate because the municipality needs a maintained standards-based OIDC issuer and a separately operable service; verify supported versions, PKCE settings, MFA/passkey options, patch cadence, backup/restore and hosting costs in a technical spike. Keycloak publishes OIDC discovery/JWKS and standard client integration endpoints. Supabase Auth has recently added OAuth 2.1/OIDC authorization-server support, but official Supabase documentation still labels the server feature Public Beta; do not make it the production issuer until a spike verifies feature maturity, user lifecycle, consent, client controls, token revocation, portability, availability commitments and exit strategy. Supabase PostgreSQL can remain a database option independently of the IdP selection.

### Data flow

```mermaid
flowchart LR
  R[Resident] --> P[Getafe Pass portal]
  P --> I[OIDC Identity Provider]
  I --> P
  P --> G[Registry API / Integration Gateway]
  A[Better Getafe / registered app] -->|Code + PKCE| I
  I -->|short-lived tokens| A
  A -->|audience + scopes| G
  G --> D[(Private resident registry DB)]
  G --> S[Private document storage]
  G --> O[Audit + outbox]
  O --> W[Signed application webhooks]
  A --> Dept[(Department system of record)]
```

## Trust boundaries

- Browser/mobile app is untrusted; no service credentials or privileged tokens in public bundles.
- IdP is the credential/token authority; registry is the authority for approved resident attributes and verification state.
- Gateway is the only network/API route to resident data. Database allowlists and network policy restrict connections to gateway, migrations and backup operators.
- Department staff access is not implied by department administrator role. Every query binds the application, department, staff membership, purpose, lawful basis, consent where applicable, requested fields and resource owner.
- Verification documents and QR verification responses are separate privileged paths; never put personal data in QR contents.

## Proposed infrastructure

Use separate dev, staging and production IdP realms/instances, databases, storage containers, signing keys, client registrations, Redis namespaces and domains. An existing Supabase project may be evaluated for a dedicated registry database/branch only after tenancy, RLS, network isolation, backup/restore, data residency, contractual processing and blast-radius review. Do not reuse Better Getafe production resident records in dev or staging. Keep the IdP on a host appropriate for durable sessions and operator access; Vercel's serverless function should host only stateless web/API handlers where suitable, not become a home-grown durable IdP. Current Vercel function duration support does not remove requirements for stable issuer URLs, background queues, persistent data, key rotation and IdP operations.

## Risks, costs, constraints

| Risk / constraint | Consequence | Required mitigation / owner |
| --- | --- | --- |
| No approved processing purposes, lawful bases, retention or data-sharing agreements | Unlawful or excessive processing | DPO + legal + each department before real data |
| No IdP operations team, availability target, or incident rota | SSO lockout and delayed security response | Municipal IT owner + funded support and recovery drills |
| Existing portal credentials are not an OIDC identity system | Unsafe implicit linking or duplicate identity | Verified account-linking and migration workflows; preserve staff separation |
| Supabase Auth OIDC server currently documented as Public Beta | Capability/availability risk if chosen prematurely | Prefer provider spike; do not production depend on beta without formal acceptance |
| Current Supabase project has existing portal/CMS data and connection constraints | Cross-system blast radius and connection exhaustion | New project/isolated service DB, limited pool and load tests; no second writer to old tables |
| Sensitive IDs/residency documents increase impact of compromise | Identity theft, discrimination and breach duties | Minimize collection, private storage, encryption/key separation, DPO-approved retention |
| Government data sharing requires organizational controls and agreements | API scopes alone do not establish authority | Signed agreements, declared purpose and audited access before client approval |
| Public-sector mobile access and assisted registration | Exclusion if email/mobile is mandatory | Staff-assisted, non-email flow with identity proofing and recovery controls |
| QR screenshot/replay | Unauthorized lookup or stale verification | Short-lived one-time opaque tokens, audience-bound verifier, rate limit and no PII payload |
| Duplicate detection false positives | Harmful account merges or service denial | Human review, lineage and reversal; never automatic merge |
| Vercel/serverless and third-party service costs | Unpredictable recurring cost and runtime mismatch | Load/cost model, vendor contracts, data-region review and provider exit plan |

## Architecture decisions

- AD-1: Keep Getafe Pass deployable separately from Better Getafe; Better Getafe integrates as a client.
- AD-2: Do not implement OAuth/OIDC cryptography or token issuance from scratch.
- AD-3: IdP subjects are identifiers only; registry profiles live behind the Registry API.
- AD-4: No universal resident scope and no direct database access for client apps.
- AD-5: Verify before linking. Email matching alone never merges identities.
- AD-6: Only synthetic/masked data in test and QA; QA tester has explicit module scopes and read-only API policy.
- AD-7: Production activation is gated on DPO/legal sign-off, operations, security assessment and staging evidence.

## Current platform references checked

- [Keycloak OIDC integration documentation](https://www.keycloak.org/securing-apps/oidc-layers) documents standard OIDC discovery and JWKS integration.
- [Supabase OAuth 2.1 server guide](https://supabase.com/docs/guides/auth/oauth-server/getting-started) describes the provider role and protocol endpoints; it labels the OAuth server feature Public Beta, so this plan treats it as a candidate for evaluation rather than an approved production dependency.
- [Supabase database connection guidance](https://supabase.com/docs/guides/database/connecting-to-postgres) is relevant to the existing session-pooler/advisory-lock pattern.
- [Vercel function limits](https://vercel.com/docs/functions/limitations) and [Express deployment guidance](https://vercel.com/docs/frameworks/backend/express) inform the boundary between stateless app/API workloads and the durable IdP.
