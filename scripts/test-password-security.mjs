import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { promisify } from 'node:util'
import test from 'node:test'
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, isCompromisedPassword, passwordMeetsPolicy, validatePasswordForStorage } from '../server/src/services/passwordPolicy.js'
import { hashPassword, verifyPassword } from '../server/src/services/passwordHashing.js'
import { decryptInitialAdminPassword, encryptInitialAdminPassword } from '../server/src/database/firstAdminSetup.js'

const scrypt = promisify(crypto.scrypt)
const validPassword = 'StrongExample42!'

test('server password policy enforces length, character classes, format and common passwords', () => {
  assert.equal(MIN_PASSWORD_LENGTH, 12)
  assert.equal(MAX_PASSWORD_LENGTH, 128)
  assert.equal(passwordMeetsPolicy(validPassword), true)
  assert.equal(passwordMeetsPolicy('Short1!Aa'), false)
  assert.equal(passwordMeetsPolicy('lowercaseonly123!'), false)
  assert.equal(passwordMeetsPolicy('UPPERCASEONLY123!'), false)
  assert.equal(passwordMeetsPolicy('NoDigitsAtAll!!'), false)
  assert.equal(passwordMeetsPolicy('NoSymbolAtAll123'), false)
  assert.equal(passwordMeetsPolicy('Password123!'), false)
  assert.equal(passwordMeetsPolicy(`${validPassword}x`.repeat(9)), false)
  assert.equal(passwordMeetsPolicy('Strong\u0000Example42!'), false)
  assert.equal(passwordMeetsPolicy('Strong\ud800Example42!'), false)
  assert.equal(passwordMeetsPolicy('ÉcoleÉcole42!'), true)
  assert.equal(passwordMeetsPolicy(validPassword, 20), false)
})

test('compromised password screening uses a five-character SHA-1 prefix and rejects a match', async () => {
  const hash = crypto.createHash('sha1').update(validPassword).digest('hex').toUpperCase()
  let request
  const fetchImpl = async (url, options) => {
    request = { url, options }
    return new Response(`${hash.slice(5)}:17\n${'A'.repeat(35)}:0\n`)
  }
  assert.equal(await isCompromisedPassword(validPassword, fetchImpl), true)
  assert.equal(request.url, `https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`)
  assert.equal(request.options.headers['Add-Padding'], 'true')
  assert.equal(request.url.includes(validPassword), false)
  const result = await validatePasswordForStorage(validPassword, MIN_PASSWORD_LENGTH, fetchImpl)
  assert.deepEqual(result, { ok: false, status: 422, error: 'Choose a password that has not appeared in known data breaches.' })
})

test('password policy fails closed when breach screening is unavailable', async () => {
  const result = await validatePasswordForStorage(validPassword, MIN_PASSWORD_LENGTH, async () => { throw new Error('network failure') })
  assert.equal(result.ok, false)
  assert.equal(result.status, 503)
})

test('password hashes are salted Argon2id and verify only the matching password', async () => {
  const first = await hashPassword(validPassword)
  const second = await hashPassword(validPassword)
  assert.match(first, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/)
  assert.notEqual(first, second)
  assert.equal(first.includes(validPassword), false)
  assert.deepEqual(await verifyPassword(validPassword, first, second), { valid: true, needsRehash: false })
  assert.deepEqual(await verifyPassword('WrongExample42!', first, second), { valid: false, needsRehash: false })
})

test('existing scrypt password hashes remain verifiable and are marked for Argon2id upgrade', async () => {
  const password = 'ExistingLegacyPassword'
  const salt = crypto.randomBytes(16)
  const digest = await scrypt(password, salt, 64, { N: 2 ** 14, r: 8, p: 5, maxmem: 64 * 1024 * 1024 })
  const stored = `scrypt$16384$8$5$${salt.toString('hex')}$${digest.toString('hex')}`
  const dummy = await hashPassword('DummyPasswordForTiming42!')
  assert.deepEqual(await verifyPassword(password, stored, dummy), { valid: true, needsRehash: true })
  assert.deepEqual(await verifyPassword('WrongLegacyPassword', stored, dummy), { valid: false, needsRehash: false })
})

test('bootstrap credentials are encrypted at rest and authenticated before decryption', () => {
  const key = 'a-long-random-session-secret-for-testing-only'
  const encrypted = encryptInitialAdminPassword(validPassword, key)
  assert.equal(JSON.stringify(encrypted).includes(validPassword), false)
  assert.equal(decryptInitialAdminPassword(encrypted, key), validPassword)
  assert.throws(() => decryptInitialAdminPassword(encrypted, `${key}-wrong`))
})
