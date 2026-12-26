import { ExternalLink } from 'lucide-react'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { usePublicConfig } from '../context/PublicConfig'

export function getFacebookPageUrl(settings = {}) {
  const rawCandidate = import.meta.env.VITE_GETAFE_FACEBOOK_URL || settings['general.facebookUrl'] || ''
  const candidate = String(rawCandidate).trim().replace(/^(?:"|')|(?:"|')$/g, '')
  try {
    const url = new URL(candidate)
    if (!['http:', 'https:'].includes(url.protocol) || !/(^|\.)facebook\.com$/i.test(url.hostname)) return ''
    return `https://www.facebook.com${url.pathname}${url.search}`
  } catch {
    return ''
  }
}

function FacebookFallbackCard() {
  return <div className="facebook-page-feed-native-fallback">
    <span className="facebook-mark" aria-hidden="true">f</span>
    <strong>Municipality of Getafe</strong>
    <p>Follow official announcements, community updates, events, advisories, and municipal information on our Facebook page.</p>
  </div>
}

const FacebookPageFeed = memo(function FacebookPageFeed({ pageUrl: configuredUrl }) {
  const settings = usePublicConfig()
  const configuredFacebookUrl = configuredUrl || settings['general.facebookUrl'] || ''
  const embedMode = settings['general.facebookEmbedMode'] === 'fallback' ? 'fallback' : 'embed'
  const pageUrl = useMemo(() => getFacebookPageUrl({ 'general.facebookUrl': configuredFacebookUrl }), [configuredFacebookUrl])
  const embedRef = useRef(null)
  const [size, setSize] = useState(null)
  const [near, setNear] = useState(false)

  // Facebook draws the page at the exact size it is asked for, so ask for the inside of the box.
  useEffect(() => {
    const element = embedRef.current
    if (!element) return undefined
    const measure = () => {
      const next = { width: Math.min(500, Math.max(180, element.clientWidth)), height: Math.max(130, element.clientHeight) }
      setSize(current => current && current.width === next.width && Math.abs(current.height - next.height) < 8 ? current : next)
    }
    measure()
    // Every new size reloads the feed, so wait until resizing has settled.
    let timer
    const settle = () => { window.clearTimeout(timer); timer = window.setTimeout(measure, 300) }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(settle)
    if (observer) observer.observe(element)
    else window.addEventListener('resize', settle)
    return () => { window.clearTimeout(timer); observer?.disconnect(); window.removeEventListener('resize', settle) }
  }, [pageUrl])

  // Load, and start the time limit, only once the visitor is close to the card.
  useEffect(() => {
    const element = embedRef.current
    if (!element) return undefined
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return undefined }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      setNear(true)
      observer.disconnect()
    }, { rootMargin: '600px 0px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [pageUrl])

  const iframeSrc = useMemo(() => {
    if (!pageUrl || embedMode === 'fallback' || !near || !size) return ''
    const params = new URLSearchParams({ href: pageUrl, tabs: 'timeline', width: String(size.width), height: String(size.height), adapt_container_width: 'true', small_header: 'false', hide_cover: 'false', show_facepile: 'true' })
    return `https://www.facebook.com/plugins/page.php?${params.toString()}`
  }, [embedMode, near, pageUrl, size])
  const [status, setStatus] = useState('loading')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    setStatus('loading')
    setRetry(0)
  }, [iframeSrc])

  useEffect(() => {
    if (!iframeSrc || status !== 'loading') return undefined
    const timeout = window.setTimeout(() => setStatus('failed'), 15000)
    return () => window.clearTimeout(timeout)
  }, [iframeSrc, retry, status])

  if (!pageUrl) return null

  return (
    <aside className="facebook-page-feed" data-embed-mode={embedMode} aria-labelledby="facebook-feed-title">
      <div className="facebook-page-feed-heading">
        <p className="eyebrow">Stay connected</p>
        <h2 id="facebook-feed-title">Follow Getafe</h2>
        <p>Official announcements and community updates from the Municipality of Getafe.</p>
      </div>
      <div ref={embedRef} className="facebook-page-feed-embed" data-embed-status={status}>
        {embedMode !== 'fallback' && status === 'loading' && <div className="facebook-page-feed-placeholder" aria-hidden="true"><span className="facebook-mark">f</span><span>Loading official Facebook updates…</span></div>}
        {embedMode === 'fallback' ? <FacebookFallbackCard /> : !iframeSrc ? null : status === 'failed' ? <div className="facebook-page-feed-fallback" role="status"><span className="facebook-mark" aria-hidden="true">f</span><p>Facebook updates are temporarily unavailable.</p><button type="button" className="facebook-page-feed-retry" onClick={() => { setStatus('loading'); setRetry(value => value + 1) }}>Try again</button></div> : <iframe key={`${iframeSrc}:${retry}`} title="Municipality of Getafe Facebook Feed" src={iframeSrc} scrolling="auto" frameBorder="0" allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" onLoad={() => setStatus('loaded')} onError={() => setStatus('failed')}/>}
      </div>
      <a className="facebook-page-feed-link" href={pageUrl} target="_blank" rel="noopener noreferrer">View on Facebook <ExternalLink size={15} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a>
    </aside>
  )
})

export default FacebookPageFeed
