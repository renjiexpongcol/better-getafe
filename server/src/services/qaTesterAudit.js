import { sqlNow, tableRepository } from '../database/tableRepository.js'
import crypto from 'node:crypto'
import { getCmsPool } from './database.js'

export async function recordQaTesterAudit({ actorId, targetId = actorId, action, details = {} }) {
  if (!targetId || !action) return false
  try {
    await tableRepository(await getCmsPool(), 'auth_audit_logs').insert({ id: crypto.randomUUID(), actor_id: actorId || targetId, action, target_type: 'qa_tester', target_id: targetId, previous_value: null, new_value: JSON.stringify(details), correlation_id: crypto.randomUUID(), created_at: sqlNow })
    return true
  } catch (error) {
    console.warn(JSON.stringify({ event: 'qa_tester_audit_failed', action, target_id: targetId, error: error?.name || 'Error' }))
    return false
  }
}
