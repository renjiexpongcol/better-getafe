import { sqlNull, sqlText, tableRepository } from '../database/tableRepository.js'
import crypto from 'node:crypto'
import { requestMemo } from './requestScope.js'
import { getPostgresRuntime } from '../repositories/postgresRuntime.js'
import { getActiveDatabaseConnectionOptions } from './database.js'
import { id, now } from './identifiers.js'
import { allPermissions as configurationPermissions } from '../config/permissions.js'

export const permissionCatalog = [
  ...[
    ['emergency.agencies.read','View emergency directory','Read agency records and verification state.'],
    ['emergency.agencies.create','Create emergency agencies','Create draft agency records.'],
    ['emergency.agencies.update','Update emergency agencies','Edit agency directory information.'],
    ['emergency.agencies.archive','Archive emergency agencies','Withdraw agencies from the public directory.'],
    ['emergency.contacts.manage','Manage emergency contacts','Add, change, and disable emergency contacts.'],
    ['emergency.contacts.verify','Verify emergency contacts','Approve, invalidate, or require review of contact information.'],
    ['emergency.categories.manage','Manage emergency categories','Organize the public safety directory.'],
    ['emergency.publish','Publish emergency directory changes','Publish agency information to the public site.'],
    ['emergency.banners.manage','Manage emergency banners','Create and schedule emergency advisories.'],
    ['emergency.banners.publish_critical','Publish critical emergency banners','Publish critical banners for an active emergency.'],
    ['emergency.settings.manage','Manage emergency settings','Configure public directory and verification settings.'],
    ['emergency.audit.read','View emergency audit logs','Review changes to emergency information.'],
  ].map(([id,label,description])=>[id,'Emergency Management',label,description,true]),
  ...[
    ['streaming.dashboard.view','View streaming dashboard','Open the municipal streaming workspace.'],
    ['streaming.broadcasts.view','View broadcasts','View authorized broadcast records and status.'],
    ['streaming.broadcasts.create','Create broadcasts','Create municipal broadcast schedules and records.'],
    ['streaming.broadcasts.update','Edit broadcasts','Edit authorized broadcast details and schedules.'],
    ['streaming.broadcasts.operate','Operate broadcasts','Manage operational broadcast state and event inputs.'],
    ['streaming.broadcasts.publish','Publish broadcasts','Make an approved broadcast available to the public.'],
    ['streaming.schedule.view','View streaming schedule','View the authorized municipal broadcast schedule.'],
    ['streaming.schedule.manage','Manage streaming schedule','Create and coordinate municipal broadcast schedules.'],
    ['streaming.teams.manage','Manage streaming teams','Create teams and assign municipal employees.'],
    ['streaming.groups.manage','Manage streaming groups','Manage streaming groups and group types.'],
    ['streaming.permissions.manage','Manage streaming permissions','Create and assign streaming-specific permissions.',true],
    ['streaming.config.manage','Manage Cloudflare configuration','Manage approved Cloudflare Stream settings.',true],
    ['streaming.credentials.view','View OBS credentials','Retrieve authorized RTMPS stream credentials.',true],
    ['streaming.credentials.create_event','Create event credentials','Create event-scoped Cloudflare Live Inputs.',true],
    ['streaming.credentials.rotate','Rotate OBS credentials','Revoke and rotate Cloudflare stream keys.',true],
    ['streaming.archives.manage','Manage video archives','Review and publish authorized recordings.'],
    ['streaming.analytics.view','View streaming analytics','Review broadcast and viewer analytics.'],
    ['streaming.activity.view','View streaming activity','Review streaming administration audit events.',true],
    ['streaming.emergency.manage','Manage emergency broadcasts','Manage authorized emergency broadcast procedures.',true],
  ].map(([permission,label,description,sensitive=false])=>[permission,'Live Streaming',label,description,sensitive]),
  ...['view','configure','connect','disconnect','test','logs.view','credentials.rotate','jobs.retry'].map(action => [`integrations.${action}`, 'Integrations', `Integrations ${action.replaceAll('.', ' ')}`, 'Municipality-wide connector administration; CMS only.', true]),
  ['integrations.api_keys.view', 'Integrations', 'View external API keys', 'Review API clients without seeing their secrets.', true],
  ['integrations.api_keys.manage', 'Integrations', 'Manage external API keys', 'Create, rotate, disable, and revoke external API credentials.', true],
  ...['services.catalog.view','services.catalog.manage','requests.department.view','requests.department.assign','requests.department.process','requests.department.approve','assessments.view','assessments.create','assessments.adjust','payments.view','payments.verify','payments.reverse','billing.business.view','billing.realty.view','billing.water.view','billing.manage','eservices.admin'].map(permission => [permission,'E-Services',permission.split('.').join(' '),'Department-scoped e-services access.']),
  ['departments.manage', 'Content', 'Manage departments and offices', 'Manage published office information and its service relationships.'],
  ['requests.view', 'Requests', 'View service requests', 'View request records and requester details.'],
  ['requests.create', 'Requests', 'Create service requests', 'Create requests on behalf of residents.'],
  ['requests.update', 'Requests', 'Update service requests', 'Change request details and processing status.'],
  ['requests.assign', 'Requests', 'Assign service requests', 'Assign requests to staff or departments.'],
  ['requests.unrouted.view', 'Requests', 'View unrouted support requests', 'Access legacy support requests without configured department ownership.'],
  ['requests.fulfillment_note.create', 'Requests', 'Add fulfillment notes', 'Create traceable status and fulfillment notes.'],
  ['requests.complete', 'Requests', 'Complete service requests', 'Complete and fulfill service requests.'],
  ['requests.close', 'Requests', 'Close service requests', 'Close completed service requests.'],
  ['requests.delete', 'Requests', 'Delete service requests', 'Permanently remove service requests.', true],
  ['appointments.view', 'Appointments', 'View appointments', 'View municipal appointments.'],
  ['appointments.create', 'Appointments', 'Create appointments', 'Create appointments for residents.'],
  ['appointments.update', 'Appointments', 'Update appointments', 'Reschedule and update appointments.'],
  ['documents.view', 'Documents', 'View documents', 'View resident and issued documents.'],
  ['documents.process', 'Documents', 'Process documents', 'Upload and process municipal documents.'],
  ['documents.approve', 'Documents', 'Approve documents', 'Approve documents for release.'],
  ['content.news.manage', 'Content', 'Manage news', 'Create, edit, and publish news.'],
  ['newsletter.manage', 'Governance', 'Manage newsletter subscribers and campaigns', 'Access subscriber personal data and administer newsletter campaigns, settings, and delivery records.', true],
  ['content.events.manage', 'Content', 'Manage events', 'Create, edit, and publish events.'],
  ['calendar.view', 'Events & Meetings', 'View municipal calendar management', 'Review calendar records, source references, settings, and synchronization history.', true],
  ['calendar.manage', 'Events & Meetings', 'Manage calendar records', 'Add, edit, and archive municipal holidays, fiestas, and calendar sources.', true],
  ['calendar.verify', 'Events & Meetings', 'Verify and publish calendar records', 'Approve source-checked calendar records for public display.', true],
  ['calendar.sync', 'Events & Meetings', 'Synchronize calendar sources', 'Run the scheduled holiday candidate synchronization.', true],
  ['content.categories.manage', 'Content', 'Manage categories', 'Create and organize public content categories.'],
  ['content.media.manage', 'Content', 'Manage media', 'Upload and maintain public media assets.'],
  ['search.manage', 'Content', 'Manage site search', 'Manage public search topics and aliases.', true],
  ['directory.manage', 'Content', 'Manage public directory', 'Maintain barangays and municipal officials.'],
  ...[
    ['municipal_data.view','View municipal data hub','Review centralized municipal geographic data and provenance.'],
    ['municipal_data.sources.manage','Manage data sources','Configure approved municipal data source metadata.'],
    ['municipal_data.sync','Synchronize municipal data','Run and review official source synchronization.'],
    ['municipal_data.contributions.review','Review community data','Review and moderate community geographic contributions.'],
    ['municipal_data.contributions.approve','Approve community data','Approve verified community contributions for publication.'],
    ['municipal_data.publish','Publish municipal data','Publish authorized verified municipal observations.'],
    ['municipal_data.conflicts.manage','Resolve data conflicts','Review and resolve conflicting municipal observations.'],
    ['municipal_data.audit.view','View municipal data audit','Review municipal data change history.'],
  ].map(([id,label,description])=>[id,'Municipal Data',label,description,true]),
  ['privacy.manage', 'Governance', 'Manage privacy requests', 'Review and process resident privacy requests.', true],
  ['admin.dashboard.view', 'Administration', 'View administration dashboard', 'Open the administration workspace.'],
  ['users.view', 'Access Management', 'View users', 'View employee and resident accounts.', true],
  ['users.qa.manage', 'Access Management', 'Manage QA tester accounts', 'Create and manage dedicated read-only QA tester accounts.', true],
  ['users.manage', 'Access Management', 'Manage users', 'Create and modify employee accounts.', true],
  ['users.password.reset', 'Access Management', 'Require password reset', 'Require a user to change their password at the next sign-in and notify them.', true],
  ['users.mfa.manage', 'Access Management', 'Manage user MFA', 'Enable, disable, or reset authenticator enrollment for user accounts.', true],
  ['users.account.manage', 'Access Management', 'Manage resident account access', 'Suspend or restore resident accounts.', true],
  ['users.sessions.revoke', 'Access Management', 'Sign out user sessions', 'Invalidate all active sessions for a user account.', true],
  ['groups.manage', 'Access Management', 'Manage groups', 'Create groups and manage membership.', true],
  ['permissions.manage', 'Access Management', 'Manage permissions', 'Assign permissions to groups.', true],
  ['policies.edit', 'Access Management', 'Propose policy edits', 'Submit changes to policies delegated to your group.', true],
  ['policies.manage', 'Access Management', 'Manage policies', 'Create and assign conditional policies.', true],
  ['audit.view', 'Governance', 'View audit log', 'Review immutable authorization history.', true],
  ['system.settings.manage', 'System', 'Manage system settings', 'Change system configuration.', true],
  ['system.database.view', 'System', 'View database settings', 'View sanitized database configuration and status.', true],
  ['system.database.configure', 'System', 'Configure database', 'Change database connection configuration.', true],
  ['system.database.test', 'System', 'Test database connection', 'Test a proposed database connection.', true],
  ['system.infrastructure.view', 'System', 'View infrastructure status', 'View sanitized Redis and worker health metrics.', true],
  ['developer.feedback.submit', 'Developer quality', 'Submit QA and improvement feedback', 'Submit development defects, QA findings, and product improvement ideas.', true],
  ['developer.feedback.manage', 'Developer quality', 'Triage QA and improvement feedback', 'Review the team feedback inbox and update submission status.', true],
  ['system.errors.view', 'System', 'View error logs', 'Inspect grouped, redacted production diagnostics.', true],
  ['system.errors.manage', 'System', 'Manage error log state', 'Acknowledge, resolve, and annotate system issues.', true],
  ['ai.management.view', 'AI Management', 'View AI Management', 'View AI platform status, controls, and governance.', true],
  ['ai.management.update', 'AI Management', 'Update AI settings', 'Change the global AI setting and module configuration.', true],
  ['ai.provider.configure', 'AI Management', 'Configure AI provider', 'Configure and test the approved AI provider.', true],
  ['ai.models.manage', 'AI Management', 'Manage AI models', 'Assign approved models and manage model defaults.', true],
  ['ai.assistant.configure', 'AI Management', 'Configure AI assistants', 'Configure assistant modules and their operational limits.', true],
  ['ai.knowledge.manage', 'AI Management', 'Manage AI knowledge base', 'Approve municipal sources and manage knowledge indexing.', true],
  ['ai.content.generate', 'AI Management', 'Generate CMS content with AI', 'Use approved AI content assistance in authorized CMS editors.', true],
  ['ai.content.translate', 'AI Management', 'Translate CMS content with AI', 'Translate content through approved AI assistance.', true],
  ['ai.analytics.view', 'AI Management', 'View AI analytics', 'Review AI usage and performance analytics.', true],
  ['ai.analytics.generate', 'AI Management', 'Generate AI insights', 'Generate approved administrative analytics insights.', true],
  ['ai.usage.view', 'AI Management', 'View AI usage', 'Review aggregate AI usage and cost information.', true],
  ['ai.budget.manage', 'AI Management', 'Manage AI budget', 'Set AI spending limits and budgets.', true],
  ['ai.policies.manage', 'AI Management', 'Manage AI policies', 'Configure safeguards and operational AI policies.', true],
  ['ai.audit.view', 'AI Management', 'View AI audit logs', 'Review AI configuration and operation audit records.', true],
  ['settings.view', 'System', 'View system settings', 'Open and review system configuration.', true],
  ['staff.dashboard.view', 'Staff Workspace', 'View staff dashboard', 'Open the municipal staff workspace.'],
  ['notifications.view', 'Staff Workspace', 'View staff notifications', 'View staff notifications.'],
  ['reports.view', 'Staff Workspace', 'View reports', 'View operational reports.'],
  ['help.view', 'Staff Workspace', 'View help', 'Open staff help and guidance.'],
]

export const qaModulePermissions = Object.freeze({
  dashboard: ['admin.dashboard.view'],
  content: ['content.news.manage'],
  services: ['services.catalog.view'],
  directory: ['directory.manage'],
  public_data: ['municipal_data.view'],
  calendar: ['calendar.view'],
})
const qaPermissionModules = new Map(Object.entries(qaModulePermissions).flatMap(([module, permissions]) => permissions.map(permission => [permission, module])))
export const qaTesterModules = Object.freeze(Object.keys(qaModulePermissions))
export function qaPermissionsFor(user) {
  const modules = Array.isArray(user?.qa_modules) ? user.qa_modules : []
  return [...new Set(modules.flatMap(module => qaModulePermissions[module] || []))]
}
// Use the existing settings permission identifiers in granular RBAC as well.
// Configuration-specific grants still provide an additional restriction.
for (const permission of configurationPermissions.filter(name => name.startsWith('settings.'))) {
  if (!permissionCatalog.some(item => item[0] === permission)) permissionCatalog.push([permission, 'System', permission.split('.').join(' '), 'Delegated settings access.', true])
}

export const defaultGroups = [
  ['IT Support', 'Delegated technical support membership. Administrators assign permissions through group management.', []],
  ['IT_Account_Support', 'Help desk account recovery controls. Assigned by a super administrator.', ['users.password.reset', 'users.mfa.manage', 'users.sessions.revoke', 'users.account.manage']],
  ['Help Desk', 'First-line troubleshooting and employee assistance.', ['help.view']],
  ['Technical Support', 'Technical troubleshooting and service diagnostics.', ['help.view', 'system.infrastructure.view']],
  ['IT Administrator', 'Technical administration. Policy management requires an explicit grant.', ['system.infrastructure.view', 'system.errors.view']],
  ['Department_Service_Staff', 'Reviews and processes submitted e-service requests in assigned servicing departments.', ['services.catalog.view', 'requests.department.view', 'requests.department.assign', 'requests.department.process', 'documents.view', 'documents.process', 'staff.dashboard.view', 'notifications.view', 'help.view']],
  ['Staff_Support', 'Handles citizen support and municipal service requests.', ['requests.view', 'requests.unrouted.view', 'requests.update', 'requests.fulfillment_note.create', 'requests.complete', 'requests.close', 'appointments.view', 'appointments.update', 'documents.view', 'documents.process', 'staff.dashboard.view', 'notifications.view', 'help.view']],
  ['Barangay_Staff', 'Handles requests and appointments scoped to an assigned barangay.', ['requests.view', 'requests.update', 'requests.fulfillment_note.create', 'appointments.view', 'appointments.update', 'documents.view', 'staff.dashboard.view', 'notifications.view', 'help.view']],
  ['Records_Officer', 'Processes and approves municipal records and documents.', ['requests.view', 'requests.update', 'requests.fulfillment_note.create', 'documents.view', 'documents.process', 'documents.approve', 'staff.dashboard.view']],
  ['Service_Approver', 'Approves, completes, and closes municipal service requests.', ['requests.view', 'requests.update', 'requests.fulfillment_note.create', 'requests.complete', 'requests.close', 'documents.view', 'documents.approve', 'staff.dashboard.view']],
  ['Content_Manager', 'Manages public news and event content.', ['admin.dashboard.view', 'content.news.manage', 'content.events.manage', 'content.categories.manage', 'content.media.manage']],
  ['System_Administrator', 'Protected system administration group.', permissionCatalog.map(item => item[0]), true],
]

async function audit(db, actorId, action, targetType, targetId, previousValue, newValue, correlationId = crypto.randomUUID()) {
  await tableRepository(db, 'auth_audit_logs').insert({ id: id(), actor_id: actorId, action, target_type: targetType, target_id: targetId, previous_value: previousValue == null ? null : JSON.stringify(previousValue), new_value: newValue == null ? null : JSON.stringify(newValue), correlation_id: correlationId, created_at: now() })
}

const authorizationBootstrap = new WeakMap()

export async function seedAuthorizationData(db) {
  const timestamp = now()
  await db.exec('BEGIN')
  try {
    const permissions = permissionCatalog.map(([id, category, label, description, sensitive = false]) => ({ id, category, label, description, sensitive }))
    await db.prepare(`INSERT INTO auth_permissions (id,category,label,description,sensitive)
      SELECT id,category,label,description,sensitive FROM jsonb_to_recordset(?::jsonb)
        AS p(id text, category text, label text, description text, sensitive boolean)
      ON CONFLICT(id) DO UPDATE SET category=EXCLUDED.category,label=EXCLUDED.label,
        description=EXCLUDED.description,sensitive=EXCLUDED.sensitive`).run(JSON.stringify(permissions))
    for (const [name, description, permissions, systemGroup = false] of defaultGroups) {
      let group = await tableRepository(db, 'auth_groups').findOne({ select: '*', where: { name } })
      let created = false
      if (!group) {
        const groupId = id()
        const inserted = (await tableRepository(db, 'auth_groups').insert({ id: groupId, name, description, enabled: true, system_group: systemGroup, created_at: timestamp, updated_at: timestamp }, { conflict: ['name'], returning: ['id'] }))[0]
        group = inserted || await tableRepository(db, 'auth_groups').findOne({ select: ['id'], where: { name } })
        created = Boolean(inserted)
      }
      // Seed editable default groups once. The protected system group tracks
      // newly introduced permissions so upgrades cannot lock administrators
      // out of new management modules.
      if (created || systemGroup) {
        await db.prepare(`INSERT INTO auth_group_permissions (group_id,permission_id,created_at,created_by)
          SELECT ?::text, permission_id, ?::timestamptz, 'system' FROM unnest(?::text[]) AS seed(permission_id)
          ON CONFLICT DO NOTHING`).run(group.id, timestamp, permissions)
      }
    }
    await db.exec('COMMIT')
  } catch (error) { await db.exec('ROLLBACK').catch(() => {}); throw error }
}

export async function ensureAuthorizationData() {
  const connection = getActiveDatabaseConnectionOptions('database')
  let pending = connection && authorizationBootstrap.get(connection)
  if (!pending) {
    pending = getPostgresRuntime('database').then(async db => {
      // Default permissions/groups are installed by db:seed, never by a cold
      // function handling a resident request. Missing setup remains fail-closed.
      const present = await tableRepository(db, 'auth_permissions').findOne({ select: [sqlText`1`], take: 1 })
      if (!present) throw Object.assign(new Error('Authorization setup requires the database maintenance workflow.'), { code: 'AUTHORIZATION_NOT_READY' })
    }).catch(error => {
      if (connection) authorizationBootstrap.delete(connection)
      throw error
    })
    if (connection) authorizationBootstrap.set(connection, pending)
  }
  await pending
  if (connection !== getActiveDatabaseConnectionOptions('database')) return ensureAuthorizationData()
  return getPostgresRuntime('database')
}

export async function ensureBootstrapMembership(user) {
  const db = await ensureAuthorizationData()
  if (!user?.id || user.role === 'disabled') return db
  const bootstrapped = await tableRepository(db, 'auth_user_bootstrap').findOne({ select: [sqlText`1`], where: { user_id: user.id } })
  if (bootstrapped) {
    if (user.role === 'it_support') {
      const group = await tableRepository(db, 'auth_groups').findOne({ select: ['id'], where: { name: 'IT_Account_Support', enabled: true, archived_at: sqlNull } })
      if (group) await tableRepository(db, 'auth_user_groups').insert({ user_id: user.id, group_id: group.id, created_at: now(), created_by: 'system-migration' }, { conflict: true })
    }
    return db
  }
  const groupNames = ['super_admin', 'admin'].includes(user.role) ? ['System_Administrator'] : user.role === 'content_manager' ? ['Content_Manager'] : user.role === 'it_support' ? ['Staff_Support', 'IT_Account_Support'] : user.role === 'staff' ? ['Staff_Support'] : []
  await db.exec('BEGIN')
  try {
    for (const groupName of groupNames) {
      const group = await tableRepository(db, 'auth_groups').findOne({ select: ['id'], where: { name: groupName } })
      if (!group) throw new Error(`Default authorization group unavailable: ${groupName}`)
      await tableRepository(db, 'auth_user_groups').insert({ user_id: user.id, group_id: group.id, created_at: now(), created_by: 'system-migration' }, { conflict: true })
    }
    await tableRepository(db, 'auth_user_bootstrap').insert({ user_id: user.id, created_at: now() }, { conflict: true })
    await db.exec('COMMIT')
  } catch (error) { await db.exec('ROLLBACK'); throw error }
  return db
}

function readPath(source, path) { return String(path || '').split('.').reduce((value, key) => value?.[key], source) }
function comparePolicyValues(actual, expected, operator = 'equals') {
  if (operator === 'exists') return actual != null
  if (operator === 'not_exists') return actual == null
  if (operator === 'equals') return actual === expected
  if (operator === 'not_equals') return actual !== expected
  if (operator === 'contains') return String(actual ?? '').toLowerCase().includes(String(expected ?? '').toLowerCase())
  if (operator === 'starts_with') return String(actual ?? '').toLowerCase().startsWith(String(expected ?? '').toLowerCase())
  if (operator === 'ends_with') return String(actual ?? '').toLowerCase().endsWith(String(expected ?? '').toLowerCase())
  const left = Number(actual), right = Number(expected)
  if (!Number.isNaN(left) && !Number.isNaN(right)) {
    if (operator === 'greater_than') return left > right
    if (operator === 'greater_or_equal') return left >= right
    if (operator === 'less_than') return left < right
    if (operator === 'less_or_equal') return left <= right
  }
  return false
}
function policyMatches(condition, user, resource) {
  if (!condition || !Object.keys(condition).length) return true
  if (Array.isArray(condition.all)) return condition.all.every(item => policyMatches(item, user, resource))
  if (Array.isArray(condition.any)) return condition.any.some(item => policyMatches(item, user, resource))
  if (condition.resource_field && condition.operator) {
    const actual = readPath(resource, condition.resource_field)
    const expected = condition.value_source === 'literal' ? condition.value : readPath(user, condition.user_field)
    return comparePolicyValues(actual, expected, condition.operator)
  }
  const resourceField = condition.resource_field || condition.resourceField
  const userField = condition.user_field || condition.userField
  if (resourceField && userField) return readPath(resource, resourceField) === readPath(user, userField)
  return Object.entries(condition).every(([left, right]) => {
    const actual = left.startsWith('resource.') ? readPath(resource, left.slice(9)) : readPath(resource, left)
    const expected = typeof right === 'string' && right.startsWith('user.') ? readPath(user, right.slice(5)) : right
    return actual === expected
  })
}

export async function effectiveAccessFor(user, resource = null) {
  if (resource !== null) return loadEffectiveAccess(user, resource);
  return requestMemo(`authorization:${user.id}:${user.role}`, () => loadEffectiveAccess(user, null));
}
async function loadEffectiveAccess(user, resource) {
  const db = await ensureBootstrapMembership(user)
  const groups = await tableRepository(db, 'auth_groups').find({ as: 'g', select: [sqlText`g.*`], join: [{ inner: 'auth_user_groups', as: 'ug', on: sqlText`ug.group_id=g.id` }], where: [sqlText`ug.user_id=${user.id}`, sqlText`g.enabled=TRUE`, sqlText`g.archived_at IS NULL`], order: sqlText`g.name` })
  const entries = new Map()
  const ids = groups.map(group => group.id)
  const placeholders = ids.map(() => '?').join(',')
  let allPermissions = [], allPolicies = []
  if (ids.length) {
    allPermissions = await db.prepare(`SELECT p.*,gp.group_id AS access_group_id FROM auth_permissions p JOIN auth_group_permissions gp ON gp.permission_id=p.id WHERE gp.group_id IN (${placeholders})`).all(...ids)
    allPolicies = await db.prepare(`SELECT p.*,gp.group_id AS access_group_id FROM auth_policies p JOIN auth_group_policies gp ON gp.policy_id=p.id WHERE gp.group_id IN (${placeholders}) AND p.enabled=TRUE`).all(...ids)
    // Streaming group-type permissions are inherited through the same effective
    // access result used by the rest of the portal. Keep old installations
    // available while migration 075 is pending.
    try {
      const inherited = await db.prepare(`SELECT p.*,gp.group_id AS access_group_id FROM auth_permissions p
        JOIN streaming_group_type_permissions tp ON tp.permission_id=p.id
        JOIN streaming_group_profiles gp ON gp.group_type_id=tp.group_type_id
        JOIN streaming_group_types gt ON gt.id=gp.group_type_id AND gt.is_active=TRUE
        WHERE gp.group_id IN (${placeholders})`).all(...ids)
      allPermissions.push(...inherited)
    } catch (error) { if (error.code !== '42P01') throw error }
  }
  for (const group of groups) {
    const permissions = allPermissions.filter(row => row.access_group_id === group.id)
    const policies = allPolicies.filter(row => row.access_group_id === group.id)
    for (const permission of permissions) {
      const applicable = policies.filter(policy => !policy.permission_id || policy.permission_id === permission.id)
      let allowed = true
      const policyTrace = []
      for (const policy of applicable) {
        let condition = {}; try { condition = typeof policy.condition_json === 'string' ? JSON.parse(policy.condition_json || '{}') : (policy.condition_json || {}) } catch { condition = { invalid: true } }
        const matches = resource === null ? null : policyMatches(condition, user, resource)
        policyTrace.push({ id: policy.id, name: policy.name, effect: policy.effect, matched: matches })
        if (resource !== null && ((policy.effect === 'deny' && matches) || (policy.effect === 'allow' && !matches))) allowed = false
      }
      const current = entries.get(permission.id) || { id: permission.id, category: permission.category, label: permission.label, description: permission.description, allowed: false, denied: false, sources: [] }
      current.allowed ||= allowed
      current.denied ||= !allowed
      current.sources.push({ groupId: group.id, group: group.name, allowed, policies: policyTrace })
      entries.set(permission.id, current)
    }
  }
  try {
    const direct = await tableRepository(db, 'auth_permissions').find({ as: 'p', select: [sqlText`p.*`], join: [{ inner: 'streaming_user_permissions', as: 'up', on: sqlText`up.permission_id=p.id` }], where: sqlText`up.user_id=${user.id}` })
    for (const permission of direct) {
      const current = entries.get(permission.id) || { id: permission.id, category: permission.category, label: permission.label, description: permission.description, allowed: false, denied: false, sources: [] }
      current.allowed = true
      current.sources.push({ userId: user.id, group: null, allowed: true, policies: [] })
      entries.set(permission.id, current)
    }
  } catch (error) { if (error.code !== '42P01') throw error }
  const permissions = [...entries.values()].map(permission => ({ ...permission, allowed: permission.allowed && !permission.denied })).sort((a, b) => a.id.localeCompare(b.id))
  return { groups, permissions }
}

export async function hasAccess(user, permission, resource = null) {
  if (!user) return false
  if (user.role === 'qa_tester') return (user.qa_modules || []).includes(qaPermissionModules.get(permission)) && qaPermissionModules.has(permission)
  // Administrator accounts can work the staff queues from the admin portal.
  // Keep this role override here so both queue reads and request actions use
  // the same authorization decision as the staff workspace entry point.
  if (['admin', 'super_admin'].includes(user.role)) return true
  const effective = await effectiveAccessFor(user, resource)
  return effective.permissions.some(item => item.id === permission && item.allowed)
}

export async function requireAccess(user, permission, resource = null) {
  if (!await hasAccess(user, permission, resource)) { const error = new Error(`Permission required: ${permission}`); error.status = 403; throw error }
}

export { audit }
