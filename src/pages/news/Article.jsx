import { securityFetch as fetch } from '../../services/securityFetch.js'
import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, CalendarDays, Flag, LoaderCircle, MoreVertical, Share2, SlidersHorizontal, ThumbsDown, ThumbsUp } from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router-dom'
import ArticleGallery from '../../components/ArticleGallery'
import ArticleVideo from '../../components/ArticleVideo'
import ArticleTranslate from '../../components/ArticleTranslate'
import NarrationControl from '../../components/NarrationControl'
import { buildArticleNarrationText } from '../../services/speechNarrationService'
import { ErrorPage, ResourceNotFound } from '../../components/RouteStatusPages'
import { resolveResourceResponse } from '../../routeConfig'
import { trackContentView } from '../../services/websiteAnalytics.js'
import { publicApi } from '../../services/apiClient'
import ReportModal from '../../components/ReportModal'
import ArticleSeo from '../../components/ArticleSeo'
import { eventHasEnded, eventSchedule } from '../../services/homepagePresentation'
const reasons = ['Not relevant to me', 'Outdated article', 'Duplicate article', 'Misleading title', 'Poor image quality or visual defects', 'Offensive', 'Suspected AI or Bot created', 'Intellectual property violation']
function createVideoSoundIcon(muted) {
  const namespace = 'http://www.w3.org/2000/svg'
  const icon = document.createElementNS(namespace, 'svg')
  icon.setAttribute('viewBox', '0 0 24 24')
  icon.setAttribute('width', '20')
  icon.setAttribute('height', '20')
  icon.setAttribute('fill', 'none')
  icon.setAttribute('stroke', 'currentColor')
  icon.setAttribute('stroke-width', '2')
  icon.setAttribute('stroke-linecap', 'round')
  icon.setAttribute('stroke-linejoin', 'round')
  icon.setAttribute('aria-hidden', 'true')
  const speaker = document.createElementNS(namespace, 'path')
  speaker.setAttribute('d', 'M11 5 6 9H2v6h4l5 4V5z')
  icon.append(speaker)
  if (muted) {
    const mute = document.createElementNS(namespace, 'path')
    mute.setAttribute('d', 'm22 9-6 6m0-6 6 6')
    icon.append(mute)
  } else {
    const nearWave = document.createElementNS(namespace, 'path')
    nearWave.setAttribute('d', 'M15.54 8.46a5 5 0 0 1 0 7.07')
    const farWave = document.createElementNS(namespace, 'path')
    farWave.setAttribute('d', 'M19.07 4.93a10 10 0 0 1 0 14.14')
    icon.append(nearWave, farWave)
  }
  return icon
}

export default function Article({ resourceType = 'article' }) {
  const { slug } = useParams(); const location = useLocation(); const [article, setArticle] = useState(null); const [related, setRelated] = useState([]); const [error, setError] = useState(''); const [requestFailure, setRequestFailure] = useState(null); const [notFound, setNotFound] = useState(false); const [reaction, setReaction] = useState(null); const [notice, setNotice] = useState(''); const [moreOpen, setMoreOpen] = useState(false); const [reportOpen, setReportOpen] = useState(false); const [selectedReasons, setSelectedReasons] = useState([]); const [feedback, setFeedback] = useState(''); const [includeScreenshot, setIncludeScreenshot] = useState(false); const [screenshotError, setScreenshotError] = useState(''); const [screenshotPreview, setScreenshotPreview] = useState(''); const [sending, setSending] = useState(false); const [reportState, setReportState] = useState('idle'); const [reportError, setReportError] = useState(''); const reportTriggerRef = useRef(null); const [translation, setTranslation] = useState(null); const moreRef = useRef(null)
  const body = String((translation || article)?.content || '').replace(/^\s*<h[1-3][^>]*>\s*.*?<\/h[1-3]>\s*/i, '')
  useEffect(() => {
    let active = true
    setArticle(null)
    setTranslation(null)
    setError('')
    setRequestFailure(null)
    setNotFound(false)
    setRelated([])
    setReaction(null)
    setNotice('')
    // Do not request `/api/news/undefined` when a malformed or incomplete
    // article link reaches this route.
    const handleArticleError = error => {
      if (!active) return
      const state = resolveResourceResponse(error?.status || 500)
      if (state === 'not-found') { setNotFound(true); return }
      const errorCode = {
        'bad-request': '400',
        'authentication-required': '401',
        'access-denied': '403',
        'timed-out': '408',
        conflict: '409',
        gone: '410',
        'invalid-request': '422',
        'rate-limited': '429',
        'bad-gateway': '502',
        'service-unavailable': '503',
        'gateway-timeout': '504',
        'server-error': '500',
      }[state]
      if (errorCode) { setRequestFailure({ code: errorCode, retryAfter: error?.retryAfter || null }); return }
      setError('News is temporarily unavailable.')
    }
    publicApi(`/news/${encodeURIComponent(slug)}${resourceType === 'resolution' ? '?public=true' : ''}`)
      .then(data => { if (!active || !data) return; if (resourceType === 'resolution' && data.content_type !== 'resolution') setNotFound(true); else setArticle(data) })
      .catch(handleArticleError)
    publicApi(resourceType === 'resolution' ? '/news?public=true&type=resolution&limit=8' : '/news?limit=8')
      .then(data => { if (active) setRelated((data.items || []).filter(item => item.slug !== slug).slice(0, 3)) })
      .catch(() => { if (active) setRelated([]) })
    return () => { active = false }
  }, [slug, resourceType])
  useEffect(() => {
    if (!article?.id) return
    const type = String(article.content_type || '').toLowerCase()
    const contentType = type === 'event' || type === 'meeting' ? type : article.is_important ? 'announcement' : 'news'
    trackContentView(article.id, contentType, location.key)
  }, [article?.id, article?.content_type, article?.is_important, location.key])
  useEffect(() => {
    const root = document.querySelector('.article-body')
    if (!root) return undefined
    const added = []
    root.querySelectorAll('video').forEach(video => {
      const parent = video.parentNode
      if (!parent) return
      const frame = document.createElement('span')
      frame.className = 'article-video-frame article-inline-video-frame'
      parent.insertBefore(frame, video)
      frame.append(video)
      video.muted = true
      video.autoplay = true
      video.loop = true
      video.playsInline = true
      video.controls = false
      video.disablePictureInPicture = true
      video.disableRemotePlayback = true
      video.setAttribute('controlslist', 'nodownload noplaybackrate noremoteplayback')
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'article-video-sound-toggle'
      button.setAttribute('aria-pressed', 'false')
      button.setAttribute('aria-label', 'Turn video sound on')
      button.title = 'Turn video sound on'
      button.append(createVideoSoundIcon(true))
      const toggleSound = async () => {
        if (video.muted) {
          video.muted = false
          try {
            await video.play()
            button.setAttribute('aria-pressed', 'true')
            button.setAttribute('aria-label', 'Mute video')
            button.title = 'Mute video'
            button.replaceChildren(createVideoSoundIcon(false))
          } catch {
            video.muted = true
            button.setAttribute('aria-pressed', 'false')
            button.setAttribute('aria-label', 'Turn video sound on')
            button.title = 'Turn video sound on'
            button.replaceChildren(createVideoSoundIcon(true))
          }
        } else {
          video.muted = true
          button.setAttribute('aria-pressed', 'false')
          button.setAttribute('aria-label', 'Turn video sound on')
          button.title = 'Turn video sound on'
          button.replaceChildren(createVideoSoundIcon(true))
        }
      }
      const suppressVideoMenu = event => { if (event.target === video) event.preventDefault() }
      button.addEventListener('click', toggleSound)
      frame.addEventListener('contextmenu', suppressVideoMenu)
      frame.append(button)
      added.push({ button, toggleSound, frame, video, parent, suppressVideoMenu })
    })
    return () => added.forEach(({ button, toggleSound, frame, video, parent, suppressVideoMenu }) => {
      button.removeEventListener('click', toggleSound)
      frame.removeEventListener('contextmenu', suppressVideoMenu)
      parent.insertBefore(video, frame)
      frame.remove()
    })
  }, [article?.id, body])
  useEffect(() => {
    if (!moreOpen) return undefined
    const outside = event => { if (!moreRef.current?.contains(event.target)) setMoreOpen(false) }
    const escape = event => { if (event.key === 'Escape') { setMoreOpen(false); moreRef.current?.querySelector('button')?.focus() } }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [moreOpen])
  useEffect(() => { if (!notice) return undefined; const timer = setTimeout(() => setNotice(''), 3500); return () => clearTimeout(timer) }, [notice])
  useEffect(() => { if (!includeScreenshot) { setScreenshotPreview(''); return undefined }; let active = true; const capture = async () => { try { if (!navigator.mediaDevices?.getDisplayMedia) throw new Error(); const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }); const video = document.createElement('video'); video.srcObject = stream; await video.play(); await new Promise(resolve => setTimeout(resolve, 150)); const canvas = document.createElement('canvas'); canvas.width = video.videoWidth; canvas.height = video.videoHeight; canvas.getContext('2d').drawImage(video, 0, 0); const image = canvas.toDataURL('image/jpeg', .78); stream.getTracks().forEach(track => track.stop()); if (active) { setScreenshotPreview(image); setScreenshotError('') } } catch { if (active) { setIncludeScreenshot(false); setScreenshotError('Permission was not granted. Select Include screenshot to try again.') } } }; capture(); return () => { active = false } }, [includeScreenshot])
  const isResolution = resourceType === 'resolution' || article?.content_type === 'resolution'
  const browsePath = isResolution ? '/resolutions' : resourceType === 'event' ? '/events' : '/news'
  const browseLabel = isResolution ? 'SB Resolutions' : resourceType === 'event' ? 'Events' : 'News & Updates'
  if (notFound) return <ResourceNotFound type={resourceType} />; if (requestFailure) return <ErrorPage code={requestFailure.code} retryAfter={requestFailure.retryAfter} secondaryAction={{ label: `Browse ${browseLabel}`, to: browsePath }} />; if (error) return <ErrorPage code="503" message={error} secondaryAction={{ label: `Browse ${browseLabel}`, to: browsePath }} />; if (!article) return <main className="section article-loading" aria-busy="true"><div className="container"><p role="status">Loading article…</p></div></main>
  const cards = related.map(item => ({ ...item, path: item.content_type === 'resolution' ? `/resolutions/${item.slug}` : ['event', 'meeting'].includes(item.content_type) ? `/events/${item.slug}` : `/news/${item.slug}`, category: item.category?.name || (item.content_type === 'Event' ? 'Events' : 'Announcements'), meta: item.published_at ? new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(item.published_at)) : '', image: item.featured_image || '', mediaType: item.featured_media_type || '' })); const narrationText = buildArticleNarrationText({ title: (translation || article).title, excerpt: (translation || article).excerpt, content: body }); const toggleReason = reason => setSelectedReasons(current => current.includes(reason) ? current.filter(item => item !== reason) : [...current, reason]); const closeReport = () => { if (sending) return; setReportOpen(false); setReportState('idle'); setReportError(''); setScreenshotError('') }; const submitReport = async event => { event.preventDefault(); if (!selectedReasons.length && !feedback.trim()) return; if (includeScreenshot && !screenshotPreview) { setScreenshotError('Capture a screenshot before sending the report.'); return } setSending(true); setReportState('submitting'); setReportError(''); try { const response = await fetch('/api/feedback/article', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ articleTitle: article.title, articleUrl: window.location.href, reasons: selectedReasons, feedback, includeScreenshot, screenshotData: screenshotPreview, userAgent: navigator.userAgent }) }); const data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data.error || 'The report could not be sent right now. Please try again later.'); setSelectedReasons([]); setFeedback(''); setIncludeScreenshot(false); setScreenshotPreview(''); setReportState('success') } catch (e) { setReportError(e.message || 'The report could not be sent right now. Please try again later.'); setReportState('error') } finally { setSending(false) } }; const share = async () => { try { if (navigator.share) await navigator.share({ title: article.title, url: window.location.href }); else { await navigator.clipboard.writeText(window.location.href); setNotice('Article link copied.') } } catch {} }
  const publishedDate = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(article.published_at))
  const isScheduled = ['event', 'meeting'].includes(article.content_type) && Boolean(article.event_start_at)
  const publisher = article.author?.name || 'Municipality of Getafe'
  const originLabel = article.content_origin === 'ai_generated' ? 'AI-generated content' : article.content_origin === 'ai_assisted' ? 'AI-assisted content' : ''
  return <main className="article-page section" onContextMenu={event => { if (event.target instanceof HTMLVideoElement) event.preventDefault() }}><ArticleSeo article={article} resourceType={resourceType} /><div className="article-layout"><article className="article-content">{browseLabel !== 'News & Updates' && <Link className="article-back" to={browsePath}>{browseLabel}</Link>}<p className="news-category">{article.category?.name || (isResolution ? 'SB Resolution' : resourceType === 'event' ? 'Events' : 'Updates')}</p><h1 lang={translation?.language}>{translation?.title || article.title}</h1>{isScheduled && <p className="article-event-schedule"><CalendarDays size={18} aria-hidden="true" /><span><strong>{article.content_type === 'meeting' ? 'Meeting schedule' : 'Event schedule'}</strong>{eventSchedule(article)}</span>{eventHasEnded(article) && <span className="event-ended-label">Ended</span>}</p>}<div className="article-meta"><time className="article-date" dateTime={article.published_at}>{isScheduled ? 'Posted ' : ''}{publishedDate}</time><span aria-hidden="true">·</span><span>By {publisher}</span>{article.views_last_30_days !== null && article.views_last_30_days !== undefined && <><span aria-hidden="true">·</span><span>{article.views_last_30_days.toLocaleString('en-PH')} views in the last 30 days</span></>}{originLabel && <span className="article-ai-label">{originLabel}</span>}</div><div className="article-actions" role="group" aria-label="Article actions"><NarrationControl text={narrationText} language={translation ? `${translation.language}-PH` : article.language || article.lang || 'en-PH'} />{!isResolution && <ArticleTranslate key={article.id} slug={article.slug} translation={translation} onChange={setTranslation} />}<button className={reaction === 'like' ? 'active' : ''} type="button" aria-label="Like" onClick={() => setReaction(reaction === 'like' ? null : 'like')} data-icon-button="ghost"><ThumbsUp size={18} /></button><button className={reaction === 'dislike' ? 'active' : ''} type="button" aria-label="Dislike" onClick={() => setReaction(reaction === 'dislike' ? null : 'dislike')} data-icon-button="ghost"><ThumbsDown size={18} /></button><button type="button" aria-label="Share" onClick={share} data-icon-button="ghost"><Share2 size={18} /></button><span className="article-more-wrap" ref={moreRef}><button type="button" aria-label="More actions" aria-expanded={moreOpen} onClick={() => setMoreOpen(!moreOpen)} data-icon-button="ghost"><MoreVertical size={18} /></button>{moreOpen && <span className="article-more-menu"><button type="button" onClick={() => { setMoreOpen(false); window.setTimeout(() => window.print(), 50) }}>Print article</button><button type="button" onClick={() => { setMoreOpen(false); (navigator.clipboard?.writeText(window.location.href) || Promise.reject(new Error('unavailable'))).then(() => setNotice('Article link copied.'), () => setNotice('The link could not be copied. Copy it from the address bar.')) }}>Share or copy link</button><button type="button" onClick={() => { setMoreOpen(false); setNotice('Your interests have been noted.') }}><SlidersHorizontal size={14} /> Manage interests</button><button type="button" onClick={event => { reportTriggerRef.current = event.currentTarget.closest('.article-more-wrap')?.querySelector('button[aria-label="More actions"]'); setMoreOpen(false); setReportError(''); setReportState('idle'); setReportOpen(true) }}><Flag size={14} /> Report an issue</button></span>}</span></div>{article.featured_video && <ArticleVideo className="article-featured-video" src={article.featured_video} title={article.title} />}{notice && <p className="article-action-notice" role="status">{notice}</p>}<ArticleGallery article={article} /><div className="article-body" key={translation?.language || 'original'} lang={translation?.language} dangerouslySetInnerHTML={{ __html: body }} /></article><aside className="article-related article-related-right"><p>More from Getafe</p><div className="article-related-grid">{cards.map(item => <Link className="article-related-card" key={item.id} to={item.path}>{item.image && <img className="article-related-thumb" src={item.image} alt="" loading="lazy" decoding="async" />}<span className="article-related-copy"><small>{item.category}</small><strong>{item.title}</strong>{item.meta && <time dateTime={item.published_at}>{item.meta}</time>}<span className="article-related-action">{item.category === 'Events' ? 'View event' : 'Read more'} <ArrowUpRight size={15} aria-hidden="true" /></span></span></Link>)}</div></aside></div>{reportOpen && <ReportModal state={reportState} onClose={closeReport} returnFocusRef={reportTriggerRef} labelledBy="report-title"><form className="app-modal article-report-modal" onSubmit={submitReport}><h2 id="report-title">Why are you reporting this content?</h2><p>Click the relevant section of the page, then report below.</p><div className="report-reasons">{reasons.map(reason => <label key={reason}><input type="checkbox" disabled={sending} checked={selectedReasons.includes(reason)} onChange={() => toggleReason(reason)} />{reason}</label>)}</div><label className="report-feedback">Enter feedback<textarea disabled={sending} value={feedback} onChange={event => setFeedback(event.target.value)} placeholder="Enter your feedback here. Remember not to include personal information." /></label><label className="report-screenshot"><input type="checkbox" disabled={sending} checked={includeScreenshot} onChange={event => setIncludeScreenshot(event.target.checked)} /> Include screenshot</label>{screenshotPreview && <img className="screenshot-preview" src={screenshotPreview} alt="Screenshot preview" />}{screenshotError && <p className="login-error" role="alert">{screenshotError}</p>}{reportError && <p className="login-error" role="alert">{reportError}</p>}<p className="report-consent">By clicking send, you agree to send the Municipality of Getafe for the improvement of its services.<br /><Link to="/legal/privacy">Getafe Privacy Statement</Link></p><div className="app-modal-actions"><button type="button" disabled={sending} onClick={closeReport}>Close</button><button className="primary-button" disabled={sending}>{sending ? <><LoaderCircle className="report-submit-spinner" size={16} aria-hidden="true" /> Submitting…</> : 'Submit report'}</button></div></form></ReportModal>}</main>
}
