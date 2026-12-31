# Moving to TypeORM

New database code uses TypeORM. Raw SQL through `getCmsPool`, `getPortalPool`, `getPostgresRuntime` and `postgresCompatibility.js` is deprecated: it still works, and is replaced one module at a time.

## The command

```
npm run typeorm:check     # show what can be moved, change nothing
npm run typeorm:update    # move it, and refresh the table definitions
```

Every Vercel build runs `typeorm:update` first, so new code is converted without anyone running it. The build checks then run on the converted code. If the conversion itself fails, the build log says so and the code is deployed as committed.

Vercel converts only the copy it deploys, not the repository. To save the conversion in the repository, run `typeorm:update`, review the changes, run the tests and commit.

The command edits code only. It never connects to the real database and never changes saved data.

It moves INSERT, UPDATE and DELETE statements on one table, and SELECT statements on one or more tables. Calculated parts, such as `COALESCE(...)`, are kept word for word in `sqlText`, and values inside `${...}` are always sent as parameters. Each one is changed only when PostgreSQL plans the old and new versions identically and the result columns have the same names, in an in-memory database built from the SQL migrations. Everything else stays as it is and is counted in the output.

| File | Purpose |
| --- | --- |
| `scripts/typeorm-update.mjs` | The command |
| `server/src/entities/tables.js` | Every table, written by the command. Do not edit |
| `server/src/database/tableRepository.js` | `tableRepository(connection, 'table')`, used by moved statements. Works on a pool, a connection or inside an existing transaction |
| `server/src/entities/index.js`, `server/src/database/orm.js` | Hand-written entities with `withRepository` and `withTransaction` |

## Rules

- **Connections:** never create another `DataSource`. `orm.js` borrows connections from the existing pool, which keeps the connection limit, TLS checks and the lock that pauses writes during a migration.
- **Transactions:** inside `withTransaction`, use only the manager it gives you. A serverless instance has one connection, so asking for a second one never finishes.
- **Schema:** change it only with the numbered SQL files described in [DATABASE_MIGRATIONS.md](DATABASE_MIGRATIONS.md). `synchronize` and TypeORM migrations stay off, because the SQL files also hold access rules, triggers and grants.
- **New columns:** TypeORM names every column it reads. Apply the migration before releasing the entity change.
- **Dates:** pass `Date` objects. TypeORM reads text without a time zone as local time.
- **Clearing a value:** pass `null`. TypeORM ignores `undefined`.
- **Every column:** use `select: '*'` with `tableRepository`. It keeps working while a migration that adds a column is waiting to be applied.
- **Special SQL:** advisory locks, `SKIP LOCKED` queues and search may use `manager.query` inside `withTransaction`.

## What stays as SQL

- **SQL built at run time:** the command cannot compare it. Move it by hand when you change that code.
- **SQL that the TypeORM query builder cannot write:** upserts with calculated values, `WITH` queries, `INSERT ... SELECT`, advisory locks and checks of the database itself.
- **Statements listed in `waitingForTests` in the command:** their tests compare the exact SQL text. Update the tests, remove the entry and run the command again.
- **Statements sent through a local function that `rowFunctions` in the command does not list:** the command does not see or count them.
- **`server/src/database`, `server/src/config` and the connection code:** they manage the schema and the connection itself.
- **The Getafe Pass service:** it has its own connection.
