# Getafe Pass security model and threat analysis

## Security objectives

Protect resident confidentiality, identity integrity, service availability, privilege boundaries and the integrity of proof/review records. Deny by default. The IdP authenticates; Registry API authorization determines each data operation. A valid login, Getafe Pass ID, ID token, QR screenshot or general department membership is never sufficient by itself to read a resident record.

## Principal threats and controls

| Threat | Control / test |
| --- | --- |
| Credential stuffing, takeover, account recovery abuse | Maintained IdP; breached-password policy, throttling, MFA/passkeys, generic recovery responses, risk monitoring, session revocation |
| Authorization code interception or login CSRF | OIDC Authorization Code + PKCE S256, state and nonce, exact redirects, issuer/audience validation, single-use codes |
| Token theft/replay | Short access-token TTL, refresh rotation and reuse detection, secure HttpOnly same-site BFF session where applicable, revocation checks, no tokens in logs/storage |
| Cross-client token substitution | Validate issuer, audience, client, authorized scopes and subject; distinct client IDs/keys per app/environment |
| IDOR and cross-department access | Server-side ABAC/RBAC and record/field filters on every request; deny unknown scopes; tests against another resident, app, department and role |
| Enumeration and scraping | Exact authorized lookup only, pagination, query cost bounds, rate limits, generic errors/timing where feasible, alerting and export prohibition |
| Excessive consent/app scopes | Approval workflow, per-field data map, purpose expiry, resident revocation for optional grants, periodic access recertification |
| Malicious/oversized verification upload | Private quarantine, allowlisted types, signature inspection, malware scan, size limits, random object key, no public reads, short-lived scoped grants |
| Forged/replayed QR | Random opaque token stored hashed, one use, short TTL, verifier/client/purpose binding, authorization at consume, rate limit; no PII in QR |
| Duplicate-record false merge | Human review and two-person authorization; transaction and lineage; reversal procedure; no automatic fuzzy/AI merge |
| Insider misuse or audit tampering | Least privilege, separation of duties, reason capture, immutable/tamper-evident audit export, alerts and auditor access isolation |
| DB/API key disclosure | Private network, server-only secret manager, no service role in browser, rotation, narrow database role, tested RLS as defense in depth |
| XSS/CSRF/CORS/SQL injection | Framework escaping, CSP, output encoding, parameterized SQL, CSRF/origin controls for cookies, strict exact CORS, dependency scanning |
| AI leakage | No resident PII/document sent to model vendors by default; redaction and approved purpose required for any future use |
| Provider/operator outage | Multi-factor emergency admin recovery, tested backups, key escrow under dual control, restore/runbook exercises, documented degraded mode |

## OIDC and token requirements

Use an established IdP with current supported security patches. Public clients must use PKCE S256 and have no secret. Confidential clients use vault-held credentials and rotation. Require exact redirect and logout URI matching, stable environment-specific issuer, `state`, `nonce`, correct `iss`, `aud`, `exp`, signature/algorithm and scope validation. Do not accept unsigned tokens or select a key/issuer from untrusted request claims. JWKS retrieval must handle rotation and cache safely. Define access and refresh expiry, revocation, logout, replay response, clock skew and signing-key rotation in the selected IdP deployment. Keep token claims minimal: opaque `sub`, issuer, audience, times and approved scopes; no DOB/address/verification document data.

## Audit and response

Record successful and denied reads, writes, QR attempts, account links, grants, administrative changes, verification decisions, credential/client rotation and exports. Capture actor/app/department, purpose, requested fields, result, timestamp and request ID. Redact secrets, passwords, OTPs, bearer tokens, raw documents and unnecessary values. Forward restricted append-only events to a separate protected sink; DB tables alone are not immutable. Define detection rules, response owner, containment, preservation and NPC notification decision process before pilot.

Current admin draft routes require a signed `getafe-pass-platform-admin` role claim and an independently approved `getafe-pass:platform-admin` permission on an enabled caller application in an enabled department. This is defense in depth: a client registration cannot grant itself the IdP role, and the IdP role alone is insufficient. Local Keycloak declares the role and mapper but assigns it to no user. Draft routes are non-activating and create no scopes, purposes, client credentials, or IdP configuration; separately reviewed privileged approval/provisioning workflows are still required.

Contact synchronization uses a separate approved scope and purpose and accepts no contact value in the request body. Only email/mobile claims marked verified in the validated OIDC access token can update the resident's linked record. Read access to the version ETag is limited to clients with an approved profile-update or contact-sync permission, reducing profile-change side channels for read-only clients.

## Security release gates

- Security architecture/threat review approved and every high-risk finding remediated or explicitly accepted by the accountable owner.
- OAuth/OIDC conformance and negative tests pass; secrets and signing keys have rotation/recovery procedures.
- Cross-user, cross-department, cross-client and field-scope tests fail closed, including forged tokens and stale grants.
- Private storage and RLS/API exposure reviewed; backup, restore and key recovery demonstrated.
- Dependency, image, API, web, mobile, accessibility and penetration assessment completed for pilot scope.
- Operational audit monitoring, incident response, rate limits, rollback and support are staffed.

## References

- [Keycloak OIDC layers and endpoints](https://www.keycloak.org/securing-apps/oidc-layers)
- [Supabase product security guidance](https://supabase.com/docs/guides/security/product-security)
- [Supabase Data API exposure and RLS](https://supabase.com/docs/guides/api/securing-your-api)
