# Getafe Pass environment and deployment plan

## Environment isolation

Use separately controlled development, staging and production environments. Each has a unique issuer, domain, database/project, database role, storage container, Redis namespace, signing keys, notification sink, admin accounts, OAuth client IDs and secrets. Block production project references from dev/stage through code preflight and cloud policy. No production resident data in lower environments.

## Components and candidate placement

- OIDC provider: independently deployed maintained provider (Keycloak is the initial evaluation candidate) on a supported durable hosting platform with TLS, managed secrets, database backups, monitoring, patching, capacity and recovery ownership. This is not a Vercel-only serverless function.
- Local candidate evaluation: `services/getafe-pass/identity-provider/compose.yaml` runs a loopback-only Keycloak development realm and Mailpit capture inbox with no persistent volume or preloaded accounts. It is not suitable for shared or production deployment. Container startup/import still needs verification on a machine with Docker Compose.
- Registry API: independently deployable Node service or approved runtime behind gateway/WAF; separate database role, private network path, bounded pools, rate limiting and health/readiness checks. Do not fork Better Getafe auth into another API.
- Registry database: dedicated Supabase/PostgreSQL project or explicitly isolated managed DB only after tenancy, region, contract, RLS, backup, connection and cost review. Keep raw resident tables out of the Data API. Database migrations run only through reviewed operator/CI jobs.
- Documents: private Azure Blob or approved equivalent, separate container per environment, encryption, least privilege, quarantine, lifecycle and restore policy.
- Web apps: Vercel may host stateless frontend and API workloads if latency, request/runtime limits, region, logs, vendor processing and egress are approved. Configure issuer/API origins at deploy time; never bake secrets into `VITE_*` or static assets.
- Jobs: durable queue/outbox worker for notifications, malware scanning and webhook delivery; bounded retries and dead-letter operations.

## Configuration contract (proposed)

`GETAFE_PASS_ISSUER_URL`, `GETAFE_PASS_API_URL`, `GETAFE_PASS_DATABASE_URL`, `GETAFE_PASS_CLIENT_ID`, `GETAFE_PASS_CLIENT_SECRET` (confidential clients only), `GETAFE_PASS_REDIRECT_URI`, `GETAFE_PASS_DOCUMENT_CONTAINER`, `GETAFE_PASS_REDIS_URL`, `GETAFE_PASS_WEBHOOK_SIGNING_KEY_REF`, and `GETAFE_PASS_ENVIRONMENT`. Values belong in the approved secret manager or environment config; no issuer/domain is hardcoded. Public clients receive only client ID and nonsecret URLs. Do not add actual values to `.env.example` beyond placeholders.

## Operational requirements

Define SLOs, RTO/RPO, maintenance windows, 24/7 incident escalation or funded support hours, DPO/security contact, release ownership, patch cadence, signing-key rotation, secret rotation, database migration approvals, backup encryption, immutable audit export, retention jobs and service end-of-life process. Monitor login failures, token reuse, access denials, cross-scope attempts, document scanning, unusual lookup/export volume, webhook errors, DB connections, IdP saturation and backup status. Logs must not contain tokens, passwords, OTPs, document content or unnecessary resident fields.

## Promotion gates

No production environment creation, credential rotation, public DNS/domain change, data import, migration execution, public client registration, or deployment is authorized by this document. Promotion requires explicit operator approval after isolation, legal/DPO sign-off, security review, staging end-to-end tests, restore and incident drills, cost estimate, support coverage and rollback plan are recorded.

## References

- [Vercel Node.js function limits](https://vercel.com/docs/functions/limitations)
- [Express on Vercel](https://vercel.com/docs/frameworks/backend/express)
- [Supabase Postgres connection modes](https://supabase.com/docs/guides/database/connecting-to-postgres)
