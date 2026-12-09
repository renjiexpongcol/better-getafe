const apiBase = import.meta.env.VITE_GETAFE_PASS_API_URL?.trim().replace(/\/$/, '')

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

export async function apiRequest(user, path, { purpose, ...options } = {}) {
  if (!apiBase) throw new Error('Set VITE_GETAFE_PASS_API_URL to connect this portal to the Getafe Pass API.')
  const headers = new Headers(options.headers)
  headers.set('Authorization', `Bearer ${user.access_token}`)
  headers.set('Accept', 'application/json')
  if (purpose) headers.set('X-Processing-Purpose', purpose)
  if (options.body) headers.set('Content-Type', 'application/json')
  const response = await fetch(`${apiBase}/api/v1${path}`, { ...options, headers, cache: 'no-store' })
  if (response.status === 204) return { data: null, etag: response.headers.get('ETag') }
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(response.status, body.code, body.error || 'The request could not be completed.')
  return { data: body, etag: response.headers.get('ETag') }
}
