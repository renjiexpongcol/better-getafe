import { useDataRevision } from '../hooks/usePublicResource'
import { ArrowRight, Info, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { publicApi } from '../services/apiClient'
import { makeSearchSubmission, searchResultsPath } from '../services/siteSearch'
import { usePublicConfig } from '../context/PublicConfig'
import HeroPhotos from './HeroPhotos'
import { HeroGreeting, HeroNextEvent } from './HeroNow'
import { navigationDestinationId, trackPublicAction } from '../services/websiteAnalytics'

export default function Hero() {
  const dataRevision = useDataRevision()
  const settings = usePublicConfig()
  const navigate = useNavigate()
  const [searchSuggestions, setSearchSuggestions] = useState({ pinned: [], popular: [], terms: [] })
  const [suggestionsLoaded, setSuggestionsLoaded] = useState(false)

  useEffect(() => {
    let active = true
    publicApi('/search/suggestions', { persist: false })
      .then(value => {
        const pinned = Array.isArray(value?.pinned) ? value.pinned : []
        const pinnedIds = new Set(pinned.map(topic => topic.id))
        const popular = (Array.isArray(value?.popular) ? value.popular : []).filter(topic => !pinnedIds.has(topic.id)).slice(0, 5)
        if (active) setSearchSuggestions({ pinned, popular, terms: Array.isArray(value?.terms) ? value.terms : [] })
      })
      .catch(() => {})
      .finally(() => { if (active) setSuggestionsLoaded(true) })
    return () => { active = false }
  }, [dataRevision])

  const searchWebsite = (event) => {
    event.preventDefault()
    const input = event.currentTarget.elements.query
    const query = input.value.trim()
    if (!query) { input.focus(); return }
    const search = makeSearchSubmission(query, searchSuggestions, 'typed')
    navigate(searchResultsPath(search.query), { state: { searchSubmission: search.submission } })
  }

  const searchTopic = topic => {
    const search = makeSearchSubmission(topic.canonicalQuery, searchSuggestions, 'chip')
    navigate(searchResultsPath(search.query), { state: { searchSubmission: { ...search.submission, topicId: topic.id } } })
  }

  const quickLinks = searchSuggestions.pinned.slice(0, 3)

  return (
    <>
      <section className={settings['homepage.heroMotion'] === false ? 'hero' : 'hero has-shoreline'} aria-labelledby="home-hero-title">
        <HeroPhotos />
        <div className="container hero-grid">
          <div className="hero-copy">
            {settings['homepage.showGreeting'] !== false && <HeroGreeting />}
            <h1 id="home-hero-title">{settings['homepage.heroTitle'] || 'Welcome to Getafe'}</h1>
            <p className="hero-text hero-subtitle">{settings['homepage.heroSubtitle'] ?? 'Find municipal services, permits, and offices.'}</p>
            <div className="hero-service-finder">
              <form className="service-finder-search" aria-label="Search the Getafe website" onSubmit={searchWebsite}>
                <Search size={20} aria-hidden="true" />
                <label className="sr-only" htmlFor="hero-service-search">Search pages, services, news, and offices</label>
                <input id="hero-service-search" name="query" type="search" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} placeholder="Search pages, services, news, and offices" />
                <button type="submit">Search <ArrowRight size={16} aria-hidden="true" /></button>
              </form>
              {/* Holds the row's place so the buttons below do not jump. */}
              {!suggestionsLoaded && <div className="service-finder-popular service-finder-quick-links is-loading" aria-hidden="true" />}
              {quickLinks.length > 0 && (
                <nav className="service-finder-popular service-finder-quick-links" aria-label="Quick links">
                  <span>Quick links:</span>
                  {quickLinks.map((topic, index) => (
                    <div className="service-finder-quick-link" key={topic.id}>
                      <Link
                        to={searchResultsPath(topic.canonicalQuery)}
                        data-analytics-placement="home.quick-links"
                        data-analytics-destination={`topic:${topic.id}`}
                        data-analytics-position={index + 1}
                        onClick={event => {
                          if (event.button !== 0 || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return
                          event.preventDefault()
                          searchTopic(topic)
                        }}
                      >
                        {topic.label}
                      </Link>
                      {index < quickLinks.length - 1 && <span aria-hidden="true">·</span>}
                    </div>
                  ))}
                </nav>
              )}
              {searchSuggestions.popular.length > 0 && <nav className="service-finder-popular" aria-label="Popular searches"><span>Popular searches:</span>{searchSuggestions.popular.map(topic => <button type="button" className="service-finder-chip" onClick={() => searchTopic(topic)} key={topic.id}>{topic.label}</button>)}</nav>}
            </div>
            <div className="hero-cta-row">
              <Link className="hero-cta hero-cta-primary" to="/services/directory" data-analytics-placement="home.hero-cta" data-analytics-destination={navigationDestinationId('/services/directory')} onClick={() => trackPublicAction('browse_services_click')}>Browse services <ArrowRight size={17} aria-hidden="true" /></Link>
              <Link className="hero-cta hero-cta-secondary" to="/contact" data-analytics-placement="home.hero-cta" data-analytics-destination="/contact" onClick={() => trackPublicAction('report_concern_click')}><Info size={17} aria-hidden="true" /> Report a Concern</Link>
            </div>
          </div>
          {/* Waits for the settings, so a card that staff turned off never flashes in and moves the page. */}
          {settings.ready && settings['homepage.showNextEvent'] !== false && <HeroNextEvent />}
        </div>
      </section>
    </>
  )
}
