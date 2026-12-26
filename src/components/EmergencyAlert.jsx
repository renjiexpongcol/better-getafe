import { useDataRevision } from '../hooks/usePublicResource'
import { useEffect, useState } from 'react'
import { ArrowRight, Megaphone, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { publicApi } from '../services/apiClient'
import { useLiveRevision } from '../services/liveContent'
import { eventHasEnded, noticeKind, noticeSummary, noticeVersion } from '../services/homepagePresentation'

const DISMISSED_KEY = 'getafe:home-notice-dismissed'
const noticeKey = notice => `${notice.id ?? notice.slug}:${noticeVersion(notice)}`
const readDismissed = () => {
  try { return window.sessionStorage.getItem(DISMISSED_KEY) || '' } catch { return '' }
}

export default function EmergencyAlert() {
  const dataRevision = useDataRevision()
  const live = useLiveRevision()
  const [notice, setNotice] = useState(null)
  const [dismissedKey, setDismissedKey] = useState(readDismissed)

  useEffect(() => {
    let cancelled = false
    publicApi('/news?category=announcements&limit=5', { force: live > 0 })
      .then(data => { if (!cancelled) setNotice((data.items || []).find(item => !eventHasEnded(item)) || null) })
      // A failed refresh keeps the announcement that is already on screen.
      .catch(() => {})
    return () => { cancelled = true }
  }, [dataRevision, live])

  if (!notice || dismissedKey === noticeKey(notice)) return null

  const dismiss = event => {
    const key = noticeKey(notice)
    try { window.sessionStorage.setItem(DISMISSED_KEY, key) } catch { /* Storage is optional. */ }
    // Keyboard users continue from the page content once this button is gone.
    if (event.detail === 0) {
      const main = document.getElementById('home')
      main?.setAttribute('tabindex', '-1')
      main?.focus({ preventScroll: true })
    }
    setDismissedKey(key)
  }

  const kind = noticeKind(notice)
  const summary = noticeSummary(notice)
  const section = ['event', 'meeting'].includes(String(notice.content_type || '').toLowerCase()) ? 'events' : 'news'
  const articlePath = `/${section}/${encodeURIComponent(notice.slug || notice.id)}`

  return <section className={`home-notice${notice.is_important ? ' home-notice--important' : ''}`} aria-label={`${kind}: ${notice.title}`}>
    <div className="container home-notice-inner">
      <span className="home-notice-icon"><Megaphone size={18} aria-hidden="true" /></span>
      <div className="home-notice-copy">
        <span className="home-notice-label">{kind}</span>
        <Link className="home-notice-title" to={articlePath}>{notice.title}</Link>
        {summary && <span className="home-notice-description">{summary}</span>}
      </div>
      <div className="home-notice-actions">
        <Link className="home-notice-action" to={articlePath} aria-label={`View details: ${notice.title}`}>View details <ArrowRight size={15} aria-hidden="true" /></Link>
        <button className="home-notice-close" type="button" onClick={dismiss} aria-label="Close this announcement"><X size={17} aria-hidden="true" /></button>
      </div>
    </div>
  </section>
}
