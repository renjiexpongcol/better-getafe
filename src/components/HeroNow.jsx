import { useEffect, useState } from 'react'
import { ArrowRight, CalendarDays } from 'lucide-react'
import { Link } from 'react-router-dom'
import { publicApi } from '../services/apiClient'
import { useLiveRevision } from '../services/liveContent'
import { eventDateLabel, eventDates, eventTime, municipalDayKey } from '../services/homepagePresentation'
import { countdownLabel, greetingFor, nextCalendarItem } from '../services/homepageNow'

function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const refresh = () => setNow(new Date())
    const timer = window.setInterval(refresh, 60000)
    document.addEventListener('visibilitychange', refresh)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh) }
  }, [])
  return now
}

export function HeroGreeting() {
  const greeting = greetingFor(useNow())
  return <p className="hero-greeting"><span lang="ceb">{greeting.local}!</span> {greeting.english}</p>
}

export function HeroNextEvent() {
  const now = useNow()
  const live = useLiveRevision()
  const today = municipalDayKey(now)
  const [items, setItems] = useState([])
  useEffect(() => {
    let active = true
    const end = municipalDayKey(new Date(Date.parse(`${today}T00:00:00+08:00`) + 60 * 86400000))
    publicApi(`/public/calendar?start=${today}&end=${end}`, { persist: false, cacheTtl: 60000, force: live > 0 })
      .then(data => { if (active) setItems(Array.isArray(data?.items) ? data.items : []) })
      .catch(() => { /* The welcome area works without it. */ })
    return () => { active = false }
  }, [today, live])
  const item = nextCalendarItem(items, now)
  if (!item) return null
  const time = eventTime(item)
  const path = item.origin === 'cms' && item.slug ? `/events/${encodeURIComponent(item.slug)}` : '/events?view=calendar'
  return <Link className="hero-next-event" to={path}>
    <CalendarDays size={22} aria-hidden="true" />
    <span><small>Next on the calendar</small><strong>{item.title}</strong><span>{eventDateLabel(item)}{time && ` • ${time}`}</span></span>
    <b>{countdownLabel(item, eventDates(item), now)}</b>
    <ArrowRight size={16} aria-hidden="true" />
  </Link>
}
