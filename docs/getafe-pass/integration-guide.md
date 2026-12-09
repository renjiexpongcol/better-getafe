# Getafe Pass application integration guide

## Status

This guide describes the proposed contract. The registry has an unconfigured API implementation for registration and authenticated self reads, but there is no live Getafe Pass issuer or deployed API. Do not use Better Getafe's current resident login endpoints as a substitute OIDC provider.

## Register an application

Obtain approval from the owning department and platform administrator. Register each environment separately with a named owner, description, data map, purpose/lawful basis, requested scopes, support contact and exact HTTPS redirect/logout URLs. Public SPA/mobile applications use Authorization Code + PKCE S256, with no client secret. Backend services use a confidential client and vault-held secret/private key. Do not register wildcard redirect URLs, localhost in production, or unapproved custom schemes.

## OIDC sign-in flow

Use a maintained OIDC client library. Load the issuer's discovery document from configured metadata; validate TLS and issuer. Generate cryptographically random state, nonce, and PKCE verifier/challenge. Redirect to authorization with `response_type=code`, exact client ID/redirect, `scope=openid` plus approved minimum scopes, `state`, `nonce`, and `code_challenge_method=S256`. Validate state at callback and exchange the code with the verifier. Validate the returned ID token signature against JWKS and verify `iss`, `aud`, `exp`, nonce and allowed algorithm. Keep refresh tokens in a server-side BFF or OS secure storage; never localStorage. Use short-lived access tokens and handle refresh-token rotation/reuse as sign-out/security event.

For web apps, prefer a backend-for-frontend with Secure, HttpOnly, SameSite cookies and CSRF/origin checks. Never share Getafe Pass cookies with client apps. Logout clears the local session and invokes the registered provider end-session flow; server-side token revocation is required where supported.

## Call resident APIs

Register a resident with `POST /api/v1/residents/registration` using a bearer token carrying the approved `resident:register` scope. Send only first name, last name, and optional profile/contact values approved for the `resident-registration` purpose. Client-supplied email/mobile values are stored unverified. A contact is marked verified only from a signed OIDC `email_verified: true` or `phone_number_verified: true` claim, with the matching token scope and registered app/purpose field approvals. A successful response is idempotent for the authenticated issuer/subject and never overwrites an existing profile.

Call `GET /api/v1/residents/me` with the API audience token and an approved `X-Processing-Purpose` header. Handle 401 (re-authenticate), 403 (scope/purpose not approved), 429 (back off), and request-ID-bearing 5xx safely. Request only fields needed by the specific service. Use the API response for current approved profile values rather than maintaining a duplicate resident registry. Department case records remain in the department system. Never log access tokens or returned personal information.

The resident self-service portal can call `GET /api/v1/applications` and `GET /api/v1/consents` to show connected applications and the resident's own grants. These endpoints require the explicitly approved `resident:consents` scope for the calling application. Use `POST /api/v1/consents/revoke` with `{ "grantId": "..." }` to revoke an optional grant. Revocation applies only to a grant whose registered purpose requires resident authorization; this endpoint cannot withdraw or rewrite a separate statutory/public-task basis. A 204 response is idempotent for a grant already revoked by that resident.

## Account linking

Do not link an existing Better Getafe account from matching email alone. Require a current authenticated session to the existing account and a fresh Getafe Pass authentication, both with CSRF/state protections; verify contact ownership as required, present the link consequence, write an auditable unique identity-link record, and give the user unlink/help path subject to legal and account-integrity constraints. Conflicts enter human review; never transfer staff/admin roles to a resident identity.

## Example (framework-neutral)

```js
// Pseudocode: use a maintained OIDC client, never hand-roll token validation.
const issuer = await Issuer.discover(process.env.GETAFE_PASS_ISSUER_URL)
const client = new issuer.Client({
  client_id: process.env.GETAFE_PASS_CLIENT_ID,
  redirect_uris: [process.env.GETAFE_PASS_REDIRECT_URI],
  response_types: ['code'],
})
const authorizationUrl = client.authorizationUrl({
  scope: 'openid profile', // only scopes approved for this application
  code_challenge: pkceChallenge,
  code_challenge_method: 'S256',
  state,
  nonce,
})
```

The example is illustrative; actual endpoint names, response behavior, scopes and library must be verified against the selected provider and live non-production configuration.

## Operational rules

Separate dev/stage/prod client IDs and credentials. Rotate secrets without putting them in source control. Pin dependencies. Maintain contact/incident owners. Verify provider discovery and signing key rollover. Request only APIs listed in the approved application record. A disconnected/revoked app must stop processing and delete locally cached profile fields according to its approved retention schedule.
