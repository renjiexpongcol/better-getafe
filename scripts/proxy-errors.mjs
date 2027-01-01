import crypto from 'node:crypto'
import { stripVTControlCharacters } from 'node:util'
import { logEnabled } from '../server/src/services/logger.js'

const expectedCodes = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE'])
const handled = new WeakSet()
const lastLog = new Map()

export const isHandledProxyError = error => error && handled.has(error)

// Vite repeats these for every saved file. LOG_LEVEL=debug shows them again.
const routineViteMessage = /\b(?:hmr update|hmr invalidate|page reload|(?:new )?dependencies optimized|optimized dependencies changed|re-optimizing dependencies)\b/i

export function proxyLogger(logger) {
  const report = logger.error.bind(logger), inform = logger.info.bind(logger)
  logger.info = (message, options) => {
    if (!routineViteMessage.test(stripVTControlCharacters(String(message))) || logEnabled('debug')) inform(message, options)
  }
  logger.error = (message, options) => {
    if (!isHandledProxyError(options?.error)) report(message, options)
  }
  return logger
}

export function handleProxyError(error, request, response) {
  if (expectedCodes.has(error?.code)) {
    handled.add(error)
    if (Date.now() - (lastLog.get(error.code) || 0) > 10000) {
      lastLog.set(error.code, Date.now())
      console.error(JSON.stringify({ event: 'proxy_unavailable', code: error.code, route: String(request?.url || '').split('?')[0] }))
    }
  }
  if (!response || response.destroyed || response.writableEnded) return
  // http-proxy can pass a raw socket for an upgrade rather than ServerResponse.
  if (typeof response.writeHead !== 'function' || response.headersSent) {
    response.destroy()
    return
  }
  response.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Retry-After': '2' })
  response.end(JSON.stringify({ error: {
    type: 'SERVICE_TEMPORARILY_UNAVAILABLE',
    message: 'The service is temporarily unavailable. Please try again shortly.',
    referenceId: `ERR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
  } }))
}
