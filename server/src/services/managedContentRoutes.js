import { sqlNow, sqlText, tableRepository } from '../database/tableRepository.js'
import { noteCause } from './diagnostics.js'
import { managedContentRepository } from '../repositories/managedContentRepository.js'
import { getMediaById } from '../repositories/mediaRepository.js'
import { sanitizeRichText } from './sanitizeHtml.js'
import { createDownloadUrl, validateObjectKey } from './storage.js'
import { getCmsPool } from './database.js'
import crypto from 'node:crypto'
import { cacheService } from './cacheService.js'
import { publicCacheHeaders } from './publicCache.js'
import { indexNow } from './indexNow.js'

// The public page that shows each piece of managed content.
const contentPaths = {
  home: '/', help: '/help', hotlines: '/emergency-hotlines',
  'page-certificates': '/services/certificates', 'page-health': '/services/health', 'page-education': '/services/education', 'page-barangay-clearance': '/services/barangay-clearance',
  'page-privacy': '/legal/privacy', 'page-terms': '/legal/terms', 'page-cookies': '/legal/cookies',
}
// These pages always exist; unpublishing only returns them to their standard text.
const publishedPage = async (repository, key) => {
  if (!contentPaths[key]) return []
  const item = await repository.find(key)
  return [{ path: contentPaths[key], content: item && [item.title, item.content] }]
}

const kinds = new Set(['page','hotlines','navigation','actions','home','help'])
const keyPattern = /^[a-z0-9][a-z0-9-]{0,119}$/
const handbookKey = 'page-student-handbook'
const mediaIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
function validateShape(content, kind) {
  const object = value => value && typeof value === 'object' && !Array.isArray(value)
  const strings = (value, fields, required = []) => {
    if (!object(value) || fields.some(field => value[field] !== undefined && typeof value[field] !== 'string') || required.some(field => !value[field]?.trim())) throw new Error('Enter valid text for each content field.')
  }
  const rows = (value, check) => { if (value === undefined) return; if (!Array.isArray(value)) throw new Error('Content lists must contain individual items.'); value.forEach(check) }
  if (kind === 'page') {
    strings(content, ['title','subtitle','body'])
    rows(content.sections, item => strings(item, ['id','title','body'], ['title']))
    if (content.service !== undefined) {
      const service = content.service
      strings(service, ['kicker','title','subtitle','intro','backLabel','requirementsTitle','stepsTitle','variant'])
      rows(service.services, item => {
        strings(item, ['name','desc'], ['name'])
        if (!Array.isArray(item.requirements) || !item.requirements.every(text => typeof text === 'string')) throw new Error('Enter individual requirement labels.')
      })
      rows(service.steps, item => { strings(item, ['text'], ['text']); if (item.n !== undefined && !Number.isInteger(item.n)) throw new Error('Enter a valid step number.') })
      if (service.office !== undefined) strings(service.office, ['name','location','hours'])
      if (service.contact !== undefined) strings(service.contact, ['phone','email'])
      rows(service.related, item => strings(item, ['name','desc','url','email','img'], ['name','url']))
    }
  }
  if (kind === 'home') strings(content, ['title','description','image','mayorMessage','aboutTitle','aboutBody','helpTitle','helpBody'])
  if (kind === 'hotlines') {
    if (content.emergency !== undefined) strings(content.emergency, ['number','label','tel'])
    rows(content.items, item => {
      strings(item, ['id','name','category','description','icon'], ['id','name','category'])
      if (!Array.isArray(item.numbers) || !item.numbers.every(number => typeof number === 'string' && number.trim())) throw new Error('Each hotline needs valid contact numbers.')
      if (item.urgent !== undefined && typeof item.urgent !== 'boolean') throw new Error('Choose a valid urgency state.')
    })
    rows(content.quickDial, item => strings(item, ['number','name','note','tel'], ['number','name','tel']))
    rows(content.tips, item => strings(item, ['title','text','icon'], ['title','text']))
  }
  if (kind === 'navigation') {
    rows(content.menus, menu => { strings(menu, ['key','label'], ['key','label']); rows(menu.items, item => strings(item, ['name','url','description','icon'], ['name','url'])) })
    for (const group of ['explore','government','judiciary','social']) rows(content[group], item => strings(item, ['name','url'], ['name','url']))
  }
  if (kind === 'actions') rows(content.items, item => strings(item, ['title','description','url','icon'], ['title','url']))
  if (kind === 'help') rows(content.items, item => strings(item, ['title','body'], ['title','body']))
}
function clean(value, depth = 0) {
  if (depth > 12) throw new Error('Content is nested too deeply.')
  if (typeof value === 'string') return sanitizeRichText(value)
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return value
  if (Array.isArray(value)) { if (value.length > 1000) throw new Error('Too many content items.'); return value.map(item => clean(item, depth + 1)) }
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    if (['__proto__','constructor','prototype'].includes(key)) throw new Error('Invalid content field.')
    if (['href','url','tel','image','img','photo'].includes(key) && item && !/^(?:\/(?!\/)|https?:\/\/|tel:[+0-9]|mailto:)/i.test(item)) throw new Error('Enter a valid link or contact destination.')
    return [key, clean(item, depth + 1)]
  }))
  throw new Error('Invalid content value.')
}
export function validateManagedContent(data) {
  if (!data || !kinds.has(data.kind) || !String(data.title || '').trim() || !Number.isInteger(data.version) || data.version < 0 || typeof data.published !== 'boolean' || !data.content || typeof data.content !== 'object' || Array.isArray(data.content)) throw new Error('Enter a title, content, publishing state, and current version.')
  if (JSON.stringify(data.content).length > 500000) throw new Error('Content is too large.')
  const content = clean(data.content)
  validateShape(content, data.kind)
  if (data.kind === 'hotlines') {
    for (const item of content.items || []) if (!item.id || !item.name || !item.category || !Array.isArray(item.numbers) || !item.numbers.every(number => typeof number === 'string')) throw new Error('Each hotline needs an ID, name, category, and contact numbers.')
  }
  return { title: String(data.title).trim().slice(0, 200), kind: data.kind, version: data.version, published: data.published, content }
}
export function registerManagedContentRoutes(app, { admin, permission, repository = managedContentRepository(), findMedia = getMediaById, downloadUrl = createDownloadUrl }) {
  async function findHandbookPdf(item) {
    const id = item?.content?.mediaId
    if (typeof id !== 'string' || !mediaIdPattern.test(id)) return null
    const media = await findMedia(id)
    if (media?.status !== 'active' || media.content_type !== 'application/pdf'
      || !validateObjectKey(media.storage_path) || /^(citizen-private|profiles|eservices)\//i.test(media.storage_path)) return null
    return media
  }
  async function decorateHandbook(item) {
    if (!item) return null
    const media = await findHandbookPdf(item)
    return { ...item, file: media ? { id: media.id, name: media.original_filename } : null }
  }
  const handle = work => async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try {
      if (req.params.key && !keyPattern.test(req.params.key)) return res.status(400).json({ error: 'Invalid content identifier.' })
      await work(req, res)
    } catch (error) { noteCause(error); res.status(error.status || 503).json({ error: error.status ? error.message : 'Content is temporarily unavailable. Please try again.' }) }
  }
  app.get('/api/public/content/:key', handle(async (req, res) => {
    const handbook = req.params.key === handbookKey
    if (handbook && req.query.download === '1') {
      const media = await findHandbookPdf(await repository.find(handbookKey))
      if (!media) return res.status(404).json({ error: 'The student handbook PDF is not available.' })
      const url = await downloadUrl(media.storage_path, media.storage_bucket, media.storage_provider)
      return res.redirect(url)
    }
    const group = `managed-content-${req.params.key}`
    const item = await cacheService.getOrSet(group, 'published', () => repository.find(req.params.key), 30)
    publicCacheHeaders(res, group, ['hotlines', 'actions'].includes(req.params.key) ? 5 : 30)
    if (handbook) return res.json({ item: item ? { content: { available: Boolean(await findHandbookPdf(item)) } } : null })
    res.json({ item })
  }))
  const guard = [admin, permission('content.news.manage')]
  app.get('/api/admin/public-content', ...guard, handle(async (_req, res) => res.json({ items: await repository.list() })))
  app.get('/api/admin/public-content/:key', ...guard, handle(async (req, res) => {
    const item = await repository.find(req.params.key, true)
    res.json({ item: req.params.key === handbookKey ? await decorateHandbook(item) : item })
  }))
  app.put('/api/admin/public-content/:key', ...guard, handle(async (req, res) => {
    let data
    try {
      data = validateManagedContent(req.body)
      const expected = req.params.key.startsWith('page-') ? 'page' : ['hotlines','navigation','actions','home','help'].includes(req.params.key) ? req.params.key : null
      if (expected && data.kind !== expected) throw new Error('Choose the content type assigned to this page.')
    } catch (error) { error.status = 422; throw error }
    const actorId = req.admin?.id
    if (!actorId) return res.status(403).json({ error: 'An authenticated editor is required.' })
    if (req.params.key === handbookKey) {
      const mediaId = data.content.mediaId
      data.content = { mediaId: typeof mediaId === 'string' ? mediaId : '' }
      if (data.published && !(await findHandbookPdf(data))) {
        return res.status(422).json({ error: 'Upload a valid student handbook PDF before publishing.' })
      }
      const item = await repository.save(handbookKey, data, actorId)
      await cacheService.invalidate(`managed-content-${handbookKey}`)
      return res.json({ item: await decorateHandbook(item) })
    }
    const readPage = () => publishedPage(repository, req.params.key)
    const before = await indexNow.snapshot(readPage)
    const item = await repository.save(req.params.key, data, actorId)
    await cacheService.invalidate(`managed-content-${req.params.key}`)
    indexNow.announce(before, readPage)
    const pool = await getCmsPool()
    const generatedId = String(req.body?.ai_generation_id || '')
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(generatedId)
    const sourceRef = `managed:${req.params.key}`
    let publishedGeneration = false
    if (isUuid) {
      const linked = await tableRepository(pool, 'ai_content_generations').update({ id: generatedId, user_id: actorId }, { published_article_id: sourceRef, reviewed_at: sqlText`COALESCE(reviewed_at,CURRENT_TIMESTAMP)`, publication_status: sqlText`CASE WHEN ${data.published} THEN 'published' ELSE 'pending_review' END`, published_at: sqlText`CASE WHEN ${data.published} THEN CURRENT_TIMESTAMP ELSE NULL END` }, { returning: ['id'] })
      publishedGeneration = data.published && linked.length > 0
    } else if (data.published) {
      const linked = await tableRepository(pool, 'ai_content_generations').update([{ published_article_id: sourceRef }, sqlText`publication_status<>'published'`], { publication_status: 'published', reviewed_at: sqlText`COALESCE(reviewed_at,CURRENT_TIMESTAMP)`, published_at: sqlNow }, { returning: ['id'] })
      publishedGeneration = linked.length > 0
    }
    if (publishedGeneration) await tableRepository(pool, 'ai_audit_logs').insert({ id: crypto.randomUUID(), user_id: actorId, action: 'ai.content.published', module_key: null, details: JSON.stringify({ source: 'managed_public_content', contentKey: req.params.key, generationId: generatedId || null }), ip_address: req.ip || '' })
    res.json({ item })
  }))
}
