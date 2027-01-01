import { sqlNow, tableRepository } from '../database/tableRepository.js'
import { noteCause } from './diagnostics.js'
import crypto from 'node:crypto'
import { getCmsPool } from './database.js'
import { actionThrottle } from './authSecurity.js'
import { audit, ensureAuthorizationData, hasAccess, requireAccess } from './authorizationService.js'

const categories = new Set(['bug', 'qa', 'improvement'])
const priorities = new Set(['low', 'normal', 'high', 'critical'])
const testResults = new Set(['pass', 'fail', 'blocked', 'not_applicable'])
const statuses = new Set(['new', 'under_review', 'planned', 'in_progress', 'resolved', 'declined'])
const text = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : ''
const safeError = error => [400, 401, 403, 404, 422, 429].includes(Number(error?.status)) ? error.message : 'Developer feedback is temporarily unavailable.'

export function installDeveloperFeedbackRoutes(app, admin) {
  app.use('/api/admin/developer-feedback', admin)

  app.get('/api/admin/developer-feedback', async (req, res) => {
    try {
      await requireAccess(req.admin, 'developer.feedback.submit')
      const canManage = await hasAccess(req.admin, 'developer.feedback.manage')
      const pool = await getCmsPool()
      const rows = await tableRepository(pool, 'developer_feedback').find({
        select: ['id', 'submitter_id', 'submitter_name', 'submitter_email', 'category', 'title', 'area', 'priority', 'description', 'steps', 'expected_result', 'actual_result', 'environment', 'test_result', 'status', 'reviewer_note', 'reviewed_by', 'created_at', 'updated_at'],
        where: canManage ? {} : { submitter_id: req.admin.id }, order: { created_at: 'DESC' }, take: 100,
      })
      return res.set('Cache-Control', 'no-store, private').json({ items: rows, canManage })
    } catch (error) { noteCause(error); return res.status(error.status || 503).json({ error: safeError(error) }) }
  })

  app.post('/api/admin/developer-feedback', async (req, res) => {
    try {
      await requireAccess(req.admin, 'developer.feedback.submit')
      const throttle = await actionThrottle('developer-feedback-submit', req.admin.id, 15, 60 * 60 * 1000)
      if (!throttle.allowed) { res.set('Retry-After', String(throttle.retryAfter)); return res.status(429).json({ error: 'Please wait before submitting another report.' }) }
      const body = req.body || {}
      const category = text(body.category, 30)
      const title = text(body.title, 180)
      const area = text(body.area, 120)
      const priority = text(body.priority, 20)
      const description = text(body.description, 8000)
      const steps = text(body.steps, 6000)
      const expectedResult = text(body.expectedResult, 4000)
      const actualResult = text(body.actualResult, 4000)
      const environment = text(body.environment, 1000)
      const testResult = text(body.testResult, 30)
      if (!categories.has(category) || !priorities.has(priority) || !testResults.has(testResult)
        || title.length < 4 || !area || description.length < 12) {
        return res.status(422).json({ error: 'Complete the required fields with valid details.' })
      }
      const id = crypto.randomUUID()
      const pool = await getCmsPool()
      await tableRepository(pool, 'developer_feedback').insert({ id, submitter_id: req.admin.id, submitter_name: text(req.admin.name, 160) || 'Team member', submitter_email: text(req.admin.email, 254), category, title, area, priority, description, steps, expected_result: expectedResult, actual_result: actualResult, environment, test_result: testResult })
      return res.status(201).json({ id, message: 'Feedback submitted.' })
    } catch (error) { noteCause(error); return res.status(error.status || 503).json({ error: safeError(error) }) }
  })

  app.patch('/api/admin/developer-feedback/:id', async (req, res) => {
    try {
      await requireAccess(req.admin, 'developer.feedback.manage')
      const status = text(req.body?.status, 30)
      const reviewerNote = text(req.body?.reviewerNote, 2000)
      if (!statuses.has(status)) return res.status(422).json({ error: 'Choose a valid triage status.' })
      const pool = await getCmsPool()
      const [previous] = await tableRepository(pool, 'developer_feedback').find({ select: ['status', 'reviewer_note'], where: { id: req.params.id } })
      if (!previous) return res.status(404).json({ error: 'Feedback item not found.' })
      await tableRepository(pool, 'developer_feedback').update({ id: req.params.id }, { status, reviewer_note: reviewerNote, reviewed_by: req.admin.id, updated_at: sqlNow })
      const db = await ensureAuthorizationData()
      await audit(db, req.admin.id, 'DEVELOPER_FEEDBACK_TRIAGED', 'developer_feedback', req.params.id, previous, { status, reviewer_note: reviewerNote })
      return res.json({ id: req.params.id, status, reviewerNote })
    } catch (error) { noteCause(error); return res.status(error.status || 503).json({ error: safeError(error) }) }
  })
}
