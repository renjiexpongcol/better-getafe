# Getafe Pass resident portal

This is a standalone Vite/React client for resident self-service. It does not import the Better Getafe portal shell and contains no identity or API secrets.

## Local configuration

Set these public Vite environment variables in the local environment before starting or building this workspace:

| Variable | Purpose |
| --- | --- |
| `VITE_GETAFE_PASS_ISSUER` | Exact OIDC issuer URL from the selected provider |
| `VITE_GETAFE_PASS_CLIENT_ID` | Public client identifier registered for this SPA |
| `VITE_GETAFE_PASS_REDIRECT_URI` | Exact registered sign-in callback URL; the app handles the authorization response on this URL |
| `VITE_GETAFE_PASS_POST_LOGOUT_URI` | Exact registered post-logout return URL |
| `VITE_GETAFE_PASS_API_URL` | Getafe Pass API origin, without `/api/v1` |

The OIDC client uses Authorization Code with PKCE. The user/token store is in memory only; `sessionStorage` is used for the OIDC state/nonce/verifier transaction. Silent renew and refresh tokens are not requested. An expired session requires sign-in again. Never add `client_secret`, refresh tokens, or service credentials to Vite variables or browser code.

The public client registration must allow the exact redirect and logout URLs and request `openid profile email resident:basic resident:consents resident:profile:update`. Configure the API's `GETAFE_PASS_ALLOWED_ORIGINS` with the exact portal origin. Approve the `resident-self-service` purpose and matching application/department scopes before expecting profile data. The profile endpoint requires `X-Processing-Purpose: resident-self-service`; the connected service and consent endpoints are limited by the signed `resident:consents` scope and application registration.

## Build

```sh
npm run build --workspace=@getafe/resident-app
```

The static artifact is written to `dist/apps/resident-app`. A deployer must configure SPA fallback for the callback URL and a restrictive Content Security Policy that permits only the approved identity provider and API. This workspace build does not configure or perform deployment.

## Current workflow limits

- The portal shows only fields returned by the approved API projection.
- Preferred name correction uses the profile ETag and `If-Match`; legal identity, contact, and residency changes require separate review/verification workflows that are not implemented yet.
- The digital pass is an identity summary only; QR issuance and verification are not available yet.
- Notification, service request, security/session history, multilingual content, and privacy request workflows remain future work.
- No provider, production origin, production resident data, or deployment is configured here.
