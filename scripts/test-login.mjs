import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import { createAuthClient } from '../packages/auth-client/src/index.js'

test('MFA errors give code-specific feedback while password errors stay generic', async () => {
  let body = { error: 'Internal error details' }
  const client = createAuthClient({ request: async () => Response.json(body, { status: 401 }), getProofKey: async () => ({ kty: 'EC', crv: 'P-256', x: 'fixture', y: 'fixture' }) })

  assert.equal((await client.login('resident@example.com', 'password')).error,
    'Unable to sign in. Check your email and password and try again.')
  assert.deepEqual(await client.completeMfa('fixture', '000000'), {
    ok: false, error: 'Check your authenticator or recovery code and try again.',
  })
  body = { code: 'mfa_restart_required' }
  assert.deepEqual(await client.completeMfa('fixture', '000000'), {
    ok: false, error: 'This verification attempt has ended. Return to sign in to try again.', restartRequired: true,
  })
})

test('normal sign-in sends the browser public proof key and validates the new session', async () => {
  const proofKey = { kty: 'EC', crv: 'P-256', x: 'device-public-x', y: 'device-public-y' }
  let submitted
  const client = createAuthClient({
    request: async (_path, options) => { submitted = JSON.parse(options.body); return Response.json({ ok: true }) },
    getProofKey: async () => proofKey,
    refreshSession: async () => ({ id: 'resident', role: 'resident' }),
  })
  assert.deepEqual(await client.login('resident@example.test', 'test-password'), { ok: true, admin: false })
  assert.deepEqual(submitted.proofKey, proofKey)
})

test('password reset proof is bound to the account and stored credential', async () => {
  const { passwordResetProof } = await import('../server/src/services/passwords.js')
  const account = { id: 'account', email: 'resident@example.com', role: 'resident', password: 'fixture-hash' }
  const proof = passwordResetProof(account, 'portal', 'fixture-key')

  assert.equal(proof, passwordResetProof({ ...account, name: 'Edited name' }, 'portal', 'fixture-key'))
  assert.notEqual(proof, passwordResetProof({ ...account, password: 'new-fixture-hash' }, 'portal', 'fixture-key'))
  assert.notEqual(proof, passwordResetProof({ ...account, email: 'new@example.com' }, 'portal', 'fixture-key'))
  assert.notEqual(proof, passwordResetProof({ ...account, role: 'disabled' }, 'portal', 'fixture-key'))
  assert.notEqual(proof, passwordResetProof(account, 'cms', 'fixture-key'))
})

test('a remember choice with a missing authenticated session asks for fresh sign-in', async () => {
  let refreshes = 0
  const client = createAuthClient({
    request: async () => Response.json({ error: 'Authentication required.' }, { status: 401 }),
    refreshSession: async () => { refreshes++; return { id: 'fixture' } },
  })
  assert.deepEqual(await client.chooseMfaBrowser('fixture', true), { ok: false, reauthenticate: true })
  assert.equal(refreshes, 0)
})

test('repeated failed sign-ins reach the account limit even when the client address changes', async () => {
  const attempts = new Map()
  const state = mock.module('../server/src/services/authState.js', { namedExports: {
    stateKey: (scope, identity) => `${scope}:${identity}`,
    stateTransaction: async (key, work) => {
      const result = await work(attempts.get(key))
      if (result.value === null) attempts.delete(key)
      else attempts.set(key, result.value)
      return result.result
    },
    putState: async () => {},
    readState: async () => null,
  } })
  const configuration = mock.module('../server/src/config/index.js', { namedExports: {
    config: { get: key => ({ 'authentication.failedLoginLimit': 3, 'authentication.lockoutMinutes': 10 })[key] },
  } })
  try {
    const { loginThrottle } = await import('../server/src/services/authSecurity.js?login-limit-test')
    for (let attempt = 0; attempt < 3; attempt++) {
      await loginThrottle({ ip: `client-${attempt}`, account: 'fixture-account' }, true)
    }
    const result = await loginThrottle({ ip: 'new-client', account: 'fixture-account' })
    assert.equal(result.allowed, false)
    assert.ok(result.retryAfter > 0)
  } finally {
    configuration.restore()
    state.restore()
  }
})

test('password replacement checks the prior credential in the same database write', async () => {
  const calls = []
  let rows = []
  const pool = { execute: async (sql, params) => { calls.push({ sql, params }); return [rows] } }
  const database = mock.module('../server/src/services/database.js', {
    namedExports: { getCmsPool: async () => pool, getPortalPool: async () => pool },
  })
  const hashing = mock.module('../server/src/services/passwordHashing.js', {
    namedExports: { hashPassword: async () => 'replacement-hash' },
  })
  const passwordPolicy = mock.module('../server/src/services/passwordPolicy.js', {
    namedExports: { validatePasswordForStorage: async () => ({ ok: true }) },
  })
  const configuration = mock.module('../server/src/config/index.js', {
    namedExports: { config: { get: () => 12 } },
  })
  try {
    const { replacePassword } = await import('../server/src/services/passwords.js?guarded-write')
    const account = { id: 'account', email: 'resident@example.com', role: 'resident', password: 'prior-hash' }
    assert.equal(await replacePassword(account.id, 'portal', 'StrongFixture42!', { expectedAccount: account }), null)
    assert.match(calls[0].sql, /WHERE id=\? AND password=\? AND email=\? AND role=\? RETURNING id$/)
    assert.deepEqual(calls[0].params.slice(2), [account.id, account.password, account.email, account.role])

    rows = [{ id: account.id }]
    assert.equal(await replacePassword(account.id, 'portal', 'StrongFixture42!', { touchUpdatedAt: false, expectedAccount: account }), 'replacement-hash')
    assert.match(calls[1].sql, /^UPDATE portal_users SET password=\? WHERE /)
    assert.deepEqual(calls[1].params, ['replacement-hash', account.id, account.password, account.email, account.role])
  } finally {
    database.restore()
    hashing.restore()
    passwordPolicy.restore()
    configuration.restore()
  }
})

test('browser-proof and closed-registration failures are not reported as wrong passwords', async () => {
  const proofKey = async () => ({ kty: 'EC', crv: 'P-256', x: 'fixture', y: 'fixture' })
  let reply = { status: 401, body: { error: 'This browser proof could not be verified. Refresh the page and try again.', code: 'browser_proof_invalid' } }
  const client = createAuthClient({ request: async () => Response.json(reply.body, { status: reply.status }), getProofKey: proofKey })
  const proof = await client.login('resident@example.com', 'password')
  assert.equal(proof.error, 'This browser could not be verified. Refresh the page and try again.')
  assert.equal(proof.code, 'browser_proof_invalid')
  reply = { status: 403, body: { error: 'Public registration is disabled.' } }
  assert.equal((await client.register('Juan Dela Cruz', 'resident@example.com', 'Str0ng!Passphrase', '')).error, 'Public registration is currently closed.')
  reply = { status: 403, body: { error: 'Cross-site request blocked.' } }
  assert.equal((await client.login('resident@example.com', 'password')).error, 'Unable to complete sign-in. Refresh the page and try again.')
})
