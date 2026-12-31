import { useDataRevision } from '../../hooks/usePublicResource'
import { SearchInput, LoadingState, ErrorState, EmptyState, Button } from '../../components/ui/Primitives'
import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Heart, LayoutGrid, MapPin, Search, SlidersHorizontal } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { publicApi } from '../../services/apiClient'
import { useLiveRevision } from '../../services/liveContent'
import LiveUpdateNotice from '../../components/LiveUpdateNotice'
import EventCalendar from '../../components/EventCalendar'
import { eventPlace, eventPrice, eventPriceLabel } from '../../seo/articleStructuredData'
import { DATE_FILTERS, customRange, eventCategories, eventInRange, filterRange } from './eventFilters'
import { useSavedEvents } from './savedEvents'
import './events.css'
import { eventDateLabel, eventDates, eventHasEnded, eventTime, municipalDayKey } from '../../services/homepagePresentation'

const PAGE_SIZE = 12
const FEATURED = 6
const QUICK_DATES = DATE_FILTERS.filter(filter => ['today', 'weekend', 'nextweek'].includes(filter.value))

// "Today, all day" for what is on now, otherwise the date and time.
function whenLabel(event) {
  const { start, end } = eventDates(event)
  const today = municipalDayKey(), time = eventTime(event)
  if (start === today && end === today) return `Today, ${time || 'all day'}`
  return [eventDateLabel(event), time].filter(Boolean).join(', ')
}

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
  const [filterOpen, setFilterOpen] = useState(false)
  const [savedSlugs, toggleSaved] = useSavedEvents()
  const resultsRef = useRef(null)
  const railRef = useRef(null)
  // Kept in the address so a filtered list can be shared and the homepage link opens the calendar directly.
  const [searchParams, setSearchParams] = useSearchParams()
  const term = query.trim().toLowerCase()
  const showCalendar = searchParams.get('view') === 'calendar' && !term
  const when = DATE_FILTERS.some(filter => filter.value === searchParams.get('when')) ? searchParams.get('when') || '' : ''
  const categories = useMemo(() => eventCategories(events), [events])
  // A category that no longer has events must not leave the list empty.
  const category = categories.some(option => option.value === searchParams.get('category')) ? searchParams.get('category') : ''
  const free = searchParams.get('price') === 'free'
  const saved = searchParams.get('saved') === '1'
  const from = searchParams.get('from') || '', to = searchParams.get('to') || ''
  const pickedRange = useMemo(() => customRange(from, to), [from, to])
  const [datesOpen, setDatesOpen] = useState(Boolean(pickedRange))
  const filtered = Boolean(term || when || category || free || saved || pickedRange)
  const updateParams = changes => {
    setVisibleCount(PAGE_SIZE)
    // Read from the address itself: two quick changes would otherwise start from the same old copy.
    const next = new URLSearchParams(window.location.search)
    Object.entries(changes).forEach(([key, value]) => { if (value) next.set(key, value); else next.delete(key) })
    setSearchParams(next, { replace: true, preventScrollReset: true })
  }
  // Filters apply to the list, so choosing one leaves the calendar.
  const chooseFilter = changes => updateParams({ ...changes, view: '', date: '' })
  const openList = () => updateParams({ view: '', date: '' })
  const noFilters = { when: '', category: '', price: '', saved: '', from: '', to: '' }
  const openCalendar = () => { setQuery(''); setDatesOpen(false); updateParams({ ...noFilters, view: 'calendar' }) }
  const clearFilters = () => { setQuery(''); setDatesOpen(false); chooseFilter(noFilters) }
  // A named date and picked dates replace each other.
  const chooseWhen = value => { setDatesOpen(false); chooseFilter({ when: value, from: '', to: '' }) }
  const toggleDates = () => { if (datesOpen && pickedRange) chooseFilter({ from: '', to: '' }); setDatesOpen(!datesOpen) }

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
    const range = pickedRange || filterRange(when)
    return events.filter(event => (!free || eventPrice(event.event_price) === 0) && (!saved || savedSlugs.includes(event.slug)) && (!category || event.category?.slug === category) && eventInRange(event, range)
      && (!term || `${event.title} ${event.excerpt} ${event.content_type || ''} ${event.category?.name || ''} ${event.event_location || ''} ${eventDateLabel(event)}`.toLowerCase().includes(term)))
  }, [events, term, when, category, free, saved, savedSlugs, pickedRange])

  // What is still ahead comes first, soonest first; the rest follow newest first.
  const groups = useMemo(() => {
    const startOf = event => eventDates(event).start
    const upcoming = filteredEvents.filter(event => startOf(event) && !eventHasEnded(event)).sort((a, b) => startOf(a).localeCompare(startOf(b)))
    const past = filteredEvents.filter(eventHasEnded).sort((a, b) => startOf(b).localeCompare(startOf(a)))
    // Without a saved date there is no telling whether it is over.
    const undated = filteredEvents.filter(event => !startOf(event)).sort((a, b) => (Date.parse(b.published_at) || 0) - (Date.parse(a.published_at) || 0))
    return { upcoming, past, undated }
  }, [filteredEvents])
  // Leads with what is ahead. Between events, the latest ones keep the page from opening empty.
  const featured = useMemo(() => {
    if (filtered) return []
    const pool = groups.upcoming.length ? groups.upcoming : groups.past
    return [...pool].sort((a, b) => Number(Boolean(b.is_important)) - Number(Boolean(a.is_important))).slice(0, FEATURED)
  }, [filtered, groups])
  const upcoming = groups.upcoming.filter(event => !featured.includes(event))
  const past = groups.past.filter(event => !featured.includes(event))
  const visiblePast = past.slice(0, visibleCount)
  const scrollRail = direction => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    railRef.current?.scrollBy({ left: direction * (railRef.current.firstElementChild?.offsetWidth || 400), behavior: reduced ? 'auto' : 'smooth' })
  }

  const renderEvent = (event, eager) => {
    const image = event.featured_image || event.images?.[0] || '/assets/Getafe_Bohol_1.jpg'
    const date = whenLabel(event)
    const place = eventPlace(event.event_location)
    const price = eventPriceLabel(event.event_price)
    const isSaved = savedSlugs.includes(event.slug)
    return (
      <li className="event-card" key={event.id || event.slug}>
        <div className="event-card-photo">
          <img src={image} alt="" loading={eager ? 'eager' : 'lazy'} />
          <button type="button" className="event-card-save" aria-pressed={isSaved} aria-label={`Save ${event.title}`} onClick={() => toggleSaved(event.slug)}><Heart size={20} fill={isSaved ? 'currentColor' : 'none'} aria-hidden="true" /></button>
        </div>
        <div className="event-card-body">
          <h3><Link to={`/events/${encodeURIComponent(event.slug)}`}>{event.title}</Link></h3>
          {date && <p className="event-card-detail"><CalendarDays size={19} aria-hidden="true" /><time dateTime={event.event_start_at}>{date}</time></p>}
          {place && <p className="event-card-detail"><MapPin size={19} aria-hidden="true" /><span>{place.online ? 'Online' : place.name}</span></p>}
          {event.excerpt && <p className="event-card-excerpt">{event.excerpt}</p>}
          {(price || event.category?.name || eventHasEnded(event)) && <p className="event-card-tags">
            {eventHasEnded(event) && <span>Ended</span>}{price && <span>{eventPrice(event.event_price) === 0 ? 'Free' : price}</span>}{event.category?.name && <span>{event.category.name}</span>}
          </p>}
        </div>
      </li>
    )
  }

  return (
    <main className="events-page">
      <section className="events-hero">
        <div className="container">
          <h1>Events in Getafe</h1>
          <form className="events-search" role="search" onSubmit={event => { event.preventDefault(); resultsRef.current?.scrollIntoView({ block: 'start' }) }}>
            <SearchInput label="Search events" value={query} onChange={event => { setQuery(event.target.value); setVisibleCount(PAGE_SIZE) }} placeholder="Search events" />
            <button type="submit" aria-label="Show results"><Search size={22} aria-hidden="true" /></button>
          </form>
          <div className="events-quick" role="group" aria-label="Quick filters">
            <button type="button" aria-pressed={free} onClick={() => chooseFilter({ price: free ? '' : 'free' })}>Free events</button>
            {QUICK_DATES.map(filter => <button type="button" key={filter.value} aria-pressed={when === filter.value} onClick={() => chooseWhen(when === filter.value ? '' : filter.value)}>{filter.label}</button>)}
            <button type="button" aria-expanded={datesOpen} aria-controls="events-dates" onClick={toggleDates}><CalendarDays size={16} aria-hidden="true" />Date range</button>
          </div>
          <div className="events-dates" id="events-dates" hidden={!datesOpen}>
            <label>From<input type="date" value={from} max={to || undefined} onChange={event => chooseFilter({ when: '', from: event.target.value })} /></label>
            <label>To<input type="date" value={to} min={from || undefined} onChange={event => chooseFilter({ when: '', to: event.target.value })} /></label>
          </div>
        </div>
      </section>

      <section className="events-content" ref={resultsRef}>
        <div className="container">
          <div className="events-toolbar">
            <div className="events-chips" role="group" aria-label="Event categories">
              {categories.map(option => <button type="button" key={option.value} aria-pressed={category === option.value} onClick={() => chooseFilter({ category: category === option.value ? '' : option.value })}>{option.label}</button>)}
              {(savedSlugs.length > 0 || saved) && <button type="button" aria-pressed={saved} onClick={() => chooseFilter({ saved: saved ? '' : '1' })}>Saved</button>}
            </div>
            <button type="button" className="events-pill events-pill--view" onClick={showCalendar ? openList : openCalendar}>{showCalendar ? <LayoutGrid size={18} aria-hidden="true" /> : <CalendarDays size={18} aria-hidden="true" />}{showCalendar ? 'List' : 'Calendar'}</button>
            <button type="button" className="events-pill" aria-expanded={filterOpen} aria-controls="events-filter-panel" onClick={() => setFilterOpen(!filterOpen)}><SlidersHorizontal size={18} aria-hidden="true" />Filter</button>
          </div>
          <div className="events-filter-panel" id="events-filter-panel" hidden={!filterOpen}>
            <FilterGroup label="When" options={DATE_FILTERS} value={pickedRange ? null : when} onChange={chooseWhen} />
            <FilterGroup label="Price" options={[{ value: '', label: 'Any price' }, { value: 'free', label: 'Free' }]} value={free ? 'free' : ''} onChange={value => chooseFilter({ price: value })} />
            {categories.length > 0 && <FilterGroup label="Category" options={[{ value: '', label: 'All categories' }, ...categories]} value={category} onChange={value => chooseFilter({ category: value })} />}
          </div>
          <div className="events-summary">
            <p role="status">{filtered && !showCalendar && !loading && !error ? `${filteredEvents.length} ${filteredEvents.length === 1 ? 'event' : 'events'} found` : ''}</p>
            {filtered && !showCalendar && <button type="button" className="events-clear" onClick={clearFilters}>Clear filters</button>}
          </div>

          {showCalendar ? <EventCalendar /> : loading ? <LoadingState label="Loading events…"/> : error ? <ErrorState message={error} onRetry={() => setRetry(value => value + 1)}/> : filteredEvents.length ? (
            <>
              {featured.length > 0 && <section aria-labelledby="featured-events-title">
                <div className="events-section-head">
                  <h2 className="event-group-title" id="featured-events-title">Featured events</h2>
                  {featured.length > 1 && <div className="events-rail-buttons"><button type="button" aria-label="Previous featured events" onClick={() => scrollRail(-1)}><ChevronLeft size={22} aria-hidden="true" /></button><button type="button" aria-label="More featured events" onClick={() => scrollRail(1)}><ChevronRight size={22} aria-hidden="true" /></button></div>}
                </div>
                <ul className="event-rail" ref={railRef}>{featured.map((event, index) => renderEvent(event, index < 2))}</ul>
                {!groups.upcoming.length && <p className="event-group-empty">No upcoming community events have been published yet. <button type="button" onClick={openCalendar}>See holidays and fiestas in the calendar</button></p>}
              </section>}
              {upcoming.length > 0 && <section aria-labelledby="upcoming-events-title">
                <h2 className="event-group-title" id="upcoming-events-title">{featured.length ? 'More upcoming events' : 'Upcoming events'}</h2>
                <ul className="event-grid">{upcoming.map((event, index) => renderEvent(event, filtered && index < 3))}</ul>
              </section>}
              {past.length > 0 && <section aria-labelledby="past-events-title">
                <h2 className="event-group-title" id="past-events-title">Past events</h2>
                <ul className="event-grid">{visiblePast.map(event => renderEvent(event, false))}</ul>
                {visiblePast.length < past.length && <Button variant="outline" className="event-show-more" onClick={() => setVisibleCount(value => value + PAGE_SIZE)}>Show more events</Button>}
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
