import { noteCause } from '../services/diagnostics.js';
import { createHmac,randomUUID } from 'node:crypto';
import { forgetRuntimeInspection,runtimeDatabaseInspection } from './runtime.js';
import { portalActions,portalMaintenanceAccess,runPortalMaintenance } from './portalMaintenance.js';
import { isCompatibleMigration } from './readiness.js';
import { databaseProjectRef,getSupabaseDatabaseUrl } from '../services/postgres.js';
import { actionThrottle } from '../services/authSecurity.js';
import { stateKey,stateTransaction } from '../services/authState.js';
import { getConfigPool } from '../config/DatabaseSettingsProvider.js';
import { requirePermission } from '../config/permissions.js';
import { getCmsUserById } from '../repositories/cmsUserRepository.js';
import { readableMfaSecret,verifyTotp } from '../services/mfa.js';
import fs from 'node:fs/promises';

export const maintenanceActions=['repair','seed','rebuild-derived','reconcile','migrate'];
export const maintenanceSignature=report=>createHmac('sha256',process.env.SETTINGS_ENCRYPTION_KEY||'').update(JSON.stringify(['actorId','instance','action','authorizedAt','nonce'].map(key=>report[key]))).digest('hex');
const portalUpdates=(admin,pending)=>{
  const access=portalMaintenanceAccess();
  return{ready:access.ready,reason:access.reason||null,allowed:admin.role==='super_admin',operatorOnly:pending.filter(version=>!isCompatibleMigration(version))};
};
// Each authenticator code approves one request.
const claimCode=(adminId,code)=>stateTransaction(stateKey('maintenance-code',`${adminId}:${code}`),async used=>({value:true,expires:Date.now()+120000,result:!used}));
export function installDatabaseManagementRoutes(app) {
  const allowed=(req,res,next)=>{try{requirePermission(req.admin,'settings.database.edit');next();}catch{res.status(403).json({error:'Database management permission is required.'});}};
  app.get('/api/admin/settings/database-management',allowed,async(req,res)=>{
    try {
      const {catalog,...inspection}=await runtimeDatabaseInspection({force:true});
      const inventory=JSON.parse(await fs.readFile(new URL('../../../database/system-inventory.json',import.meta.url),'utf8'));
      res.json({...inspection,expectedSchemaVersion:inventory.migrations.at(-1)?.file,discovery:inventory.summary,maintenanceActions,execution:'authorized-operator-cli',portal:portalUpdates(req.admin,inspection.pendingMigrations||[]),objects:catalog.tables.map(({name,rls})=>({name,rls}))});
    }catch(error) { noteCause(error); res.status(503).json({error:'Database inspection is unavailable. Use the authorized recovery CLI.'});}
  });
  // A light check for the notice shown across the admin portal.
  app.get('/api/admin/settings/database-management/pending',allowed,async(req,res)=>{
    try{const {pendingMigrations=[]}=await runtimeDatabaseInspection();res.json({pending:pendingMigrations,portal:portalUpdates(req.admin,pendingMigrations)});}
    catch(error){noteCause(error);res.status(503).json({error:'Database status is unavailable.'});}
  });
  app.post('/api/admin/settings/database-management',allowed,async(req,res)=>{
    const {action,confirmed,code}=req.body||{};
    if(!['inspect','validate','connection',...maintenanceActions].includes(action))return res.status(422).json({error:'Choose a supported database action.'});
    try {
      const inspection=await runtimeDatabaseInspection({force:true});
      if(!maintenanceActions.includes(action)) {
        return res.status(action==='validate'&&inspection.state!=='healthy'?409:200).json({state:inspection.state,connected:true,instance:inspection.identity.instance,missingObjects:inspection.missingObjects,missingSystemRecords:inspection.missingSystemRecords});
      }
      if(confirmed!==true)return res.status(422).json({error:'Confirm the maintenance request.'});
      const account=await getCmsUserById(req.admin.id);
      if(!account?.mfa_enabled||!account.mfa_secret_encrypted)return res.status(403).json({error:'Set up an authenticator first: open the account menu, then My Account.'});
      const throttle=await actionThrottle('database-maintenance',req.admin.id,8,15*60*1000);
      if(!throttle.allowed){res.set('Retry-After',String(throttle.retryAfter));return res.status(429).json({error:'Too many attempts. Try again later.'});}
      const secret=readableMfaSecret(account.mfa_secret_encrypted);
      if(!secret)return res.status(409).json({error:'Your authenticator can no longer be read by this website. Open the account menu, then My Account. Disable it with a recovery code and set it up again.'});
      const digits=String(code||'').replace(/\s/g,'');
      if(!verifyTotp(secret,digits))return res.status(403).json({error:'That code is not correct. Enter the newest code from your authenticator app, and check that your phone sets its time automatically.'});
      if(!await claimCode(req.admin.id,digits))return res.status(403).json({error:'That code was already used. Wait for the next one.'});
      if(!process.env.SETTINGS_ENCRYPTION_KEY)return res.status(503).json({error:'Maintenance authorization is not configured.'});
      const report={actorId:req.admin.id,instance:inspection.identity.instance,action,authorizedAt:Date.now(),nonce:randomUUID()};
      const id=randomUUID(),pool=await getConfigPool(),projectRef=process.env.SUPABASE_PROJECT_REF||databaseProjectRef(getSupabaseDatabaseUrl().url)||'configured-pooler';
      const audit=(event,details)=>pool.query(`INSERT INTO auth_audit_logs(id,actor_id,action,target_type,target_id,new_value,correlation_id,created_at) VALUES($1,$2,$3,'database_operation',$4,$5::jsonb,$6,CURRENT_TIMESTAMP)`,[randomUUID(),req.admin.id,event,id,JSON.stringify(details),randomUUID()]);
      await pool.query('INSERT INTO getafe_database_operations(id,operation,state,project_ref,report) VALUES($1,$2,$3,$4,$5::jsonb)',[id,action,'requested',projectRef,JSON.stringify({authorization:report,signature:maintenanceSignature(report)})]);
      await audit('DATABASE_MAINTENANCE_REQUESTED',{action,instance:inspection.identity.instance});
      const portal=portalUpdates(req.admin,inspection.pendingMigrations||[]);
      if(portalActions.includes(action)&&portal.ready&&portal.allowed&&!portal.operatorOnly.length){
        try{
          const {result}=await runPortalMaintenance({id,action,instance:inspection.identity.instance,projectRef});
          forgetRuntimeInspection();
          await audit('DATABASE_MAINTENANCE_COMPLETED',{action,applied:result.applied||[],state:result.state}).catch(noteCause);
          return res.json({id,state:'complete',applied:result.applied||[],message:result.state!=='healthy'?'The update finished, but the check still reports something to review below.':action==='migrate'?'The database is up to date.':'Default records were restored.'});
        }catch(error){
          noteCause(error);
          forgetRuntimeInspection();
          await pool.query("UPDATE getafe_database_operations SET state='failed',completed_at=CURRENT_TIMESTAMP WHERE id=$1 AND state='requested'",[id]).catch(noteCause);
          await audit('DATABASE_MAINTENANCE_FAILED',{action,code:error.code||null,migration:error.migrationVersion||null}).catch(noteCause);
          return res.status(error.refused?409:503).json({error:error.refused?error.message:error.migrationVersion?`${error.migrationVersion} could not be applied, and its changes were undone. The website keeps working.`:'The update did not finish. The website keeps working. Check the error log before trying again.'});
        }
      }
      res.status(202).json({id,state:'requested',message:'Request recorded. An operator must run it from a computer with the database owner connection.',command:`npm run db:execute-job -- --id ${id} --apply --confirm-ref ${projectRef}${action==='migrate'?' --allow-reviewed-migrations':''}`});
    }catch(error) { noteCause(error); res.status(503).json({error:'Database maintenance could not be authorized. No schema changes were run by this request.'});}
  });
}
