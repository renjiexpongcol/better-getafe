import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Printer } from 'lucide-react'
import { ErrorPage, ResourceNotFound } from '../../components/RouteStatusPages'
import { publicApi } from '../../services/apiClient'
import { resolveResourceResponse } from '../../routeConfig'
import './Resolutions.css'

const attachmentIdPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i

function securePdfUrl(content, slug) {
  if (!content || typeof DOMParser === 'undefined') return ''
  const document = new DOMParser().parseFromString(content, 'text/html')
  const expectedPath = `/api/news/${encodeURIComponent(slug)}`
  for (const link of document.querySelectorAll('a[href]')) {
    const filename = `${link.getAttribute('title') || ''} ${link.textContent || ''}`.trim()
    if (!/\.pdf(?:\s|$)/i.test(filename)) continue
    try {
      const url = new URL(link.getAttribute('href'), window.location.origin)
      const id = url.searchParams.get('attachment')
      if (url.origin === window.location.origin && url.pathname === expectedPath && id && attachmentIdPattern.test(id)) {
        return `${url.pathname}?attachment=${encodeURIComponent(id)}`
      }
    } catch { /* Ignore malformed or external document links. */ }
  }
  return ''
}

export default function ResolutionArticle() {
  const { slug = '' } = useParams()
  const [article, setArticle] = useState(null)
  const [loading, setLoading] = useState(true)
  const [errorCode, setErrorCode] = useState('')
  const [notFound, setNotFound] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setArticle(null)
    setErrorCode('')
    setNotFound(false)
    publicApi(`/news/${encodeURIComponent(slug)}?public=true`, { persist: false })
      .then(item => {
        if (!active) return
        if (!item || item.content_type !== 'resolution') setNotFound(true)
        else setArticle(item)
      })
      .catch(error => {
        if (!active || error?.name === 'AbortError') return
        const state = resolveResourceResponse(error?.status || 500)
        setErrorCode(state === 'not-found' ? '404' : state === 'service-unavailable' ? '503' : '500')
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [slug])

  const pdfUrl = useMemo(() => securePdfUrl(article?.content, slug), [article?.content, slug])

  if (notFound || errorCode === '404') return <ResourceNotFound title="Resolution not found" message="The resolution you're looking for may have been removed or is no longer available." browseLabel="Browse Resolutions" browseTo="/resolutions" />
  if (errorCode) return <ErrorPage code={errorCode} secondaryAction={{ label: 'Back to SB Resolutions', to: '/resolutions' }} />
  if (loading || !article) return <main className="resolution-document-loading" aria-busy="true"><p role="status">Loading resolution…</p></main>

  return <main className="resolution-document-page">
    <nav className="resolution-document-toolbar" aria-label="Resolution document actions">
      <Link to="/resolutions"><ArrowLeft size={17} aria-hidden="true" /> SB Resolutions</Link>
      <button type="button" onClick={() => window.print()}><Printer size={17} aria-hidden="true" /> Print document</button>
    </nav>
    <article className="resolution-document" aria-labelledby="resolution-document-title">
      <header className="resolution-document-letterhead">
        <p>Municipality of Getafe</p>
      </header>
      <p className="resolution-document-office">TANGGAPAN NG SANGGUNIANG BAYAN</p>
      <div className="resolution-document-rule" aria-hidden="true" />
      <header className="resolution-document-heading">
        <h1 id="resolution-document-title">{article.title}</h1>
        {article.published_at && <time dateTime={article.published_at}>{new Intl.DateTimeFormat('en-PH', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Manila' }).format(new Date(article.published_at))}</time>}
      </header>
      <div className="resolution-document-body" dangerouslySetInnerHTML={{ __html: article.content || '' }} />
      {pdfUrl && <iframe className="resolution-pdf-frame" src={pdfUrl} title={article.title} referrerPolicy="no-referrer" />}
    </article>
  </main>
}
