import { useDataRevision } from '../hooks/usePublicResource'
import { useEffect, useState } from 'react'
import { ArrowRight, Bell, ShieldAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { publicApi } from '../services/apiClient'
import { useLiveRevision } from '../services/liveContent'
import { eventHasEnded } from '../services/homepagePresentation'

export default function EmergencyAlert() {
  const dataRevision = useDataRevision()
  const live = useLiveRevision()
  const [notice, setNotice] = useState(null)
  const [dismissedNoticeKey, setDismissedNoticeKey] = useState(null)
  const [isDismissing, setIsDismissing] = useState(false)
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    let cancelled = false
    const loadNotice = () => publicApi('/news?category=announcements&limit=5', { force: live > 0 })
      .then((data) => { if (!cancelled) setNotice((data.items || []).find(item => !eventHasEnded(item)) || null) })
      .catch(() => { if (!cancelled) setNotice(null) })

    loadNotice()
    return () => { cancelled = true }
  }, [dataRevision, live])

  const noticeKey = notice ? String(notice.id ?? notice.slug ?? notice.title ?? '') : ''

  useEffect(() => {
    setIsDismissing(false)
    // Do not slide away while someone is reading it or about to open it.
    if (!noticeKey || paused) return undefined

    const timeout = setTimeout(() => setIsDismissing(true), 10000)
    return () => clearTimeout(timeout)
  }, [noticeKey, paused])

  useEffect(() => {
    if (!isDismissing || !noticeKey) return undefined

    const prefersReducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const timeout = setTimeout(() => setDismissedNoticeKey(noticeKey), prefersReducedMotion ? 0 : 500)
    return () => clearTimeout(timeout)
  }, [isDismissing, noticeKey])

  if (!notice || dismissedNoticeKey === noticeKey) return null

  const noticeType = notice.category?.name || 'Announcement'
  const summary = String(notice.excerpt || '').replace(/\s+/g, ' ').trim()
  const shortSummary = summary.length > 120 ? `${summary.slice(0, 117).replace(/\s+\S*$/, '')}…` : summary
  const handleTransitionEnd = (event) => {
    if (event.target === event.currentTarget && event.propertyName === 'transform' && isDismissing) {
      setDismissedNoticeKey(noticeKey)
    }
  }

  return <div className="home-notice-viewport"><section className={`home-notice${isDismissing ? ' home-notice--dismissing' : ''}`} onTransitionEnd={handleTransitionEnd} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)} aria-label={`${noticeType}: ${notice.title}`} aria-live="polite"><div className="container home-notice-inner"><span className="home-notice-icon"><ShieldAlert size={17} aria-hidden="true" /></span><div className="home-notice-copy"><span className="home-notice-label home-notice-label--desktop">{noticeType}</span><span className="home-notice-label home-notice-label--mobile">{notice.is_important ? 'Important announcement' : noticeType}</span><Link className="home-notice-title" to={`/news/${notice.slug}`}>{notice.title}</Link>{shortSummary && <span className="home-notice-description">{shortSummary}</span>}</div><Link className="home-notice-action" to={`/news/${notice.slug}`}>View details <ArrowRight size={15} aria-hidden="true" /></Link></div></section></div>
}

export function NoticePlaceholder() {
  return <div className="home-notice-loading" aria-hidden="true"><Bell size={16} /> Loading official notices…</div>
}
