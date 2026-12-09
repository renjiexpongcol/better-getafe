# Getafe Pass logical data model

This is the logical model for `services/getafe-pass/migrations/001_registry_foundation.sql` and `002_profile_change_history.sql`. Both migrations have been exercised in isolated PGlite tests only; neither has been applied to a hosted or production database. The current schema covers departments, applications/scopes, residents, verified IdP links, minimal profiles/addresses, append-only preferred-name and verified-contact history, purposes, grants, and access/audit events. Other sensitive profile-change requests, verification cases/documents, outbox, privacy requests and QR challenges remain future migrations. Profile history contains prior/new profile values; its retention schedule requires DPO/legal approval before real resident records are used. Use a dedicated registry database (preferred) or an isolated service-owned private schema only after isolation and ownership review. All identifiers are opaque UUIDs. The Getafe Pass ID is a separate random public service identifier; it must never be a primary credential.

| Entity | Key fields | Owner / safeguards |
| --- | --- | --- |
| `identity_links` | `id`, `idp_issuer`, `idp_subject`, `resident_id`, `verified_at`, timestamps | Registry; unique `(issuer, subject)`; only verified links; no email-based implicit matching |
| `residents` | `id`, `getafe_pass_id`, `account_kind`, `status`, `created_at`, `updated_at` | Registry; unique opaque ID; separate from portal/CMS IDs; avoid DOB/address in identifier |
| `resident_profiles` | `resident_id`, first/middle/last/suffix/preferred name, optional DOB, minimal contact refs, version | Registry; field access controls; DOB optional; optimistic concurrency version |
| `resident_profile_history` | resident, actor issuer/subject, before/after version, changed fields, prior/new preferred name or verified contact values, request/time | Private registry; append-only; actor’s own resident only; minimize access and retention |
| `resident_addresses` | resident, PSGC region/province/city/municipality/barangay codes, purok/sitio/street, effective dates, residency class/status | Registry; validated codes, effective period; not broadly exposed |
| `profile_change_requests` | resident, requested field patch, reason/purpose, status, reviewer, timestamps | Registry; sensitive values encrypted or minimized; append-only decision history |
| `verification_cases` | resident, level, type, status, department/barangay scope, expiry, reviewer, reason codes | Registry; human approval; separation of duties; auditable transitions |
| `verification_documents` | case, opaque blob key, checksum, MIME, size, scan state, retention date, uploader | Private metadata only; files in private blob store; no public DB/API read |
| `departments` | id, configurable name/code, active, owner, timestamps | Admin; actual organizational structure approved by municipality |
| `department_memberships` | department, staff subject, role, active dates | Admin; scoped to department; no global access inheritance |
| `applications` | id, name, owner department, client type, env, issuer client ref, status, redirect/logout URLs, logo ref | Admin; secrets stored in vault/IdP only; exact HTTPS URI allowlist |
| `application_scopes` | app, scope, fields, enabled, approval reference | Admin; no universal/all-resident scope |
| `processing_purposes` | code, statement, lawful basis, categories, recipients, retention, approval ref, active period | Governance; per app+department+operation; review/expiry required |
| `resident_grants` | resident, application, scope set, purpose, status, granted/revoked/expiry, notice version | Registry; consent is not assumed to replace other lawful bases |
| `data_access_events` | event UUID, actor/app/department, resident, fields/scopes, purpose, outcome, correlation, timestamp | Append-only restricted audit; avoid payload/secret copies; retention policy |
| `audit_events` | event UUID, actor, action, target, reason, previous/new redacted metadata, timestamp, integrity reference | Append-only or tamper-evident export; restricted auditor access |
| `outbox_events` | event UUID, aggregate, schema version, minimized payload, delivery status, retry data | Registry; transactional write; no secrets or excess PII |
| `privacy_requests` | resident, type, status, deadline, responsible owner, decisions | Registry; legal holds/retention reviewed |
| `qr_challenges` | hashed opaque token, resident, verifier/app, allowed response profile, expires, consumed timestamp | Registry; single-use, short TTL, no PII in token |

## Invariants

- One verified IdP issuer/subject resolves to at most one active resident identity link. Multiple login methods require explicit proof and audited linking.
- Account merge is an explicit human-reviewed transaction with source lineage, approvals and reversible mapping; matching signals only create candidate cases.
- A request returns the intersection of requested data fields, approved app scopes, department/staff permissions, purpose/lawful basis, record policy and applicable grant. Empty intersection denies.
- Resident records are never directly exposed by Supabase Data API. If Supabase is used, revoke unnecessary `anon`/`authenticated` access, enable RLS for all exposed tables, and review views/functions separately. Backend gateway credentials remain server-only.
- Every profile/verification/application/department/grant change has actor, reason, timestamp and correlation ID. Audit events exclude raw credentials, document bytes, OTPs and bearer tokens.
- Retention/erasure follows approved schedules and legal holds. No indefinite document retention by default.

## Indexing and tenancy

Index unique Getafe Pass ID, unique IdP subject, normalized approved duplicate signals, active application/client references, effective department membership, grant lookup and audit time. Use tenant/department attributes only as additional row-security predicates; never treat tenant filters alone as authorization. Paginate by stable cursor; prohibit unrestricted `SELECT *` export endpoints. Validate every RLS policy with positive and negative roles and direct SQL/API attempts.
