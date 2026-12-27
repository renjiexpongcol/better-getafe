// Shared site identity for the SPA. The server renders the same values into
// the delivered HTML from server/src/services/homepageMetadata.js; both are
// kept in step by scripts/test-seo-metadata.mjs.
export const SITE_NAME = 'Better Getafe'
export const ORGANIZATION_NAME = 'Municipality of Getafe, Bohol'

export const ROUTE_SEO = Object.freeze({
  '/': { title: `${SITE_NAME} | Municipality of Getafe, Bohol, Philippines`, description: 'Official information for Getafe, Bohol: municipal services, news, events, emergency hotlines, local officials, all 24 barangays and places to visit.' },
  '/info/about': { title: 'About Getafe, Bohol', description: 'Getafe is a coastal town in northern Bohol, Philippines. Read its history, seal and hymn, and see its 24 barangays, map, population and town goals.' },
  '/officials': { title: 'Municipal Officials', description: 'Meet the elected officials of Getafe, Bohol: the Mayor, Vice Mayor and Sangguniang Bayan members, with their positions and profiles.' },
  '/departments': { title: 'Departments & Offices', description: 'Find the right municipal office in Getafe, Bohol. See what each department does, from the Treasury and Assessor to Engineering and Planning.' },
  '/barangays': { title: 'Barangays of Getafe', description: 'Explore the 24 barangays of Getafe, Bohol on an interactive map, and find the profile, officials and location of each community.' },
  '/services': { title: 'Public Services', description: 'Find municipal services in Getafe, Bohol: certificates, health, social welfare, business permits, taxes, education and the office to contact for each.' },
  '/services/directory': { title: 'Service Directory', description: 'Search every municipal service in Getafe, Bohol in one place, from certificates and permits to taxes and social welfare, with the office responsible.' },
  '/services/certificates': { title: 'Certificates & IDs', description: 'Need a certificate or ID in Getafe, Bohol? Find civil registry and identification services and the municipal office to contact.' },
  '/emergency-hotlines': { title: 'Emergency Hotline Directory', description: 'Emergency numbers for Getafe, Bohol. Find published contacts for police, fire, ambulance, rescue and disaster response teams.' },
  '/services/business-trade': { title: 'Business & Trade Services', description: 'Starting or running a business in Getafe, Bohol? Find information on business registration, permits and the municipal office that can help.' },
  '/services/education': { title: 'Education & Scholarships', description: 'Find college courses, scholarship assistance and student guides for learners in Getafe, Bohol, and who to contact for help.' },
  '/services/health': { title: 'Health Services', description: 'Find health services and medical assistance in Getafe, Bohol, and the municipal office to contact for care and public health programs.' },
  '/news': { title: 'News & Announcements', description: 'Read the latest news from Getafe, Bohol: official announcements, public advisories and community updates from the municipal government.' },
  '/events': { title: 'Events & Meetings', description: 'See what is happening in Getafe, Bohol: upcoming municipal events, public meetings, holidays and community activities, with dates and details.' },
  '/discover': { title: 'Discover Getafe', description: 'Plan a visit to Getafe, Bohol. Discover its islands, mangrove forests and coastal communities, including Banacon Island, with photos and guides.' },
  '/weather': { title: 'Weather Updates', description: 'Check the weather in Getafe, Bohol today: current temperature and conditions, the forecast for the coming days, and storm advisories.' },
  '/contact': { title: 'Contact the Municipality', description: 'Contact the Municipality of Getafe, Bohol. Ask a question, report a concern online, or find the address and contact details of the municipal hall.' },
  '/resolutions': { title: 'Sangguniang Bayan Resolutions', description: 'Read and search the resolutions of the Sangguniang Bayan of Getafe, Bohol, with the full text of each published document.' },
  '/data': { title: 'Open Data & Statistics', description: 'Explore open data about Getafe, Bohol: population figures, barangay statistics and public datasets, with the source of each number.' },
  '/data/barangays': { title: 'Barangay Statistics', description: 'Compare the barangays of Getafe, Bohol. See the population and other published statistics for each one, with their sources.' },
  '/data/datasets': { title: 'Public Datasets', description: 'Search public datasets about Getafe, Bohol and the Philippines, and see what each one covers and where the figures come from.' },
  '/data/municipal-data': { title: 'Municipal Data Hub', description: 'See the municipal data collected for Getafe, Bohol, where it comes from, and how residents can send information for review.' },
  '/community/civictech': { title: 'CivicTech Community', description: 'Help build Better Getafe. Join the volunteers who improve the municipal website of Getafe, Bohol through technology and local knowledge.' },
  '/live': { title: 'Live Streaming', description: 'Watch Getafe, Bohol live: municipal sessions, public events and announcements, streamed online as they happen.' },
  '/live/schedule': { title: 'Broadcast Schedule', description: 'See when the next public broadcast from the Municipality of Getafe, Bohol starts, including municipal sessions and local events.' },
  '/live/archives': { title: 'Video Archives', description: 'Missed a broadcast? Watch recordings of municipal sessions, public events and announcements from Getafe, Bohol.' },
  '/services/barangay-clearance': { title: 'Barangay Clearance Guide', description: 'Learn how to get a barangay clearance in Getafe, Bohol, and how to reach the barangay office that issues it.' },
  '/services/tertiary-education-subsidy': { title: 'Tertiary Education Subsidy (TES)', description: 'A guide to the Tertiary Education Subsidy (TES) for students in Getafe, Bohol: who can apply, who is prioritized, and how to apply through your school.' },
  '/help': { title: 'Frequently Asked Questions', description: 'Quick answers about municipal services, online accounts, the Getafe AI Assistant and using the Better Getafe website.' },
  '/accessibility': { title: 'Accessibility', description: 'See how Better Getafe supports every visitor, with options for larger text, higher contrast, underlined links and a more readable font.' },
  '/info/sitemap': { title: 'Sitemap', description: 'Find any page on Better Getafe, the website of the Municipality of Getafe, Bohol, from services and offices to news, barangays and destinations.' },
  '/legal': { title: 'Legal Information', description: 'Read the privacy policy, terms of use and cookie policy of Better Getafe, the website of the Municipality of Getafe, Bohol.' },
  '/legal/privacy': { title: 'Privacy Policy', description: 'Learn what personal information Better Getafe collects, how the Municipality of Getafe uses and protects it, and the choices you have.' },
  '/legal/terms': { title: 'Terms of Use', description: 'Read the terms for using Better Getafe, the website of the Municipality of Getafe, Bohol, including accounts, online services and content.' },
  '/legal/cookies': { title: 'Cookie Policy', description: 'Learn which cookies Better Getafe uses, what each one is for, and how to change your choices at any time.' },
})

export const breadcrumbList = (origin, trail) => ({
  '@type': 'BreadcrumbList',
  itemListElement: trail.map(([name, href], index) => ({ '@type': 'ListItem', position: index + 1, name, item: origin + href })),
})

// Home, then every part of the address that is a page of its own.
export function breadcrumbTrail(pathname) {
  const parts = pathname.split('/').filter(Boolean)
  return [[SITE_NAME, '/'], ...parts.map((_, index) => `/${parts.slice(0, index + 1).join('/')}`)
    .filter(path => ROUTE_SEO[path]).map(path => [ROUTE_SEO[path].title, path])]
}

// Mirrors DYNAMIC_ROUTES in server/src/services/homepageMetadata.js: public
// detail pages render metadata from the loaded record, so they are indexable
// even without a ROUTE_SEO entry. Anything else is an unknown path.
const DYNAMIC_ROUTES = [
  /^\/news\/[^/]+$/, /^\/events\/[^/]+$/, /^\/resolutions\/[^/]+$/,
  /^\/discover\/[^/]+$/, /^\/departments\/[^/]+$/, /^\/officials\/[^/]+$/,
  /^\/tourism\/[^/]+$/, /^\/barangays\/[^/]+(?:\/officials?(?:\/[^/]+)?)?$/,
  /^\/services\/(?:offices|e-services|barangay)\/[^/]+$/,
  /^\/data\/(?:datasets|barangays)\/[^/]+$/, /^\/live\/[^/]+$/,
]

export function isKnownRoute(pathname) {
  return Boolean(ROUTE_SEO[pathname]) || DYNAMIC_ROUTES.some(pattern => pattern.test(pathname))
}

// One address per article: an event opened under /news, or a story opened under
// /events, names the same canonical page so the two never compete in search.
export function articlePath(article) {
  const type = String(article.content_type || '').toLowerCase()
  const section = type === 'resolution' ? 'resolutions'
    : ['event', 'meeting'].includes(type) ? 'events' : 'news'
  return `/${section}/${encodeURIComponent(article.slug)}`
}

// Mirrors the server graph: one Organization and one WebSite on stable @id
// values that every WebPage node references.
export function siteGraph(origin, settings = {}) {
  const organizationId = `${origin}/#organization`
  const socials = [settings['general.facebookUrl']].filter(value => typeof value === 'string' && /^https:\/\//.test(value))
  const organization = {
    '@type': 'GovernmentOrganization',
    '@id': organizationId,
    name: settings['general.company'] || settings['general.name'] || ORGANIZATION_NAME,
    alternateName: SITE_NAME,
    url: `${origin}/`,
    logo: { '@type': 'ImageObject', url: `${origin}/assets/getafe-seal.png` },
    image: `${origin}/assets/Getafe_Bohol_1.jpg`,
    areaServed: { '@type': 'AdministrativeArea', name: 'Getafe, Bohol, Philippines' },
    address: { '@type': 'PostalAddress', addressLocality: 'Getafe', addressRegion: 'Bohol', addressCountry: 'PH' },
  }
  if (settings['contact.address']) organization.address.streetAddress = settings['contact.address']
  // A number of only zeros is the setting's placeholder.
  if (/[1-9]/.test(settings['contact.phone'] || '')) organization.telephone = settings['contact.phone']
  const email = settings['contact.email'] || settings['general.supportEmail']
  if (email) organization.email = email
  if (socials.length) organization.sameAs = socials
  const website = {
    '@type': 'WebSite',
    '@id': `${origin}/#website`,
    name: SITE_NAME,
    alternateName: [ORGANIZATION_NAME, 'Municipality of Getafe'],
    url: `${origin}/`,
    publisher: { '@id': organizationId },
    inLanguage: settings['general.locale'] || 'en-PH',
    potentialAction: { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: `${origin}/search?q={search_term_string}` }, 'query-input': 'required name=search_term_string' },
  }
  return [organization, website]
}
