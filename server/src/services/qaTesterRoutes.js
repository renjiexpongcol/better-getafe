import { noteCause } from './diagnostics.js'
import crypto from 'node:crypto'
import { getCmsPool } from './database.js'
import { getPortalUserByEmail } from '../repositories/portalUserRepository.js'
import { hashPassword } from './passwordHashing.js'
import { validatePasswordForStorage } from './passwordPolicy.js'
import { actionThrottle } from './authSecurity.js'
import { config } from '../config/index.js'
import { requireAccess, qaTesterModules } from './authorizationService.js'

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const safeModules = values => Array.isArray(values) && values.length <= qaTesterModules.length
  && values.every(value => typeof value === 'string' && qaTesterModules.includes(value))
  ? [...new Set(values)] : null
const parseExpiry = value => {
  if (value == null || value === '') return null
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return undefined
  return date
}
const accountView = row => ({
  id: row.id, name: row.name, email: row.email, active: row.qa_active !== false && row.qa_active !== 0,
  modules: Array.isArray(row.qa_modules) ? row.qa_modules.filter(module => qaTesterModules.includes(module)) : [],
  expiresAt: row.qa_expires_at || null, createdAt: row.created_at || null,
  updatedAt: row.updated_at || null, lastLoginAt: row.last_login_at || null,
  mfaEnabled: row.mfa_enabled === true || row.mfa_enabled === 1,
  mfaEnrolled: Boolean(row.mfa_secret_encrypted && row.mfa_verified_at),
})
const audit = async (connection, actorId, action, targetId, previousValue, newValue) => {
  await connection.execute(
    'INSERT INTO auth_audit_logs(id,actor_id,action,target_type,target_id,previous_value,new_value,correlation_id,created_at) VALUES (?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)',
    [crypto.randomUUID(), actorId, action, 'qa_tester', targetId, previousValue == null ? null : JSON.stringify(previousValue), JSON.stringify(newValue || {}), crypto.randomUUID()],
  )
}
const loadTester = async (connection, id, lock = false) => {
  const [rows] = await connection.execute(`SELECT id,name,email,role,qa_active,qa_modules,qa_expires_at,created_at,updated_at,last_login_at,mfa_enabled,mfa_secret_encrypted,mfa_verified_at FROM users WHERE id=?${lock ? ' FOR UPDATE' : ''}`, [id])
  return rows.find(row => row.role === 'qa_tester') || null
}

export function installQaTesterRoutes(app, admin) {
  app.use('/api/admin/qa-testers', admin, async (req, res, next) => {
    try { await requireAccess(req.admin, 'users.qa.manage'); next() }
    catch (error) { noteCause(error); res.status(error.status || 403).json({ error: 'QA Tester management access is required.' }) }
  })

  app.get('/api/admin/qa-testers', async (_req, res) => {
    try {
      const [rows] = await (await getCmsPool()).execute("SELECT id,name,email,role,qa_active,qa_modules,qa_expires_at,created_at,updated_at,last_login_at,mfa_enabled,mfa_secret_encrypted,mfa_verified_at FROM users WHERE role='qa_tester' ORDER BY name,id")
      res.set('Cache-Control', 'no-store, private').json({ testers: rows.map(accountView), modules: qaTesterModules })
    } catch (error) { noteCause(error); res.status(503).json({ error: 'Tester accounts are temporarily unavailable.' }) }
  })

  app.post('/api/admin/qa-testers', async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    const password = typeof req.body?.password === 'string' ? req.body.password : ''
    const modules = safeModules(req.body?.modules)
    const expiresAt = parseExpiry(req.body?.expiresAt)
    if (!name || name.length > 160 || !emailPattern.test(email) || email.length > 254) return res.status(422).json({ error: 'Enter a display name and valid email.' })
    const passwordValidation = await validatePasswordForStorage(password, config.get('authentication.passwordMinLength'))
    if (!passwordValidation.ok) return res.status(passwordValidation.status).json({ error: passwordValidation.error })
    if (!modules || expiresAt === undefined || (expiresAt && expiresAt.getTime() <= Date.now())) return res.status(422).json({ error: 'Choose valid read-only modules and a future expiration date.' })
    const throttle = await actionThrottle('qa-tester-create', req.admin.id, 10, 60 * 60 * 1000)
    if (!throttle.allowed) return res.status(429).json({ error: 'Too many tester accounts were created. Try again later.', retryAfter: throttle.retryAfter })
    try {
      if (await getPortalUserByEmail(email)) return res.status(409).json({ error: 'That email address is already used by a portal account.' })
      const pool = await getCmsPool(), connection = await pool.getConnection(), id = crypto.randomUUID(), timestamp = new Date()
      try {
        await connection.beginTransaction()
        const [[existing]] = await connection.execute('SELECT id,role FROM users WHERE lower(email)=? FOR UPDATE', [email])
        if (existing) { await connection.rollback(); return res.status(409).json({ error: 'An account already uses that email address.' }) }
        const mfaEnabled = config.get('authentication.authenticatorMfaEnabled') !== false
        await connection.execute('INSERT INTO users(id,name,email,password,role,created_at,updated_at,password_setup_required,mfa_enabled,qa_active,qa_modules,qa_expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?::jsonb,?)', [id, name, email, await hashPassword(password), 'qa_tester', timestamp, timestamp, false, mfaEnabled, true, JSON.stringify(modules), expiresAt])
        await audit(connection, req.admin.id, 'QA_TESTER_CREATED', id, null, { name, email, modules, expiresAt, mfaEnabled })
        await connection.commit()
        res.status(201).json({ saved: true, tester: { id, name, email, active: true, modules, expiresAt, mfaEnabled, mfaEnrolled: false } })
      } catch (error) { await connection.rollback().catch(() => {}); throw error }
      finally { connection.release() }
    } catch (error) { noteCause(error); res.status(error.status || 503).json({ error: error.status ? error.message : 'Tester account could not be created.' }) }
  })

  app.patch('/api/admin/qa-testers/:id', async (req, res) => {
    const fields = ['name', 'email', 'active', 'modules', 'expiresAt']
    if (Object.keys(req.body || {}).some(key => !fields.includes(key))) return res.status(422).json({ error: 'Only tester profile, status, modules, and expiration can be changed here.' })
    const name = req.body.name === undefined ? undefined : typeof req.body.name === 'string' ? req.body.name.trim() : ''
    const email = req.body.email === undefined ? undefined : typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    const modules = req.body.modules === undefined ? undefined : safeModules(req.body.modules)
    const expiresAt = req.body.expiresAt === undefined ? undefined : parseExpiry(req.body.expiresAt)
    if (name !== undefined && (!name || name.length > 160) || email !== undefined && (!emailPattern.test(email) || email.length > 254) || typeof req.body.active !== 'undefined' && typeof req.body.active !== 'boolean' || req.body.modules !== undefined && !modules || expiresAt === undefined && req.body.expiresAt !== undefined || expiresAt && expiresAt.getTime() <= Date.now()) return res.status(422).json({ error: 'Tester account details are invalid.' })
    try {
      if (email !== undefined && await getPortalUserByEmail(email)) return res.status(409).json({ error: 'That email address is already used by a portal account.' })
      const connection = await (await getCmsPool()).getConnection()
      try {
        await connection.beginTransaction()
        const target = await loadTester(connection, req.params.id, true)
        if (!target) { await connection.rollback(); return res.status(404).json({ error: 'Tester account not found.' }) }
        const next = { name: name ?? target.name, email: email ?? target.email, active: req.body.active ?? target.qa_active, modules: modules ?? target.qa_modules, expiresAt: expiresAt === undefined ? target.qa_expires_at : expiresAt }
        if (next.email !== target.email) {
          const [[duplicate]] = await connection.execute('SELECT id FROM users WHERE lower(email)=? AND id<>?', [next.email, target.id])
          if (duplicate) { await connection.rollback(); return res.status(409).json({ error: 'An account already uses that email address.' }) }
        }
        await connection.execute('UPDATE users SET name=?,email=?,qa_active=?,qa_modules=?::jsonb,qa_expires_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=?', [next.name, next.email, next.active, JSON.stringify(next.modules), next.expiresAt, target.id])
        await audit(connection, req.admin.id, 'QA_TESTER_UPDATED', target.id, { name: target.name, email: target.email, active: target.qa_active, modules: target.qa_modules, expiresAt: target.qa_expires_at }, next)
        await connection.commit()
        const updated = await loadTester(connection, target.id)
        res.json({ saved: true, tester: accountView(updated) })
      } catch (error) { await connection.rollback().catch(() => {}); throw error }
      finally { connection.release() }
    } catch (error) { noteCause(error); res.status(error.status || 503).json({ error: error.status ? error.message : 'Tester account could not be updated.' }) }
  })

  app.post('/api/admin/qa-testers/:id/password', async (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : ''
    const passwordValidation = await validatePasswordForStorage(password, config.get('authentication.passwordMinLength'))
    if (!passwordValidation.ok) return res.status(passwordValidation.status).json({ error: passwordValidation.error })
    try {
      const connection = await (await getCmsPool()).getConnection()
      try {
        await connection.beginTransaction()
        const target = await loadTester(connection, req.params.id, true)
        if (!target) { await connection.rollback(); return res.status(404).json({ error: 'Tester account not found.' }) }
        const throttle = await actionThrottle('qa-tester-password-reset', `${req.admin.id}:${target.id}`, 5, 60 * 60 * 1000)
        if (!throttle.allowed) { await connection.rollback(); return res.status(429).json({ error: 'A password was recently reset for this tester. Try again later.', retryAfter: throttle.retryAfter }) }
        await connection.execute('UPDATE users SET password=?,password_setup_required=FALSE,updated_at=CURRENT_TIMESTAMP WHERE id=?', [await hashPassword(password), target.id])
        await audit(connection, req.admin.id, 'QA_TESTER_PASSWORD_RESET', target.id, null, { passwordChanged: true })
        await connection.commit()
        res.json({ saved: true, sessionsRevoked: true })
      } catch (error) { await connection.rollback().catch(() => {}); throw error }
      finally { connection.release() }
    } catch (error) { noteCause(error); res.status(error.status || 503).json({ error: error.status ? error.message : 'Tester password could not be reset.' }) }
  })

  app.get('/api/admin/qa-testers/:id/activity', async (req, res) => {
    try {
      const pool = await getCmsPool()
      const [[tester]] = await pool.execute("SELECT id FROM users WHERE id=? AND role='qa_tester'", [req.params.id])
      if (!tester) return res.status(404).json({ error: 'Tester account not found.' })
      const [items] = await pool.execute("SELECT action,previous_value,new_value,created_at FROM auth_audit_logs WHERE target_type='qa_tester' AND target_id=? ORDER BY created_at DESC LIMIT 100", [tester.id])
      res.set('Cache-Control', 'no-store, private').json({ activity: items })
    } catch (error) { noteCause(error); res.status(503).json({ error: 'Tester activity is temporarily unavailable.' }) }
  })

  app.delete('/api/admin/qa-testers/:id', async (req, res) => {
    try {
      const connection = await (await getCmsPool()).getConnection()
      try {
        await connection.beginTransaction()
        const target = await loadTester(connection, req.params.id, true)
        if (!target) { await connection.rollback(); return res.status(404).json({ error: 'Tester account not found.' }) }
        if (target.id === req.admin.id) { await connection.rollback(); return res.status(403).json({ error: 'You cannot delete your own tester account.' }) }
        await audit(connection, req.admin.id, 'QA_TESTER_DELETED', target.id, { name: target.name, email: target.email, active: target.qa_active, modules: target.qa_modules }, { deleted: true })
        await connection.execute("DELETE FROM users WHERE id=? AND role='qa_tester'", [target.id])
        await connection.commit()
        res.json({ deleted: true, sessionsRevoked: true })
      } catch (error) { await connection.rollback().catch(() => {}); throw error }
      finally { connection.release() }
    } catch (error) { noteCause(error); res.status(error.status || 503).json({ error: error.status ? error.message : 'Tester account could not be deleted.' }) }
  })
}
