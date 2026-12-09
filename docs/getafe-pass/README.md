# Getafe Pass

This directory contains the system specification and the planning package required before implementation. These documents describe a proposed, independently deployable municipal identity and resident registry platform. They are not evidence of legal approval, a production deployment, or a live identity service.

## Status and repository findings

The repository currently runs the public, resident, and admin experiences from one React/Vite application and one Express modular monolith. Supabase PostgreSQL stores portal and CMS accounts; Better Getafe owns its existing custom login and Redis-backed session validation. The `apps/resident-app` workspace currently imports `src/main.jsx`, so it is not yet independent. There is no deployed Getafe Pass OIDC issuer, consent/data-sharing gateway, or QR verification service.

An initial independent service now exists at [`services/getafe-pass`](../../services/getafe-pass/README.md). It provides authenticated self-registration, self-profile/verification reads, and scoped resident application/grant listing and revocation; it validates externally issued OIDC access tokens, applies registered application/purpose/grant field restrictions, rate-limits through shared Redis, and records access decisions. Its database migration and tests are local-only. A loopback-only Keycloak/Mailpit candidate stack is documented in [`identity-provider`](../../services/getafe-pass/identity-provider/README.md), but Docker runtime verification, production issuer, admin provisioning, portal integration and deployment remain open.

The implementation must therefore be phased. Do not advertise Getafe Pass as available until an approved identity provider is deployed, API contracts are tested, the privacy/governance gates are closed, and the Better Getafe client integration has passed staging verification. No production records should be copied for development or test use.

## Documents

- [System specification](spec.md)
- [Architecture and risks](architecture.md)
- [Phased implementation plan](plan.md)
- [Implementation tasks](tasks.md)
- [Logical data model](database-schema.md)
- [Versioned API contract](api-spec.yaml)
- [Security controls and threat model](security.md)
- [Privacy and data governance](privacy.md)
- [Application integration guide](integration-guide.md)
- [Existing account migration plan](migration-plan.md)
- [Testing and release gates](testing.md)
- [Environment and deployment](deployment.md)

## Decisions requiring municipal owners

Before handling real resident identity data, the municipality must appoint the system owner and DPO, confirm controller/processor roles, approve purposes and lawful bases per field and application, define retention/deletion schedules, approve data-sharing agreements and verification procedures, establish incident and support operations, and select a funded operator for the IdP and registry. These are release gates, not assumptions a developer can decide.
