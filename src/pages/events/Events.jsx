import { useDataRevision } from '../../hooks/usePublicResource'
import { SearchInput, LoadingState, ErrorState, EmptyState, Button } from '../../components/ui/Primitives'
import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, LayoutGrid, MapPin } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { publicApi } from '../../services/apiClient'
import { useLiveRevision } from '../../services/liveContent'
import LiveUpdateNotice from '../../components/LiveUpdateNotice'
import EventCalendar from '../../components/EventCalendar'
import { eventPlace, eventPriceLabel } from '../../seo/articleStructuredData'
import { DATE_FILTERS, eventCategories, eventInRange, filterRange } from './eventFilters'
import './events.css'
import { eventDateLabel, eventDates, eventHasEnded, eventTime } from '../../services/homepagePresentation'

const PAGE_SIZE = 12

function FilterGroup({ label, options, value, onChange }) {
  return <div className="events-filter" role="group" aria-label={label}>
    <span className="events-filter-label" aria-hidden="true">{label}</span>
    <div className="events-filter-options">{options.map(option => <button type="button" key={option.value} aria-pressed={option.value === value} onClick={() => onChange(option.value)}>{option.label}</button>)}</div>
  </div>
}

export default function Events() {
  const dataRevision = useDataRevision()
  const live = useLiveRevision()
  const shownLive = useRef(live)
  const [events, setEvents] = useState([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  // Kept in the address so a filtered list can be shared and the homepage link opens the calendar directly.
  const [searchParams, setSearchParams] = useSearchParams()
  const term = query.trim().toLowerCase()
  const showCalendar = searchParams.get('view') === 'calendar' && !term
  const when = DATE_FILTERS.some(filter => filter.value === searchParams.get('when')) ? searchParams.get('when') || '' : ''
  const categories = useMemo(() => eventCategories(events), [events])
  // A category that no longer has events must not leave the list empty.
  const category = categories.some(option => option.value === searchParams.get('category')) ? searchParams.get('category') : ''
  const filtered = Boolean(term || when || category)
  const updateParams = changes => {
    setVisibleCount(PAGE_SIZE)
    setSearchParams(current => {
      const next = new URLSearchParams(current)
      Object.entries(changes).forEach(([key, value]) => { if (value) next.set(key, value); else next.delete(key) })
      return next
    }, { replace: true, preventScrollReset: true })
  }
  // Filters apply to the list, so choosing one leaves the calendar.
  const chooseFilter = changes => updateParams({ ...changes, view: '', date: '' })
  const openList = () => updateParams({ view: '', date: '' })
  const openCalendar = () => { setQuery(''); updateParams({ view: 'calendar', when: '', category: '' }) }
  const clearFilters = () => { setQuery(''); chooseFilter({ when: '', category: '' }) }

  useEffect(() => {
    let active = true
    // A live refresh keeps the current list on screen until the new one arrives.
    const quiet = shownLive.current !== live
    shownLive.current = live
    if (!quiet) setLoading(true)
    setError('')
    publicApi('/news?display=events&limit=100&public=true', { force: retry > 0 || dataRevision > 0 || live > 0, persist: false })
      .then((data) => {
        if (!active) return
        const items = data.items || []
        const mergedItems = items.map((item) => ({
          ...item,
          images: item.images || [item.featured_image].filter(Boolean),
        }))
        setEvents(mergedItems)
      })
      .catch(() => {
        if (!active || quiet) return
        setEvents([])
        setError('We could not load the event calendar right now.')
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [retry, dataRevision, live])

  const filteredEvents = useMemo(() => {
    const range = filterRange(when)
    return events.filter(event => (!category || event.category?.slug === category) && eventInRange(event, range)
      && (!term || `${event.title} ${event.excerpt} ${event.content_type || ''} ${event.category?.name || ''} ${event.event_location || ''} ${eventDateLabel(event)}`.toLowerCase().includes(term)))
  }, [events, term, when, category])

  // What is still ahead comes first, soonest first; the rest follow newest first.
  const groups = useMemo(() => {
    const startOf = event => eventDates(event).start
    const upcoming = filteredEvents.filter(event => startOf(event) && !eventHasEnded(event)).sort((a, b) => startOf(a).localeCompare(startOf(b)))
    const past = filteredEvents.filter(eventHasEnded).sort((a, b) => startOf(b).localeCompare(startOf(a)))
    // Without a saved date there is no telling whether it is over.
    const undated = filteredEvents.filter(event => !startOf(event)).sort((a, b) => (Date.parse(b.published_at) || 0) - (Date.parse(a.published_at) || 0))
    return { upcoming, past, undated }
  }, [filteredEvents])
  const visiblePast = groups.past.slice(0, visibleCount)

  const renderEvent = (event, eager) => {
    const image = event.featured_image || event.images?.[0] || '/assets/Getafe_Bohol_1.jpg'
    const time = eventTime(event)
    const date = eventDateLabel(event)
    const place = eventPlace(event.event_location)
    const price = eventPriceLabel(event.event_price)
    return (
      <li className="event-card" key={event.id || event.slug}>
        <div className="event-card-photo"><img src={image} alt="" loading={eager ? 'eager' : 'lazy'} /></div>
        <div className="event-card-body">
          {event.category?.name && <p className="event-card-category">{event.category.name}</p>}
          <h3><Link to={`/events/${encodeURIComponent(event.slug)}`}>{event.title}</Link></h3>
          {date && <p className="event-card-date"><time dateTime={event.event_start_at}>{date}</time>{time && <span>{time}</span>}</p>}
          {place && <p className="event-card-place"><MapPin size={16} aria-hidden="true" />{place.online ? 'Online' : place.name}</p>}
          {!date && event.excerpt && <p className="event-card-excerpt">{event.excerpt}</p>}
          {price && <p className="event-card-price">{price}</p>}
        </div>
      </li>
    )
  }

  return (
    <main className="events-page">
      <section className="events-hero">
        <div className="container">
          <h1>Events in Getafe</h1>
          <p>Community celebrations, municipal activities, and local events.</p>
          <SearchInput label="Search events" value={query} onChange={event => { setQuery(event.target.value); setVisibleCount(PAGE_SIZE) }} placeholder="Search by event, place or date" />
        </div>
      </section>

      <section className="events-filters" aria-label="Filter events">
        <div className="container">
          <FilterGroup label="When" options={DATE_FILTERS} value={when} onChange={value => chooseFilter({ when: value })} />
          {categories.length > 1 && <FilterGroup label="Category" options={[{ value: '', label: 'All categories' }, ...categories]} value={category} onChange={value => chooseFilter({ category: value })} />}
        </div>
      </section>

      <section className="events-content">
        <div className="container">
          <div className="events-toolbar">
            <p className="events-count" role="status">{showCalendar ? 'Events, holidays and fiestas' : loading || error ? '' : `${filteredEvents.length} ${filteredEvents.length === 1 ? 'event' : 'events'}`}</p>
            {filtered && !showCalendar && <button type="button" className="events-clear" onClick={clearFilters}>Clear filters</button>}
            <div className="events-view" role="group" aria-label="View events as">
              <button type="button" aria-pressed={!showCalendar} onClick={openList}><LayoutGrid size={18} aria-hidden="true" />List</button>
              <button type="button" aria-pressed={showCalendar} onClick={openCalendar}><CalendarDays size={18} aria-hidden="true" />Calendar</button>
            </div>
          </div>

          {showCalendar ? <EventCalendar /> : loading ? <LoadingState label="Loading events…"/> : error ? <ErrorState message={error} onRetry={() => setRetry(value => value + 1)}/> : filteredEvents.length ? (
            <>
              {(!filtered || groups.upcoming.length > 0) && <section aria-labelledby="upcoming-events-title">
                <h2 className="event-group-title" id="upcoming-events-title">Upcoming events</h2>
                {groups.upcoming.length ? <ul className="event-grid">{groups.upcoming.map((event, index) => renderEvent(event, index < 3))}</ul>
                  : <p className="event-group-empty">No upcoming community events have been published yet. <button type="button" onClick={openCalendar}>See holidays and fiestas in the calendar</button></p>}
              </section>}
              {groups.past.length > 0 && <section aria-labelledby="past-events-title">
                <h2 className="event-group-title" id="past-events-title">Past events</h2>
                <ul className="event-grid">{visiblePast.map((event, index) => renderEvent(event, !groups.upcoming.length && index < 3))}</ul>
                {visiblePast.length < groups.past.length && <Button variant="outline" className="event-show-more" onClick={() => setVisibleCount(value => value + PAGE_SIZE)}>Show more events</Button>}
              </section>}
              {groups.undated.length > 0 && <section aria-labelledby="undated-events-title">
                <h2 className="event-group-title" id="undated-events-title">More event stories</h2>
                <ul className="event-grid">{groups.undated.map(event => renderEvent(event, false))}</ul>
              </section>}
            </>
          ) : <EmptyState title="No events found" description={filtered ? 'Try another date, category or search term.' : 'No public events have been published yet.'} action={filtered && <Button variant="outline" onClick={clearFilters}>Clear filters</Button>}/>}
        </div>
      </section>
      <LiveUpdateNotice />
    </main>
  )
}
