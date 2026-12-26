import { eventDates, municipalDayKey } from './homepagePresentation.js'

const startsAt = item => String(item.event_start_at || '').length > 10 && !item.all_day ? Date.parse(item.event_start_at) : NaN
const endsAt = item => String(item.event_end_at || '').length > 10 && !item.all_day ? Date.parse(item.event_end_at) : NaN

export function greetingFor(now) {
  const hour = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Manila' }).format(now))
  if (hour >= 5 && hour < 11) return { local: 'Maayong buntag', english: 'Good morning.' }
  if (hour >= 11 && hour < 13) return { local: 'Maayong udto', english: 'Good noon.' }
  if (hour >= 13 && hour < 18) return { local: 'Maayong hapon', english: 'Good afternoon.' }
  return { local: 'Maayong gabii', english: 'Good evening.' }
}

export function nextCalendarItem(items, now) {
  const today = municipalDayKey(now)
  return items.filter(item => {
    const { start, end } = eventDates(item)
    return start && end >= today && !(endsAt(item) <= now.getTime())
  }).sort((a, b) => eventDates(a).start.localeCompare(eventDates(b).start) || (startsAt(a) || 0) - (startsAt(b) || 0))[0] || null
}

export function countdownLabel(item, { start }, now) {
  const today = municipalDayKey(now)
  const begins = startsAt(item)
  if (begins > now.getTime() && begins - now.getTime() < 12 * 3600000) {
    const minutes = Math.ceil((begins - now.getTime()) / 60000)
    if (minutes < 60) return `In ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
    const hours = Math.floor(minutes / 60)
    return `In ${hours} ${hours === 1 ? 'hour' : 'hours'}`
  }
  const days = Math.round((Date.parse(`${start}T00:00:00+08:00`) - Date.parse(`${today}T00:00:00+08:00`)) / 86400000)
  if (days < 0) return 'Happening now'
  if (days === 0) return begins <= now.getTime() ? 'Happening now' : 'Today'
  return days === 1 ? 'Tomorrow' : `In ${days} days`
}
