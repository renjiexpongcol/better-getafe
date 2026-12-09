# Getafe Pass registry API

This workspace is an independently startable registry API. The external OIDC provider owns authentication and token issuance; this service validates access tokens and resolves the caller's own verified identity link. It currently exposes:

- `POST /api/v1/residents/registration`
- `GET /api/v1/residents/me`
- `PATCH /api/v1/residents/me` (version-checked preferred-name correction)
- `POST /api/v1/residents/me/contact-verification` (synchronizes provider-verified contacts)
- `GET /api/v1/residents/me/verification`
- `GET /api/v1/applications`
- `GET /api/v1/consents`
- `POST /api/v1/consents/revoke`
- `GET /api/v1/admin/departments`
- `POST /api/v1/admin/departments`
- `GET /api/v1/admin/applications`
- `POST /api/v1/admin/applications`

Registration requires a short-lived OIDC access token, an enabled application and department, an approved `resident:register` scope, and an active approved `resident-registration` purpose. It creates a level-zero account with a cryptographically random, opaque Getafe Pass ID. Client-supplied contacts are unverified; email or mobile is marked verified only when the signed OIDC token asserts the corresponding `email_verified` or `phone_number_verified` claim and all relevant app, scope, and purpose policies allow that field. Repeated registration is idempotent and does not overwrite profile data. Profile reads require a current approved processing purpose and applicable resident grant; returned fields are intersected across token scope, registered app scope, purpose, grant and route policy. Residents can view their own application grants and revoke a grant only when its processing purpose requires resident authorization. Revocation and access decisions are audited transactionally; audit failure prevents a successful response.

The admin registry routes require both the signed OIDC `getafe-pass-platform-admin` role and an enabled caller application and department with an approved `getafe-pass:platform-admin` application permission. The role is not assigned to any local realm user. Department and application POST operations create **disabled drafts only**; they cannot activate departments/apps, approve scopes or purposes, issue client secrets, or configure IdP credentials. Those administration workflows remain unimplemented. Staff lookup, contact-change challenges, document upload, consent grant creation, and QR endpoints are also not implemented.

The resident can correct only `preferredName` directly today. `GET /api/v1/residents/me` returns a profile-version ETag only when the caller has an approved profile-correction or contact-sync capability; PATCH requires that exact value in `If-Match`, the `resident:profile:update` token scope, an approved app permission, and the active `resident-self-service` purpose. The correction and previous value are stored in append-only profile history and an audit event, in one transaction. Stale versions return `412`; missing `If-Match` returns `428`.

`POST /api/v1/residents/me/contact-verification` accepts no contact data from the request. It synchronizes only contacts present in the signed OIDC access token with `email_verified` or `phone_number_verified` asserted, and requires the separate `resident:contact:sync` scope, approved app permission, and active `resident-contact-update` purpose. It records old/new values and verification-state changes in the same append-only history, increments the profile version, and never returns contact values. Residents must first complete the configured identity provider's own contact verification; Getafe Pass does not yet deliver or manage the challenge. Legal-name, date-of-birth, and residency corrections remain unavailable until identity re-verification or human review workflows exist. History retention must be approved before real data is used.

## Local startup

Create a dedicated non-production PostgreSQL database and Redis instance. Apply `migrations/001_registry_foundation.sql` and then `migrations/002_profile_change_history.sql` manually only to that local database. For the loopback Keycloak evaluation only, follow both with `migrations/dev/001_synthetic_local_access.sql`; that file contains synthetic approval sentinels, no residents, and must never be used outside local development. Do not point these commands at Better Getafe's or any other production database. Migrations are not automatically applied on service startup.

Set these variables in an ignored local environment file or process environment:

| Variable | Requirement |
| --- | --- |
| `GETAFE_PASS_ENVIRONMENT` | `development`, `staging`, or `production`; must match each app registration environment |
| `GETAFE_PASS_ISSUER_URL` | Exact OIDC issuer; local HTTP is allowed only for loopback in development |
| `GETAFE_PASS_API_AUDIENCE` | Dedicated API audience configured on access tokens |
| `GETAFE_PASS_DATABASE_URL` | Dedicated registry database URL. Outside local mode use `sslmode=verify-full` |
| `GETAFE_PASS_DATABASE_CA_FILE` | CA bundle path, required outside local mode |
| `GETAFE_PASS_REDIS_URL` | Shared rate-limit Redis URL; `rediss://` outside local mode |
| `GETAFE_PASS_ALLOWED_ORIGINS` | Comma-separated exact HTTPS origins; optional only for local mode |
| `GETAFE_PASS_PORT` | Optional; default `8100` |
| `GETAFE_PASS_TRUSTED_PROXY_HOPS` | Number of trusted proxy hops; default `0` |
| `GETAFE_PASS_MAX_ACCESS_TOKEN_AGE_SECONDS` | Optional 60–900 second maximum; default `600` |

Run `npm run start --workspace=@getafe/getafe-pass`. Readiness requires both PostgreSQL and Redis; liveness is separate. Use `npm run test --workspace=@getafe/getafe-pass` for synthetic-only OIDC, scope, schema, route and audit tests. Current local migration/schema tests use PGlite and do not open an external database.

Before any shared/staging deployment, provision a least-privilege runtime database role separate from the migration owner, verify TLS, configure the selected IdP audience/client and scopes, establish Redis and secret rotation, and complete the governance and release gates in [Getafe Pass deployment](../../docs/getafe-pass/deployment.md). Do not deploy this API as if it were a complete resident identity product.
