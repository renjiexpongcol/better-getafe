import { useEffect } from 'react'
import { usePublicConfig } from '../context/PublicConfig'
import { ORGANIZATION_NAME, SITE_NAME, articlePath } from '../seo/siteMetadata'

const plainText = html => String(html || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
const isoDate = value => {
  if (!value) return undefined
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

// Detail pages are rendered from API data the server document cannot know, so
// their title, description, and Article/Event schema are set once the article
// loads. Everything here comes from the stored record - nothing is invented.
export default function ArticleSeo({ article, resourceType = 'article' }) {
  const settings = usePublicConfig()

  useEffect(() => {
    if (!article?.title) return undefined
    let origin = window.location.origin
    try {
      const configured = new URL(settings['general.url'])
      if (['https:', 'http:'].includes(configured.protocol) && !configured.username && !configured.password) origin = configured.origin
    } catch { /* Use the current public origin. */ }

    const canonicalHref = origin + (article.slug ? articlePath(article) : window.location.pathname)
    const brand = settings['general.name'] || 'Getafe'
    const title = `${article.title} | ${brand}, Bohol`
    const description = (article.excerpt && plainText(article.excerpt)) || plainText(article.content).slice(0, 300) || `Published by the ${ORGANIZATION_NAME}.`
    const image = article.featured_image ? new URL(article.featured_image, origin).href : `${origin}/assets/Getafe_Bohol_1.jpg`
    const published = isoDate(article.published_at)
    const modified = isoDate(article.updated_at) || published

    const created = []
    const setMeta = (attribute, key, value) => {
      let element = document.head.querySelector(`meta[${attribute}="${key}"]`)
      if (!element) { element = document.createElement('meta'); element.setAttribute(attribute, key); document.head.appendChild(element); created.push(element) }
      element.content = value
      element.dataset.seo = 'true'
    }

    const previousTitle = document.title
    document.title = title
    setMeta('name', 'description', description)
    setMeta('property', 'og:title', title)
    setMeta('property', 'og:description', description)
    setMeta('property', 'og:url', canonicalHref)
    setMeta('property', 'og:image', image)
    setMeta('property', 'og:site_name', SITE_NAME)
    setMeta('property', 'og:type', resourceType === 'event' ? 'article' : 'article')
    setMeta('name', 'twitter:card', 'summary_large_image')
    setMeta('name', 'twitter:title', title)
    setMeta('name', 'twitter:description', description)
    setMeta('name', 'twitter:image', image)

    let canonical = document.head.querySelector('link[rel="canonical"]')
    if (!canonical) { canonical = document.createElement('link'); canonical.rel = 'canonical'; document.head.appendChild(canonical) }
    canonical.href = canonicalHref

    const organizationRef = { '@id': `${origin}/#organization` }
    const isEvent = resourceType === 'event'
    // An event without a stored date is described as an article, never dated by its publication.
    const startDate = isEvent && ['event', 'meeting'].includes(article.content_type) ? isoDate(article.event_start_at) : undefined
    const node = startDate
      ? {
        '@type': 'Event',
        '@id': `${canonicalHref}#event`,
        name: article.title,
        description,
        image,
        url: canonicalHref,
        eventStatus: `https://schema.org/Event${article.cancelled ? 'Cancelled' : 'Scheduled'}`,
        eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
        organizer: organizationRef,
        // Only publish a location when the record actually carries one.
        ...(article.location ? { location: { '@type': 'Place', name: article.location, address: { '@type': 'PostalAddress', addressLocality: 'Getafe', addressRegion: 'Bohol', addressCountry: 'PH' } } } : {}),
        startDate,
        ...(isoDate(article.event_end_at) ? { endDate: isoDate(article.event_end_at) } : {}),
      }
      : {
        '@type': article.content_type === 'resolution' ? 'Article' : 'NewsArticle',
        '@id': `${canonicalHref}#article`,
        headline: article.title.slice(0, 110),
        description,
        image,
        url: canonicalHref,
        ...(published ? { datePublished: published } : {}),
        ...(modified ? { dateModified: modified } : {}),
        author: article.author?.name ? { '@type': 'Person', name: article.author.name } : organizationRef,
        publisher: organizationRef,
        isPartOf: { '@id': `${origin}/#website` },
        mainEntityOfPage: { '@type': 'WebPage', '@id': `${canonicalHref}#webpage` },
        inLanguage: settings['general.locale'] || 'en-PH',
      }

    const breadcrumb = {
      '@type': 'BreadcrumbList',
      '@id': `${canonicalHref}#breadcrumb`,
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: SITE_NAME, item: `${origin}/` },
        { '@type': 'ListItem', position: 2, name: isEvent ? 'Events' : article.content_type === 'resolution' ? 'Resolutions' : 'News', item: `${origin}/${isEvent ? 'events' : article.content_type === 'resolution' ? 'resolutions' : 'news'}` },
        { '@type': 'ListItem', position: 3, name: article.title, item: canonicalHref },
      ],
    }

    const script = document.createElement('script')
    script.type = 'application/ld+json'
    script.dataset.seoDetail = 'true'
    script.textContent = JSON.stringify({ '@context': 'https://schema.org', '@graph': [node, breadcrumb] }).replaceAll('<', '\\u003c')
    document.head.appendChild(script)

    return () => {
      script.remove()
      created.forEach(element => element.remove())
      document.title = previousTitle
    }
  }, [article, resourceType, settings])

  return null
}
