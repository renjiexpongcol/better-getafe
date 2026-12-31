import { sqlText, tableRepository } from '../database/tableRepository.js'
import { createHash } from 'node:crypto'
import { getCmsPool } from './database.js'
import { cacheService } from './cacheService.js'
import { getLocalGetafePsgc, getPsgcSyncState } from './psgcSyncService.js'

const SOURCE_URL = 'https://www.philatlas.com/visayas/r07/bohol/getafe.html'
const SOURCE_KEY = 'philatlas_reference'
const FRESH_MS = 60 * 60 * 1000
const STALE_MS = 7 * 24 * 60 * 60 * 1000
const MAX_PAGE_BYTES = 4 * 1024 * 1024
let inFlight
let memorySnapshot

const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('en').replace(/[^a-z0-9]+/g, ' ').trim()

function decodeHtml(value) {
  return String(value || '').replace(/<[^>]*>/g, ' ').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_, entity) => {
    if (entity[0] === '#') {
      const hex = entity[1]?.toLowerCase() === 'x'
      const number = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10)
      return Number.isFinite(number) && number >= 0 && number <= 0x10ffff ? String.fromCodePoint(number) : ' '
    }
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' })[entity.toLowerCase()] || ' '
  }).replace(/\s+/g, ' ').trim()
}

function parseCount(value) {
  const normalized = decodeHtml(value).replace(/,/g, '').trim()
  if (!/^\d+$/.test(normalized)) return null
  const count = Number(normalized)
  return Number.isSafeInteger(count) ? count : null
}

export function parsePhilAtlasGetafe(html) {
  const table = String(html).match(/<table\b(?=[^>]*\bid=['"]lguTable['"])[^>]*>([\s\S]*?)<\/table>/i)?.[1]
  if (!table) throw new Error('PhilAtlas Getafe barangay table was not found.')
  const body = table.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i)?.[1] || table
  const records = []
  for (const [, row] of body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row.matchAll(/<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)>/gi)].map(match => match[1])
    if (cells.length < 4) continue
    const name = decodeHtml(cells[0])
    const population2020 = parseCount(cells[2])
    const population2015 = parseCount(cells[3])
    if (!name || /^getafe total$/i.test(name)) continue
    if (population2020 == null || population2015 == null) throw new Error('PhilAtlas returned an incomplete Getafe population record.')
    records.push({ name, populationData: [{ year: 2015, population: population2015 }, { year: 2020, population: population2020 }] })
  }
  const uniqueNames = new Set(records.map(record => normalize(record.name)))
  if (records.length !== 24 || uniqueNames.size !== 24) throw new Error('PhilAtlas Getafe snapshot did not contain exactly 24 unique barangays.')
  return records
}

async function downloadSnapshot() {
  const response = await fetch(SOURCE_URL, {
    headers: { Accept: 'text/html', 'User-Agent': 'BetterGetafePortal/1.0 (authorized geographic data synchronization)' },
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) { await response.body?.cancel().catch(() => {}); throw new Error(`PhilAtlas Getafe profile returned HTTP ${response.status}.`) }
  const contentType = (response.headers.get('content-type') || '').split(';')[0].toLowerCase()
  if (!contentType.includes('html')) { await response.body?.cancel().catch(() => {}); throw new Error('PhilAtlas Getafe profile returned an unexpected format.') }
  const declaredLength = Number(response.headers.get('content-length') || 0)
  if (declaredLength > MAX_PAGE_BYTES) { await response.body?.cancel().catch(() => {}); throw new Error('PhilAtlas Getafe profile exceeded the configured size limit.') }
  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.length > MAX_PAGE_BYTES) throw new Error('PhilAtlas Getafe profile exceeded the configured size limit.')
  const html = bytes.toString('utf8')
  const records = parsePhilAtlasGetafe(html)
  const checksum = createHash('sha256').update(JSON.stringify(records)).digest('hex')
  return { records, checksum, version: `PhilAtlas-${checksum.slice(0, 12)}`, sourceUrl: SOURCE_URL, retrievedAt: new Date().toISOString() }
}

async function getSnapshot() {
  if (memorySnapshot && Date.now() - memorySnapshot.cachedAt < FRESH_MS) return memorySnapshot.data
  if (inFlight) return inFlight
  inFlight = (async () => {
    try {
      const data = await cacheService.getOrSetStale('municipal-data', 'philatlas-getafe-v1', downloadSnapshot, { ttlSeconds: 3600, staleSeconds: 7 * 24 * 3600 })
      memorySnapshot = { data, cachedAt: Date.parse(data.retrievedAt) || Date.now() }
      return data
    } catch (error) {
      if (memorySnapshot && Date.now() - memorySnapshot.cachedAt < STALE_MS) return memorySnapshot.data
      throw error
    } finally { inFlight = null }
  })()
  return inFlight
}

export async function philAtlasFallbackStatus() {
  try {
    const pool = await getCmsPool()
    const sources = await tableRepository(pool, 'geo_data_sources').find({ select: ['source_key', 'enabled'], where: sqlText`source_key IN ('psa_psgc','philatlas_reference')` })
    const psa = sources.find(source => source.source_key === 'psa_psgc')
    const philAtlas = sources.find(source => source.source_key === SOURCE_KEY)
    const state = await getPsgcSyncState()
    const psaUnavailable = !psa?.enabled || !state || Boolean(state.last_error)
    return { psaUnavailable, philAtlasEnabled: Boolean(philAtlas?.enabled) }
  } catch {
    return { psaUnavailable: true, philAtlasEnabled: false }
  }
}

export async function getEffectiveGetafeBarangays() {
  const local = await getLocalGetafePsgc()
  const status = await philAtlasFallbackStatus()
  if (!status.psaUnavailable || !status.philAtlasEnabled) return local.map(record => ({
    ...record,
    sourceKey: 'psa_psgc',
    sourceName: 'Philippine Statistics Authority PSGC',
    sourceUrl: 'https://psa.gov.ph/classification/psgc',
  }))
  try {
    const snapshot = await getSnapshot()
    const localByName = new Map(local.map(record => [normalize(record.name), record]))
    return snapshot.records.map(record => {
      const official = localByName.get(normalize(record.name))
      return {
        ...(official || {}),
        id: official?.psgcCode || `philatlas:${normalize(record.name).replace(/ /g, '-')}`,
        psgcCode: official?.psgcCode || '',
        correspondenceCode: official?.correspondenceCode || '',
        name: record.name,
        geographicLevel: 'Bgy',
        populationData: record.populationData,
        sourceVersion: snapshot.version,
        sourceUrl: snapshot.sourceUrl,
        sourceName: 'PhilAtlas',
        sourceKey: SOURCE_KEY,
        syncedAt: snapshot.retrievedAt,
      }
    })
  } catch {
    return local.map(record => ({
      ...record,
      sourceKey: 'psa_psgc',
      sourceName: 'Philippine Statistics Authority PSGC (last verified snapshot)',
      sourceUrl: 'https://psa.gov.ph/classification/psgc',
    }))
  }
}
