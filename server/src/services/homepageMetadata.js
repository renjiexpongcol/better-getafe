import { breadcrumbList, breadcrumbTrail } from '../../../src/seo/siteMetadata.js'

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
const HOME_DESCRIPTION = 'Official information for Getafe, Bohol: municipal services, news, events, emergency hotlines, local officials, all 24 barangays and places to visit.'

export const ROUTE_METADATA = Object.freeze({
  '/': { title: HOME_TITLE, description: HOME_DESCRIPTION },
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
    if (pathname !== '/') graph.push(breadcrumbList(origin, breadcrumbTrail(pathname)))
  }
  const structuredData = { '@context': 'https://schema.org', '@graph': graph }

  // The built homepage does not know this setting, so it must not load the picture.
  const showsShoreline = pathname === '/' && settings['homepage.heroMotion'] === true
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
    // The build draws the homepage's first colours into the document.
    .replace(/<!--first-paint-->[\s\S]*?<!--\/first-paint-->/, block => pathname === '/' ? block : '')
    // The build gives the homepage a short stylesheet. Other pages need all of it.
    .replace(/<link\b[^>]*\sdata-full-style="([^"]+)"[^>]*>/g, (tag, full) => pathname === '/' ? tag : tag.replace(/\shref="[^"]*"/, ` href="${full}"`).replace(/\sdata-full-style="[^"]*"/, ''))
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta\s+name="description"[\s\S]*?>/i, '')
    .replace(/<link\s+rel="canonical"[^>]*>/i, '')
    .replace(/<meta\s+(?:property|name)="(?:og|twitter):[^"]*"[^>]*>/gi, '')
    .replace('</head>', `${tags}\n</head>`)
}
