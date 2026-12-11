import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import test, { mock } from 'node:test'
import { createAuthClient } from '../packages/auth-client/src/index.js'
import { assertSecureApplicationTransport, isSecureApplicationTransport } from '../src/services/secureTransport.js'
import { validateApiInput } from '../server/src/services/apiInputValidation.js'
import { generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, recoveryCodeMatches, totp, verifyTotp } from '../server/src/services/mfa.js'
import { authDiagnostics } from '../server/src/services/authDiagnostics.js'
import { httpsRejection } from '../server/src/services/httpsEnforcement.js'
import { policyFor } from '../server/src/services/trafficProtection.js'
import { redactDiagnostic } from '../server/src/services/errorHandling.js'

test('browser login uses a same-origin POST body and never puts the password in its URL', async () => {
  let submitted
  const client = createAuthClient({
    request: async (path, options) => { submitted = { path, options }; return Response.json({ error: 'Invalid email or password.' }, { status: 401 }) },
    getProofKey: async () => ({ kty: 'EC', crv: 'P-256', x: 'public-x', y: 'public-y' }),
  })
  await client.login('resident@example.test', 'ExamplePassword42!')
  assert.equal(submitted.path, '/api/auth/login')
  assert.equal(submitted.options.method, 'POST')
  assert.equal(new URL(submitted.path, 'https://portal.example').search, '')
  assert.equal(JSON.parse(submitted.options.body).password, 'ExamplePassword42!')
})

test('production API calls require HTTPS while local development remains usable', async () => {
  assert.equal(isSecureApplicationTransport({ protocol: 'https:', hostname: 'portal.example', production: true }), true)
  assert.equal(isSecureApplicationTransport({ protocol: 'http:', hostname: 'portal.example', production: true }), false)
  assert.equal(isSecureApplicationTransport({ protocol: 'http:', hostname: 'localhost', production: true }), true)
  assert.equal(isSecureApplicationTransport({ protocol: 'http:', hostname: 'portal.example', production: false }), true)
  assert.throws(() => assertSecureApplicationTransport({ protocol: 'http:', hostname: 'portal.example' }, true), /HTTPS/)
  assert.deepEqual(httpsRejection({ secure: false }, 'production'), { status: 426, body: { error: 'Secure HTTPS is required to use this application.' } })
  assert.equal(httpsRejection({ secure: true }, 'production'), null)
  assert.equal(httpsRejection({ secure: false }, 'development'), null)
  const vercel = JSON.parse(await fs.readFile(new URL('../vercel.json', import.meta.url), 'utf8'))
  const allRouteHeaders = vercel.headers.find(header => header.source === '/(.*)')?.headers || []
  assert.ok(allRouteHeaders.some(header => header.key.toLowerCase() === 'strict-transport-security' && /max-age=31536000/.test(header.value)))
})

test('backend API validation rejects passwords in query parameters', () => {
  const req = { query: { password: 'must-not-be-in-url' }, originalUrl: '/api/auth/login?password=must-not-be-in-url', method: 'POST', get: () => '' }
  assert.equal(validateApiInput(req, { path: '/api/auth/login', body: 'json' }), 'Passwords must be sent in the request body.')
})

test('backend Argon2id registration stores a salted hash before the database insert', async () => {
  let insert
  const pool = { execute: async (sql, params) => { insert = { sql, params }; return [[], { rowCount: 1 }] } }
  const database = mock.module('../server/src/services/database.js', { namedExports: { getPortalPool: async () => pool } })
  const compatibility = mock.module('../server/src/repositories/postgresCompatibility.js', { namedExports: {
    getLocalDb: async () => ({}), saveLocalDb: async () => {}, isPortalGcp: () => true,
    id: () => 'registration-fixture', now: () => new Date('2026-12-11T00:00:00Z'),
  } })
  const policy = mock.module('../server/src/services/passwordPolicy.js', { namedExports: { validatePasswordForStorage: async () => ({ ok: true }) } })
  try {
    const { createPortalUser } = await import('../server/src/repositories/portalUserRepository.js?auth-security-registration-test')
    const { verifyPassword, hashPassword } = await import('../server/src/services/passwordHashing.js')
    const password = 'RegistrationFixture42!'
    await createPortalUser('Fixture Resident', 'resident@example.test', password)
    assert.match(insert.sql, /INSERT INTO portal_users/)
    const stored = insert.params[3]
    assert.match(stored, /^\$argon2id\$/)
    assert.notEqual(stored, password)
    const dummy = await hashPassword('DummyFixturePassword42!')
    assert.deepEqual(await verifyPassword(password, stored, dummy), { valid: true, needsRehash: false })
  } finally {
    database.restore()
    compatibility.restore()
    policy.restore()
  }
})

test('backend password changes reject invalid policy before writing and hash accepted values', async () => {
  let writes = 0
  let hashedValue = ''
  const pool = { execute: async (_sql, params) => { writes++; hashedValue = params[0]; return [[], { rowCount: 1 }] } }
  const database = mock.module('../server/src/services/database.js', { namedExports: { getPortalPool: async () => pool, getCmsPool: async () => pool } })
  const configuration = mock.module('../server/src/config/index.js', { namedExports: { config: { get: () => 12 } } })
  const policy = mock.module('../server/src/services/passwordPolicy.js', { namedExports: {
    validatePasswordForStorage: async password => password === 'ValidChangeFixture42!'
      ? { ok: true }
      : { ok: false, status: 422, error: 'Password does not meet policy.' },
  } })
  const hashing = mock.module('../server/src/services/passwordHashing.js', { namedExports: { hashPassword: async password => `argon-hash:${password}` } })
  try {
    const { replacePassword } = await import('../server/src/services/passwords.js?auth-security-change-test')
    await assert.rejects(replacePassword('resident', 'portal', 'weak'), error => error.status === 422)
    assert.equal(writes, 0)
    await replacePassword('resident', 'portal', 'ValidChangeFixture42!')
    assert.equal(writes, 1)
    assert.equal(hashedValue, 'argon-hash:ValidChangeFixture42!')
  } finally {
    database.restore()
    configuration.restore()
    policy.restore()
    hashing.restore()
  }
})

test('MFA recovery values are hashed, TOTP is verified server-side, and each recovery code is single-use', async () => {
  const code = generateRecoveryCodes(1)[0]
  const hash = hashRecoveryCode(code)
  assert.notEqual(hash, code)
  assert.equal(recoveryCodeMatches(code, hash), true)
  assert.equal(recoveryCodeMatches(code, hashRecoveryCode(generateRecoveryCodes(1)[0])), false)

  const secret = generateTotpSecret()
  const now = 1_800_000_000_000
  assert.equal(verifyTotp(secret, totp(secret, Math.floor(now / 30_000)), now), true)
  assert.equal(verifyTotp(secret, 'invalid', now), false)
  assert.equal(policyFor({ method: 'POST', originalUrl: '/api/auth/mfa/verify' }), 'otp')

  const store = { portal_users: [{ id: 'resident', mfa_recovery_codes: [hash] }] }
  const compatibility = mock.module('../server/src/repositories/postgresCompatibility.js', { namedExports: {
    getLocalDb: async () => store, saveLocalDb: async () => {}, isPortalGcp: () => false,
    id: () => 'fixture', now: () => new Date('2026-12-11T00:00:00Z'),
  } })
  try {
    const { consumePortalRecoveryCode } = await import('../server/src/repositories/portalUserRepository.js?auth-security-mfa-test')
    assert.equal(await consumePortalRecoveryCode('resident', code, recoveryCodeMatches), true)
    assert.equal(await consumePortalRecoveryCode('resident', code, recoveryCodeMatches), false)
    assert.deepEqual(store.portal_users[0].mfa_recovery_codes, [])
  } finally { compatibility.restore() }
})

test('authentication diagnostics do not log request bodies or credential values', () => {
  const oldNodeEnv = process.env.NODE_ENV
  const oldAuthDebug = process.env.AUTH_DEBUG
  process.env.NODE_ENV = 'development'
  process.env.AUTH_DEBUG = 'true'
  const events = []
  const response = { once(event, callback) { if (event === 'finish') this.finish = callback } }
  try {
    authDiagnostics({ hasSessionCookie: () => false, logger: value => events.push(value) })({
      path: '/api/auth/login', method: 'POST', requestId: 'request-id', body: { password: 'NeverLogThis42!' },
      get: name => ({ host: 'portal.example', 'x-forwarded-host': '', 'x-forwarded-proto': 'https', origin: 'https://portal.example' })[name.toLowerCase()],
      is: () => 'application/json',
    }, response, () => {})
    response.statusCode = 401
    response.finish()
  } finally {
    if (oldNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = oldNodeEnv
    if (oldAuthDebug === undefined) delete process.env.AUTH_DEBUG; else process.env.AUTH_DEBUG = oldAuthDebug
  }
  assert.equal(JSON.stringify(events).includes('NeverLogThis42!'), false)
  assert.equal(JSON.stringify(events).includes('password'), false)
  assert.equal(redactDiagnostic('password=NeverLogThis42! token=secret-token').includes('NeverLogThis42!'), false)
})
