// Short-lived page data, never credentials. Private entries stay in memory.
import { normalizePublicError } from './publicError.js'
import { apiFetch, ApiRequestError } from './apiTransport.js'
import { isPublicApiRequest } from './securitySurfaces.js'
import { clearRouteRequests, invalidateAllRouteRequests } from './routeRequests.js'
import { onDataChanged } from './dataChanges.js'
export { ApiRequestError } from './apiTransport.js'

const entries = new Map()
const pending = new Map()
const retryCooldowns = new Map()
const storagePrefix = 'getafe-public-cache:v2:'
// A successful write can change any list the portal shows, including public
// pages (an admin edit to news, a resident request count). Drop every cached
// read, persisted public snapshots included, and detach in-flight route reads
// so a response that started before the write cannot repopulate the cache.
onDataChanged(() => {
  for (const key of new Set([...entries.keys(), ...pending.keys()])) invalidateCached(key, { persist: true })
  try { for (const key of Object.keys(sessionStorage)) if (key.startsWith(storagePrefix)) sessionStorage.removeItem(key) } catch { /* Optional browser storage. */ }
  invalidateAllRouteRequests()
})
// The previous cache namespace allowed authenticated GET responses. Remove it
// without hydrating its values into the public application.
try {
  for (const key of Object.keys(sessionStorage)) {
    if (key.startsWith('getafe-public-cache:') && !key.startsWith(storagePrefix)) sessionStorage.removeItem(key)
  }
  // A deliberate browser reload is the site-wide public-data refresh action.
  // Clear persisted snapshots so the new page load reads the latest records.
  const navigation = window.performance?.getEntriesByType?.('navigation')?.[0]
  if (navigation?.type === 'reload') {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(storagePrefix)) sessionStorage.removeItem(key)
  }
} catch { /* Storage may be unavailable. */ }

export function readCached(key, { persist = false } = {}) {
  let entry = entries.get(key)
  if (!entry && persist) {
    try { entry = JSON.parse(sessionStorage.getItem(storagePrefix + key)) } catch { /* Storage can be disabled. */ }
  }
  if (!entry || entry.expires <= Date.now()) {
    entries.delete(key)
    if (persist) { try { sessionStorage.removeItem(storagePrefix + key) } catch { /* Optional storage. */ } }
    return undefined
  }
  entries.set(key, entry)
  return entry.value
}

export function invalidateCached(key, { persist = false } = {}) {
  entries.delete(key)
  pending.delete(key)
  if (persist) {
    try { sessionStorage.removeItem(storagePrefix + key) } catch { /* Storage can be disabled. */ }
  }
}

export function invalidateCachedPrefix(prefix) {
  const keys = new Set([...entries.keys(), ...pending.keys()])
  try { for (const key of Object.keys(sessionStorage)) if (key.startsWith(storagePrefix + prefix)) keys.add(key.slice(storagePrefix.length)) } catch { /* Optional storage. */ }
  for (const key of keys) {
    if (key.startsWith(prefix)) invalidateCached(key, { persist: true })
  }
}

export function clearPrivateCache() {
  clearRouteRequests()
  for (const key of new Set([...entries.keys(), ...pending.keys()])) {
    if (key.startsWith('citizen:') || key.startsWith('cms:')) invalidateCached(key)
  }
}

export function cachedRequest(key, fetcher, { ttl = 60000, force = false, persist = false, coalesce = false } = {}) {
  if (coalesce && pending.has(key)) return pending.get(key)
  if (force) invalidateCached(key, { persist })
  if (pending.has(key)) return pending.get(key)
  const value = readCached(key, { persist })
  if (value !== undefined) return Promise.resolve(value)
  const request = Promise.resolve().then(fetcher).then(value => {
    // A request finishing after logout or a write must not repopulate the cache.
    if (pending.get(key) === request) {
      const entry = { value, expires: Date.now() + ttl }
      if (entries.size >= 200) entries.delete(entries.keys().next().value)
      entries.set(key, entry)
      if (persist) {
        try { sessionStorage.setItem(storagePrefix + key, JSON.stringify(entry)) } catch { /* Memory cache still works. */ }
      }
    }
    return value
  }).finally(() => { if (pending.get(key) === request) pending.delete(key) })
  pending.set(key, request)
  return request
}

export function retryAfterMilliseconds(response) {
  const value = response.headers.get('Retry-After')
  if (!value) return 0
  const seconds = Number(value)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? Math.max(0, timestamp - Date.now()) : 0
}

const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))

async function fetchJsonWithBackoff(url, options = {}) {
  const errorContext = options.errorContext || 'unknown'
  const maxAttempts = 1 // apiTransport owns bounded retries.
  const requestOptions = { ...options }
  delete requestOptions.cacheTtl
  delete requestOptions.persist
  delete requestOptions.force
  delete requestOptions.errorContext

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const cooldown = retryCooldowns.get(url) || 0
    if (cooldown > Date.now()) await wait(cooldown - Date.now())
    const response = await apiFetch(url, requestOptions)
    const retryAfter = retryAfterMilliseconds(response)
    if (response.status === 429) {
      const fallback = Math.min(5000, 250 * (2 ** attempt))
      const delay = Math.max(retryAfter, fallback) + Math.floor(Math.random() * 125)
      retryCooldowns.set(url, Date.now() + delay)
      if (retryCooldowns.size > 200) retryCooldowns.delete(retryCooldowns.keys().next().value)
      // A 429 is an explicit server-side back-pressure signal. Preserve the
      // cooldown for a later caller, but do not replay this request here: a
      // page load must not multiply the traffic the limiter is shedding.
    }
    const body = response.status === 204 ? null : await response.json().catch(() => ({}))
    if (!response.ok) {
      const publicError = normalizePublicError({ status: response.status, body, retryAfter: Math.ceil(retryAfter / 1000) }, errorContext)
      throw new ApiRequestError(publicError.message, response.status, body, publicError.retryAfter)
    }
    return body
  }
  throw new ApiRequestError('The service is temporarily unavailable.', 503)
}

export function cachedJson(url, options = {}) {
  const method = String(options.method || 'GET').toUpperCase()
  const cacheable = ['GET', 'HEAD'].includes(method) && isPublicApiRequest(url, method)
  const key = 'http:' + method + ':' + url
  const { cacheTtl = 300000, persist = true, force = false, coalesce = false } = options
  if (!cacheable) return fetchJsonWithBackoff(url, options)
  return cachedRequest(key, () => fetchJsonWithBackoff(url, options), { ttl: cacheTtl, persist, force, coalesce })
}
