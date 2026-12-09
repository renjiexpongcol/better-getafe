import { createRemoteJWKSet, customFetch, jwtVerify } from 'jose'

const ASYMMETRIC_ALGORITHMS = Object.freeze(['RS256', 'PS256', 'ES256', 'EdDSA'])

export async function discoverIdentityProvider(issuer, { fetchImpl = fetch, allowInsecureLocalhost = false } = {}) {
  const issuerUrl = new URL(issuer)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(issuerUrl.hostname)
  if (issuerUrl.protocol !== 'https:' && !(allowInsecureLocalhost && local && issuerUrl.protocol === 'http:')) {
    throw new Error('The identity provider issuer must use HTTPS.')
  }
  const discoveryUrl = new URL(`${issuerUrl.pathname.replace(/\/$/, '')}/.well-known/openid-configuration`, issuerUrl.origin)
  const response = await fetchImpl(discoveryUrl, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(5000), redirect: 'error' })
  if (!response.ok) throw new Error('The identity provider discovery endpoint is unavailable.')
  const metadata = await response.json()
  if (metadata.issuer !== issuer) throw new Error('The identity provider discovery issuer does not match the configured issuer.')
  const jwksUrl = new URL(metadata.jwks_uri)
  if (jwksUrl.protocol !== 'https:' && !(allowInsecureLocalhost && local && jwksUrl.hostname === issuerUrl.hostname && jwksUrl.protocol === 'http:')) {
    throw new Error('The identity provider signing keys endpoint must use HTTPS.')
  }
  if (jwksUrl.origin !== issuerUrl.origin || jwksUrl.username || jwksUrl.password || jwksUrl.hash) throw new Error('The signing keys endpoint must remain on the configured identity provider origin.')
  if (!Array.isArray(metadata.response_types_supported) || !metadata.response_types_supported.includes('code')) {
    throw new Error('The identity provider must support the authorization code flow.')
  }
  return Object.freeze({ metadata, jwksUrl })
}

export function createOidcAccessTokenVerifier({ issuer, audience, jwksUrl, maxTokenAgeSeconds = 600, fetcher, allowInsecureLocalhost = false }) {
  const issuerUrl = new URL(issuer), keyUrl = new URL(jwksUrl)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(issuerUrl.hostname)
  if (issuerUrl.origin !== keyUrl.origin || issuerUrl.username || issuerUrl.password || issuerUrl.search || issuerUrl.hash || keyUrl.username || keyUrl.password || keyUrl.hash) {
    throw new Error('OIDC issuer and signing keys must share one configured origin.')
  }
  if (issuerUrl.protocol !== 'https:' && !(allowInsecureLocalhost && local && issuerUrl.protocol === 'http:' && keyUrl.protocol === 'http:')) {
    throw new Error('The OIDC issuer and signing keys must use HTTPS.')
  }
  const keys = createRemoteJWKSet(keyUrl, {
    timeoutDuration: 5000,
    cooldownDuration: 30000,
    cacheMaxAge: 300000,
    ...(fetcher ? { [customFetch]: fetcher } : {}),
  })
  return async token => {
    const { payload, protectedHeader } = await jwtVerify(token, keys, {
      issuer,
      audience,
      algorithms: ASYMMETRIC_ALGORITHMS,
      requiredClaims: ['sub', 'exp', 'iat'],
      maxTokenAge: `${maxTokenAgeSeconds}s`,
      clockTolerance: 5,
    })
    if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 255) throw new Error('Invalid subject claim.')
    const clientId = payload.client_id || payload.azp
    if (typeof clientId !== 'string' || !clientId || clientId.length > 200) throw new Error('Missing client identity claim.')
    if (typeof payload.scope !== 'string' || payload.scope.length > 2048) throw new Error('Missing or invalid scope claim.')
    const roles = Array.isArray(payload.getafe_roles)
      ? [...new Set(payload.getafe_roles.filter(role => typeof role === 'string' && role.length > 0 && role.length <= 128))]
      : []
    const identity = { issuer: payload.iss, subject: payload.sub, clientId,
      scopes: Object.freeze([...new Set(payload.scope.split(/\s+/).filter(Boolean))]),
      roles: Object.freeze(roles), expiresAt: payload.exp, algorithm: protectedHeader.alg }
    if (payload.email_verified === true && typeof payload.email === 'string' && payload.email.length <= 254
      && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email) && !/[\u0000-\u001f\u007f]/.test(payload.email)) {
      identity.verifiedEmail = payload.email.toLowerCase()
    }
    if (payload.phone_number_verified === true && typeof payload.phone_number === 'string' && payload.phone_number.length <= 32 && !/[\u0000-\u001f\u007f]/.test(payload.phone_number)) {
      identity.verifiedMobile = payload.phone_number
    }
    return Object.freeze(identity)
  }
}

export async function createConfiguredVerifier(config, discoveryOptions = {}) {
  const { jwksUrl } = await discoverIdentityProvider(config.issuer, discoveryOptions)
  return createOidcAccessTokenVerifier({
    issuer: config.issuer,
    audience: config.audience,
    jwksUrl,
    maxTokenAgeSeconds: config.maxAccessTokenAgeSeconds,
    allowInsecureLocalhost: Boolean(discoveryOptions.allowInsecureLocalhost),
  })
}
