import { sqlNow, sqlText, tableRepository } from '../database/tableRepository.js'
import { hasAccess } from './authorizationService.js'
import { getCmsPool, getPortalPool } from './database.js'
import { noteCause } from './diagnostics.js'
import { logger } from './logger.js'
import { staffRequestCounts } from './staffOperations.js'

const DAY = 86_400_000
const one = async (pool, table, select, where) => (await tableRepository(pool, table).find({ select, ...(where ? { where } : {}) }))[0] || {}
const manilaDay = date => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(date)

// Each part of the dashboard names the permission it needs. A part that the
// account may not see is never read, so it cannot appear in the response.
const sections = {
  content: {
    permission: 'content.news.manage',
    async load({ cms, today }) {
      const news = tableRepository(await cms(), 'news')
      const [counts] = await news.find({ select: [
        sqlText`COUNT(*) FILTER (WHERE status='published')::int AS published`, sqlText`COUNT(*) FILTER (WHERE status='draft')::int AS drafts`,
        sqlText`COUNT(*) FILTER (WHERE status='draft' AND updated_at<${new Date(today.getTime() - 14 * DAY)})::int AS "oldDrafts"`,
      ] })
      const months = await news.find({
        select: [sqlText`to_char(published_at AT TIME ZONE 'Asia/Manila','YYYY-MM') AS month`, sqlText`content_type AS type`, sqlText`COUNT(*)::int AS count`],
        where: [{ status: 'published' }, sqlText`published_at<=CURRENT_TIMESTAMP AND published_at>=${new Date(today.getTime() - 190 * DAY)}`],
        group: sqlText`to_char(published_at AT TIME ZONE 'Asia/Manila','YYYY-MM'),content_type`, order: sqlText`to_char(published_at AT TIME ZONE 'Asia/Manila','YYYY-MM') ASC`,
      })
      const types = await news.find({ select: [sqlText`content_type AS type`, sqlText`COUNT(*)::int AS count`], where: { status: 'published' }, group: sqlText`content_type` })
      const recent = await news.find({ select: ['id', 'slug', 'title', 'content_type', 'status', 'is_important', 'published_at', 'updated_at'], order: { updated_at: 'DESC', id: 'ASC' }, take: 6 })
      const events = await news.find({
        select: ['id', 'slug', 'title', 'event_start_at', 'event_end_at', 'event_location'],
        where: [{ status: 'published' }, sqlText`content_type IN ('event','meeting') AND COALESCE(event_end_at,event_start_at)>=CURRENT_TIMESTAMP`],
        order: { event_start_at: 'ASC', id: 'ASC' }, take: 6,
      })
      return { ...counts, months, types, recent, events }
    },
  },
  categories: {
    permission: 'content.categories.manage',
    load: async ({ cms }) => one(await cms(), 'categories', [sqlText`COUNT(*)::int AS total`]),
  },
  requests: {
    permission: 'requests.view',
    load: ({ user }) => staffRequestCounts(user),
  },
  calendar: {
    permission: 'calendar.view',
    async load({ cms, today }) {
      const records = tableRepository(await cms(), 'municipal_calendar_records')
      const [counts] = await records.find({ select: [sqlText`COUNT(*) FILTER (WHERE verification_status='review_required' AND publication_status<>'archived')::int AS review`] })
      const from = manilaDay(today), until = manilaDay(new Date(today.getTime() + 60 * DAY))
      const upcoming = await records.find({
        select: ['id', 'title', 'classification', 'location', sqlText`to_char(start_date,'YYYY-MM-DD') AS start`, sqlText`to_char(end_date,'YYYY-MM-DD') AS end`],
        where: [{ publication_status: 'published' }, sqlText`COALESCE(end_date,start_date)>=${from}::date AND start_date<=${until}::date`],
        order: { start_date: 'ASC', id: 'ASC' }, take: 6,
      })
      return { ...counts, upcoming }
    },
  },
  privacy: {
    permission: 'privacy.manage',
    load: async ({ portal }) => one(await portal(), 'privacy_requests', [sqlText`COUNT(*) FILTER (WHERE status NOT IN ('completed','partially_completed','rejected_unable_to_delete','cancelled'))::int AS open`]),
  },
  issues: {
    permission: 'system.errors.view',
    async load({ cms }) {
      const errors = tableRepository(await cms(), 'system_error_groups')
      const [counts] = await errors.find({ select: [sqlText`COUNT(*) FILTER (WHERE state='open')::int AS open`, sqlText`COUNT(*) FILTER (WHERE state='open' AND last_seen>=CURRENT_TIMESTAMP-INTERVAL '24 hours')::int AS "lastDay"`] })
      const recent = await errors.find({ select: ['reference_id', 'service', 'route', 'status', 'occurrence_count', 'last_seen'], where: { state: 'open' }, order: { last_seen: 'DESC' }, take: 5 })
      return { ...counts, recent }
    },
  },
  emergency: {
    permission: 'emergency.agencies.read',
    async load({ cms }) {
      const pool = await cms()
      return {
        ...await one(pool, 'emergency_agency_contacts', [sqlText`COUNT(*) FILTER (WHERE verification_status IN ('pending','review_required'))::int AS unverified`], { active: true }),
        ...await one(pool, 'emergency_banners', [sqlText`COUNT(*)::int AS banners`], [{ active: true }, sqlText`(starts_at IS NULL OR starts_at<=CURRENT_TIMESTAMP) AND (ends_at IS NULL OR ends_at>CURRENT_TIMESTAMP)`]),
      }
    },
  },
  feedback: {
    permission: 'developer.feedback.manage',
    load: async ({ cms }) => one(await cms(), 'developer_feedback', [sqlText`COUNT(*) FILTER (WHERE status='new')::int AS new`]),
  },
  municipalData: {
    permission: 'municipal_data.view',
    async load({ cms }) {
      const pool = await cms()
      return {
        ...await one(pool, 'geo_data_conflicts', [sqlText`COUNT(*)::int AS conflicts`], { status: 'open' }),
        ...await one(pool, 'geo_community_submissions', [sqlText`COUNT(*) FILTER (WHERE status IN ('submitted','pending_review','under_review'))::int AS contributions`]),
      }
    },
  },
  newsletter: {
    permission: 'newsletter.manage',
    async load({ portal }) {
      const pool = await portal()
      return {
        ...await one(pool, 'newsletter_subscriptions', [
          sqlText`COUNT(*) FILTER (WHERE status='active' AND confirmed_at IS NOT NULL AND unsubscribed_at IS NULL AND suppressed_at IS NULL)::int AS active`,
          sqlText`COUNT(*) FILTER (WHERE status='active' AND confirmed_at>=CURRENT_TIMESTAMP-INTERVAL '30 days' AND unsubscribed_at IS NULL AND suppressed_at IS NULL)::int AS recent`,
        ]),
        ...await one(pool, 'newsletter_deliveries', [sqlText`COUNT(*) FILTER (WHERE status='failed')::int AS failed`]),
      }
    },
  },
  people: {
    permission: 'users.view',
    async load({ cms, portal }) {
      return {
        ...await one(await portal(), 'portal_users', [sqlText`COUNT(*)::int AS residents`, sqlText`COUNT(*) FILTER (WHERE created_at>=CURRENT_TIMESTAMP-INTERVAL '30 days')::int AS "newResidents"`], { role: 'resident' }),
        ...await one(await cms(), 'users', [sqlText`COUNT(*) FILTER (WHERE role NOT IN ('disabled','qa_tester'))::int AS staff`]),
      }
    },
  },
  activity: {
    permission: 'users.view',
    async load({ cms }) {
      return { items: await tableRepository(await cms(), 'auth_audit_logs').find({
        as: 'a',
        select: [sqlText`a.id`, sqlText`a.action`, sqlText`a.created_at`, sqlText`COALESCE(actor.name,'System') AS actor`, sqlText`COALESCE(target.name,g.name,policy.name,a.target_type) AS target`],
        join: [
          { left: 'users', as: 'actor', on: sqlText`actor.id=a.actor_id` }, { left: 'users', as: 'target', on: sqlText`target.id=a.target_id` },
          { left: 'auth_groups', as: 'g', on: sqlText`g.id=a.target_id` }, { left: 'auth_policies', as: 'policy', on: sqlText`policy.id=a.target_id` },
        ],
        order: sqlText`a.created_at DESC`, take: 6,
      }) }
    },
  },
  ai: {
    permission: 'ai.usage.view',
    async load({ cms, today }) {
      const usage = tableRepository(await cms(), 'ai_usage_events')
      const first = manilaDay(new Date(today.getTime() - 13 * DAY))
      const days = await usage.find({
        select: [sqlText`to_char(created_at AT TIME ZONE 'Asia/Manila','YYYY-MM-DD') AS day`, sqlText`COUNT(*)::int AS requests`, sqlText`COUNT(*) FILTER (WHERE status='failed')::int AS failed`, sqlText`COALESCE(SUM(estimated_cost_usd),0)::float AS cost`],
        where: sqlText`created_at>=(${first}::date::timestamp AT TIME ZONE 'Asia/Manila')`,
        group: sqlText`to_char(created_at AT TIME ZONE 'Asia/Manila','YYYY-MM-DD')`, order: sqlText`to_char(created_at AT TIME ZONE 'Asia/Manila','YYYY-MM-DD') ASC`,
      })
      return { from: first, days }
    },
  },
}

// Every part is read on its own: one that fails is marked unavailable and the
// rest still show. Three at a time leaves database connections for other work.
export async function loadDashboardSections(user, { access = hasAccess, cms = getCmsPool, portal = getPortalPool, today = new Date(), parts = sections } = {}) {
  const result = {}
  const allowed = []
  for (const [name, section] of Object.entries(parts)) if (await access(user, section.permission)) allowed.push([name, section])
  const queue = allowed.values()
  const worker = async () => {
    for (const [name, section] of queue) {
      try { result[name] = await section.load({ user, cms, portal, today }) }
      catch (error) {
        logger.warn('admin_dashboard_section_failed', { section: name, error: error?.code || error?.name })
        result[name] = { unavailable: true }
      }
    }
  }
  await Promise.all([worker(), worker(), worker()])
  return result
}

const widgetId = /^[a-z][a-z-]{1,39}$/
const sizes = new Set(['small', 'medium', 'large'])
const plainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const uniqueIds = (list, max) => Array.isArray(list) && list.length <= max && list.every(item => typeof item === 'string' && widgetId.test(item)) && new Set(list).size === list.length

// Keeps only known fields. Returns null when the arrangement is not valid.
export function readLayout(value) {
  if (!plainObject(value) || !Array.isArray(value.widgets) || value.widgets.length > 40) return null
  if (!uniqueIds(value.widgets.map(item => item?.id), 40) || value.widgets.some(item => !sizes.has(item.size) || typeof item.visible !== 'boolean')) return null
  if (value.shortcuts !== null && value.shortcuts !== undefined && !uniqueIds(value.shortcuts, 12)) return null
  return { widgets: value.widgets.map(({ id, size, visible }) => ({ id, size, visible })), shortcuts: value.shortcuts ?? null }
}

// The table comes with migration 080. Until it is applied, the browser keeps the arrangement.
const notInstalled = error => error?.code === '42P01'
async function savedLayout(userId) {
  try {
    const row = await tableRepository(await getCmsPool(), 'admin_dashboard_layouts').findOne({ select: ['layout'], where: { user_id: userId } })
    return { layout: row ? readLayout(typeof row.layout === 'string' ? JSON.parse(row.layout) : row.layout) : null, accountStorage: true }
  } catch (error) {
    if (!notInstalled(error)) logger.warn('admin_dashboard_layout_failed', { error: error?.code || error?.name })
    return { layout: null, accountStorage: false }
  }
}

export function registerAdminDashboardRoutes(app, { admin, permission }) {
  const guard = [admin, permission('admin.dashboard.view')]

  app.get('/api/admin/dashboard', ...guard, async (req, res) => {
    try {
      const [saved, data] = await Promise.all([
        req.admin.role === 'qa_tester' ? { layout: null, accountStorage: false } : savedLayout(req.admin.id),
        loadDashboardSections(req.admin),
      ])
      res.json({ generatedAt: new Date().toISOString(), sections: data, ...saved })
    } catch (error) { noteCause(error); res.status(503).json({ error: 'The dashboard could not be loaded. Try again.' }) }
  })

  app.put('/api/admin/dashboard/layout', ...guard, async (req, res) => {
    const layout = req.body?.layout === null ? null : readLayout(req.body?.layout)
    if (!layout && req.body?.layout !== null) return res.status(422).json({ error: 'This dashboard arrangement is not valid.' })
    try {
      const layouts = tableRepository(await getCmsPool(), 'admin_dashboard_layouts')
      if (layout) await layouts.insert({ user_id: req.admin.id, layout: JSON.stringify(layout), updated_at: sqlNow }, { conflict: ['user_id'], overwrite: ['layout', 'updated_at'] })
      else await layouts.delete({ user_id: req.admin.id })
      res.json({ saved: true, layout })
    } catch (error) {
      if (notInstalled(error)) return res.status(409).json({ code: 'DASHBOARD_STORAGE_NOT_READY', error: 'Your account cannot store the dashboard yet.' })
      noteCause(error)
      res.status(503).json({ error: 'Your dashboard could not be saved. Try again.' })
    }
  })
}
