import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUp, Check, Copy, Printer, Search } from 'lucide-react'
import { usePublicConfig } from '../context/PublicConfig'
import { usePublishedContent } from '../hooks/usePublicResource'
import { ErrorState, LoadingState } from './ui/Primitives'
import './LegalDocumentPage.css'

const slug = value => String(value || 'section').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section'
const paragraphs = value => String(value || '').split(/\r?\n\s*\r?\n/).map(text => text.trim()).filter(Boolean)

function PublishedText({ value, query = '' }) {
  const needle = query.trim().toLocaleLowerCase()
  const matching = paragraphs(value).filter(paragraph => !needle || paragraph.toLocaleLowerCase().includes(needle))
  const renderLinkedText = text => text.split(/(https:\/\/better-getafe\.raiseaticket\.com\/support\/#\/newticket|support@better-getafe\.raiseaticket\.com)/gi).map((part, index) => {
    if (/^support@better-getafe\.raiseaticket\.com$/i.test(part)) return <a href={`mailto:${part}`} key={index}>{part}</a>
    if (/^https:\/\/better-getafe\.raiseaticket\.com\/support\/#\/newticket$/i.test(part)) return <a href={part} target="_blank" rel="noopener noreferrer" key={index}>{part}</a>
    return part
  })
  return <div className="legal-document-prose">{matching.length ? matching.map((paragraph, index) => <p key={index}>{renderLinkedText(paragraph)}</p>) : <p>No paragraphs match your search.</p>}</div>
}

function SearchTools({ id, query, setQuery, count }) {
  return <div className="legal-document-tools">
    <label htmlFor={id}><Search size={17} aria-hidden="true" /><span className="sr-only">Search this document</span></label>
    <input id={id} type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search this document" autoComplete="off" />
    <span>{query ? `${count} matches` : `${count} sections`}</span>
  </div>
}

export default function LegalDocumentPage({ contentKey, title, summary, legalKey, defaultSections = [], extraSections = [], showBreadcrumb = true, showCopyLinks = true, showSummary = true, showBackToTop = true, documentStatus = '', staticUntilAdminChange = false }) {
  const resource = usePublishedContent(contentKey, staticUntilAdminChange ? { refreshOnDataChanged: false, refreshOnLegalContentChanged: true, refreshOnFocus: false, refreshInterval: 0 } : undefined)
  const config = usePublicConfig()
  const [query, setQuery] = useState('')
  const [copied, setCopied] = useState('')
  const [activeId, setActiveId] = useState('')
  const legalText = legalKey ? config[legalKey] : ''
  const content = resource.content
  const sections = useMemo(() => {
    const fromContent = (content?.sections || []).map((section, index) => ({
      id: slug(section.id || section.title || `section-${index + 1}`),
      title: section.title || `Section ${index + 1}`,
      html: section.body || '',
      text: `${section.title || ''} ${section.body || ''}`,
    }))
    if (defaultSections.length) {
      const defaults = defaultSections.map((section, index) => ({
        id: slug(section.id || section.title || `section-${index + 1}`),
        title: section.title || `Section ${index + 1}`,
        text: section.text || section.body || '',
        plain: section.text || section.body || '',
        content: section.content,
        references: section.references,
      }))
      const used = new Set()
      const merged = defaults.map(section => {
        const matchIndex = fromContent.findIndex((published, index) => !used.has(index) && (published.id === section.id || published.title.trim().toLocaleLowerCase() === section.title.trim().toLocaleLowerCase()))
        if (matchIndex < 0) return section
        used.add(matchIndex)
        const published = fromContent[matchIndex]
        return {
          ...section,
          ...published,
          id: section.id,
          html: published.html || '',
          plain: published.html ? '' : section.plain,
          content: section.content,
          text: published.text || section.text,
        }
      })
      fromContent.forEach((section, index) => { if (!used.has(index)) merged.push(section) })
      if (content?.body) merged.unshift({ id: 'overview', title: 'Overview', html: content.body, text: content.body })
      return [...merged, ...extraSections]
    }
    if (fromContent.length) {
      if (content?.body) fromContent.unshift({ id: 'overview', title: 'Overview', html: content.body, text: content.body })
      return [...fromContent, ...extraSections]
    }
    const text = typeof legalText === 'string' && legalText.trim() ? legalText : ''
    if (content?.body || text) return [
      { id: 'policy-details', title: 'Policy details', html: content?.body || '', text: content?.body || '' , plain: text },
      ...extraSections,
    ]
    return extraSections
  }, [content, legalText, defaultSections, extraSections])
  const visibleSections = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase()
    return needle ? sections.filter(section => String(section.text || section.plain || '').toLocaleLowerCase().includes(needle)) : sections
  }, [query, sections])

  useEffect(() => {
    if (!copied) return undefined
    const timer = window.setTimeout(() => setCopied(''), 1800)
    return () => window.clearTimeout(timer)
  }, [copied])

  useEffect(() => {
    const targets = sections.map(section => document.getElementById(section.id)).filter(Boolean)
    if (!targets.length || !('IntersectionObserver' in window)) return undefined
    const observer = new IntersectionObserver(entries => {
      const current = entries.filter(entry => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0]
      if (current) setActiveId(current.target.id)
    }, { rootMargin: '-12% 0px -70% 0px', threshold: [0, .25, .6] })
    targets.forEach(target => observer.observe(target))
    return () => observer.disconnect()
  }, [sections])

  const copyLink = async id => {
    const url = `${window.location.origin}${window.location.pathname}#${id}`
    try {
      await navigator.clipboard.writeText(url)
      setCopied(id)
    } catch {
      window.location.hash = id
      setCopied('link-opened')
    }
  }

  return <main className="legal-document-page">
    <div className="legal-document-container">
      {showBreadcrumb && <nav className="legal-document-breadcrumb" aria-label="Breadcrumb">
        <Link to="/">Home</Link><span aria-hidden="true">/</span><Link to="/legal">Legal and policies</Link><span aria-hidden="true">/</span><span aria-current="page">{content?.title || title}</span>
      </nav>}
      <header className="legal-document-header">
        <div className="legal-document-heading">
          <div><h1>{content?.title || title}</h1><p>{content?.subtitle || summary}</p></div>
        </div>
        {(content?.version || content?.effectiveDate || content?.updatedAt) && <dl className="legal-document-meta">
          {content?.version && <div><dt>Version</dt><dd>{content.version}</dd></div>}
          {content?.effectiveDate && <div><dt>Effective date</dt><dd>{content.effectiveDate}</dd></div>}
          {content?.updatedAt && <div><dt>Last updated</dt><dd>{content.updatedAt}</dd></div>}
        </dl>}
        <div className="legal-document-actions">
          <button type="button" onClick={() => window.print()}><Printer size={16} aria-hidden="true" />Print or save as PDF</button>
        </div>
      </header>

      {documentStatus && <p className="legal-document-stale" role="note">{documentStatus}</p>}

      {showSummary && <section className="legal-document-summary" aria-label="Document summary">
        <strong>About this document</strong>
        <p>{summary}</p>
      </section>}

      {resource.loading && !sections.length && !staticUntilAdminChange ? <LoadingState label={`Loading ${title.toLowerCase()}…`} /> : resource.error && !sections.length && !staticUntilAdminChange ? <ErrorState message={resource.error} onRetry={resource.reload} /> : <div className="legal-document-layout">
        <aside className="legal-document-toc" aria-label="Document navigation">
          <h2>On this page</h2>
          <SearchTools id="legal-document-search" query={query} setQuery={setQuery} count={query ? visibleSections.length : sections.length} />
          {visibleSections.length ? <ol>{visibleSections.map(section => <li key={section.id}><a className={activeId === section.id ? 'is-active' : ''} href={`#${section.id}`}>{section.title}</a></li>)}</ol> : <p>No sections match your search.</p>}
          {showBackToTop && <a className="legal-back-top" href="#top" onClick={event => { event.preventDefault(); window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) }}><ArrowUp size={15} aria-hidden="true" />Back to top</a>}
        </aside>
        <details className="legal-document-mobile-toc">
          <summary>On this page <span>{visibleSections.length} sections</span></summary>
          <SearchTools id="legal-document-search-mobile" query={query} setQuery={setQuery} count={query ? visibleSections.length : sections.length} />
          <ol>{visibleSections.map(section => <li key={section.id}><a href={`#${section.id}`}>{section.title}</a></li>)}</ol>
        </details>
        <article className="legal-document-article">
          {visibleSections.length ? visibleSections.map(section => <section className="legal-document-section" id={section.id} key={section.id}>
            <div className="legal-document-section-heading"><h2>{section.title}</h2>{showCopyLinks && <button type="button" onClick={() => copyLink(section.id)} aria-label={`Copy link to ${section.title}`} title="Copy section link">{copied === section.id ? <Check size={16} /> : <Copy size={16} />}</button>}</div>
            {section.html && <div className="legal-document-rich-text" dangerouslySetInnerHTML={{ __html: section.html }} />}
            {section.plain && <PublishedText value={section.plain} query={query} />}
            {section.content && <div className="legal-document-prose">{section.content}</div>}
            {section.references?.length > 0 && <ul className="legal-document-references" aria-label="Official references">{section.references.map(reference => <li key={reference.url}><a href={reference.url} target="_blank" rel="noopener noreferrer">{reference.label}</a></li>)}</ul>}
          </section>) : <p className="legal-document-empty">No published policy text is available yet. Please contact the Municipality for current guidance.</p>}
          {showCopyLinks && <p className="legal-document-copy-status" role="status" aria-live="polite">{copied === 'link-opened' ? 'Section link opened.' : copied ? 'Section link copied.' : ''}</p>}
          {resource.error && <p className="legal-document-stale" role="status">The latest policy text could not be retrieved. The available text may be out of date.</p>}
        </article>
      </div>}

      <footer className="legal-document-related"><h2>Related pages</h2><nav aria-label="Related legal pages"><Link to="/legal/privacy">Privacy policy</Link><Link to="/legal/terms">Terms of use</Link><Link to="/legal/cookies">Cookies and cache</Link><Link to="/contact">Contact the Municipality</Link></nav></footer>
    </div>
  </main>
}
