import crypto from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(crypto.scrypt)
const argon2 = promisify(crypto.argon2)
const KEY_LENGTH = 64
const ARGON = Object.freeze({ memory: 19 * 1024, passes: 2, parallelism: 1, tagLength: 32, version: 19 })
const CURRENT_PREFIX = `\$argon2id\$v=${ARGON.version}\$m=${ARGON.memory},t=${ARGON.passes},p=${ARGON.parallelism}\$`
const SCRYPT_CURRENT = Object.freeze({ N: 2 ** 14, r: 8, p: 5, maxmem: 64 * 1024 * 1024 })
const SCRYPT_LEGACY = Object.freeze({ N: 2 ** 14, r: 8, p: 1, maxmem: 32 * 1024 * 1024 })
const toBase64 = value => Buffer.from(value).toString('base64').replace(/=+$/g, '')

function parseArgonHash(encoded) {
  const value = String(encoded || '')
  const pattern = /^\$argon2id\$v=19\$m=19456,t=2,p=1\$([A-Za-z0-9+/]{22})\$([A-Za-z0-9+/]{43})$/
  const match = pattern.exec(value)
  if (!match) return null
  const salt = Buffer.from(match[1], 'base64')
  const digest = Buffer.from(match[2], 'base64')
  if (salt.length !== 16 || digest.length !== ARGON.tagLength
    || toBase64(salt) !== match[1] || toBase64(digest) !== match[2]) return null
  return { salt, digest, current: true }
}

function parseScryptHash(encoded) {
  const value = String(encoded || '')
  const current = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([0-9a-f]{32})\$([0-9a-f]{128})$/i.exec(value)
  if (current) {
    const [, rawN, rawR, rawP, saltHex, digestHex] = current
    if (Number(rawN) === SCRYPT_CURRENT.N && Number(rawR) === SCRYPT_CURRENT.r && Number(rawP) === SCRYPT_CURRENT.p) {
      return { salt: Buffer.from(saltHex, 'hex'), digest: Buffer.from(digestHex, 'hex'), options: SCRYPT_CURRENT, current: false }
    }
    return null
  }
  const legacy = /^([0-9a-f]{32}):([0-9a-f]{128})$/i.exec(value)
  if (legacy) return { salt: Buffer.from(legacy[1], 'utf8'), digest: Buffer.from(legacy[2], 'hex'), options: SCRYPT_LEGACY, current: false }
  return null
}

function deriveArgon(password, salt) {
  return argon2('argon2id', {
    message: Buffer.from(password, 'utf8'),
    nonce: salt,
    parallelism: ARGON.parallelism,
    tagLength: ARGON.tagLength,
    memory: ARGON.memory,
    passes: ARGON.passes,
  })
}

export async function hashPassword(password) {
  if (typeof password !== 'string') throw new TypeError('Password must be a string.')
  const salt = crypto.randomBytes(16)
  const digest = await deriveArgon(password, salt)
  return `${CURRENT_PREFIX}${toBase64(salt)}\$${toBase64(digest)}`
}

export async function verifyPassword(password, storedHash, dummyHash) {
  if (typeof password !== 'string' || password.length > 1024) return { valid: false, needsRehash: false }
  const dummyArgon = parseArgonHash(dummyHash)
  if (!dummyArgon) throw new Error('Dummy password hash is invalid.')
  const parsedArgon = parseArgonHash(storedHash)
  const parsedScrypt = parsedArgon ? null : parseScryptHash(storedHash)
  const parsed = parsedArgon || parsedScrypt
  const selected = parsed || dummyArgon
  const actualPromise = parsedArgon || !parsedScrypt
    ? deriveArgon(password, selected.salt)
    : scrypt(password, selected.salt, KEY_LENGTH, selected.options)
  // Every verification performs the current Argon2id work factor, including
  // legacy and unknown accounts, to reduce account-enumeration timing leaks.
  const paddingPromise = deriveArgon(password, dummyArgon.salt)
  const [derived] = await Promise.all([actualPromise, paddingPromise])
  const actual = Buffer.from(derived)
  const expected = Buffer.from(selected.digest)
  const matched = actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
  return { valid: Boolean(parsed && matched), needsRehash: Boolean(parsedScrypt && matched) }
}
