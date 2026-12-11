import { isPublicApiRequest } from './securitySurfaces.js'
import { publishContentChanged, publishDataChanged, publishLegalContentChanged } from './dataChanges.js'
import { createDeviceProof } from './deviceProof.js'
import { assertSecureApplicationTransport } from './secureTransport.js'

// Keep direct callers and shared transport on the same cookie/CSRF contract.
// Obtain a fresh token for each mutation so login, reset and MFA rotations
// cannot leave a cached token bound to a previous credential.
export async function securityFetch(input, options = {}) {
  const pathname = typeof input === 'string' ? input.split('?')[0] : ''
  const method = String(options.method || 'GET').toUpperCase()
  if (!pathname.startsWith('/api/')) return globalThis.fetch(input, options)
  assertSecureApplicationTransport()
  const publicRequest = isPublicApiRequest(pathname, method)
  const headers = new Headers(options.headers)
  if (publicRequest) headers.delete('Authorization')
  const credentials = publicRequest || headers.has('Authorization') ? 'omit' : options.credentials || 'include'
  if (!publicRequest) {
    try {
      const target = typeof input === 'string' ? input : input.url
      const url = new URL(target, globalThis.location?.origin || 'https://localhost')
      const proof = await createDeviceProof(method, `${url.pathname}${url.search}`)
      if (proof) headers.set('X-Getafe-Proof', proof)
    } catch { /* Unauthenticated and public requests do not have a device key. */ }
  }
  if (!publicRequest && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && credentials !== 'omit' && !headers.has('Authorization')) {
    const response = await globalThis.fetch('/api/auth/csrf', { credentials, signal: options.signal, cache: 'no-store', headers: { Accept: 'application/json' } })
    if (!response.ok) return response
    const data = await response.json()
    if (typeof data.token !== 'string') throw new Error('Request protection is temporarily unavailable.')
    headers.set('X-CSRF-Token', data.token)
  }
  const response = await globalThis.fetch(input, { ...options, headers, credentials })
  if (response.ok && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !publicRequest
    && !/^\/api\/(?:auth|portal-auth)\/renew\/?$/.test(pathname)) {
    if (/^\/api\/(?:admin\/)?news(?:\/|$)/.test(pathname)) publishContentChanged()
    else publishDataChanged()
    if (/^\/api\/admin\/public-content\/page-(?:privacy|terms|cookies)\/?$/.test(pathname)) publishLegalContentChanged()
  }
  return response
}
