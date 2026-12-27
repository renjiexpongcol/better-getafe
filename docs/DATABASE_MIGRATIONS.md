# Database migration procedure

Never reset, seed or automatically migrate the production database at startup. The repository's existing migration system is `database/migrations/postgresql/*.sql` plus `public.schema_migrations`. New migration stubs were created with the Supabase CLI, then moved into this established numbered layout. Do not introduce a competing migration directory.

Before applying a migration:

1. Verify the existing target project, database and role. Check the migration journal against the working tree.
2. Capture schema/grants and an appropriate managed backup or logical backup. Test restore separately for any data-changing/destructive operation.
3. Review locks, data changes, runtime compatibility and rollback. Test in an isolated branch/database first. An access-control-only change can additionally be tested within a transaction that is rolled back.
4. Obtain explicit approval before any destructive change. Do not infer approval for drops, truncation or overwriting records.
5. Set `CMS_SUPABASE_MIGRATION_DATABASE_URL` only in a trusted operator/CI environment. The one exception is the optional portal updates described below. Use the authorized direct or Session pooler connection. The legacy `DIRECT_DATABASE_URL` is supported only as an explicitly supplied migration credential; the operator never falls back to runtime `DATABASE_URL`. Use port 5432; transaction pooling is rejected because migration locks require session semantics.
6. Run `npm run migrate:postgres:dry-run` to inspect, then use `npm run migrate:postgres -- --apply --confirm-ref YOUR_PROJECT_REFERENCE --allow-reviewed-migrations` intentionally from a trusted host for reviewed pending changes to an existing database. The runner acquires the shared application migration freeze lock exclusively, runs each unapplied SQL file in a transaction and journals the file only after success. It prints concise progress by default; add `--verbose` to include the catalog.
7. Verify schema readiness, privileges, data counts and an application request before release.

On 2026-11-27, migration 056 was tested with BEGIN/ROLLBACK, then applied through the connected Supabase migration tool. It enables RLS and revokes application-table, sequence, function and view grants from browser roles. It preserves the explicit `portal_api.categories` grant and does not delete records or existing policies. The prior table grants, RLS states and additional ACL/default metadata are in `artifacts/production-readiness/database-permissions-*.json`.

Migration 057 adds private scheduled-run and managed-worker-heartbeat tables and indexes, with RLS and no browser grants. It was applied without altering application records. Both filenames were recorded in the existing application journal, so running the repository migrator will not reapply them. Supabase also records its own tool migration history.

Migration 059 adds the private CivicTech request intake table, its constraints/index, RLS, and a grant/policy for the installation's generated `getafe_app_<identity>` role when that role already exists. The verified schema reference was advanced by merging only the migration-owned table catalog delta after checking the applied checksum and RLS; unrelated live catalog objects were not adopted. On 2026-11-29 it was applied to the configured development project, verified through the restricted runtime role, and rerun with zero pending migrations. The runtime permission check used a temporary insert inside a transaction and rolled it back.

On 2026-11-29, the first migration connection attempt returned SQLSTATE `XX000` (`EMAXCONNSESSION`): the Supabase Session Pooler had reached its 15-session cap. No schema inspection or changes occurred on that attempt. The operator now retries only that explicit capacity error with bounded backoff, reports the pool exhaustion separately, requires an explicit migration credential, and never falls back to the restricted runtime URL. Configure `CMS_SUPABASE_MIGRATION_DATABASE_URL`; `DIRECT_DATABASE_URL` remains a migration-only legacy alias.

Do not automatically roll back 056: restoring broad anonymous grants would reopen the security exposure. If a legitimate public client needs data, create a reviewed, field-limited projection rather than restoring account access. The existing public categories view intentionally uses owner execution over a fixed three-column projection; broad public backing-table grants are unnecessary.

Default privileges are repaired for the executing migration owner (`postgres`). Other privileged database owners can still create new grants; enforce the same standard in future migrations and rerun the security advisors. The replacement installation now uses a tested restricted runtime role; see [DATABASE_RECOVERY_REPORT.md](DATABASE_RECOVERY_REPORT.md). Migration 058 adds durable installation identity, signed maintenance journals and first-admin setup control. The separate migration credential remains operator-only.

## Applying updates from the admin portal

Admin shows a notice when a release brings migrations that are not applied. A super administrator can apply them in Settings → Database with an authenticator code and a confirmation.

This is off by default. It works only when `CMS_SUPABASE_MIGRATION_DATABASE_URL` is set in the Vercel production environment. That is a trade-off: the website then holds the owner credential of its database, so someone who takes over the server could change any table. Leave it unset to keep the owner credential on operator computers; the portal then records a signed request and shows the command to run.

When it is on, the server:

- refuses a connection that belongs to another Supabase project or database identity;
- runs only the migrations and default records in the deployed release, and only when they match its manifest;
- refuses any pending migration that is not a compatible migration;
- uses each authenticator code once, limits attempts, holds the migration lock, and writes the request and its result to the audit log.

It does not take a backup. Take one first with `node scripts/database.mjs backup`.

## Compatible migrations

Name a migration `NNN_description_compat.sql` only when both the previous and the next release work with it applied. The server then keeps sign-in, administration and submissions available while the database is one step ahead of or behind the release, including after a rollback. Any other pending, newer or edited migration still stops those features.

A compatible migration may add an index, a new table, or a nullable column or column with a default. It must not drop, rename, rewrite or tighten anything. A new table must include its row-level security, runtime-role grant and policy.

- **Indexes only:** apply before or after deployment.
- **New tables or columns:** apply first, then deploy the release that uses them.
- **Removing something:** first release code that no longer uses it. Remove it in a later, separately reviewed migration.

This protection starts with the release that contains migration 077, so deploy that release before applying 077. Update `database/schema-manifest.json` in the same change and check it with `node scripts/check-schema-manifest.mjs`.
