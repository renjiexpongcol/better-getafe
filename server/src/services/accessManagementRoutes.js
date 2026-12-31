import { sqlNull, sqlText, tableRepository } from '../database/tableRepository.js'
import { noteCause } from './diagnostics.js'
import { installPolicyWorkspace } from './policyWorkspace.js'
import { getCmsPool, getPortalPool } from './database.js'
import crypto from 'node:crypto'
import { employeeDepartmentAccess } from './employeeProvisioning.js'
import { getCmsUsers } from '../repositories/cmsUserRepository.js'
import { getPortalUserById } from '../repositories/portalUserRepository.js'
import { getLocalDb, saveLocalDb, isGcp, isPortalGcp } from '../repositories/postgresCompatibility.js'
import { id, now } from './identifiers.js'
import { ensureAuthorizationData, ensureBootstrapMembership, effectiveAccessFor, hasAccess, requireAccess, audit } from './authorizationService.js'
import { actionThrottle } from './authSecurity.js'
import { readState, putState, stateKey } from './authState.js'
import { config } from '../config/index.js'
import { sendEmail } from './email.js'

const parseJson = value => { try { return typeof value === 'string' ? JSON.parse(value) : value || {} } catch { return {} } }
const safeAccessError = (error, fallback) => [400, 401, 403, 404, 409, 422].includes(Number(error?.status))
  ? String(error.message || fallback)
  : fallback
const ids = values => [...new Set((Array.isArray(values) ? values : []).map(String).filter(Boolean))]
const policyOperators = new Set(['exists', 'not_exists', 'equals', 'not_equals', 'contains', 'starts_with', 'ends_with', 'greater_than', 'greater_or_equal', 'less_than', 'less_or_equal'])
const policyPath = value => typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_.-]{0,119}$/.test(value)
function validatePolicyCondition(condition, depth = 0) {
  if (!condition || typeof condition !== 'object' || Array.isArray(condition) || depth > 3) throw Object.assign(new Error('Policy conditions are invalid.'), { status: 422 })
  for (const mode of ['all', 'any']) if (condition[mode] !== undefined) {
    if (!Array.isArray(condition[mode]) || condition[mode].length < 1 || condition[mode].length > 10) throw Object.assign(new Error('Add between 1 and 10 policy rules.'), { status: 422 })
    condition[mode].forEach(item => validatePolicyCondition(item, depth + 1))
  }
  if (condition.resource_field && condition.user_field && !condition.operator) {
    if (!policyPath(condition.resource_field) || !policyPath(condition.user_field)) throw Object.assign(new Error('Policy fields are invalid.'), { status: 422 })
    return
  }
  if (condition.resource_field !== undefined || condition.operator !== undefined) {
    if (!policyPath(condition.resource_field) || !policyOperators.has(condition.operator)) throw Object.assign(new Error('Each policy rule needs a valid resource field and operator.'), { status: 422 })
    if (condition.operator === 'exists' || condition.operator === 'not_exists') return
    if (condition.value_source === 'literal') {
      if (typeof condition.value !== 'string' || condition.value.length > 500) throw Object.assign(new Error('Policy values must be 500 characters or fewer.'), { status: 422 })
    } else if (condition.value_source !== 'user_field' || !policyPath(condition.user_field)) throw Object.assign(new Error('Choose a valid user field for each policy rule.'), { status: 422 })
    return
  }
}

export function installAccessManagementRoutes(app, admin, { presenceForAccounts = async () => ({}) } = {}) {
  installPolicyWorkspace(app, validatePolicyCondition)
  app.use('/api/admin/access', admin, async (req, res, next) => {
    try { if (req.method === 'GET') await requireAccess(req.admin, 'users.view'); next() }
    catch (error) { noteCause(error); res.status(error.status || 403).json({ error: safeAccessError(error, 'Access denied.') }) }
  })

  app.get('/api/admin/access/presence', async (req, res) => {
    res.set('Cache-Control', 'no-store, private')
    try {
      const employees = (await getCmsUsers()).filter(user => user.role !== 'disabled').map(user => ({ id: user.id, kind: 'cms' }))
      const residents = isPortalGcp()
        ? (await getPortalPool()).execute("SELECT id FROM portal_users WHERE role='resident'").then(([users]) => users.map(user => ({ id: user.id, kind: 'portal' })))
        : ((await getLocalDb()).portal_users || []).filter(user => user.role === 'resident').map(user => ({ id: user.id, kind: 'portal' }))
      const accounts = [...employees, ...await residents]
      const snapshot = async () => {
        const presence = await presenceForAccounts(accounts)
        // Account repositories do not guarantee row ordering. Canonicalize
        // the map before hashing so an unchanged snapshot keeps its ETag.
        const canonicalPresence = Object.fromEntries(Object.entries(presence).sort(([left], [right]) => left.localeCompare(right)))
        const etag = `"${crypto.createHash('sha256').update(JSON.stringify(canonicalPresence)).digest('base64url')}"`
        return { presence: canonicalPresence, etag }
      }
      let current = await snapshot()
      const suppliedTag = req.get('If-None-Match')
      if (suppliedTag && suppliedTag.split(',').map(tag => tag.trim()).includes(current.etag)) {
        const baselineTag = current.etag
        const deadline = Date.now() + 25_000
        let disconnected = false
        const onClose = () => { if (!res.writableEnded) disconnected = true }
        res.once('close', onClose)
        try {
          while (!disconnected && Date.now() < deadline) {
            await new Promise(resolve => setTimeout(resolve, Math.min(5_000, deadline - Date.now())))
            if (disconnected) return
            current = await snapshot()
            if (current.etag !== baselineTag) {
              res.set('ETag', current.etag).status(200).json({ presence: current.presence })
              return
            }
          }
          if (!disconnected) res.set('ETag', current.etag).status(304).end()
        } finally { res.removeListener('close', onClose) }
        return
      }
      res.set('ETag', current.etag).json({ presence: current.presence })
    } catch {
      if (!res.headersSent && !res.destroyed) res.status(503).json({ error: 'User presence is temporarily unavailable.' })
    }
  })

  app.get('/api/admin/access/users/:id/account', async (req, res) => {
    try {
      const accountType = req.query.accountType
      if (!['employee', 'portal'].includes(accountType)) return res.status(422).json({ error: 'Choose an employee or resident account.' })
      const account = accountType === 'employee'
        ? (await getCmsUsers()).find(user => user.id === req.params.id)
        : await getPortalUserById(req.params.id)
      if (!account || (accountType === 'portal' && !['resident', 'disabled'].includes(account.role))) return res.status(404).json({ error: 'Account not found.' })
      const resetRequired = Boolean(await readState(stateKey('admin-password-reset', `${accountType === 'employee' ? 'cms' : 'portal'}:${account.id}`)))
      res.set('Cache-Control', 'no-store, private').json({
        id: account.id, accountType, role: account.role,
        mfaEnabled: account.mfa_enabled === true || account.mfa_enabled === 1,
        mfaEnrolled: Boolean(account.mfa_secret_encrypted && account.mfa_verified_at),
        passwordResetRequired: resetRequired,
      })
    } catch (error) { noteCause(error); res.status(503).json({ error: 'Account security information is unavailable.' }) }
  })

  app.patch('/api/admin/access/users/:id/actions', async (req, res) => {
    const { accountType, action } = req.body || {}
    const permissionByAction = {
      password_reset: 'users.password.reset',
      mfa_enable: 'users.mfa.manage', mfa_disable: 'users.mfa.manage', mfa_reset: 'users.mfa.manage',
      account_disable: 'users.account.manage', account_enable: 'users.account.manage',
      sign_out: 'users.sessions.revoke',
    }
    if (!['employee', 'portal'].includes(accountType) || !Object.hasOwn(permissionByAction, action)) return res.status(422).json({ error: 'Choose a valid account action.' })
    if (accountType === 'employee' && ['account_disable', 'account_enable'].includes(action)) return res.status(422).json({ error: 'Change employee account status from the employee profile.' })
    try {
      await requireAccess(req.admin, permissionByAction[action])
      if (action === 'password_reset') {
        const throttle = await actionThrottle('admin-password-reset', `${req.admin.id}:${req.params.id}`, 3, 24 * 60 * 60 * 1000)
        if (!throttle.allowed) return res.status(429).json({ error: 'Password reset was already requested recently. Try again later.' })
      }
      const kind = accountType === 'employee' ? 'cms' : 'portal'
      const table = kind === 'cms' ? 'users' : 'portal_users'
      let target, previous = {}, next = {}
      const productionDatabase = kind === 'cms' ? isGcp() : isPortalGcp()
      if (productionDatabase) {
        const pool = await (kind === 'cms' ? getCmsPool() : getPortalPool())
        const connection = await pool.getConnection()
        try {
          await connection.beginTransaction()
          const [[row]] = await connection.execute(`SELECT id,name,email,role,mfa_enabled,mfa_secret_encrypted,mfa_recovery_codes,mfa_verified_at,updated_at FROM ${table} WHERE id=? FOR UPDATE`, [req.params.id])
          target = row
          if (!target || (kind === 'portal' && !['resident', 'disabled'].includes(target.role))) {
            await connection.rollback()
            return res.status(404).json({ error: 'Account not found.' })
          }
          if (target.id === req.admin.id || (target.role === 'super_admin' && req.admin.role !== 'super_admin')) {
            await connection.rollback()
            return res.status(403).json({ error: 'You cannot perform this action on that administrator account.' })
          }
          if (action === 'password_reset' && target.role === 'qa_tester') {
            await connection.rollback()
            return res.status(409).json({ error: 'Reset QA Tester passwords from the Tester Accounts section.' })
          }
          if (action === 'password_reset' && target.role === 'disabled') {
            await connection.rollback()
            return res.status(409).json({ error: 'Restore this account before requiring a password reset.' })
          }
          previous = { role: target.role, mfa_enabled: Boolean(target.mfa_enabled) }
          const changedAt = new Date()
          if (action === 'mfa_enable' || action === 'mfa_disable') {
            const enabled = action === 'mfa_enable'
            await connection.execute(`UPDATE ${table} SET mfa_enabled=?,updated_at=? WHERE id=?`, [enabled, changedAt, target.id])
            next = { mfa_enabled: enabled, enrollment_preserved: true }
          } else if (action === 'mfa_reset') {
            await connection.execute(`UPDATE ${table} SET mfa_enabled=FALSE,mfa_secret_encrypted=NULL,mfa_recovery_codes='[]'::jsonb,mfa_verified_at=NULL,updated_at=? WHERE id=?`, [changedAt, target.id])
            next = { mfa_enabled: false, enrollment_reset: true }
          } else if (action === 'account_disable' || action === 'account_enable') {
            const role = action === 'account_disable' ? 'disabled' : 'resident'
            await tableRepository(connection, 'portal_users').update({ id: target.id }, { role, updated_at: changedAt })
            next = { role }
          } else {
            await connection.execute(`UPDATE ${table} SET updated_at=? WHERE id=?`, [changedAt, target.id])
            next = { sessions_revoked: true }
          }
          await connection.commit()
        } catch (error) {
          await connection.rollback().catch(() => {})
          throw error
        } finally { connection.release() }
      } else {
        const local = await getLocalDb()
        const records = kind === 'cms' ? (local.users || []) : (local.portal_users || [])
        target = records.find(user => user.id === req.params.id)
        if (!target || (kind === 'portal' && !['resident', 'disabled'].includes(target.role))) return res.status(404).json({ error: 'Account not found.' })
        if (target.id === req.admin.id || (target.role === 'super_admin' && req.admin.role !== 'super_admin')) return res.status(403).json({ error: 'You cannot perform this action on that administrator account.' })
        if (action === 'password_reset' && target.role === 'qa_tester') return res.status(409).json({ error: 'Reset QA Tester passwords from the Tester Accounts section.' })
        if (action === 'password_reset' && target.role === 'disabled') return res.status(409).json({ error: 'Restore this account before requiring a password reset.' })
        previous = { role: target.role, mfa_enabled: Boolean(target.mfa_enabled) }
        const changedAt = now()
        if (action === 'mfa_enable' || action === 'mfa_disable') Object.assign(target, { mfa_enabled: action === 'mfa_enable', updated_at: changedAt })
        else if (action === 'mfa_reset') Object.assign(target, { mfa_enabled: false, mfa_secret_encrypted: null, mfa_recovery_codes: [], mfa_verified_at: null, updated_at: changedAt })
        else if (action === 'account_disable' || action === 'account_enable') target.role = action === 'account_disable' ? 'disabled' : 'resident'
        target.updated_at = changedAt
        next = action.startsWith('mfa_') ? { mfa_enabled: Boolean(target.mfa_enabled), enrollment_preserved: action !== 'mfa_reset', enrollment_reset: action === 'mfa_reset' }
          : action.startsWith('account_') ? { role: target.role } : { sessions_revoked: true }
        await saveLocalDb(local)
      }
      if (action === 'password_reset') await putState(stateKey('admin-password-reset', `${kind}:${target.id}`), { requestedBy: req.admin.id, requestedAt: Date.now() }, 30 * 24 * 60 * 60 * 1000)
      const db = await ensureAuthorizationData()
      await audit(db, req.admin.id, `USER_${action.toUpperCase()}`, kind === 'portal' ? 'resident' : 'user', target.id, previous, { ...next, account_type: accountType })
      let emailSent
      if (action === 'password_reset') {
        const resetUrl = `${String(config.get('general.url') || '').replace(/\/$/, '')}/auth/forgot-password`
        try {
          await sendEmail(target.email, 'Password change required', `An administrator has required a password change for your Municipality of Getafe account. Sign in with your current password to set a new one. If you no longer know it, use Forgot password: ${resetUrl}. If you did not expect this request, contact the municipal administrator.`, undefined, undefined, [], undefined, { purpose: 'security' })
          emailSent = true
        } catch { emailSent = false }
      }
      res.json({ saved: true, action, emailSent })
    } catch (error) { noteCause(error); res.status(error.status || 503).json({ error: safeAccessError(error, 'The account action could not be completed.') })
    }
  })

  app.get('/api/admin/access', async (req, res) => {
    try {
      const db = await ensureAuthorizationData(), users = await getCmsUsers()
      const portalUsers = isPortalGcp()
        ? (await getPortalPool()).execute('SELECT id,name,email,role,created_at FROM portal_users ORDER BY created_at DESC').then(([rows]) => rows)
        : (await getLocalDb()).portal_users || []
      const resolvedPortalUsers = await portalUsers
      for (const user of users) await ensureBootstrapMembership(user)
      const groups = await tableRepository(db, 'auth_groups').find({ as: 'g', select: [sqlText`g.*`, sqlText`COUNT(DISTINCT ug.user_id) AS member_count`, sqlText`COUNT(DISTINCT gp.permission_id) AS permission_count`], join: [{ left: 'auth_user_groups', as: 'ug', on: sqlText`ug.group_id=g.id` }, { left: 'auth_group_permissions', as: 'gp', on: sqlText`gp.group_id=g.id` }], group: sqlText`g.id`, order: sqlText`g.system_group DESC,g.name` })
      const permissions = await tableRepository(db, 'auth_permissions').find({ select: '*', where: sqlText`id<>'analytics.view'`, order: { category: 'ASC', label: 'ASC' } })
      const policies = (await tableRepository(db, 'auth_policies').find({ select: '*', order: { name: 'ASC' } })).map(item => ({ ...item, condition: parseJson(item.condition_json) }))
      const memberships = await tableRepository(db, 'auth_user_groups').find({ as: 'ug', select: [sqlText`ug.user_id`, sqlText`g.id`, sqlText`g.name`], join: [{ inner: 'auth_groups', as: 'g', on: sqlText`g.id=ug.group_id` }], where: sqlText`g.archived_at IS NULL`, order: sqlText`g.name` })
      const directory = [
        ...users.map(user => ({ id: user.id, name: user.name, email: user.email, role: user.role, account_type: 'employee', eid:user.eid, department:user.department, position:user.position, groups: memberships.filter(item => item.user_id === user.id).map(item => ({ id: item.id, name: item.name })) })),
        ...resolvedPortalUsers.map(user => ({ id: user.id, name: user.name, email: user.email, role: user.role || 'resident', account_type: 'portal', eid: null, department: null, position: null, groups: [] })),
      ]
      const activity = await tableRepository(db, 'auth_audit_logs').find({ as: 'a', select: [sqlText`a.*`, sqlText`COALESCE(actor.name || ' · EID ' || ap.eid,'System') AS actor_label`, sqlText`COALESCE(target.name || ' · EID ' || tp.eid,g.name,policy.name,a.target_type) AS target_label`], join: [{ left: 'users', as: 'actor', on: sqlText`actor.id=a.actor_id` }, { left: 'employee_profiles', as: 'ap', on: sqlText`ap.user_id=actor.id` }, { left: 'users', as: 'target', on: sqlText`target.id=a.target_id` }, { left: 'employee_profiles', as: 'tp', on: sqlText`tp.user_id=target.id` }, { left: 'auth_groups', as: 'g', on: sqlText`g.id=a.target_id` }, { left: 'auth_policies', as: 'policy', on: sqlText`policy.id=a.target_id` }], order: sqlText`a.created_at DESC`, take: 100 })
      const groupPermissions = await tableRepository(db, 'auth_group_permissions').find({ select: ['group_id', 'permission_id'] })
      groups.forEach(group => { group.permission_ids = groupPermissions.filter(grant => grant.group_id === group.id).map(grant => grant.permission_id) })
      const departments = await tableRepository(db, 'departments').find({ select: ['id', 'name'], where: { published: true }, order: { name: 'ASC' } })
      const departmentMembers = await tableRepository(db, 'eservice_department_members').find({ select: ['user_id', 'department_id'] })
      directory.forEach(user => { user.department_ids = departmentMembers.filter(member => member.user_id === user.id).map(member => member.department_id) })
      res.json({ users: directory, groups, permissions, policies, activity, departments })
    } catch (error) { noteCause(error); console.error('Access management load failed:', error.message); res.status(503).json({ error: 'Access management is temporarily unavailable.' }) }
  })

  app.get('/api/admin/access/users/:id/effective', async (req, res) => {
    try {
      const user = (await getCmsUsers()).find(item => item.id === req.params.id)
      if (!user) return res.status(404).json({ error: 'User not found.' })
      res.json(await effectiveAccessFor(user))
    } catch (error) { noteCause(error); res.status(503).json({ error: 'Effective access is temporarily unavailable.' }) }
  })

  app.get('/api/admin/access/groups/:id', async (req, res) => {
    try {
      const db = await ensureAuthorizationData(), group = await tableRepository(db, 'auth_groups').findOne({ select: '*', where: { id: req.params.id } })
      if (!group) return res.status(404).json({ error: 'Group not found.' })
      const members = await tableRepository(db, 'auth_user_groups').find({ select: ['user_id', 'created_at', 'created_by'], where: { group_id: group.id }, order: { created_at: 'ASC' } })
      const permissions = await tableRepository(db, 'auth_permissions').find({ as: 'p', select: [sqlText`p.*`], join: [{ inner: 'auth_group_permissions', as: 'gp', on: sqlText`gp.permission_id=p.id` }], where: [sqlText`gp.group_id=${group.id}`, sqlText`p.id<>'analytics.view'`], order: sqlText`p.category,p.label` })
      const policies = (await tableRepository(db, 'auth_policies').find({ as: 'p', select: [sqlText`p.*`], join: [{ inner: 'auth_group_policies', as: 'gp', on: sqlText`gp.policy_id=p.id` }], where: sqlText`gp.group_id=${group.id}`, order: sqlText`p.name` })).map(item => ({ ...item, condition: parseJson(item.condition_json) }))
      // `new_value` is JSONB in PostgreSQL. Comparing it with LIKE makes
      // PostgreSQL try to apply the text operator to JSONB and breaks the
      // entire group-details view. Membership audit entries store the group
      // identifier as a top-level property, so query that property directly.
      const activity = await tableRepository(db, 'auth_audit_logs').find({ select: '*', where: sqlText`target_id=${group.id} OR (target_type='membership' AND new_value->>'group_id' = ${group.id})`, order: { created_at: 'DESC' }, take: 100 })
      const directory = await getCmsUsers();
      const employeeLabel = userId => { const user = directory.find(user => user.id === userId); return user ? `${user.name} · EID ${user.eid}` : null; };
      res.json({ group, members, permissions, policies, activity:activity.map(entry => ({ ...entry,actor_label:employeeLabel(entry.actor_id) || 'System',target_label:employeeLabel(entry.target_id) || (entry.target_id === group.id ? group.name : entry.target_type) })) })
    } catch (error) { noteCause(error); res.status(503).json({ error: 'Group details are temporarily unavailable.' }) }
  })

  app.post('/api/admin/access/groups', async (req, res) => {
    try {
      await requireAccess(req.admin, 'groups.manage')
      const db = await ensureAuthorizationData(), name = String(req.body?.name || '').trim(), description = String(req.body?.description || '').trim().slice(0, 1000)
      if (!/^[A-Za-z][A-Za-z0-9_-]{2,79}$/.test(name)) return res.status(422).json({ error: 'Use a group name of 3–80 letters, numbers, underscores, or hyphens.' })
      if (await tableRepository(db, 'auth_groups').findOne({ select: [sqlText`1`], where: sqlText`lower(name)=lower(${name})` })) return res.status(409).json({ error: 'A group with this name already exists.' })
      const permissionIds = ids(req.body?.permission_ids), valid = new Set((await tableRepository(db, 'auth_permissions').find({ select: ['id'] })).map(item => item.id)), actorAccess = await effectiveAccessFor(req.admin), actorPermissions = new Set(actorAccess.permissions.filter(permission => permission.allowed).map(permission => permission.id))
      if (permissionIds.some(permission => !valid.has(permission))) return res.status(422).json({ error: 'One or more permissions are invalid.' })
      if (permissionIds.some(permission => !actorPermissions.has(permission))) return res.status(403).json({ error: 'You cannot grant a permission that you do not hold.' })
      const groupId = id(), timestamp = now(), correlationId = crypto.randomUUID()
      await db.exec('BEGIN IMMEDIATE'); try {
        await tableRepository(db, 'auth_groups').insert({ id: groupId, name, description, enabled: 1, system_group: 0, created_at: timestamp, updated_at: timestamp })
        const link = await db.prepare('INSERT INTO auth_group_permissions (group_id,permission_id,created_at,created_by) VALUES (?,?,?,?)')
        for (const permissionId of permissionIds) await link.run(groupId, permissionId, timestamp, req.admin.id)
        await audit(db, req.admin.id, 'GROUP_CREATED', 'group', groupId, null, { name, description, permission_ids: permissionIds }, correlationId)
        await db.exec('COMMIT')
      } catch (error) { await db.exec('ROLLBACK'); throw error }
      res.status(201).json({ id: groupId })
    } catch (error) { noteCause(error); res.status(error.status || 503).json({ error: safeAccessError(error, 'Group could not be created.') }) }
  })

  app.patch('/api/admin/access/groups/:id', async (req, res) => {
    try {
      await requireAccess(req.admin, 'groups.manage')
      const db = await ensureAuthorizationData(), group = await tableRepository(db, 'auth_groups').findOne({ select: '*', where: { id: req.params.id } })
      if (!group) return res.status(404).json({ error: 'Group not found.' })
      const name = group.system_group ? group.name : String(req.body?.name || group.name).trim(), description = String(req.body?.description ?? group.description).trim().slice(0, 1000), enabled = req.body?.enabled === undefined ? group.enabled : req.body.enabled ? 1 : 0
      if (group.system_group && !enabled) return res.status(409).json({ error: 'The protected system administrator group cannot be disabled.' })
      await tableRepository(db, 'auth_groups').update({ id: group.id }, { name, description, enabled, updated_at: now() })
      await audit(db, req.admin.id, enabled ? 'GROUP_UPDATED' : 'GROUP_DISABLED', 'group', group.id, group, { name, description, enabled: Boolean(enabled) })
      res.json({ saved: true })
    } catch (error) { noteCause(error); res.status(error.status || 503).json({ error: safeAccessError(error, 'Group could not be updated.') }) }
  })

  app.delete('/api/admin/access/groups/:id', async (req, res) => {
    try {
      await requireAccess(req.admin, 'groups.manage')
      const db = await ensureAuthorizationData(), group = await tableRepository(db, 'auth_groups').findOne({ select: '*', where: { id: req.params.id } })
      if (!group) return res.status(404).json({ error: 'Group not found.' })
      if (group.system_group) return res.status(409).json({ error: 'The protected system administrator group cannot be archived.' })
      const members = await tableRepository(db, 'auth_user_groups').findOne({ select: [sqlText`COUNT(*) AS count`], where: { group_id: group.id } }).count
      if (members) return res.status(409).json({ error: 'Remove all group members before archiving this group.' })
      const archivedAt = now()
      await tableRepository(db, 'auth_groups').update({ id: group.id }, { enabled: false, archived_at: archivedAt, updated_at: archivedAt })
      await audit(db, req.admin.id, 'GROUP_ARCHIVED', 'group', group.id, group, { ...group, enabled: false, archived_at: archivedAt })
      res.json({ archived: true })
    } catch (error) { noteCause(error); res.status(error.status || 503).json({ error: safeAccessError(error, 'Group could not be archived.') }) }
  })

  app.put('/api/admin/access/groups/:id/permissions', async (req, res) => {
    try {
      await requireAccess(req.admin, 'permissions.manage')
      const db = await ensureAuthorizationData(), group = await tableRepository(db, 'auth_groups').findOne({ select: '*', where: { id: req.params.id } })
      if (!group) return res.status(404).json({ error: 'Group not found.' })
      if (group.system_group && req.admin.role !== 'super_admin') return res.status(403).json({ error: 'Only a super administrator can change the protected system group.' })
      const permissionIds = ids(req.body?.permission_ids), actorAccess = await effectiveAccessFor(req.admin), actorPermissions = new Set(actorAccess.permissions.filter(item => item.allowed).map(item => item.id))
      if (permissionIds.some(permission => !actorPermissions.has(permission))) return res.status(403).json({ error: 'You cannot grant a permission that you do not hold.' })
      const valid = new Set((await tableRepository(db, 'auth_permissions').find({ select: ['id'] })).map(item => item.id))
      if (permissionIds.some(permission => !valid.has(permission))) return res.status(422).json({ error: 'One or more permissions are invalid.' })
      const previous = (await tableRepository(db, 'auth_group_permissions').find({ select: ['permission_id'], where: { group_id: group.id } })).map(item => item.permission_id)
      await db.exec('BEGIN IMMEDIATE'); try {
        await tableRepository(db, 'auth_group_permissions').delete({ group_id: group.id })
        const insert = await db.prepare('INSERT INTO auth_group_permissions (group_id,permission_id,created_at,created_by) VALUES (?,?,?,?)')
        for (const permission of permissionIds) await insert.run(group.id, permission, now(), req.admin.id)
        for (const permission of permissionIds.filter(item => !previous.includes(item))) await audit(db, req.admin.id, 'PERMISSION_ADDED_TO_GROUP', 'group', group.id, null, { permission_id: permission })
        for (const permission of previous.filter(item => !permissionIds.includes(item))) await audit(db, req.admin.id, 'PERMISSION_REMOVED_FROM_GROUP', 'group', group.id, { permission_id: permission }, null)
        await db.exec('COMMIT')
      } catch (error) { await db.exec('ROLLBACK'); throw error }
      res.json({ saved: true })
    } catch (error) { noteCause(error); res.status(error.status || 503).json({ error: safeAccessError(error, 'Group permissions could not be updated.') }) }
  })

  app.put('/api/admin/access/groups/:id/members', async (req, res) => {
    try {
      await requireAccess(req.admin, 'groups.manage'); await requireAccess(req.admin, 'users.manage')
      const db = await ensureAuthorizationData(), group = await tableRepository(db, 'auth_groups').findOne({ select: '*', where: { id: req.params.id } })
      if (!group) return res.status(404).json({ error: 'Group not found.' })
      if (group.system_group && req.admin.role !== 'super_admin') return res.status(403).json({ error: 'Only a super administrator can change protected system group membership.' })
      const userIds = ids(req.body?.user_ids), users = await getCmsUsers(), validUsers = new Set(users.map(item => item.id))
      if (userIds.some(userId => !validUsers.has(userId))) return res.status(422).json({ error: 'One or more users are invalid.' })
      if (userIds.includes(req.admin.id) !== Boolean(await tableRepository(db, 'auth_user_groups').findOne({ select: [sqlText`1`], where: { user_id: req.admin.id, group_id: group.id } }))) return res.status(403).json({ error: 'You cannot change your own group membership.' })
      const previous = (await tableRepository(db, 'auth_user_groups').find({ select: ['user_id'], where: { group_id: group.id } })).map(item => item.user_id)
      if (userIds.some(userId => !previous.includes(userId))) {
        const actorAccess = await effectiveAccessFor(req.admin)
        const held = new Set(actorAccess.permissions.filter(item => item.allowed).map(item => item.id))
        const grants = await tableRepository(db, 'auth_group_permissions').find({ select: ['permission_id'], where: { group_id: group.id } })
        if (grants.some(grant => !held.has(grant.permission_id))) return res.status(403).json({ error: 'You cannot assign a group that grants permissions you do not hold.' })
      }
      const protectedSuperIds = users.filter(item => item.role === 'super_admin').map(item => item.id)
      if (group.system_group && protectedSuperIds.some(userId => !userIds.includes(userId))) return res.status(409).json({ error: 'Super administrators cannot be removed from the protected system group.' })
      await db.exec('BEGIN IMMEDIATE'); try {
        await tableRepository(db, 'auth_user_groups').delete({ group_id: group.id })
        const insert = await db.prepare('INSERT INTO auth_user_groups (user_id,group_id,created_at,created_by) VALUES (?,?,?,?)')
        for (const userId of userIds) await insert.run(userId, group.id, now(), req.admin.id)
        for (const userId of userIds.filter(item => !previous.includes(item))) await audit(db, req.admin.id, 'USER_ADDED_TO_GROUP', 'membership', userId, null, { user_id: userId, group_id: group.id })
        for (const userId of previous.filter(item => !userIds.includes(item))) await audit(db, req.admin.id, 'USER_REMOVED_FROM_GROUP', 'membership', userId, { user_id: userId, group_id: group.id }, null)
        await db.exec('COMMIT')
      } catch (error) { await db.exec('ROLLBACK'); throw error }
      res.json({ saved: true })
    } catch (error) { noteCause(error); res.status(error.status || 503).json({ error: safeAccessError(error, 'Group members could not be updated.') }) }
  })

  app.put('/api/admin/access/users/:id/groups', async (req, res) => {
    try {
      await requireAccess(req.admin, 'groups.manage'); await requireAccess(req.admin, 'users.manage')
      if (req.params.id === req.admin.id) return res.status(403).json({ error: 'You cannot change your own group membership.' })
      const db = await ensureAuthorizationData(), users = await getCmsUsers(), target = users.find(user => user.id === req.params.id)
      if (!target) return res.status(404).json({ error: 'User not found.' })
      const groupIds = ids(req.body?.group_ids), groups = await tableRepository(db, 'auth_groups').find({ select: '*', where: { archived_at: sqlNull } }), valid = new Set(groups.map(group => group.id))
      if (groupIds.some(groupId => !valid.has(groupId))) return res.status(422).json({ error: 'One or more groups are invalid.' })
      const previous = (await tableRepository(db, 'auth_user_groups').find({ select: ['group_id'], where: { user_id: target.id } })).map(item => item.group_id)
      const protectedGroup = groups.find(group => group.system_group)
      if (req.admin.role !== 'super_admin' && protectedGroup && groupIds.includes(protectedGroup.id) !== previous.includes(protectedGroup.id)) return res.status(403).json({ error: 'Only a super administrator can change protected system group membership.' })
      const actorAccess = await effectiveAccessFor(req.admin), actorPermissions = new Set(actorAccess.permissions.filter(permission => permission.allowed).map(permission => permission.id))
      const newlyAssigned = groupIds.filter(groupId => !previous.includes(groupId))
      for (const groupId of newlyAssigned) {
        const required = (await tableRepository(db, 'auth_group_permissions').find({ select: ['permission_id'], where: { group_id: groupId } })).map(item => item.permission_id)
        if (required.some(permission => !actorPermissions.has(permission))) return res.status(403).json({ error: 'You cannot assign a group that grants permissions you do not hold.' })
      }
      if (target.role === 'super_admin' && protectedGroup && !groupIds.includes(protectedGroup.id)) return res.status(409).json({ error: 'A super administrator cannot be removed from the protected system group.' })
      if (req.body.department_ids !== undefined) await requireAccess(req.admin, 'eservices.admin')
      await db.exec('BEGIN IMMEDIATE'); try {
        if (req.body.department_ids !== undefined) {
          const previousOffices = (await tableRepository(db, 'eservice_department_members').find({ select: ['department_id'], where: { user_id: target.id } })).map(row => row.department_id)
          const departmentIds = await employeeDepartmentAccess((sql, values) => db.prepare(sql).all(...values), groupIds, req.body.department_ids, target.role)
          await tableRepository(db, 'eservice_department_members').delete({ user_id: target.id })
          for (const departmentId of departmentIds) await tableRepository(db, 'eservice_department_members').insert({ user_id: target.id, department_id: departmentId })
          await audit(db, req.admin.id, 'EMPLOYEE_DEPARTMENT_ACCESS_UPDATED', 'user', target.id, { department_ids: previousOffices }, { department_ids: departmentIds })
        } else {
          const departments = (await tableRepository(db, 'eservice_department_members').find({ select: ['department_id'], where: { user_id: target.id } })).map(row => row.department_id)
          await employeeDepartmentAccess((sql, values) => db.prepare(sql).all(...values), groupIds, departments, target.role)
        }
        await tableRepository(db, 'auth_user_groups').delete({ user_id: target.id })
        const insert = await db.prepare('INSERT INTO auth_user_groups (user_id,group_id,created_at,created_by) VALUES (?,?,?,?)')
        for (const groupId of groupIds) await insert.run(target.id, groupId, now(), req.admin.id)
        for (const groupId of groupIds.filter(item => !previous.includes(item))) await audit(db, req.admin.id, 'USER_ADDED_TO_GROUP', 'membership', target.id, null, { user_id: target.id, group_id: groupId })
        for (const groupId of previous.filter(item => !groupIds.includes(item))) await audit(db, req.admin.id, 'USER_REMOVED_FROM_GROUP', 'membership', target.id, { user_id: target.id, group_id: groupId }, null)
        await db.exec('COMMIT')
      } catch (error) { await db.exec('ROLLBACK'); throw error }
      res.json({ saved: true })
    } catch (error) { noteCause(error); res.status(error.status || 503).json({ error: safeAccessError(error, 'User group membership could not be updated.') }) }
  })

  app.post('/api/admin/access/policies', async (req, res) => {
    try {
      await requireAccess(req.admin, 'policies.manage')
      const db = await ensureAuthorizationData(), name = String(req.body?.name || '').trim(), description = String(req.body?.description || '').trim().slice(0, 1000), permissionId = String(req.body?.permission_id || '').trim() || null, effect = req.body?.effect === 'deny' ? 'deny' : 'allow'
      if (!name || name.length > 120) return res.status(422).json({ error: 'Enter a policy name of up to 120 characters.' })
      const condition = req.body?.condition && typeof req.body.condition === 'object' ? req.body.condition : {}
      validatePolicyCondition(condition)
      if (permissionId && !await tableRepository(db, 'auth_permissions').findOne({ select: [sqlText`1`], where: { id: permissionId } })) return res.status(422).json({ error: 'Choose a valid permission.' })
      if (permissionId && !await hasAccess(req.admin, permissionId)) return res.status(403).json({ error: 'You cannot create a policy for a permission that you do not hold.' })
      const policyId = id(), timestamp = now(); await tableRepository(db, 'auth_policies').insert({ id: policyId, name, description, effect, permission_id: permissionId, condition_json: JSON.stringify(condition), enabled: 1, created_at: timestamp, updated_at: timestamp }); await audit(db, req.admin.id, 'POLICY_CREATED', 'policy', policyId, null, { name, description, effect, permissionId, condition }); res.status(201).json({ id: policyId })
    } catch (error) { noteCause(error); res.status(error.status || 503).json({ error: safeAccessError(error, 'Policy could not be created.') }) }
  })

  app.patch('/api/admin/access/policies/:id', async (req, res) => {
    try {
      await requireAccess(req.admin, 'policies.manage')
      res.status(409).json({ error: 'Submit a revision in the policy workspace for independent review.' })
    } catch (error) { noteCause(error); res.status(error.status || 503).json({ error: safeAccessError(error, 'Policy unavailable.') }) }
  })

  app.put('/api/admin/access/groups/:id/policies', async (req, res) => {
    try {
      await requireAccess(req.admin, 'policies.manage')
      const db = await ensureAuthorizationData(), policyIds = ids(req.body?.policy_ids), valid = new Set((await tableRepository(db, 'auth_policies').find({ select: ['id'] })).map(item => item.id))
      if (!await tableRepository(db, 'auth_groups').findOne({ select: [sqlText`1`], where: { id: req.params.id, archived_at: sqlNull } })) return res.status(404).json({ error: 'Group not found.' })
      if (policyIds.some(policy => !valid.has(policy))) return res.status(422).json({ error: 'One or more policies are invalid.' })
      const actorAccess = await effectiveAccessFor(req.admin), actorPermissions = new Set(actorAccess.permissions.filter(permission => permission.allowed).map(permission => permission.id))
      const policyPermissions = (await db.prepare(`SELECT DISTINCT permission_id FROM auth_policies WHERE id IN (${policyIds.map(() => '?').join(',') || "''"}) AND permission_id IS NOT NULL`).all(...policyIds)).map(item => item.permission_id)
      if (policyPermissions.some(permission => !actorPermissions.has(permission))) return res.status(403).json({ error: 'You cannot assign a policy for a permission that you do not hold.' })
      const previous = (await tableRepository(db, 'auth_group_policies').find({ select: ['policy_id'], where: { group_id: req.params.id } })).map(item => item.policy_id)
      await db.exec('BEGIN IMMEDIATE'); try { await tableRepository(db, 'auth_group_policies').delete({ group_id: req.params.id }); const insert = await db.prepare('INSERT INTO auth_group_policies (group_id,policy_id,created_at,created_by) VALUES (?,?,?,?)'); for (const policyId of policyIds) await insert.run(req.params.id, policyId, now(), req.admin.id); await audit(db, req.admin.id, 'GROUP_POLICIES_UPDATED', 'group', req.params.id, previous, policyIds); await db.exec('COMMIT') } catch (error) { await db.exec('ROLLBACK'); throw error }
      res.json({ saved: true })
    } catch (error) { noteCause(error); res.status(error.status || 503).json({ error: safeAccessError(error, 'Group policies could not be updated.') }) }
  })
}
