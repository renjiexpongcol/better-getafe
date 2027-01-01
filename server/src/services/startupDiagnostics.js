import { isSessionCapacityError } from './dependencyFailures.js'
import { logger } from './logger.js';
// Only allow-listed error metadata is logged. Never copy arbitrary driver
// messages, URLs, stacks, or configuration values into dependency reports.
export function dependencyReason(error) {
  const cause = error?.cause || error?.originalError || error
  const code = /^[A-Z0-9_]{2,64}$/.test(cause?.code || '') ? cause.code : 'DEPENDENCY_ERROR'
  if (isSessionCapacityError(error)) return `${code}: Database connection limit reached`
  const status = Number(cause?.$metadata?.httpStatusCode || cause?.statusCode || cause?.status || 0)
  if (status === 401 || status === 403) return `${code}: Permission denied by dependency`
  const reasons = { ECONNREFUSED: 'Connection refused', ESOCKET: 'Connection failed', ENOTFOUND: 'Host not found', ETIMEDOUT: 'Connection timed out', ECONNRESET: 'Connection reset', '28P01': 'Database authentication failed', '28000': 'Database authorization failed', '3D000': 'Database not found', '42P01': 'Required database table is missing', '42703': 'Required database column is missing' }
  const address = /^[\d.:]+$/.test(cause?.address || '') ? ` ${cause.address}` : ''
  const port = Number.isInteger(cause?.port) ? `:${cause.port}` : ''
  return `${code}: ${reasons[code] || 'Dependency initialization/check failed'}${address}${port}`
}

export function evaluateDependencies(dependencies, initialized = true) {
  const requiredFailures = dependencies.filter(item => item.required && item.status !== 'healthy')
  const optionalFailures = dependencies.filter(item => !item.required && !['healthy', 'disabled'].includes(item.status))
  const ready = initialized && requiredFailures.length === 0
  return { ready, status: !initialized ? 'initializing' : !ready ? 'unavailable' : optionalFailures.length ? 'degraded' : 'healthy', requiredFailures, optionalFailures }
}

// One line for the whole check, plus one for each service that needs attention.
export function reportStartup(dependencies, initialized = true, log = logger) {
  const result = evaluateDependencies(dependencies, initialized)
  const describe = item => `${item.name}${item.provider ? ` (${item.provider})` : ''}${item.reason ? ` - ${item.reason}` : ''}`
  for (const item of result.requiredFailures) log.error(`[STARTUP] Required service failed: ${describe(item)}`)
  for (const item of result.optionalFailures) log.warn(`[STARTUP] Optional service unavailable: ${describe(item)}`)
  const healthy = dependencies.filter(item => item.status === 'healthy').map(item => item.name)
  const disabled = dependencies.filter(item => item.status === 'disabled').map(item => item.name)
  const summary = `${healthy.length ? `; healthy: ${healthy.join(', ')}` : ''}${disabled.length ? `; not configured: ${disabled.join(', ')}` : ''}`
  if (result.ready) log.notice(`[STARTUP] Application ready${result.status === 'degraded' ? ' with limited services' : ''}${summary}`)
  else log.error(`[STARTUP] Application not ready${summary}`)
  return result
}
