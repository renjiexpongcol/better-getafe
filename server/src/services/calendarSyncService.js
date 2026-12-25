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
  const [settings] = await execute(pool,'SELECT automatic_sync_enabled FROM calendar_settings WHERE singleton=TRUE')
  if (triggerType === 'scheduled' && settings?.automatic_sync_enabled === false) return { skipped:true,reason:'automatic_sync_disabled' }
  await execute(pool,"INSERT INTO calendar_sync_runs(id,source_id,trigger_type,status,years_checked) VALUES($1,'nager-date',$2,'running',$3)",[runId,triggerType,years])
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
        const sameDay=await execute(pool,"SELECT title,classification FROM municipal_calendar_records WHERE coverage_type='national' AND category_id='national-holiday' AND start_date=$1::date AND verification_status='verified' AND publication_status='published'",[candidate.date])
        if(sameDay.some(item=>normalize(item.title)===normalize(candidate.localName||candidate.name)))continue
        const [existing]=await execute(pool,'SELECT id,verification_status,publication_status,admin_override,title,description,start_date,end_date,source_payload FROM municipal_calendar_records WHERE source_id=$1 AND source_external_id=$2 LIMIT 1',['nager-date',externalId])
        if (existing) {
          const overrides=typeof existing.admin_override==='string'?JSON.parse(existing.admin_override || '{}'):existing.admin_override || {}
          if (existing.verification_status==='verified' || Object.keys(overrides).length) { review++; continue }
          await execute(pool,`UPDATE municipal_calendar_records SET title=$2,category_id=$3,classification='unclassified',start_date=$4::date,end_date=$4::date,applicable_year=$5,
            source_payload=$6::jsonb,last_synchronized_at=$7,verification_status='review_required',publication_status='draft',updated_at=CURRENT_TIMESTAMP WHERE id=$1`,
          [existing.id,candidate.localName || candidate.name,category,candidate.date,year,sourcePayload,now.toISOString()])
          updated++; review++; continue
        }
        await execute(pool,`INSERT INTO municipal_calendar_records(id,title,description,category_id,classification,start_date,end_date,all_day,coverage_type,coverage_name,source_id,source_url,source_external_id,source_payload,verification_status,publication_status,applicable_year,last_synchronized_at)
          VALUES($1,$2,'', $3,'unclassified',$4::date,$4::date,TRUE,'national','Philippines','nager-date','https://date.nager.at/',$5,$6::jsonb,'review_required','draft',$7,$8)`,
        [crypto.randomUUID(),candidate.localName || candidate.name,category,candidate.date,externalId,JSON.stringify({...JSON.parse(sourcePayload),candidate}),year,now.toISOString()])
        added++; review++
      }
    }
    const status=failures.length ? found ? 'partial' : 'failed' : 'succeeded'
    await execute(pool,'UPDATE calendar_sync_runs SET status=$2,completed_at=CURRENT_TIMESTAMP,candidates_found=$3,records_added=$4,records_updated=$5,records_queued_for_review=$6,error_code=$7,summary=$8::jsonb WHERE id=$1',
      [runId,status,found,added,updated,review,failures.length?'SOURCE_UNAVAILABLE':null,JSON.stringify({failures,official_matches:officialMatches.length,years})])
    await execute(pool,"UPDATE calendar_sources SET last_checked_at=CURRENT_TIMESTAMP WHERE id IN ('nager-date','official-gazette')")
    return {runId,status,years,candidatesFound:found,recordsAdded:added,recordsUpdated:updated,recordsQueuedForReview:review,failures}
  } catch (error) {
    const code=/^[A-Z][A-Z0-9_]{1,47}$/.test(String(error?.code || ''))?error.code:'CALENDAR_SYNC_FAILED'
    await execute(pool,"UPDATE calendar_sync_runs SET status='failed',completed_at=CURRENT_TIMESTAMP,error_code=$2,summary=$3::jsonb WHERE id=$1",[runId,code,JSON.stringify({message:'Synchronization could not complete.'})]).catch(()=>{})
    throw Object.assign(new Error('Municipal calendar synchronization failed.'),{status:503,code})
  }
}
