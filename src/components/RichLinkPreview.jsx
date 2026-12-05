import { useRef, useState } from 'react'
import { ArrowUpRight, Link2 } from 'lucide-react'
import './RichLinkPreview.css'

function linkDetails(anchor) {
  try {
    const url = new URL(anchor.href, window.location.origin)
    if (!['http:', 'https:'].includes(url.protocol)) return null
    return {
      title: anchor.textContent?.trim() || url.hostname,
      summary: anchor.getAttribute('data-link-preview') || anchor.getAttribute('title') || '',
      host: url.hostname.replace(/^www\./, ''),
    }
  } catch {
    return null
  }
}

function previewFor(anchor) {
  const details = linkDetails(anchor)
  if (!details) return null
  const rect = anchor.getBoundingClientRect()
  const width = Math.min(340, window.innerWidth - 32)
  const left = Math.max(16, Math.min(rect.left, window.innerWidth - width - 16))
  const below = rect.bottom + 12
  const top = below + 176 < window.innerHeight ? below : Math.max(16, rect.top - 188)
  return { ...details, href: anchor.href, left, top, width }
}

export default function RichLinkPreview({ html, className = '' }) {
  const rootRef = useRef(null)
  const closeTimerRef = useRef(null)
  const activeAnchorRef = useRef(null)
  const [preview, setPreview] = useState(null)

  const showFor = anchor => {
    if (!anchor || !rootRef.current?.contains(anchor)) return
    window.clearTimeout(closeTimerRef.current)
    const details = previewFor(anchor)
    if (!details) { closeNow(); return }
    if (activeAnchorRef.current !== anchor) activeAnchorRef.current?.removeAttribute('aria-describedby')
    activeAnchorRef.current = anchor
    anchor.setAttribute('aria-describedby', 'rich-link-preview-tooltip')
    setPreview(details)
  }

  const closeNow = () => {
    window.clearTimeout(closeTimerRef.current)
    activeAnchorRef.current?.removeAttribute('aria-describedby')
    activeAnchorRef.current = null
    setPreview(null)
  }

  const closeSoon = () => {
    window.clearTimeout(closeTimerRef.current)
    closeTimerRef.current = window.setTimeout(closeNow, 140)
  }

  return <div
    ref={rootRef}
    className={`rich-link-preview-root ${className}`}
    onPointerOver={event => {
      if (event.target.closest?.('.rich-link-preview')) { window.clearTimeout(closeTimerRef.current); return }
      const anchor = event.target.closest?.('a[href]')
      if (anchor) showFor(anchor)
    }}
    onPointerOut={event => {
      const anchor = event.target.closest?.('a[href]')
      if (anchor && !anchor.contains(event.relatedTarget)) closeSoon()
    }}
    onFocusCapture={event => showFor(event.target.closest?.('a[href]'))}
    onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) closeSoon() }}
    onPointerLeave={closeNow}
  >
    <div className="destination-wiki-rich-text" dangerouslySetInnerHTML={{ __html: html }} />
    {preview && <aside id="rich-link-preview-tooltip" className="rich-link-preview" role="tooltip" style={{ left: preview.left, top: preview.top, width: preview.width }}>
      <div className="rich-link-preview-heading">
        <span className="rich-link-preview-icon"><Link2 size={18} aria-hidden="true" /></span>
        <div><span>LINK PREVIEW</span><strong>{preview.title}</strong></div>
      </div>
      <p>{preview.summary || 'Open this reference to read the full page.'}</p>
      <a href={preview.href} target="_blank" rel="noopener noreferrer">{preview.host} <ArrowUpRight size={14} aria-hidden="true" /></a>
    </aside>}
  </div>
}
