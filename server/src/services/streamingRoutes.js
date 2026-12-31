import { sqlNow, sqlText, tableRepository } from '../database/tableRepository.js'
import { noteCause } from './diagnostics.js'
import crypto from 'node:crypto'
import { CredentialVault } from '../integrationHub/security.js'
import { config as settings } from '../config/index.js'
import { getCmsPool as getRawCmsPool } from './database.js'
import { hasAccess } from './authorizationService.js'
import { id } from './identifiers.js'
import { indexNow, sectionPages } from './indexNow.js'

// The shared database layer numbers `?` placeholders itself and rejects native `$n`
// placeholders with a parameter-count error. This module writes PostgreSQL-style `$n`
// SQL (with reuse such as `$1` twice), so translate it to positional `?` parameters.
function indexedSql(sql, params = []) {
  if (!/\$\d+/.test(sql)) return [sql, params]
  const values = []
  const text = sql.replace(/\$(\d+)/g, (_match, position) => {
    const index = Number(position) - 1
    if (index < 0 || index >= params.length) throw new Error('Streaming query has an invalid parameter index.')
    values.push(params[index])
    return '?'
  })
  return [text, values]
}
const getCmsPool = async () => {
  const pool = await getRawCmsPool()
  return { execute: (sql, params = []) => pool.execute(...indexedSql(sql, params)) }
}
const rows = async (db, sql, params = []) => (await db.execute(sql, params))[0] || []
const fail = (message, status = 422) => Object.assign(new Error(message), { status })
const safeText = (value, max) => typeof value === 'string' && value.trim().length <= max ? value.trim() : null
const slugify = value => String(value || '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 120)
const transitions = { draft:['scheduled','cancelled'], scheduled:['preparing','cancelled'], preparing:['cancelled','failed'], live:['interrupted','processing'], interrupted:['preparing','processing','cancelled'], processing:['archived','failed'], archived:[], cancelled:[], failed:['preparing','cancelled'] }
// Stream keys are sealed with the settings encryption key (SETTINGS_ENCRYPTION_KEY),
// the same AES-256-GCM envelope Admin → Settings uses for secrets. Envelopes
// written by the earlier integration vault are still opened for compatibility.
const legacyVault = new CredentialVault()
const credentialAad = liveInputId => `streaming-credential:${liveInputId}`
const sealStreamKey = async (liveInputId, streamKey) => settings.secrets.seal(credentialAad(liveInputId), streamKey)
async function openStreamKey(liveInputId, envelope) {
  try {
    if (envelope?.encrypted === 1) return await settings.secrets.open(credentialAad(liveInputId), envelope)
    return legacyVault.open(liveInputId, envelope).streamKey
  } catch { throw fail('The stored OBS credential could not be decrypted. Re-import or rotate the stream key.', 503) }
}
const setting = key => { try { return String(settings.get(key) || '') } catch { return '' } }
const cloudflareSettings = () => ({ accountId: setting('integrations.cloudflareAccountId').trim(), token: setting('integrations.cloudflareStreamApiToken'), webhookSecret: setting('integrations.cloudflareStreamWebhookSecret'), notificationSecret: setting('integrations.cloudflareStreamNotificationSecret') })
const encryptionReady = () => Boolean(process.env.SETTINGS_ENCRYPTION_KEY) || process.env.NODE_ENV !== 'production'
const apiRoot = 'https://api.cloudflare.com/client/v4'
async function audit(db, actorId, actionName, targetType, targetId, previousValue, newValue, correlationId=crypto.randomUUID()) {
  await tableRepository(db, 'auth_audit_logs').insert({ id: id(), actor_id: actorId, action: actionName, target_type: targetType, target_id: String(targetId), previous_value: previousValue==null?null:JSON.stringify(previousValue), new_value: newValue==null?null:JSON.stringify(newValue), correlation_id: correlationId, created_at: sqlNow })
}

function cloudflareEnvironment() {
  const { accountId, token } = cloudflareSettings()
  if (!/^[a-f\d]{32}$/i.test(accountId) || token.length < 20) throw fail('Cloudflare Stream is not configured. Enter the Cloudflare account ID and Stream API token in Live Streaming → Cloudflare Configuration.', 503)
  return { accountId, token }
}

async function cloudflare(path, { method = 'GET', body, retryRead = true } = {}) {
  const { accountId, token } = cloudflareEnvironment()
  const url = `${apiRoot}/accounts/${accountId}/stream${path}`
  let lastError
  for (let attempt = 0; attempt < (retryRead && method === 'GET' ? 2 : 1); attempt++) {
    try {
      const response = await fetch(url, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type':'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(9000), cache: 'no-store' })
      const result = await response.json().catch(() => null)
      if (!response.ok || result?.success === false) {
        if (response.status >= 500 && attempt === 0 && method === 'GET') continue
        // 401/403 mean the saved token or account ID is wrong: a settings problem
        // the administrator can fix, so say exactly what to change.
        if ([401, 403].includes(response.status)) throw fail(await cloudflareAccessProblem(accountId, token), 422)
        const reason = String(result?.errors?.[0]?.message || '').replace(/[^\w .,:'()-]/g, '').slice(0, 120)
        if (response.status === 404) throw fail(`Cloudflare could not find that Stream resource${reason ? ` (${reason})` : ''}. Check the Live Input ID in Streaming Setup.`, 404)
        throw fail(`Cloudflare Stream rejected the request${reason ? `: ${reason}` : ''}.`, response.status === 429 ? 429 : 502)
      }
      return result?.result
    } catch (error) {
      if (error.status) throw error
      lastError = error
      if (attempt + 1 < (retryRead && method === 'GET' ? 2 : 1)) continue
      throw fail(error.name === 'TimeoutError' || error.name === 'AbortError' ? 'Cloudflare Stream did not respond before the request timed out.' : 'Cloudflare Stream is unavailable.', 503)
    }
  }
  throw lastError || fail('Cloudflare Stream is unavailable.', 503)
}

// Explain why Cloudflare refused the token, without exposing it.
async function cloudflareAccessProblem(accountId, token) {
  const fix = 'In Cloudflare go to My Profile → API Tokens → Create Token → Custom token, add the permission Account → Stream → Edit, include this account under Account Resources, then paste the new token in Streaming Setup.'
  try {
    const headers = { Authorization: `Bearer ${token}` }
    const verify = await fetch(`${apiRoot}/user/tokens/verify`, { headers, signal: AbortSignal.timeout(6000), cache: 'no-store' })
    if (!verify.ok) return `Cloudflare says the API token is invalid or expired. ${fix}`
    const accounts = await fetch(`${apiRoot}/accounts?per_page=50`, { headers, signal: AbortSignal.timeout(6000), cache: 'no-store' }).then(r => r.json()).catch(() => null)
    const list = Array.isArray(accounts?.result) ? accounts.result : null
    if (list && !list.length) return `The API token is valid but has no account permissions, so it cannot use Cloudflare Stream. ${fix}`
    if (list && !list.some(account => account.id === accountId)) return `The API token cannot access the Cloudflare account ID saved in Streaming Setup. Check the account ID (Cloudflare dashboard → Stream → Account ID), or create a token that includes that account. ${fix}`
    return `The API token can access this account but is missing the Stream permission. ${fix}`
  } catch { return `Cloudflare refused the API token. ${fix}` }
}
const cfInput = inputId => cloudflare(`/live_inputs/${encodeURIComponent(inputId)}`)
const credentialStatus = () => { const cf = cloudflareSettings(); return { accountConfigured: /^[a-f\d]{32}$/i.test(cf.accountId), tokenConfigured: Boolean(cf.token), webhookSecretConfigured: Boolean(cf.webhookSecret), notificationSecretConfigured: Boolean(cf.notificationSecret), encryptionConfigured: encryptionReady() } }
const safeConfig = item => ({ ...(item || {}), ...credentialStatus() })
const credentialKeys = { accountId: 'integrations.cloudflareAccountId', apiToken: 'integrations.cloudflareStreamApiToken', webhookSecret: 'integrations.cloudflareStreamWebhookSecret', notificationSecret: 'integrations.cloudflareStreamNotificationSecret' }
const credentialSettings = () => { const meta = settings.snapshot().metadata; return { accountId: setting(credentialKeys.accountId), ...credentialStatus(), managedByEnvironment: Object.fromEntries(Object.entries(credentialKeys).map(([name, key]) => [name, Boolean(meta[key]?.managedByEnvironment)])) } }

async function logActivity(db, userId, action, type, resourceId, metadata = {}, ip = null) {
  await tableRepository(db, 'streaming_activity_logs').insert({ id: id(), user_id: userId || null, action, resource_type: type, resource_id: resourceId || null, metadata: JSON.stringify(metadata), ip_address: ip || null })
}

async function allowed(req, permission) {
  if (!await hasAccess(req.admin, permission)) throw fail('You do not have permission to perform this action.', 403)
}
async function allowedAny(req, permissions) {
  for (const permission of permissions) if (await hasAccess(req.admin, permission)) return
  throw fail('You do not have permission to perform this action.', 403)
}
const isAdministrator = req => ['admin','super_admin'].includes(req.admin?.role)
async function persistentInputId(db) {
  return (await tableRepository(db, 'streaming_configurations').find({ select: ['cloudflare_live_input_id'], where: [{ id: 'municipal', is_active: true }, sqlText`credential_mode IN ('persistent','both')`] }))[0]?.cloudflare_live_input_id || null
}

const customerCodeOf = input => String(input?.webRTC?.url || input?.webRTCPlayback?.url || '').match(/customer-([a-z\d]{4,64})\.cloudflarestream\.com/i)?.[1] || null
// Live state straight from the Cloudflare API, so status checks work even
// before a customer code is known. Returns { live, videoUID }.
async function liveState(inputId, customerCode) {
  if (customerCode) {
    try {
      const response = await fetch(`https://customer-${customerCode}.cloudflarestream.com/${inputId}/lifecycle`, { signal: AbortSignal.timeout(6000), cache: 'no-store' })
      if (response.ok) { const lifecycle = await response.json(); return { live: lifecycle.live === true, videoUID: lifecycle.videoUID || null } }
    } catch { /* Fall back to the API below. */ }
    // Quick setup has no API token: report "not live yet" instead of failing.
    if (cloudflareSettings().token.length < 20) return { live: false, videoUID: null }
  }
  const input = await cfInput(inputId)
  return { live: input?.status?.current?.state === 'connected', videoUID: null }
}
// Cloudflare credentials entered in the portal are saved through the settings
// service: secrets are encrypted at rest and audited, blank secret fields keep
// the current value, and environment variables still win.
async function saveCloudflareCredentials(db, req, body) {
  const patch = {}
  if (body.accountId !== undefined) { const accountId = String(body.accountId || '').trim(); if (accountId && !/^[a-f\d]{32}$/i.test(accountId)) throw fail('Enter the 32-character Cloudflare account ID.'); if (accountId !== setting(credentialKeys.accountId).trim()) patch[credentialKeys.accountId] = accountId }
  for (const name of ['apiToken','webhookSecret','notificationSecret']) { if (body[name] === undefined || body[name] === '') continue; const value = String(body[name]).trim(); if (value.length < 16 || value.length > 512 || /\s/.test(value)) throw fail('Cloudflare tokens and secrets must be 16 to 512 characters with no spaces.'); patch[credentialKeys[name]] = value }
  if (!Object.keys(patch).length) return []
  if (!encryptionReady()) throw fail('Set SETTINGS_ENCRYPTION_KEY in the server environment before saving Cloudflare secrets.', 503)
  try { await settings.update(patch, { ...req.admin, ip: req.ip }) } catch (error) { throw fail(error.message || 'Cloudflare settings could not be saved.', 409) }
  const fields = Object.keys(patch).map(key => Object.entries(credentialKeys).find(([, v]) => v === key)[0])
  await logActivity(db, req.admin.id, 'configuration.credentials_updated', 'configuration', 'municipal', { fields }, req.ip)
  await audit(db, req.admin.id, 'streaming.configuration.credentials_updated', 'streaming_configuration', 'municipal', null, { fields: Object.keys(patch) }, req.requestId)
  return fields
}

async function assertTeamMember(db, userId, teamId) {
  const membership = await tableRepository(db, 'streaming_team_members').find({ as: 'm', select: [sqlText`1`], join: [{ inner: 'streaming_teams', as: 't', on: sqlText`t.id=m.team_id` }], where: [sqlText`m.user_id=${userId}`, sqlText`m.team_id=${teamId}`, sqlText`t.is_active=TRUE`] })
  if (!membership.length) throw fail('This broadcast is not assigned to one of your active streaming teams.', 403)
}
async function assertStreamingMember(db,userId) {
  const membership=await tableRepository(db, 'streaming_team_members').find({ as: 'm', select: [sqlText`1`], join: [{ inner: 'streaming_teams', as: 't', on: sqlText`t.id=m.team_id` }], where: [sqlText`m.user_id=${userId}`, sqlText`t.is_active=TRUE`], take: 1 })
  if(!membership.length)throw fail('OBS credentials are available only to members of an active streaming team.',403)
}

async function saveCredential(db, { broadcastId = null, input, type, actorId, keyRotatedAt = null }) {
  if (!input?.uid || !input?.rtmps?.url || !input?.rtmps?.streamKey) throw fail('Cloudflare did not return complete RTMPS credentials.', 502)
  const envelope = await sealStreamKey(input.uid, input.rtmps.streamKey)
  const existing = (await tableRepository(db, 'streaming_credentials').find({ select: ['id'], where: { live_input_id: input.uid } }))[0]
  const credentialId = existing?.id || id()
  await db.execute(`INSERT INTO streaming_credentials(id,broadcast_id,live_input_id,credential_type,rtmps_url,stream_key_envelope,key_rotated_at,created_by)
    VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8)
    ON CONFLICT(live_input_id) DO UPDATE SET broadcast_id=EXCLUDED.broadcast_id,credential_type=EXCLUDED.credential_type,rtmps_url=EXCLUDED.rtmps_url,stream_key_envelope=EXCLUDED.stream_key_envelope,key_rotated_at=EXCLUDED.key_rotated_at,is_active=TRUE,updated_at=NOW()`,
  [credentialId,broadcastId,input.uid,type,input.rtmps.url,JSON.stringify(envelope),keyRotatedAt,actorId])
  return { id: credentialId, liveInputId: input.uid, server: input.rtmps.url, streamKey: input.rtmps.streamKey, type }
}

async function getCredentialForUser(db, req, type, broadcastId = null) {
  await allowed(req, 'streaming.credentials.view')
  if(!['admin','super_admin'].includes(req.admin.role))await assertStreamingMember(db,req.admin.id)
  let item
  if (type === 'persistent') {
    const config = (await tableRepository(db, 'streaming_configurations').find({ select: ['cloudflare_live_input_id'], where: { id: 'municipal', is_active: true } }))[0]
    if (!config?.cloudflare_live_input_id) throw fail('The persistent Cloudflare Live Input is not configured.', 503)
    item = (await tableRepository(db, 'streaming_credentials').find({ select: '*', where: { live_input_id: config.cloudflare_live_input_id, credential_type: 'persistent', is_active: true } }))[0]
    if (!item) {
      const input = await cfInput(config.cloudflare_live_input_id)
      const saved = await saveCredential(db, { input, type:'persistent', actorId:req.admin.id, keyRotatedAt:input.keysRotatedAt || null })
      item = (await tableRepository(db, 'streaming_credentials').find({ select: '*', where: { id: saved.id } }))[0]
    }
  } else {
    if (!broadcastId) throw fail('Choose an event to view its OBS credentials.')
    const broadcast = (await tableRepository(db, 'streaming_broadcasts').find({ select: ['id', 'team_id', 'live_input_id'], where: { id: broadcastId } }))[0]
    if (!broadcast?.live_input_id) throw fail('This broadcast does not have an event Live Input.', 404)
    if (!['admin','super_admin'].includes(req.admin.role)) await assertTeamMember(db, req.admin.id, broadcast.team_id)
    item = (await tableRepository(db, 'streaming_credentials').find({ select: '*', where: { live_input_id: broadcast.live_input_id, credential_type: 'event', broadcast_id: broadcast.id, is_active: true } }))[0]
  }
  if (!item) throw fail('The OBS credentials are not available.', 404)
  const streamKey = await openStreamKey(item.live_input_id, item.stream_key_envelope)
  await logActivity(db, req.admin.id, 'credential.retrieved', 'credential', item.id, { type: item.credential_type, liveInputId: item.live_input_id }, req.ip)
  await audit(db, req.admin.id, 'streaming.credential.retrieved', 'streaming_credential', item.id, null, { type:item.credential_type, liveInputId:item.live_input_id }, req.requestId)
  return { id:item.id, type:item.credential_type, server:item.rtmps_url, streamKey, liveInputId:item.live_input_id, keyRotatedAt:item.key_rotated_at }
}

async function getList(db, resource, req) {
  if (resource === 'dashboard' || resource === 'overview') {
    await allowed(req, 'streaming.dashboard.view')
    const [config,broadcasts,teams,activity] = await Promise.all([
      tableRepository(db, 'streaming_configurations').find({ select: ['configuration_name', 'cloudflare_live_input_id', 'customer_code', 'credential_mode', 'recording_enabled', 'allow_event_credentials', 'default_visibility', 'is_active', 'updated_at'], where: { id: 'municipal' } }),
      ['admin','super_admin'].includes(req.admin.role)
        ? tableRepository(db, 'streaming_broadcasts').find({ as: 'b', select: [sqlText`b.*`, sqlText`c.name AS category_name`, sqlText`t.name AS team_name`], join: [{ left: 'streaming_categories', as: 'c', on: sqlText`c.id=b.category_id` }, { left: 'streaming_teams', as: 't', on: sqlText`t.id=b.team_id` }], order: sqlText`b.scheduled_at DESC NULLS LAST,b.created_at DESC`, take: 12 })
        : tableRepository(db, 'streaming_broadcasts').find({ as: 'b', select: [sqlText`b.*`, sqlText`c.name AS category_name`, sqlText`t.name AS team_name`], join: [{ left: 'streaming_categories', as: 'c', on: sqlText`c.id=b.category_id` }, { left: 'streaming_teams', as: 't', on: sqlText`t.id=b.team_id` }, { inner: 'streaming_team_members', as: 'm', on: sqlText`m.team_id=b.team_id` }], where: sqlText`m.user_id=${req.admin.id}`, order: sqlText`b.scheduled_at DESC NULLS LAST,b.created_at DESC`, take: 12 }),
      tableRepository(db, 'streaming_teams').find({ as: 't', select: [sqlText`t.id`, sqlText`t.name`, sqlText`t.description`, sqlText`t.is_active`, sqlText`tm.job_title`], join: [{ inner: 'streaming_team_members', as: 'tm', on: sqlText`tm.team_id=t.id` }], where: [sqlText`tm.user_id=${req.admin.id}`, sqlText`t.is_active=TRUE`], order: sqlText`t.name` }),
      tableRepository(db, 'streaming_activity_logs').find({ select: ['action', 'resource_type', 'resource_id', 'created_at'], where: { user_id: req.admin.id }, order: { created_at: 'DESC' }, take: 8 }),
    ])
    const liveInput = config[0]?.is_active ? config[0].cloudflare_live_input_id : null
    const current = liveInput ? (await tableRepository(db, 'streaming_broadcasts').find({ as: 'b', select: [sqlText`b.*`, sqlText`t.name AS team_name`], join: [{ left: 'streaming_teams', as: 't', on: sqlText`t.id=b.team_id` }], where: [sqlText`b.live_input_id=${liveInput}`, sqlText`b.status IN ('preparing','live','interrupted')`], order: sqlText`b.updated_at DESC`, take: 1 }))[0] || null : null
    const activeBroadcast = current && (isAdministrator(req) || current.created_by === req.admin.id || teams.some(team => team.id === current.team_id)) ? current : current ? { id: current.id, title: current.title, status: current.status, team_name: current.team_name, restricted: true } : null
    return { configuration:safeConfig(config[0]), broadcasts, teams, activity, activeBroadcast }
  }
  if (resource === 'broadcasts' || resource === 'schedule' || resource === 'archives') {
    await allowed(req, resource === 'schedule' ? 'streaming.schedule.view' : 'streaming.broadcasts.view')
    let filter = '', params = []
    if (!['admin','super_admin'].includes(req.admin.role)) { filter = 'AND EXISTS(SELECT 1 FROM streaming_team_members m WHERE m.team_id=b.team_id AND m.user_id=$1)'; params.push(req.admin.id) }
    if (resource === 'archives') filter += " AND b.status='archived'"
    const items = await rows(db, `SELECT b.*,c.name AS category_name,t.name AS team_name,(SELECT json_agg(json_build_object('id',r.id,'cloudflare_video_id',r.cloudflare_video_id,'playback_id',r.playback_id,'status',r.status,'duration_seconds',r.duration_seconds,'recorded_at',r.recorded_at) ORDER BY r.created_at DESC) FROM streaming_recordings r WHERE r.broadcast_id=b.id) AS recordings FROM streaming_broadcasts b LEFT JOIN streaming_categories c ON c.id=b.category_id LEFT JOIN streaming_teams t ON t.id=b.team_id WHERE TRUE ${filter} ORDER BY b.scheduled_at DESC NULLS LAST,b.created_at DESC LIMIT 200`, params)
    const config = (await tableRepository(db, 'streaming_configurations').find({ select: ['cloudflare_live_input_id', 'credential_mode', 'allow_event_credentials', 'is_active'], where: { id: 'municipal' } }))[0]
    return { items, configuration: safeConfig(config) }
  }
  if (resource === 'config') { await allowed(req,'streaming.config.manage'); const item=(await tableRepository(db, 'streaming_configurations').find({ select: '*', where: { id: 'municipal' } }))[0]; return { item:safeConfig(item), credentials:credentialSettings() } }
  if (resource === 'group-types') { await allowedAny(req,['streaming.groups.manage','streaming.teams.manage']); return { items:await tableRepository(db, 'streaming_group_types').find({ as: 'gt', select: [sqlText`gt.*`, sqlText`COUNT(DISTINCT tp.permission_id)::int AS permission_count`, sqlText`COALESCE(json_agg(DISTINCT tp.permission_id) FILTER(WHERE tp.permission_id IS NOT NULL),'[]'::json) AS permissions`], join: [{ left: 'streaming_group_type_permissions', as: 'tp', on: sqlText`tp.group_type_id=gt.id` }], group: sqlText`gt.id`, order: sqlText`gt.name` }) } }
  if (resource === 'groups') { await allowed(req,'streaming.groups.manage'); return { items:await tableRepository(db, 'auth_groups').find({ as: 'g', select: [sqlText`g.id`, sqlText`g.name`, sqlText`g.description`, sqlText`g.enabled`, sqlText`g.archived_at`, sqlText`gp.group_type_id`, sqlText`gt.name AS group_type_name`, sqlText`COUNT(DISTINCT ug.user_id)::int AS member_count`, sqlText`COALESCE(json_agg(DISTINCT jsonb_build_object('id',u.id,'name',u.name,'email',u.email)) FILTER(WHERE u.id IS NOT NULL),'[]'::json) AS members`, sqlText`COALESCE((SELECT json_agg(p.id ORDER BY p.id) FROM streaming_group_type_permissions tp JOIN auth_permissions p ON p.id=tp.permission_id WHERE tp.group_type_id=gp.group_type_id),'[]'::json) AS inherited_permissions`, sqlText`COALESCE((SELECT json_agg(dp.permission_id ORDER BY dp.permission_id) FROM auth_group_permissions dp WHERE dp.group_id=g.id AND dp.permission_id LIKE 'streaming.%'),'[]'::json) AS direct_permissions`], join: [{ inner: 'streaming_group_profiles', as: 'gp', on: sqlText`gp.group_id=g.id` }, { inner: 'streaming_group_types', as: 'gt', on: sqlText`gt.id=gp.group_type_id` }, { left: 'auth_user_groups', as: 'ug', on: sqlText`ug.group_id=g.id` }, { left: 'users', as: 'u', on: sqlText`u.id=ug.user_id` }], where: sqlText`g.archived_at IS NULL`, group: sqlText`g.id,gp.group_type_id,gt.name`, order: sqlText`g.name` }) } }
  if (resource === 'permissions') { const manage=await hasAccess(req.admin,'streaming.permissions.manage');if(!manage)await allowed(req,'streaming.groups.manage');return { items:await tableRepository(db, 'auth_permissions').find({ select: ['id', 'category', 'label', 'description', 'sensitive'], where: sqlText`id LIKE 'streaming.%'`, order: { id: 'ASC' } }) } }
  if (resource === 'teams') { const manage=await hasAccess(req.admin,'streaming.teams.manage');if(!manage)await allowed(req,'streaming.dashboard.view');const scope=manage?'':'WHERE t.is_active=TRUE AND EXISTS(SELECT 1 FROM streaming_team_members own WHERE own.team_id=t.id AND own.user_id=$1)';return { items:await rows(db,`SELECT t.*,u.name AS leader_name,gt.name AS group_type_name,(SELECT COUNT(*)::int FROM streaming_team_members tm WHERE tm.team_id=t.id) AS member_count,COALESCE((SELECT json_agg(json_build_object('id',m.user_id,'name',emp.name,'email',emp.email,'job_title',m.job_title) ORDER BY emp.name) FROM streaming_team_members m JOIN users emp ON emp.id=m.user_id WHERE m.team_id=t.id),'[]'::json) AS members FROM streaming_teams t LEFT JOIN users u ON u.id=t.leader_user_id LEFT JOIN streaming_group_profiles gp ON gp.group_id=t.group_id LEFT JOIN streaming_group_types gt ON gt.id=gp.group_type_id ${scope} ORDER BY t.name`,manage?[]:[req.admin.id]) } }
  if (resource === 'members') { await allowedAny(req,['streaming.groups.manage','streaming.teams.manage']); return { items:await tableRepository(db, 'users').find({ select: ['id', 'name', 'email', 'role'], where: sqlText`role IN ('admin','super_admin','staff','it_support','content_manager')`, order: { name: 'ASC' } }) } }
  if (resource === 'categories') { await allowed(req,'streaming.broadcasts.view'); return { items:await tableRepository(db, 'streaming_categories').find({ select: ['id', 'name', 'slug', 'description', 'is_active'], where: { is_active: true }, order: { name: 'ASC' } }) } }
  if (resource === 'activity') { await allowed(req,'streaming.activity.view'); return { items:await tableRepository(db, 'streaming_activity_logs').find({ as: 'l', select: [sqlText`l.*`, sqlText`u.name AS user_name`], join: [{ left: 'users', as: 'u', on: sqlText`u.id=l.user_id` }], order: sqlText`l.created_at DESC`, take: 200 }) } }
  if (resource === 'analytics') {
    await allowed(req,'streaming.analytics.view')
    const [counts, recent] = await Promise.all([tableRepository(db, 'streaming_broadcasts').find({ select: [sqlText`COUNT(*)::int AS broadcasts`, sqlText`COUNT(*) FILTER(WHERE status='live')::int AS live`, sqlText`COUNT(*) FILTER(WHERE publication_status='published')::int AS published`, sqlText`COUNT(*) FILTER(WHERE status='archived')::int AS archived`] }),tableRepository(db, 'streaming_broadcasts').find({ as: 'b', select: [sqlText`COALESCE(c.name,'Uncategorized') AS category_name`, sqlText`COUNT(*)::int AS count`], join: [{ left: 'streaming_categories', as: 'c', on: sqlText`c.id=b.category_id` }], group: sqlText`COALESCE(c.name,'Uncategorized')`, order: sqlText`count DESC` })]); return { counts:counts[0], byCategory:recent }
  }
  throw fail('Streaming module not found.',404)
}

async function createItem(db, resource, req) {
  const body=req.body||{}, actor=req.admin.id
  if (resource==='permissions') {
    await allowed(req,'streaming.permissions.manage')
    const label=safeText(body.label,120), description=safeText(body.description||'',500), slug=slugify(body.slug||body.label)
    if(!label||!slug)throw fail('Enter a permission name and valid slug.')
    const permissionId=`streaming.custom.${slug}`
    const item=(await tableRepository(db, 'auth_permissions').insert({ id: permissionId, category: 'Live Streaming', label, description, sensitive: body.sensitive===true }, { returning: ['id', 'category', 'label', 'description', 'sensitive'] }))[0]
    await audit(db,actor,'streaming.permission.created','streaming_permission',permissionId,null,item,req.requestId); return {item}
  }
  if(resource==='group-types'){
    await allowed(req,'streaming.groups.manage'); const name=safeText(body.name,120), slug=slugify(body.slug||body.name), description=safeText(body.description||'',1000)
    if(!name||!slug||!Array.isArray(body.permissions)||body.permissions.length>80)throw fail('Enter a group type name and choose its permissions.')
    const permIds=[...new Set(body.permissions.map(String))]
    const existing=permIds.length?await tableRepository(db, 'auth_permissions').find({ select: ['id'], where: [sqlText`id=ANY(${permIds}::text[])`, sqlText`id LIKE 'streaming.%'`] }):[]
    if(existing.length!==permIds.length)throw fail('Group types can include only existing streaming permissions.')
    const typeId=id(); const item=(await tableRepository(db, 'streaming_group_types').insert({ id: typeId, name, slug, description }, { returning: '*' }))[0]
    for(const permissionId of permIds)await tableRepository(db, 'streaming_group_type_permissions').insert({ group_type_id: typeId, permission_id: permissionId, created_by: actor })
    await audit(db,actor,'streaming.group_type.created','streaming_group_type',typeId,null,{...item,permissions:permIds},req.requestId); return {item}
  }
  if(resource==='groups'){
    await allowed(req,'streaming.groups.manage');const name=safeText(body.name,120),description=safeText(body.description||'',1000),typeId=String(body.groupTypeId||'')
    if(!name||!typeId)throw fail('Enter a group name and group type.')
    const groupId=id(), type=(await tableRepository(db, 'streaming_group_types').find({ select: ['id'], where: { id: typeId, is_active: true } }))[0];if(!type)throw fail('Choose an active streaming group type.')
    await tableRepository(db, 'auth_groups').insert({ id: groupId, name: `Streaming: ${name}`, description, enabled: true, system_group: false, created_at: sqlNow, updated_at: sqlNow })
    await tableRepository(db, 'streaming_group_profiles').insert({ group_id: groupId, group_type_id: typeId, created_by: actor })
    await audit(db,actor,'streaming.group.created','streaming_group',groupId,null,{name,groupTypeId:typeId},req.requestId);return {item:{id:groupId,name,description,group_type_id:typeId}}
  }
  if(resource==='teams'){
    await allowed(req,'streaming.teams.manage');const name=safeText(body.name,160),description=safeText(body.description||'',1000),typeId=String(body.groupTypeId||'streaming-operator')
    if(!name)throw fail('Enter a team name.')
    const groupId=id(),teamId=id();const type=(await tableRepository(db, 'streaming_group_types').find({ select: ['id'], where: { id: typeId, is_active: true } }))[0];if(!type)throw fail('Choose an active team group type.')
    await tableRepository(db, 'auth_groups').insert({ id: groupId, name: `Streaming Team: ${name}`, description, enabled: true, system_group: false, created_at: sqlNow, updated_at: sqlNow })
    await tableRepository(db, 'streaming_group_profiles').insert({ group_id: groupId, group_type_id: typeId, created_by: actor })
    const item=(await tableRepository(db, 'streaming_teams').insert({ id: teamId, name, description, group_id: groupId }, { returning: '*' }))[0]
    await audit(db,actor,'streaming.team.created','streaming_team',teamId,null,item,req.requestId);return {item}
  }
  if(resource==='broadcasts'){
    await allowed(req,'streaming.broadcasts.create');const title=safeText(body.title,240),description=safeText(body.description||'',5000),teamId=String(body.teamId||''),categoryId=String(body.categoryId||'')
    if(!title||!teamId)throw fail('Enter an event title and assign a streaming team.')
    if(!['admin','super_admin'].includes(req.admin.role))await assertTeamMember(db,req.admin.id,teamId)
    const idempotency=String(req.get('Idempotency-Key')||body.idempotencyKey||crypto.randomUUID()).slice(0,120)
    const slugBase=slugify(body.slug||title);if(!slugBase)throw fail('Enter a valid event title.')
    const item=(await tableRepository(db, 'streaming_broadcasts').insert({ id: id(), title, slug: `${slugBase}-${id().slice(0,8)}`, description, category_id: sqlText`NULLIF(${categoryId},'')`, team_id: teamId, status: body.scheduledAt?'scheduled':'draft', visibility: ['public','unlisted','private'].includes(body.visibility)?body.visibility:'private', scheduled_at: body.scheduledAt||null, recording_enabled: body.recordingEnabled!==false, created_by: actor, idempotency_key: idempotency }, { conflict: ['idempotency_key'], overwrite: ['idempotency_key'], returning: '*' }))[0]
    await audit(db,actor,'streaming.broadcast.created','streaming_broadcast',item.id,null,{title:item.title,teamId:item.team_id,status:item.status},req.requestId);return {item}
  }
  if(resource==='config'){
    await allowed(req,'streaming.config.manage');const values={ configuration_name:safeText(body.configuration_name||'Municipal Cloudflare Stream',160),cloudflare_live_input_id:body.cloudflare_live_input_id===null?null:safeText(body.cloudflare_live_input_id,64),customer_code:body.customer_code===null?null:safeText(body.customer_code,64),credential_mode:['persistent','event','both'].includes(body.credential_mode)?body.credential_mode:'persistent',recording_enabled:typeof body.recording_enabled==='boolean'?body.recording_enabled:true,allow_event_credentials:body.allow_event_credentials===true,default_visibility:['public','unlisted','private'].includes(body.default_visibility)?body.default_visibility:'private',is_active:body.is_active===true }
    if(values.cloudflare_live_input_id&&!/^[a-f\d]{32}$/i.test(values.cloudflare_live_input_id))throw fail('Enter a valid Cloudflare Live Input ID.')
    if(values.customer_code&&!/^[a-z\d-]{4,64}$/i.test(values.customer_code))throw fail('Enter a valid Cloudflare customer code.')
    const before=(await tableRepository(db, 'streaming_configurations').find({ select: '*', where: { id: 'municipal' } }))[0]
    const item=(await rows(db,`INSERT INTO streaming_configurations(id,configuration_name,cloudflare_live_input_id,customer_code,credential_mode,recording_enabled,allow_event_credentials,default_visibility,is_active,updated_by)
      VALUES('municipal',$1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(id) DO UPDATE SET configuration_name=EXCLUDED.configuration_name,cloudflare_live_input_id=EXCLUDED.cloudflare_live_input_id,customer_code=EXCLUDED.customer_code,credential_mode=EXCLUDED.credential_mode,recording_enabled=EXCLUDED.recording_enabled,allow_event_credentials=EXCLUDED.allow_event_credentials,default_visibility=EXCLUDED.default_visibility,is_active=EXCLUDED.is_active,updated_by=EXCLUDED.updated_by,updated_at=NOW() RETURNING *`,[values.configuration_name,values.cloudflare_live_input_id,values.customer_code,values.credential_mode,values.recording_enabled,values.allow_event_credentials,values.default_visibility,values.is_active,actor]))[0]
    await audit(db,actor,'streaming.configuration.updated','streaming_configuration','municipal',before,values,req.requestId);await logActivity(db,actor,'configuration.updated','configuration','municipal',{},req.ip);return {item:safeConfig(item)}
  }
  if(resource==='go-live'){
    // "Stream now": create a broadcast that starts immediately on the municipal
    // persistent input and hand back the streaming-software credentials.
    await allowed(req,'streaming.broadcasts.create');await allowed(req,'streaming.broadcasts.operate')
    const inputId=await persistentInputId(db);if(!inputId)throw fail('Live streaming is not set up yet. A streaming administrator needs to finish Streaming Setup.',409)
    const active=(await tableRepository(db, 'streaming_broadcasts').find({ select: '*', where: [{ live_input_id: inputId }, sqlText`status IN ('preparing','live','interrupted')`], order: { updated_at: 'DESC' }, take: 1 }))[0]
    if(active){
      if(active.created_by!==actor&&!isAdministrator(req))throw fail(`“${active.title}” is already streaming. Wait until it ends.`,409)
      return {item:active,credential:await getCredentialForUser(db,req,'persistent'),resumed:true}
    }
    const title=safeText(body.title||'',240)||`Live from Getafe · ${new Date().toLocaleDateString('en-PH',{timeZone:'Asia/Manila',dateStyle:'medium'})}`
    const description=safeText(body.description||'',5000)
    if(description===null)throw fail('Descriptions can be up to 5,000 characters.')
    let teamId=String(body.teamId||'')
    if(!teamId){const teams=await tableRepository(db, 'streaming_teams').find({ as: 't', select: [sqlText`t.id`], join: [{ inner: 'streaming_team_members', as: 'm', on: sqlText`m.team_id=t.id` }], where: [sqlText`m.user_id=${actor}`, sqlText`t.is_active=TRUE`] });if(teams.length===1)teamId=teams[0].id;else throw fail(teams.length?'Choose which streaming team is going live.':'You need to be on an active streaming team to go live.')}
    if(!isAdministrator(req))await assertTeamMember(db,actor,teamId)
    else if(!(await tableRepository(db, 'streaming_teams').find({ select: [sqlText`1`], where: { id: teamId, is_active: true } })).length)throw fail('Choose an active streaming team.')
    const visibility=['public','unlisted','private'].includes(body.visibility)?body.visibility:'public'
    const publish=visibility!=='private'&&await hasAccess(req.admin,'streaming.broadcasts.publish')
    const categoryId=body.categoryId?String(body.categoryId):''
    const config=(await tableRepository(db, 'streaming_configurations').find({ select: ['recording_enabled'], where: { id: 'municipal' } }))[0]
    const idempotency=String(req.get('Idempotency-Key')||body.idempotencyKey||crypto.randomUUID()).slice(0,120)
    const item=(await tableRepository(db, 'streaming_broadcasts').insert({ id: id(), title, slug: `${slugify(title)||'live'}-${id().slice(0,8)}`, description, category_id: sqlText`NULLIF(${categoryId},'')`, team_id: teamId, status: 'preparing', visibility, scheduled_at: sqlNow, recording_enabled: config?.recording_enabled!==false, created_by: actor, idempotency_key: idempotency, live_input_id: inputId, playback_id: inputId, publication_status: publish?'published':'draft', published_by: publish?actor:null }, { conflict: ['idempotency_key'], overwrite: ['idempotency_key'], returning: '*' }))[0]
    await logActivity(db,actor,'broadcast.go_live_started','broadcast',item.id,{liveInputId:inputId,published:publish},req.ip)
    await audit(db,actor,'streaming.broadcast.go_live_started','streaming_broadcast',item.id,null,{title:item.title,teamId,visibility,published:publish},req.requestId)
    return {item,credential:await getCredentialForUser(db,req,'persistent'),published:publish}
  }
  throw fail('This streaming resource cannot be created.',404)
}

async function patchItem(db, resource, itemId, req) {
  const body=req.body||{},actor=req.admin.id
  if(resource==='config')return createItem(db,'config',req)
  if(resource==='group-types'){
    await allowed(req,'streaming.groups.manage');const before=(await tableRepository(db, 'streaming_group_types').find({ select: '*', where: { id: itemId } }))[0];if(!before)throw fail('Group type not found.',404);if(before.system_type&&body.slug&&slugify(body.slug)!==before.slug)throw fail('System group types cannot be renamed.',403)
    const name=body.name===undefined?before.name:safeText(body.name,120),description=body.description===undefined?before.description:safeText(body.description,1000),active=body.is_active===undefined?before.is_active:body.is_active
    if(!name||description===null||typeof active!=='boolean')throw fail('Enter valid group type information.')
    const updated=(await tableRepository(db, 'streaming_group_types').update({ id: itemId }, { name, description, is_active: active, updated_at: sqlNow }, { returning: '*' }))[0]
    if(body.permissions!==undefined){if(!Array.isArray(body.permissions)||body.permissions.length>80)throw fail('Choose a valid permission list.');const perms=await tableRepository(db, 'auth_permissions').find({ select: ['id'], where: [sqlText`id=ANY(${[...new Set(body.permissions.map(String))]}::text[])`, sqlText`id LIKE 'streaming.%'`] });if(perms.length!==new Set(body.permissions.map(String)).size)throw fail('Choose existing streaming permissions.');await tableRepository(db, 'streaming_group_type_permissions').delete({ group_type_id: itemId });for(const p of perms)await tableRepository(db, 'streaming_group_type_permissions').insert({ group_type_id: itemId, permission_id: p.id, created_by: actor })}
    await audit(db,actor,'streaming.group_type.updated','streaming_group_type',itemId,before,updated,req.requestId);return {item:updated}
  }
  if(resource==='teams'){
    await allowed(req,'streaming.teams.manage');const before=(await tableRepository(db, 'streaming_teams').find({ select: '*', where: { id: itemId } }))[0];if(!before)throw fail('Streaming team not found.',404)
    const name=body.name===undefined?before.name:safeText(body.name,160),description=body.description===undefined?before.description:safeText(body.description,1000),active=body.is_active===undefined?before.is_active:body.is_active,leader=body.leader_user_id===undefined?before.leader_user_id:body.leader_user_id
    if(!name||description===null||typeof active!=='boolean')throw fail('Enter valid team information.')
    if(leader&&leader!==before.leader_user_id&&!(await tableRepository(db, 'streaming_team_members').find({ select: [sqlText`1`], where: { team_id: itemId, user_id: String(leader) } })).length)throw fail('Choose a team leader from the team members.')
    const item=(await tableRepository(db, 'streaming_teams').update({ id: itemId }, { name, description, is_active: active, leader_user_id: leader||null, updated_at: sqlNow }, { returning: '*' }))[0]
    await audit(db,actor,'streaming.team.updated','streaming_team',itemId,before,item,req.requestId);return {item}
  }
  if(resource==='groups'){
    await allowed(req,'streaming.groups.manage');const before=(await tableRepository(db, 'auth_groups').find({ as: 'g', select: [sqlText`g.*`], join: [{ inner: 'streaming_group_profiles', as: 'gp', on: sqlText`gp.group_id=g.id` }], where: sqlText`g.id=${itemId}` }))[0];if(!before)throw fail('Streaming group not found.',404)
    if(body.groupTypeId){const type=(await tableRepository(db, 'streaming_group_types').find({ select: ['id'], where: { id: body.groupTypeId, is_active: true } }))[0];if(!type)throw fail('Choose an active group type.');await tableRepository(db, 'streaming_group_profiles').update({ group_id: itemId }, { group_type_id: body.groupTypeId })}
    if(typeof body.enabled==='boolean')await tableRepository(db, 'auth_groups').update({ id: itemId }, { enabled: body.enabled, updated_at: sqlNow })
    if(typeof body.name==='string'||typeof body.description==='string')await tableRepository(db, 'auth_groups').update({ id: itemId }, { name: sqlText`COALESCE(${body.name?`Streaming: ${safeText(body.name,120)}`:null},name)`, description: sqlText`COALESCE(${body.description===undefined?null:safeText(body.description,1000)},description)`, updated_at: sqlNow })
    if(Array.isArray(body.permissions)){const perms=await tableRepository(db, 'auth_permissions').find({ select: ['id'], where: [sqlText`id=ANY(${[...new Set(body.permissions.map(String))]}::text[])`, sqlText`id LIKE 'streaming.%'`] });if(perms.length!==new Set(body.permissions.map(String)).size)throw fail('Choose existing streaming permissions.');await tableRepository(db, 'auth_group_permissions').delete([{ group_id: itemId }, sqlText`permission_id LIKE 'streaming.%'`]);for(const p of perms)await tableRepository(db, 'auth_group_permissions').insert({ group_id: itemId, permission_id: p.id, created_at: sqlNow, created_by: actor })}
    const item=(await tableRepository(db, 'auth_groups').find({ as: 'g', select: [sqlText`g.id`, sqlText`g.name`, sqlText`g.description`, sqlText`g.enabled`, sqlText`gp.group_type_id`], join: [{ inner: 'streaming_group_profiles', as: 'gp', on: sqlText`gp.group_id=g.id` }], where: sqlText`g.id=${itemId}` }))[0]
    await audit(db,actor,'streaming.group.updated','streaming_group',itemId,before,item,req.requestId);return {item}
  }
  if(resource==='broadcasts'){
    const before=(await tableRepository(db, 'streaming_broadcasts').find({ select: '*', where: { id: itemId } }))[0];if(!before)throw fail('Broadcast not found.',404)
    if(!['admin','super_admin'].includes(req.admin.role))await assertTeamMember(db,req.admin.id,before.team_id)
    await allowed(req,'streaming.broadcasts.update')
    const data={ title:body.title===undefined?before.title:safeText(body.title,240),description:body.description===undefined?before.description:safeText(body.description,5000),categoryId:body.categoryId===undefined?before.category_id:body.categoryId,teamId:body.teamId===undefined?before.team_id:body.teamId,scheduledAt:body.scheduledAt===undefined?before.scheduled_at:body.scheduledAt,visibility:body.visibility===undefined?before.visibility:body.visibility,recordingEnabled:body.recordingEnabled===undefined?before.recording_enabled:body.recordingEnabled }
    if(!data.title||!['public','unlisted','private'].includes(data.visibility)||typeof data.recordingEnabled!=='boolean')throw fail('Enter valid broadcast information.')
    if(data.categoryId==='')data.categoryId=null
    if(data.scheduledAt&&!Number.isFinite(Date.parse(data.scheduledAt)))throw fail('Enter a valid schedule date and time.')
    if(data.visibility==='private'&&before.publication_status==='published')throw fail('Unpublish this broadcast before making it private.',409)
    if(!data.teamId)throw fail('Assign a streaming team to this broadcast.')
    if(!['admin','super_admin'].includes(req.admin.role))await assertTeamMember(db,req.admin.id,data.teamId)
    const item=(await tableRepository(db, 'streaming_broadcasts').update({ id: itemId }, { title: data.title, description: data.description, category_id: data.categoryId, team_id: data.teamId, scheduled_at: data.scheduledAt, visibility: data.visibility, recording_enabled: data.recordingEnabled, updated_at: sqlNow }, { returning: '*' }))[0]
    await audit(db,actor,'streaming.broadcast.updated','streaming_broadcast',itemId,before,item,req.requestId);return {item}
  }
  throw fail('This streaming resource cannot be updated.',404)
}

async function action(db, resource, itemId, actionName, req) {
  const actor=req.admin.id
  if(resource==='groups'&&actionName==='members'){
    await allowed(req,'streaming.groups.manage');const userId=String(req.body?.userId||'');const group=(await tableRepository(db, 'auth_groups').find({ select: ['id'], where: { id: itemId } }))[0];const user=(await tableRepository(db, 'users').find({ select: ['id'], where: [{ id: userId }, sqlText`role IN ('admin','super_admin','staff','it_support','content_manager')`] }))[0];if(!group||!user)throw fail('Choose an existing municipal employee and streaming group.')
    if(req.body.remove===true){await tableRepository(db, 'auth_user_groups').delete({ user_id: userId, group_id: itemId });await tableRepository(db, 'streaming_team_members').delete([{ user_id: userId }, sqlText`team_id IN (SELECT id FROM streaming_teams WHERE group_id=${itemId})`])}
    else await tableRepository(db, 'auth_user_groups').insert({ user_id: userId, group_id: itemId, created_at: sqlNow, created_by: actor }, { conflict: true })
    await audit(db,actor,req.body.remove?'streaming.group.member_removed':'streaming.group.member_added','streaming_group',itemId,null,{userId},req.requestId);return {ok:true}
  }
  if(resource==='groups'&&actionName==='permissions'){
    await allowed(req,'streaming.groups.manage');const group=(await tableRepository(db, 'streaming_group_profiles').find({ select: ['group_id'], where: { group_id: itemId } }))[0];if(!group)throw fail('Streaming group not found.',404)
    const permissionIds=[...new Set((req.body?.permissionIds||[]).map(String))];if(permissionIds.length>80)throw fail('Choose no more than 80 permissions.')
    const existing=permissionIds.length?await tableRepository(db, 'auth_permissions').find({ select: ['id'], where: [sqlText`id=ANY(${permissionIds}::text[])`, sqlText`id LIKE 'streaming.%'`] }):[];if(existing.length!==permissionIds.length)throw fail('Choose existing streaming permissions.')
    await tableRepository(db, 'auth_group_permissions').delete([{ group_id: itemId }, sqlText`permission_id LIKE 'streaming.%'`]);for(const item of existing)await tableRepository(db, 'auth_group_permissions').insert({ group_id: itemId, permission_id: item.id, created_at: sqlNow, created_by: actor });await audit(db,actor,'streaming.group.permissions_updated','streaming_group',itemId,null,{permissionIds},req.requestId);return {ok:true}
  }
  if(resource==='users'&&actionName==='permissions'){
    await allowed(req,'streaming.permissions.manage');const user=(await tableRepository(db, 'users').find({ select: ['id'], where: [{ id: itemId }, sqlText`role IN ('admin','super_admin','staff','it_support','content_manager')`] }))[0];if(!user)throw fail('Municipal employee not found.',404)
    const permissionIds=[...new Set((req.body?.permissionIds||[]).map(String))];if(permissionIds.length>80)throw fail('Choose no more than 80 permissions.')
    const existing=permissionIds.length?await tableRepository(db, 'auth_permissions').find({ select: ['id'], where: [sqlText`id=ANY(${permissionIds}::text[])`, sqlText`id LIKE 'streaming.%'`] }):[];if(existing.length!==permissionIds.length)throw fail('Choose existing streaming permissions.')
    await tableRepository(db, 'streaming_user_permissions').delete({ user_id: itemId });for(const item of existing)await tableRepository(db, 'streaming_user_permissions').insert({ user_id: itemId, permission_id: item.id, assigned_by: actor });await audit(db,actor,'streaming.user.permissions_updated','user',itemId,null,{permissionIds},req.requestId);return {ok:true}
  }
  if(resource==='teams'&&actionName==='members'){
    await allowed(req,'streaming.teams.manage');const team=(await tableRepository(db, 'streaming_teams').find({ select: ['id', 'group_id'], where: { id: itemId } }))[0],userId=String(req.body?.userId||''),jobTitle=safeText(req.body?.jobTitle||'',100);const user=(await tableRepository(db, 'users').find({ select: ['id'], where: [{ id: userId }, sqlText`role IN ('admin','super_admin','staff','it_support','content_manager')`] }))[0];if(!team||!user)throw fail('Choose an existing municipal employee and streaming team.')
    if(req.body.remove===true){await tableRepository(db, 'streaming_team_members').delete({ team_id: itemId, user_id: userId });const remaining=(await tableRepository(db, 'streaming_team_members').find({ select: [sqlText`1`], where: [{ user_id: userId }, sqlText`team_id<>${itemId}`, sqlText`team_id IN (SELECT id FROM streaming_teams WHERE group_id=${team.group_id})`] })).length;if(!remaining)await tableRepository(db, 'auth_user_groups').delete({ user_id: userId, group_id: team.group_id })}
    else {await tableRepository(db, 'auth_user_groups').insert({ user_id: userId, group_id: team.group_id, created_at: sqlNow, created_by: actor }, { conflict: true });await tableRepository(db, 'streaming_team_members').insert({ team_id: itemId, user_id: userId, job_title: jobTitle, assigned_by: actor }, { conflict: ['team_id', 'user_id'], overwrite: ['job_title'] })}
    await audit(db,actor,req.body.remove?'streaming.team.member_removed':'streaming.team.member_added','streaming_team',itemId,null,{userId,jobTitle},req.requestId);return {ok:true}
  }
  if(resource==='broadcasts'&&actionName==='credentials'){
    await allowed(req,'streaming.credentials.create_event');const broadcast=(await tableRepository(db, 'streaming_broadcasts').find({ as: 'b', select: [sqlText`b.*`, sqlText`c.allow_event_credentials`, sqlText`c.is_active AS cloudflare_active`], join: [{ left: 'streaming_configurations', as: 'c', on: sqlText`c.id='municipal'` }], where: sqlText`b.id=${itemId}` }))[0];if(!broadcast)throw fail('Broadcast not found.',404);if(!broadcast.allow_event_credentials||!broadcast.cloudflare_active)throw fail('Activate Cloudflare configuration and enable event-specific credentials first.',409);if(!['admin','super_admin'].includes(req.admin.role))await assertTeamMember(db,req.admin.id,broadcast.team_id)
    if(broadcast.live_input_id)throw fail('This broadcast already has an event Live Input. Rotate its key or use the assigned credentials.',409)
    const result=await cloudflare('/live_inputs',{method:'POST',retryRead:false,body:{meta:{name:`Getafe: ${broadcast.title}`},recording:{mode:broadcast.recording_enabled?'automatic':'off'}}})
    let credential
    try { credential=await saveCredential(db,{input:result,broadcastId:itemId,type:'event',actorId:actor}) }
    catch(error) { if(result?.uid) await cloudflare(`/live_inputs/${encodeURIComponent(result.uid)}`,{method:'DELETE',retryRead:false}).catch(()=>{}); throw error }
    await tableRepository(db, 'streaming_broadcasts').update({ id: itemId }, { live_input_id: result.uid, playback_id: result.uid, status: sqlText`CASE WHEN status IN ('draft','scheduled') THEN 'preparing' ELSE status END`, updated_at: sqlNow });await logActivity(db,actor,'credential.event_created','broadcast',itemId,{liveInputId:result.uid},req.ip);await audit(db,actor,'streaming.credential.event_created','streaming_credential',credential.id,null,{broadcastId:itemId,liveInputId:result.uid},req.requestId);return {credential}
  }
  if(resource==='broadcasts'&&actionName==='use-persistent'){
    // Schedules that stream through the municipal persistent input share its
    // Live Input ID. Only one broadcast may be preparing or live on it at once,
    // so Cloudflare events and lifecycle checks resolve to a single broadcast.
    await allowed(req,'streaming.broadcasts.operate');const item=(await tableRepository(db, 'streaming_broadcasts').find({ select: '*', where: { id: itemId } }))[0];if(!item)throw fail('Broadcast not found.',404);if(!isAdministrator(req))await assertTeamMember(db,req.admin.id,item.team_id)
    if(!['draft','scheduled','preparing','failed','interrupted'].includes(item.status))throw fail('Only upcoming broadcasts can be assigned to the persistent input.',409)
    if(item.live_input_id)throw fail('This broadcast already has a Live Input assigned.',409)
    const inputId=await persistentInputId(db);if(!inputId)throw fail('Configure and activate a persistent Cloudflare Live Input first.',409)
    const busyItem=(await tableRepository(db, 'streaming_broadcasts').find({ select: ['title'], where: [{ live_input_id: inputId }, sqlText`id<>${itemId}`, sqlText`status IN ('preparing','live','interrupted')`], take: 1 }))[0];if(busyItem)throw fail(`The persistent input is already in use by “${busyItem.title}”. Finish or cancel that broadcast first.`,409)
    const updated=(await tableRepository(db, 'streaming_broadcasts').update({ id: itemId }, { live_input_id: inputId, playback_id: sqlText`COALESCE(playback_id,${inputId})`, status: sqlText`CASE WHEN status IN ('draft','scheduled','failed') THEN 'preparing' ELSE status END`, updated_at: sqlNow }, { returning: '*' }))[0]
    await logActivity(db,actor,'broadcast.persistent_input_assigned','broadcast',itemId,{liveInputId:inputId},req.ip);await audit(db,actor,'streaming.broadcast.persistent_input_assigned','streaming_broadcast',itemId,item,updated,req.requestId);return {item:updated}
  }
  if(resource==='broadcasts'&&(actionName==='publish'||actionName==='unpublish')){
    await allowed(req,'streaming.broadcasts.publish');const before=(await tableRepository(db, 'streaming_broadcasts').find({ select: '*', where: { id: itemId } }))[0];if(!before)throw fail('Broadcast not found.',404);if(!isAdministrator(req))await assertTeamMember(db,req.admin.id,before.team_id)
    if(actionName==='publish'){
      // Upcoming broadcasts are published so residents can see the schedule;
      // the live player and recordings still appear only once Cloudflare confirms them.
      if(!['scheduled','preparing','live','interrupted','processing','archived'].includes(before.status))throw fail('Schedule the broadcast before publishing it.',409)
      if(before.visibility==='private')throw fail('Change visibility to public or unlisted before publication.',409)
    }
    const item=(await rows(db,`UPDATE streaming_broadcasts SET publication_status=$3,published_by=CASE WHEN $3='published' THEN $2 ELSE published_by END,updated_at=NOW() WHERE id=$1 RETURNING *`,[itemId,actor,actionName==='publish'?'published':'unpublished']))[0];await audit(db,actor,`streaming.broadcast.${actionName}ed`,'streaming_broadcast',itemId,before,item,req.requestId);return {item}
  }
  if(resource==='broadcasts'&&actionName==='refresh-status'){
    await allowed(req,'streaming.broadcasts.operate');const item=(await tableRepository(db, 'streaming_broadcasts').find({ select: '*', where: { id: itemId } }))[0];if(!item)throw fail('Broadcast not found.',404);if(!isAdministrator(req))await assertTeamMember(db,req.admin.id,item.team_id);if(!item.live_input_id)throw fail('Generate event credentials or assign the persistent input before verifying live status.',409)
    const config=(await tableRepository(db, 'streaming_configurations').find({ select: ['customer_code'], where: { id: 'municipal' } }))[0]
    let lifecycle;try{lifecycle=await liveState(item.live_input_id,config?.customer_code)}catch(error){throw error.status===503&&/not configured/.test(error.message)?error:fail('Cloudflare live status could not be verified right now.',503)}
    const canGoLive=['scheduled','preparing','interrupted','live'].includes(item.status)
    const status=lifecycle.live===true&&canGoLive?'live':item.status==='live'&&lifecycle.live!==true?(lifecycle.videoUID?'processing':'interrupted'):item.status;const updated=(await tableRepository(db, 'streaming_broadcasts').update({ id: itemId }, { status, started_at: sqlText`CASE WHEN ${status}='live' THEN COALESCE(started_at,NOW()) ELSE started_at END`, ended_at: sqlText`CASE WHEN ${status} IN ('processing','interrupted') THEN COALESCE(ended_at,NOW()) ELSE ended_at END`, playback_id: sqlText`COALESCE(${lifecycle.videoUID||null},playback_id)`, updated_at: sqlNow }, { returning: '*' }))[0]
    if(lifecycle.videoUID)await tableRepository(db, 'streaming_recordings').insert({ id: id(), broadcast_id: itemId, cloudflare_video_id: lifecycle.videoUID, playback_id: lifecycle.videoUID, status: 'processing', recorded_at: sqlNow }, { conflict: ['cloudflare_video_id'] })
    return {item:updated,verifiedLive:lifecycle.live===true}
  }
  if(resource==='broadcasts'&&actionName==='end'){
    // "End live video": close the broadcast in the portal. Cloudflare keeps the
    // recording, which the recording webhook attaches once it is processed.
    await allowed(req,'streaming.broadcasts.operate');const item=(await tableRepository(db, 'streaming_broadcasts').find({ select: '*', where: { id: itemId } }))[0];if(!item)throw fail('Broadcast not found.',404);if(!isAdministrator(req))await assertTeamMember(db,req.admin.id,item.team_id)
    if(!['preparing','live','interrupted'].includes(item.status))throw fail('This broadcast is not live.',409)
    const next=item.status==='preparing'&&!item.started_at?'cancelled':'processing'
    const updated=(await tableRepository(db, 'streaming_broadcasts').update({ id: itemId }, { status: next, ended_at: sqlText`CASE WHEN ${next}='processing' THEN COALESCE(ended_at,NOW()) ELSE ended_at END`, updated_at: sqlNow }, { returning: '*' }))[0]
    await logActivity(db,actor,'broadcast.ended','broadcast',itemId,{status:next},req.ip);await audit(db,actor,'streaming.broadcast.ended','streaming_broadcast',itemId,item,updated,req.requestId)
    return {item:updated}
  }
  if(resource==='broadcasts'&&actionName==='transition'){
    const next=String(req.body?.status||'');const item=(await tableRepository(db, 'streaming_broadcasts').find({ select: '*', where: { id: itemId } }))[0];if(!item)throw fail('Broadcast not found.',404);if(!transitions[item.status]?.includes(next))throw fail('This broadcast status transition is not allowed.',409)
    if(['live','interrupted','processing','archived','failed'].includes(next))throw fail('Cloudflare verification and recording webhooks control this broadcast status.',403)
    await allowed(req,next==='cancelled'?'streaming.broadcasts.update':'streaming.broadcasts.operate');if(!['admin','super_admin'].includes(req.admin.role))await assertTeamMember(db,req.admin.id,item.team_id)
    const updated=(await tableRepository(db, 'streaming_broadcasts').update({ id: itemId }, { status: next, updated_at: sqlNow }, { returning: '*' }))[0];await audit(db,actor,'streaming.broadcast.status_changed','streaming_broadcast',itemId,item,updated,req.requestId);return {item:updated}
  }
  if(resource==='broadcasts'&&actionName==='archive'){
    await allowed(req,'streaming.archives.manage');const item=(await tableRepository(db, 'streaming_broadcasts').find({ select: '*', where: { id: itemId } }))[0];if(!item)throw fail('Broadcast not found.',404);if(item.status!=='processing')throw fail('Only processed recordings can be archived.',409);const ready=(await tableRepository(db, 'streaming_recordings').find({ select: [sqlText`1`], where: { broadcast_id: itemId, status: 'ready' }, take: 1 })).length;if(!ready)throw fail('Wait for Cloudflare recording processing to finish before archiving.',409)
    const updated=(await tableRepository(db, 'streaming_broadcasts').update({ id: itemId }, { status: 'archived', updated_at: sqlNow }, { returning: '*' }))[0];await audit(db,actor,'streaming.broadcast.archived','streaming_broadcast',itemId,item,updated,req.requestId);return {item:updated}
  }
  if(resource==='credentials'&&actionName==='rotate'){
    await allowed(req,'streaming.credentials.rotate');const item=(await tableRepository(db, 'streaming_credentials').find({ select: '*', where: { id: itemId, is_active: true } }))[0];if(!item)throw fail('Credential not found.',404);if(item.broadcast_id&&!['admin','super_admin'].includes(req.admin.role))await assertTeamMember(db,req.admin.id,(await tableRepository(db, 'streaming_broadcasts').find({ select: ['team_id'], where: { id: item.broadcast_id } }))[0]?.team_id)
    const result=await cloudflare(`/live_inputs/${encodeURIComponent(item.live_input_id)}/rotate_keys`,{method:'POST',retryRead:false});const credential=await saveCredential(db,{input:result,type:item.credential_type,broadcastId:item.broadcast_id,actorId:actor,keyRotatedAt:new Date().toISOString()});await logActivity(db,actor,'credential.rotated','credential',item.id,{liveInputId:item.live_input_id},req.ip);await audit(db,actor,'streaming.credential.rotated','streaming_credential',item.id,null,{liveInputId:item.live_input_id},req.requestId);return {credential}
  }
  if(resource==='config'&&itemId==='municipal'&&actionName==='credentials'){
    // Admins enter Cloudflare credentials in the portal. They are saved through
    // the settings service: secrets are encrypted at rest and audited, blank
    // secret fields keep the current value, and environment variables still win.
    await allowed(req,'streaming.config.manage')
    if(!(await saveCloudflareCredentials(db,req,req.body||{})).length)throw fail('Enter at least one Cloudflare value to save.')
    return {credentials:credentialSettings()}
  }
  if(resource==='config'&&itemId==='municipal'&&actionName==='setup'){
    // One-step setup: save any credentials entered, connect to Cloudflare, then
    // use the given Live Input or create one for the municipality, learn the
    // customer code from it, and activate streaming with the chosen defaults.
    await allowed(req,'streaming.config.manage')
    const body=req.body||{}
    await saveCloudflareCredentials(db,req,body)
    cloudflareEnvironment()
    const before=(await tableRepository(db, 'streaming_configurations').find({ select: '*', where: { id: 'municipal' } }))[0]
    const requested=body.liveInputId===undefined||body.liveInputId===null?'':String(body.liveInputId).trim()
    if(requested&&!/^[a-f\d]{32}$/i.test(requested))throw fail('Enter a valid Cloudflare Live Input ID, or leave it blank to create one automatically.')
    const recording=typeof body.recordingEnabled==='boolean'?body.recordingEnabled:before?.recording_enabled!==false
    let input,created=false
    const existingId=requested||before?.cloudflare_live_input_id||''
    if(existingId){input=await cfInput(existingId)}
    else{input=await cloudflare('/live_inputs',{method:'POST',retryRead:false,body:{meta:{name:'Municipality of Getafe live'},recording:{mode:recording?'automatic':'off'}}});created=true}
    if(!input?.uid)throw fail('Cloudflare did not return a Live Input.',502)
    const customer=customerCodeOf(input)||before?.customer_code||null
    const values={configuration_name:before?.configuration_name||'Municipal Cloudflare Stream',live:input.uid,customer,recording,allowEvent:typeof body.allowEventCredentials==='boolean'?body.allowEventCredentials:before?.allow_event_credentials===true,visibility:['public','unlisted','private'].includes(body.defaultVisibility)?body.defaultVisibility:before?.default_visibility||'public'}
    const item=(await rows(db,`INSERT INTO streaming_configurations(id,configuration_name,cloudflare_live_input_id,customer_code,credential_mode,recording_enabled,allow_event_credentials,default_visibility,is_active,updated_by)
      VALUES('municipal',$1,$2,$3,$4,$5,$6,$7,TRUE,$8) ON CONFLICT(id) DO UPDATE SET cloudflare_live_input_id=EXCLUDED.cloudflare_live_input_id,customer_code=EXCLUDED.customer_code,credential_mode=EXCLUDED.credential_mode,recording_enabled=EXCLUDED.recording_enabled,allow_event_credentials=EXCLUDED.allow_event_credentials,default_visibility=EXCLUDED.default_visibility,is_active=TRUE,updated_by=EXCLUDED.updated_by,updated_at=NOW() RETURNING *`,[values.configuration_name,values.live,values.customer,values.allowEvent?'both':'persistent',values.recording,values.allowEvent,values.visibility,actor]))[0]
    if(input.rtmps?.streamKey)await saveCredential(db,{input,type:'persistent',actorId:actor,keyRotatedAt:input.keysRotatedAt||null})
    await logActivity(db,actor,'configuration.setup_completed','configuration','municipal',{liveInputId:input.uid,created},req.ip)
    await audit(db,actor,'streaming.configuration.setup_completed','streaming_configuration','municipal',before||null,{liveInputId:input.uid,created,customerCode:Boolean(values.customer)},req.requestId)
    return {item:safeConfig(item),credentials:credentialSettings(),message:created?'Streaming is ready. A municipal Live Input was created in Cloudflare.':'Streaming is ready and connected to Cloudflare.'}
  }
  if(resource==='config'&&itemId==='municipal'&&actionName==='manual-setup'){
    // Quick setup without an API token: the admin pastes the Stream Player URL
    // (or embed code), RTMPS URL and RTMPS key from the Cloudflare dashboard.
    // The player URL holds the customer code and Live Input ID, and the public
    // lifecycle endpoint confirms they are real before anything is saved.
    await allowed(req,'streaming.config.manage')
    const body=req.body||{}
    if(!encryptionReady())throw fail('Set SETTINGS_ENCRYPTION_KEY in the server environment before saving a stream key.',503)
    const player=String(body.playerUrl||'').slice(0,4000).match(/customer-([a-z\d]{4,64})\.cloudflarestream\.com\/([a-f\d]{32})/i)
    if(!player)throw fail('Paste the Stream Player URL or embed code from Cloudflare. It looks like https://customer-…cloudflarestream.com/…/iframe.')
    const [,customer,inputId]=player
    const rtmpsUrl=String(body.rtmpsUrl||'').trim()
    if(!/^rtmps:\/\/[a-z\d.-]+(:\d+)?\/[\w./-]*$/i.test(rtmpsUrl)||rtmpsUrl.length>300)throw fail('Enter the RTMPS URL from Cloudflare, for example rtmps://live.cloudflare.com:443/live/.')
    const streamKey=String(body.streamKey||'').trim()
    if(!/^[A-Za-z\d_-]{20,200}$/.test(streamKey))throw fail('Enter the RTMPS key from Cloudflare. Copy it with the copy button so no characters are missed.')
    let lifecycle
    try{const response=await fetch(`https://customer-${customer}.cloudflarestream.com/${inputId}/lifecycle`,{signal:AbortSignal.timeout(8000),cache:'no-store'});if(response.status===404)throw fail('Cloudflare does not recognise that Stream Player URL. Copy it again from the live input page.');if(response.status===401||response.status===403)lifecycle={signedOnly:true};else if(!response.ok)throw fail('Cloudflare could not be reached to check the Stream Player URL. Try again in a moment.',502);else lifecycle=await response.json()}
    catch(error){if(error.status)throw error;throw fail('Cloudflare could not be reached to check the Stream Player URL. Try again in a moment.',502)}
    if(lifecycle?.isInput===false)throw fail('That player URL is for a recorded video, not a live input. Use the Stream Player URL from the live input page.')
    const before=(await tableRepository(db, 'streaming_configurations').find({ select: '*', where: { id: 'municipal' } }))[0]
    const recording=typeof body.recordingEnabled==='boolean'?body.recordingEnabled:before?.recording_enabled!==false
    const visibility=['public','unlisted','private'].includes(body.defaultVisibility)?body.defaultVisibility:before?.default_visibility||'public'
    const allowEvent=before?.allow_event_credentials===true
    const item=(await rows(db,`INSERT INTO streaming_configurations(id,configuration_name,cloudflare_live_input_id,customer_code,credential_mode,recording_enabled,allow_event_credentials,default_visibility,is_active,updated_by)
      VALUES('municipal',$1,$2,$3,$4,$5,$6,$7,TRUE,$8) ON CONFLICT(id) DO UPDATE SET cloudflare_live_input_id=EXCLUDED.cloudflare_live_input_id,customer_code=EXCLUDED.customer_code,credential_mode=EXCLUDED.credential_mode,recording_enabled=EXCLUDED.recording_enabled,default_visibility=EXCLUDED.default_visibility,is_active=TRUE,updated_by=EXCLUDED.updated_by,updated_at=NOW() RETURNING *`,[before?.configuration_name||'Municipal Cloudflare Stream',inputId,customer,allowEvent?'both':'persistent',recording,allowEvent,visibility,actor]))[0]
    await saveCredential(db,{input:{uid:inputId,rtmps:{url:rtmpsUrl,streamKey}},type:'persistent',actorId:actor})
    await logActivity(db,actor,'configuration.manual_setup_completed','configuration','municipal',{liveInputId:inputId},req.ip)
    await audit(db,actor,'streaming.configuration.manual_setup_completed','streaming_configuration','municipal',before?{liveInputId:before.cloudflare_live_input_id,customerCode:Boolean(before.customer_code)}:null,{liveInputId:inputId,customerCode:true,mode:'manual'},req.requestId)
    return {item:safeConfig(item),credentials:credentialSettings(),warning:lifecycle?.signedOnly?'signed_urls':null,message:lifecycle?.signedOnly?'Saved, but this live input has Require Signed URLs turned on, so the public player and live status cannot work. In Cloudflare open Stream → Live inputs → this input, turn off Require Signed URLs, then select Save and check again.':'Streaming is ready. Staff with streaming permission can now press Stream now on the Go Live tab.'}
  }
  if(resource==='config'&&itemId==='municipal'&&actionName==='test'){
    await allowed(req,'streaming.config.manage');const config=(await tableRepository(db, 'streaming_configurations').find({ select: ['cloudflare_live_input_id'], where: { id: 'municipal' } }))[0]
    if(!config?.cloudflare_live_input_id){const inputs=await cloudflare('/live_inputs');await logActivity(db,actor,'cloudflare.connection_tested','configuration','municipal',{success:true,liveInputs:Array.isArray(inputs)?inputs.length:0},req.ip);return {connected:true,message:`Connected to Cloudflare Stream. ${Array.isArray(inputs)?inputs.length:0} live input(s) found; save the persistent Live Input ID to finish setup.`,liveInputs:(Array.isArray(inputs)?inputs:[]).slice(0,50).map(input=>({id:input.uid,name:input.meta?.name||''}))}}
    const result=await cfInput(config.cloudflare_live_input_id);await logActivity(db,actor,'cloudflare.connection_tested','configuration','municipal',{success:true},req.ip);return {connected:true,message:`Connected to Cloudflare Stream. Live input ${result.uid} is ${result.status?.current?.state||result.status||'available'}.`,input:{id:result.uid,enabled:result.enabled!==false}}
  }
  if(resource==='config'&&itemId==='municipal'&&actionName==='import-persistent'){
    await allowed(req,'streaming.config.manage');const config=(await tableRepository(db, 'streaming_configurations').find({ select: ['cloudflare_live_input_id'], where: { id: 'municipal', is_active: true } }))[0];if(!config?.cloudflare_live_input_id)throw fail('Configure and activate a persistent Live Input first.',409);const input=await cfInput(config.cloudflare_live_input_id);await saveCredential(db,{input,type:'persistent',actorId:actor,keyRotatedAt:input.keysRotatedAt||null});await logActivity(db,actor,'credential.persistent_imported','configuration','municipal',{},req.ip);return {ok:true,credentialConfigured:true}
  }
  throw fail('Streaming action not found.',404)
}

const sameSecret=(supplied,expected)=>{const a=Buffer.from(String(supplied||'')),b=Buffer.from(String(expected||''));return a.length>0&&a.length===b.length&&crypto.timingSafeEqual(a,b)}
// Cloudflare sends two kinds of events here:
// - Stream video webhooks (recording ready/error) carry an HMAC
//   `Webhook-Signature: time=…,sig1=…` signed with CLOUDFLARE_STREAM_WEBHOOK_SECRET.
// - Live input notifications (connected/disconnected/errored) come from
//   Cloudflare Notifications, which authenticate a webhook destination by
//   sending its configured secret in the `cf-webhook-auth` header.
function verifyWebhook(req) {
  if(!Buffer.isBuffer(req.rawBody))return false
  const { notificationSecret, webhookSecret } = cloudflareSettings()
  if(notificationSecret&&req.get('cf-webhook-auth'))return sameSecret(req.get('cf-webhook-auth'),notificationSecret)
  const secret=webhookSecret
  const header=String(req.get('Webhook-Signature')||'')
  if(!secret)return false
  const values=Object.fromEntries(header.split(',').map(pair=>pair.split('=').map(part=>part.trim())))
  const timestamp=Number(values.time),sig=values.sig1
  if(!Number.isFinite(timestamp)||Math.abs(Date.now()/1000-timestamp)>300||!sig||! /^[a-f\d]{64}$/i.test(sig))return false
  const expected=crypto.createHmac('sha256',secret).update(`${timestamp}.`).update(req.rawBody).digest()
  const supplied=Buffer.from(sig,'hex')
  return supplied.length===expected.length&&crypto.timingSafeEqual(expected,supplied)
}

// Published broadcasts anyone may open, including ones shared by link only.
export async function listPublicBroadcasts() {
  return tableRepository(await getCmsPool(), 'streaming_broadcasts').find({ select: ['title', 'slug', 'description', 'visibility', 'scheduled_at', 'started_at', 'created_at'], where: [{ publication_status: 'published' }, sqlText`visibility IN ('public','unlisted')`], order: { created_at: 'DESC' }, take: 1000 })
}

// Broadcasts shared by link only are left out of search on purpose.
const broadcastPages = async () => (await listPublicBroadcasts()).filter(item=>item.visibility==='public').map(item=>({path:`/live/${encodeURIComponent(item.slug)}`,content:[item.title,item.description,item.scheduled_at]}))
async function announceBroadcasts(req,change) {
  if(req.params.resource!=='broadcasts')return change()
  const before=await indexNow.snapshot(broadcastPages)
  const result=await change()
  indexNow.announce(before,broadcastPages,sectionPages)
  return result
}

export function installStreamingRoutes(app, { admin }) {
  app.get('/api/public/streaming', async (req,res)=>{try{const db=await getCmsPool();const [items,configuration]=await Promise.all([tableRepository(db, 'streaming_broadcasts').find({ as: 'b', select: [sqlText`b.id`, sqlText`b.title`, sqlText`b.slug`, sqlText`b.description`, sqlText`b.category_id`, sqlText`c.name AS category_name`, sqlText`b.playback_id`, sqlText`b.status`, sqlText`b.visibility`, sqlText`b.scheduled_at`, sqlText`b.started_at`, sqlText`b.ended_at`, sqlText`b.created_at`], join: [{ left: 'streaming_categories', as: 'c', on: sqlText`c.id=b.category_id` }], where: [sqlText`b.publication_status='published'`, sqlText`b.visibility='public'`, sqlText`b.status IN ('scheduled','preparing','live','interrupted','processing','archived')`], order: sqlText`CASE WHEN b.status='live' THEN 0 WHEN b.status='scheduled' THEN 1 ELSE 2 END,b.scheduled_at NULLS LAST,b.created_at DESC`, take: 100 }),tableRepository(db, 'streaming_configurations').find({ select: ['customer_code'], where: { id: 'municipal', is_active: true } })]);const customer=configuration[0]?.customer_code||'';res.set('Cache-Control','public, max-age=30, stale-while-revalidate=60');res.json({items:items.map(item=>({...item,playerUrl:customer&&item.playback_id?`https://customer-${customer}.cloudflarestream.com/${item.playback_id}/iframe`:null}))})}catch(error) { noteCause(error); res.status(503).json({error:'Public broadcasts are temporarily unavailable.'})}})
  app.get('/api/public/streaming/:slug', async (req,res)=>{try{const db=await getCmsPool();const [itemRows,configuration]=await Promise.all([tableRepository(db, 'streaming_broadcasts').find({ as: 'b', select: [sqlText`b.id`, sqlText`b.title`, sqlText`b.slug`, sqlText`b.description`, sqlText`b.category_id`, sqlText`c.name AS category_name`, sqlText`b.playback_id`, sqlText`b.status`, sqlText`b.visibility`, sqlText`b.scheduled_at`, sqlText`b.started_at`, sqlText`b.ended_at`, sqlText`b.created_at`, sqlText`r.cloudflare_video_id AS recording_video_id`, sqlText`r.playback_id AS recording_playback_id`, sqlText`r.status AS recording_status`, sqlText`r.duration_seconds`], join: [{ left: 'streaming_categories', as: 'c', on: sqlText`c.id=b.category_id` }, { left: 'streaming_recordings', as: 'r', on: sqlText`r.broadcast_id=b.id AND r.status='ready'` }], where: [sqlText`b.slug=${req.params.slug}`, sqlText`b.publication_status='published'`, sqlText`b.visibility IN ('public','unlisted')`], order: sqlText`r.recorded_at DESC NULLS LAST,r.created_at DESC NULLS LAST`, take: 1 }),tableRepository(db, 'streaming_configurations').find({ select: ['customer_code'], where: { id: 'municipal', is_active: true } })]);const item=itemRows[0];if(!item)return res.status(404).json({error:'Broadcast not found.'});const customer=configuration[0]?.customer_code||'';res.set('Cache-Control','public, max-age=30, stale-while-revalidate=60');res.json({item:{...item,playerUrl:customer&&item.playback_id?`https://customer-${customer}.cloudflarestream.com/${item.playback_id}/iframe`:null,recordingPlayerUrl:customer&&item.recording_playback_id?`https://customer-${customer}.cloudflarestream.com/${item.recording_playback_id}/iframe`:null}})}catch(error) { noteCause(error); res.status(503).json({error:'Public broadcast information is temporarily unavailable.'})}})
  app.post('/api/streaming/webhooks/cloudflare', async (req,res)=>{
    if(!verifyWebhook(req))return res.status(401).json({error:'Webhook authentication failed.'})
    let payload;try{payload=JSON.parse(req.rawBody.toString('utf8'))}catch{return res.status(400).json({error:'Webhook payload is invalid.'})}
    const data=payload?.data||{},eventType=String(data.event_type||payload.type||(payload.status?.state==='ready'?'video.ready':payload.status?.state==='error'?'video.error':'')),inputId=String(data.input_id||data.id||''),videoId=String(data.video_id||data.videoUID||payload.uid||'')
    if(!['live_input.connected','live_input.disconnected','live_input.errored','video.ready','video.error'].includes(eventType))return res.status(202).json({received:true,ignored:true})
    try{
      const db=await getCmsPool(),hash=crypto.createHash('sha256').update(req.rawBody).digest('hex')
      const recordingInputId=String(payload.liveInput||payload.live_input||'')
      const inserted=await tableRepository(db, 'streaming_webhook_events').insert({ id: id(), event_hash: hash, event_type: eventType, live_input_id: sqlText`NULLIF(${inputId||recordingInputId},'')`, video_id: sqlText`NULLIF(${videoId},'')`, payload: JSON.stringify(payload) }, { conflict: ['event_hash'], returning: ['id'] })
      if(!inserted.length)return res.status(200).json({received:true,duplicate:true})
      if(eventType.startsWith('live_input.')&&inputId){
        // A persistent input is shared by many broadcasts over time. Apply the
        // event only to the broadcast currently using it, and only for a valid
        // lifecycle move, so cancelled or archived broadcasts never come back.
        const from=eventType==='live_input.connected'?['scheduled','preparing','interrupted']:eventType==='live_input.disconnected'?['live']:['preparing','live','interrupted']
        const status=eventType==='live_input.connected'?'live':eventType==='live_input.disconnected'?'processing':'failed'
        const target=(await tableRepository(db, 'streaming_broadcasts').find({ select: ['id'], where: [{ live_input_id: inputId }, sqlText`status=ANY(${from}::text[])`], order: sqlText`CASE status WHEN 'live' THEN 0 WHEN 'preparing' THEN 1 ELSE 2 END,scheduled_at DESC NULLS LAST,updated_at DESC`, take: 1 }))[0]
        if(target){
          await tableRepository(db, 'streaming_broadcasts').update({ id: target.id }, { status, started_at: sqlText`CASE WHEN ${status}='live' THEN COALESCE(started_at,NOW()) ELSE started_at END`, ended_at: sqlText`CASE WHEN ${status} IN ('processing','failed') THEN COALESCE(ended_at,NOW()) ELSE ended_at END`, updated_at: sqlNow })
          await logActivity(db,null,`webhook.${eventType}`,'broadcast',target.id,{eventType,verified:true,liveInputId:inputId})
        }
      }
      if(eventType.startsWith('video.')&&videoId){
        const state=eventType==='video.ready'?'ready':'error'
        const duration=Number.isFinite(Number(payload.duration))&&Number(payload.duration)>=0?Math.round(Number(payload.duration)):null
        const updated=await tableRepository(db, 'streaming_recordings').update({ cloudflare_video_id: videoId }, { status: state, duration_seconds: sqlText`COALESCE(${duration},duration_seconds)`, updated_at: sqlNow }, { returning: ['id'] })
        // Recordings that finished without a manual status check are not yet
        // known locally: attach them to the broadcast that used this input.
        if(!updated.length&&recordingInputId){
          const broadcast=(await tableRepository(db, 'streaming_broadcasts').find({ select: ['id'], where: [{ live_input_id: recordingInputId }, sqlText`status IN ('live','interrupted','processing')`], order: sqlText`started_at DESC NULLS LAST,updated_at DESC`, take: 1 }))[0]
          if(broadcast)await db.execute('INSERT INTO streaming_recordings(id,broadcast_id,cloudflare_video_id,playback_id,status,duration_seconds,recorded_at) VALUES($1,$2,$3,$3,$4,$5,NOW()) ON CONFLICT(cloudflare_video_id) DO UPDATE SET status=EXCLUDED.status,duration_seconds=COALESCE(EXCLUDED.duration_seconds,streaming_recordings.duration_seconds),updated_at=NOW()',[id(),broadcast.id,videoId,state,duration])
        }
      }
      res.status(202).json({received:true})
    }catch(error) { noteCause(error); res.status(503).json({error:'Webhook event could not be processed.'})}
  })
  app.get('/api/streaming/me',admin,async(req,res)=>{try{const db=await getCmsPool();const data=await getList(db,'dashboard',req);res.set('Cache-Control','no-store, private');res.set('Vary','Cookie');res.json(data)}catch(error) { noteCause(error); res.status(error.status||503).json({error:error.status?error.message:'Streaming dashboard is temporarily unavailable.'})}})
  app.get('/api/streaming/credentials/:type',admin,async(req,res)=>{try{const db=await getCmsPool();const credential=await getCredentialForUser(db,req,req.params.type,req.query.broadcastId);res.set('Cache-Control','no-store, private');res.set('Pragma','no-cache');res.set('Vary','Cookie');res.json({credential})}catch(error) { noteCause(error); res.status(error.status||503).json({error:error.status?error.message:'OBS credentials are temporarily unavailable.'})}})
  app.get('/api/admin/streaming/:resource',admin,async(req,res)=>{try{const db=await getCmsPool();res.set('Cache-Control','no-store, private');res.json(await getList(db,req.params.resource,req))}catch(error) { noteCause(error); res.status(error.status||503).json({error:error.status?error.message:'Streaming data is temporarily unavailable.'})}})
  app.post('/api/admin/streaming/:resource',admin,async(req,res)=>{try{const db=await getCmsPool();res.status(201).json(await announceBroadcasts(req,()=>createItem(db,req.params.resource,req)))}catch(error) { noteCause(error); res.status(error.status||503).json({error:error.status?error.message:error.code==='23505'?'That name or identifier is already in use.':'The streaming change could not be saved.'})}})
  app.patch('/api/admin/streaming/:resource/:id',admin,async(req,res)=>{try{const db=await getCmsPool();res.json(await announceBroadcasts(req,()=>patchItem(db,req.params.resource,req.params.id,req)))}catch(error) { noteCause(error); res.status(error.status||503).json({error:error.status?error.message:error.code==='23505'?'That name or identifier is already in use.':'The streaming change could not be saved.'})}})
  app.delete('/api/admin/streaming/:resource/:id',admin,async(req,res)=>{try{const db=await getCmsPool();if(req.params.resource!=='permissions')throw fail('This resource cannot be deleted.',404);await allowed(req,'streaming.permissions.manage');const permissionId=String(req.params.id);if(!permissionId.startsWith('streaming.custom.'))throw fail('Built-in streaming permissions are protected.',403);const before=(await tableRepository(db, 'auth_permissions').find({ select: '*', where: { id: permissionId } }))[0];if(!before)throw fail('Permission not found.',404);const used=(await rows(db,'SELECT 1 FROM streaming_group_type_permissions WHERE permission_id=$1 UNION ALL SELECT 1 FROM auth_group_permissions WHERE permission_id=$1 UNION ALL SELECT 1 FROM streaming_user_permissions WHERE permission_id=$1 LIMIT 1',[permissionId])).length;if(used)throw fail('Remove this permission from all group types, groups, and employees before deleting it.',409);await tableRepository(db, 'auth_permissions').delete({ id: permissionId });await audit(db,req.admin.id,'streaming.permission.deleted','streaming_permission',permissionId,before,null,req.requestId);res.status(204).end()}catch(error) { noteCause(error); res.status(error.status||503).json({error:error.status?error.message:'The permission could not be deleted.'})}})
  app.post('/api/admin/streaming/:resource/:id/:action',admin,async(req,res)=>{try{const db=await getCmsPool();const result=await announceBroadcasts(req,()=>action(db,req.params.resource,req.params.id,req.params.action,req));if(['credentials','config'].includes(req.params.resource)){res.set('Cache-Control','no-store, private');res.set('Pragma','no-cache');res.set('Vary','Cookie')}res.status(201).json(result)}catch(error) { noteCause(error); res.status(error.status||503).json({error:error.status?error.message:'The streaming action could not be completed.'})}})
}
