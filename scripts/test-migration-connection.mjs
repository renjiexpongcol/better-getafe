import test from 'node:test';
import assert from 'node:assert/strict';
import { getMigrationDatabaseUrl } from '../server/src/services/postgres.js';
import { databaseFailure } from '../server/src/database/maintenance.js';
import { resolveApiRoutePolicy } from '../server/src/services/apiRoutePolicy.js';
import { connectWithMigrationRetry } from '../server/src/database/migrationConnection.js';

test('dedicated migration credentials take precedence over the legacy alias', () => {
  assert.deepEqual(getMigrationDatabaseUrl({
    CMS_SUPABASE_MIGRATION_DATABASE_URL: 'postgresql://migration:secret@db.example.supabase.co:5432/postgres?sslmode=require',
    DIRECT_DATABASE_URL: 'postgresql://legacy:secret@db.example.supabase.co:5432/postgres?sslmode=require',
  }), {
    url: 'postgresql://migration:secret@db.example.supabase.co:5432/postgres?sslmode=require',
    variable: 'CMS_SUPABASE_MIGRATION_DATABASE_URL',
  });
});

test('legacy DIRECT_DATABASE_URL remains an explicit migration-only fallback', () => {
  assert.deepEqual(getMigrationDatabaseUrl({
    DIRECT_DATABASE_URL: 'postgresql://migration:secret@db.example.supabase.co:5432/postgres?sslmode=require',
  }), {
    url: 'postgresql://migration:secret@db.example.supabase.co:5432/postgres?sslmode=require',
    variable: 'DIRECT_DATABASE_URL',
  });
});

test('migration credentials never fall back to an application runtime URL', () => {
  assert.deepEqual(getMigrationDatabaseUrl({
    DATABASE_URL: 'postgresql://runtime:secret@db.example.supabase.co:5432/postgres?sslmode=require',
    CMS_SUPABASE_DATABASE_URL: 'postgresql://runtime:secret@db.example.supabase.co:5432/postgres?sslmode=require',
  }), { url: '', variable: 'CMS_SUPABASE_MIGRATION_DATABASE_URL' });
});

test('Supabase session pool exhaustion has a specific actionable classification', () => {
  assert.equal(databaseFailure({ code: 'XX000', message: '(EMAXCONNSESSION) max clients reached in session mode' }), 'session_pool_exhausted');
});

test('CivicTech submission endpoint is explicitly classified as public JSON intake', () => {
  const policy = resolveApiRoutePolicy('POST', '/api/civictech/requests');
  assert.equal(policy?.methodAllowed, true);
  assert.equal(policy?.access, 'PUBLIC');
  assert.equal(policy?.body, 'json');
  assert.match(policy?.validation || '', /rate limit/i);
});

test('migration connection retries only explicit Session Pooler capacity failures', async () => {
  let attempts = 0;
  const delays = [];
  const client = await connectWithMigrationRetry(() => ({
    async connect() {
      attempts += 1;
      if (attempts < 3) throw Object.assign(new Error('(EMAXCONNSESSION) max clients reached in session mode'), { code: 'XX000' });
    },
    async end() {},
  }), { wait: async delay => delays.push(delay) });
  assert.ok(client);
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [500, 1000]);
});

test('migration connection does not retry authentication or privilege failures', async () => {
  let attempts = 0;
  await assert.rejects(connectWithMigrationRetry(() => ({
    async connect() { attempts += 1; throw Object.assign(new Error('password authentication failed'), { code: '28P01' }); },
    async end() {},
  }), { wait: async () => assert.fail('unexpected retry') }), /password authentication failed/);
  assert.equal(attempts, 1);
});
