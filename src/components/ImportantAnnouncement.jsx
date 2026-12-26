import { useDataRevision } from '../hooks/usePublicResource'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, CalendarDays } from 'lucide-react'
import { Link } from 'react-router-dom'
import ModalDialog from './ModalDialog'
import './ImportantAnnouncement.css'
import { clearExpiredAnnouncementDismissals, dismissAnnouncement, isAnnouncementDismissed } from '../services/announcementDismissals'
import { publicApi } from '../services/apiClient'
import { eventHasEnded, eventSchedule, noticeSummary } from '../services/homepagePresentation'
import { trackAnnouncementInteraction } from '../services/websiteAnalytics.js'

const dateFormatter = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'long', day: 'numeric', year: 'numeric' })

function validDate(value) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function announcementDetails(notice, type) {
  if (!['event', 'meeting'].includes(type)) {
    const published = validDate(notice.published_at)
    if (!published) return []
    return [{ label: 'Published', value: dateFormatter.format(published), icon: CalendarDays }]
  }

  if (!validDate(notice.event_start_at)) return []
  return [{ label: type === 'meeting' ? 'Meeting schedule' : 'Event schedule', value: eventSchedule(notice), icon: CalendarDays }]
}

// An event stops being announced the day after it ends.
function hasEnded(notice) {
  if (!['event', 'meeting'].includes(String(notice.content_type).toLowerCase())) return false
  return eventHasEnded(notice)
}

export default function ImportantAnnouncement() {
  const dataRevision = useDataRevision()
  const [notice, setNotice] = useState(null)
  const [dismissed, setDismissed] = useState(() => new Set())
  useEffect(() => {
    let active = true
    let loading = false
    let loaded = false
    clearExpiredAnnouncementDismissals()
    const load = async () => {
      // A page opened in a background tab loads this once it is looked at.
      if (!active || loading || loaded || document.visibilityState === 'hidden') return
      loading = true
      try {
        const data = await publicApi('/news?important=true&limit=5')
        if (!active) return
        loaded = true
        const next = (data.items || []).find(item => !hasEnded(item)) || null
        setNotice(next)
        const nextVersion = next?.version || next?.updated_at || 1
        setDismissed(next && isAnnouncementDismissed(next.id, nextVersion) ? new Set([next.id]) : new Set())
      } catch { /* Keep what is on screen; the next visit to this tab tries again. */ } finally { loading = false }
    }
    load()
    document.addEventListener('visibilitychange', load)
    return () => { active = false; document.removeEventListener('visibilitychange', load) }
  }, [dataRevision])

  if (!notice || dismissed.has(notice.id)) return null

  function dismiss() {
    dismissAnnouncement(notice.id, notice.version || notice.updated_at || 1)
    setDismissed(previous => new Set([...previous, notice.id]))
  }

  return <AnnouncementDialog key={notice.id} notice={notice} onDismiss={dismiss} />
}

function AnnouncementDialog({ notice, onDismiss }) {
  const impressionIdRef = useRef(null)
  const type = String(notice.content_type || 'news').toLowerCase()
  const details = announcementDetails(notice, type)
  const section = ['event', 'meeting'].includes(type) ? 'events' : 'news'
  const articlePath = `/${section}/${encodeURIComponent(notice.slug || notice.id)}`

  useEffect(() => { impressionIdRef.current = trackAnnouncementInteraction('impression', notice.id) }, [notice.id])

  function trackOpen() {
    trackAnnouncementInteraction('open', notice.id, impressionIdRef.current)
  }

  function close() {
    trackAnnouncementInteraction('dismiss', notice.id, impressionIdRef.current)
    onDismiss()
  }

  const image = notice.featured_image || notice.featured_image_path
  const description = noticeSummary(notice, 600)

  return <ModalDialog backdropClass="important-announcement-backdrop" labelledBy="important-announcement-title" describedBy={description ? 'important-announcement-summary' : undefined} onClose={close}>
    <section className="important-announcement">
      <div className={`important-announcement-body${image ? ' has-image' : ' no-image'}`}>
        {image && (
          <div className="important-announcement-media">
            <img className="important-announcement-image" src={image} alt={`Announcement artwork for ${notice.title}`} />
          </div>
        )}

        <div className="important-announcement-content">
          <h3 id="important-announcement-title" tabIndex={-1} data-focus-target="content">{notice.title}</h3>

          {details.length > 0 && (
            <dl className="important-announcement-details">
              {details.map(({ label, value, icon: Icon }) => (
                <div key={label}>
                  <span className="important-announcement-detail-icon" aria-hidden="true"><Icon size={15} /></span>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}

          {description && <p id="important-announcement-summary">{description}</p>}
          <div className="important-announcement-actions">
            <Link className="important-announcement-primary" to={articlePath} onClick={trackOpen}>
              Read full announcement <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  </ModalDialog>
}
