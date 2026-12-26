import { ArrowUpRight, ChevronLeft, ChevronRight, Newspaper } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { publicApi } from '../services/apiClient'
import { useLiveRevision } from '../services/liveContent'

const NEWS_CACHE_KEY = 'better-getafe:homepage-news:v2'

const SIDE_PAGE_SIZE = 2
// Older updates are on the News page, linked above the section.
const MAX_SIDE_PAGES = 4

function readCachedNews() {
  try {
    const cached = JSON.parse(window.sessionStorage.getItem(NEWS_CACHE_KEY) || '[]')
    return Array.isArray(cached) ? cached : []
  } catch {
    return []
  }
}

export default function NewsSection({ socialCard = null }) {
  const pageSize = 100
  const [articles, setArticles] = useState(readCachedNews)
  const [loading, setLoading] = useState(() => readCachedNews().length === 0)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [sidePage, setSidePage] = useState(0)
  const [direction, setDirection] = useState('')
  const live = useLiveRevision()

  useEffect(() => {
    let active = true
    const loadAllHomepageNews = async () => {
      const fetchPage = page => {
        const query = new URLSearchParams({ display: 'news', homepage: 'true', public: 'true', page: String(page), limit: String(pageSize) })
        return publicApi('/news?' + query, { force: retry > 0 || live > 0 })
      }

      try {
        const firstPage = await fetchPage(1)
        const pageCount = Math.max(1, Number(firstPage.pages) || 1)
        const remainingPages = await Promise.all(Array.from({ length: pageCount - 1 }, (_, index) => fetchPage(index + 2)))
        const nextArticles = [...(firstPage.items || []), ...remainingPages.flatMap(page => page.items || [])]
        if (!active) return
        setArticles(nextArticles)
        try { window.sessionStorage.setItem(NEWS_CACHE_KEY, JSON.stringify(nextArticles)) } catch { /* Storage is optional. */ }
        setError('')
      } catch {
        if (active) setError(articles.length ? '' : 'The latest updates are temporarily unavailable.')
      } finally {
        if (active) setLoading(false)
      }
    }

    loadAllHomepageNews()
    return () => { active = false }
  }, [pageSize, retry, live])

  const renderCard = (article, featured = false) => (
    <article className={featured ? 'home-news-card home-news-card-featured' : 'home-news-card home-news-card-secondary'} key={article.id}>
      <div className="home-news-card-icon">
        {article.featured_image ? <img src={article.featured_image} alt={article.title || 'Municipal update'} loading={featured ? 'eager' : 'lazy'} decoding="async" /> : <><img src="/assets/Getafe_Bohol_1.jpg" alt="Getafe municipal updates" loading={featured ? 'eager' : 'lazy'} decoding="async" /><span className="home-news-placeholder-label"><Newspaper size={19} /> Getafe today</span></>}
      </div>
      <div className="home-news-card-body">
        <h3><Link to={`/news/${article.slug}`}>{article.title}</Link></h3>
        <p>{article.excerpt}</p>
        <Link to={`/news/${article.slug}`}>Read story <ArrowUpRight size={15} /></Link>
      </div>
    </article>
  )

  // The story marked Important leads the section; the rest follow newest first.
  const newestFirst = [...articles].sort((a, b) => (Date.parse(b.published_at) || 0) - (Date.parse(a.published_at) || 0))
  const featuredArticle = newestFirst.find(article => article.is_important) || newestFirst[0]
  const sideArticles = newestFirst.filter(article => article !== featuredArticle).slice(0, SIDE_PAGE_SIZE * MAX_SIDE_PAGES)
  const sidePageCount = Math.ceil(sideArticles.length / SIDE_PAGE_SIZE)
  // A refresh can return fewer updates than the cached list.
  const currentSidePage = Math.min(sidePage, Math.max(0, sidePageCount - 1))
  const visibleSideArticles = sideArticles.slice(currentSidePage * SIDE_PAGE_SIZE, (currentSidePage + 1) * SIDE_PAGE_SIZE)
  const moveSide = step => { setDirection(step < 0 ? 'back' : 'next'); setSidePage((currentSidePage + step + sidePageCount) % sidePageCount) }
  const secondaryContent = sideArticles.length > 0 && (
    <section className="home-news-secondary" aria-labelledby="more-updates-title">
      <div className="home-news-secondary-head">
        <h3 id="more-updates-title">More updates</h3>
        {sidePageCount > 1 && <div className="home-news-carousel-controls">
          <button type="button" className="home-news-nav" onClick={() => moveSide(-1)} aria-label="Previous updates" data-icon-button="ghost"><ChevronLeft size={17} /></button>
          <button type="button" className="home-news-nav" onClick={() => moveSide(1)} aria-label="Next updates" data-icon-button="ghost"><ChevronRight size={17} /></button>
        </div>}
      </div>
      <div className="home-news-secondary-grid" data-direction={direction || undefined} aria-live="polite">
        {visibleSideArticles.map(article => renderCard(article))}
      </div>
    </section>
  )
  const pagination = sidePageCount > 1 && <div className="home-news-dots" aria-label="News update pages">
    {Array.from({ length: sidePageCount }, (_, index) => <button type="button" className={index === currentSidePage ? 'active' : ''} onClick={() => { setDirection(index < currentSidePage ? 'back' : 'next'); setSidePage(index) }} aria-label={`Show updates page ${index + 1}`} aria-current={index === currentSidePage ? 'page' : undefined} key={index} />)}
  </div>

  return (
    <section className="section home-news-section" id="news">
      <div className="container">
        <div className="home-news-head">
          <div className="section-head"><p className="eyebrow">From the municipality</p><h2>News &amp; updates</h2></div>
          <Link to="/news" className="home-news-all">View all updates <ArrowUpRight size={16} /></Link>
        </div>
        <div className={`home-news-content${socialCard ? ' has-social-card' : ''}`}>
          <div className="home-news-featured-column">
            {loading && !articles.length ? <p className="home-news-state" role="status">Loading the latest updates…</p>
              : error ? <div className="home-news-error" role="status" aria-live="polite"><strong>News is temporarily unavailable</strong><p>We could not load the latest news right now. Please try again in a moment.</p><button type="button" onClick={() => { setError(''); setLoading(true); setRetry(value => value + 1) }}>Try again</button></div>
              : articles.length ? <>{renderCard(featuredArticle, true)}{secondaryContent}</>
              : <div className="home-news-empty"><Newspaper size={22} /><p>No new municipal announcements are published yet.</p><Link to="/news">Visit News &amp; Updates</Link></div>}
          </div>
          {socialCard && pagination}
          {socialCard}
        </div>
        {!socialCard && pagination}
      </div>
    </section>
  )
}
