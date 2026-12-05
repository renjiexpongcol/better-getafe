import { ExternalLink } from 'lucide-react'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { usePublicConfig } from '../context/PublicConfig'

export function getFacebookPageUrl(settings = {}) {
  const rawCandidate = import.meta.env.VITE_GETAFE_FACEBOOK_URL || settings['general.facebookUrl'] || ''
  const candidate = String(rawCandidate).trim().replace(/^(?:"|')|(?:"|')$/g, '')
  try {
    const url = new URL(candidate)
    if (!['http:', 'https:'].includes(url.protocol) || !/(^|\.)facebook\.com$/i.test(url.hostname)) return ''
    url.hostname = 'www.facebook.com'
    return url.href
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
  const [embedWidth, setEmbedWidth] = useState(500)
  useEffect(() => {
    const element = embedRef.current
    if (!element) return undefined
    const measure = () => {
      const width = Math.min(500, Math.max(180, Math.floor(element.getBoundingClientRect().width)))
      setEmbedWidth(current => current === width ? current : width)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const iframeSrc = useMemo(() => {
    if (!pageUrl || embedMode === 'fallback') return ''
    const params = new URLSearchParams({ href: pageUrl, tabs: 'timeline', width: String(embedWidth), adapt_container_width: 'true', small_header: 'false', hide_cover: 'false', show_facepile: 'true' })
    return `https://www.facebook.com/plugins/page.php?${params.toString()}`
  }, [embedMode, embedWidth, pageUrl])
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
        {iframeSrc && status === 'loading' && <div className="facebook-page-feed-placeholder" aria-hidden="true"><span className="facebook-mark">f</span><span>Loading official Facebook updates…</span></div>}
        {embedMode === 'fallback' || !iframeSrc ? <FacebookFallbackCard /> : status === 'failed' ? <div className="facebook-page-feed-fallback"><span className="facebook-mark" aria-hidden="true">f</span><p>Facebook updates are temporarily unavailable.</p><button type="button" className="facebook-page-feed-retry" onClick={() => { setStatus('loading'); setRetry(value => value + 1) }}>Try again</button></div> : <iframe key={`${iframeSrc}:${retry}`} title="Municipality of Getafe Facebook Feed" src={iframeSrc} scrolling="auto" frameBorder="0" loading="lazy" allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" onLoad={() => setStatus('loaded')} onError={() => setStatus('failed')}/>}
      </div>
      <a className="facebook-page-feed-link" href={pageUrl} target="_blank" rel="noopener noreferrer">View on Facebook <ExternalLink size={15} aria-hidden="true" /></a>
    </aside>
  )
})

export default FacebookPageFeed
