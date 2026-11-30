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
]);
export function supportsCoreRuntime(report) {
  // Municipal Data Hub and Emergency Directory schemas are additive. Keep
  // existing portal and auth routes available while their reviewed migration
  // is pending; their own endpoints fail closed until their tables are ready.
  return report.state === 'outdated' && report.pendingMigrations?.length > 0
    && report.pendingMigrations.every(version => optionalCoreMigrations.has(version))
    && !report.missingObjects?.some(row => {
      if (row.kind === 'tables' && optionalFeatureTables.has(row.name)) return false;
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
  // This already-versioned migration adds optional Discord retry metadata and
  // requeues a specific historical submission. Leave that data change for an
  // operator; its absence must not disable otherwise compatible sign-in/core
  // services. No other pending migration receives this exception.
  const runtimeCompatible = supportsCoreRuntime({ state, pendingMigrations, missingObjects, missingChecksums, identity: snapshot });
  return { state, identity: { database: snapshot.database, role: snapshot.role, instance: snapshot.instance },
    missingObjects, pendingMigrations, changedMigrations, unknownMigrations, missingChecksums,
    runtimeCompatible,
    verification: 'runtime_identity_migrations_tables' };
}
