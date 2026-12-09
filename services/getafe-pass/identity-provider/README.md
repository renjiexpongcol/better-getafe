# Local Getafe Pass identity-provider evaluation

This isolated Keycloak realm is for synthetic local development only. It uses HTTP, Keycloak's development mode, an ephemeral embedded database, and one loopback-bound port. It is not a staging or production configuration. Do not enter real resident information or reuse production credentials.

The realm enables self-registration with email verification, configures a public Better Getafe development client for Authorization Code + PKCE S256, and adds the `getafe-pass-api` audience. It includes preferred-name correction and verified-contact synchronization scopes. Email verification mail is captured by a local-only Mailpit inbox at `http://localhost:8025`; it is not sent externally. The API's own application, department, scope, and approved-purpose records remain necessary; a token scope alone does not authorize registry access. Phone verification is not configured by this evaluation realm.

## Start locally

Install Docker Compose, then set fresh local-only bootstrap credentials in PowerShell:

```powershell
$env:GETAFE_PASS_LOCAL_ADMIN_USERNAME = 'local-admin'
$env:GETAFE_PASS_LOCAL_ADMIN_PASSWORD = Read-Host 'Local Keycloak password'
docker compose -f services/getafe-pass/identity-provider/compose.yaml up
```

Keycloak is available at `http://localhost:8080`; Mailpit captures verification mail at `http://localhost:8025`; the development realm issuer is `http://localhost:8080/realms/getafe-development`. Configure the registry service with that issuer and `GETAFE_PASS_API_AUDIENCE=getafe-pass-api`. Its local registry database needs `migrations/001_registry_foundation.sql`, then `migrations/002_profile_change_history.sql`, then `migrations/dev/001_synthetic_local_access.sql`; never use that synthetic seed outside local development.

The realm import contains no users or client secrets. The localhost callback URL and HTTP issuer are permitted only in local mode. For shared environments, select and operate an approved maintained provider with TLS, separate environments, supported database, backup/restore, key rotation, operator MFA/RBAC, monitoring, and documented recovery.

This is an evaluation candidate, not a provider-selection decision. Docker was not available in the implementation environment, so runtime startup and Keycloak realm-import behavior still require local verification.
