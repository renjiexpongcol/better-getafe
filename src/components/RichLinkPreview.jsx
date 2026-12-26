import { useEffect, useRef, useState } from 'react'
import ImageLightbox from './ImageLightbox'
import { loadPagePreview, portalPath } from './linkPreviewPage'
import './RichLinkPreview.css'

function stripMarkup(value) {
  return String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
}

function mentionsArea(value, area) {
  const text = String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const name = String(area || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  return Boolean(name && ` ${text} `.includes(` ${name} `))
}

function resolvePortalPreview(path, barangays, destinations) {
  const parts = path.split('/').filter(Boolean).map(part => decodeURIComponent(part))
  const barangayId = parts[0] === 'barangays' ? parts[1] : parts[0] === 'services' && parts[1] === 'barangays' ? parts[2] : ''
  if (barangayId) {
    const item = barangays.find(record => record.slug === barangayId || record.id === barangayId)
    if (item) {
      const relatedDestination = destinations.find(destination => mentionsArea(`${destination.title} ${destination.location}`, item.name))
      return {
        kind: 'Barangay',
        title: `Barangay ${item.name}`,
        summary: item.description || stripMarkup(item.more_information) || relatedDestination?.shortDescription || '',
        image: item.cover_image || relatedDestination?.imageUrl || '',
        imageAlt: item.cover_image_alt || relatedDestination?.imageAlt || item.name,
      }
    }
  }
  if (parts[0] === 'discover' && parts[1]) {
    const item = destinations.find(record => record.slug === parts[1])
    if (item) return { kind: 'Tourism guide', title: item.title, summary: item.shortDescription || '', image: item.imageUrl || '', imageAlt: item.imageAlt || item.title }
  }
  return null
}

// What is known before the linked page is read: a published record already on
// this page, or for another website, its name.
function linkDetails(anchor, barangays, destinations) {
  try {
    const url = new URL(anchor.href, window.location.origin)
    if (!['http:', 'https:'].includes(url.protocol)) return null
    const label = anchor.textContent?.trim()
    const note = anchor.getAttribute('data-link-preview') || anchor.getAttribute('title') || ''
    const target = anchor.target || undefined
    const path = portalPath(url)
    if (!path) return { href: url.href, target, kind: url.hostname.replace(/^www\./, ''), title: label || url.hostname, summary: note || 'This link opens another website.' }
    if (path === window.location.pathname) return null
    const record = resolvePortalPreview(path, barangays, destinations)
    return { image: '', kind: 'Better Getafe', title: label, summary: '', ...record, ...(note ? { summary: note } : {}), href: path + url.search + url.hash, target, path }
  } catch {
    return null
  }
}

// The card opens beside the link, on the side with more room.
function placeFor(anchor, wide) {
  const rect = anchor.getClientRects()[0] || anchor.getBoundingClientRect()
  const width = Math.min(wide ? 460 : 340, window.innerWidth - 32)
  const left = Math.max(16, Math.min(rect.left, window.innerWidth - width - 16))
  const roomBelow = window.innerHeight - rect.bottom
  return roomBelow >= 260 || roomBelow >= rect.top
    ? { left, width, top: rect.bottom + 8 }
    : { left, width, bottom: window.innerHeight - rect.top + 8 }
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
    if (activeAnchorRef.current === anchor) return
    const details = linkDetails(anchor, barangays, destinations)
    if (!details) { closeNow(); return }
    activeAnchorRef.current?.removeAttribute('aria-describedby')
    activeAnchorRef.current = anchor
    anchor.setAttribute('aria-describedby', 'rich-link-preview-tooltip')
    const show = value => {
      if (activeAnchorRef.current === anchor) setPreview({ ...value, place: placeFor(anchor, Boolean(value.image)) })
    }
    if (!details.path) { show(details); return }
    show({ ...details, loading: true })
    loadPagePreview(details.path).catch(() => null).then(page => show(page
      ? { ...details, ...page, summary: page.summary || details.summary, image: page.image || details.image }
      : { ...details, summary: details.summary || 'A preview is not available for this page.' }))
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

  // The card is placed on the screen, so it would drift from its link.
  const open = Boolean(preview)
  useEffect(() => {
    if (!open) return undefined
    const close = () => { activeAnchorRef.current?.removeAttribute('aria-describedby'); activeAnchorRef.current = null; setPreview(null) }
    const onKey = event => { if (event.key === 'Escape') close() }
    window.addEventListener('scroll', close, { passive: true })
    window.addEventListener('resize', close)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('scroll', close); window.removeEventListener('resize', close); window.removeEventListener('keydown', onKey) }
  }, [open])
  useEffect(() => () => window.clearTimeout(closeTimerRef.current), [])

  return <div
    ref={rootRef}
    className={`rich-link-preview-root ${className}`}
    onPointerOver={event => {
      // A tap opens the link itself.
      if (event.pointerType === 'touch') return
      if (event.target.closest?.('.rich-link-preview')) { window.clearTimeout(closeTimerRef.current); return }
      const anchor = event.target.closest?.('a[href]')
      if (anchor) showFor(anchor)
    }}
    onPointerOut={event => {
      if (event.target.closest?.('.rich-link-preview')) { closeSoon(); return }
      const anchor = event.target.closest?.('a[href]')
      if (anchor && !anchor.contains(event.relatedTarget)) closeSoon()
    }}
    onFocusCapture={event => { if (event.target.matches?.('a[href]:focus-visible') && !event.target.closest('.rich-link-preview')) showFor(event.target) }}
    onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) closeSoon() }}
    onPointerLeave={closeSoon}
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
    {preview && <aside id="rich-link-preview-tooltip" className="rich-link-preview" role="tooltip" style={preview.place}>
      <a className="rich-link-preview-content" href={preview.href} target={preview.target} rel={preview.target ? 'noopener noreferrer' : undefined} tabIndex={-1}>
        <span className="rich-link-preview-copy">
          <span className="rich-link-preview-kind">{preview.kind}</span>
          <strong>{preview.title}</strong>
          {preview.loading && !preview.summary
            ? <span className="rich-link-preview-loading"><span className="sr-only">Loading preview…</span><i /><i /><i /></span>
            : <span className="rich-link-preview-summary">{preview.summary}</span>}
        </span>
        {preview.image && <img className="rich-link-preview-image" src={preview.image} alt="" onError={() => setPreview(current => current && { ...current, image: '' })} />}
      </a>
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
