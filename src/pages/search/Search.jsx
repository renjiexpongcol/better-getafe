import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Sparkles } from 'lucide-react'
import { SearchInput } from '@getafe/ui'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { publicRoutes } from '../../routes'
import { publicApi } from '../../services/apiClient'
import { requestJson } from '../../services/apiTransport.js'
import { publicData, apiData, collection, label } from '../../services/publicDataApi.js'
import { canonicalSearchQuery, resolveSearchTopic, searchResultsPath } from '../../services/siteSearch.js'
import { PUBLIC_SERVICE_REGISTRY } from '../../data/publicServiceRegistry.js'

const pageKeywords = {
  '/info/about': 'municipality town local government profile history seal symbols hymn heritage mission vision goals population income location',
  '/officials': 'mayor vice mayor councilors elected government',
  '/contact': 'phone email address feedback concern report',
  '/departments': 'offices municipal hall staff government',
  '/services/directory': 'permits requirements offices directory',
  '/services/certificates': 'and ids certificates national id civil registry',
  '/emergency-hotlines': 'emergency hotline police fire ambulance rescue disaster rescue safety medical coast guard maritime social welfare',
  '/barangays': 'village communities captain local officials',
  '/news': 'updates announcements advisories notices',
  '/events': 'activities meetings calendar gallery',
  '/discover': 'places attractions destinations community travel visit tourism guides',
  '/weather': 'forecast rainfall typhoon storm',
  '/data': 'open statistics reports datasets',
  '/data/municipal-data': 'Getafe municipal data geography population barangays PSGC official data sources',
  '/data/datasets': 'open statistics download',
  '/accessibility': 'assistive access inclusion',
  '/help': 'faq faqs help support questions answers chat limit connect password verification code',
  '/legal/privacy': 'personal information data protection',
  '/legal/terms': 'terms conditions',
  '/legal/cookies': 'cookies cache visitor statistics browser storage',
}

const searchText = value => String(value || '').replace(/&/g, ' and ').toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const matches = (query, value) => {
  const words = searchText(query).split(/\s+/).filter(Boolean)
  const text = searchText(value)
  return words.every(word => text.includes(word))
}
const matchesAny = (queries, value) => queries.some(item => matches(item, value))
const records = value => Array.isArray(value) ? value : Array.isArray(value?.items) ? value.items : []
const newsParams = (query, display) => new URLSearchParams({ search: query, display, public: 'true', page: '1', limit: '100' }).toString()

export default function Search() {
  const [params] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const query = (params.get('q') || '').trim()
  const [draft, setDraft] = useState(query)
  const [suggestions, setSuggestions] = useState({ terms: [] })
  const [suggestionsReady, setSuggestionsReady] = useState(false)
  const [suggestionsAvailable, setSuggestionsAvailable] = useState(false)
  const [data, setData] = useState(null)
  const [geographicItems, setGeographicItems] = useState([])
  const [geographicLoading, setGeographicLoading] = useState(false)
  const [aiAssist, setAiAssist] = useState(null)
  const [aiAssistReady, setAiAssistReady] = useState(false)
  const [loading, setLoading] = useState(Boolean(query))
  const [searchError, setSearchError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => { setDraft(query) }, [query, location.key])
  useEffect(() => {
    let active = true
    publicApi('/search/suggestions', { persist: false })
      .then(value => { if (active) { setSuggestions({ terms: value.terms || [] }); setSuggestionsAvailable(true) } })
      .catch(() => { if (active) { setSuggestions({ terms: [] }); setSuggestionsAvailable(false) } })
      .finally(() => { if (active) setSuggestionsReady(true) })
    return () => { active = false }
  }, [retry])

  const topic = useMemo(() => resolveSearchTopic(query, suggestions), [query, suggestions])
  const effectiveQuery = topic?.canonicalQuery || query

  useEffect(() => {
    if (!query) { setAiAssist(null); setAiAssistReady(true); return undefined }
    let active = true
    setAiAssist(null)
    setAiAssistReady(false)
    requestJson('/api/ai/search/assist', { method: 'POST', body: JSON.stringify({ query: effectiveQuery }) })
      .then(value => { if (active && value?.enabled === true) setAiAssist(value) })
      .catch(() => {})
      .finally(() => { if (active) setAiAssistReady(true) })
    return () => { active = false }
  }, [effectiveQuery, query, retry])

  useEffect(() => {
    const expansions = (aiAssist?.expandedQueries || []).slice(1, 3)
    if (!data || !expansions.length) return undefined
    let active = true
    const requests = expansions.flatMap(term => [
      publicApi(`/news?${newsParams(term, 'news')}`, { persist: false }),
      publicApi(`/news?${newsParams(term, 'events')}`, { persist: false }),
      publicData(`/datasets?${new URLSearchParams({ q: term, availability: 'all', sort: 'recommended', page: '1', pageSize: '100' })}`),
    ])
    Promise.allSettled(requests).then(results => {
      if (!active) return
      setData(current => {
        if (!current || current.query !== query) return current
        const news = [...current.news], events = [...current.events], datasets = [...current.datasets]
        results.forEach((result, index) => {
          if (result.status !== 'fulfilled') return
          const slot = index % 3
          if (slot === 0) news.push(...records(result.value))
          else if (slot === 1) events.push(...records(result.value))
          else datasets.push(...collection(apiData(result.value)))
        })
        const unique = items => [...new Map(items.map(item => [String(item.id || item.slug || item.dataset_id || item.code || item.title), item])).values()]
        return { ...current, news: unique(news), events: unique(events), datasets: unique(datasets) }
      })
    })
    return () => { active = false }
  }, [aiAssist, data?.query, query])

  useEffect(() => {
    if (!query) { setData(null); setLoading(false); return undefined }
    if (!suggestionsReady) { setData(null); setLoading(true); return undefined }
    let active = true
    setLoading(true)
    setSearchError('')
    setData(null)
    const requests = [
      publicApi('/services', { persist: false }),
      publicApi('/departments', { persist: false }),
      publicApi('/barangays', { persist: false }),
      publicApi(`/news?${newsParams(effectiveQuery, 'news')}`, { persist: false }),
      publicApi(`/news?${newsParams(effectiveQuery, 'events')}`, { persist: false }),
      publicData(`/datasets?${new URLSearchParams({ q: effectiveQuery, availability: 'all', sort: 'recommended', page: '1', pageSize: '100' })}`),
    ]
    Promise.allSettled(requests).then(results => {
      if (!active) return
      const [serviceResult, officeResult, barangayResult, newsResult, eventResult, datasetResult] = results
      const sourceSucceeded = suggestionsAvailable && results.every(result => result.status === 'fulfilled')
      setData({
        query,
        effectiveQuery,
        sourceSucceeded,
        services: serviceResult.status === 'fulfilled' ? records(serviceResult.value) : [],
        offices: officeResult.status === 'fulfilled' ? records(officeResult.value) : [],
        barangays: barangayResult.status === 'fulfilled' ? records(barangayResult.value) : [],
        news: newsResult.status === 'fulfilled' ? records(newsResult.value) : [],
        newsTotal: newsResult.status === 'fulfilled' ? Number(newsResult.value.total) || records(newsResult.value).length : 0,
        events: eventResult.status === 'fulfilled' ? records(eventResult.value) : [],
        eventsTotal: eventResult.status === 'fulfilled' ? Number(eventResult.value.total) || records(eventResult.value).length : 0,
        datasets: datasetResult.status === 'fulfilled' ? collection(apiData(datasetResult.value)) : [],
        datasetTotal: datasetResult.status === 'fulfilled' ? Number(apiData(datasetResult.value).total) || collection(apiData(datasetResult.value)).length : 0,
      })
      if (!sourceSucceeded) setSearchError(!suggestionsAvailable ? 'Search topics are temporarily unavailable, so aliases may not resolve and this search will not be counted.' : 'Some public listings could not be searched. Try again before relying on these results.')
      setLoading(false)
    })
    return () => { active = false }
  }, [effectiveQuery, query, suggestionsAvailable, suggestionsReady, retry])

  useEffect(() => {
    if (query.length < 2) { setGeographicItems([]); setGeographicLoading(false); return undefined }
    const controller = new AbortController()
    setGeographicLoading(true)
    requestJson(`/api/public/geography/search?q=${encodeURIComponent(effectiveQuery)}&limit=12`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setGeographicItems(result.items || []) })
      .catch(() => { if (!controller.signal.aborted) setGeographicItems([]) })
      .finally(() => { if (!controller.signal.aborted) setGeographicLoading(false) })
    return () => controller.abort()
  }, [effectiveQuery, query, retry])

  const pages = useMemo(() => publicRoutes
    .filter(route => route.path !== '/search')
    .map(route => ({
      title: route.title,
      href: route.path,
      category: route.folder === 'info' ? 'Information' : route.folder === 'services' ? 'Services' : route.folder === 'data' ? 'Open Data' : route.folder[0]?.toUpperCase() + route.folder.slice(1),
      searchable: `${route.title} ${route.path.replaceAll('/', ' ')} ${pageKeywords[route.path] || route.folder}`,
    }))
    .filter(page => matchesAny([...new Set([effectiveQuery, ...(aiAssist?.expandedQueries || [])])].slice(0, 6), page.searchable)), [aiAssist, effectiveQuery])
  const matchQueries = [...new Set([effectiveQuery, ...(aiAssist?.expandedQueries || [])])].slice(0, 6)
  const serviceNames = new Set(PUBLIC_SERVICE_REGISTRY.map(item => item.name.normalize('NFKD').toLocaleLowerCase()))
  const registryServiceItems = PUBLIC_SERVICE_REGISTRY.filter(item => matchesAny(matchQueries, `${item.name} ${item.description} ${item.categoryLabel}`)).map(item => ({ ...item, id: `core:${item.id}`, short_description: item.description }))
  const dynamicServiceItems = (data?.services || []).filter(item => !serviceNames.has(String(item.name || '').normalize('NFKD').toLocaleLowerCase()) && matchesAny(matchQueries, `${item.name} ${item.short_description || ''} ${item.department_name || ''}`))
  const serviceItems = [...registryServiceItems, ...dynamicServiceItems]
  const officeItems = (data?.offices || []).filter(item => matchesAny(matchQueries, `${item.name} ${item.shortDescription || ''} ${item.slug || ''}`))
  const barangayItems = (data?.barangays || []).filter(item => matchesAny(matchQueries, `${item.name} ${item.description || ''} ${item.slug || ''} ${item.captain || ''}`))
  const newsItems = (data?.news || []).filter(item => matchesAny(matchQueries, `${item.title} ${item.excerpt || ''} ${item.content || ''}`))
  const eventItems = (data?.events || []).filter(item => matchesAny(matchQueries, `${item.title} ${item.excerpt || ''} ${item.content || ''}`))
  const datasetItems = (data?.datasets || []).filter(item => matchesAny(matchQueries, `${label(item)} ${item.description || ''} ${item.topic || ''} ${item.coverage || ''}`))
  const geographyResults = geographicItems.filter(item => matchesAny(matchQueries, `${item.name} ${item.official_code || ''} ${item.correspondence_code || ''} ${item.entity_type || ''}`))
  const resultCount = pages.length + serviceItems.length + officeItems.length + barangayItems.length
    + Math.max(newsItems.length, data?.newsTotal || 0) + Math.max(eventItems.length, data?.eventsTotal || 0)
    + Math.max(datasetItems.length, data?.datasetTotal || 0) + geographyResults.length

  const indexedResults = (items, keyOf) => items.slice(0, 30).map(item => ({ item, resultId: String(keyOf(item) || '') }))
  const serviceResults = indexedResults(serviceItems, item => item.id || item.slug)
  const officeResults = indexedResults(officeItems, item => item.id || item.slug)
  const barangayResults = indexedResults(barangayItems, item => item.id || item.slug)
  const newsResults = indexedResults(newsItems, item => item.id || item.slug)
  const eventResults = indexedResults(eventItems, item => item.id || item.slug)
  const datasetResults = indexedResults(datasetItems, item => item.id || item.dataset_id || item.code)
  const geographyCards = indexedResults(geographyResults, item => item.id || item.official_code)
  const submitSearch = event => {
    event.preventDefault()
    const value = draft.trim().replace(/\s+/g, ' ')
    if (!value) return
    navigate(searchResultsPath(canonicalSearchQuery(value, suggestions)))
  }
  const searchSuggested = value => {
    navigate(searchResultsPath(canonicalSearchQuery(value, suggestions)))
  }
  const followSuggestedSearch = (event, value) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    searchSuggested(value)
  }

  const destinations = [
    { title: 'Services & offices', href: '/services/directory' },
    { title: 'Barangays', href: '/barangays' },
    { title: 'News & Updates', href: '/news' },
    { title: 'Events & Meetings', href: '/events' },
    { title: 'Open Data', href: '/data/datasets' },
  ]
  const searchPending = loading || geographicLoading || !suggestionsReady || data?.query !== query || data?.effectiveQuery !== effectiveQuery
  const showNoResults = !searchPending && data?.sourceSucceeded && resultCount === 0

  return <main className="service-directory-page site-search-page">
    <div className="page-header"><div className="container page-header-inner"><div><h1 className="page-title">Search the website</h1><p className="page-subtitle">Find public pages, municipal services, barangays, news, events, and open data.</p></div></div></div>
    <section className="service-directory-content section"><div className="container">
      <form className={`service-directory-toolbar site-search-toolbar${query ? ' has-query' : ''}`} role="search" onSubmit={submitSearch}>
        <SearchInput id="site-search-query" name="query" label="Search all public pages and content" className="site-search-bar" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} value={draft} onChange={event => setDraft(event.target.value)} onClear={() => navigate('/search')} placeholder="Try barangay, business permit, news, or tourism" submitLabel="Search" />
      </form>
      <hr className="site-search-divider" aria-hidden="true" />
      {!query ? <div className="service-directory-empty"><h2>What are you looking for?</h2><p>Search page names, services, permits, offices, barangay profiles, news, events, and public datasets.</p></div> : <>
        <p className="service-directory-result-count" role="status">{searchPending ? 'Searching public pages and listings…' : `${resultCount} ${resultCount === 1 ? 'result' : 'results'} for “${query}”`}</p>
        {aiAssist && <p className="site-search-method" role="status">{aiAssist.mode === 'semantic' ? 'Semantic search used approved municipal sources.' : 'Search phrases expanded to include related terms.'}</p>}
        {aiAssist?.answerSummary && <section className="site-search-ai-summary" aria-labelledby="site-search-ai-title"><h2 id="site-search-ai-title"><Sparkles size={17} aria-hidden="true"/> AI search summary</h2><p>{aiAssist.answerSummary}</p><small>Summary based on approved municipal sources. Verify details in the linked source pages.</small><nav aria-label="Sources for AI search summary">{aiAssist.citations.map((source, index) => <a key={`${source.url}-${index}`} href={source.url} target={source.url.startsWith('http') ? '_blank' : undefined} rel={source.url.startsWith('http') ? 'noreferrer' : undefined}>[{index + 1}] {source.title}</a>)}</nav></section>}
        {!!aiAssist?.suggestions?.length && <nav className="site-search-ai-suggestions" aria-label="Related search suggestions"><span>Related searches:</span>{aiAssist.suggestions.map(term => <Link to={searchResultsPath(term)} key={term} onClick={event => followSuggestedSearch(event, term)}>{term}</Link>)}</nav>}
        {searchError && <p className="search-results-warning" role="status">{searchError} <button type="button" onClick={() => { setSuggestionsReady(false); setRetry(value => value + 1) }}>Retry search</button></p>}
        {pages.length > 0 && <section aria-labelledby="site-search-pages"><h2 id="site-search-pages">Website pages</h2><div className="service-directory-grid">{pages.map(page => <article className="service-directory-card" key={page.href}><p className="service-directory-label">{page.category}</p><h2>{page.title}</h2><p>Open this public section of the Getafe website.</p><Link to={page.href} className="service-directory-link">View page <ArrowRight size={16} aria-hidden="true"/></Link></article>)}</div></section>}
        {serviceItems.length > 0 && <ResultSection title="Services" items={serviceResults} render={({ item, resultId }) => <ResultCard key={resultId} category="Municipal service" title={item.name} description={item.short_description || item.department_name || 'Municipal service information.'} href={item.href || `/services/e-services/${encodeURIComponent(item.slug)}`} action="View service information"/>}/>}
        {officeItems.length > 0 && <ResultSection title="Offices" items={officeResults} render={({ item, resultId }) => <ResultCard key={resultId} category="Municipal office" title={item.name} description={item.shortDescription || 'Office information and contact details.'} href={`/departments/${encodeURIComponent(item.slug)}`} action="View office"/>}/>}
        {barangayItems.length > 0 && <ResultSection title="Barangays" items={barangayResults} render={({ item, resultId }) => <ResultCard key={resultId} category="Barangay profile" title={item.name} description={item.description || item.more_information || 'Barangay information and local services.'} href={`/barangays/${encodeURIComponent(item.slug || item.id)}`} action="View barangay"/>}/>}
        {geographyCards.length > 0 && <ResultSection title="Municipal geography" items={geographyCards} render={({ item, resultId }) => <ResultCard key={resultId} category={item.entity_type === 'barangay' ? `Barangay · PSGC ${item.official_code || 'code unavailable'}` : item.entity_type || 'Geographic record'} title={item.name} description={item.parent_name ? `Part of ${item.parent_name}` : item.official_code ? `Official PSGC code ${item.official_code}` : 'Published municipal geographic record.'} href={item.entity_type === 'barangay' ? `/barangays/${encodeURIComponent(item.slug || item.name.toLowerCase().replace(/\s+/g, '-'))}` : '/data/municipal-data'} action="View municipal data"/>}/>}
        {newsItems.length > 0 && <ResultSection title="News & Updates" items={newsResults} render={({ item, resultId }) => <ResultCard key={resultId} category="News & Updates" title={item.title} description={item.excerpt || ''} href={`/news/${encodeURIComponent(item.slug)}`} action="Read update"/>}/>}
        {eventItems.length > 0 && <ResultSection title="Events & Meetings" items={eventResults} render={({ item, resultId }) => <ResultCard key={resultId} category="Event or meeting" title={item.title} description={item.excerpt || ''} href={`/events/${encodeURIComponent(item.slug)}`} action="View event"/>}/>}
        {datasetItems.length > 0 && <ResultSection title="Open Data" items={datasetResults} render={({ item, resultId }) => <ResultCard key={resultId || label(item)} category="Public dataset" title={label(item)} description={item.description || item.topic || ''} href={resultId ? `/data/datasets/${encodeURIComponent(resultId)}` : '/data/datasets'} action="View dataset"/>}/>}
        {showNoResults && (
          <section className="service-directory-empty search-empty-results" aria-labelledby="site-search-empty-title">
            <h2 id="site-search-empty-title">No results found</h2>
            <p>Check your spelling, try fewer words, or browse a section below.</p>
            <nav aria-label="Suggested public destinations">
              {destinations.map(({ href, title }) => (
                <Link className="service-directory-link" key={href} to={href}>
                  {title} <ArrowRight size={16} aria-hidden="true" />
                </Link>
              ))}
            </nav>
          </section>
        )}
      </>}
    </div></section>
  </main>
}

function ResultSection({ title, items, render }) {
  return <section className="service-directory-offices" aria-label={title}><h2>{title}</h2><div className="service-directory-grid">{items.slice(0, 30).map(render)}</div></section>
}

function ResultCard({ category, title, description, href, action }) {
  return <article className="service-directory-card"><p className="service-directory-label">{category}</p><h2>{title}</h2><p>{description}</p><Link to={href} className="service-directory-link">{action} <ArrowRight size={16} aria-hidden="true"/></Link></article>
}
