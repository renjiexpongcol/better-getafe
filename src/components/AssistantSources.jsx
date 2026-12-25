import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, ExternalLink, FileText, X } from 'lucide-react'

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

// Sources under the website they come from, in the order each was first cited.
// The number stays the one the answer's citation markers use.
function sourcesBySite(sources) {
  const groups = new Map()
  sources.forEach((source, index) => {
    const domain = sourceDomain(source.url)
    if (!groups.has(domain)) groups.set(domain, { domain, external: !source.url.startsWith('/'), items: [] })
    groups.get(domain).items.push({ source, index })
  })
  return [...groups.values()]
}

// A native modal dialog: the browser keeps focus inside it, hides the page
// behind it from assistive technology, and returns focus when it closes.
function SourcesDialog({ id, sources, portalLogo, label, countLabel, closeLabel, outsideLabel, anchorPrefix, onClose }) {
  const dialogRef = useRef(null)
  const titleId = useId()
  const groups = sourcesBySite(sources)

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog.open) dialog.showModal()
    return () => dialog.close()
  }, [])

  // Escape closes this window only, not the assistant behind it.
  return <dialog ref={dialogRef} id={id} className="resident-ai-sources-dialog" aria-labelledby={titleId}
    onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
    onClose={event => { if (!event.currentTarget.open) onClose() }}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="resident-ai-sources-window">
      <header><h2 id={titleId}>{label}</h2><button type="button" className="resident-ai-sources-close" aria-label={closeLabel} title={closeLabel} onClick={onClose}><X size={18} aria-hidden="true" /></button></header>
      <div className="resident-ai-sources-list">
        {groups.map(({ domain, external, items }) => <details key={domain} open={groups.length === 1}>
          <summary>
            <SourceMark source={items[0].source} portalLogo={portalLogo} className="resident-ai-sources-favicon" />
            <span className="resident-ai-sources-site"><strong>{domain}</strong><small>{countLabel(items.length)}{external && outsideLabel ? ` · ${outsideLabel}` : ''}</small></span>
            <ChevronDown size={18} aria-hidden="true" />
          </summary>
          {items.map(({ source, index }) => <a key={`${source.url}-${index}`} id={`${anchorPrefix}-source-${index + 1}`} href={source.url} target={source.url.startsWith('/') ? undefined : '_blank'} rel={source.url.startsWith('/') ? undefined : 'noreferrer noopener'}>
            <span className="resident-ai-sources-index">{index + 1}</span>
            <span className="resident-ai-sources-title">{source.title}</span>
            <ExternalLink size={14} aria-hidden="true" />
          </a>)}
        </details>)}
      </div>
    </div>
  </dialog>
}

// `open`/`onOpenChange` are controlled by the conversation so that a citation
// marker in the answer can reveal the very source it names.
export default function AssistantSources({ sources, portalLogo, label, fullLabel, countLabel, closeLabel, outsideLabel, anchorPrefix, open, onOpenChange }) {
  const dialogId = useId()

  if (!sources?.length) return null

  return (
    <div className="resident-ai-sources">
      <button type="button" className="resident-ai-sources-pill" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? dialogId : undefined} aria-label={`${fullLabel || label} (${sources.length})`} title={fullLabel || label} onClick={() => onOpenChange(true)}>
        <span className="resident-ai-sources-marks">
          {sources.slice(0, 3).map((source, index) => <SourceMark key={`${source.url}-${index}`} source={source} portalLogo={portalLogo} className="resident-ai-sources-mark" />)}
        </span>
        <span className="resident-ai-sources-label">{label}</span>
        {sources.length > 3 && <span className="resident-ai-sources-count">{sources.length}</span>}
      </button>
      {open && <SourcesDialog id={dialogId} sources={sources} portalLogo={portalLogo} label={label} countLabel={countLabel} closeLabel={closeLabel} outsideLabel={outsideLabel} anchorPrefix={anchorPrefix} onClose={() => onOpenChange(false)} />}
    </div>
  )
}
