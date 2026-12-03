import { analyzeBarangayGeoMetadata } from './aiManagement.js'

const timeout = () => new DOMException('AI service request timed out.', 'TimeoutError')

export async function analyzeGeographyMetadata(input, actor) {
  const baseUrl = String(process.env.AI_SERVICE_URL || '').trim()
  if (!baseUrl) return analyzeBarangayGeoMetadata(input, actor)

  const token = String(process.env.AI_SERVICE_TOKEN || '')
  if (!token) throw Object.assign(new Error('The AI service is not configured.'), { status: 503 })
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(timeout()), 25000)
  try {
    const serviceBase = baseUrl.replace(/\/+$/, '')
    const response = await fetch(new URL(`${serviceBase}/internal/geography/analyze`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        filename: String(input.filename || '').slice(0, 255),
        features: input.features,
        actor: { id: String(actor.id || '').slice(0, 128), ip: String(actor.ip || '').slice(0, 100) },
      }),
      signal: controller.signal,
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) {
      const status = response.status === 401 ? 503 : response.status
      throw Object.assign(new Error(status === 503 ? 'The AI service is unavailable.' : body.error || 'Geographic analysis is unavailable.'), { status })
    }
    return body
  } catch (error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError') throw Object.assign(new Error('The AI service did not respond in time.'), { status: 503 })
    if (Number.isInteger(error.status)) throw error
    throw Object.assign(new Error('The AI service is unavailable.'), { status: 503 })
  } finally {
    clearTimeout(timer)
  }
}
