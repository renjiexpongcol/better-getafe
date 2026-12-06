import crypto from 'node:crypto'

const decode = value => Buffer.from(value, 'base64url')
const encode = value => Buffer.from(value).toString('base64url')

export function normalizeProofPublicKey(value) {
  if (!value || typeof value !== 'object' || value.kty !== 'EC' || value.crv !== 'P-256'
    || typeof value.x !== 'string' || typeof value.y !== 'string' || value.d !== undefined) return null
  try {
    const jwk = { kty: 'EC', crv: 'P-256', x: value.x, y: value.y }
    const key = crypto.createPublicKey({ key: jwk, format: 'jwk' })
    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') return null
    return jwk
  } catch { return null }
}

export function proofKeyThumbprint(value) {
  const jwk = normalizeProofPublicKey(value)
  if (!jwk) return null
  const canonical = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y })
  return encode(crypto.createHash('sha256').update(canonical).digest())
}

export function verifySessionProof(session, proof, method, requestTarget, now = Date.now()) {
  try {
    if (!session?.proofKey || typeof proof !== 'string' || proof.length > 4096) return null
    const [encoded, signature, ...extra] = proof.split('.')
    if (!encoded || !signature || extra.length) return null
    const claims = JSON.parse(decode(encoded).toString('utf8'))
    if (claims.htm !== String(method || '').toUpperCase() || claims.htu !== requestTarget
      || !Number.isFinite(claims.iat) || Math.abs(now - claims.iat) > 60_000
      || typeof claims.jti !== 'string' || !/^[A-Za-z0-9_-]{20,128}$/.test(claims.jti)) return null
    const publicKey = normalizeProofPublicKey(session.proofKey)
    const thumbprint = proofKeyThumbprint(publicKey)
    if (!publicKey || thumbprint !== session.proofJkt) return null
    const key = crypto.createPublicKey({ key: publicKey, format: 'jwk' })
    const valid = crypto.verify('sha256', Buffer.from(encoded), { key, dsaEncoding: 'ieee-p1363' }, decode(signature))
    return valid ? { jti: claims.jti, thumbprint } : null
  } catch { return null }
}

