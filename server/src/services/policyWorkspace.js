import { sqlNow, sqlNull, sqlText, tableRepository } from '../database/tableRepository.js'
import { getCmsUserById } from '../repositories/cmsUserRepository.js'
import { effectiveAccessFor, audit, ensureAuthorizationData, hasAccess, requireAccess } from './authorizationService.js'
import { id } from './identifiers.js'

// The policies that an account may edit through its groups.
const scope = actor => sqlText`SELECT editor.policy_id FROM auth_policy_editors editor
  JOIN auth_user_groups m ON m.group_id=editor.group_id
  JOIN auth_groups g ON g.id=m.group_id
  WHERE m.user_id=${actor.id} AND g.enabled AND g.archived_at IS NULL AND editor.expires_at>CURRENT_TIMESTAMP`
function fail(status, message) { throw Object.assign(new Error(message), { status }) }
function handler(work) {
  return async (req,res) => {
    const db = await ensureAuthorizationData().catch(() => null)
    if (!db) return res.status(503).json({error:'Policy workspace unavailable.'})
    try {
      await db.exec('BEGIN')
      const result = await work(db, req.apiAccount, req)
      await db.exec('COMMIT')
      res.json(result)
    } catch (error) {
      await db.exec('ROLLBACK').catch(() => {})
      const status = [403,404,409,422].includes(error.status) ? error.status : 503
      res.status(status).json({error:status === 503 ? 'Policy workspace unavailable.' : error.message})
    }
  }
}
async function canEdit(db, actor, policyId) {
  if (await hasAccess(actor,'policies.manage')) return
  await requireAccess(actor,'policies.edit',{policy_id:policyId})
  if (!await tableRepository(db, 'auth_policy_editors').findOne({ select: [sqlText`1`], where: [{ policy_id: policyId }, sqlText`policy_id IN (${scope(actor)})`] })) fail(403,'This policy is outside your delegation.')
}
export function installPolicyWorkspace(app, validateCondition) {
  app.get('/api/admin/policy-workspace',handler(async (db,actor) => {
    const manager = await hasAccess(actor,'policies.manage')
    if (!manager) await requireAccess(actor,'policies.edit')
    // Keep the policy directory usable on Supabase projects that have not yet
    // applied the optional delegation/revision migration. These tables only
    // enable workflow editing; the existing policy records remain readable.
    const workflowSchema = await db.prepare(`SELECT to_regclass('public.auth_policy_editors') AS editors,
      to_regclass('public.auth_policy_proposals') AS proposals`).get()
    const workflowReady = Boolean(workflowSchema?.editors && workflowSchema?.proposals)
    const editorFields = workflowReady ? [sqlText`e.group_id AS editor_group`, sqlText`e.expires_at`] : [sqlText`NULL AS editor_group`, sqlText`NULL AS expires_at`]
    const editorJoin = workflowReady ? [{ left: 'auth_policy_editors', as: 'e', on: sqlText`p.id=e.policy_id` }] : []
    const policies = await tableRepository(db, 'auth_policies').find({ as: 'p', select: ['*', sqlText`perm.label AS permission_label`, ...editorFields], join: [{ left: 'auth_permissions', as: 'perm', on: sqlText`perm.id=p.permission_id` }, ...editorJoin], where: manager ? {} : sqlText`p.id IN (${scope(actor)})`, order: { name: 'ASC' } })
    const revisions = workflowReady ? await tableRepository(db, 'auth_policy_proposals').find({ select: '*', where: manager ? {} : sqlText`policy_id IN (${scope(actor)})`, order: { created_at: 'DESC' } }) : []
    const groups = manager && workflowReady ? await tableRepository(db, 'auth_groups').find({ select: ['id', 'name'], where: [sqlText`enabled`, { archived_at: sqlNull }], order: { name: 'ASC' } }) : []
    return {manager,policies,revisions,groups,readOnly:!workflowReady}
  }))
  app.post('/api/admin/policy-workspace/simulate',handler(async (db,actor,req) => {
    await requireAccess(actor,'users.view')
    await requireAccess(actor,'policies.manage')
    const {user_id,permission,resource} = req.body || {}
    if (typeof user_id !== 'string' || !user_id || typeof permission !== 'string' || !permission) fail(422,'Choose an employee and permission to evaluate.')
    if (!resource || typeof resource !== 'object' || Array.isArray(resource)) fail(422,'Enter a resource context.')
    if (!await tableRepository(db, 'auth_permissions').findOne({ select: ['id'], where: { id: permission } })) fail(422,'Unknown permission.')
    const target=await getCmsUserById(user_id)
    if (!target) fail(404,'Employee unavailable.')
    if (target.role==='disabled') return {allowed:false,reason:'Account disabled',sources:[]}
    const allowed=await hasAccess(target,permission,resource)
    const entry=(await effectiveAccessFor(target,resource)).permissions.find(p=>p.id===permission)
    const reason=['admin','super_admin'].includes(target.role)?'Administrator access':entry?'Group grants and policy conditions':'No group grants this permission'
    return {allowed,reason,sources:entry?.sources || []}
  }))
  app.put('/api/admin/policy-workspace/:id/delegation',handler(async (db,actor,req) => {
    await requireAccess(actor,'policies.manage')
    const policy = await tableRepository(db, 'auth_policies').findOne({ select: '*', where: { id: req.params.id }, lock: true })
    if (!policy) fail(404,'Policy unavailable.')
    const {group_id,expires_at,reason} = req.body
    if (!String(reason || '').trim()) fail(422,'Enter a reason for this change.')
    if (group_id && (!Number.isFinite(Date.parse(expires_at)) || Date.parse(expires_at)<=Date.now())) fail(422,'Choose a future expiry date.')
    const previous=await tableRepository(db, 'auth_policy_editors').findOne({ select: '*', where: { policy_id: policy.id } })
    await tableRepository(db, 'auth_policy_editors').delete({ policy_id: policy.id })
    if (group_id) {
      if (!await tableRepository(db, 'auth_groups').findOne({ select: ['id'], where: [{ id: group_id }, sqlText`enabled`, { archived_at: sqlNull }] })) fail(422,'Choose an active group.')
      await tableRepository(db, 'auth_policy_editors').insert({ policy_id: policy.id, group_id, expires_at, granted_by: actor.id, reason })
    }
    await audit(db,actor.id,'POLICY_DELEGATION_CHANGED','policy',policy.id,previous,{group_id,expires_at,reason})
    return {saved:true}
  }))
  app.post('/api/admin/policy-workspace/:id/proposals',handler(async (db,actor,req) => {
    const p=await tableRepository(db, 'auth_policies').findOne({ select: '*', where: { id: req.params.id }, lock: true })
    if (!p) fail(404,'Policy unavailable.')
    await canEdit(db,actor,p.id)
    const {name,description,effect,enabled,condition,reason,expected_updated_at}=req.body
    if (Date.parse(expected_updated_at)!==Date.parse(p.updated_at)) fail(409,'Reopen the latest policy before submitting.')
    if (!name?.trim() || name.length>120 || typeof description!=='string' || description.length>1000 || !reason?.trim() || !['allow','deny'].includes(effect) || typeof enabled!=='boolean' || !condition || typeof condition!=='object' || Array.isArray(condition)) fail(422,'Check the policy fields and enter a justification.')
    validateCondition(condition)
    const proposal=id()
    await tableRepository(db, 'auth_policy_proposals').insert({ id: proposal, policy_id: p.id, author_id: actor.id, base_version: p.updated_at, before_value: JSON.stringify(p), proposed_value: JSON.stringify({name,description,effect,enabled,condition}), reason })
    await audit(db,actor.id,'POLICY_SUBMITTED','policy',p.id,null,{proposal,reason})
    return {id:proposal}
  }))
  app.post('/api/admin/policy-workspace/:id/review',handler(async (db,actor,req) => {
    await requireAccess(actor,'policies.manage')
    const r=await tableRepository(db, 'auth_policy_proposals').findOne({ select: '*', where: { id: req.params.id }, lock: true })
    if (!r) fail(404,'Revision unavailable.')
    if (r.status!=='pending') fail(409,'This revision was already reviewed.')
    if (r.author_id===actor.id) fail(403,'Another administrator must review this revision.')
    const accept=req.body.decision==='publish'
    if (!accept && req.body.decision!=='reject') fail(422,'Choose a review decision.')
    if (accept) {
      const p=await tableRepository(db, 'auth_policies').findOne({ select: '*', where: { id: r.policy_id }, lock: true })
      if (p.permission_id) await requireAccess(actor,p.permission_id)
      const v=r.proposed_value
      const result=await tableRepository(db, 'auth_policies').update({ id: r.policy_id, updated_at: r.base_version }, { name: v.name, description: v.description, effect: v.effect, enabled: v.enabled, condition_json: JSON.stringify(v.condition), updated_at: sqlText`date_trunc('millisecond',CURRENT_TIMESTAMP)` })
      if (!result.changes) fail(409,'The policy has changed since this revision was submitted.')
    }
    const status=accept?'published':'rejected'
    await tableRepository(db, 'auth_policy_proposals').update({ id: r.id }, { status, reviewer_id: actor.id, reviewed_at: sqlNow })
    await audit(db,actor.id,'POLICY_REVIEWED','policy',r.policy_id,r.before_value,{revision:r.id,status})
    return {status}
  }))
}
