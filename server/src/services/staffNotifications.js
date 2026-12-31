import { sqlIncrement, sqlText, tableRepository } from '../database/tableRepository.js'
import { getPostgresRuntime } from '../repositories/postgresRuntime.js'
import { getCmsUserById } from '../repositories/cmsUserRepository.js'
import { config } from '../config/index.js'
import { enqueueEmail } from './redisInfrastructure.js'
import {recoveryJobsAllowed} from '../database/workerRecovery.js'

export async function createStaffNotification(db, { userId, eventKey, title, message, applicationId = null, requestId = null }) {
  await tableRepository(db, 'staff_notifications').insert({ user_id: userId, event_key: eventKey, title, message, application_id: applicationId, request_id: requestId }, { conflict: ['event_key'] })
}

// The inbox is committed with the business event. Email can retry independently
// after an unavailable provider/Redis queue and never rolls back staff actions.
export async function drainStaffNotifications({enqueue=enqueueEmail,lookup=getCmsUserById,emailEnabled=()=>config.get('notifications.enabled')&&config.get('notifications.emailEnabled'),limit=20,budgetMs=15000}={}) {
  if (!await recoveryJobsAllowed()) return 0
  const runtime = await getPostgresRuntime('portal')
  const events = await tableRepository(runtime, 'staff_notifications').update(sqlText`id IN (SELECT id FROM staff_notifications WHERE email_status IN ('PENDING','FAILED') AND available_at<=now() ORDER BY created_at LIMIT ${Math.max(1,Math.min(20,limit))} FOR UPDATE SKIP LOCKED)`, { available_at: sqlText`now()+interval '2 minutes'`, attempts: sqlIncrement(1) }, { returning: '*' })
  const deadline=Date.now()+Math.min(30000,Math.max(1000,budgetMs))
  let processed=0
  for (const event of events) {
    if (Date.now()>=deadline) break
    try {
      const user=await lookup(event.user_id)
      if (!emailEnabled() || !user || !['staff','it_support','content_manager','admin','super_admin'].includes(user.role) || !user.email) {
        await tableRepository(runtime, 'staff_notifications').update({ id: event.id, attempts: event.attempts }, { email_status: 'SUPPRESSED' })
      } else {
        await enqueue({to:user.email,subject:event.title,text:event.message,staffNotificationId:event.id})
        await tableRepository(runtime, 'staff_notifications').update({ id: event.id, attempts: event.attempts }, { email_status: 'QUEUED' })
      }
    } catch {
      console.warn(JSON.stringify({event:'staff_notification_email_deferred',notification_id:event.id,code:'DEPENDENCY_UNAVAILABLE'}))
      await tableRepository(runtime, 'staff_notifications').update({ id: event.id, attempts: event.attempts }, { email_status: 'FAILED', available_at: sqlText`now()+(LEAST(3600,30*power(2,LEAST(attempts,7)))::text||' seconds')::interval` })
    }
    processed++
  }
  return processed
}

export async function markStaffEmailDelivery(id,sent) {
  if(!id)return;
  const runtime=await getPostgresRuntime('portal');
  await tableRepository(runtime, 'staff_notifications').update([{ id }, sqlText`email_status<>'SENT'`], { email_status: sent?'SENT':'FAILED', available_at: sqlText`now()+interval '1 hour'` });
}

export async function validateStaffEmailDelivery(id,email) {
  if(!id)return true
  const runtime=await getPostgresRuntime('portal')
  const event=await tableRepository(runtime, 'staff_notifications').findOne({ select: ['user_id', 'email_status'], where: { id } })
  if(!event || event.email_status!=='QUEUED')return false
  const account=await getCmsUserById(event.user_id)
  const allowed=Boolean(config.get('notifications.enabled')&&config.get('notifications.emailEnabled')&&account&&['staff','it_support','content_manager','admin','super_admin'].includes(account.role)&&account.email===email)
  if(!allowed)await tableRepository(runtime, 'staff_notifications').update({ id, email_status: 'QUEUED' }, { email_status: 'SUPPRESSED' })
  return allowed
}
