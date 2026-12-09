const required = (env, key) => {
  const value = String(env[key] || '').trim()
  if (!value) throw new Error(`Missing required Getafe Pass setting: ${key}`)
  return value
}

export function loadConfig(env = process.env) {
  const environment = required(env, 'GETAFE_PASS_ENVIRONMENT')
  if (!['development', 'test', 'staging', 'production'].includes(environment)) throw new Error('GETAFE_PASS_ENVIRONMENT is invalid.')
  const issuerUrl = new URL(required(env, 'GETAFE_PASS_ISSUER_URL'))
  if (issuerUrl.username || issuerUrl.password || issuerUrl.search || issuerUrl.hash) throw new Error('The identity provider issuer URL must not contain credentials, a query, or a fragment.')
  const databaseUrl = new URL(required(env, 'GETAFE_PASS_DATABASE_URL'))
  const redisUrl = new URL(required(env, 'GETAFE_PASS_REDIS_URL'))
  if (!['http:', 'https:'].includes(issuerUrl.protocol) || !['postgres:', 'postgresql:'].includes(databaseUrl.protocol)
    || !['redis:', 'rediss:'].includes(redisUrl.protocol)) throw new Error('Getafe Pass service URLs use unsupported protocols.')
  const local = environment === 'development' || environment === 'test'
  if (!local && (issuerUrl.protocol !== 'https:' || databaseUrl.hostname === 'localhost' || databaseUrl.hostname === '127.0.0.1'
    || redisUrl.protocol !== 'rediss:')) throw new Error('Non-production-only service endpoints cannot be used in staging or production.')
  const databaseSslMode = databaseUrl.searchParams.get('sslmode')
  const databaseCaFile = String(env.GETAFE_PASS_DATABASE_CA_FILE || '').trim()
  if (!local && (databaseSslMode !== 'verify-full' || !databaseCaFile)) throw new Error('Staging and production database connections require sslmode=verify-full and GETAFE_PASS_DATABASE_CA_FILE.')
  const origins = String(env.GETAFE_PASS_ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean)
  if (!local && origins.length === 0) throw new Error('At least one exact browser origin is required outside local development.')
  for (const origin of origins) {
    const parsed = new URL(origin)
    if (parsed.origin !== origin || parsed.protocol !== 'https:') throw new Error('Browser origins must be exact HTTPS origins without paths.')
  }
  const age = Number(env.GETAFE_PASS_MAX_ACCESS_TOKEN_AGE_SECONDS || 600)
  const audience = required(env, 'GETAFE_PASS_API_AUDIENCE')
  if (audience.length > 200) throw new Error('GETAFE_PASS_API_AUDIENCE is too long.')
  if (!Number.isInteger(age) || age < 60 || age > 900) throw new Error('GETAFE_PASS_MAX_ACCESS_TOKEN_AGE_SECONDS must be between 60 and 900.')
  const port = Number(env.GETAFE_PASS_PORT || 8100)
  const trustedProxyHops = Number(env.GETAFE_PASS_TRUSTED_PROXY_HOPS || 0)
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !Number.isInteger(trustedProxyHops) || trustedProxyHops < 0 || trustedProxyHops > 8) throw new Error('Getafe Pass port or trusted proxy count is invalid.')
  return Object.freeze({
    environment,
    issuer: issuerUrl.origin + issuerUrl.pathname.replace(/\/$/, ''),
    audience,
    databaseUrl,
    databaseCaFile,
    redisUrl,
    origins: Object.freeze(origins),
    maxAccessTokenAgeSeconds: age,
    port,
    trustedProxyHops,
    local,
  })
}
