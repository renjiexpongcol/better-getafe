import { useEffect, useId, useRef, useState } from 'react'
// useState is used by SourceMark for its icon fallback.
import { ExternalLink, FileText } from 'lucide-react'

// A compact pill that stands in for the full list: a few source marks, the
// word Sources, and a count. The list itself opens only when asked for, so an
// answer is not buried under links the resident did not ask to see.

// Portal paths carry the municipal seal; an external page shows its own
// favicon, fetched from the site itself and never from a tracking service.
function sourceIcon(url, portalLogo) {
  if (!url) return null
  if (url.startsWith('/')) return portalLogo
  try { return `${new URL(url).origin}/favicon.ico` } catch { return null }
}

export function sourceDomain(url) {
  if (!url) return ''
  if (url.startsWith('/')) return 'bettergetafe.app'
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' }
}

function SourceMark({ source, portalLogo, className }) {
  const [failed, setFailed] = useState(false)
  const icon = failed ? null : sourceIcon(source.url, portalLogo)
  if (!icon) return <span className={`${className} is-generic`} aria-hidden="true"><FileText size={11} /></span>
  return <img className={className} src={icon} alt="" aria-hidden="true" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
}

// `open`/`onOpenChange` are controlled by the conversation so that a citation
// marker in the answer can reveal the very source it names.
export default function AssistantSources({ sources, portalLogo, label, fullLabel, outsideLabel, anchorPrefix, open, onOpenChange }) {
  const setOpen = next => onOpenChange(typeof next === 'function' ? next(open) : next)
  const containerRef = useRef(null)
  const panelId = useId()

  // The panel is transient: a click elsewhere or Escape closes it, so it never
  // sits over the conversation.
  useEffect(() => {
    if (!open) return undefined
    const away = event => { if (!containerRef.current?.contains(event.target)) setOpen(false) }
    const escape = event => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false) } }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', escape, true)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', escape, true) }
  }, [open])

  if (!sources?.length) return null

  return (
    <div className="resident-ai-sources" ref={containerRef}>
      <button type="button" className="resident-ai-sources-pill" aria-expanded={open} aria-controls={panelId} aria-label={`${fullLabel || label} (${sources.length})`} title={fullLabel || label} onClick={() => setOpen(value => !value)}>
        <span className="resident-ai-sources-marks">
          {sources.slice(0, 3).map((source, index) => <SourceMark key={`${source.url}-${index}`} source={source} portalLogo={portalLogo} className="resident-ai-sources-mark" />)}
        </span>
        <span className="resident-ai-sources-label">{label}</span>
        {sources.length > 3 && <span className="resident-ai-sources-count">{sources.length}</span>}
      </button>
      {open && <div className="resident-ai-sources-panel" id={panelId} role="group" aria-label={fullLabel || label}>
        <p className="resident-ai-sources-heading">{fullLabel || label}</p>
        {sources.map((source, index) => <a key={`${source.url}-${index}`} id={`${anchorPrefix}-source-${index + 1}`} href={source.url} target={source.url.startsWith('/') ? undefined : '_blank'} rel={source.url.startsWith('/') ? undefined : 'noreferrer noopener'}>
          <span className="resident-ai-sources-index">{index + 1}</span>
          <SourceMark source={source} portalLogo={portalLogo} className="resident-ai-sources-favicon" />
          <span className="resident-ai-sources-text">
            <strong>{source.title}</strong>
            <small>{sourceDomain(source.url)}{!source.url.startsWith('/') && outsideLabel ? ` · ${outsideLabel}` : ''}</small>
          </span>
          <ExternalLink size={12} aria-hidden="true" />
        </a>)}
      </div>}
    </div>
  )
}
