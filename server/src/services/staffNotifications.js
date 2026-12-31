import { tableRepository } from '../database/tableRepository.js'
import { getPostgresRuntime } from '../repositories/postgresRuntime.js'
import { getCmsUserById } from '../repositories/cmsUserRepository.js'
import { config } from '../config/index.js'
import { enqueueEmail } from './redisInfrastructure.js'
import {recoveryJobsAllowed} from '../database/workerRecovery.js'

export async function createStaffNotification(db, { userId, eventKey, title, message, applicationId = null, requestId = null }) {
  await db('INSERT INTO staff_notifications(user_id,event_key,title,message,application_id,request_id) VALUES(?,?,?,?,?,?) ON CONFLICT(event_key) DO NOTHING',[userId,eventKey,title,message,applicationId,requestId])
}

// The inbox is committed with the business event. Email can retry independently
// after an unavailable provider/Redis queue and never rolls back staff actions.
export async function drainStaffNotifications({enqueue=enqueueEmail,lookup=getCmsUserById,emailEnabled=()=>config.get('notifications.enabled')&&config.get('notifications.emailEnabled'),limit=20,budgetMs=15000}={}) {
  if (!await recoveryJobsAllowed()) return 0
  const runtime = await getPostgresRuntime('portal')
  const events = await runtime.prepare(`UPDATE staff_notifications SET available_at=now()+interval '2 minutes',attempts=attempts+1
    WHERE id IN (SELECT id FROM staff_notifications WHERE email_status IN ('PENDING','FAILED') AND available_at<=now()
    ORDER BY created_at LIMIT ? FOR UPDATE SKIP LOCKED) RETURNING *`).all(Math.max(1,Math.min(20,limit)))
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
      await runtime.prepare(`UPDATE staff_notifications SET email_status='FAILED',available_at=now()+(LEAST(3600,30*power(2,LEAST(attempts,7)))::text||' seconds')::interval WHERE id=? AND attempts=?`).run(event.id,event.attempts)
    }
    processed++
  }
  return processed
}

export async function markStaffEmailDelivery(id,sent) {
  if(!id)return;
  const runtime=await getPostgresRuntime('portal');
  await runtime.prepare("UPDATE staff_notifications SET email_status=?,available_at=now()+interval '1 hour' WHERE id=? AND email_status<>'SENT'").run(sent?'SENT':'FAILED',id);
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
