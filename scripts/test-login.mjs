import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import { createAuthClient } from '../packages/auth-client/src/index.js'

test('MFA errors give code-specific feedback while password errors stay generic', async () => {
  let body = { error: 'Internal error details' }
  const client = createAuthClient({ request: async () => Response.json(body, { status: 401 }) })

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
  try {
    const { replacePassword } = await import('../server/src/services/passwords.js?guarded-write')
    const account = { id: 'account', email: 'resident@example.com', role: 'resident', password: 'prior-hash' }
    assert.equal(await replacePassword(account.id, 'portal', 'fixture', { expectedAccount: account }), null)
    assert.match(calls[0].sql, /WHERE id=\? AND password=\? AND email=\? AND role=\? RETURNING id$/)
    assert.deepEqual(calls[0].params.slice(2), [account.id, account.password, account.email, account.role])

    rows = [{ id: account.id }]
    assert.equal(await replacePassword(account.id, 'portal', 'fixture', { touchUpdatedAt: false, expectedAccount: account }), 'replacement-hash')
    assert.match(calls[1].sql, /^UPDATE portal_users SET password=\? WHERE /)
    assert.deepEqual(calls[1].params, ['replacement-hash', account.id, account.password, account.email, account.role])
  } finally {
    database.restore()
    hashing.restore()
  }
})
