import { sqlNotNull, sqlNow, sqlText, tableRepository } from '../database/tableRepository.js'
import crypto from 'node:crypto'
import { barangays } from '../../../src/data/barangays.js'
import { getCmsPool } from './database.js'
import { cacheService } from './cacheService.js'
import { publicCacheHeaders, purgePublicCache } from './publicCache.js'
import { hasAccess } from './authorizationService.js'

const categories = new Set(['national-holiday','provincial-holiday','municipal-holiday','barangay-fiesta','municipal-event','public-meeting','community-activity','commemorative-day'])
const barangayNames = new Map(barangays.map(item => [item.id, item.name]))
const barangayIds = new Set(barangayNames.keys())
const datePattern = /^\d{4}-\d{2}-\d{2}$/
const fail = (message, status = 422) => Object.assign(new Error(message), { status })
const safeUrl = value => { try { const url = new URL(value); return ['https:','http:'].includes(url.protocol) } catch { return false } }
async function rows(pool, sql, params = []) { const [result] = await pool.execute(sql, params); return result || [] }
function validDate(value) { if (!datePattern.test(String(value || ''))) return false; const date = new Date(`${value}T00:00:00Z`); return !Number.isNaN(date.getTime()) && date.toISOString().slice(0,10) === value }
function dateOnly(value) {
  if (!(value instanceof Date)) return String(value || '').slice(0,10)
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Manila', year:'numeric', month:'2-digit', day:'2-digit' }).formatToParts(value)
  return `${parts.find(part=>part.type==='year')?.value}-${parts.find(part=>part.type==='month')?.value}-${parts.find(part=>part.type==='day')?.value}`
}
export function validateRange(query) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Manila', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date())
  const start = query.start || `${today.slice(0,4)}-${today.slice(5,7)}-01`
  const end = query.end || `${start.slice(0,7)}-${new Date(Date.UTC(Number(start.slice(0,4)),Number(start.slice(5,7)),0)).getUTCDate().toString().padStart(2,'0')}`
  const span = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000
  if (!validDate(start) || !validDate(end) || span < 0 || span > 92) throw fail('Choose a valid calendar range of 93 days or less.')
  return { start, end }
}
function coverageName(record) {
  if (record.coverage_type === 'barangay') return `Barangay ${barangayNames.get(record.barangay_id) || record.coverage_name}`
  return { national:'Philippines', province:'Bohol', municipality:'Municipality of Getafe' }[record.coverage_type] || ''
}
function calendarDto(record) {
  const classificationLabels={regular_holiday:'Regular holiday',special_non_working:'Special non-working',special_working:'Special working',commemorative:'Commemorative day',fiesta:'Fiesta',event:'Event',public_meeting:'Public meeting',unclassified:'Needs classification'}
  const classification=record.classification || 'unclassified'
  return {
    id: `calendar:${record.id}`, record_id:record.id, origin:'municipal_calendar', title:record.title,
    description:record.description || '', excerpt:record.description || '', category:record.category_id, classification,
    category_label:classification==='unclassified'?record.category_label:`${record.category_label} · ${classificationLabels[classification]||classification}`,
    start_date:dateOnly(record.start_date), end_date:dateOnly(record.end_date),
    event_start_at:record.start_time ? `${dateOnly(record.start_date)}T${String(record.start_time).slice(0,8)}+08:00` : dateOnly(record.start_date),
    event_end_at:record.end_time ? `${dateOnly(record.end_date)}T${String(record.end_time).slice(0,8)}+08:00` : dateOnly(record.end_date),
    all_day:record.all_day, timezone:'Asia/Manila', location:record.location || '', coverage_type:record.coverage_type, coverage_name:coverageName(record),
    barangay_id:record.barangay_id || null, patron_saint:record.patron_saint || '', source_url:record.source_url || '',
    legal_reference:record.legal_reference || '', verification_status:record.verification_status,
    slug:null, url:null, recurrence:record.recurrence || {},
  }
}
function cmsDto(row) {
  const category = row.content_type === 'meeting' ? 'public-meeting' : row.content_type === 'event' ? 'municipal-event' : 'community-activity'
  return { ...row, id:`news:${row.id}`, news_id:row.id, origin:'cms', category, category_label: category === 'public-meeting' ? 'Public Meeting' : category === 'municipal-event' ? 'Municipal Event' : 'Community Activity', start_date:row.start_date, end_date:row.end_date, all_day:false, timezone:'Asia/Manila', url:`/events/${encodeURIComponent(row.slug)}`, verification_status:'verified' }
}
function dedupe(items) {
  const seen = new Set()
  return items.filter(item => {
    const key = item.record_id ? `record:${item.record_id}:${item.start_date}` : item.news_id ? `news:${item.news_id}` : `${item.category}:${item.start_date}:${item.title.trim().toLowerCase()}`
    if (seen.has(key)) return false
    seen.add(key); return true
  }).sort((a,b) => a.start_date.localeCompare(b.start_date) || a.title.localeCompare(b.title))
}
export function calendarOccurrences(record,start,end) {
  const recurrence=typeof record.recurrence==='string'?JSON.parse(record.recurrence||'{}'):record.recurrence||{}
  if(recurrence.frequency!=='yearly')return [record]
  // Start a year early: an occurrence can run across New Year into this range.
  const firstYear=Number(start.slice(0,4))-1,lastYear=Number(end.slice(0,4)),month=Number(recurrence.month),day=Number(recurrence.day)
  if(month<1||month>12||(!Number.isInteger(day)&&!['saturday',6].includes(recurrence.weekday))||day<1||day>31)return []
  const originalStart=dateOnly(record.start_date),originalEnd=dateOnly(record.end_date)
  const duration=Math.max(0,Math.round((Date.parse(`${originalEnd}T00:00:00Z`)-Date.parse(`${originalStart}T00:00:00Z`))/86400000))
  const items=[]
  for(let year=firstYear;year<=lastYear;year++){
    let actualDay
    if(['saturday',6].includes(recurrence.weekday)&&(recurrence.ordinal==='last'||recurrence.ordinal===-1)){actualDay=new Date(Date.UTC(year,month,0)).getUTCDate();while(new Date(Date.UTC(year,month-1,actualDay)).getUTCDay()!==6)actualDay--}
    else actualDay=Math.min(day,new Date(Date.UTC(year,month,0)).getUTCDate())
    const date=`${year}-${String(month).padStart(2,'0')}-${String(actualDay).padStart(2,'0')}`
    const finish=new Date(Date.parse(`${date}T00:00:00Z`)+duration*86400000).toISOString().slice(0,10)
    if(date<=end&&finish>=start)items.push({...record,start_date:date,end_date:finish,occurrence_id:`${record.id}:${date}`})
  }
  return items
}
async function publicCalendar(query) {
  const { start, end } = validateRange(query)
  const category = categories.has(query.category) ? query.category : null
  const barangay = barangayIds.has(query.barangay) ? query.barangay : null
  const cacheKey = JSON.stringify({ start,end,category,barangay })
  const load = async () => {
    const pool = await getCmsPool()
    const local = await tableRepository(pool, 'municipal_calendar_records').find({ as: 'r', select: [sqlText`r.*`, sqlText`c.label AS category_label`], join: [{ inner: 'calendar_categories', as: 'c', on: sqlText`c.id=r.category_id` }], where: [sqlText`r.publication_status='published'`, sqlText`r.verification_status='verified'`, sqlText`((r.start_date <= ${end}::date AND r.end_date >= ${start}::date) OR r.recurrence->>'frequency'='yearly')`, sqlText`(r.coverage_type IN ('national','municipality') OR (r.coverage_type='province' AND lower(r.coverage_name)='bohol') OR (r.coverage_type='barangay' AND r.barangay_id=ANY(${barangay ? [barangay] : [...barangayIds]}::text[])))`, sqlText`(${category}::text IS NULL OR r.category_id=${category})`, sqlText`(${barangay}::text IS NULL OR r.barangay_id IS NULL OR r.barangay_id=${barangay})`], order: sqlText`r.start_date,r.title` })
    const cms = await tableRepository(pool, 'news').find({ as: 'n', select: [sqlText`n.id`, sqlText`n.title`, sqlText`n.slug`, sqlText`n.excerpt`, sqlText`n.content_type`, sqlText`n.event_start_at`, sqlText`n.event_end_at`, sqlText`(n.event_start_at AT TIME ZONE 'Asia/Manila')::date::text AS start_date`, sqlText`COALESCE((n.event_end_at AT TIME ZONE 'Asia/Manila')::date::text,(n.event_start_at AT TIME ZONE 'Asia/Manila')::date::text) AS end_date`, sqlText`n.featured_image`, sqlText`COALESCE(to_jsonb(n)->>'event_location','') AS location`, sqlText`COALESCE(to_jsonb(n)->>'event_location','') AS venue`, sqlText`c.name AS cms_category`], join: [{ left: 'categories', as: 'c', on: sqlText`c.id=n.category_id` }], where: [sqlText`n.status='published'`, sqlText`n.published_at <= CURRENT_TIMESTAMP`, sqlText`n.content_type <> 'resolution'`, sqlText`(n.show_in_events=TRUE OR n.show_in_upcoming=TRUE)`, sqlText`n.event_start_at IS NOT NULL`, sqlText`COALESCE((n.event_end_at AT TIME ZONE 'Asia/Manila')::date,(n.event_start_at AT TIME ZONE 'Asia/Manila')::date) >= ${start}::date`, sqlText`(n.event_start_at AT TIME ZONE 'Asia/Manila')::date <= ${end}::date`], order: sqlText`n.event_start_at,n.title` })
    const associatedNews = new Set(cms.map(item => String(item.id)))
    const entries = local.filter(item => !item.related_news_id || !associatedNews.has(String(item.related_news_id))).flatMap(record=>calendarOccurrences(record,start,end)).map(calendarDto).map(item=>({...item,id:`calendar:${item.record_id}:${item.start_date}`}))
    const filteredCms = cms.map(cmsDto).filter(item=>(!category||item.category===category)&&(!barangay||item.barangay_id===barangay||!item.barangay_id))
    return { items:dedupe([...entries,...filteredCms]), start, end, timezone:'Asia/Manila', generated_at:new Date().toISOString() }
  }
  const item = await cacheService.getOrSetStale('municipal-calendar-public', cacheKey, load, { ttlSeconds:30, staleSeconds:300 })
  return { item }
}
const fields = ['title','description','category_id','classification','start_date','end_date','all_day','start_time','end_time','coverage_type','coverage_name','barangay_id','location','patron_saint','source_id','source_url','legal_reference','verification_status','publication_status','recurrence','applicable_year','related_news_id']
function validateRecord(body, partial = false) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail('Enter calendar record details.')
  const data = Object.fromEntries(fields.filter(key => body[key] !== undefined).map(key => [key,body[key]]))
  if (!partial && ['title','category_id','start_date','end_date','coverage_type'].some(key => data[key] === undefined)) throw fail('Title, category, start and end dates, and geographic coverage are required.')
  if (!Object.keys(data).length) throw fail('No editable calendar fields were supplied.')
  if (data.title !== undefined && (typeof data.title !== 'string' || !data.title.trim() || data.title.length > 240)) throw fail('Enter a title of 1–240 characters.')
  if (data.category_id !== undefined && !categories.has(data.category_id)) throw fail('Choose a supported calendar category.')
  if (data.classification !== undefined && !['regular_holiday','special_non_working','special_working','commemorative','fiesta','event','public_meeting','unclassified'].includes(data.classification)) throw fail('Choose a supported calendar classification.')
  for (const key of ['start_date','end_date']) if (data[key] !== undefined && !validDate(data[key])) throw fail(`${key} must be a valid calendar date.`)
  if (data.start_date && data.end_date && data.end_date < data.start_date) throw fail('End date must be on or after start date.')
  if (data.coverage_type !== undefined && !['national','province','municipality','barangay'].includes(data.coverage_type)) throw fail('Choose a supported geographic coverage.')
  if (data.barangay_id && !barangayIds.has(data.barangay_id)) throw fail('Choose a barangay from the Getafe registry.')
  if (data.coverage_type === 'barangay' && !data.barangay_id) throw fail('Choose the barangay where this record applies.')
  if (data.source_url && !safeUrl(data.source_url)) throw fail('Source URL must use HTTP or HTTPS.')
  for (const key of ['all_day']) if (data[key] !== undefined && typeof data[key] !== 'boolean') throw fail(`${key} must be true or false.`)
  for (const key of ['description','coverage_name','location','patron_saint','legal_reference','source_id','related_news_id']) if (data[key] !== undefined && typeof data[key] !== 'string') throw fail(`${key} must be text.`)
  if (data.verification_status !== undefined && !['verified','review_required','rejected'].includes(data.verification_status)) throw fail('Choose a supported verification status.')
  if (data.publication_status !== undefined && !['draft','published','archived'].includes(data.publication_status)) throw fail('Choose a supported publication status.')
  if (data.recurrence !== undefined && (!data.recurrence || typeof data.recurrence !== 'object' || Array.isArray(data.recurrence))) throw fail('Recurrence must be a rule object.')
  if (data.applicable_year !== undefined && data.applicable_year !== null && (!Number.isInteger(data.applicable_year) || data.applicable_year < 1900 || data.applicable_year > 2200)) throw fail('Enter a valid applicable year.')
  return data
}
const result = work => async (req,res) => {
  try { await work(req,res) }
  catch (error) {
    if (error.status) return res.status(error.status).json({ error:error.message })
    if (error.code === '23505') return res.status(409).json({ error:'A matching calendar record already exists.' })
    console.error('Municipal calendar request failed:', error.message)
    return res.status(503).json({ error:'Calendar information is temporarily unavailable.' })
  }
}
async function invalidateCalendar() { await cacheService.invalidate('municipal-calendar-public'); await purgePublicCache('municipal-calendar-public') }
async function require(actor, permission) { if (!await hasAccess(actor,permission)) throw Object.assign(new Error('You do not have permission for this calendar action.'),{status:403,permission}) }
async function audit(pool, req, action, recordId, before, after) {
  await tableRepository(pool, 'calendar_audit_logs').insert({ id: crypto.randomUUID(), actor_id: req.admin?.id || null, action, record_id: recordId, previous_data: before ? JSON.stringify(before) : null, new_data: after ? JSON.stringify(after) : null, created_at: sqlNow })
}

export function registerCalendarRoutes(app, { admin } = {}) {
  // Admin calendar routes need the CMS session middleware: it sets req.admin,
  // which every permission check below reads.
  if (typeof admin !== 'function') throw new TypeError('registerCalendarRoutes requires the admin session middleware.')
  app.get('/api/public/calendar', result(async (req,res) => { const {item}=await publicCalendar(req.query); publicCacheHeaders(res,'municipal-calendar-public',30); res.json(item) }))
  app.get('/api/public/calendar/upcoming', result(async (req,res) => {
    const start = req.query.start || new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
    if (!validDate(start)) throw fail('Choose a valid calendar start date.')
    // The longest range validateRange accepts.
    const end = req.query.end || new Date(Date.parse(`${start}T00:00:00Z`) + 92 * 86400000).toISOString().slice(0,10)
    const {item}=await publicCalendar({...req.query,start,end}); publicCacheHeaders(res,'municipal-calendar-public',30); res.json(item)
  }))
  app.get('/api/public/calendar/holidays', result(async (req,res) => { const {item}=await publicCalendar({...req.query,category:req.query.category || 'national-holiday'}); publicCacheHeaders(res,'municipal-calendar-public',30); res.json({items:item.items,start:item.start,end:item.end}) }))
  app.get('/api/public/calendar/fiestas', result(async (req,res) => { const {item}=await publicCalendar({...req.query,category:'barangay-fiesta'}); publicCacheHeaders(res,'municipal-calendar-public',30); res.json({items:item.items,start:item.start,end:item.end}) }))

  app.get('/api/admin/calendar', admin, result(async (req,res) => {
    await require(req.admin,'calendar.view')
    const pool=await getCmsPool()
    const [records,sources,runs,cats,settings,cmsEvents]=await Promise.all([
      tableRepository(pool, 'municipal_calendar_records').find({ as: 'r', select: [sqlText`r.*`, sqlText`c.label AS category_label`], join: [{ inner: 'calendar_categories', as: 'c', on: sqlText`c.id=r.category_id` }], order: sqlText`r.start_date DESC,r.updated_at DESC`, take: 500 }),
      tableRepository(pool, 'calendar_sources').find({ select: '*', order: { name: 'ASC' } }),
      tableRepository(pool, 'calendar_sync_runs').find({ select: '*', order: { started_at: 'DESC' }, take: 50 }),
      tableRepository(pool, 'calendar_categories').find({ select: '*', order: { display_order: 'ASC' } }),
      tableRepository(pool, 'calendar_settings').find({ select: '*', where: { singleton: true } }),
      tableRepository(pool, 'news').find({ select: ['id', 'title', 'slug', 'content_type', 'status', 'published_at', 'event_start_at', 'event_end_at', 'show_in_events', 'show_in_upcoming'], where: [{ event_start_at: sqlNotNull }, sqlText`content_type IN ('event','meeting')`], order: { event_start_at: 'DESC' }, take: 500 }),
    ])
    res.json({records,sources,runs,categories:cats,settings:settings[0] || null,cmsEvents,barangays:barangays.map(({id,name})=>({id,name}))})
  }))
  app.post('/api/admin/calendar/records', admin, result(async (req,res) => {
    await require(req.admin,'calendar.manage')
    const data=validateRecord(req.body)
    if (data.publication_status === 'published' && (data.verification_status !== 'verified' || !data.source_url)) throw fail('Only verified records with a source URL can be published.')
    if (data.verification_status === 'verified' || data.publication_status === 'published') {
      await require(req.admin,'calendar.verify')
      const pool=await getCmsPool(), [source]=data.source_id?await tableRepository(pool, 'calendar_sources').find({ select: ['source_type'], where: { id: data.source_id } }):[]
      if(!source||!['government','official_social'].includes(source.source_type))throw fail('Attach an official government or verified municipal source before verification.')
    }
    const pool=await getCmsPool(), id=crypto.randomUUID(), keys=Object.keys(data)
    const valueFor=key=>key==='recurrence'?JSON.stringify(data[key]):data[key]
    const actorId=req.admin?.id || null
    const item=(await rows(pool,`INSERT INTO municipal_calendar_records(id,${keys.join(',')},created_by,updated_by,created_at,updated_at) VALUES(?,${keys.map(()=>'?').join(',')},?, ?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING *`,[id,...keys.map(valueFor),actorId,actorId]))[0]
    await audit(pool,req,'record.created',id,null,item); await invalidateCalendar(); res.status(201).json({item})
  }))
  app.patch('/api/admin/calendar/records/:id', admin, result(async (req,res) => {
    await require(req.admin,'calendar.manage')
    const data=validateRecord(req.body,true), pool=await getCmsPool(), before=(await tableRepository(pool, 'municipal_calendar_records').find({ select: '*', where: { id: req.params.id } }))[0]
    if (!before) throw fail('Calendar record not found.',404)
    if ((data.end_date ?? dateOnly(before.end_date)) < (data.start_date ?? dateOnly(before.start_date))) throw fail('End date must be on or after start date.')
    const status=data.publication_status ?? before.publication_status, verification=data.verification_status ?? before.verification_status, source=data.source_url ?? before.source_url
    if (status==='published' && (verification!=='verified'||!source)) throw fail('Only verified records with a source URL can be published.')
    if (data.verification_status==='verified'||status==='published') {
      await require(req.admin,'calendar.verify')
      const sourceId=data.source_id ?? before.source_id
      const [source]=sourceId?await tableRepository(pool, 'calendar_sources').find({ select: ['source_type'], where: { id: sourceId } }):[]
      if(!source||!['government','official_social'].includes(source.source_type))throw fail('Attach an official government or verified municipal source before verification.')
    }
    const keys=Object.keys(data)
    const override = before.source_id ? JSON.stringify(data) : '{}'
    const item=(await rows(pool,`UPDATE municipal_calendar_records SET ${keys.map(key=>`${key}=?${key==='recurrence'?'::jsonb':''}`).join(',')},admin_override=admin_override || ?::jsonb,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=? RETURNING *`,[...keys.map(key=>key==='recurrence'?JSON.stringify(data[key]):data[key]),override,req.admin?.id || null,req.params.id]))[0]
    await audit(pool,req,'record.updated',req.params.id,before,item); await invalidateCalendar(); res.json({item})
  }))
  app.delete('/api/admin/calendar/records/:id', admin, result(async (req,res) => {
    await require(req.admin,'calendar.manage'); const pool=await getCmsPool(),before=(await tableRepository(pool, 'municipal_calendar_records').find({ select: '*', where: { id: req.params.id } }))[0]
    if (!before) throw fail('Calendar record not found.',404)
    const item=(await tableRepository(pool, 'municipal_calendar_records').update({ id: req.params.id }, { publication_status: 'archived', updated_by: req.admin?.id || null, updated_at: sqlNow }, { returning: '*' }))[0]
    await audit(pool,req,'record.archived',req.params.id,before,item); await invalidateCalendar(); res.json({item})
  }))
  app.post('/api/admin/calendar/sources', admin, result(async (req,res) => {
    await require(req.admin,'calendar.manage'); const {name,source_type,source_url,geographic_scope='national',enabled=true,notes=''}=req.body || {}
    if(typeof name!=='string'||!name.trim()||!['government','official_social','maintained_api','manual'].includes(source_type)||!safeUrl(source_url)||typeof enabled!=='boolean')throw fail('Enter a source name, supported type, valid URL, and enabled state.')
    const pool=await getCmsPool(), id=crypto.randomUUID(), item=(await tableRepository(pool, 'calendar_sources').insert({ id, name: name.trim(), source_type, source_url, geographic_scope, enabled, notes: String(notes).slice(0,1200) }, { returning: '*' }))[0]
    await invalidateCalendar(); res.status(201).json({item})
  }))
  app.patch('/api/admin/calendar/sources/:id', admin, result(async (req,res) => {
    await require(req.admin,'calendar.manage'); const allowed=['name','source_type','source_url','geographic_scope','enabled','notes'], data=Object.fromEntries(allowed.filter(key=>req.body?.[key]!==undefined).map(key=>[key,req.body[key]]))
    if(!Object.keys(data).length||data.source_url&&!safeUrl(data.source_url)||data.source_type&&!['government','official_social','maintained_api','manual'].includes(data.source_type))throw fail('Enter valid source details.')
    const pool=await getCmsPool(), keys=Object.keys(data), item=(await rows(pool,`UPDATE calendar_sources SET ${keys.map(key=>`${key}=?`).join(',')},updated_at=CURRENT_TIMESTAMP WHERE id=? RETURNING *`,[...keys.map(key=>data[key]),req.params.id]))[0]
    if(!item)throw fail('Calendar source not found.',404); res.json({item})
  }))
  app.patch('/api/admin/calendar/settings', admin, result(async (req,res) => {
    await require(req.admin,'calendar.manage'); const {automatic_sync_enabled,sync_interval_hours}=req.body || {}
    if(automatic_sync_enabled!==undefined&&typeof automatic_sync_enabled!=='boolean'||sync_interval_hours!==undefined&&(!Number.isInteger(sync_interval_hours)||sync_interval_hours<1||sync_interval_hours>720))throw fail('Enter valid calendar synchronization settings.')
    const pool=await getCmsPool(), item=(await tableRepository(pool, 'calendar_settings').update({ singleton: true }, { automatic_sync_enabled: sqlText`COALESCE(${automatic_sync_enabled ?? null},automatic_sync_enabled)`, sync_interval_hours: sqlText`COALESCE(${sync_interval_hours ?? null},sync_interval_hours)`, updated_by: req.admin?.id || null, updated_at: sqlNow }, { returning: '*' }))[0]
    res.json({item})
  }))
  app.post('/api/admin/calendar/sync', admin, result(async (req,res) => {
    await require(req.admin,'calendar.sync'); const { syncMunicipalCalendar }=await import('./calendarSyncService.js'); const item=await syncMunicipalCalendar({triggerType:'manual'}); await invalidateCalendar(); res.json(item)
  }))
}
