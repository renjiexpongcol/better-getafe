// Shared site identity for the SPA. The server renders the same values into
// the delivered HTML from server/src/services/homepageMetadata.js; both are
// kept in step by scripts/test-seo-metadata.mjs.
export const SITE_NAME = 'Better Getafe'
export const ORGANIZATION_NAME = 'Municipality of Getafe, Bohol'

export const ROUTE_SEO = Object.freeze({
  '/': { title: `${SITE_NAME} | Municipality of Getafe, Bohol, Philippines`, description: 'Explore the Municipality of Getafe, Bohol through Better Getafe, your digital municipal information portal for public services, government announcements, local news, events, municipal offices, and community information.' },
  '/info/about': { title: 'About Getafe, Bohol', description: 'Learn about the Municipality of Getafe, Bohol - its people, geography, barangays, and the local government serving the community.' },
  '/info/history': { title: 'History of Getafe', description: 'The history of Getafe, Bohol, from its founding to the present-day municipality and its cultural heritage.' },
  '/officials': { title: 'Municipal Officials', description: 'Directory of elected officials of the Municipality of Getafe, Bohol, including the Mayor, Vice Mayor, and Sangguniang Bayan members.' },
  '/departments': { title: 'Departments & Offices', description: 'Municipal departments and offices of Getafe, Bohol, with the services each office provides to residents.' },
  '/barangays': { title: 'Barangays of Getafe', description: 'Directory of the barangays of Getafe, Bohol, with barangay officials, profiles, and community information.' },
  '/services': { title: 'Public Services', description: 'Municipal services of Getafe, Bohol - requirements, procedures, and the offices that handle each request.' },
  '/services/directory': { title: 'Service Directory', description: 'Browse the complete directory of public services offered by the Municipality of Getafe, Bohol.' },
  '/services/certificates': { title: 'Certificates & IDs', description: 'Civil registry documents and identification services in Getafe, Bohol, with requirements and procedures.' },
  '/services/hotlines': { title: 'Emergency Hotlines', description: 'Emergency contact numbers for Getafe, Bohol - police, fire, medical, rescue, and disaster response.' },
  '/emergency-hotlines': { title: 'Emergency Hotline Directory', description: 'Published emergency hotline numbers for police, fire, ambulance, rescue, and disaster response in Getafe, Bohol.' },
  '/services/business-trade': { title: 'Business & Trade Services', description: 'Business registration, permits, and trade services for enterprises operating in Getafe, Bohol.' },
  '/services/education': { title: 'Education & Scholarships', description: 'Education programs, scholarships, and student assistance offered in Getafe, Bohol.' },
  '/services/health': { title: 'Health Services', description: 'Healthcare services, medical assistance, and public health programs in Getafe, Bohol.' },
  '/news': { title: 'News & Announcements', description: 'Official news, public advisories, and government announcements from the Municipality of Getafe, Bohol.' },
  '/events': { title: 'Events & Meetings', description: 'Upcoming municipal events, public meetings, and community activities in Getafe, Bohol.' },
  '/discover': { title: 'Discover Getafe', description: 'Discover the islands, mangrove forests, beaches, and destinations of Getafe, Bohol, Philippines.' },
  '/weather': { title: 'Weather Updates', description: 'Current weather conditions, forecasts, and storm advisories for Getafe, Bohol, Philippines.' },
  '/contact': { title: 'Contact the Municipality', description: 'Contact information for the Municipality of Getafe, Bohol - municipal offices, hours, and how to reach local government staff.' },
  '/resolutions': { title: 'Sangguniang Bayan Resolutions', description: 'Resolutions and ordinances published by the Sangguniang Bayan of Getafe, Bohol.' },
  '/data': { title: 'Open Data & Statistics', description: 'Open municipal data, statistics, and published datasets for Getafe, Bohol.' },
  '/data/barangays': { title: 'Barangay Statistics', description: 'Population and other published statistics for each barangay of Getafe, Bohol.' },
  '/data/datasets': { title: 'Public Datasets', description: 'Search and open public datasets about Getafe, Bohol and the Philippines.' },
  '/data/municipal-data': { title: 'Municipal Data Hub', description: 'Municipal data for Getafe, Bohol, and how residents can contribute information for review.' },
  '/community/civictech': { title: 'CivicTech Community', description: 'Join the volunteers who help build and improve the Better Getafe municipal portal.' },
  '/live': { title: 'Live Streaming', description: 'Watch live broadcasts of municipal sessions, events, and public announcements from Getafe, Bohol.' },
  '/live/schedule': { title: 'Broadcast Schedule', description: 'Upcoming public broadcasts from the Municipality of Getafe, Bohol.' },
  '/live/archives': { title: 'Video Archives', description: 'Published recordings of municipal broadcasts from Getafe, Bohol.' },
  '/services/barangay-clearance': { title: 'Barangay Clearance Guide', description: 'How to get a barangay clearance in Getafe, Bohol.' },
  '/services/tertiary-education-subsidy': { title: 'Tertiary Education Subsidy (TES)', description: 'Guide to the Tertiary Education Subsidy for students in Getafe, Bohol.' },
  '/help': { title: 'Frequently Asked Questions', description: 'Answers to common questions about the Getafe AI Assistant, accounts, online services, and using the Better Getafe municipal portal.' },
  '/accessibility': { title: 'Accessibility', description: 'Accessibility features and assistive options available on the Better Getafe municipal portal.' },
  '/info/sitemap': { title: 'Sitemap', description: 'Complete index of public pages on the Better Getafe municipal portal.' },
  '/legal': { title: 'Legal Information', description: 'Legal notices, privacy policy, and terms of use for the Better Getafe municipal portal.' },
  '/legal/privacy': { title: 'Privacy Policy', description: 'How the Municipality of Getafe handles personal information collected through the Better Getafe portal.' },
  '/legal/terms': { title: 'Terms of Use', description: 'Terms and conditions governing the use of the Better Getafe municipal portal.' },
  '/legal/cookies': { title: 'Cookie Policy', description: 'How the Better Getafe municipal portal uses cookies and local storage.' },
})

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
  if (settings['contact.phone']) organization.telephone = settings['contact.phone']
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
