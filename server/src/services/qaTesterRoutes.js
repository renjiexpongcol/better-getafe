import { sqlNow, sqlText, tableRepository } from '../database/tableRepository.js'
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
  await tableRepository(connection, 'auth_audit_logs').insert({ id: crypto.randomUUID(), actor_id: actorId, action, target_type: 'qa_tester', target_id: targetId, previous_value: previousValue == null ? null : JSON.stringify(previousValue), new_value: JSON.stringify(newValue || {}), correlation_id: crypto.randomUUID(), created_at: sqlNow })
}
const loadTester = async (connection, id, lock = false) => {
  const rows = await tableRepository(connection, 'users').find({ select: ['id', 'name', 'email', 'role', 'qa_active', 'qa_modules', 'qa_expires_at', 'created_at', 'updated_at', 'last_login_at', 'mfa_enabled', 'mfa_secret_encrypted', 'mfa_verified_at'], where: { id }, lock })
  return rows.find(row => row.role === 'qa_tester') || null
}

export function installQaTesterRoutes(app, admin) {
  app.use('/api/admin/qa-testers', admin, async (req, res, next) => {
    try { await requireAccess(req.admin, 'users.qa.manage'); next() }
    catch (error) { noteCause(error); res.status(error.status || 403).json({ error: 'QA Tester management access is required.' }) }
  })

  app.get('/api/admin/qa-testers', async (_req, res) => {
    try {
      const rows = await tableRepository(await getCmsPool(), 'users').find({ select: ['id', 'name', 'email', 'role', 'qa_active', 'qa_modules', 'qa_expires_at', 'created_at', 'updated_at', 'last_login_at', 'mfa_enabled', 'mfa_secret_encrypted', 'mfa_verified_at'], where: { role: 'qa_tester' }, order: { name: 'ASC', id: 'ASC' } })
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
        const [existing] = await tableRepository(connection, 'users').find({ select: ['id', 'role'], where: sqlText`lower(email)=${email}`, lock: true })
        if (existing) { await connection.rollback(); return res.status(409).json({ error: 'An account already uses that email address.' }) }
        const mfaEnabled = config.get('authentication.authenticatorMfaEnabled') !== false
        await tableRepository(connection, 'users').insert({ id, name, email, password: await hashPassword(password), role: 'qa_tester', created_at: timestamp, updated_at: timestamp, password_setup_required: false, mfa_enabled: mfaEnabled, qa_active: true, qa_modules: JSON.stringify(modules), qa_expires_at: expiresAt })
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
          const [duplicate] = await tableRepository(connection, 'users').find({ select: ['id'], where: [sqlText`lower(email)=${next.email}`, sqlText`id<>${target.id}`] })
          if (duplicate) { await connection.rollback(); return res.status(409).json({ error: 'An account already uses that email address.' }) }
        }
        await tableRepository(connection, 'users').update({ id: target.id }, { name: next.name, email: next.email, qa_active: next.active, qa_modules: JSON.stringify(next.modules), qa_expires_at: next.expiresAt, updated_at: sqlNow })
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
        await tableRepository(connection, 'users').update({ id: target.id }, { password: await hashPassword(password), password_setup_required: false, updated_at: sqlNow })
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
      const [tester] = await tableRepository(pool, 'users').find({ select: ['id'], where: { id: req.params.id, role: 'qa_tester' } })
      if (!tester) return res.status(404).json({ error: 'Tester account not found.' })
      const items = await tableRepository(pool, 'auth_audit_logs').find({ select: ['action', 'previous_value', 'new_value', 'created_at'], where: { target_type: 'qa_tester', target_id: tester.id }, order: { created_at: 'DESC' }, take: 100 })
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
        await tableRepository(connection, 'users').delete({ id: target.id, role: 'qa_tester' })
        await connection.commit()
        res.json({ deleted: true, sessionsRevoked: true })
      } catch (error) { await connection.rollback().catch(() => {}); throw error }
      finally { connection.release() }
    } catch (error) { noteCause(error); res.status(error.status || 503).json({ error: error.status ? error.message : 'Tester account could not be deleted.' }) }
  })
}
