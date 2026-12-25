import assert from 'node:assert/strict'
import test from 'node:test'
import { createApiSecurityMiddleware, resolveApiRoutePolicy } from '../server/src/services/apiRoutePolicy.js'
import { hasAccess, qaPermissionsFor, qaTesterModules } from '../server/src/services/authorizationService.js'
import { hasModulePermission, resolveModule } from '../src/applicationModuleRegistry.js'
import { getProtectedRouteState } from '../src/routeConfig.js'

const user = { id: 'qa-1', role: 'qa_tester', qa_modules: ['dashboard', 'content'], qaModules: ['dashboard', 'content'], qa_active: true }
function response() {
  return {
    statusCode: 200, headers: {}, body: undefined, events: {},
    set(key, value) { this.headers[key] = value; return this },
    getHeader(key) { return this.headers[key] },
    once(name, handler) { this.events[name] = handler },
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
    finish() { this.events.finish?.() },
  }
}
async function decision(method, path, { modules = user.qa_modules, account = { ...user, qa_modules: modules }, session = { kind: 'cms', role: 'qa_tester', id: user.id }, auditReadOnlyRequest } = {}) {
  const middleware = createApiSecurityMiddleware({
    authenticate: () => session,
    authenticateReadOnly: () => session,
    isRevoked: async () => false,
    validateAccount: async () => Boolean(account),
    validateReadOnlyAccount: async () => account,
    authorize: async () => {},
    auditReadOnlyRequest,
  })
  const req = {
    method, originalUrl: path, url: path, body: {}, headers: { cookie: 'getafe_session=fixture' },
    get(name) { return this.headers[name.toLowerCase()] || '' },
  }
  const res = response()
  let continued = false
  await middleware(req, res, () => { continued = true })
  return { res, continued }
}

test('QA modules are an explicit allowlist and do not inherit group or administrator permissions', async () => {
  assert.deepEqual(qaTesterModules, ['dashboard', 'content', 'services', 'analytics', 'directory', 'public_data', 'calendar'])
  assert.deepEqual(qaPermissionsFor(user), ['admin.dashboard.view', 'content.news.manage'])
  assert.equal(await hasAccess(user, 'content.news.manage'), true)
  assert.equal(await hasAccess(user, 'users.manage'), false)
  assert.equal(await hasAccess({ ...user, qa_modules: ['content'], groups: [{ permissions: ['users.manage'] }] }, 'users.manage'), false)
})

test('the frontend exposes only modules on the tester allowlist', () => {
  assert.equal(hasModulePermission(resolveModule('admin', 'dashboard'), user), true)
  assert.equal(hasModulePermission(resolveModule('admin', 'news'), user), true)
  assert.equal(hasModulePermission(resolveModule('admin', 'media'), { ...user, qaModules: ['media'] }), false)
  assert.equal(getProtectedRouteState({ user, requiredRole: 'admin', pathname: '/admin' }), 'allowed')
  assert.equal(getProtectedRouteState({ user, requiredRole: 'admin', pathname: '/admin/settings/general' }), 'forbidden')
})

test('only reviewed read routes carry a QA module policy', () => {
  assert.equal(resolveApiRoutePolicy('GET', '/api/news')?.qaModule, 'content')
  assert.equal(resolveApiRoutePolicy('GET', '/api/barangays')?.qaModule, 'directory')
  assert.equal(resolveApiRoutePolicy('GET', '/api/admin/dashboard')?.qaModule, 'dashboard')
  assert.equal(resolveApiRoutePolicy('GET', '/api/admin/calendar')?.qaModule, 'calendar')
  assert.equal(resolveApiRoutePolicy('POST', '/api/admin/calendar/records')?.qaModule, undefined)
  assert.equal(resolveApiRoutePolicy('POST', '/api/public-data/datasets/fixture/query')?.qaReadOnly, true)
  assert.equal(resolveApiRoutePolicy('GET', '/api/admin/services')?.qaModule, undefined)
  assert.equal(resolveApiRoutePolicy('GET', '/api/admin/settings')?.qaModule, undefined)
  assert.equal(resolveApiRoutePolicy('POST', '/api/auth/resend-code')?.qaAuthFlow, undefined)
  assert.equal(resolveApiRoutePolicy('GET', '/api/auth/google/callback')?.qaAuthFlow, undefined)
})

test('authorized reads pass and unassigned reads are denied before any route handler', async () => {
  const allowed = await decision('GET', '/api/admin/news')
  assert.equal(allowed.continued, true)
  const denied = await decision('GET', '/api/admin/analytics/website')
  assert.equal(denied.continued, false)
  assert.equal(denied.res.statusCode, 403)
  assert.equal(denied.res.body.code, 'READ_ONLY_ACCESS')
  const publicQuery = await decision('POST', '/api/public-data/datasets/fixture/query', { modules: ['public_data'], account: { ...user, qa_modules: ['public_data'] } })
  assert.equal(publicQuery.continued, true)
})

test('direct content writes, uploads, account changes and configuration requests are blocked centrally', async () => {
  for (const [method, path] of [
    ['POST', '/api/news/bulk'], ['PUT', '/api/news/example'], ['DELETE', '/api/news/example'],
    ['POST', '/api/storage/upload-url'], ['POST', '/api/account/avatar'],
    ['PATCH', '/api/account/password'], ['PUT', '/api/admin/settings'],
    ['POST', '/api/admin/qa-testers'], ['POST', '/api/ai/assistant/chat'],
  ]) {
    const result = await decision(method, path)
    assert.equal(result.continued, false, `${method} ${path} must be denied`)
    assert.equal(result.res.statusCode, 403, `${method} ${path} must return 403`)
    assert.deepEqual(result.res.body, { code: 'READ_ONLY_ACCESS', error: 'QA Tester accounts have read-only access. This operation is not permitted.' })
  }
})

test('session revocation and expiry fail before route handlers', async () => {
  const inactive = await decision('GET', '/api/news', { account: null })
  assert.equal(inactive.continued, false)
  assert.equal(inactive.res.statusCode, 401)
  const expired = await decision('GET', '/api/admin/news', { account: null })
  assert.equal(expired.continued, false)
  assert.equal(expired.res.statusCode, 401)
  const me = await decision('GET', '/api/auth/me', { account: null })
  assert.equal(me.continued, true, 'the session handler must be allowed to clear the revoked cookie')
  const logout = await decision('POST', '/api/auth/logout', { account: null })
  assert.equal(logout.continued, true, 'a revoked tester can still terminate their browser session')
})

test('blocked writes and denied reads create server audit events without credentials', async () => {
  const records = []
  const auditReadOnlyRequest = async event => records.push(event)
  const result = await decision('POST', '/api/news/bulk', { auditReadOnlyRequest })
  assert.equal(result.res.statusCode, 403)
  result.res.finish()
  await new Promise(resolve => setTimeout(resolve, 0))
  // The audit callback payload is constrained to server-known request fields.
  assert.deepEqual(records[0], { targetId: 'qa-1', action: 'QA_TESTER_WRITE_BLOCKED', details: { route: 'POST /api/news/bulk', method: 'POST', status: 403 } })
  assert.doesNotMatch(JSON.stringify(records), /password|token|secret/i)
})
