import { sqlNow, sqlText, tableRepository } from '../database/tableRepository.js'
import crypto from 'node:crypto'
import { getCmsPool } from './database.js'

// The shared database layer numbers `?` placeholders itself and rejects native
// `$n` placeholders with a parameter-count error. These queries use `$n` (with
// reuse such as `$4` twice), so translate them to positional `?` parameters.
function positionalSql(sql, params) {
  if (!/\$\d+/.test(sql)) return [sql, params]
  const values = []
  const text = sql.replace(/\$(\d+)/g, (_match, position) => {
    const index = Number(position) - 1
    if (index < 0 || index >= params.length) throw new Error('Calendar sync query has an invalid parameter index.')
    values.push(params[index])
    return '?'
  })
  return [text, values]
}
const execute = async (pool, sql, params = []) => { const [result] = await pool.execute(...positionalSql(sql, params)); return result || [] }
const categoriesForType = types => types?.includes('Observance') ? 'commemorative-day' : 'national-holiday'
const officialSearch = year => `https://officialgazette.gov.ph/wp-json/wp/v2/search?search=${encodeURIComponent(`declaring regular holidays special non-working days ${year}`)}&per_page=20`
const boundedFetch = async (url, timeoutMs = 12000) => {
  const response = await fetch(url,{signal:AbortSignal.timeout(timeoutMs),headers:{'User-Agent':'BetterGetafeCalendar/1.0 (municipal information service)','Accept':'application/json'}})
  if (!response.ok) throw Object.assign(new Error(`Calendar source returned ${response.status}.`),{code:'CALENDAR_SOURCE_UNAVAILABLE'})
  return response.json()
}

export async function syncMunicipalCalendar({ triggerType = 'scheduled', pool: injectedPool, now = new Date(), fetchJson = boundedFetch } = {}) {
  const pool = injectedPool || await getCmsPool()
  const runId = crypto.randomUUID()
  const years = [now.getFullYear(),now.getFullYear()+1]
  const [settings] = await tableRepository(pool, 'calendar_settings').find({ select: ['automatic_sync_enabled'], where: { singleton: true } })
  if (triggerType === 'scheduled' && settings?.automatic_sync_enabled === false) return { skipped:true,reason:'automatic_sync_disabled' }
  await tableRepository(pool, 'calendar_sync_runs').insert({ id: runId, source_id: 'nager-date', trigger_type: triggerType, status: 'running', years_checked: years })
  const failures=[]
  let found=0,added=0,updated=0,review=0
  try {
    const officialMatches=[]
    for (const year of years) {
      try {
        const results=await fetchJson(officialSearch(year))
        for (const source of Array.isArray(results)?results:[]) if (source?.url && /officialgazette\.gov\.ph\//i.test(source.url)) officialMatches.push({title:source.title || '',url:source.url,year})
      } catch { failures.push(`official_gazette_search_${year}`) }
    }
    const sourcePayload=JSON.stringify({supplementary_source:'Nager.Date',official_matches:officialMatches,last_sync_at:now.toISOString()})
    for (const year of years) {
      let candidates
      try { candidates=await fetchJson(`https://date.nager.at/api/v3/PublicHolidays/${year}/PH`) }
      catch { failures.push(`nager_date_${year}`); continue }
      if (!Array.isArray(candidates)) { failures.push(`nager_date_${year}_invalid_payload`); continue }
      for (const candidate of candidates) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate.date || '') || !candidate.name || !candidate.countryCode || candidate.countryCode !== 'PH') continue
        found++
        const externalId=`${candidate.date}:${candidate.localName || candidate.name}:${(candidate.types || []).join(',')}`
        const category=categoriesForType(candidate.types || [])
        const normalize=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
        const sameDay=await tableRepository(pool, 'municipal_calendar_records').find({ select: ['title', 'classification'], where: { coverage_type: 'national', category_id: 'national-holiday', start_date: candidate.date, verification_status: 'verified', publication_status: 'published' } })
        if(sameDay.some(item=>normalize(item.title)===normalize(candidate.localName||candidate.name)))continue
        const [existing]=await tableRepository(pool, 'municipal_calendar_records').find({ select: ['id', 'verification_status', 'publication_status', 'admin_override', 'title', 'description', 'start_date', 'end_date', 'source_payload'], where: { source_id: 'nager-date', source_external_id: externalId }, take: 1 })
        if (existing) {
          const overrides=typeof existing.admin_override==='string'?JSON.parse(existing.admin_override || '{}'):existing.admin_override || {}
          if (existing.verification_status==='verified' || Object.keys(overrides).length) { review++; continue }
          await tableRepository(pool, 'municipal_calendar_records').update({ id: existing.id }, { title: candidate.localName || candidate.name, category_id: category, classification: 'unclassified', start_date: candidate.date, end_date: candidate.date, applicable_year: year, source_payload: sourcePayload, last_synchronized_at: now.toISOString(), verification_status: 'review_required', publication_status: 'draft', updated_at: sqlNow })
          updated++; review++; continue
        }
        await tableRepository(pool, 'municipal_calendar_records').insert({ id: crypto.randomUUID(), title: candidate.localName || candidate.name, description: '', category_id: category, classification: 'unclassified', start_date: candidate.date, end_date: candidate.date, all_day: true, coverage_type: 'national', coverage_name: 'Philippines', source_id: 'nager-date', source_url: 'https://date.nager.at/', source_external_id: externalId, source_payload: JSON.stringify({...JSON.parse(sourcePayload),candidate}), verification_status: 'review_required', publication_status: 'draft', applicable_year: year, last_synchronized_at: now.toISOString() })
        added++; review++
      }
    }
    const status=failures.length ? found ? 'partial' : 'failed' : 'succeeded'
    await tableRepository(pool, 'calendar_sync_runs').update({ id: runId }, { status, completed_at: sqlNow, candidates_found: found, records_added: added, records_updated: updated, records_queued_for_review: review, error_code: failures.length?'SOURCE_UNAVAILABLE':null, summary: JSON.stringify({failures,official_matches:officialMatches.length,years}) })
    await tableRepository(pool, 'calendar_sources').update(sqlText`id IN ('nager-date','official-gazette')`, { last_checked_at: sqlNow })
    return {runId,status,years,candidatesFound:found,recordsAdded:added,recordsUpdated:updated,recordsQueuedForReview:review,failures}
  } catch (error) {
    const code=/^[A-Z][A-Z0-9_]{1,47}$/.test(String(error?.code || ''))?error.code:'CALENDAR_SYNC_FAILED'
    await execute(pool,"UPDATE calendar_sync_runs SET status='failed',completed_at=CURRENT_TIMESTAMP,error_code=$2,summary=$3::jsonb WHERE id=$1",[runId,code,JSON.stringify({message:'Synchronization could not complete.'})]).catch(()=>{})
    throw Object.assign(new Error('Municipal calendar synchronization failed.'),{status:503,code})
  }
}
