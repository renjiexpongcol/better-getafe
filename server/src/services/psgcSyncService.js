import { logger } from './logger.js';
import { sqlNow, sqlText, tableRepository } from '../database/tableRepository.js'
import { createHash } from 'node:crypto'
import { getCmsPool } from './database.js'
import { cacheService } from './cacheService.js'
import { geographicSourceAdapters } from './geographicDataSources.js'

const MUNICIPALITY_CODE = '0701226000'
const SOURCE_URL = 'https://psa.gov.ph/classification/psgc'
let syncInFlight

const normalizeName = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('en').replace(/[^a-z0-9]+/g, ' ').trim()

export async function getLocalGetafePsgc() {
  try {
    const pool = await getCmsPool()
    let rows
    try {
      ;rows = await tableRepository(pool, 'psgc_barangay_reference').find({ select: ['psgc_code', 'municipality_code', 'correspondence_code', 'area_name', 'geographic_level', 'urban_rural', 'old_name', 'source_version', 'population_data', 'synced_at'], where: { municipality_code: MUNICIPALITY_CODE, active: true }, order: { area_name: 'ASC' } })
    } catch (error) {
      if (error?.code !== '42703') throw error
      ;rows = await tableRepository(pool, 'psgc_barangay_reference').find({ select: ['psgc_code', 'municipality_code', 'correspondence_code', 'area_name', 'geographic_level', 'urban_rural', 'old_name', 'source_version', 'population_data', 'synced_at'], where: { municipality_code: MUNICIPALITY_CODE }, order: { area_name: 'ASC' } })
    }
    return rows.map(row => ({
      psgcCode: row.psgc_code,
      municipalityCode: row.municipality_code,
      correspondenceCode: row.correspondence_code,
      name: row.area_name,
      geographicLevel: row.geographic_level,
      urbanRural: row.urban_rural,
      oldName: row.old_name,
      sourceVersion: row.source_version,
      populationData: Array.isArray(row.population_data) ? row.population_data : [],
      syncedAt: row.synced_at,
    }))
  } catch {
    // The public barangay catalogue remains available if the optional PSGC
    // snapshot migration has not yet been applied in a deployment.
    return []
  }
}

export async function getPsgcSyncState() {
  try {
    const pool = await getCmsPool()
    const rows = await tableRepository(pool, 'psgc_sync_state').find({ select: ['source_version', 'requested_version', 'record_count', 'snapshot_at', 'last_attempt_at', 'last_success_at', 'last_error', 'source_url', 'source_etag', 'source_last_modified', 'source_checksum'], where: { dataset_key: 'getafe_barangays' } })
    return rows[0] || null
  } catch {
    try {
      const pool = await getCmsPool()
      const rows = await tableRepository(pool, 'psgc_sync_state').find({ select: ['source_version', 'requested_version', 'record_count', 'snapshot_at', 'last_attempt_at', 'last_success_at', 'last_error'], where: { dataset_key: 'getafe_barangays' } })
      return rows[0] || null
    } catch { return null }
  }
}

export async function syncGetafePsgc({ force = false, budgetMs = 35000 } = {}) {
  if (syncInFlight) return syncInFlight
  syncInFlight = (async () => {
    const attemptedAt = new Date()
    let pool
    let requestedVersion = ''
    try {
      pool = await getCmsPool()
      const legacyStateRows = await tableRepository(pool, 'psgc_sync_state').find({ select: ['source_version', 'requested_version', 'record_count'], where: { dataset_key: 'getafe_barangays' } })
      let state = legacyStateRows?.[0]
      let capabilities
      let snapshotRows
      try { snapshotRows = await pool.execute('SELECT COUNT(*)::int AS count FROM psgc_barangay_reference WHERE municipality_code=? AND active=TRUE', [MUNICIPALITY_CODE]) }
      catch (error) {
        if (error?.code !== '42703') throw error
        snapshotRows = await pool.execute('SELECT COUNT(*)::int AS count FROM psgc_barangay_reference WHERE municipality_code=?', [MUNICIPALITY_CODE])
      }
      const snapshotCount = Number(snapshotRows[0]?.[0]?.count || 0)
      let snapshotIsValid = snapshotCount === 24 && Number(state?.record_count) === 24
      // Most calls happen during application startup. Serve a complete saved
      // snapshot without hitting PSA or writing to PostgreSQL; scheduled and
      // administrator refreshes explicitly bypass this fast path.
      if (snapshotIsValid && !force) return { configured: true, synced: false, cached: true, version: state.source_version, requestedVersion: state.requested_version || state.source_version, activeVersion: state.source_version, recordCount: snapshotCount }
      const [capabilityRows] = await pool.execute(`SELECT
        EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='psgc_barangay_reference' AND column_name='active') AS has_active,
        EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='psgc_sync_state' AND column_name='source_etag') AS has_source_metadata,
        to_regclass('public.geo_data_sources') IS NOT NULL AS has_hub`)
      capabilities = capabilityRows[0] || {}
      const stateColumns = ['source_version', 'requested_version', 'record_count', ...(capabilities.has_source_metadata ? ['source_url', 'source_etag', 'source_last_modified', 'source_checksum'] : [])]
      const stateRows = await tableRepository(pool, 'psgc_sync_state').find({ select: stateColumns, where: { dataset_key: 'getafe_barangays' } })
      state = stateRows?.[0] || state
      snapshotIsValid = snapshotCount === 24 && Number(state?.record_count) === 24
      const timeRemaining = () => budgetMs - (Date.now() - attemptedAt.getTime())
      const adapter = geographicSourceAdapters.psaPsgc
      const discovered = await adapter.discover({ etag: state?.source_etag, lastModified: state?.source_last_modified, timeoutMs: Math.min(12000, timeRemaining()) })
      if (discovered.notModified && snapshotIsValid) return { configured: true, synced: false, cached: true, version: state.source_version, requestedVersion: state.requested_version || state.source_version, activeVersion: state.source_version, recordCount: snapshotCount }
      const version = discovered.version
      requestedVersion = version
      if (!version || !discovered.url) throw new Error('The PSA PSGC source did not identify a current publication.')
      if (snapshotIsValid && state.source_version === version && !force) {
        await tableRepository(pool, 'psgc_sync_state').update({ dataset_key: 'getafe_barangays' }, { requested_version: version, source_url: discovered.url, source_etag: discovered.etag, source_last_modified: discovered.lastModified, last_attempt_at: attemptedAt })
        return { configured: true, synced: false, cached: true, version, requestedVersion: version, activeVersion: version, recordCount: snapshotCount }
      }
      const downloaded = await adapter.download({ url: discovered.url, version, timeoutMs: Math.max(1000, Math.min(18000, timeRemaining())) })
      const records = downloaded.records.sort((a, b) => a.areaName.localeCompare(b.areaName, 'en'))
      logger.info(`[PSGC] Official workbook validated for ${version}; records=${records.length}; checksum=${downloaded.checksum.slice(0, 16)}.`)

      const connection = await pool.getConnection()
      try {
        await connection.beginTransaction()
        if (capabilities.has_active) await tableRepository(connection, 'psgc_barangay_reference').update({ municipality_code: MUNICIPALITY_CODE }, { active: false })
        for (const record of records) {
          const details = {
            municipality_code: MUNICIPALITY_CODE, correspondence_code: record.correspondenceCode, area_name: record.areaName, geographic_level: record.geographicLevel, urban_rural: record.urbanRural,
            old_name: record.oldName, source_version: version, population_data: JSON.stringify(record.populationData), raw_payload: JSON.stringify(record.rawPayload), synced_at: sqlNow,
            ...(capabilities.has_active && { active: true }),
          }
          await tableRepository(connection, 'psgc_barangay_reference').insert({ psgc_code: record.psgcCode, ...details }, { conflict: ['psgc_code'], overwrite: Object.keys(details) })
        }
        if (capabilities.has_hub) {
          const jobRows = await tableRepository(connection, 'geo_import_jobs').insert({ source_key: 'psa_psgc', operation: 'sync', status: 'running', requested_version: version, source_url: discovered.url, checksum_sha256: downloaded.checksum, total_records: records.length, accepted_records: records.length, started_at: sqlNow }, { returning: ['id'] })
          const jobId = jobRows[0].id
          await tableRepository(connection, 'geo_source_versions').insert({ source_key: 'psa_psgc', version, source_url: discovered.url, retrieved_at: sqlNow, checksum_sha256: downloaded.checksum, record_count: records.length, license_name: 'PSA publication terms (verify for each dataset)', metadata: JSON.stringify({ etag: discovered.etag || '', lastModified: discovered.lastModified || '' }) }, { conflict: ['source_key', 'version', 'checksum_sha256'] })
          const municipalityRows = await tableRepository(connection, 'geo_entities').find({ select: ['id'], where: { entity_type: 'municipality', official_code: MUNICIPALITY_CODE, status: 'active' }, take: 1 })
          const municipalityId = municipalityRows[0]?.id || '07012260-0000-4000-8000-000000000000'
          const seenCodes = records.map(record => record.psgcCode)
          const discontinued = await tableRepository(connection, 'geo_entities').update([{ entity_type: 'barangay', parent_id: municipalityId, status: 'active' }, sqlText`official_code <> ALL(${seenCodes}::text[])`], { status: 'discontinued', updated_at: sqlNow }, { returning: ['id', 'official_code', 'name'] })
          for (const entity of discontinued) await tableRepository(connection, 'geo_entity_history').insert({ entity_id: entity.id, official_code: entity.official_code, name: entity.name, status: 'discontinued', source_key: 'psa_psgc', source_version: version })
          await tableRepository(connection, 'geo_data_observations').update([{ source_key: 'psa_psgc', status: 'published' }, sqlText`entity_id IN (SELECT id FROM geo_entities WHERE entity_type='barangay' AND parent_id=${municipalityId})`, { field_key: 'population' }, sqlText`source_version<>${version}`], { status: 'superseded' })
          for (const record of records) {
            const existingRows = await tableRepository(connection, 'geo_entities').find({ select: ['id', 'official_code', 'name', 'correspondence_code'], where: [{ entity_type: 'barangay' }, sqlText`(official_code=${record.psgcCode} OR correspondence_code=${record.correspondenceCode})`], order: sqlText`(correspondence_code=${record.correspondenceCode}) DESC`, take: 1 })
            const existing = existingRows[0]
            if (existing && (existing.official_code !== record.psgcCode || existing.name !== record.areaName)) {
              await tableRepository(connection, 'geo_entity_history').insert({ entity_id: existing.id, official_code: existing.official_code, name: existing.name, status: 'renamed', source_key: 'psa_psgc', source_version: state?.source_version || '', source_record_id: existing.official_code || '' })
              await tableRepository(connection, 'geo_data_revisions').insert({ entity_id: existing.id, action: 'psgc_update', before_data: JSON.stringify({ code: existing.official_code, name: existing.name }), after_data: JSON.stringify({ code: record.psgcCode, name: record.areaName }), source_key: 'psa_psgc', source_version: version })
            }
            const slug = record.areaName.toLocaleLowerCase('en').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), properties = JSON.stringify({ urbanRural: record.urbanRural, oldName: record.oldName })
            // geo_entities has two partial unique indexes (active official_code, barangay correspondence_code), so no single
            // ON CONFLICT target covers both: update the row found above by id, or insert when there is none.
            const entity = { official_code: record.psgcCode, correspondence_code: record.correspondenceCode, parent_id: municipalityId, name: record.areaName, slug, status: 'active' }
            const entityRows = existing
              ? await tableRepository(connection, 'geo_entities').update([{ id: existing.id, entity_type: 'barangay' }, sqlText`(correspondence_code IS NULL OR ${record.correspondenceCode}::text IS NULL OR correspondence_code=${record.correspondenceCode}::text)`], { ...entity, properties: sqlText`properties || ${properties}::jsonb`, updated_at: sqlNow }, { returning: ['id'] })
              : await tableRepository(connection, 'geo_entities').insert({ entity_type: 'barangay', ...entity, properties }, { returning: ['id'] })
            const entityId = entityRows[0]?.id || existing?.id
            if (!entityId) throw new Error(`Could not reconcile official PSGC record ${record.psgcCode}.`)
            if (record.oldName && normalizeName(record.oldName) !== normalizeName(record.areaName)) await tableRepository(connection, 'geo_entity_aliases').insert({ entity_id: entityId, alias: record.oldName, alias_type: 'historical', source_key: 'psa_psgc', verified: true }, { conflict: ['entity_id', 'alias'], overwrite: ['alias_type', 'source_key', 'verified'] })
            await tableRepository(connection, 'geo_source_records').insert({ job_id: jobId, source_key: 'psa_psgc', source_identifier: record.psgcCode, official_code: record.psgcCode, correspondence_code: record.correspondenceCode, entity_id: entityId, payload: JSON.stringify(record.rawPayload), payload_checksum: createHash('sha256').update(JSON.stringify(record.rawPayload)).digest('hex') }, { conflict: ['job_id', 'source_identifier'] })
            for (const population of record.populationData) {
              await tableRepository(connection, 'geo_data_observations').insert(
                { entity_id: entityId, field_key: 'population', value: JSON.stringify(population.population), source_key: 'psa_psgc', source_identifier: record.psgcCode, source_url: discovered.url, source_version: version, reference_period: String(population.year), license_name: 'PSA publication terms (verify for each dataset)', status: 'published', published_at: sqlNow },
                { conflict: ['entity_id', 'field_key', 'source_key', 'source_version', 'reference_period'], overwrite: ['value', 'source_url', 'status', 'published_at'] },
              )
            }
          }
          await tableRepository(connection, 'geo_import_jobs').update({ id: jobId }, { status: 'succeeded', completed_at: sqlNow, updated_at: sqlNow })
        }
        const syncState = {
          source_version: version, requested_version: version, record_count: records.length, snapshot_at: sqlNow, last_attempt_at: attemptedAt, last_success_at: sqlNow, last_error: '',
          ...(capabilities.has_source_metadata && { source_url: discovered.url, source_etag: discovered.etag, source_last_modified: discovered.lastModified, source_checksum: downloaded.checksum }),
        }
        await tableRepository(connection, 'psgc_sync_state').insert({ dataset_key: 'getafe_barangays', ...syncState }, { conflict: ['dataset_key'], overwrite: Object.keys(syncState) })
        await connection.commit()
      } catch (error) {
        await connection.rollback().catch(() => {})
        throw error
      } finally { connection.release() }

      await cacheService.invalidate('barangays-public-v2')
      return { configured: true, synced: true, version, requestedVersion: version, activeVersion: version, recordCount: records.length, checksum: downloaded.checksum }
    } catch (error) {
      const failureMessage = String(error?.message || 'PSA sync failed').replace(/[\r\n\t]/g, ' ').slice(0, 240)
      const [metadataRows] = pool ? await pool.execute("SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='psgc_sync_state' AND column_name='source_etag') AS ready") : [[]]
      if (pool) {
        const saved = metadataRows?.[0]?.ready ? sqlText`municipality_code=${MUNICIPALITY_CODE} AND active=TRUE` : sqlText`municipality_code=${MUNICIPALITY_CODE}`
        await tableRepository(pool, 'psgc_sync_state').insert({
          dataset_key: 'getafe_barangays',
          source_version: sqlText`COALESCE((SELECT source_version FROM psgc_barangay_reference WHERE ${saved} ORDER BY synced_at DESC LIMIT 1),'')`,
          requested_version: requestedVersion,
          record_count: sqlText`(SELECT COUNT(*) FROM psgc_barangay_reference WHERE ${saved})`,
          snapshot_at: sqlText`COALESCE((SELECT MAX(synced_at) FROM psgc_barangay_reference WHERE ${saved}),CURRENT_TIMESTAMP)`,
          last_attempt_at: attemptedAt, last_error: failureMessage,
        }, { conflict: ['dataset_key'], overwrite: ['requested_version', 'record_count', 'last_attempt_at', 'last_error'] }).catch(() => {})
      }
      const state = await getPsgcSyncState()
      const activeVersion = state?.source_version || 'unknown'
      const localSnapshot = await getLocalGetafePsgc()
      const recordCount = localSnapshot.length
      console.error(`[PSGC] Refresh failed; requested=${requestedVersion || 'latest'}; active=${activeVersion}; reason=${failureMessage}`)
      return { configured: true, synced: false, snapshotAvailable: recordCount === 24, recordCount, version: requestedVersion, requestedVersion, activeVersion, error: `Could not check for a newer PSA release. The active local snapshot is ${activeVersion} (${recordCount} barangays). ${failureMessage}` }
    } finally { syncInFlight = null }
  })()
  return syncInFlight
}

export function enrichWithPsgc(item, reference) {
  if (!reference) return item
  const existingResearch = item.researchData && typeof item.researchData === 'object' ? item.researchData : {}
  const populationData = new Map()
  for (const row of [...(Array.isArray(reference.populationData) ? reference.populationData : []), ...(Array.isArray(existingResearch.populationData) ? existingResearch.populationData : [])]) {
    if (Number.isInteger(Number(row?.year)) && Number.isFinite(Number(row?.population))) populationData.set(Number(row.year), { year: Number(row.year), population: Number(row.population) })
  }
  const population2024 = existingResearch.population2024 ?? populationData.get(2024)?.population
  const classification = reference.urbanRural || existingResearch.classification || 'barangay'
  const autoDescription = existingResearch.psgcProfileAuto === true
    ? `Barangay ${reference.name} is officially listed by the Philippine Statistics Authority as a ${classification.toLowerCase()} barangay in Getafe, Bohol (PSGC code ${reference.psgcCode}). ${population2024 != null ? `The 2024 Census of Population recorded ${Number(population2024).toLocaleString('en-PH')} residents. ` : ''}The PSA PSGC record confirms the barangay's official name and administrative classification but does not explain the origin or meaning of its name. That local history needs confirmation from barangay or municipal records.`
    : item.description
  return {
    ...item,
    description: autoDescription,
    researchData: {
      ...existingResearch,
      ...(population2024 != null ? { population2024: Number(population2024) } : {}),
      classification: reference.urbanRural || existingResearch.classification,
      psgcData: {
        psgcCode: reference.psgcCode,
        correspondenceCode: reference.correspondenceCode,
        geographicLevel: reference.geographicLevel,
        urbanRural: reference.urbanRural,
        sourceVersion: reference.sourceVersion,
        syncedAt: reference.syncedAt,
        sourceUrl: SOURCE_URL,
        populationData: [...populationData.values()].sort((a, b) => a.year - b.year),
      },
    },
  }
}

export { normalizeName }
