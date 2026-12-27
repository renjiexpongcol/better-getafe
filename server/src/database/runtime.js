import { getConfigPool } from '../config/DatabaseSettingsProvider.js';
import { databaseProjectRef,getSupabaseDatabaseUrl } from '../services/postgres.js';
import { digest } from './catalog.js';
import fs from 'node:fs/promises';
import { inspectRuntimeDatabase, supportsCoreRuntime } from './readiness.js';

let cache, pending, target, fullCheck;
let endpointDependencies;
let manifest;
export async function missingEndpointTables(policy, inspection) {
  if(!policy||!inspection.missingObjects?.length)return [];
  endpointDependencies ||= fs.readFile(new URL('../../../database/system-inventory.json',import.meta.url),'utf8').then(JSON.parse);
  const inventory=await endpointDependencies;
  const endpoint=inventory.endpoints.find(item=>item.method===policy.method&&item.path===policy.path);
  const required=new Set(endpoint?.dependencies?.tables||[]);
  return inspection.missingObjects.filter(item=>item.kind==='tables'&&required.has(item.name)).map(item=>item.name);
}
// After an update has run, the next quick check must read the database again.
export const forgetRuntimeInspection=()=>{cache=null;};
// The quick check decides whether sign-in and administration are available. The
// full check (force) is a report for administrators: it also counts optional
// findings such as a default setting that is not stored yet, so its result must
// never replace the quick one.
export async function runtimeDatabaseInspection({ force=false }={}) {
  const url=getSupabaseDatabaseUrl().url,current=digest(url);
  if(process.env.SUPABASE_PROJECT_REF&&databaseProjectRef(url)!==process.env.SUPABASE_PROJECT_REF)throw new Error('The configured database does not match the intended project.');
  // A full check can hold the only database connection for several seconds.
  // Meanwhile the last quick result stands.
  if(!force&&cache&&target===current&&(fullCheck||Date.now()-cache.checkedAt<60000))return cache;
  if(force)return fullCheck ||= inspect(true).finally(()=>{fullCheck=null;});
  if(pending&&target===current)return pending;
  await fullCheck?.catch(()=>{});
  if(pending&&target===current)return pending;
  target=current;
  const check=inspect(false).then(report=>{if(target===current)cache=report;return report;}).finally(()=>{if(pending===check)pending=null;});
  return pending=check;
}
async function inspect(full) {
  const expected=await (manifest ||= fs.readFile(new URL('../../../database/schema-manifest.json',import.meta.url),'utf8').then(JSON.parse).catch(error=>{manifest=null;throw error;}));
  if(!expected)throw new Error('The release schema manifest is missing.');
  const pool=await getConfigPool(),client=await pool.connect();
  try {
    const report=full ? await (await import('./maintenance.js')).inspectDatabase(client,{expected,migrations:expected.migrations}) : await inspectRuntimeDatabase(client,expected);
    report.runtimeCompatible=supportsCoreRuntime({...report,releaseMigrations:expected.migrations.map(row=>row.version)});
    if(process.env.DATABASE_INSTANCE_ID&&report.identity.instance&&process.env.DATABASE_INSTANCE_ID!==report.identity.instance)throw new Error('Database identity changed. Run the authorized recovery workflow before activating this installation.');
    if(report.identity.instance)process.env.DATABASE_INSTANCE_ID=report.identity.instance;
    const {catalog: _catalog,...summary}=report;
    const checkedAt=Date.now();
    return full?{...report,checkedAt}:{...summary,checkedAt};
  }finally{client.release();}
}
