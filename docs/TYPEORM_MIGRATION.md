# Moving to TypeORM

New database code uses TypeORM. Raw SQL through `getCmsPool`, `getPortalPool`, `getPostgresRuntime` and `postgresCompatibility.js` is deprecated: it still works, and is replaced one module at a time.

| File | Purpose |
| --- | --- |
| `server/src/entities/index.js` | Table definitions |
| `server/src/database/orm.js` | `withRepository` and `withTransaction` |

## Rules

- **Connections:** never create another `DataSource`. `orm.js` borrows connections from the existing pool, which keeps the connection limit, TLS checks and the lock that pauses writes during a migration.
- **Transactions:** inside `withTransaction`, use only the manager it gives you. A serverless instance has one connection, so asking for a second one never finishes.
- **Schema:** change it only with the numbered SQL files described in [DATABASE_MIGRATIONS.md](DATABASE_MIGRATIONS.md). `synchronize` and TypeORM migrations stay off, because the SQL files also hold access rules, triggers and grants.
- **New columns:** TypeORM names every column it reads. Apply the migration before releasing the entity change.
- **Dates:** pass `Date` objects. TypeORM reads text without a time zone as local time.
- **Clearing a value:** pass `null`. TypeORM ignores `undefined`.
- **Special SQL:** advisory locks, `SKIP LOCKED` queues and search may use `manager.query` inside `withTransaction`.

## Progress

Moved: categories, popular services, contact messages, departments, destinations, managed content.

Still on raw SQL, in suggested order:

1. Officials, content media, media library, barangays, news
2. Newsletter, calendar, streaming, notifications, AI, integrations, schools
3. E-services, payments, accounts, sign-in and permissions
4. The Getafe Pass service, which has its own connection

The migration, backup and repair tools in `server/src/database` and `scripts` stay on `pg`: they manage the schema itself.

Remove the deprecated functions when nothing uses them. Compare the old and new results of each module against a database built from the SQL files before releasing it.
