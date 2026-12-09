import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import test from 'node:test'
import { migrationFiles } from '../server/src/database/maintenance.js'

test('the QA account migration applies to an empty isolated PostgreSQL database', async () => {
  const db = new PGlite()
  try {
    await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE TABLE schema_migrations(version text primary key, applied_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP, checksum text)')
    for (const migration of await migrationFiles()) {
      await db.exec('BEGIN')
      try {
        await db.exec(migration.sql)
        await db.query('INSERT INTO schema_migrations(version,checksum) VALUES($1,$2)', [migration.version, migration.checksum])
        await db.exec('COMMIT')
      } catch (error) {
        await db.exec('ROLLBACK').catch(() => {})
        throw new Error(`${migration.version} failed in the isolated migration run: ${error.message}`, { cause: error })
      }
    }

    const columns = (await db.query("SELECT column_name,data_type,is_nullable,column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='users'")).rows
    assert.deepEqual(columns.find(column => column.column_name === 'qa_active'), { column_name: 'qa_active', data_type: 'boolean', is_nullable: 'NO', column_default: 'true' })
    assert.equal(columns.find(column => column.column_name === 'qa_modules')?.data_type, 'jsonb')
    assert.equal(columns.find(column => column.column_name === 'qa_expires_at')?.data_type, 'timestamp with time zone')
    assert.ok((await db.query("SELECT 1 FROM pg_indexes WHERE schemaname='public' AND indexname='users_qa_tester_expiry_idx'")).rowCount)
    assert.ok((await db.query("SELECT 1 FROM pg_constraint WHERE conrelid='users'::regclass AND conname='users_qa_modules_array_check'")).rowCount)

    await db.query("INSERT INTO users(id,name,email,password,role,created_at,updated_at) VALUES('qa-fixture','QA Tester','qa@example.test','hashed','qa_tester',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)")
    await db.query("UPDATE users SET qa_modules='[\"dashboard\",\"content\"]'::jsonb WHERE id='qa-fixture'")
    await assert.rejects(db.query("UPDATE users SET qa_modules='{}'::jsonb WHERE id='qa-fixture'"), /users_qa_modules_array_check/)
    const row = (await db.query("SELECT qa_active,qa_modules,qa_expires_at FROM users WHERE id='qa-fixture'")).rows[0]
    assert.equal(row.qa_active, true)
    assert.deepEqual(row.qa_modules, ['dashboard', 'content'])
    assert.equal(row.qa_expires_at, null)
    const history = (await db.query("SELECT version FROM schema_migrations WHERE version='072_qa_tester_accounts.sql'")).rows
    assert.equal(history.length, 1)
  } finally {
    await db.close()
  }
})
