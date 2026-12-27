// Runtime checks deliberately avoid schema reconstruction and catalog dumps.
// Full definition, seed and grant verification belongs to db:verify/admin tools.
const optionalDiscordObjects = new Set([
  'columns:discord_notification_status','columns:discord_notification_attempts',
  'columns:discord_notification_next_attempt_at','columns:discord_notification_sent_at',
  'constraints:civictech_requests_discord_notification_attempts_check','constraints:civictech_requests_discord_notification_status_check',
  'indexes:civictech_requests_discord_retry_idx',
]);
const optionalCoreMigrations = new Set([
  '060_civictech_discord_delivery.sql',
  '061_municipal_data_hub.sql',
  '062_emergency_hotlines.sql',
  '065_enable_philatlas_barangay_fallback.sql',
  '066_barangay_geographic_analysis.sql',
]);
const optionalFeatureTables = new Set([
  'geo_data_sources','geo_entities','geo_entity_relationships','geo_place_geometries',
  'geo_entity_aliases','geo_entity_history','geo_source_versions','geo_import_jobs',
  'geo_import_errors','geo_source_records','geo_data_observations',
  'geo_verification_records','geo_data_conflicts','geo_community_submissions',
  'geo_submission_reviews','geo_data_revisions','geo_data_audit_logs',
  'emergency_agency_categories','emergency_agencies','emergency_agency_contacts',
  'emergency_agency_social_links','emergency_agency_operating_hours',
  'emergency_contact_verifications','emergency_banners','emergency_settings','emergency_audit_logs',
  'indexnow_submissions',
]);
// A migration named NNN_description_compat.sql is reviewed to work with both
// the previous and the next release: it only adds objects and nothing requires
// them. See docs/DATABASE_MIGRATIONS.md for the rules.
const compatibleMigration = /^(\d+)_[a-z0-9_]+_compat\.sql$/;
const migrationNumber = version => Number(/^\d+/.exec(version)?.[0] ?? NaN);
export const isCompatibleMigration = version => compatibleMigration.test(version);

// The database can be ahead of this release after a rollback, or while a new
// release is still being deployed. Only newer compatible migrations qualify.
function aheadOfRelease(report) {
  const newest = Math.max(...(report.releaseMigrations || []).map(migrationNumber));
  return report.state === 'inconsistent_migrations' && Number.isFinite(newest)
    && !report.changedMigrations?.length && report.unknownMigrations?.length > 0
    && report.unknownMigrations.every(version => isCompatibleMigration(version) && migrationNumber(version) > newest);
}
export function supportsCoreRuntime(report) {
  // Optional migrations add separate features or update source metadata. Keep
  // core routes available while the installation is otherwise compatible.
  const pending = report.pendingMigrations || [];
  const pendingCompatible = pending.some(isCompatibleMigration);
  // A full check also lists every column and index of a table that is missing.
  const missingFeatures = new Set((report.missingObjects || []).filter(row => row.kind === 'tables' && optionalFeatureTables.has(row.name)).map(row => row.name));
  return (report.state === 'outdated' && pending.length > 0 || aheadOfRelease(report))
    && pending.every(version => optionalCoreMigrations.has(version) || isCompatibleMigration(version))
    && !report.missingObjects?.some(row => {
      // An index changes speed, not behaviour.
      if (row.kind === 'indexes' && pendingCompatible) return false;
      if (missingFeatures.has(row.kind === 'tables' ? row.name : row.table)) return false;
      return row.table !== 'civictech_requests' || !optionalDiscordObjects.has(`${row.kind}:${row.name}`);
    })
    && !report.missingChecksums?.length && !report.schemaDrift?.length
    && !report.missingSystemRecords?.length && report.runtimeRole?.ready !== false && Boolean(report.identity?.instance);
}
export async function inspectRuntimeDatabase(client, expected) {
  const { rows: tables } = await client.query(`SELECT c.relname AS name FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p')`);
  const names = new Set(tables.map(row => row.name));
  const missingObjects = expected.catalog.tables.filter(row => !names.has(row.name)).map(row => ({ ...row, kind: 'tables' }));
  if (!names.has('schema_migrations') || !names.has('getafe_database_identity')) {
    return { state: names.size ? 'partially_initialized' : 'empty', missingObjects, identity: {} };
  }
  const { rows: [snapshot] } = await client.query(`SELECT current_database() AS database,
    current_user AS role,(SELECT id FROM getafe_database_identity WHERE singleton=TRUE) AS instance,
    (SELECT json_agg(json_build_object('version',version,'checksum',checksum)) FROM schema_migrations) AS migrations`);
  const journal = snapshot.migrations || [];
  const files = new Map(expected.migrations.map(row => [row.version, row.checksum]));
  const applied = new Map(journal.map(row => [row.version, row.checksum]));
  const pendingMigrations = [...files.keys()].filter(version => !applied.has(version));
  const changedMigrations = journal.filter(row => row.checksum && files.has(row.version) && files.get(row.version) !== row.checksum).map(row => row.version);
  const unknownMigrations = journal.filter(row => !files.has(row.version)).map(row => row.version);
  const missingChecksums = journal.filter(row => !row.checksum).map(row => row.version);
  const state = changedMigrations.length || unknownMigrations.length ? 'inconsistent_migrations'
    : pendingMigrations.length ? 'outdated' : missingObjects.length ? 'missing_objects'
      : !snapshot.instance ? 'missing_system_records' : missingChecksums.length ? 'unverified_migration_history' : 'healthy';
  const releaseMigrations = [...files.keys()];
  const runtimeCompatible = supportsCoreRuntime({ state, pendingMigrations, changedMigrations, unknownMigrations, releaseMigrations, missingObjects, missingChecksums, identity: snapshot });
  return { state, identity: { database: snapshot.database, role: snapshot.role, instance: snapshot.instance },
    missingObjects, pendingMigrations, changedMigrations, unknownMigrations, missingChecksums,
    runtimeCompatible,
    verification: 'runtime_identity_migrations_tables' };
}
