import { sqlNull, sqlText, tableRepository } from '../database/tableRepository.js'
import { EserviceEngine } from './eserviceEngine.js'
import { effectiveAccessFor, requireAccess } from './authorizationService.js'
import { permissionQueryScope, legacyPolicyFields, eservicePolicyFields, validatedStaffQuery } from './staffQueryScope.js'

export const LEGACY_STAFF_STATUSES = ['submitted','processing','on_hold','needs_information','approved','completed','rejected','cancelled']
export const ESERVICE_STAFF_STATUSES = ['SUBMITTED','RECEIVED','IN_REVIEW','NEEDS_INFORMATION','FOR_ASSESSMENT','AWAITING_PAYMENT','PAID','FOR_APPROVAL','APPROVED','FOR_RELEASE','COMPLETED','REJECTED','CANCELLED']
const like = value => `%${value.replace(/[!%_]/g, character => `!${character}`)}%`

export async function staffLegacyScope(user, permission = 'requests.view', access = null) {
  if (['admin', 'super_admin'].includes(user?.role)) return sqlText`TRUE`
  const scope = await permissionQueryScope(user, permission, legacyPolicyFields, 'a.details',access)
  const unrouted = await permissionQueryScope(user, 'requests.unrouted.view', legacyPolicyFields, 'a.details',access)
  return sqlText`(${scope}) AND (EXISTS(SELECT 1 FROM eservice_department_members m WHERE m.user_id=${user.id} AND m.department_id=a.department_id) OR (a.department_id IS NULL AND (${unrouted})))`
}
export async function staffEserviceScope(user,access = null) {
  if (['admin', 'super_admin'].includes(user?.role)) return sqlText`TRUE`
  const scope = await permissionQueryScope(user, 'requests.department.view', eservicePolicyFields,null,access)
  return sqlText`(${scope}) AND r.submitted_at IS NOT NULL AND r.status<>'DRAFT' AND EXISTS(SELECT 1 FROM eservice_department_members m WHERE m.user_id=${user.id} AND m.department_id=r.department_id)`
}
const legacySubmitted = sqlText`a.submitted_at IS NOT NULL AND a.status<>'draft'`

const legacyCounts = async (engine, user, scope) => (await tableRepository(engine, 'applications').find({
  as: 'a', where: [scope, legacySubmitted],
  select: [
    sqlText`count(*)::integer AS total`,
    sqlText`count(*) FILTER(WHERE a.status IN ('submitted'))::integer AS pending`,
    sqlText`count(*) FILTER(WHERE a.status IN ('processing','on_hold','approved'))::integer AS "inProgress"`,
    sqlText`count(*) FILTER(WHERE a.status='completed')::integer AS completed`,
    sqlText`count(*) FILTER(WHERE a.due_at<now() AND a.status NOT IN ('completed','rejected','cancelled'))::integer AS overdue`,
    sqlText`count(*) FILTER(WHERE a.status='needs_information')::integer AS "awaitingResponse"`,
    sqlText`count(*) FILTER(WHERE a.payment_status IN ('pending','unpaid'))::integer AS "awaitingPayment"`,
    sqlText`count(*) FILTER(WHERE a.assigned_user_id=${user.id})::integer AS assigned`,
    sqlText`count(*) FILTER(WHERE a.assigned_user_id IS NULL AND a.status NOT IN ('completed','rejected','cancelled'))::integer AS unassigned`,
    sqlText`count(*) FILTER(WHERE a.status='needs_information' AND EXISTS(SELECT 1 FROM application_documents d WHERE d.application_id=a.id AND d.verification_status IN ('rejected','replacement_required')))::integer AS "awaitingDocuments"`,
  ],
}))[0]
const eserviceCounts = async (engine, user, scope) => (await tableRepository(engine, 'service_requests').find({
  as: 'r', where: scope,
  select: [
    sqlText`count(*)::integer AS total`,
    sqlText`count(*) FILTER(WHERE r.status IN ('SUBMITTED','RECEIVED','FOR_APPROVAL'))::integer AS pending`,
    sqlText`count(*) FILTER(WHERE r.status IN ('IN_REVIEW','FOR_ASSESSMENT','PAID','APPROVED','FOR_RELEASE'))::integer AS "inProgress"`,
    sqlText`count(*) FILTER(WHERE r.status='COMPLETED')::integer AS completed`,
    sqlText`count(*) FILTER(WHERE r.due_at<now() AND r.status NOT IN ('COMPLETED','REJECTED','CANCELLED'))::integer AS overdue`,
    sqlText`count(*) FILTER(WHERE r.status='NEEDS_INFORMATION')::integer AS "awaitingResponse"`,
    sqlText`count(*) FILTER(WHERE r.status='AWAITING_PAYMENT')::integer AS "awaitingPayment"`,
    sqlText`count(*) FILTER(WHERE r.assigned_user_id=${user.id})::integer AS assigned`,
    sqlText`count(*) FILTER(WHERE r.assigned_user_id IS NULL AND r.status NOT IN ('COMPLETED','REJECTED','CANCELLED'))::integer AS unassigned`,
    sqlText`count(*) FILTER(WHERE r.status='NEEDS_INFORMATION' AND EXISTS(SELECT 1 FROM request_documents d WHERE d.request_id=r.id AND d.status IN ('REJECTED','REPLACEMENT_REQUIRED') AND NOT EXISTS(SELECT 1 FROM request_documents n WHERE n.replaces_id=d.id)))::integer AS "awaitingDocuments"`,
  ],
}))[0]
const applicationJoins = [{ inner: 'portal_users', as: 'u', on: sqlText`u.id=a.user_id` }, { left: 'departments', as: 'd', on: sqlText`d.id=a.department_id` }]
const applicationColumns = ['id','reference_number','service_name','status','submitted_at','last_updated','department_id','assigned_user_id',sqlText`u.name AS resident_name`,sqlText`d.name AS department_name`]

const sumCounts = sources => Object.fromEntries(Object.keys(sources.legacy).map(key => [key, Number(sources.legacy[key]) + Number(sources.eservices[key])]))

// The totals of both request systems, for the records this account may see.
export async function staffRequestCounts(user, engine = new EserviceEngine()) {
  const access = ['admin', 'super_admin'].includes(user?.role) ? null : await effectiveAccessFor(user)
  const [legacy, eservice] = await Promise.all([staffLegacyScope(user, 'requests.view', access), staffEserviceScope(user, access)])
  const [oldCounts, newCounts] = await Promise.all([
    legacyCounts(engine, user, legacy),
    eserviceCounts(engine, user, eservice),
  ])
  return sumCounts({ legacy: oldCounts, eservices: newCounts })
}

export async function staffDashboard(user, engine = new EserviceEngine()) {
  await requireAccess(user, 'staff.dashboard.view')
  const access=await effectiveAccessFor(user)
  const [legacy, eservice] = await Promise.all([staffLegacyScope(user,'requests.view',access),staffEserviceScope(user,access)])
  const [oldCounts, newCounts, recentLegacy, recentEservice] = await Promise.all([
    legacyCounts(engine,user,legacy),
    eserviceCounts(engine,user,eservice),
    tableRepository(engine, 'applications').find({ as: 'a', select: applicationColumns, join: applicationJoins, where: [legacy, legacySubmitted], order: { last_updated: 'DESC', id: 'DESC' }, take: 8 }),
    tableRepository(engine, 'service_requests').find({
      as: 'r', select: ['id','request_number','status','submitted_at','updated_at','department_id','assigned_user_id',sqlText`s.name AS service_name`,sqlText`u.name AS applicant_name`,sqlText`d.name AS department_name`],
      join: [{ inner: 'services', as: 's', on: sqlText`s.id=r.service_id` }, { inner: 'portal_users', as: 'u', on: sqlText`u.id=r.applicant_user_id` }, { inner: 'departments', as: 'd', on: sqlText`d.id=r.department_id` }],
      where: eservice, order: { updated_at: 'DESC', id: 'DESC' }, take: 8,
    }),
  ])
  const sources = { legacy: oldCounts, eservices: newCounts }
  const counts = sumCounts(sources)
  const names = await engine.staffIdentities([...recentLegacy,...recentEservice].map(row => row.assigned_user_id))
  const applications = recentLegacy.map(row => ({ ...row, assigned_user_name:names.get(row.assigned_user_id) || null }))
  const recent = [...applications.map(row=>({...row,source:'legacy',reference:row.reference_number,applicant_name:row.resident_name,updated_at:row.last_updated})),...recentEservice.map(row=>({...row,source:'eservice',reference:row.request_number,assigned_user_name:names.get(row.assigned_user_id) || null}))].sort((a,b)=>new Date(b.updated_at)-new Date(a.updated_at)).slice(0,8)
  return { counts,sources,applications,recent,scope:'Requests in your assigned departments and explicitly delegated support scope',generated_at:new Date().toISOString() }
}

export async function staffApplicationList(user, query, engine = new EserviceEngine()) {
  await requireAccess(user,'requests.view')
  const filters = validatedStaffQuery(query,LEGACY_STAFF_STATUSES), scope = await staffLegacyScope(user)
  const where = [scope, legacySubmitted]
  for (const [key,column] of [['status','status'],['service','service_name'],['department_id','department_id']]) if (filters[key]) where.push({ [column]: filters[key] })
  if (filters.assigned === 'me') where.push({ assigned_user_id: user.id })
  if (filters.assigned === 'unassigned') where.push({ assigned_user_id: sqlNull })
  if (filters.search) { const match=like(filters.search); where.push(sqlText`(a.reference_number ILIKE ${match} ESCAPE '!' OR u.name ILIKE ${match} ESCAPE '!' OR a.service_name ILIKE ${match} ESCAPE '!')`) }
  if (filters.from) where.push(sqlText`a.submitted_at>=${filters.from}::date::timestamp AT TIME ZONE 'Asia/Manila'`)
  if (filters.to) where.push(sqlText`a.submitted_at<(${filters.to}::date+1)::timestamp AT TIME ZONE 'Asia/Manila'`)
  const sorts={submitted_desc:sqlText`a.submitted_at DESC,a.id`,submitted_asc:sqlText`a.submitted_at ASC,a.id`,updated_desc:sqlText`a.last_updated DESC,a.id`,updated_asc:sqlText`a.last_updated ASC,a.id`,priority:sqlText`CASE WHEN a.due_at<now() THEN 0 WHEN a.status='needs_information' THEN 1 WHEN a.status='submitted' THEN 2 ELSE 3 END,a.submitted_at ASC,a.id`}
  const applications = tableRepository(engine, 'applications'), source = { as: 'a', join: applicationJoins }
  const [count,items,options] = await Promise.all([
    applications.findOne({ ...source, select: [sqlText`count(*)::integer AS total`], where }),
    applications.find({ ...source, select: [...applicationColumns,'version'], where, order: sorts[filters.sort], take: filters.limit, skip: (filters.page-1)*filters.limit }),
    applications.find({ ...source, select: ['service_name','department_id',sqlText`d.name AS department_name`], distinct: true, where: [scope, legacySubmitted], order: { service_name: 'ASC' } }),
  ])
  const names=await engine.staffIdentities(items.map(row=>row.assigned_user_id))
  return {items:items.map(row=>({...row,assigned_user_name:names.get(row.assigned_user_id)||null})),total:count.total,page:filters.page,limit:filters.limit,options}
}

export async function requireLegacyDepartment(user, application) {
  if (['admin', 'super_admin'].includes(user?.role)) return
  if (application.department_id) {
    const engine = new EserviceEngine()
    if (!(await tableRepository(engine, 'eservice_department_members').find({ select: [sqlText`1`], where: { user_id: user.id, department_id: application.department_id } })).length) throw Object.assign(new Error('This request belongs to another department.'),{status:403})
  } else await requireAccess(user,'requests.unrouted.view',application)
}
