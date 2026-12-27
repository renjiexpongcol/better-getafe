import fs from 'node:fs/promises';
import pg from 'pg';
import { databaseProjectRef, getSupabaseDatabaseUrl, supabaseConnectionOptions } from '../services/postgres.js';
import { connectWithMigrationRetry } from './migrationConnection.js';
import { digest } from './catalog.js';
import { inspectDatabase, migrationFiles } from './maintenance.js';
import { executeMaintenanceJob } from './jobs.js';
import { isCompatibleMigration } from './readiness.js';

// Runs database updates that a super administrator confirmed in the portal.
// The owner connection is opened for one request only. It can run nothing but
// the migrations and default records shipped with this release.
export const portalActions = ['migrate', 'seed'];
const refused = (message, code) => Object.assign(new Error(message), { code, refused: true });

export function portalMaintenanceAccess(env = process.env) {
  const url = String(env.CMS_SUPABASE_MIGRATION_DATABASE_URL || '').trim();
  if (!url) return { ready: false, reason: 'not_configured' };
  const target = databaseProjectRef(getSupabaseDatabaseUrl(env).url);
  if (!target || databaseProjectRef(url) !== target) return { ready: false, reason: 'different_database' };
  return { ready: true, url };
}

export async function runPortalMaintenance({ id, action, instance, projectRef }, {
  env = process.env, createClient = options => new pg.Client(options), execute = executeMaintenanceJob, inspect = inspectDatabase,
} = {}) {
  if (!portalActions.includes(action)) throw refused('This action needs an operator.', 'OPERATOR_REQUIRED');
  const access = portalMaintenanceAccess(env);
  if (!access.ready) throw refused('Running updates from the portal is not set up.', 'NOT_CONFIGURED');
  const expected = JSON.parse(await fs.readFile(new URL('../../../database/schema-manifest.json', import.meta.url), 'utf8'));
  const migrations = await migrationFiles();
  if (expected.migrationDigest !== digest(migrations.map(({ version, checksum }) => ({ version, checksum })))) {
    throw refused('The update files do not match this release.', 'RELEASE_MISMATCH');
  }
  const options = { ...supabaseConnectionOptions('database', { ...env, DATABASE_URL: access.url }), connectionTimeoutMillis: 10000, query_timeout: 90000, application_name: 'getafe-portal-maintenance' };
  const client = await connectWithMigrationRetry(() => createClient(options));
  client.on?.('error', () => {});
  try {
    const before = await inspect(client, { expected, migrations });
    if (!instance || before.identity.instance !== instance) throw refused('The update connection belongs to another database.', 'DIFFERENT_DATABASE');
    if (before.pendingMigrations.some(version => !isCompatibleMigration(version))) {
      throw refused('This update changes existing data structures, so an operator must run it.', 'OPERATOR_REQUIRED');
    }
    return await execute(client, { id, projectRef, expected, migrations, allowReviewedChanges: true });
  } finally { await client.end().catch(() => {}); }
}
