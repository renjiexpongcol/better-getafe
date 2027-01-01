import { sqlNotNull, sqlNow, sqlText, tableRepository } from '../database/tableRepository.js'
import crypto from 'node:crypto'
import { getCmsPool } from './database.js'

export function normalizeSearchTerm(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US')
}

function cleanSearchTerm(value, field, maxLength = 160) {
  if (typeof value !== 'string') throw Object.assign(new Error(`${field} is required.`), { status: 400 })
  const term = value.trim().replace(/\s+/g, ' ')
  if (!term || term.length > maxLength || /[\0\r\n]/.test(term)) throw Object.assign(new Error(`Enter a valid ${field.toLowerCase()}.`), { status: 400 })
  return term
}

export function validateSearchTopicPayload(body = {}) {
  const label = cleanSearchTerm(body.label, 'Label', 120)
  const canonicalQuery = cleanSearchTerm(body.canonicalQuery, 'Canonical query')
  if (typeof body.publicVisible !== 'boolean') throw Object.assign(new Error('Choose whether this topic is public.'), { status: 400 })
  const pinOrder = body.pinOrder === null || body.pinOrder === '' || body.pinOrder === undefined ? null : Number(body.pinOrder)
  if (pinOrder !== null && (!Number.isInteger(pinOrder) || pinOrder < 1 || pinOrder > 1000)) throw Object.assign(new Error('Pin order must be a whole number from 1 to 1000.'), { status: 400 })
  if (!Array.isArray(body.aliases) || body.aliases.length > 30) throw Object.assign(new Error('Add no more than 30 aliases.'), { status: 400 })
  const aliases = body.aliases.map(value => cleanSearchTerm(value, 'Alias')).filter(value => normalizeSearchTerm(value) !== normalizeSearchTerm(canonicalQuery))
  const terms = new Map([[normalizeSearchTerm(canonicalQuery), { term: canonicalQuery, canonical: true }]])
  for (const alias of aliases) {
    const key = normalizeSearchTerm(alias)
    const previous = terms.get(key)
    if (!previous) terms.set(key, { term: alias, canonical: false })
  }
  return { label, canonicalQuery, normalizedQuery: normalizeSearchTerm(canonicalQuery), publicVisible: body.publicVisible, pinOrder, terms: [...terms.entries()] }
}

function reportDatabaseError(error, action) {
  console.warn(JSON.stringify({ event: 'site_search', action, code: error?.code || 'DATABASE_ERROR' }))
}

async function publicSuggestions() {
  const pool = await getCmsPool()
  const pinned = await tableRepository(pool, 'search_topics').find({
    select: ['id', 'label', sqlText`canonical_query AS "canonicalQuery"`, sqlText`pin_order AS "pinOrder"`],
    where: { public_visible: true, pin_order: sqlNotNull }, order: { pin_order: 'ASC', normalized_query: 'ASC', id: 'ASC' },
  })
  const terms = await tableRepository(pool, 'search_topic_terms').find({
    as: 'st', select: [sqlText`st.topic_id AS "topicId"`, 'term', sqlText`st.normalized_term AS "normalizedTerm"`, sqlText`t.canonical_query AS "canonicalQuery"`],
    join: [{ inner: 'search_topics', as: 't', on: sqlText`t.id = st.topic_id` }], order: { normalized_term: 'ASC' },
  })
  return { pinned, terms }
}

async function getAdminTopics() {
  const rows = await tableRepository(await getCmsPool(), 'search_topics').find({
    as: 't',
    select: ['id', 'label', sqlText`t.canonical_query AS "canonicalQuery"`, sqlText`t.public_visible AS "publicVisible"`, sqlText`t.pin_order AS "pinOrder"`, sqlText`t.created_at AS "createdAt"`, sqlText`t.updated_at AS "updatedAt"`, sqlText`st.term`, sqlText`st.is_canonical AS "isCanonical"`],
    join: [{ left: 'search_topic_terms', as: 'st', on: sqlText`st.topic_id = t.id` }],
    order: sqlText`t.normalized_query ASC, st.is_canonical DESC, st.normalized_term ASC`,
  })
  const topics = new Map()
  for (const row of rows) {
    if (!topics.has(row.id)) topics.set(row.id, { id: row.id, label: row.label, canonicalQuery: row.canonicalQuery, publicVisible: row.publicVisible, pinOrder: row.pinOrder, createdAt: row.createdAt, updatedAt: row.updatedAt, aliases: [] })
    if (row.term && !row.isCanonical) topics.get(row.id).aliases.push(row.term)
  }
  return [...topics.values()]
}

async function saveTopic(topicId, payload) {
  const topic = validateSearchTopicPayload(payload)
  const pool = await getCmsPool()
  const connection = await pool.getConnection()
  const id = topicId || crypto.randomUUID()
  try {
    await connection.beginTransaction()
    if (topicId) {
      const current = await tableRepository(connection, 'search_topics').find({ select: ['id'], where: { id: topicId }, lock: true })
      if (!current.length) throw Object.assign(new Error('Search topic was not found.'), { status: 404 })
      await tableRepository(connection, 'search_topics').update({ id: topicId }, { label: topic.label, canonical_query: topic.canonicalQuery, normalized_query: topic.normalizedQuery, public_visible: topic.publicVisible, pin_order: topic.pinOrder, updated_at: sqlNow })
      await tableRepository(connection, 'search_topic_terms').delete({ topic_id: topicId })
    } else {
      await tableRepository(connection, 'search_topics').insert({ id, label: topic.label, canonical_query: topic.canonicalQuery, normalized_query: topic.normalizedQuery, public_visible: topic.publicVisible, pin_order: topic.pinOrder })
    }
    for (const [normalizedTerm, term] of topic.terms) {
      await tableRepository(connection, 'search_topic_terms').insert({ normalized_term: normalizedTerm, term: term.term, topic_id: id, is_canonical: term.canonical })
    }
    await connection.commit()
    return { id, ...topic, aliases: topic.terms.filter(([, value]) => !value.canonical).map(([, value]) => value.term) }
  } catch (error) {
    await connection.rollback().catch(() => {})
    if (error?.code === '23505') throw Object.assign(new Error('A canonical query or alias already belongs to another topic.'), { status: 409 })
    throw error
  } finally {
    connection.release()
  }
}

export function registerSearchRoutes(app, { admin, permission }) {
  app.get('/api/search/suggestions', async (_req, res) => {
    try {
      const result = await publicSuggestions()
      res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300').json(result)
    } catch (error) {
      reportDatabaseError(error, 'suggestions')
      res.set('Cache-Control', 'no-store').status(503).json({ error: 'Search suggestions are temporarily unavailable.' })
    }
  })
  app.get('/api/admin/search/topics', admin, permission('search.manage'), async (_req, res) => {
    try { res.set('Cache-Control', 'no-store, private').json({ items: await getAdminTopics() }) }
    catch (error) { reportDatabaseError(error, 'admin_topics'); res.status(503).json({ error: 'Search topics are temporarily unavailable.' }) }
  })
  app.post('/api/admin/search/topics', admin, permission('search.manage'), async (req, res) => {
    try { res.set('Cache-Control', 'no-store, private').status(201).json({ item: await saveTopic(null, req.body) }) }
    catch (error) {
      const status = [400, 404, 409].includes(Number(error?.status)) ? Number(error.status) : 503
      if (status === 503) reportDatabaseError(error, 'save_topic')
      res.set('Cache-Control', 'no-store, private').status(status).json({ error: error.message || 'Search topic could not be saved.' })
    }
  })
  app.put('/api/admin/search/topics/:id', admin, permission('search.manage'), async (req, res) => {
    try { res.set('Cache-Control', 'no-store, private').json({ item: await saveTopic(req.params.id, req.body) }) }
    catch (error) {
      const status = [400, 404, 409].includes(Number(error?.status)) ? Number(error.status) : 503
      if (status === 503) reportDatabaseError(error, 'save_topic')
      res.set('Cache-Control', 'no-store, private').status(status).json({ error: error.message || 'Search topic could not be saved.' })
    }
  })
}
