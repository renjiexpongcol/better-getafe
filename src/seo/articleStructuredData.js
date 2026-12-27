import { ORGANIZATION_NAME, articlePath } from './siteMetadata.js'

// The server document and the loaded page both describe an article to search
// engines. They share these functions so the two can never disagree.
const iso = value => {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : undefined
}

export function eventPlace(value) {
  const text = String(value || '').replace(/\s+/g, ' ').trim()
  if (!text) return null
  if (/^https?:\/\//i.test(text)) {
    try { return { online: true, url: new URL(text).href } } catch { return null }
  }
  return { online: false, name: text.split(',')[0].trim() || text, address: text.includes(',') ? text : `${text}, Getafe, Bohol` }
}

// 0 means free. An empty or unreadable price means the cost was not stated.
export function eventPrice(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null
  const price = Number(value)
  return Number.isFinite(price) && price >= 0 ? price : null
}

export const eventPriceLabel = value => {
  const price = eventPrice(value)
  if (price === null) return ''
  return price === 0 ? 'Free admission' : `Ticket: ₱${price.toLocaleString('en-PH', { minimumFractionDigits: Number.isInteger(price) ? 0 : 2, maximumFractionDigits: 2 })}`
}

// Google rejects an event without a start date or a place, so such a record is
// described as an article instead. No missing detail is ever made up.
export function articleNode(article, { origin, description, image, organizationName = ORGANIZATION_NAME, language = 'en-PH' }) {
  const url = origin + articlePath(article)
  const organization = { '@type': 'GovernmentOrganization', '@id': `${origin}/#organization`, name: organizationName, url: `${origin}/` }
  const published = iso(article.published_at)
  const start = ['event', 'meeting'].includes(article.content_type) ? iso(article.event_start_at) : undefined
  const place = start ? eventPlace(article.event_location) : null
  if (place) {
    const end = iso(article.event_end_at)
    const performer = String(article.event_performer || '').trim()
    const price = eventPrice(article.event_price)
    return {
      '@type': 'Event', '@id': `${url}#event`, name: article.title, description, image: [image], url, startDate: start,
      ...(end ? { endDate: end } : {}),
      eventStatus: 'https://schema.org/EventScheduled',
      eventAttendanceMode: `https://schema.org/${place.online ? 'Online' : 'Offline'}EventAttendanceMode`,
      location: place.online
        ? { '@type': 'VirtualLocation', url: place.url }
        : { '@type': 'Place', name: place.name, address: place.address },
      organizer: organization,
      ...(performer ? { performer: { '@type': 'PerformingGroup', name: performer } } : {}),
      ...(price === null ? {} : {
        isAccessibleForFree: price === 0,
        offers: { '@type': 'Offer', url, price, priceCurrency: 'PHP', availability: 'https://schema.org/InStock', ...(published ? { validFrom: published } : {}) },
      }),
    }
  }
  return {
    '@type': article.content_type === 'resolution' ? 'Article' : 'NewsArticle', '@id': `${url}#article`,
    headline: String(article.title).slice(0, 110), description, image: [image], url,
    ...(published ? { datePublished: published } : {}),
    ...(iso(article.updated_at) || published ? { dateModified: iso(article.updated_at) || published } : {}),
    author: organization, publisher: organization, mainEntityOfPage: url, inLanguage: language,
  }
}
