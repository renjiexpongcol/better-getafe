import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Link2 } from 'lucide-react'
import ImageLightbox from './ImageLightbox'
import './RichLinkPreview.css'

function stripMarkup(value) {
  return String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
}

function mentionsArea(value, area) {
  const text = String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const name = String(area || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  return Boolean(name && ` ${text} `.includes(` ${name} `))
}

function resolvePortalPreview(url, barangays, destinations) {
  if (url.origin !== window.location.origin) return null
  const parts = url.pathname.split('/').filter(Boolean).map(part => decodeURIComponent(part))
  const barangayId = parts[0] === 'barangays' ? parts[1] : parts[0] === 'services' && parts[1] === 'barangays' ? parts[2] : ''
  if (barangayId) {
    const item = barangays.find(record => record.slug === barangayId || record.id === barangayId)
    if (item) {
      const relatedDestination = destinations.find(destination => mentionsArea(`${destination.title} ${destination.location}`, item.name))
      return {
        kind: 'BARANGAY PROFILE',
        title: `Barangay ${item.name}`,
        summary: item.description || stripMarkup(item.more_information) || relatedDestination?.shortDescription || '',
        image: item.cover_image || relatedDestination?.imageUrl || '',
        imageAlt: item.cover_image_alt || relatedDestination?.imageAlt || item.name,
      }
    }
  }
  if (parts[0] === 'discover' && parts[1]) {
    const item = destinations.find(record => record.slug === parts[1])
    if (item) return { kind: 'TOURISM GUIDE', title: item.title, summary: item.shortDescription || '', image: item.imageUrl || '', imageAlt: item.imageAlt || item.title }
  }
  return null
}

function linkDetails(anchor, barangays, destinations) {
  try {
    const url = new URL(anchor.href, window.location.origin)
    if (!['http:', 'https:'].includes(url.protocol)) return null
    const portalPreview = resolvePortalPreview(url, barangays, destinations)
    return {
      ...portalPreview,
      title: portalPreview?.title || anchor.textContent?.trim() || url.hostname,
      summary: anchor.getAttribute('data-link-preview') || anchor.getAttribute('title') || portalPreview?.summary || '',
      host: url.hostname.replace(/^www\./, ''),
      image: portalPreview?.image || '',
      imageAlt: portalPreview?.imageAlt || '',
      kind: portalPreview?.kind || 'LINK PREVIEW',
    }
  } catch {
    return null
  }
}

function previewFor(anchor, barangays, destinations) {
  const details = linkDetails(anchor, barangays, destinations)
  if (!details) return null
  const rect = anchor.getBoundingClientRect()
  const width = Math.min(details.image ? 460 : 340, window.innerWidth - 32)
  const left = Math.max(16, Math.min(rect.left, window.innerWidth - width - 16))
  const below = rect.bottom + 12
  const top = below + 230 < window.innerHeight ? below : Math.max(16, rect.top - 242)
  return { ...details, href: anchor.href, left, top, width }
}

export default function RichLinkPreview({ html, className = '', barangays = [], destinations = [], articleTitle = '' }) {
  const rootRef = useRef(null)
  const closeTimerRef = useRef(null)
  const activeAnchorRef = useRef(null)
  const [preview, setPreview] = useState(null)
  const [lightbox, setLightbox] = useState(null)
  const imageReturnFocusRef = useRef(null)

  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    root.querySelectorAll('.destination-wiki-rich-text figure[data-destination-figure] img').forEach(image => {
      const figureNumber = image.closest('figure')?.getAttribute('data-figure-number')
      image.tabIndex = 0
      image.setAttribute('role', 'button')
      image.setAttribute('aria-label', `View larger image${figureNumber ? `, figure ${figureNumber}` : ''}`)
    })
  }, [html])

  const openFigure = image => {
    const root = rootRef.current
    if (!root || !image) return
    const figureImages = [...root.querySelectorAll('.destination-wiki-rich-text figure[data-destination-figure] img')]
    const images = figureImages.map(item => ({
      url: item.currentSrc || item.src,
      alt: item.alt || articleTitle || 'Destination image',
      caption: item.closest('figure')?.querySelector('figcaption')?.textContent?.trim() || '',
    }))
    const currentIndex = figureImages.indexOf(image)
    if (currentIndex < 0 || !images[currentIndex]?.url) return
    imageReturnFocusRef.current = image
    setLightbox({ images, currentIndex })
  }

  const showFor = anchor => {
    if (!anchor || !rootRef.current?.contains(anchor)) return
    window.clearTimeout(closeTimerRef.current)
    const details = previewFor(anchor, barangays, destinations)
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
    <div
      className="destination-wiki-rich-text"
      dangerouslySetInnerHTML={{ __html: html }}
      onClick={event => {
        const image = event.target.closest?.('figure[data-destination-figure] img')
        if (image) openFigure(image)
      }}
      onKeyDown={event => {
        if (!['Enter', ' '].includes(event.key) || !event.target.matches?.('figure[data-destination-figure] img[role="button"]')) return
        event.preventDefault()
        openFigure(event.target)
      }}
    />
    {preview && <aside id="rich-link-preview-tooltip" className="rich-link-preview" role="tooltip" style={{ left: preview.left, top: preview.top, width: preview.width }}>
      <div className="rich-link-preview-content">
        <div className="rich-link-preview-copy">
          <div className="rich-link-preview-heading">
            <span className="rich-link-preview-icon"><Link2 size={18} aria-hidden="true" /></span>
            <div><span>{preview.kind}</span><strong>{preview.title}</strong></div>
          </div>
          <p>{preview.summary || 'Open this reference to read the full page.'}</p>
        </div>
        {preview.image && <img className="rich-link-preview-image" src={preview.image} alt={preview.imageAlt} loading="lazy" />}
      </div>
      <a href={preview.href} target="_blank" rel="noopener noreferrer">{preview.host} <ArrowUpRight size={14} aria-hidden="true" /></a>
    </aside>}
    {lightbox && <ImageLightbox
      images={lightbox.images}
      currentIndex={lightbox.currentIndex}
      articleTitle={articleTitle}
      contextLabel="Destination figures"
      onClose={() => setLightbox(null)}
      onPrevious={() => setLightbox(current => ({ ...current, currentIndex: (current.currentIndex - 1 + current.images.length) % current.images.length }))}
      onNext={() => setLightbox(current => ({ ...current, currentIndex: (current.currentIndex + 1) % current.images.length }))}
      returnFocusTo={imageReturnFocusRef.current}
    />}
  </div>
}
