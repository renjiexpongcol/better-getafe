import crypto from 'node:crypto'

const getSecret = supplied => supplied || process.env.AUTH_SESSION_SECRET || process.env.CMS_SESSION_SECRET || process.env.SESSION_SECRET

function deriveSetupKey(suppliedSecret) {
  const secret = getSecret(suppliedSecret)
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('A configured session secret is required to protect the initial administrator setup credential.')
  return crypto.createHash('sha256').update('better-getafe:first-administrator-setup:v1\0').update(secret, 'utf8').digest()
}

export function encryptInitialAdminPassword(password, secret) {
  if (typeof password !== 'string') throw new TypeError('Initial administrator password must be a string.')
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveSetupKey(secret), iv)
  const ciphertext = Buffer.concat([cipher.update(password, 'utf8'), cipher.final()])
  return { algorithm: 'aes-256-gcm', iv: iv.toString('base64url'), tag: cipher.getAuthTag().toString('base64url'), ciphertext: ciphertext.toString('base64url') }
}

export function decryptInitialAdminPassword(encrypted, secret) {
  if (encrypted?.algorithm !== 'aes-256-gcm' || typeof encrypted.iv !== 'string' || typeof encrypted.tag !== 'string' || typeof encrypted.ciphertext !== 'string') {
    throw new Error('Initial administrator setup credential is invalid or unencrypted.')
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveSetupKey(secret), Buffer.from(encrypted.iv, 'base64url'))
  decipher.setAuthTag(Buffer.from(encrypted.tag, 'base64url'))
  return Buffer.concat([decipher.update(Buffer.from(encrypted.ciphertext, 'base64url')), decipher.final()]).toString('utf8')
}
