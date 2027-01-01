import fs from 'node:fs/promises';
import pg from 'pg';
import { loadLocalEnvironment } from '../server/src/config/supabaseSetup.js';
import { supabaseConnectionOptions, getMigrationDatabaseUrl, getSupabaseDatabaseUrl } from '../server/src/services/postgres.js';
import { migrationFiles, expectedSchema, inspectDatabase, migrateDatabase, manifestFile, databaseFailure, databaseOperations } from '../server/src/database/maintenance.js';
import { digest } from '../server/src/database/catalog.js';
import { repairPlan, repairDatabase } from '../server/src/database/repair.js';
import { seedSystemRecords } from '../server/src/database/seeds.js';
import { configureFreshInstallation,provisionInitialAdministrator,provisionRuntimeRole } from '../server/src/database/operator.js';
import { executeMaintenanceJob } from '../server/src/database/jobs.js';
import { rebuildDerivedData,reconcileStorage } from '../server/src/database/reconciliation.js';
import { withMigrationLock } from '../server/src/database/maintenance.js';
import {historicalInventory,exportHistoricalBackup,restoreHistoricalBackup} from '../server/src/database/history.js';
import { sqlNull,sqlText,tableRepository } from '../server/src/database/tableRepository.js';
import { connectWithMigrationRetry } from '../server/src/database/migrationConnection.js';

await loadLocalEnvironment();
const operation = process.argv[2] || 'status';
const args = process.argv.slice(3);
const option = name => { const index=args.indexOf(name); return index<0?null:args[index+1]; };
const apply = args.includes('--apply');
const ref = process.env.SUPABASE_PROJECT_REF;
const environment = process.env.VERCEL_ENV || process.env.NODE_ENV || 'development';
let stage = 'configuration';
let connectionSource = null;
let client;
try {
  if (operation === 'help') {
    console.info('database.mjs status|inspect|validate|bootstrap|migrate|repair|seed|configure|admin|runtime-role|execute-job|reconcile|rebuild-derived|backup|restore-plan|restore|adopt-history|snapshot [--apply --confirm-ref PROJECT] [--allow-reviewed-migrations]. Historical read-only source: --source --source-ref REF with SOURCE_DATABASE_URL. Restore: --file BACKUP --source-ref REF [--conflicts preserve-destination|replace-defaults].');
  } else {
    const writes = ['recover','bootstrap','migrate','snapshot','repair','seed','configure','admin','runtime-role','execute-job','rebuild-derived','adopt-history','restore','approve-restored-jobs'].includes(operation);
    const sourceMode=args.includes('--source');
    if(sourceMode&&!['backup','restore-plan'].includes(operation))throw new Error('Source credentials can only be used for read-only inventory and backup export.');
    if(sourceMode&&(!process.env.SOURCE_DATABASE_URL||!option('--source-ref')))throw new Error('Supply SOURCE_DATABASE_URL securely and --source-ref before accessing historical source records.');
    if (writes && apply && (!ref || option('--confirm-ref') !== ref)) throw new Error('Pass --apply --confirm-ref with the intended Supabase project reference.');
    if (ref === 'wrgbfwexraarwxpoqzpv' && writes && apply && !args.includes('--authorize-existing-production')) throw new Error('The previous production database is protected from this recovery operation.');
    const intendedRef=sourceMode?option('--source-ref'):ref;
    const migrationConnection = writes && !sourceMode ? getMigrationDatabaseUrl(process.env) : null;
    const runtimeConnection = !writes && !sourceMode ? getSupabaseDatabaseUrl(process.env) : null;
    const selectedConnection = sourceMode
      ? { url: process.env.SOURCE_DATABASE_URL, variable: 'SOURCE_DATABASE_URL' }
      : migrationConnection || runtimeConnection;
    if (!selectedConnection?.url) {
      if (writes && !sourceMode) throw new Error('Migration credentials are missing. Set CMS_SUPABASE_MIGRATION_DATABASE_URL (or the legacy migration-only DIRECT_DATABASE_URL); the runtime connection is never used for schema changes.');
      throw new Error('Database is not configured. Connect Supabase first.');
    }
    connectionSource = selectedConnection.variable;
    const env = { ...process.env, DATABASE_URL: selectedConnection.url, ...(sourceMode ? { SUPABASE_PROJECT_REF: intendedRef } : {}) };
    const configuredUrl=new URL(getSupabaseDatabaseUrl(env).url);
    const actualRef=configuredUrl.hostname.endsWith('.pooler.supabase.com')?decodeURIComponent(configuredUrl.username).split('.').at(-1):configuredUrl.hostname.match(/^db\.([a-z0-9]+)\.supabase\.co$/)?.[1];
    if(!intendedRef||actualRef!==intendedRef)throw new Error('The actual connection identity does not match the intended Supabase project; no operation was run.');
    if (operation === 'migrate') console.info(`[Migration] Environment: ${environment}\n[Migration] Database provider: Supabase PostgreSQL\n[Migration] Connection source: ${connectionSource}`);
    stage = 'connection';
    const clientOptions={ ...supabaseConnectionOptions('database',env),connectionTimeoutMillis:10000,query_timeout:90000,application_name:'getafe-database-operator' };
    const createClient=()=>new pg.Client(clientOptions);
    if(writes&&!sourceMode) client=await connectWithMigrationRetry(createClient,{onRetry:({attempt,maxRetries,delay})=>console.warn(`[Migration] Session Pooler is at capacity; retry ${attempt}/${maxRetries} in ${delay} ms.`)});
    else {client=createClient();await client.connect();}
    if (operation === 'migrate') console.info('[Migration] Database connection verified');
    stage = 'schema inspection';
    const migrations = await migrationFiles(), expected = await expectedSchema();
    const version = digest(migrations.map(({version,checksum})=>({version,checksum})));
    if(operation==='recover'){
      if(!apply)console.info(JSON.stringify({operation,dryRun:true,...await inspectDatabase(client,{expected,migrations})},null,2));
      else{
        if(!expected||expected.migrationDigest!==version)throw new Error('Recovery requires a release-matched trusted schema reference.');
        let inspection=await inspectDatabase(client,{expected,migrations});
        if(inspection.pendingMigrations.length)await migrateDatabase(client,{projectRef:ref,expected,migrations,allowReviewedChanges:args.includes('--allow-reviewed-migrations')});
        inspection=await inspectDatabase(client,{expected,migrations});
        if(inspection.changedMigrations.length||inspection.unknownMigrations.length||inspection.missingChecksums.length)throw new Error('Resolve unverified or inconsistent migration history before automatic recovery.');
        const repair=await repairDatabase(client,{expected,migrations,projectRef:ref});
        if(repair.state==='manual_review_required')throw new Error('Recovery stopped at schema drift requiring a reviewed migration; no destructive correction was applied.');
        await configureFreshInstallation(client);await provisionRuntimeRole(client,{projectRef:ref});
        if(args.includes('--confirm-first-admin'))await provisionInitialAdministrator(client,{name:option('--name'),email:option('--email'),projectRef:ref,confirmed:true});
        const derived=await withMigrationLock(client,()=>rebuildDerivedData(client));
        inspection=await inspectDatabase(client,{expected,migrations});
        console.info(JSON.stringify({operation,state:inspection.state,instance:inspection.identity.instance,tables:inspection.tables,derived,history:'Historical records require a separate verified source/backup; none were fabricated.'},null,2));
        if(inspection.state!=='healthy')process.exitCode=1;
      }
    }else if (['bootstrap','migrate'].includes(operation)) {
      if (!apply) {
        const inspection = await inspectDatabase(client,{expected,migrations});
        const { catalog, ...summary } = inspection;
        const applied = migrations.length - inspection.pendingMigrations.length;
        console.info(JSON.stringify({ operation, dryRun:true, appliedMigrations:applied, pendingCount:inspection.pendingMigrations.length, ...summary, ...(args.includes('--verbose')?{catalog}: {}) },null,2));
      }
      else {
        stage = 'migration privilege verification';
        const permissions = (await client.query(`SELECT current_user AS role,
          has_schema_privilege(current_user, 'public', 'CREATE') AS can_create,
          pg_has_role(current_user, n.nspowner, 'USAGE') AS can_manage_schema_owner,
          (SELECT rolSuper FROM pg_roles WHERE rolname=current_user) AS is_superuser
          FROM pg_namespace n WHERE n.nspname='public'`)).rows[0];
        if (!permissions || !permissions.can_create || (!permissions.can_manage_schema_owner && !permissions.is_superuser)) {
          throw new Error(`Migration role ${permissions?.role || 'unknown'} lacks required ownership or CREATE privileges on schema public. Set CMS_SUPABASE_MIGRATION_DATABASE_URL to an authorized migration connection.`);
        }
        console.info('[Migration] Migration privileges verified');
        stage = 'migration execution';
        const result = await migrateDatabase(client,{projectRef:ref,expected,migrations,allowReviewedChanges:args.includes('--allow-reviewed-migrations')});
        console.info(JSON.stringify({operation,applied:result.applied.length,state:result.state,tables:result.inspection.tables,instance:result.inspection.identity.instance}));
      }
    } else if(operation==='approve-restored-jobs') {
      if(!apply||!args.includes('--confirm-reviewed-deliveries'))throw new Error('Review restored delivery records, provider configuration and identities, then pass --confirm-reviewed-deliveries --apply --confirm-ref.');
      const inspection=await inspectDatabase(client,{expected,migrations});if(inspection.state!=='healthy')throw new Error('Restore and validate the installation before activating background work.');
      await withMigrationLock(client,async()=>{
        const last=await databaseOperations(client).findOne({select:['state'],where:{operation:'historical-restore'},order:{started_at:'DESC'},take:1});
        if(!last||!['complete','partial_conflicts_preserved'].includes(last.state))throw new Error('The latest restore must finish before background work can be approved.');
        await databaseOperations(client).update({operation:'historical-restore'},{report:sqlText`report||jsonb_build_object('backgroundJobsApproved',true,'jobsApprovedAt',CURRENT_TIMESTAMP)`});
      });console.info(JSON.stringify({state:'background_jobs_approved',operatorConfirmation:true}));
    } else if(operation==='backup') {
      console.info(JSON.stringify(await exportHistoricalBackup(client,{projectRef:intendedRef}),null,2));
    } else if(operation==='restore-plan') {
      const inventory=await historicalInventory(client);console.info(JSON.stringify({tables:inventory.tables,groups:inventory.groups,instance:inventory.identity,policy:'All source tables are inventoried. Destination identities, journals and transient auth states are explicitly retained. Conflicting records are never overwritten automatically.'},null,2));
    } else if(operation==='restore') {
      if(!apply)throw new Error('Restore requires --apply --confirm-ref, --source-ref and an authenticated encrypted backup file.');
      console.info(JSON.stringify(await restoreHistoricalBackup(client,{file:option('--file'),projectRef:ref,sourceRef:option('--source-ref'),conflicts:option('--conflicts')||'abort'}),null,2));
    } else if(operation==='execute-job') {
      if(!apply)throw new Error('Job execution requires explicit operator approval with --apply --confirm-ref.');
      console.info(JSON.stringify(await executeMaintenanceJob(client,{id:option('--id'),projectRef:ref,expected,migrations,allowReviewedChanges:args.includes('--allow-reviewed-migrations')}),null,2));
    } else if(operation==='reconcile') {
      console.info(JSON.stringify(await reconcileStorage(client),null,2));
    } else if(operation==='rebuild-derived') {
      if(!apply)throw new Error('Derived reconstruction requires --apply --confirm-ref.');
      console.info(JSON.stringify(await withMigrationLock(client,()=>rebuildDerivedData(client)),null,2));
    } else if(operation==='adopt-history') {
      if(!apply)throw new Error('History adoption requires --apply --confirm-ref after reviewing the schema comparison.');
      const inspection=await inspectDatabase(client,{expected,migrations});
      if(!expected||inspection.pendingMigrations.length||inspection.missingObjects.length||inspection.schemaDrift.length||inspection.changedMigrations.length||inspection.unknownMigrations.length)throw new Error('Only a fully compatible, known migration history can be adopted.');
      await withMigrationLock(client,async()=>{await client.query('BEGIN');try{for(const migration of migrations)await tableRepository(client,'schema_migrations').update({version:migration.version,checksum:sqlNull},{checksum:migration.checksum});await client.query('COMMIT');}catch(error){await client.query('ROLLBACK');throw error;}});
      console.info(JSON.stringify({operation,adopted:inspection.missingChecksums.length}));
    } else if (operation === 'repair') {
      const inspection=await inspectDatabase(client,{expected,migrations});
      const result=apply?await repairDatabase(client,{expected,migrations,projectRef:ref}):{dryRun:true,...repairPlan(inspection,expected)};
      console.info(JSON.stringify(result,null,2));
      if(result.state==='manual_review_required')process.exitCode=1;
    } else if (['seed','configure','admin','runtime-role'].includes(operation)) {
      if(!apply)throw new Error('This operator action requires --apply --confirm-ref.');
      const inspection=await inspectDatabase(client,{expected,migrations});
      if(inspection.pendingMigrations.length||inspection.missingObjects.length||inspection.schemaDrift.length)throw new Error('Repair/initialize the schema before this operator action.');
      let result;
      if(operation==='seed'){await seedSystemRecords(client);result={state:'complete',remaining:await inspectDatabase(client,{expected,migrations})};}
      if(operation==='configure')result=await configureFreshInstallation(client);
      if(operation==='admin')result=await provisionInitialAdministrator(client,{name:option('--name'),email:option('--email'),projectRef:ref,confirmed:args.includes('--confirm-first-admin')});
      if(operation==='runtime-role')result=await provisionRuntimeRole(client,{projectRef:ref});
      console.info(JSON.stringify({operation,...result},null,2));
    } else if (operation === 'snapshot') {
      if (!apply) throw new Error('Snapshot requires --apply --confirm-ref after a verified fresh migration run.');
      const inspection = await inspectDatabase(client,{migrations});
      if (inspection.pendingMigrations.length || inspection.changedMigrations.length || inspection.missingSystemRecords.length) throw new Error('Cannot capture an incomplete reference schema.');
      if (expected) throw new Error('The reference manifest already exists. Generate a new reference only in a separate verified fresh test database when migrations change.');
      const verifiedFresh = await databaseOperations(client).findOne({ select: [sqlText`1`], where: [{ operation: 'bootstrap', project_ref: ref }, sqlText`report->>'previousState'='empty'`], take: 1 });
      if (!verifiedFresh) throw new Error('Reference capture requires a recorded migration run that started with zero public tables.');
      const manifest = { format:1,migrationDigest:version,migrations:migrations.map(({version,checksum})=>({version,checksum})),catalog:inspection.catalog };
      await fs.writeFile(manifestFile,JSON.stringify(manifest,null,2)+'\n');
      console.info(JSON.stringify({operation,tables:inspection.tables,objects:inspection.actualObjects,output:'database/schema-manifest.json'}));
    } else if (['status','inspect','validate','verify'].includes(operation)) {
      const inspection = await inspectDatabase(client,{expected,migrations});
      const {catalog,...summary}=inspection;
      console.info(JSON.stringify(operation==='inspect'?inspection:summary,null,2));
      if (['validate','verify'].includes(operation) && inspection.state!=='healthy') process.exitCode=1;
      if (expected && expected.migrationDigest!==version) {
        const message='The trusted schema manifest is behind the checked-in migration set; it is not regenerated from an arbitrary live database.';
        if (['validate','verify'].includes(operation)) { console.error(`[Database] ${message}`); process.exitCode=1; }
        else console.warn(`[Database] ${message} Run verification against the approved isolated reference database after migration.`);
      }
    } else if (['permissions','security'].includes(operation)) {
      const inspection = await inspectDatabase(client,{expected:await expectedSchema(),migrations:await migrationFiles()});
      const catalog = inspection.catalog;
      const result = operation === 'permissions'
        ? { operation, role:inspection.identity.role, schema:inspection.permissions, runtimeRole:inspection.runtimeRole }
        : { operation, state:inspection.state, tablesWithoutRls:catalog.tables.filter(table=>!table.rls).map(table=>table.name), browserGrants:catalog.grants, policies:catalog.policies.length, runtimeRole:inspection.runtimeRole };
      console.info(JSON.stringify(result,null,2));
    } else throw new Error('Unknown database operation. Use help.');
  }
} catch(error) {
  const code=/^[A-Z0-9_]+$/.test(error.code||'')?error.code:null;
  const safeMessage=String(error.message||'Database operation failed.').replace(/postgres(?:ql)?:\/\/[^\s'"<>]+/gi,'[database URL]').replace(/(password\s*[=:]\s*)[^\s,;]+/gi,'$1[redacted]');
  if (operation === 'migrate') {
    if (!connectionSource) console.error(`[Migration] Environment: ${environment}`);
    console.error(`[Migration] Failed during ${stage}${code?` (SQLSTATE ${code})`:''}: ${code?databaseFailure(error):safeMessage}`);
    if (error.migrationFile) console.error(`[Migration] Failed file: ${error.migrationFile}${error.migrationVersion?` (version ${error.migrationVersion})`:''}`);
    if (error.migrationOperation) console.error(`[Migration] Failed operation: ${error.migrationOperation}`);
    if (error.migrationFile) console.error(`[Migration] Affected object: ${error.affectedObject||'not identified automatically; see the SQLSTATE and sanitized database message'}`);
    if (code && safeMessage !== databaseFailure(error)) console.error(`[Migration] Database message: ${safeMessage}`);
    if (code === 'XX000' && /max clients reached/i.test(safeMessage)) console.error('[Migration] Cause: Supabase Session Pooler has exhausted its session limit. No schema changes were attempted. Use a dedicated migration connection with available capacity or release idle sessions, then retry.');
    else if (code === '42501') console.error('[Migration] Action: use the authorized migration role; runtime credentials are not accepted for schema changes.');
    else if (code === '28P01' || code === '28000') console.error('[Migration] Action: replace the migration credential in the secret store and confirm its project reference; do not retry using runtime credentials.');
    else if (code === '3D000') console.error('[Migration] Action: confirm the database name and Supabase project reference before retrying.');
    else if (['42P01','42703','42704','42883'].includes(code)) console.error('[Migration] Cause: a migration references a missing table, column, type, or function. Review the recorded migration order and correct the schema with a reviewed migration.');
    else if (code === '23505') console.error('[Migration] Cause: existing data conflicts with a unique constraint. Inspect the conflicting records and prepare a reviewed corrective migration; do not delete data automatically.');
    else if (code === '23503') console.error('[Migration] Cause: existing rows violate a foreign-key constraint. Inspect the referenced rows and repair them with an approved data migration.');
    else if (['57014','55P03','40P01'].includes(code)) console.error('[Migration] Action: check for long-running queries or competing migration locks, then retry after the database is idle.');
    else if (stage === 'connection') console.error('[Migration] No schema inspection or migration ran. Check the selected migration credential, target project, network access, and pooler capacity.');
  } else console.error(`[Database] ${code?`${databaseFailure(error)} (${code})`:safeMessage}`);
  process.exitCode=1;
} finally {await client?.end().catch(()=>{});}
