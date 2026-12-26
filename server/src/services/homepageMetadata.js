const escape = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]))
const json = value => JSON.stringify(value).replaceAll('<', '\\u003c')

// Google derives a site name from the WebSite node, so "Better Getafe" has to
// be the name on a stable @id that every page's structured data points back to.
export const SITE_NAME = 'Better Getafe'
export const ORGANIZATION_NAME = 'Municipality of Getafe, Bohol'
const DEFAULT_IMAGE = '/assets/Getafe_Bohol_1.jpg'
const IMAGE_ALT = 'Getafe, Bohol - Municipality of Getafe'

// The welcome area's still pictures are CSS backgrounds, which a browser only
// finds after the styles and scripts have run. Announcing them in the document
// lets the largest item on the homepage start loading straight away. The files
// and the 760px switch must match .hero and .hero-motion-still in src/index.css.
const HERO_PRELOADS = [
  { href: '/assets/hero/getafe-shoreline-wide-v1.webp', media: '(min-width: 761px)' },
  { href: '/assets/hero/getafe-shoreline-tall-v1.webp', media: '(max-width: 760px)' },
].map(({ href, media }) => `<link rel="preload" as="image" type="image/webp" href="${href}" media="${media}" fetchpriority="high" data-seo>`)

// Titles and descriptions are unique per route: duplicates across pages make
// Google pick its own snippet and suppress the branded site name.
const HOME_TITLE = `${SITE_NAME} | Municipality of Getafe, Bohol, Philippines`
const HOME_DESCRIPTION = 'Explore the Municipality of Getafe, Bohol through Better Getafe, your digital municipal information portal for public services, government announcements, local news, events, municipal offices, and community information.'

export const ROUTE_METADATA = Object.freeze({
  '/': { title: HOME_TITLE, description: HOME_DESCRIPTION },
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

// Public detail routes render their own metadata once the record loads, so
// they are indexable even though they have no entry in ROUTE_METADATA. Any
// path matching neither list is unknown and must not invite indexing.
const DYNAMIC_ROUTES = [
  /^\/news\/[^/]+$/, /^\/events\/[^/]+$/, /^\/resolutions\/[^/]+$/,
  /^\/discover\/[^/]+$/, /^\/departments\/[^/]+$/, /^\/officials\/[^/]+$/,
  /^\/tourism\/[^/]+$/, /^\/barangays\/[^/]+(?:\/officials?(?:\/[^/]+)?)?$/,
  /^\/services\/(?:offices|e-services|barangay)\/[^/]+$/,
  /^\/data\/(?:datasets|barangays)\/[^/]+$/, /^\/live\/[^/]+$/,
]

export function isKnownRoute(pathname) {
  return Boolean(ROUTE_METADATA[pathname]) || DYNAMIC_ROUTES.some(pattern => pattern.test(pathname))
}

function resolveOrigin(siteUrl) {
  const url = new URL(siteUrl)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid public site URL')
  return url.origin
}

// A single Organization + WebSite graph with stable @id values. Every page's
// WebPage node references these instead of repeating a competing declaration.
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
    image: `${origin}${DEFAULT_IMAGE}`,
    areaServed: { '@type': 'AdministrativeArea', name: 'Getafe, Bohol, Philippines' },
    address: { '@type': 'PostalAddress', addressLocality: 'Getafe', addressRegion: 'Bohol', addressCountry: 'PH' },
  }
  // Only publish contact details the municipality has actually configured.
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

export function metadataForPath(pathname, settings = {}) {
  const entry = ROUTE_METADATA[pathname]
  const brand = settings['general.name'] || 'Getafe'
  if (!entry) return null
  if (pathname === '/') return { title: entry.title, description: entry.description }
  // Suffixing the brand keeps every title unique while naming the site.
  return { title: `${entry.title} | ${brand}, Bohol`, description: entry.description }
}

// Sharing crawlers and Googlebot's initial fetch do not execute the SPA, so the
// metadata for each public route is rendered into the delivered HTML.
export function homepageMetadata(html, siteUrl, settings = {}, pathname = '/', nonce = '') {
  const origin = resolveOrigin(siteUrl)
  // A nonce is only ever generated by the server; reject anything else so a
  // crafted value can never widen the policy.
  const safeNonce = /^[A-Za-z0-9+/=_-]{16,128}$/.test(String(nonce)) ? String(nonce) : ''
  const nonceAttribute = safeNonce ? ` nonce="${safeNonce}"` : ''
  const route = metadataForPath(pathname, settings)
  const isPrivate = /^\/(auth|app|admin)(\/|$)/.test(pathname)
  // An unrecognized path is a 404 the SPA will render as "page not found".
  // Serving it as an indexable, self-canonical page would let any URL become
  // a duplicate of the homepage in the index.
  const unknown = !isPrivate && !isKnownRoute(pathname)
  const noindex = isPrivate || unknown
  const title = route ? route.title : `${SITE_NAME} | ${settings['general.name'] || 'Municipality of Getafe'}, Bohol`
  const description = route ? route.description : ROUTE_METADATA['/'].description
  const canonical = `${origin}${pathname === '/' ? '/' : pathname}`
  const image = `${origin}${DEFAULT_IMAGE}`
  const siteName = SITE_NAME

  const graph = [...siteGraph(origin, settings)]
  if (route && !noindex) {
    graph.push({
      '@type': 'WebPage',
      '@id': `${canonical}#webpage`,
      url: canonical,
      name: title,
      description,
      isPartOf: { '@id': `${origin}/#website` },
      about: { '@id': `${origin}/#organization` },
      inLanguage: settings['general.locale'] || 'en-PH',
      primaryImageOfPage: { '@type': 'ImageObject', url: image },
    })
  }
  const structuredData = { '@context': 'https://schema.org', '@graph': graph }

  const showsShoreline = pathname === '/' && settings['homepage.heroMotion'] !== false
  const tags = [
    ...(showsShoreline ? HERO_PRELOADS : []),
    `<title data-seo>${escape(title)}</title>`,
    `<meta name="description" content="${escape(description)}" data-seo>`,
    // A page that is not indexable must not claim a canonical URL.
    noindex ? '' : `<link rel="canonical" href="${escape(canonical)}" data-seo>`,
    `<meta name="robots" content="${noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'}" data-seo>`,
    `<meta property="og:site_name" content="${escape(siteName)}" data-seo>`,
    `<meta property="og:title" content="${escape(title)}" data-seo>`,
    `<meta property="og:description" content="${escape(description)}" data-seo>`,
    `<meta property="og:type" content="website" data-seo>`,
    noindex ? '' : `<meta property="og:url" content="${escape(canonical)}" data-seo>`,
    `<meta property="og:locale" content="${escape((settings['general.locale'] || 'en-PH').replace('-', '_'))}" data-seo>`,
    `<meta property="og:image" content="${escape(image)}" data-seo>`,
    `<meta property="og:image:alt" content="${escape(IMAGE_ALT)}" data-seo>`,
    `<meta name="twitter:card" content="summary_large_image" data-seo>`,
    `<meta name="twitter:title" content="${escape(title)}" data-seo>`,
    `<meta name="twitter:description" content="${escape(description)}" data-seo>`,
    `<meta name="twitter:image" content="${escape(image)}" data-seo>`,
    `<meta name="twitter:image:alt" content="${escape(IMAGE_ALT)}" data-seo>`,
    `<script type="application/ld+json"${nonceAttribute} data-seo>${json(structuredData)}</script>`,
  ].filter(Boolean).join('\n')

  // Replace the build-time placeholders so no stale canonical or duplicate
  // title survives alongside the rendered values.
  return html
    // Authorize the document's own inline bootstrap scripts. Without this the
    // policy blocks them and the settings they apply never take effect.
    .replace(/<script(?![^>]*\bsrc=)(?![^>]*\bnonce=)([^>]*)>/gi, safeNonce ? `<script nonce="${safeNonce}"$1>` : '<script$1>')
    // The build already rendered homepage values into the static document.
    .replace(/<(title|script)\b[^>]*\sdata-seo>[\s\S]*?<\/\1>\n?|<(?:meta|link)\b[^>]*\sdata-seo>\n?/gi, '')
    // The build draws the homepage's welcome picture into the document.
    .replace(/<!--first-paint-->[\s\S]*?<!--\/first-paint-->/, block => showsShoreline ? block : '')
    // The build gives the homepage a short stylesheet. Other pages need all of it.
    .replace(/<link\b[^>]*\sdata-full-style="([^"]+)"[^>]*>/g, (tag, full) => pathname === '/' ? tag : tag.replace(/\shref="[^"]*"/, ` href="${full}"`).replace(/\sdata-full-style="[^"]*"/, ''))
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta\s+name="description"[\s\S]*?>/i, '')
    .replace(/<link\s+rel="canonical"[^>]*>/i, '')
    .replace(/<meta\s+(?:property|name)="(?:og|twitter):[^"]*"[^>]*>/gi, '')
    .replace('</head>', `${tags}\n</head>`)
}
