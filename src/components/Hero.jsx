import { useDataRevision } from '../hooks/usePublicResource'
import { ArrowRight, Info, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { publicApi } from '../services/apiClient'
import { canonicalSearchQuery, searchResultsPath } from '../services/siteSearch'
import { usePublicConfig } from '../context/PublicConfig'
import HeroPhotos from './HeroPhotos'
import SeasonalShow from './seasonal/SeasonalShow'
import SeasonalTitle from './seasonal/SeasonalTitle'
import { HeroGreeting, HeroNextEvent } from './HeroNow'

export default function Hero() {
  const dataRevision = useDataRevision()
  const settings = usePublicConfig()
  const navigate = useNavigate()
  const [searchSuggestions, setSearchSuggestions] = useState({ pinned: [], terms: [] })
  const [suggestionsLoaded, setSuggestionsLoaded] = useState(false)

  useEffect(() => {
    let active = true
    publicApi('/search/suggestions', { persist: false })
      .then(value => {
        const pinned = Array.isArray(value?.pinned) ? value.pinned : []
        if (active) setSearchSuggestions({ pinned, terms: Array.isArray(value?.terms) ? value.terms : [] })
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
    navigate(searchResultsPath(canonicalSearchQuery(query, searchSuggestions)))
  }

  const quickLinks = searchSuggestions.pinned.slice(0, 3)

  return (
    <>
      <section className={settings['homepage.heroMotion'] === false ? 'hero' : 'hero has-shoreline'} aria-labelledby="home-hero-title">
        <HeroPhotos />
        <SeasonalShow placement="home-page" />
        <div className="container hero-grid">
          <div className="hero-copy">
            {settings['homepage.showGreeting'] !== false && <HeroGreeting />}
            <h1 id="home-hero-title"><SeasonalTitle placement="home-hero" text={settings['homepage.heroTitle'] || 'Welcome to Getafe'} /></h1>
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
                      >
                        {topic.label}
                      </Link>
                      {index < quickLinks.length - 1 && <span aria-hidden="true">·</span>}
                    </div>
                  ))}
                </nav>
              )}
            </div>
            <div className="hero-cta-row">
              <Link className="hero-cta hero-cta-primary" to="/services/directory">Browse services <ArrowRight size={17} aria-hidden="true" /></Link>
              <Link className="hero-cta hero-cta-secondary" to="/contact"><Info size={17} aria-hidden="true" /> Report a Concern</Link>
            </div>
          </div>
          {/* Waits for the settings, so a card that staff turned off never flashes in and moves the page. */}
          {settings.ready && settings['homepage.showNextEvent'] !== false && <HeroNextEvent />}
        </div>
      </section>
    </>
  )
}
