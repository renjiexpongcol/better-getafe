export const municipalDate = (value, options = {}) => {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', ...options,
  }).format(date)
}

export function municipalDayKey(value = new Date()) {
  if (value === null || value === '') return ''
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date)
  const get = type => parts.find(part => part.type === type)?.value
  return `${get('year')}-${get('month')}-${get('day')}`
}

// Only public identity and a restrictive maintenance signal survive an outage.
// Never restore authentication, CAPTCHA, feature flags, or admin configuration.
export function degradedPublicConfig(previous = {}) {
  const safe = {
    'general.name': 'Municipality of Getafe',
    'general.company': 'Municipality of Getafe',
    'general.logo': '/assets/getafe-seal.png',
    'general.timezone': 'Asia/Manila', 'general.locale': 'en-PH',
  }
  if (previous['maintenance.enabled'] === true) safe['maintenance.enabled'] = true
  return safe
}

export const noticeVersion = notice => notice.version || notice.updated_at || JSON.stringify([
  notice.title, notice.excerpt, notice.event_start_at, notice.event_end_at, notice.featured_image, notice.published_at,
])

export function noticeKind(notice) {
  const category = String(notice.category?.slug || '').toLowerCase()
  if (['emergency', 'emergency-alerts'].includes(category)) return 'Emergency alert'
  if (['advisory', 'advisories', 'service-advisory'].includes(category)) return 'Service advisory'
  return notice.is_important ? 'Important announcement' : 'Announcement'
}

// The summary shown beside a title. Text that only repeats the title is left out.
export function noticeSummary(notice, limit = 120) {
  const tidy = value => String(value || '').replace(/\s+/g, ' ').trim()
  const title = tidy(notice.title)
  let summary = tidy(notice.excerpt)
  if (title && summary.toLowerCase().startsWith(title.toLowerCase())) {
    const rest = summary.slice(title.length)
    // Only a whole repeated title is removed, not the start of a longer word.
    if (!/^[\p{L}\p{N}]/u.test(rest)) summary = rest.replace(/^[\s:;,.!?|·–—-]+/u, '')
  }
  return summary.length > limit ? `${summary.slice(0, limit - 3).replace(/\s+\S*$/, '')}…` : summary
}

const withoutWww = host => host.replace(/^www\./i, '')

// Uses the link saved in Settings. Addresses on this website open in the app.
export function communityBannerLink(value, origin) {
  const fallback = { href: '/community/civictech', external: false }
  try {
    const url = new URL(String(value || '').trim())
    if (!['http:', 'https:'].includes(url.protocol)) return fallback
    if (withoutWww(url.host) === withoutWww(new URL(origin).host)) return { href: `${url.pathname.replace(/^\/+/, '/')}${url.search}${url.hash}`, external: false }
    return { href: url.href, external: true }
  } catch { return fallback }
}

// First and last municipal day of an event, from either a calendar entry or an article.
export function eventDates(item) {
  const start = item?.start_date || municipalDayKey(item?.event_start_at || null)
  const end = item?.end_date || municipalDayKey(item?.event_end_at || null) || start
  return { start, end: end < start ? start : end }
}

export function eventHasEnded(item) {
  const { end } = eventDates(item)
  return Boolean(end) && end < municipalDayKey()
}

const eventClock = value => String(value || '').length > 10 ? municipalDate(value, { year: undefined, month: undefined, day: undefined, hour: 'numeric', minute: '2-digit' }) : ''

// End times are shown for one-day events only; across several days they read as daily hours.
export function eventTime(item) {
  if (item?.all_day) return ''
  const { start, end } = eventDates(item)
  const from = eventClock(item?.event_start_at)
  const to = start === end ? eventClock(item?.event_end_at) : ''
  return to && to !== from ? `${from} – ${to}` : from
}

export function eventDateLabel(item) {
  const { start, end } = eventDates(item)
  if (!start) return ''
  const label = (key, options) => municipalDate(`${key}T00:00:00+08:00`, { month: 'long', ...options })
  if (start === end) return label(start)
  return `${label(start, start.slice(0, 4) === end.slice(0, 4) ? { year: undefined } : {})} – ${label(end)}`
}

export function eventSchedule(item) {
  const { start, end } = eventDates(item)
  const time = eventTime(item)
  return `${eventDateLabel(item)}${time ? ` • ${start === end ? '' : 'from '}${time} (Philippine time)` : ''}`
}

export const publicWebUrl = value => {
  try { return ['https:', 'http:'].includes(new URL(value).protocol) ? value : '' } catch { return '' }
}
