# Getafe Pass verification plan

## Test data and environments

Use synthetic records only; never copy production resident databases, documents, credentials, tokens or backups into development/test. Every test environment has separate issuer, signing keys, clients, database, storage, Redis namespace and notification sink. Tests assert no network call to production domains and no production project reference.

## Functional tests

- Registration: minimal fields, resident/nonresident/assisted paths, contact verify, secure random ID uniqueness, duplicate conflicts, retry/idempotency and recovery.
- Profile: preferred-name correction validation, verified-claim-only contact synchronization, If-Match/ETag conflicts, scope/purpose denial, non-disclosure of contact values, append-only prior-value/verification history and audit transactionality; identity-provider challenge delivery, sensitive identity-change review and notice revisions remain unimplemented.
- Verification: Level 0–3 transitions, reviewer department scope, required reason, expiration/revalidation, request-more-info, appeal, no AI auto-approval and document expiry.
- Applications/departments: ownership, active/inactive, redirect allowlist, environment isolation, scope approval/expiry, credential rotation/revocation and membership removal.
- Resident UI: overview, pass, profile, verification, services, consents, access history, privacy, notification and session flows; mobile, keyboard, screen-reader and multilingual coverage.
- Better Getafe: login/consent, PKCE callback, profile-only authorized autofill, account linking, existing service requests, logout and CMS separation.

## Security and authorization tests

- OIDC conformance: state/nonce/PKCE required, authorization code replay, issuer/audience/algorithm/signature/expiry mismatch, JWKS rotation and refresh-token reuse/revocation.
- Matrix tests: resident/app/department/staff/purpose/lawful-basis/grant/field/resource intersection. Every absent, expired, disabled or mismatched element denies.
- IDOR: substitute another resident, department, app, case, document, consent or QR token ID.
- Enumeration/export: page bounds, query cost/rate limits, response-size ceiling, no bulk endpoints, and generic not-found behavior.
- Database: direct anon/authenticated Data API denial, RLS tests, view/function exposure, SQL injection, narrow DB role, migration least privilege.
- Upload: MIME spoof, malware, oversized file, path/key traversal, guessed URL, expired grant and cross-case download.
- QR: replay, expired, wrong verifier/app/purpose, concurrent use, brute force and information leakage.
- Admin/insider: least privilege, MFA, separation of duties, self-escalation, disabled accounts, reason enforcement, audit integrity.
- QA Tester: only synthetic/masked datasets, assigned read routes, all direct writes denied, no unrestricted resident APIs.

## Reliability and performance

Test database/Redis/IdP/storage outage behavior, fail-closed private reads, non-sensitive public operation, retry/idempotency, outbox delivery, key rotation, backup restore, disaster recovery, rate-limit behavior and concurrent profile/QR consume. Load tests use realistic synthetic distributions and agreed targets, monitor Supabase connection pool limits, Vercel function execution and IdP capacity. Establish target p95/availability/cost thresholds with operations before pilot.

## Release evidence

Store test reports, environment identity, migration/checksum, SAST/dependency scan, API/DAST, penetration report, accessibility report, privacy assessment, data-sharing approvals, restore evidence and unresolved-risk acceptance. No production rollout if critical/high issues, missing owner/legal approval, production test data leakage or restore failure exists.
