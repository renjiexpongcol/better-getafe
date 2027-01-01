import { timingSafeEqual } from 'node:crypto';
import { maintenanceActions,maintenanceSignature } from './managementRoutes.js';
import { addToReport,databaseOperations,inspectDatabase,migrateDatabase,withMigrationLock } from './maintenance.js';
import { sqlNow,sqlText,tableRepository } from './tableRepository.js';
import { repairDatabase } from './repair.js';
import { seedSystemRecords } from './seeds.js';
import { rebuildDerivedData,reconcileStorage } from './reconciliation.js';

export async function executeMaintenanceJob(client,{id,projectRef,expected,migrations,allowReviewedChanges=false}) {
  return withMigrationLock(client,async()=>{
    const operations=databaseOperations(client),job=await operations.findOne({select:'*',where:{id}});
    if(!job||job.state!=='requested'||!maintenanceActions.includes(job.operation))throw new Error('The maintenance request is missing, already claimed or unsupported.');
    const report=job.report.authorization,signature=job.report.signature;
    const inspection=await inspectDatabase(client,{expected,migrations});
    if(!report||report.instance!==inspection.identity.instance||job.project_ref!==projectRef||report.action!==job.operation||Date.now()-report.authorizedAt>86400000||report.authorizedAt>Date.now()+30000)throw new Error('Maintenance authorization is expired or belongs to another database.');
    const expectedSignature=maintenanceSignature(report);
    if(!signature||signature.length!==expectedSignature.length||!timingSafeEqual(Buffer.from(signature),Buffer.from(expectedSignature)))throw new Error('Maintenance authorization signature is invalid.');
    const actor=await tableRepository(client,'users').findOne({select:['id'],where:[{id:report.actorId,mfa_enabled:true},sqlText`role IN ('admin','super_admin')`]});
    if(!actor)throw new Error('The authorizing administrator is no longer eligible.');
    await operations.update({id},{state:'running'});
    try {
      let result;
      if(job.operation==='repair')result=await repairDatabase(client,{expected,migrations,projectRef});
      if(job.operation==='migrate')result=await migrateDatabase(client,{expected,migrations,projectRef,allowReviewedChanges});
      if(job.operation==='seed'){await seedSystemRecords(client);result={state:(await inspectDatabase(client,{expected,migrations})).state};}
      if(job.operation==='rebuild-derived')result=await rebuildDerivedData(client);
      if(job.operation==='reconcile')result=await reconcileStorage(client);
      if(result?.state==='manual_review_required')throw new Error('This repair requires reviewed changes before execution.');
      const summary={...result};delete summary.inspection;
      await operations.update({id},{state:'complete',completed_at:sqlNow,report:addToReport({result:summary})});
      return{id,state:'complete',result:summary};
    }catch(error){await operations.update({id},{state:'failed',completed_at:sqlNow,report:addToReport({failure:'Operator action did not complete; inspect the sanitized operator diagnostic.'})});throw error;}
  });
}
