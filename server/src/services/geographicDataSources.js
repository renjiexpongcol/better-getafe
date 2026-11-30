import { createHash } from 'node:crypto'
import { validatePsgcWorkbookResponse } from './psgcWorkbook.js'

const PSA_ORIGIN = 'https://psa.gov.ph'
const PSA_DIRECTORY = `${PSA_ORIGIN}/classification/psgc`
const MAX_DIRECTORY_BYTES = 4 * 1024 * 1024
const MAX_WORKBOOK_BYTES = 15 * 1024 * 1024

function boundedBuffer(response, limit, label) {
  const length = Number(response.headers.get('content-length') || 0)
  if (length > limit) throw new Error(`${label} exceeds the configured size limit.`)
  return response.arrayBuffer().then(buffer => {
    if (buffer.byteLength > limit) throw new Error(`${label} exceeds the configured size limit.`)
    return Buffer.from(buffer)
  })
}

function findLatestWorkbook(html) {
  const matches = new Map()
  for (const anchor of String(html).matchAll(/<a\b[^>]*href\s*=\s*(["'])([^"']+)\1[^>]*>/gi)) {
    const href = anchor[2].replaceAll('&amp;', '&')
    let url
    try { url = new URL(href, PSA_ORIGIN) } catch { continue }
    const release = url.pathname.match(/^\/system\/files\/scd\/PSGC-([1-4])Q-(20\d{2})-Publication-Datafile\.xlsx$/i)
    if (url.hostname !== 'psa.gov.ph' || url.protocol !== 'https:' || !release) continue
    const version = `Q${release[1]}_${release[2]}`
    matches.set(Number(release[2]) * 10 + Number(release[1]), { version, url: url.href })
  }
  return [...matches.entries()].sort((a, b) => b[0] - a[0])[0]?.[1] || null
}

export async function discoverLatestPsaPsgc({ etag = '', lastModified = '', timeoutMs = 12000 } = {}) {
  const headers = { Accept: 'text/html', 'User-Agent': 'BetterGetafePortal/1.0 (+https://better-getafe.vercel.app; municipal PSGC synchronization)' }
  if (etag) headers['If-None-Match'] = etag
  if (lastModified) headers['If-Modified-Since'] = lastModified
  const response = await fetch(PSA_DIRECTORY, { headers, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) })
  if (response.status === 304) return { notModified: true, etag, lastModified, url: '', version: '' }
  if (!response.ok) { await response.body?.cancel().catch(() => {}); throw new Error(`PSA PSGC publication page returned HTTP ${response.status}.`) }
  const contentType = (response.headers.get('content-type') || '').split(';')[0].toLowerCase()
  if (!contentType.includes('html')) { await response.body?.cancel().catch(() => {}); throw new Error('PSA PSGC publication page returned an unexpected format.') }
  const html = (await boundedBuffer(response, MAX_DIRECTORY_BYTES, 'PSA PSGC publication page')).toString('utf8')
  const workbook = findLatestWorkbook(html)
  if (!workbook) throw new Error('No quarterly PSA PSGC publication workbook was found on the official page.')
  return { ...workbook, notModified: false, etag: response.headers.get('etag') || '', lastModified: response.headers.get('last-modified') || '' }
}

export async function downloadPsaPsgcWorkbook({ url, version, timeoutMs = 18000 } = {}) {
  const validatedUrl = new URL(url)
  if (validatedUrl.protocol !== 'https:' || validatedUrl.hostname !== 'psa.gov.ph' || !/^\/system\/files\/scd\/PSGC-[1-4]Q-20\d{2}-Publication-Datafile\.xlsx$/i.test(validatedUrl.pathname)) {
    throw new Error('The configured PSGC workbook URL is not an official PSA quarterly publication.')
  }
  const response = await fetch(validatedUrl, {
    headers: { Accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/octet-stream', 'User-Agent': 'BetterGetafePortal/1.0 (+https://better-getafe.vercel.app; municipal PSGC synchronization)' },
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) { await response.body?.cancel().catch(() => {}); throw new Error(`PSA PSGC workbook returned HTTP ${response.status}.`) }
  const bytes = await boundedBuffer(response, MAX_WORKBOOK_BYTES, 'PSA PSGC workbook')
  const records = validatePsgcWorkbookResponse({ bytes, contentType: response.headers.get('content-type'), finalUrl: response.url || validatedUrl.href, version })
  return { records, version, url: validatedUrl.href, checksum: createHash('sha256').update(bytes).digest('hex'), contentLength: bytes.length }
}

export const geographicSourceAdapters = Object.freeze({
  psaPsgc: Object.freeze({ sourceKey: 'psa_psgc', label: 'Philippine Statistics Authority PSGC', authorityRank: 1, discover: discoverLatestPsaPsgc, download: downloadPsaPsgcWorkbook }),
  osm: Object.freeze({ sourceKey: 'osm', label: 'OpenStreetMap', authorityRank: 5, enabled: false, reason: 'No verified Getafe boundary or licensed extract has been configured for bounded Overpass imports.' }),
  philAtlas: Object.freeze({ sourceKey: 'philatlas_reference', label: 'PhilAtlas Getafe profile', authorityRank: 4, enabled: true, referenceOnly: false, reason: 'Authorized for use as the barangay data fallback when the PSA PSGC source is disabled or unavailable.' }),
})
