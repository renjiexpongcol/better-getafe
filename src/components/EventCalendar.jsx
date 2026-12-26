import { useDataRevision } from '../hooks/usePublicResource'
import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { publicApi } from '../services/apiClient'
import { useLiveRevision } from '../services/liveContent'
import { eventDateLabel, eventDates, eventTime, municipalDate, municipalDayKey, publicWebUrl } from '../services/homepagePresentation'

const COMING_UP = 4
const keyOf = date => date.toISOString().slice(0, 10)
const shiftDay = (key, offset) => { const date = new Date(`${key}T00:00:00Z`); date.setUTCDate(date.getUTCDate() + offset); return keyOf(date) }
// Keeps the day where the target month has it, otherwise its last day.
const shiftMonth = (key, offset) => {
  const [year, month, day] = key.split('-').map(Number)
  const last = new Date(Date.UTC(year, month + offset, 0)).getUTCDate()
  return keyOf(new Date(Date.UTC(year, month - 1 + offset, Math.min(day, last))))
}
const validKey = value => {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(value || '')) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && keyOf(date) === value
}
const isHoliday = event => String(event.category || '').includes('holiday')
const label = (key, options) => municipalDate(`${key}T00:00:00+08:00`, { month: 'long', ...options })

function CalendarItem({ event }) {
  const { start, end } = eventDates(event)
  const details = [event.category_label || event.category, start !== end && eventDateLabel(event), eventTime(event), event.location || event.coverage_name].filter(Boolean)
  const sourceUrl = publicWebUrl(event.source_url)
  return <article>
    <h4>{event.origin === 'cms' ? <Link to={`/events/${encodeURIComponent(event.slug)}`}>{event.title}</Link> : event.title}</h4>
    {event.excerpt && <p>{event.excerpt}</p>}
    <p>{details.join(' · ')}</p>
    {sourceUrl && <a href={sourceUrl} target="_blank" rel="noreferrer">Official source <ArrowUpRight size={14} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a>}
  </article>
}

export default function EventCalendar() {
  const dataRevision = useDataRevision()
  const live = useLiveRevision()
  const today = municipalDayKey()
  // The date is kept in the address, so Back from an event returns to the same place.
  const [searchParams, setSearchParams] = useSearchParams()
  const requested = searchParams.get('date')
  const selected = validKey(requested) ? requested : today
  const month = selected.slice(0, 7)
  const [state, setState] = useState({ month: '', items: [], error: false })
  const [attempt, setAttempt] = useState(0)
  const daysRef = useRef(null)
  const moveFocus = useRef(false)
  const [year, monthNumber] = month.split('-').map(Number)
  const firstDay = new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay()
  const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  const loading = state.month !== month
  const items = loading ? [] : state.items

  // Reads past the end of the month so there is always something to look forward to.
  useEffect(() => {
    let active = true
    publicApi(`/public/calendar?start=${month}-01&end=${shiftDay(`${month}-01`, 91)}`, { force: attempt > 0 || dataRevision > 0 || live > 0, persist: false, cacheTtl: 60000 })
      .then(data => { if (active) setState({ month, items: Array.isArray(data?.items) ? data.items : [], error: false }) })
      // A failed refresh keeps what is already on screen.
      .catch(() => { if (active) setState(current => current.month === month && !current.error ? current : { month, items: [], error: true }) })
    return () => { active = false }
  }, [month, attempt, dataRevision, live])

  useEffect(() => {
    if (!moveFocus.current) return
    moveFocus.current = false
    daysRef.current?.querySelector('[aria-pressed="true"]')?.focus()
  }, [selected])

  const select = key => {
    if (!validKey(key)) return
    setSearchParams(current => {
      const next = new URLSearchParams(current)
      next.set('view', 'calendar')
      if (key === today) next.delete('date')
      else next.set('date', key)
      return next
    }, { replace: true, preventScrollReset: true })
  }
  const move = offset => {
    const target = shiftMonth(`${month}-01`, offset)
    select(target.slice(0, 7) === today.slice(0, 7) ? today : target)
  }
  const onKeyDown = event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const weekday = new Date(`${selected}T00:00:00Z`).getUTCDay()
    const target = {
      ArrowLeft: () => shiftDay(selected, -1), ArrowRight: () => shiftDay(selected, 1),
      ArrowUp: () => shiftDay(selected, -7), ArrowDown: () => shiftDay(selected, 7),
      Home: () => shiftDay(selected, -weekday), End: () => shiftDay(selected, 6 - weekday),
      PageUp: () => shiftMonth(selected, -1), PageDown: () => shiftMonth(selected, 1),
    }[event.key]?.()
    if (!target) return
    event.preventDefault()
    if (!validKey(target)) return
    moveFocus.current = true
    select(target)
  }

  const onDay = (event, key) => { const { start, end } = eventDates(event); return Boolean(start) && start <= key && end >= key }
  const selectedEvents = items.filter(event => onDay(event, selected))
  const comingUp = items.filter(event => eventDates(event).start > selected)
    .sort((a, b) => eventDates(a).start.localeCompare(eventDates(b).start)).slice(0, COMING_UP)
  const retry = () => { setState({ month: '', items: [], error: false }); setAttempt(value => value + 1) }

  return <section className="public-event-calendar" aria-label="Municipal event calendar">
    <div>
      <div className="public-calendar-head"><h3 aria-live="polite">{label(`${month}-01`, { day: undefined })}</h3><div><button type="button" onClick={() => move(-1)} aria-label="Previous month"><ChevronLeft size={18} aria-hidden="true" /></button><button type="button" onClick={() => select(today)}>Today</button><button type="button" onClick={() => move(1)} aria-label="Next month"><ChevronRight size={18} aria-hidden="true" /></button></div></div>
      <div className="public-calendar-weekdays" aria-hidden="true">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => <span key={day}>{day}</span>)}</div>
      <div className="public-calendar-days" role="group" aria-label={`Days in ${label(`${month}-01`, { day: undefined })}. Use the arrow keys to move between days.`} aria-busy={loading} ref={daysRef} onKeyDown={onKeyDown}>{Array.from({ length: firstDay + days }, (_, index) => {
        if (index < firstDay) return <span key={index} />
        const day = index - firstDay + 1, key = `${month}-${String(day).padStart(2, '0')}`
        const dayItems = items.filter(event => onDay(event, key))
        const names = dayItems.map(event => event.title).join(', ')
        return <button type="button" key={key} tabIndex={key === selected ? 0 : -1} onClick={() => select(key)} aria-pressed={key === selected} aria-current={key === today ? 'date' : undefined} aria-label={`${label(key, { weekday: 'long' })}${names ? `: ${names}` : ''}`}>{day}{dayItems.length > 0 && <span className="public-calendar-dots" aria-hidden="true">{dayItems.some(event => !isHoliday(event)) && <i />}{dayItems.some(isHoliday) && <i className="is-holiday" />}</span>}</button>
      })}</div>
      <p className="public-calendar-key" aria-hidden="true"><span><i /> Event</span><span><i className="is-holiday" /> Holiday</span></p>
    </div>
    <div>
      <div aria-live="polite"><h3>{label(selected, { weekday: 'long' })}</h3>
        {loading ? <p>Loading events and holidays…</p>
          : state.error ? <><p>Calendar information is temporarily unavailable.</p><button type="button" onClick={retry}>Try again</button></>
          : selectedEvents.length ? selectedEvents.map(event => <CalendarItem event={event} key={event.id} />)
          : <p>No events or holidays on this date.</p>}
      </div>
      {comingUp.length > 0 && <div className="public-calendar-next"><h4 id="calendar-coming-up">Coming up</h4><ul aria-labelledby="calendar-coming-up">{comingUp.map(event => <li key={event.id}><button type="button" onClick={() => select(eventDates(event).start)}><span>{eventDateLabel(event)}</span><strong>{event.title}</strong></button></li>)}</ul></div>}
    </div>
  </section>
}
