import express from 'express'
import { randomUUID } from 'node:crypto'
import { createAuthenticateRequest } from './authenticateRequest.js'
import { createSharedRateLimiter } from './rateLimit.js'
import { validateApplicationInput, validateDepartmentInput } from './adminInputValidation.js'

const verificationFields = new Set(['identityVerificationLevel', 'residencyVerificationStatus'])

export function createGetafePassApp({ config, pool, redis, verifyAccessToken, residentRepository, logger = console }) {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', config.trustedProxyHops)
  app.use((req, res, next) => {
    req.requestId = randomUUID()
    res.set({
      'X-Request-ID': req.requestId,
      'Cache-Control': 'no-store, private',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Vary': 'Origin',
    })
    if (!config.local) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
    const started = Date.now()
    res.once('finish', () => logger.info(JSON.stringify({ event: 'getafe_pass_request', request_id: req.requestId, method: req.method, path: req.path, status: res.statusCode, duration_ms: Date.now() - started })))
    next()
  })
  app.use((req, res, next) => {
    const origin = req.get('origin')
    if (origin && !config.origins.includes(origin)) return res.status(403).json({ code: 'ORIGIN_NOT_ALLOWED', error: 'This application origin is not allowed.' })
    if (origin) res.set('Access-Control-Allow-Origin', origin)
    if (req.method === 'OPTIONS') {
      res.set({ 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS, POST, PATCH', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Processing-Purpose, If-Match', 'Access-Control-Expose-Headers': 'ETag, X-Request-ID', 'Access-Control-Max-Age': '600' })
      return res.status(204).end()
    }
    return next()
  })
  app.get('/health/live', (_req, res) => res.json({ status: 'live' }))
  app.get('/health/ready', async (_req, res) => {
    try {
      await Promise.all([pool.query('SELECT 1'), redis.ping()])
      return res.json({ status: 'ready' })
    } catch {
      return res.status(503).json({ status: 'unavailable' })
    }
  })

  const limit = createSharedRateLimiter({ redis })
  const authenticate = createAuthenticateRequest({ verifyAccessToken })
  app.locals.residentRepository = residentRepository
  app.use('/api/v1', (req, res, next) => {
    const allowedPost = req.method === 'POST' && ['/residents/registration', '/residents/me/contact-verification', '/consents/revoke', '/admin/departments', '/admin/applications'].includes(req.path)
    const allowedPatch = req.method === 'PATCH' && req.path === '/residents/me'
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !allowedPost && !allowedPatch) return res.status(405).set('Allow', 'GET, HEAD, OPTIONS, POST, PATCH').json({ code: 'METHOD_NOT_ALLOWED', error: 'This API does not accept that operation.' })
    return limit(req, res, next)
  }, authenticate)
  app.post('/api/v1/residents/registration', express.json({ limit: '8kb', strict: true, type: 'application/json' }), async (req, res) => {
    const body = req.body
    if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).json({ code: 'INVALID_REGISTRATION', error: 'Provide a valid registration profile.', requestId: req.requestId })
    const allowed = new Set(['firstName', 'middleName', 'lastName', 'suffix', 'preferredName', 'email', 'mobile'])
    if (Object.keys(body).some(key => !allowed.has(key))) return res.status(400).json({ code: 'INVALID_REGISTRATION', error: 'The registration includes unsupported fields.', requestId: req.requestId })
    const normalized = {}
    for (const field of ['firstName', 'middleName', 'lastName', 'suffix', 'preferredName', 'email', 'mobile']) {
      if (body[field] === undefined || body[field] === null || body[field] === '') continue
      if (typeof body[field] !== 'string' || body[field].trim().length > ({ firstName: 100, middleName: 100, lastName: 100, suffix: 24, preferredName: 100, email: 254, mobile: 32 }[field])) {
        return res.status(400).json({ code: 'INVALID_REGISTRATION', error: 'One or more profile fields are invalid.', requestId: req.requestId })
      }
      normalized[field] = body[field].trim()
    }
    if (!normalized.firstName || !normalized.lastName || (normalized.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized.email))) {
      return res.status(400).json({ code: 'INVALID_REGISTRATION', error: 'Provide a first name, last name, and valid email when supplied.', requestId: req.requestId })
    }
    if ((req.identity.verifiedEmail && normalized.email && normalized.email.toLowerCase() !== req.identity.verifiedEmail)
      || (req.identity.verifiedMobile && normalized.mobile && normalized.mobile.replace(/[\s()-]/g, '') !== req.identity.verifiedMobile.replace(/[\s()-]/g, ''))) {
      return res.status(400).json({ code: 'VERIFIED_CONTACT_MISMATCH', error: 'A verified sign-in contact cannot be replaced during registration.', requestId: req.requestId })
    }
    try {
      const result = await req.app.locals.residentRepository.registerSelf({ ...req.identity, requestId: req.requestId }, normalized)
      return res.status(result.status).json({ ...result.body, requestId: req.requestId })
    } catch (error) {
      logger.error(JSON.stringify({ event: 'getafe_pass_registration_failed', request_id: req.requestId, code: error?.code || 'unknown' }))
      return res.status(503).json({ code: 'SERVICE_UNAVAILABLE', error: 'Registration is temporarily unavailable.', requestId: req.requestId })
    }
  })
  app.get('/api/v1/residents/me', async (req, res) => {
    try {
      const result = await req.app.locals.residentRepository.getSelf({ ...req.identity, requestId: req.requestId }, req.get('x-processing-purpose'))
      if (result.profileVersion) res.set('ETag', `"${result.profileVersion}"`)
      return res.status(result.status).json({ ...result.body, requestId: req.requestId })
    } catch (error) {
      logger.error(JSON.stringify({ event: 'getafe_pass_registry_read_failed', request_id: req.requestId, code: error?.code || 'unknown' }))
      return res.status(503).json({ code: 'SERVICE_UNAVAILABLE', error: 'The resident registry is temporarily unavailable.', requestId: req.requestId })
    }
  })
  app.patch('/api/v1/residents/me', express.json({ limit: '4kb', strict: true, type: 'application/json' }), async (req, res) => {
    const body = req.body
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1
      || !Object.hasOwn(body, 'preferredName')
      || (body.preferredName !== null && (typeof body.preferredName !== 'string' || body.preferredName.trim().length > 100
        || /[\u0000-\u001f\u007f]/.test(body.preferredName)))) {
      return res.status(400).json({ code: 'INVALID_PROFILE_CORRECTION', error: 'Only a valid preferred name correction is currently supported.', requestId: req.requestId })
    }
    const ifMatch = req.get('if-match')
    if (!ifMatch) return res.status(428).json({ code: 'PROFILE_VERSION_REQUIRED', error: 'Reload your profile and provide its ETag in If-Match.', requestId: req.requestId })
    if (!/^"[1-9][0-9]*"$/.test(ifMatch) || !Number.isSafeInteger(Number(ifMatch.slice(1, -1)))) {
      return res.status(400).json({ code: 'INVALID_PROFILE_VERSION', error: 'Provide the profile ETag returned by the profile read.', requestId: req.requestId })
    }
    try {
      const preferredName = typeof body.preferredName === 'string' ? (body.preferredName.trim() || null) : null
      const result = await req.app.locals.residentRepository.updatePreferredName(
        { ...req.identity, requestId: req.requestId }, preferredName, Number(ifMatch.slice(1, -1)))
      if (result.profileVersion) res.set('ETag', `"${result.profileVersion}"`)
      return res.status(result.status).json({ ...result.body, requestId: req.requestId })
    } catch (error) {
      logger.error(JSON.stringify({ event: 'getafe_pass_profile_correction_failed', request_id: req.requestId, code: error?.code || 'unknown' }))
      return res.status(503).json({ code: 'SERVICE_UNAVAILABLE', error: 'The profile correction could not be saved.', requestId: req.requestId })
    }
  })
  app.post('/api/v1/residents/me/contact-verification', express.json({ limit: '1kb', strict: true, type: 'application/json' }), async (req, res) => {
    const hasBody = Number(req.get('content-length') || 0) > 0 || Boolean(req.get('transfer-encoding'))
    if (hasBody && !/^application\/json(?:\s*;|$)/i.test(req.get('content-type') || '')) {
      return res.status(415).json({ code: 'UNSUPPORTED_MEDIA_TYPE', error: 'Use an empty JSON object or omit the request body.', requestId: req.requestId })
    }
    if (req.body !== undefined && (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).length > 0)) {
      return res.status(400).json({ code: 'CONTACT_VALUES_NOT_ACCEPTED', error: 'Contact values must come from a verified identity-provider claim.', requestId: req.requestId })
    }
    const ifMatch = req.get('if-match')
    if (!ifMatch) return res.status(428).json({ code: 'PROFILE_VERSION_REQUIRED', error: 'Reload your profile and provide its ETag in If-Match.', requestId: req.requestId })
    if (!/^"[1-9][0-9]*"$/.test(ifMatch) || !Number.isSafeInteger(Number(ifMatch.slice(1, -1)))) {
      return res.status(400).json({ code: 'INVALID_PROFILE_VERSION', error: 'Provide the profile ETag returned by the profile read.', requestId: req.requestId })
    }
    try {
      const result = await req.app.locals.residentRepository.syncVerifiedContacts(
        { ...req.identity, requestId: req.requestId }, Number(ifMatch.slice(1, -1)))
      if (result.profileVersion) res.set('ETag', `"${result.profileVersion}"`)
      return res.status(result.status).json({ ...result.body, requestId: req.requestId })
    } catch (error) {
      logger.error(JSON.stringify({ event: 'getafe_pass_contact_sync_failed', request_id: req.requestId, code: error?.code || 'unknown' }))
      return res.status(503).json({ code: 'SERVICE_UNAVAILABLE', error: 'Verified contact synchronization could not be completed.', requestId: req.requestId })
    }
  })
  app.get('/api/v1/residents/me/verification', async (req, res) => {
    try {
      const result = await req.app.locals.residentRepository.getSelf({ ...req.identity, requestId: req.requestId }, req.get('x-processing-purpose'), { routeFields: verificationFields })
      return res.status(result.status).json({ ...result.body, requestId: req.requestId })
    } catch (error) {
      logger.error(JSON.stringify({ event: 'getafe_pass_registry_read_failed', request_id: req.requestId, code: error?.code || 'unknown' }))
      return res.status(503).json({ code: 'SERVICE_UNAVAILABLE', error: 'The resident registry is temporarily unavailable.', requestId: req.requestId })
    }
  })
  app.get('/api/v1/applications', async (req, res) => {
    try {
      const result = await req.app.locals.residentRepository.listMyApplications({ ...req.identity, requestId: req.requestId })
      return res.status(result.status).json({ ...result.body, requestId: req.requestId })
    } catch (error) {
      logger.error(JSON.stringify({ event: 'getafe_pass_applications_read_failed', request_id: req.requestId, code: error?.code || 'unknown' }))
      return res.status(503).json({ code: 'SERVICE_UNAVAILABLE', error: 'Connected applications are temporarily unavailable.', requestId: req.requestId })
    }
  })
  app.get('/api/v1/consents', async (req, res) => {
    try {
      const result = await req.app.locals.residentRepository.listMyGrants({ ...req.identity, requestId: req.requestId })
      return res.status(result.status).json({ ...result.body, requestId: req.requestId })
    } catch (error) {
      logger.error(JSON.stringify({ event: 'getafe_pass_consents_read_failed', request_id: req.requestId, code: error?.code || 'unknown' }))
      return res.status(503).json({ code: 'SERVICE_UNAVAILABLE', error: 'Resident permissions are temporarily unavailable.', requestId: req.requestId })
    }
  })
  app.post('/api/v1/consents/revoke', express.json({ limit: '8kb', strict: true, type: 'application/json' }), async (req, res) => {
    const body = req.body
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1
      || Object.keys(body)[0] !== 'grantId' || typeof body.grantId !== 'string'
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.grantId)) {
      return res.status(400).json({ code: 'INVALID_GRANT_ID', error: 'Provide one valid grant identifier.', requestId: req.requestId })
    }
    try {
      const result = await req.app.locals.residentRepository.revokeMyGrant({ ...req.identity, requestId: req.requestId }, body.grantId)
      if (result.status === 204) return res.status(204).end()
      return res.status(result.status).json({ ...result.body, requestId: req.requestId })
    } catch (error) {
      logger.error(JSON.stringify({ event: 'getafe_pass_consent_revoke_failed', request_id: req.requestId, code: error?.code || 'unknown' }))
      return res.status(503).json({ code: 'SERVICE_UNAVAILABLE', error: 'The resident permission could not be updated.', requestId: req.requestId })
    }
  })
  app.get('/api/v1/admin/departments', async (req, res) => {
    try {
      const result = await req.app.locals.residentRepository.listDepartments({ ...req.identity, requestId: req.requestId })
      return res.status(result.status).json({ ...result.body, requestId: req.requestId })
    } catch (error) {
      logger.error(JSON.stringify({ event: 'getafe_pass_admin_departments_failed', request_id: req.requestId, code: error?.code || 'unknown' }))
      return res.status(503).json({ code: 'SERVICE_UNAVAILABLE', error: 'Department administration is temporarily unavailable.', requestId: req.requestId })
    }
  })
  app.post('/api/v1/admin/departments', express.json({ limit: '8kb', strict: true, type: 'application/json' }), async (req, res) => {
    const input = validateDepartmentInput(req.body)
    if (!input) return res.status(400).json({ code: 'INVALID_DEPARTMENT', error: 'Provide a valid department code and name.', requestId: req.requestId })
    try {
      const result = await req.app.locals.residentRepository.createDepartment({ ...req.identity, requestId: req.requestId }, input)
      return res.status(result.status).json({ ...result.body, requestId: req.requestId })
    } catch (error) {
      logger.error(JSON.stringify({ event: 'getafe_pass_admin_department_create_failed', request_id: req.requestId, code: error?.code || 'unknown' }))
      return res.status(503).json({ code: 'SERVICE_UNAVAILABLE', error: 'The department draft could not be saved.', requestId: req.requestId })
    }
  })
  app.get('/api/v1/admin/applications', async (req, res) => {
    try {
      const result = await req.app.locals.residentRepository.listApplications({ ...req.identity, requestId: req.requestId })
      return res.status(result.status).json({ ...result.body, requestId: req.requestId })
    } catch (error) {
      logger.error(JSON.stringify({ event: 'getafe_pass_admin_applications_failed', request_id: req.requestId, code: error?.code || 'unknown' }))
      return res.status(503).json({ code: 'SERVICE_UNAVAILABLE', error: 'Application administration is temporarily unavailable.', requestId: req.requestId })
    }
  })
  app.post('/api/v1/admin/applications', express.json({ limit: '8kb', strict: true, type: 'application/json' }), async (req, res) => {
    const input = validateApplicationInput(req.body, { local: config.local })
    if (!input) return res.status(400).json({ code: 'INVALID_APPLICATION', error: 'Provide valid application details and exact redirect URLs.', requestId: req.requestId })
    try {
      const result = await req.app.locals.residentRepository.createApplication({ ...req.identity, requestId: req.requestId }, input)
      return res.status(result.status).json({ ...result.body, requestId: req.requestId })
    } catch (error) {
      logger.error(JSON.stringify({ event: 'getafe_pass_admin_application_create_failed', request_id: req.requestId, code: error?.code || 'unknown' }))
      return res.status(503).json({ code: 'SERVICE_UNAVAILABLE', error: 'The application draft could not be saved.', requestId: req.requestId })
    }
  })
  app.use('/api', (_req, res) => res.status(404).json({ code: 'NOT_FOUND', error: 'API route not found.' }))
  app.use((_req, res) => res.status(404).json({ code: 'NOT_FOUND', error: 'Route not found.' }))
  app.use((error, req, res, _next) => {
    logger.error(JSON.stringify({ event: 'getafe_pass_request_failed', request_id: req.requestId, code: error?.type === 'entity.too.large' ? 'request_too_large' : error?.type || error?.code || 'unknown' }))
    const tooLarge = error?.type === 'entity.too.large'
    return res.status(tooLarge ? 413 : 400).json({ code: tooLarge ? 'REQUEST_TOO_LARGE' : 'INVALID_REQUEST', error: tooLarge ? 'Request body is too large.' : 'The request is invalid.', requestId: req.requestId })
  })
  return app
}
