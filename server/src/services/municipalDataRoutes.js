import { sqlNow, sqlText, tableRepository } from '../database/tableRepository.js'
import { noteCause } from './diagnostics.js'
import crypto from 'node:crypto'
import express from 'express'
import { getCmsPool } from './database.js'
import { actionThrottle } from './authSecurity.js'
import { resolveClient } from './trafficProtection.js'
import { publicCacheHeaders } from './publicCache.js'
import { syncGetafePsgc, getPsgcSyncState, getLocalGetafePsgc } from './psgcSyncService.js'
import { geographicSourceAdapters } from './geographicDataSources.js'
import { hasAccess } from './authorizationService.js'
import { getEffectiveGetafeBarangays, philAtlasFallbackStatus } from './philAtlasFallback.js'
import { config } from '../config/index.js'
import { sendContactAcknowledgement, sendEmail } from './email.js'
import { uploadObject, deleteObject } from './storage.js'

const validUuid = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''))
const positiveInt = (value, fallback, maximum) => Math.max(1, Math.min(maximum, Number.parseInt(value, 10) || fallback))
const PHILATLAS_GETAFE_URL = 'https://www.philatlas.com/visayas/r07/bohol/getafe.html'
const safeHttpsUrl = value => {
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : '' } catch { return '' }
}

async function hubAvailable(pool) {
  const [rows] = await pool.execute("SELECT to_regclass('public.geo_entities') IS NOT NULL AS ready")
  return Boolean(rows[0]?.ready)
}

function sendPublic(res, key, value) {
  publicCacheHeaders(res, key, 300)
  return res.json(value)
}

async function listGeography({ type, parentCode = '', query = '', limit = 100, offset = 0 }) {
  const pool = await getCmsPool()
  if (!await hubAvailable(pool)) {
    if (type !== 'barangay' && type !== 'municipality') return { items: [], pagination: { limit, offset, total: 0 } }
    const rows = await getEffectiveGetafeBarangays()
    const filtered = type === 'barangay'
      ? rows.filter(item => item.geographicLevel === 'Bgy').map(item => ({ id: item.id || item.psgcCode, entity_type: 'barangay', official_code: item.psgcCode, correspondence_code: item.correspondenceCode, name: item.name, slug: item.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), status: 'active', properties: { urbanRural: item.urbanRural, oldName: item.oldName }, sourceKey: item.sourceKey, sourceName: item.sourceName, sourceVersion: item.sourceVersion, sourceUrl: item.sourceUrl }))
      : [{ id: '07012260-0000-4000-8000-000000000000', entity_type: 'municipality', official_code: '0701226000', correspondence_code: '071226000', name: 'Getafe', slug: 'getafe', status: 'active', properties: { province: 'Bohol', region: 'Central Visayas' }, sourceUrl: 'https://psa.gov.ph/classification/psgc' }]
    const found = query ? filtered.filter(item => `${item.name} ${item.official_code || ''}`.toLowerCase().includes(query.toLowerCase())) : filtered
    return { items: found.slice(offset, offset + limit), pagination: { limit, offset, total: found.length } }
  }
  if (type === 'barangay' && (!parentCode || parentCode === '0701226000')) {
    const { psaUnavailable, philAtlasEnabled } = await philAtlasFallbackStatus()
    if (psaUnavailable && philAtlasEnabled) {
      const records = await getEffectiveGetafeBarangays()
      if (records.some(record => record.sourceKey === 'philatlas_reference')) {
        const officialRows = await tableRepository(pool, 'geo_entities').find({ select: ['id', 'official_code', 'correspondence_code', 'name'], where: [{ entity_type: 'barangay' }, sqlText`parent_id=(SELECT id FROM geo_entities WHERE official_code='0701226000' AND status='active' LIMIT 1)`, { status: 'active' }] })
        const officialByName = new Map(officialRows.map(item => [item.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), item]))
        const items = records.filter(record => record.geographicLevel === 'Bgy').map(record => {
          const normalized = record.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
          const official = officialByName.get(normalized)
          const slug = record.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
          return { id: official?.id || record.id, entity_type: 'barangay', official_code: record.psgcCode || official?.official_code || '', correspondence_code: record.correspondenceCode || official?.correspondence_code || '', name: record.name, slug, status: 'active', sourceKey: record.sourceKey, sourceName: record.sourceName, sourceVersion: record.sourceVersion, sourceUrl: record.sourceUrl, populationData: record.populationData }
        }).filter(item => !query || `${item.name} ${item.official_code} ${item.correspondence_code}`.toLowerCase().includes(query.toLowerCase()))
        return { items: items.slice(offset, offset + limit), pagination: { limit, offset, total: items.length } }
      }
    }
  }
  const allowed = new Set(['region','province','city','municipality','barangay','district','sub_municipality'])
  if (!allowed.has(type)) return { items: [], pagination: { limit, offset, total: 0 } }
  const values = [type]
  const where = ["entity.entity_type=?", "entity.status='active'"]
  if (parentCode) { where.push('entity.parent_id=(SELECT id FROM geo_entities WHERE official_code=? AND status=\'active\' LIMIT 1)'); values.push(parentCode) }
  if (query) { where.push('(entity.name ILIKE ? OR entity.official_code ILIKE ? OR entity.correspondence_code ILIKE ? OR EXISTS (SELECT 1 FROM geo_entity_aliases alias WHERE alias.entity_id=entity.id AND alias.alias ILIKE ?))'); values.push(`%${query}%`, `%${query}%`, `%${query}%`, `%${query}%`) }
  const [countRows] = await pool.execute(`SELECT COUNT(*)::int AS total FROM geo_entities entity WHERE ${where.join(' AND ')}`, values)
  const [rows] = await pool.execute(`SELECT entity.id,entity.entity_type,entity.official_code,entity.correspondence_code,entity.parent_id,entity.name,entity.slug,
    entity.status,entity.latitude,entity.longitude,entity.coordinates_source,entity.properties,
    parent.name AS parent_name,parent.official_code AS parent_code
    FROM geo_entities entity LEFT JOIN geo_entities parent ON parent.id=entity.parent_id
    WHERE ${where.join(' AND ')}
    ORDER BY entity.name COLLATE "C" LIMIT ? OFFSET ?`, [...values, limit, offset])
  return { items: rows, pagination: { limit, offset, total: Number(countRows[0]?.total || 0) } }
}

async function publicOverview() {
  const pool = await getCmsPool()
  if (!await hubAvailable(pool)) {
    const barangays = await getEffectiveGetafeBarangays()
    return { municipality: { name: 'Getafe', province: 'Bohol', region: 'Central Visayas', psgcCode: '0701226000' }, barangayCount: barangays.length, population: null, source: { name: barangays[0]?.sourceName || 'Philippine Statistics Authority PSGC', url: barangays[0]?.sourceUrl || 'https://psa.gov.ph/classification/psgc', version: barangays[0]?.sourceVersion || null }, updatedAt: barangays[0]?.syncedAt || null, limitations: ['Municipal population and area are not shown unless a verified published observation is available.'] }
  }
  const entityRows = await tableRepository(pool, 'geo_entities').find({ select: ['id', 'official_code', 'name', 'properties', 'updated_at'], where: { entity_type: 'municipality', official_code: '0701226000', status: 'active' }, take: 1 })
  const entity = entityRows[0]
  if (!entity) throw new Error('The published Getafe municipal profile is not available yet.')
  const barangayRows = await tableRepository(pool, 'geo_entities').find({ select: [sqlText`COUNT(*)::int AS count`], where: { entity_type: 'barangay', parent_id: entity.id, status: 'active' } })
  const observationRows = await tableRepository(pool, 'geo_data_observations').find({ as: 'observation', select: [sqlText`observation.field_key`, sqlText`observation.value`, sqlText`observation.reference_period`, sqlText`observation.source_key`, sqlText`source.name AS source_name`, sqlText`observation.source_url`, sqlText`observation.source_version`, sqlText`observation.published_on`, sqlText`observation.published_at`, sqlText`observation.license_name`], join: [{ inner: 'geo_data_sources', as: 'source', on: sqlText`observation.source_key = source.source_key` }], distinct: sqlText`observation.field_key,observation.reference_period`, where: [sqlText`observation.entity_id=${entity.id}`, sqlText`observation.status='published'`, sqlText`observation.field_key <> 'contact_information'`], order: sqlText`observation.field_key,observation.reference_period,observation.created_at DESC` })
  return { municipality: { name: entity.name, province: entity.properties?.province || null, region: entity.properties?.region || null, psgcCode: entity.official_code, latitude: entity.latitude, longitude: entity.longitude }, barangayCount: Number(barangayRows[0]?.count || 0), observations: observationRows, updatedAt: entity.updated_at, limitations: ['Figures without a verified published observation are omitted. Map coordinates are omitted until an authorized source is recorded.'] }
}

const communityFields = new Set(['name','description','historical_notes','facility_type','address','website','hours','accessibility','contact_information','service_information','landmark_type'])
const submissionCategories = new Set(['geographic_correction','barangay_information','facility','landmark','coordinate','history','contact','photo','accessibility','duplicate','dataset_improvement','other'])
const transitions = new Set(['under_review','additional_information_required','verified','approved','published','rejected','duplicate','archived'])
const allowedTransitions = {
  submitted: new Set(['under_review','rejected','duplicate','archived']),
  pending_review: new Set(['under_review','rejected','duplicate','archived']),
  under_review: new Set(['additional_information_required','verified','rejected','duplicate','archived']),
  additional_information_required: new Set(['under_review','verified','rejected','duplicate','archived']),
  verified: new Set(['approved','under_review','rejected','duplicate','archived']),
  approved: new Set(['published','under_review','rejected','archived']),
}
const reviewActions = { under_review: 'assign', additional_information_required: 'request_information', verified: 'verify', approved: 'approve', published: 'publish', rejected: 'reject', duplicate: 'duplicate', archived: 'archive' }

async function publishContribution(connection, submission, actorId) {
  if (!['verified','approved'].includes(submission.status)) throw Object.assign(new Error('A contribution must be verified or approved before publication.'), { status: 409 })
  const data = submission.proposed_data && typeof submission.proposed_data === 'object' ? submission.proposed_data : {}
  const fields = Object.entries(data).filter(([field, value]) => communityFields.has(field) && value !== null && value !== '')
  if (!fields.length) throw Object.assign(new Error('The contribution has no publishable fields.'), { status: 422 })
  let entityId = submission.entity_id
  const createsPlace = submission.category === 'facility' || submission.category === 'landmark'
  if (createsPlace) {
    if (!String(data.name || '').trim()) throw Object.assign(new Error('A facility or landmark needs a name before it can be published.'), { status: 422 })
    if (!entityId) throw Object.assign(new Error('Select the barangay related to this facility or landmark.'), { status: 422 })
  }
  if (!entityId && !createsPlace) throw Object.assign(new Error('Select the barangay or geographic record related to this contribution.'), { status: 422 })
  const conflicts = []
  for (const [field, value] of fields) {
    if (!entityId) continue
    const existing = await tableRepository(connection, 'geo_data_observations').find({ as: 'observation', select: [sqlText`observation.id`, sqlText`observation.value`, sqlText`source.authority_rank`], join: [{ inner: 'geo_data_sources', as: 'source', on: sqlText`observation.source_key = source.source_key` }], where: [sqlText`observation.entity_id=${entityId}`, sqlText`observation.field_key=${field}`, sqlText`observation.status='published'`, sqlText`source.authority_rank < 6`], order: sqlText`source.authority_rank,observation.created_at DESC`, take: 1 })
    if (existing.length && JSON.stringify(existing[0].value) !== JSON.stringify(value)) {
      conflicts.push({ field, existingId: existing[0].id, existingValue: existing[0].value, incomingValue: value })
    }
  }
  if (conflicts.length) {
    for (const conflict of conflicts) await tableRepository(connection, 'geo_data_conflicts').insert({ entity_id: entityId, field_key: conflict.field, existing_observation_id: conflict.existingId, existing_value: JSON.stringify(conflict.existingValue), incoming_value: JSON.stringify(conflict.incomingValue), incoming_submission_id: submission.id, status: 'open' }, { conflict: true })
    return { entityId, conflict: conflicts.map(item => item.field).join(',') }
  }
  if (createsPlace) {
    const name = String(data.name).trim().slice(0, 180)
    const type = submission.category === 'facility' ? 'facility' : 'landmark'
    const lat = submission.latitude == null ? null : Number(submission.latitude)
    const lng = submission.longitude == null ? null : Number(submission.longitude)
    const inserted = await tableRepository(connection, 'geo_entities').insert({ entity_type: type, parent_id: entityId, name, slug: name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''), status: 'active', latitude: lat, longitude: lng, coordinates_source: lat == null ? '' : 'community_contribution', properties: JSON.stringify({ verification: 'municipality_verified', source: submission.reference_number }) }, { returning: ['id'] })
    entityId = inserted[0].id
  }
  for (const [field, value] of fields) await connection.execute(`INSERT INTO geo_data_observations(entity_id,field_key,value,source_key,source_identifier,source_url,source_version,license_name,status,verified_by,verified_at,published_by,published_at)
    VALUES(?,?,?::jsonb,'community_contribution',?,'','community-review','Municipal authorization required','published',?,CURRENT_TIMESTAMP,?,CURRENT_TIMESTAMP)
    ON CONFLICT(entity_id,field_key,source_key,source_version,reference_period) DO UPDATE SET value=EXCLUDED.value,status='published',verified_by=EXCLUDED.verified_by,verified_at=CURRENT_TIMESTAMP,published_by=EXCLUDED.published_by,published_at=CURRENT_TIMESTAMP`,
  [entityId, field, JSON.stringify(value), submission.reference_number, actorId, actorId])
  await tableRepository(connection, 'geo_data_revisions').insert({ entity_id: entityId, actor_id: actorId, action: 'community_contribution_published', after_data: JSON.stringify(data), source_key: 'community_contribution', source_version: submission.reference_number })
  return { entityId, conflict: '' }
}

export function installMunicipalDataRoutes(app, { admin, permission }) {
  for (const [route, type] of [['regions','region'],['provinces','province'],['cities','city'],['municipalities','municipality'],['barangays','barangay'],['districts','district'],['sub-municipalities','sub_municipality']]) {
    app.get(`/api/public/geography/${route}`, async (req, res) => {
      try {
        const limit = positiveInt(req.query.limit, 100, 500), offset = Math.max(0, Math.min(1000000, Number.parseInt(req.query.offset, 10) || 0))
        const result = await listGeography({ type, parentCode: String(req.query.parent || '').slice(0, 10), query: String(req.query.q || '').trim().slice(0, 100), limit, offset })
        const include = new Set(String(req.query.include || '').split(',').map(value => value.trim()).filter(Boolean))
        for (const entity of result.items) {
          if (type === 'region' && include.has('provinces')) entity.provinces = (await listGeography({ type: 'province', parentCode: entity.official_code, limit: 500, offset: 0 })).items
          if (type === 'province') {
            if (include.has('municipalities')) entity.municipalities = (await listGeography({ type: 'municipality', parentCode: entity.official_code, limit: 500, offset: 0 })).items
            if (include.has('cities')) entity.cities = (await listGeography({ type: 'city', parentCode: entity.official_code, limit: 500, offset: 0 })).items
          }
          if (type === 'municipality' && include.has('barangays')) entity.barangays = (await listGeography({ type: 'barangay', parentCode: entity.official_code, limit: 500, offset: 0 })).items
          if (type === 'city' && include.has('barangays')) entity.barangays = (await listGeography({ type: 'barangay', parentCode: entity.official_code, limit: 500, offset: 0 })).items
        }
        return sendPublic(res, `municipal-geography-${route}-${req.originalUrl}`, result)
      } catch (error) { noteCause(error); console.error('Public geography lookup failed:', error.message); return res.status(503).json({ error: 'Geographic information is temporarily unavailable.' }) }
    })
  }

  app.get('/api/public/geography/entities/:code', async (req, res) => {
    try {
      const code = String(req.params.code).replace(/\D/g, '').slice(0, 10)
      const pool = await getCmsPool()
      if (!await hubAvailable(pool)) {
        const barangay = await tableRepository(pool, 'psgc_barangay_reference').find({ select: ['psgc_code', 'correspondence_code', 'area_name', 'geographic_level', 'urban_rural', 'old_name', 'source_version', 'population_data', 'synced_at'], where: { psgc_code: code, municipality_code: '0701226000' } })
        return barangay.length ? sendPublic(res, `municipal-entity-${code}`, { ...barangay[0], sourceUrl: 'https://psa.gov.ph/classification/psgc' }) : res.status(404).json({ error: 'Geographic record not found.' })
      }
      const rows = await tableRepository(pool, 'geo_entities').find({ as: 'entity', select: [sqlText`entity.id`, sqlText`entity.entity_type`, sqlText`entity.official_code`, sqlText`entity.correspondence_code`, sqlText`entity.name`, sqlText`entity.slug`, sqlText`entity.status`, sqlText`entity.latitude`, sqlText`entity.longitude`, sqlText`entity.coordinates_source`, sqlText`entity.properties`, sqlText`parent.name AS parent_name`], join: [{ left: 'geo_entities', as: 'parent', on: sqlText`parent.id=entity.parent_id` }], where: [sqlText`entity.official_code=${code}`, sqlText`entity.status IN ('active','renamed','discontinued','historical')`], take: 1 })
      if (!rows.length) return res.status(404).json({ error: 'Geographic record not found.' })
      const observations = await tableRepository(pool, 'geo_data_observations').find({ as: 'observation', select: [sqlText`observation.field_key`, sqlText`observation.value`, sqlText`observation.reference_period`, sqlText`source.name AS source_name`, sqlText`observation.source_url`, sqlText`observation.source_version`, sqlText`observation.license_name`], join: [{ inner: 'geo_data_sources', as: 'source', on: sqlText`observation.source_key = source.source_key` }], where: [sqlText`observation.entity_id=${rows[0].id}`, sqlText`observation.status='published'`, sqlText`observation.field_key <> 'contact_information'`], order: sqlText`observation.field_key,observation.reference_period` })
      const aliases = await tableRepository(pool, 'geo_entity_aliases').find({ select: ['alias', 'alias_type', 'source_key'], where: { entity_id: rows[0].id, verified: true }, order: { alias: 'ASC' } })
      const history = await tableRepository(pool, 'geo_entity_history').find({ select: ['official_code', 'name', 'status', 'effective_from', 'effective_to', 'source_key', 'source_version', 'created_at'], where: { entity_id: rows[0].id }, order: { created_at: 'DESC' }, take: 50 })
      return sendPublic(res, `municipal-entity-${code}`, { ...rows[0], aliases, history, observations })
    } catch (error) { noteCause(error); console.error('Public geographic record lookup failed:', error.message); return res.status(503).json({ error: 'Geographic information is temporarily unavailable.' }) }
  })

  app.get('/api/public/geography/search', async (req, res) => {
    try {
      const q = String(req.query.q || '').trim().slice(0, 100)
      if (q.length < 2) return res.status(422).json({ error: 'Enter at least two characters to search.' })
      const limit = positiveInt(req.query.limit, 20, 50)
      const results = []
      for (const type of ['barangay','municipality','facility','landmark']) {
        const page = await listGeography({ type, query: q, limit, offset: 0 })
        results.push(...page.items.map(item => ({ ...item, resultType: item.entity_type })))
      }
      return sendPublic(res, 'municipal-geography-search', { query: q, items: results.slice(0, limit) })
    } catch (error) { noteCause(error); console.error('Public geographic search failed:', error.message); return res.status(503).json({ error: 'Geographic search is temporarily unavailable.' }) }
  })

  app.get('/api/public/geography/sources', async (_req, res) => {
    try {
      const pool = await getCmsPool()
      if (!await hubAvailable(pool)) {
        const { psaUnavailable, philAtlasEnabled } = await philAtlasFallbackStatus()
        return sendPublic(res, 'municipal-geography-sources', [
          { source_key: 'psa_psgc', name: 'Philippine Statistics Authority PSGC', source_url: 'https://psa.gov.ph/classification/psgc', authority_rank: 1, license_name: 'PSA dataset terms', status: 'last verified snapshot', enabled: !psaUnavailable },
          { source_key: 'osm', name: 'OpenStreetMap', source_url: 'https://www.openstreetmap.org', authority_rank: 5, license_name: 'ODbL 1.0', status: 'map tiles only' },
          { source_key: 'philatlas_reference', name: 'PhilAtlas Getafe profile', source_url: PHILATLAS_GETAFE_URL, authority_rank: 4, license_name: 'Authorized data use', status: 'fallback source', reference_only: false, enabled: philAtlasEnabled, fallbackForBarangays: psaUnavailable && philAtlasEnabled },
        ])
      }
      const rows = await tableRepository(pool, 'geo_data_sources').find({ select: ['source_key', 'name', 'source_type', 'source_url', 'authority_rank', 'supported_categories', 'license_name', 'license_url', 'reuse_policy', 'enabled', 'reference_only'], order: { authority_rank: 'ASC', name: 'ASC' } })
      const { psaUnavailable, philAtlasEnabled } = await philAtlasFallbackStatus()
      const sources = rows.map(source => source.source_key === 'philatlas_reference'
        ? { ...source, source_url: PHILATLAS_GETAFE_URL, license_name: 'Authorized data use', reuse_policy: 'Use within the rights-holder permission obtained by the Municipality; attribute PhilAtlas and honor its terms.', reference_only: false, fallbackForBarangays: psaUnavailable && philAtlasEnabled }
        : source)
      return sendPublic(res, 'municipal-geography-sources', sources)
    } catch (error) { noteCause(error); console.error('Geographic source directory failed:', error.message); return res.status(503).json({ error: 'Data source information is temporarily unavailable.' }) }
  })

  app.get('/api/public/municipal-data/overview', async (_req, res) => {
    try { return sendPublic(res, 'municipal-data-overview', await publicOverview()) }
    catch (error) { noteCause(error); console.error('Municipal overview failed:', error.message); return res.status(503).json({ error: 'Municipal information is temporarily unavailable.' }) }
  })

  app.get('/api/public/municipal-data/demographics', async (req, res) => {
    try {
      const code = String(req.query.barangay || '').replace(/\D/g, '').slice(0, 10)
      const pool = await getCmsPool()
      const { psaUnavailable, philAtlasEnabled } = await philAtlasFallbackStatus()
      if (psaUnavailable && philAtlasEnabled) {
        const records = await getEffectiveGetafeBarangays()
        const selected = records.filter(item => !code || item.psgcCode === code)
        return sendPublic(res, `municipal-demographics-${code || 'all'}-philatlas`, selected.map(item => ({ entity: { code: item.psgcCode, name: item.name }, population: item.populationData, source: { name: item.sourceName, url: item.sourceUrl, version: item.sourceVersion, retrievedAt: item.syncedAt } })))
      }
      if (!await hubAvailable(pool)) {
        const records = await getLocalGetafePsgc()
        return sendPublic(res, 'municipal-demographics', records.filter(item => !code || item.psgcCode === code).map(item => ({ entity: { code: item.psgcCode, name: item.name }, population: item.populationData, source: { name: 'Philippine Statistics Authority — PSGC', url: 'https://psa.gov.ph/classification/psgc', version: item.sourceVersion, retrievedAt: item.syncedAt } })))
      }
      const params = code ? [code] : []
      const [rows] = await pool.execute(`SELECT entity.official_code,entity.name,observation.value AS population,observation.reference_period,observation.source_version,observation.source_url,observation.published_at
        FROM geo_entities entity JOIN geo_data_observations observation ON observation.entity_id=entity.id
        WHERE entity.entity_type='barangay' AND entity.status='active' AND entity.parent_id=(SELECT id FROM geo_entities WHERE official_code='0701226000' AND status='active' LIMIT 1) AND observation.field_key='population' AND observation.status='published'
          ${code ? 'AND entity.official_code=?' : ''} ORDER BY entity.name,observation.reference_period`, params)
      return sendPublic(res, `municipal-demographics-${code || 'all'}`, rows)
    } catch (error) { noteCause(error); console.error('Municipal demographics lookup failed:', error.message); return res.status(503).json({ error: 'Municipal statistics are temporarily unavailable.' }) }
  })

  for (const [name, entityTypes] of [['facilities',['facility','landmark']],['maps',['municipality','barangay','facility','landmark']]]) {
    app.get(`/api/public/municipal-data/${name}`, async (req, res) => {
      try {
        const pool = await getCmsPool()
        if (!await hubAvailable(pool)) return sendPublic(res, `municipal-data-${name}`, { items: [], limitations: ['No verified published records are available in this category yet.'] })
        const [rows] = await pool.execute(`WITH RECURSIVE getafe_scope(id) AS (
            SELECT id FROM geo_entities WHERE official_code='0701226000' AND status='active'
            UNION ALL SELECT entity.id FROM geo_entities entity JOIN getafe_scope parent ON entity.parent_id=parent.id WHERE entity.status='active'
          )
          SELECT entity.id,entity.entity_type,entity.official_code,entity.name,entity.parent_id,entity.latitude,entity.longitude,entity.coordinates_source,entity.properties
          FROM geo_entities entity WHERE entity.status='active' AND entity.entity_type=ANY(?::text[])
          AND entity.id IN (SELECT id FROM getafe_scope)
          ${name === 'maps' ? "AND entity.latitude IS NOT NULL AND entity.longitude IS NOT NULL AND EXISTS(SELECT 1 FROM geo_data_observations observation WHERE observation.entity_id=entity.id AND observation.field_key='coordinates' AND observation.status='published')" : "AND EXISTS(SELECT 1 FROM geo_data_observations observation WHERE observation.entity_id=entity.id AND observation.status='published')"}
          ORDER BY entity.name`, [entityTypes])
        let geometries = []
        if (name === 'maps') {
          const [geometryRows] = await pool.execute(`WITH RECURSIVE getafe_scope(id) AS (
              SELECT id FROM geo_entities WHERE official_code='0701226000' AND status='active'
              UNION ALL SELECT entity.id FROM geo_entities entity JOIN getafe_scope parent ON entity.parent_id=parent.id WHERE entity.status='active'
            )
            SELECT geometry.id,geometry.entity_id,entity.name AS entity_name,entity.entity_type,geometry.geometry_type,geometry.geojson,geometry.source_key,source.name AS source_name,geometry.source_url,geometry.source_version,geometry.license_name
            FROM geo_place_geometries geometry JOIN geo_entities entity ON entity.id=geometry.entity_id JOIN geo_data_sources source USING(source_key)
            WHERE geometry.status='published' AND entity.status='active' AND entity.id IN (SELECT id FROM getafe_scope) ORDER BY entity.name LIMIT 100`)
          geometries = geometryRows.map(row => {
            const value = row.geojson && typeof row.geojson === 'object' ? row.geojson : {}
            const shape = value.type === 'Feature' ? value.geometry : value
            if (!shape || shape.type !== row.geometry_type || !Array.isArray(shape.coordinates)) return null
            return { id: row.id, entityId: row.entity_id, entityName: row.entity_name, entityType: row.entity_type, geometry: shape, source: { key: row.source_key, name: row.source_name, url: row.source_url, version: row.source_version, license: row.license_name } }
          }).filter(Boolean)
        }
        return sendPublic(res, `municipal-data-${name}`, { items: rows, geometries, attribution: name === 'maps' ? { label: '© OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright', license: 'ODbL 1.0' } : undefined })
      } catch (error) { noteCause(error); console.error(`Municipal ${name} lookup failed:`, error.message); return res.status(503).json({ error: 'Municipal information is temporarily unavailable.' }) }
    })
  }

  app.get('/api/public/municipal-data/statistics', async (req, res) => {
    try {
      const pool = await getCmsPool()
      if (!await hubAvailable(pool)) return res.json({ items: [], message: 'No verified municipal statistics are available in the centralized data hub yet.' })
      const field = String(req.query.indicator || '').replace(/[^a-z0-9_.-]/gi, '').slice(0, 100)
      const indicators = ['population','population_growth','population_density','land_area','elevation','households','age_distribution','employment','business_statistics','agriculture','fisheries','tourism','coordinates']
      if (field && !indicators.includes(field)) return res.status(422).json({ error: 'Choose a supported public municipal indicator.' })
      const [rows] = await pool.execute(`WITH RECURSIVE getafe_scope(id) AS (
          SELECT id FROM geo_entities WHERE official_code='0701226000' AND status='active'
          UNION ALL SELECT entity.id FROM geo_entities entity JOIN getafe_scope parent ON entity.parent_id=parent.id WHERE entity.status='active'
        )
        SELECT entity.name,entity.official_code,observation.field_key,observation.value,observation.reference_period,source.name AS source_name,observation.source_url,observation.source_version,observation.license_name
        FROM geo_data_observations observation JOIN geo_entities entity ON entity.id=observation.entity_id JOIN geo_data_sources source USING(source_key)
        WHERE observation.status='published' AND entity.status='active' AND entity.id IN (SELECT id FROM getafe_scope) AND observation.field_key=ANY(?::text[])
        ORDER BY observation.field_key,observation.reference_period,entity.name LIMIT 500`, [field ? [field] : indicators])
      return sendPublic(res, `municipal-data-statistics-${field || 'all'}`, { items: rows })
    } catch (error) { noteCause(error); console.error('Municipal statistics query failed:', error.message); return res.status(503).json({ error: 'Municipal statistics are temporarily unavailable.' }) }
  })

  app.post('/api/public/municipal-data/contributions', async (req, res) => {
    const identity = resolveClient(req).value
    const throttle = await actionThrottle('municipal-data-contribution', identity, 3, 60 * 60 * 1000)
    if (!throttle.allowed) { res.set('Retry-After', String(throttle.retryAfter)); return res.status(429).json({ error: 'Too many data contributions were submitted. Please try again later.' }) }
    const category = String(req.body?.category || '')
    const entityId = req.body?.entityId == null || req.body.entityId === '' ? null : String(req.body.entityId)
    const proposedData = req.body?.proposedData
    const explanation = String(req.body?.explanation || '').trim().slice(0, 5000)
    const sourceUrls = Array.isArray(req.body?.sourceUrls) ? req.body.sourceUrls.slice(0, 5).map(safeHttpsUrl) : []
    const evidenceUrl = req.body?.evidenceUrl ? safeHttpsUrl(String(req.body.evidenceUrl)) : ''
    const latitude = req.body?.latitude == null || req.body.latitude === '' ? null : Number(req.body.latitude)
    const longitude = req.body?.longitude == null || req.body.longitude === '' ? null : Number(req.body.longitude)
    const contactEmail = String(req.body?.email || '').trim().toLowerCase().slice(0, 254)
    const name = String(req.body?.name || '').trim().slice(0, 120)
    if (!submissionCategories.has(category) || entityId && !validUuid(entityId) || !proposedData || typeof proposedData !== 'object' || Array.isArray(proposedData) || JSON.stringify(proposedData).length > 12000 || explanation.length < 10 || sourceUrls.some(value => !value) || req.body?.evidenceUrl && !evidenceUrl || (latitude == null) !== (longitude == null) || latitude != null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) || longitude != null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) || contactEmail && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail) || !name)) return res.status(422).json({ error: 'Check the contribution category, affected record, details, sources, and optional location. Add your name when requesting an email follow-up.' })
    const forbiddenKeys = ['official_code','psgc_code','correspondence_code','population','population2024','source','status','role']
    if (Object.keys(proposedData).some(key => forbiddenKeys.includes(key.toLowerCase()))) return res.status(422).json({ error: 'Official codes, municipal statistics, and publication status cannot be changed through a public contribution.' })
    try {
      const pool = await getCmsPool()
      if (!await hubAvailable(pool)) return res.status(503).json({ error: 'The municipal contribution service is being prepared. Please try again later.' })
      if (entityId) {
        const target = await tableRepository(pool, 'geo_entities').find({ select: ['id'], where: { id: entityId, status: 'active' } })
        if (!target.length) return res.status(422).json({ error: 'Choose an active municipal or barangay record.' })
      }
      const ref = `GEO-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`
      const created = await tableRepository(pool, 'geo_community_submissions').insert({ reference_number: ref, category, entity_id: entityId, proposed_data: JSON.stringify(proposedData), explanation, source_urls: JSON.stringify(sourceUrls), evidence_url: evidenceUrl, latitude, longitude, contributor_name: name, contributor_email: contactEmail }, { returning: ['reference_number', 'status', 'created_at'] })
      let acknowledgementStatus = contactEmail ? 'disabled' : 'not_requested'
      let notificationStatus = 'disabled'
      if (config.get('email.enabled') === true) {
        const recipient = config.get('general.supportEmail')
        const submittedAt = new Date(created[0].created_at || Date.now())
        const subject = `Community data contribution · ${ref}`
        const adminText = `A community data contribution was submitted for municipal review.\n\nReference: ${ref}\nName: ${name || '(not provided)'}\nEmail: ${contactEmail || '(not provided)'}\nCategory: ${category}\nRecord: ${entityId || '(not specified)'}\n\nExplanation:\n${explanation}\n\nSuggested data:\n${JSON.stringify(proposedData, null, 2)}\n\nSources:\n${sourceUrls.join('\n') || '(none provided)'}`
        const deliveries = []
        if (contactEmail) deliveries.push(sendContactAcknowledgement({ to: contactEmail, recipientName: name, referenceNumber: ref, category: 'Municipal data contribution', subject, submittedAt: submittedAt.toLocaleString(config.get('general.locale') || 'en-PH', { timeZone: config.get('general.timezone') || 'Asia/Manila', dateStyle: 'long', timeStyle: 'short' }) }).then(() => { acknowledgementStatus = 'sent' }).catch(error => { acknowledgementStatus = 'failed'; console.error(`[email] municipal data acknowledgement failed ref=${ref}:`, error.message) }))
        if (recipient) deliveries.push(sendEmail(recipient, subject, adminText, undefined, undefined, [], undefined, { submitter: contactEmail }).then(() => { notificationStatus = 'sent' }).catch(error => { notificationStatus = 'failed'; console.error(`[email] municipal data admin notification failed ref=${ref}:`, error.message) }))
        else console.warn(`[email] municipal data admin notification skipped ref=${ref} reason=support_email_not_configured`)
        await Promise.all(deliveries)
      }
      return res.status(201).json({ ...created[0], message: 'Your contribution has been received for municipal review.', acknowledgementStatus, notificationStatus })
    } catch (error) { noteCause(error); console.error('Municipal data contribution could not be saved:', error.message); return res.status(503).json({ error: 'Your contribution could not be saved right now. Please try again later.' }) }
  })

  app.get('/api/admin/municipal-data/overview', admin, permission('municipal_data.view'), async (_req, res) => {
    try {
      const pool = await getCmsPool()
      if (!await hubAvailable(pool)) return res.status(503).json({ error: 'Municipal data hub migrations have not been applied.' })
      const entities = await tableRepository(pool, 'geo_entities').find({ select: ['entity_type', sqlText`COUNT(*)::int AS count`], group: sqlText`entity_type`, order: { entity_type: 'ASC' } })
      const sourceRows = await tableRepository(pool, 'geo_data_sources').find({ select: ['source_key', 'name', 'source_type', 'source_url', 'authority_rank', 'enabled', 'reference_only', 'updated_at'], order: { authority_rank: 'ASC', name: 'ASC' } })
      const sources = sourceRows.map(source => source.source_key === 'philatlas_reference' ? { ...source, name: 'PhilAtlas Getafe profile', source_url: PHILATLAS_GETAFE_URL, reference_only: false } : source)
      const jobs = await tableRepository(pool, 'geo_import_jobs').find({ select: ['id', 'source_key', 'operation', 'status', 'requested_version', sqlText`total_records AS record_count`, 'total_records', 'accepted_records', 'rejected_records', 'conflict_count', 'error_code', 'error_message', 'created_at', 'completed_at'], order: { created_at: 'DESC' }, take: 20 })
      const [counts] = await pool.execute(`SELECT (SELECT COUNT(*)::int FROM geo_data_conflicts WHERE status='open') AS open_conflicts,
        (SELECT COUNT(*)::int FROM geo_community_submissions WHERE status IN ('submitted','pending_review','under_review','additional_information_required')) AS pending_contributions,
        (SELECT COUNT(*)::int FROM geo_data_observations WHERE status='published') AS published_observations`)
      return res.json({ entities, sources, jobs, ...counts[0], psgc: await getPsgcSyncState(), adapters: Object.values(geographicSourceAdapters).map(({ sourceKey, label, authorityRank, enabled, referenceOnly, reason }) => ({ sourceKey, label, authorityRank, enabled: enabled !== false, referenceOnly: Boolean(referenceOnly), limitation: reason || '' })) })
    } catch (error) { noteCause(error); console.error('Municipal data admin overview failed:', error.message); return res.status(503).json({ error: 'Municipal data administration is temporarily unavailable.' }) }
  })

  app.get('/api/admin/municipal-data/municipality-boundary', admin, permission('municipal_data.view'), async (_req, res) => {
    try {
      const pool = await getCmsPool()
      const rows = await tableRepository(pool, 'geo_place_geometries').find({ as: 'geometry', select: [sqlText`geometry.id`, sqlText`geometry.geometry_type`, sqlText`geometry.geojson`, sqlText`geometry.source_version`, sqlText`geometry.source_url`, sqlText`geometry.license_name`, sqlText`geometry.status`, sqlText`geometry.created_at`, sqlText`geometry.verified_at`, sqlText`geometry.published_at`], join: [{ inner: 'geo_entities', as: 'entity', on: sqlText`entity.id=geometry.entity_id` }], where: [sqlText`entity.entity_type='municipality'`, sqlText`entity.official_code='0701226000'`], order: sqlText`geometry.created_at DESC`, take: 20 })
      return res.json({ items: rows })
    } catch (error) { noteCause(error); console.error('Municipal boundary lookup failed:', error.message); return res.status(503).json({ error: 'Municipal boundary records are unavailable.' }) }
  })

  app.post('/api/admin/municipal-data/municipality-boundary', admin, permission('municipal_data.sources.manage'), express.raw({ type: 'application/geo+json', limit: '6mb' }), async (req, res) => {
    const fileContents = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : ''
    if (!fileContents || Buffer.byteLength(fileContents, 'utf8') > 6 * 1024 * 1024) return res.status(422).json({ error: 'Choose a non-empty GeoJSON file smaller than 6 MB.' })
    let parsedFile
    try { parsedFile = JSON.parse(fileContents) } catch (error) { noteCause(error); return res.status(422).json({ error: 'The uploaded GeoJSON file is not valid JSON.' }) }
    const features = parsedFile?.type === 'FeatureCollection' ? parsedFile.features : parsedFile?.type === 'Feature' ? [parsedFile] : []
    if (!Array.isArray(features) || features.length !== 1) return res.status(422).json({ error: 'The municipal boundary file must contain exactly one Getafe polygon feature.' })
    const rawGeoJson = features[0]
    const geometry = rawGeoJson?.geometry
    const properties = rawGeoJson?.properties || {}
    const serialized = JSON.stringify(geometry) || ''
    const code = String(properties.PSGC || properties.psgc || properties.psgc_code || properties.code || '').replace(/[^0-9]/g, '')
    const correspondence = String(properties.correspondence || properties.correspondence_code || '').replace(/[^0-9]/g, '')
    const name = String(properties.name || properties.NAME_3 || properties.NAME || '').trim().toLowerCase()
    const validPosition = value => Array.isArray(value) && value.length >= 2 && value.slice(0, 2).every(Number.isFinite) && value[0] >= -180 && value[0] <= 180 && value[1] >= -90 && value[1] <= 90
    const depth = geometry?.type === 'Polygon' ? 2 : geometry?.type === 'MultiPolygon' ? 3 : 0
    let positionCount = 0
    const visit = (value, level) => {
      if (level === depth) { positionCount++; return validPosition(value) }
      return Array.isArray(value) && value.length > 0 && value.every(item => visit(item, level + 1))
    }
    const rings = geometry?.type === 'Polygon' ? geometry.coordinates : geometry?.type === 'MultiPolygon' ? geometry.coordinates?.flat(1) : []
    const closedRings = Array.isArray(rings) && rings.length > 0 && rings.every(ring => Array.isArray(ring) && ring.length >= 4 && validPosition(ring[0]) && validPosition(ring[ring.length - 1]) && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1])
    const valid = depth && serialized.length <= 1_500_000 && visit(geometry.coordinates, 0) && positionCount <= 250_000 && closedRings
    if (!valid || (code !== '0701226000' && correspondence !== '071226000') || name !== 'getafe') return res.status(422).json({ error: 'Upload a valid Getafe municipality Polygon or MultiPolygon GeoJSON (PSGC 0701226000).' })
    try {
      const sourceVersion = String(req.query.sourceVersion || `admin-import-${Date.now()}`).replace(/[^a-zA-Z0-9._:-]/g, '-').slice(0, 120)
      const suppliedSourceUrl = String(req.query.sourceUrl || '').trim().slice(0, 500)
      const sourceUrl = suppliedSourceUrl ? safeHttpsUrl(suppliedSourceUrl) : ''
      if (suppliedSourceUrl && !sourceUrl) return res.status(422).json({ error: 'Source links must use a valid HTTPS URL.' })
      const archiveKey = `municipal-data/boundaries/getafe/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.geojson`
      await uploadObject(archiveKey, Buffer.from(fileContents, 'utf8'), 'application/geo+json')
      let connection
      try {
        const pool = await getCmsPool()
        connection = await pool.getConnection()
        await connection.beginTransaction()
        const storedFeature = { type: 'Feature', geometry, properties: { ...properties, sourceArchiveKey: archiveKey } }
        const [rows] = await connection.execute(`INSERT INTO geo_place_geometries(entity_id,geometry_type,geojson,source_key,source_url,source_version,license_name,status)
          SELECT id,?,?, 'getafe_municipality',?,?, 'Municipal authorization','pending' FROM geo_entities WHERE entity_type='municipality' AND official_code='0701226000' AND status='active'
          RETURNING id,geometry_type,source_version,status,created_at`, [geometry.type, JSON.stringify(storedFeature), sourceUrl, sourceVersion])
        if (!rows.length) { await connection.rollback(); await deleteObject(archiveKey).catch(() => {}); return res.status(503).json({ error: 'The Getafe municipality entity is not available.' }) }
        await tableRepository(connection, 'geo_data_audit_logs').insert({ actor_id: req.admin.id, action: 'geometry.import', target_type: 'geo_place_geometry', target_id: rows[0].id, details: JSON.stringify({ entityCode:'0701226000', sourceVersion, sourceUrl, archiveKey, properties }) })
        await connection.commit()
        return res.status(201).json(rows[0])
      } catch (error) { await connection?.rollback().catch(() => {}); await deleteObject(archiveKey).catch(() => {}); throw error }
      finally { connection?.release() }
    } catch (error) { const duplicate = error?.code === '23505'; return res.status(duplicate ? 409 : 503).json({ error: duplicate ? 'This source version has already been imported.' : 'The municipal boundary could not be saved.' }) }
  })

  app.patch('/api/admin/municipal-data/municipality-boundary/:id', admin, permission('municipal_data.sources.manage'), async (req, res) => {
    const status = String(req.body?.status || '')
    if (!validUuid(req.params.id) || !['verified','published','rejected'].includes(status)) return res.status(422).json({ error: 'Choose a valid boundary review action.' })
    if (status === 'published' && !await hasAccess(req.admin, 'municipal_data.publish')) return res.status(403).json({ error: 'Publication permission is required to publish municipal boundaries.' })
    try {
      const pool = await getCmsPool()
      const sql = status === 'verified'
        ? `UPDATE geo_place_geometries geometry SET status='verified',verified_by=?,verified_at=CURRENT_TIMESTAMP FROM geo_entities entity WHERE geometry.id=? AND geometry.entity_id=entity.id AND entity.entity_type='municipality' AND entity.official_code='0701226000' AND geometry.status='pending' RETURNING geometry.id,geometry.status,geometry.verified_at`
        : status === 'published'
          ? `UPDATE geo_place_geometries geometry SET status='published',verified_by=COALESCE(verified_by,?),verified_at=COALESCE(verified_at,CURRENT_TIMESTAMP),published_by=?,published_at=CURRENT_TIMESTAMP FROM geo_entities entity WHERE geometry.id=? AND geometry.entity_id=entity.id AND entity.entity_type='municipality' AND entity.official_code='0701226000' AND geometry.status='verified' RETURNING geometry.id,geometry.status,geometry.published_at`
          : `UPDATE geo_place_geometries geometry SET status='rejected' FROM geo_entities entity WHERE geometry.id=? AND geometry.entity_id=entity.id AND entity.entity_type='municipality' AND entity.official_code='0701226000' AND geometry.status IN ('pending','verified') RETURNING geometry.id,geometry.status`
      const params = status === 'published' ? [req.admin.id,req.admin.id,req.params.id] : status === 'verified' ? [req.admin.id,req.params.id] : [req.params.id]
      const [rows] = await pool.execute(sql, params)
      if (!rows.length) return res.status(409).json({ error: 'Boundary not found or its review state has changed. Refresh and try again.' })
      await tableRepository(pool, 'geo_data_audit_logs').insert({ actor_id: req.admin.id, action: `geometry.${status}`, target_type: 'geo_place_geometry', target_id: rows[0].id, details: JSON.stringify({ status }) })
      return res.json(rows[0])
    } catch (error) { noteCause(error); console.error('Municipal boundary review failed:', error.message); return res.status(503).json({ error: 'The municipal boundary review could not be saved.' }) }
  })

  app.post('/api/admin/municipal-data/sync', admin, permission('municipal_data.sync'), async (req, res) => {
    try {
      const pool = await getCmsPool()
      const sources = await tableRepository(pool, 'geo_data_sources').find({ select: ['enabled'], where: { source_key: 'psa_psgc' }, take: 1 })
      if (!sources[0]?.enabled) return res.status(409).json({ error: 'The PSA PSGC source is disabled. Enable it in source management before synchronizing.' })
      const force = req.body?.force !== false
      const result = await syncGetafePsgc({ force, budgetMs: 35000 })
      // A failed PSA refresh is not a service outage when the complete,
      // previously verified municipal snapshot is still available.
      if (result.error && !result.synced && !result.snapshotAvailable) return res.status(503).json(result)
      return res.json(result)
    } catch (error) { noteCause(error); console.error('Manual municipal data sync failed:', error.message); return res.status(503).json({ error: 'The official PSGC snapshot could not be synchronized.' }) }
  })

  app.patch('/api/admin/municipal-data/sources/:sourceKey', admin, permission('municipal_data.sources.manage'), async (req, res) => {
    const sourceKey = String(req.params.sourceKey || '')
    const enabled = req.body?.enabled
    if (!/^[a-z0-9_]{2,80}$/.test(sourceKey) || typeof enabled !== 'boolean') return res.status(422).json({ error: 'Choose a configured data source and provide an enabled state.' })
    try {
      const pool = await getCmsPool()
      const rows = await tableRepository(pool, 'geo_data_sources').update({ source_key: sourceKey }, { enabled, updated_at: sqlNow }, { returning: ['source_key', 'enabled'] })
      if (!rows.length) return res.status(404).json({ error: 'Configured data source not found.' })
      await tableRepository(pool, 'geo_data_audit_logs').insert({ actor_id: req.admin.id, action: 'source.enabled.update', target_type: 'geo_data_source', target_id: sourceKey, details: JSON.stringify({enabled}) })
      return res.json(rows[0])
    } catch (error) { noteCause(error); console.error('Municipal source update failed:',error.message); return res.status(503).json({error:'The data source could not be updated.'}) }
  })

  app.get('/api/admin/municipal-data/contributions', admin, permission('municipal_data.contributions.review'), async (req, res) => {
    try {
      const pool = await getCmsPool()
      const status = String(req.query.status || 'submitted').slice(0, 40)
      const limit = positiveInt(req.query.limit, 50, 100)
      const rows = await tableRepository(pool, 'geo_community_submissions').find({ as: 'submission', select: [sqlText`submission.id`, sqlText`submission.reference_number`, sqlText`submission.category`, sqlText`submission.entity_id`, sqlText`entity.name AS entity_name`, sqlText`submission.proposed_data`, sqlText`submission.explanation`, sqlText`submission.source_urls`, sqlText`submission.evidence_url`, sqlText`submission.latitude`, sqlText`submission.longitude`, sqlText`submission.contributor_name`, sqlText`submission.contributor_email`, sqlText`submission.status`, sqlText`submission.assigned_to`, sqlText`submission.created_at`, sqlText`submission.updated_at`], join: [{ left: 'geo_entities', as: 'entity', on: sqlText`entity.id=submission.entity_id` }], where: sqlText`submission.status=${status}`, order: sqlText`submission.created_at ASC`, take: limit })
      return res.json({ items: rows })
    } catch (error) { noteCause(error); console.error('Contribution review queue unavailable:', error.message); return res.status(503).json({ error: 'Contribution review is temporarily unavailable.' }) }
  })

  app.patch('/api/admin/municipal-data/contributions/:id', admin, permission('municipal_data.contributions.review'), async (req, res) => {
    const { id } = req.params
    const status = String(req.body?.status || '')
    const note = String(req.body?.note || '').trim().slice(0, 2000)
    if (!validUuid(id) || !transitions.has(status)) return res.status(422).json({ error: 'Choose a valid contribution and review action.' })
    try {
      if (status === 'approved' && !await hasAccess(req.admin, 'municipal_data.contributions.approve')) return res.status(403).json({ error: 'Approval permission is required.' })
      if (status === 'published' && !await hasAccess(req.admin, 'municipal_data.publish')) return res.status(403).json({ error: 'Publication permission is required.' })
    } catch (error) { noteCause(error); console.error('Municipal contribution permission check failed:', error.message); return res.status(503).json({ error: 'Authorization is temporarily unavailable.' }) }
    let pool
    let connection
    try {
      pool = await getCmsPool()
      connection = await pool.getConnection()
      await connection.beginTransaction()
      const rows = await tableRepository(connection, 'geo_community_submissions').find({ select: '*', where: { id }, lock: true })
      if (!rows.length) { await connection.rollback(); return res.status(404).json({ error: 'Contribution not found.' }) }
      const submission = rows[0]
      if (!transitions.has(status) || !allowedTransitions[submission.status]?.has(status)) { await connection.rollback(); return res.status(409).json({ error: 'This contribution cannot move to the selected status.' }) }
      let entityId = submission.entity_id
      if (status === 'approved' && submission.status !== 'verified') { await connection.rollback(); return res.status(409).json({ error: 'Verify the contribution before approving it.' }) }
      if (status === 'verified' && !['under_review','additional_information_required'].includes(submission.status)) { await connection.rollback(); return res.status(409).json({ error: 'Move the contribution into review before verifying it.' }) }
      let publicationConflict = ''
      if (status === 'published') {
        if (submission.status !== 'approved') { await connection.rollback(); return res.status(409).json({ error: 'Approve the contribution before publishing it.' }) }
        const result = await publishContribution(connection, submission, req.admin.id)
        entityId = result.entityId
        publicationConflict = result.conflict
      }
      if (publicationConflict) {
        await tableRepository(connection, 'geo_submission_reviews').insert({ submission_id: id, actor_id: req.admin.id, action: 'conflict_detected', previous_status: submission.status, new_status: submission.status, note: `Higher-authority ${publicationConflict.replaceAll('_',' ')} observation exists.` })
        await tableRepository(connection, 'geo_data_audit_logs').insert({ actor_id: req.admin.id, action: 'contribution.conflict_detected', target_type: 'geo_community_submission', target_id: id, details: JSON.stringify({ reference: submission.reference_number, entityId, field: publicationConflict }) })
        await connection.commit()
        return res.status(409).json({ error: `This contribution conflicts with a higher-authority published ${publicationConflict.replaceAll('_',' ')} value. The conflict has been recorded for reconciliation.`, conflictRecorded: true })
      }
      await tableRepository(connection, 'geo_community_submissions').update({ id }, { status, updated_at: sqlNow, published_at: sqlText`CASE WHEN ${status}='published' THEN CURRENT_TIMESTAMP ELSE published_at END` })
      await tableRepository(connection, 'geo_submission_reviews').insert({ submission_id: id, actor_id: req.admin.id, action: reviewActions[status], previous_status: submission.status, new_status: status, note })
      await tableRepository(connection, 'geo_data_audit_logs').insert({ actor_id: req.admin.id, action: `contribution.${status}`, target_type: 'geo_community_submission', target_id: id, details: JSON.stringify({ reference: submission.reference_number, entityId, note }) })
      await connection.commit()
      return res.json({ id, referenceNumber: submission.reference_number, status, entityId })
    } catch (error) {
      await connection?.rollback().catch(() => {})
      const statusCode = Number(error?.status) || 503
      if (statusCode >= 500) console.error('Contribution review action failed:', error.message)
      return res.status(statusCode).json({ error: statusCode < 500 ? error.message : 'The contribution could not be updated right now.' })
    } finally { connection?.release() }
  })

  app.get('/api/admin/municipal-data/conflicts', admin, permission('municipal_data.conflicts.manage'), async (req, res) => {
    try {
      const pool = await getCmsPool()
      const status = String(req.query.status || 'open')
      const rows = await tableRepository(pool, 'geo_data_conflicts').find({ as: 'conflict', select: [sqlText`conflict.*`, sqlText`entity.name AS entity_name`, sqlText`entity.official_code`, sqlText`submission.reference_number`, sqlText`submission.category AS submission_category`], join: [{ inner: 'geo_entities', as: 'entity', on: sqlText`entity.id=conflict.entity_id` }, { left: 'geo_community_submissions', as: 'submission', on: sqlText`submission.id=conflict.incoming_submission_id` }], where: sqlText`conflict.status=${status}`, order: sqlText`conflict.created_at DESC`, take: 100 })
      return res.json({ items: rows })
    } catch (error) { noteCause(error); console.error('Geographic conflict list unavailable:', error.message); return res.status(503).json({ error: 'Data conflicts are temporarily unavailable.' }) }
  })

  app.patch('/api/admin/municipal-data/conflicts/:id', admin, permission('municipal_data.conflicts.manage'), async (req, res) => {
    const id = req.params.id
    const resolution = String(req.body?.resolution || '')
    const note = String(req.body?.note || '').trim().slice(0, 2000)
    if (!validUuid(id) || !['resolved_existing','resolved_incoming','resolved_custom','dismissed'].includes(resolution) || note.length < 5) return res.status(422).json({ error: 'Choose a conflict resolution and include a review note.' })
    let pool, connection
    try {
      if (['resolved_incoming','resolved_custom'].includes(resolution) && !await hasAccess(req.admin, 'municipal_data.publish')) return res.status(403).json({ error: 'Publication permission is required to resolve a conflict with a new value.' })
      pool = await getCmsPool(); connection = await pool.getConnection(); await connection.beginTransaction()
      const rows = await tableRepository(connection, 'geo_data_conflicts').find({ select: '*', where: { id }, lock: true })
      const conflict = rows[0]
      if (!conflict) { await connection.rollback(); return res.status(404).json({ error: 'Conflict not found.' }) }
      if (conflict.status !== 'open') { await connection.rollback(); return res.status(409).json({ error: 'This conflict has already been resolved.' }) }
      if (['resolved_incoming','resolved_custom'].includes(resolution)) {
        if (!communityFields.has(conflict.field_key)) { await connection.rollback(); return res.status(422).json({ error: 'This field cannot be published through conflict resolution.' }) }
        const targetRows = await tableRepository(connection, 'geo_data_sources').find({ select: ['source_key'], where: { source_key: 'getafe_municipality' }, take: 1 })
        if (!targetRows.length) throw new Error('Municipal source registry is unavailable.')
        const value = resolution === 'resolved_custom' ? req.body?.value : conflict.incoming_value
        if (value == null || JSON.stringify(value).length > 12000) { await connection.rollback(); return res.status(422).json({ error: 'The replacement value is missing or too large.' }) }
        const forbiddenKey = value => value && typeof value === 'object' && Object.entries(value).some(([key, nested]) => ['official_code','psgc_code','correspondence_code','population','population2024','status','role'].includes(key.toLowerCase()) || forbiddenKey(nested))
        if (forbiddenKey(value)) { await connection.rollback(); return res.status(422).json({ error: 'Conflict resolution cannot change official codes, statistics, or publication status.' }) }
        const sourceVersion = `review:${id}`
        await connection.execute(`INSERT INTO geo_data_observations(entity_id,field_key,value,source_key,source_identifier,source_url,source_version,reference_period,license_name,status,verified_by,verified_at,published_by,published_at)
          VALUES(?,?,?::jsonb,'getafe_municipality',?,'https://better-getafe.vercel.app/data/municipal-data',?,'','Municipal authorization','published',?,CURRENT_TIMESTAMP,?,CURRENT_TIMESTAMP)
          ON CONFLICT(entity_id,field_key,source_key,source_version,reference_period) DO UPDATE SET value=EXCLUDED.value,status='published',verified_by=EXCLUDED.verified_by,verified_at=CURRENT_TIMESTAMP,published_by=EXCLUDED.published_by,published_at=CURRENT_TIMESTAMP`,
        [conflict.entity_id,conflict.field_key,JSON.stringify(value),conflict.incoming_submission_id || id,sourceVersion,req.admin.id,req.admin.id])
        await tableRepository(connection, 'geo_data_revisions').insert({ entity_id: conflict.entity_id, actor_id: req.admin.id, action: 'geographic_conflict_resolution', before_data: JSON.stringify(conflict.existing_value), after_data: JSON.stringify(value), source_key: 'getafe_municipality', source_version: sourceVersion })
        if (resolution === 'resolved_custom' && conflict.incoming_submission_id) await tableRepository(connection, 'geo_community_submissions').update({ id: conflict.incoming_submission_id, status: 'approved' }, { proposed_data: sqlText`jsonb_set(proposed_data,ARRAY[${conflict.field_key}]::text[],${JSON.stringify(value)}::jsonb,TRUE)`, updated_at: sqlNow })
      }
      const submissionStatus = resolution === 'resolved_existing' || resolution === 'dismissed' ? 'rejected' : undefined
      await tableRepository(connection, 'geo_data_conflicts').update({ id }, { status: resolution, resolution_note: note, resolved_by: req.admin.id, resolved_at: sqlNow })
      if (conflict.incoming_submission_id && submissionStatus) {
        await tableRepository(connection, 'geo_community_submissions').update({ id: conflict.incoming_submission_id, status: 'approved' }, { status: 'rejected', updated_at: sqlNow })
        await connection.execute(`INSERT INTO geo_submission_reviews(submission_id,actor_id,action,previous_status,new_status,note)
          SELECT id,?,'reject',status,'rejected',? FROM geo_community_submissions WHERE id=? AND status='approved'`, [req.admin.id,note,conflict.incoming_submission_id])
      }
      await tableRepository(connection, 'geo_data_audit_logs').insert({ actor_id: req.admin.id, action: `conflict.${resolution}`, target_type: 'geo_data_conflict', target_id: id, details: JSON.stringify({ field: conflict.field_key, note, submissionId: conflict.incoming_submission_id || null }) })
      await connection.commit()
      return res.json({ id, resolution, publishedValue: ['resolved_incoming','resolved_custom'].includes(resolution) })
    } catch (error) { await connection?.rollback().catch(()=>{}); const code=Number(error?.status)||503; if(code>=500)console.error('Geographic conflict resolution failed:',error.message); return res.status(code).json({error:code<500?error.message:'The data conflict could not be resolved.'}) }
    finally { connection?.release() }
  })
}
