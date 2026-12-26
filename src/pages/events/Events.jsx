import { useDataRevision } from '../../hooks/usePublicResource'
import { SearchInput, LoadingState, ErrorState, EmptyState, Button } from '../../components/ui/Primitives'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { publicApi } from '../../services/apiClient'
import { useLiveRevision } from '../../services/liveContent'
import LiveUpdateNotice from '../../components/LiveUpdateNotice'
import EventCalendar from '../../components/EventCalendar'
import { eventDateLabel, eventDates, eventHasEnded, eventTime } from '../../services/homepagePresentation'

const PAGE_SIZE = 12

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
  // Kept in the address so the homepage link opens the calendar directly.
  const [searchParams, setSearchParams] = useSearchParams()
  const showCalendar = searchParams.get('view') === 'calendar'
  const toggleCalendar = () => setSearchParams(current => {
    const next = new URLSearchParams(current)
    if (showCalendar) { next.delete('view'); next.delete('date') }
    else next.set('view', 'calendar')
    return next
  }, { replace: true, preventScrollReset: true })
  const term = query.trim().toLowerCase()
  // Results sit under the calendar, so it steps aside while someone is searching.
  const calendarOpen = showCalendar && !term
  const pressCalendar = () => { if (term && showCalendar) setQuery(''); else { if (!showCalendar) setQuery(''); toggleCalendar() } }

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
    return term ? events.filter((event) => {
      return `${event.title} ${event.excerpt} ${event.content_type || ''} ${event.category?.name || ''} ${eventDateLabel(event)}`.toLowerCase().includes(term)
    }) : events
  }, [events, term])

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
    const path = `/events/${encodeURIComponent(event.slug)}`
    return (
      <article className="event-story" key={event.id || event.slug}>
        <Link to={path} className="event-photo" tabIndex={-1} aria-hidden="true"><img src={image} alt="" loading={eager ? 'eager' : 'lazy'} /></Link>
        <div className="event-story-content">{event.event_start_at && <div className="event-story-meta"><time dateTime={event.event_start_at}>{eventDateLabel(event)}{time && ` • ${time}`}</time></div>}<h3>{event.title}</h3><p>{event.excerpt}</p><Link className="event-story-link" to={path} aria-label={`View event story: ${event.title}`}>View event story <ChevronRight size={16} aria-hidden="true" /></Link></div>
      </article>
    )
  }

  return (
    <main className="events-page">
      <section className="events-hero">
        <div className="container events-hero-inner">
          <div>
            <h1>Events in Getafe</h1>
            <p className="events-hero-lead">Community celebrations, municipal activities, and local events.</p>
          </div>
        </div>
      </section>

      <section className="events-content">
        <div className="container">
          <div className="events-heading">
            <div><h2>Community events</h2></div>
            <button type="button" className="public-calendar-toggle" aria-expanded={calendarOpen} aria-controls="full-event-calendar" onClick={pressCalendar}>{calendarOpen ? 'Close calendar' : 'View calendar'}</button>
            <SearchInput label="Search events" value={query} onChange={event => { setQuery(event.target.value); setVisibleCount(PAGE_SIZE) }} placeholder="Search events" />
          </div>
          <div id="full-event-calendar" hidden={!calendarOpen}>{showCalendar && <EventCalendar />}</div>

          {term && !loading && !error && <p className="events-result-count" role="status">Showing {filteredEvents.length} {filteredEvents.length === 1 ? 'event' : 'events'}</p>}

          {loading ? <LoadingState label="Loading events…"/> : error ? <ErrorState message={error} onRetry={() => setRetry(value => value + 1)}/> : filteredEvents.length ? (
            <>
              {(!term || groups.upcoming.length > 0) && <section aria-labelledby="upcoming-events-title">
                <h2 className="event-group-title" id="upcoming-events-title">Upcoming events</h2>
                {groups.upcoming.length ? <div className="event-sections">{groups.upcoming.map((event, index) => renderEvent(event, index === 0))}</div>
                  : <p className="event-group-empty">No upcoming community events have been published yet. {showCalendar ? 'Holidays and fiestas are listed in the calendar above.' : <button type="button" onClick={toggleCalendar}>See holidays and fiestas in the calendar</button>}</p>}
              </section>}
              {groups.past.length > 0 && <section aria-labelledby="past-events-title">
                <h2 className="event-group-title" id="past-events-title">Past events</h2>
                <div className="event-sections">{visiblePast.map((event, index) => renderEvent(event, !groups.upcoming.length && index === 0))}</div>
                {visiblePast.length < groups.past.length && <Button variant="outline" className="event-show-more" onClick={() => setVisibleCount(value => value + PAGE_SIZE)}>Show more events</Button>}
              </section>}
              {groups.undated.length > 0 && <section aria-labelledby="undated-events-title">
                <h2 className="event-group-title" id="undated-events-title">More event stories</h2>
                <div className="event-sections">{groups.undated.map(event => renderEvent(event, false))}</div>
              </section>}
            </>
          ) : <EmptyState title="No events found" description={term ? 'Try another search term or clear your search.' : 'No public events have been published yet.'} action={term && <Button variant="outline" onClick={() => setQuery('')}>Clear search</Button>}/>}

        </div>
      </section>
      <LiveUpdateNotice />
    </main>
  )
}
