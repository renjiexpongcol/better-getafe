import crypto from 'node:crypto'
import { getCmsPool } from './database.js'

export async function recordQaTesterAudit({ actorId, targetId = actorId, action, details = {} }) {
  if (!targetId || !action) return false
  try {
    await (await getCmsPool()).execute(
      'INSERT INTO auth_audit_logs(id,actor_id,action,target_type,target_id,previous_value,new_value,correlation_id,created_at) VALUES (?,?,?,?,?,NULL,?,?,CURRENT_TIMESTAMP)',
      [crypto.randomUUID(), actorId || targetId, action, 'qa_tester', targetId, JSON.stringify(details), crypto.randomUUID()],
    )
    return true
  } catch (error) {
    console.warn(JSON.stringify({ event: 'qa_tester_audit_failed', action, target_id: targetId, error: error?.name || 'Error' }))
    return false
  }
}
