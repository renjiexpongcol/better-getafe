import crypto from 'node:crypto'
import { config } from '../server/src/config/index.js'
import { getCmsPool } from '../server/src/services/database.js'
import { hashPassword } from '../server/src/services/passwordHashing.js'
import { passwordMeetsPolicy } from '../server/src/services/passwordPolicy.js'
import { getPortalUserByEmail } from '../server/src/repositories/portalUserRepository.js'
import { qaTesterModules } from '../server/src/services/authorizationService.js'

const email = 'qatester@bettergetafe.org'
const name = 'QA Tester'
const password = process.env.QA_TESTER_INITIAL_PASSWORD || ''
if (!passwordMeetsPolicy(password, config.get('authentication.passwordMinLength'))) {
  throw new Error('Set QA_TESTER_INITIAL_PASSWORD in the deployment or local secret environment before provisioning.')
}
if (await getPortalUserByEmail(email)) throw new Error('A resident account already uses the QA tester email; no account was changed.')

const pool = await getCmsPool()
const connection = await pool.getConnection()
try {
  await connection.beginTransaction()
  const [[existing]] = await connection.execute('SELECT id,role FROM users WHERE lower(email)=? FOR UPDATE', [email])
  if (existing && existing.role !== 'qa_tester') throw new Error('Another CMS role already uses the QA tester email; no account was changed.')
  if (existing) {
    console.info(JSON.stringify({ provisioned: false, account: email, reason: 'already_exists' }))
    await connection.rollback()
  } else {
    const id = crypto.randomUUID()
    const now = new Date()
    const mfaEnabled = config.get('authentication.authenticatorMfaEnabled') !== false
    await connection.execute(
      'INSERT INTO users(id,name,email,password,role,created_at,updated_at,password_setup_required,mfa_enabled,qa_active,qa_modules,qa_expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?::jsonb,NULL)',
      [id, name, email, await hashPassword(password), 'qa_tester', now, now, false, mfaEnabled, true, JSON.stringify(['dashboard', 'content'].filter(module => qaTesterModules.includes(module)))],
    )
    await connection.execute(
      'INSERT INTO auth_audit_logs(id,actor_id,action,target_type,target_id,previous_value,new_value,correlation_id,created_at) VALUES (?,?,?,?,?,NULL,?,?,CURRENT_TIMESTAMP)',
      [crypto.randomUUID(), 'system:qa-tester-provisioner', 'QA_TESTER_PROVISIONED', 'qa_tester', id, JSON.stringify({ name, email, modules: ['dashboard', 'content'], mfaEnabled }), crypto.randomUUID()],
    )
    await connection.commit()
    console.info(JSON.stringify({ provisioned: true, account: email, role: 'qa_tester', modules: ['dashboard', 'content'], mfaEnabled }))
  }
} catch (error) {
  await connection.rollback().catch(() => {})
  throw error
} finally {
  connection.release()
}
