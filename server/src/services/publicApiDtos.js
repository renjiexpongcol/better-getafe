import { sanitizeRichText } from './sanitizeHtml.js'
import { eventPrice } from '../../../src/seo/articleStructuredData.js'

// New settings require deliberate publication; a category prefix cannot expose
// a future credential or internal configuration field automatically.
export const publicConfigKeys = Object.freeze([
  'contact.email', 'contact.phone', 'contact.address', 'contact.hours', 'contact.categories', 'contact.settlementTypes', 'contact.paymentChannels', 'contact.concernCategories', 'contact.concernServiceId', 'contact.populationSource', 'general.locationLabel', 'legal.privacy', 'legal.terms', 'legal.cookies',
  'general.name', 'general.company', 'general.url', 'general.timezone', 'general.locale',
  'general.currency', 'general.dateFormat', 'general.language', 'general.supportEmail',
  'general.facebookUrl', 'general.facebookEmbedMode', 'general.logo', 'general.favicon',
  'general.communityBannerEnabled', 'general.communityBannerTitle', 'general.communityBannerMessage', 'general.communityBannerUrl',
  'homepage.heroTitle', 'homepage.heroSubtitle', 'homepage.showGreeting', 'homepage.showNextEvent', 'homepage.heroMotion', 'homepage.rotatePhotos', 'homepage.heroPhotos', 'homepage.sections', 'homepage.liveUpdates', 'homepage.animations',
  'features.uploads', 'features.reports', 'features.ai', 'features.publicRegistration',
  'publicData.enabled', 'publicData.disclaimer', 'publicData.featuredDatasets', 'publicData.featuredTopics',
  'authentication.passwordMinLength',
  'security.registrationCaptcha', 'security.contactCaptcha', 'security.recaptchaProvider', 'security.recaptchaVersion', 'security.recaptchaProjectId', 'security.recaptchaSiteKey',
  'notifications.enabled', 'notifications.toastDuration', 'notifications.toastPosition', ])

const text = (value, max = 4000) => typeof value === 'string' ? value.slice(0, max) : ''

function publicGeoBoundary(value) {
  const cleanGeometry = geometry => {
    if (!geometry || !['Polygon', 'MultiPolygon'].includes(geometry.type)) return null
    const positionDepth = geometry.type === 'Polygon' ? 2 : 3
    let positions = 0
    const walk = (node, depth = 0) => {
      if (!Array.isArray(node) || !node.length) return null
      if (depth === positionDepth) {
        if (node.length < 2 || node.length > 3 || !node.every(Number.isFinite) || node[0] < -180 || node[0] > 180 || node[1] < -90 || node[1] > 90) return null
        positions += 1
        return [...node]
      }
      if (depth > positionDepth || (depth === positionDepth - 1 && node.length < 4)) return null
      const output = node.map(child => walk(child, depth + 1))
      if (output.some(child => child === null)) return null
      if (depth === positionDepth - 1) {
        const first = output[0], last = output.at(-1)
        if (first[0] !== last[0] || first[1] !== last[1]) return null
      }
      return output
    }
    const coordinates = walk(geometry.coordinates)
    if (!coordinates || positions > 250000) return null
    return { type: geometry.type, coordinates }
  }
  const cleanFeature = feature => {
    const geometry = cleanGeometry(feature?.geometry)
    if (!geometry) return null
    const properties = feature.properties && typeof feature.properties === 'object' ? feature.properties : {}
    const publicProperties = Object.fromEntries(['name', 'NAME_3', 'barangay', 'psgc', 'psgcCode', 'PSGC', 'level']
      .filter(key => ['string', 'number'].includes(typeof properties[key]) && String(properties[key]).length <= 160)
      .map(key => [key, properties[key]]))
    return { type: 'Feature', properties: publicProperties, geometry }
  }
  let output
  if (value?.type === 'Feature') output = cleanFeature(value)
  else if (value?.type === 'FeatureCollection' && Array.isArray(value.features) && value.features.length <= 100) {
    const features = value.features.map(cleanFeature)
    if (features.some(feature => !feature)) return null
    output = { type: 'FeatureCollection', features }
  } else output = cleanGeometry(value)
  if (!output || JSON.stringify(output).length > 2 * 1024 * 1024) return null
  return output
}

const plainObject = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {}
const boundedText = (value, max = 500) => typeof value === 'string' ? value.slice(0, max) : ''
const safeNumber = value => value === null || value === undefined || value === '' ? null : Number.isFinite(Number(value)) ? Number(value) : null
const publicCoordinates = value => {
  const coordinates = plainObject(value)
  const lat = safeNumber(coordinates.lat), lng = safeNumber(coordinates.lng)
  return lat !== null && lng !== null && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 ? { lat, lng } : null
}

function publicSources(value) {
  return (Array.isArray(value) ? value : []).slice(0, 30).map(source => ({
    label: boundedText(source?.label, 200),
    url: publicUrl(source?.url),
  })).filter(source => source.label || source.url)
}

function publicResearchProfile(value) {
  const source = plainObject(value)
  const profile = {}
  for (const key of ['classification', 'municipalContext', 'coordinateSource', 'psgc']) {
    if (typeof source[key] === 'string') profile[key] = boundedText(source[key], 2000)
  }
  for (const key of ['population2024']) {
    const number = safeNumber(source[key])
    if (number !== null && Number.isSafeInteger(number) && number >= 0) profile[key] = number
  }

  const administrative = plainObject(source.administrative)
  const publicAdministrative = Object.fromEntries(['country', 'region', 'province', 'municipality']
    .filter(key => typeof administrative[key] === 'string')
    .map(key => [key, boundedText(administrative[key], 160)]))
  const barangayCount = safeNumber(administrative.barangayCount)
  if (barangayCount !== null && Number.isSafeInteger(barangayCount) && barangayCount >= 0) publicAdministrative.barangayCount = barangayCount
  if (Object.keys(publicAdministrative).length) profile.administrative = publicAdministrative

  const psgc = plainObject(source.psgcData)
  const publicPsgc = {}
  for (const key of ['psgcCode', 'correspondenceCode', 'sourceVersion']) if (typeof psgc[key] === 'string') publicPsgc[key] = boundedText(psgc[key], 80)
  if (typeof psgc.sourceUrl === 'string') publicPsgc.sourceUrl = publicUrl(psgc.sourceUrl)
  if (Array.isArray(psgc.populationData)) publicPsgc.populationData = psgc.populationData.slice(0, 40).map(row => ({
    year: safeNumber(row?.year), population: safeNumber(row?.population),
  })).filter(row => Number.isInteger(row.year) && row.year >= 1800 && row.year <= 2200 && Number.isSafeInteger(row.population) && row.population >= 0)
  if (Object.keys(publicPsgc).length) profile.psgcData = publicPsgc

  const philAtlas = plainObject(source.philAtlas)
  const publicPhilAtlas = {}
  const philAtlasNumbers = ['population2020', 'householdPopulation2015', 'households2015', 'householdSize2015', 'medianAge2015', 'elevationMeters']
  for (const key of philAtlasNumbers) {
    const number = safeNumber(philAtlas[key])
    if (number !== null && number >= 0) publicPhilAtlas[key] = number
  }
  if (typeof philAtlas.postalCode === 'string') publicPhilAtlas.postalCode = boundedText(philAtlas.postalCode, 16)
  if (typeof philAtlas.demographicsSummary === 'string') publicPhilAtlas.demographicsSummary = boundedText(philAtlas.demographicsSummary, 2000)
  const atlasCoordinates = publicCoordinates(philAtlas.coordinates)
  if (atlasCoordinates) publicPhilAtlas.coordinates = atlasCoordinates
  if (Array.isArray(philAtlas.populationHistory)) publicPhilAtlas.populationHistory = philAtlas.populationHistory.slice(0, 50).map(row => ({
    year: safeNumber(row?.year), population: safeNumber(row?.population), annualGrowthRate: row?.annualGrowthRate === null ? null : safeNumber(row?.annualGrowthRate),
  })).filter(row => Number.isInteger(row.year) && row.year >= 1800 && row.year <= 2200 && Number.isSafeInteger(row.population) && row.population >= 0 && (row.annualGrowthRate === null || Number.isFinite(row.annualGrowthRate)))
  if (Array.isArray(philAtlas.householdHistory)) publicPhilAtlas.householdHistory = philAtlas.householdHistory.slice(0, 50).map(row => ({
    year: safeNumber(row?.year), population: safeNumber(row?.population), households: safeNumber(row?.households), averageHouseholdSize: safeNumber(row?.averageHouseholdSize),
  })).filter(row => Number.isInteger(row.year) && row.year >= 1800 && row.year <= 2200 && Number.isSafeInteger(row.population) && row.population >= 0 && Number.isSafeInteger(row.households) && row.households >= 0 && Number.isFinite(row.averageHouseholdSize) && row.averageHouseholdSize >= 0)
  if (Array.isArray(philAtlas.ageGroups2015)) publicPhilAtlas.ageGroups2015 = philAtlas.ageGroups2015.slice(0, 100).map(row => ({
    age: boundedText(row?.age, 80), population: safeNumber(row?.population), percentage: safeNumber(row?.percentage),
  })).filter(row => row.age && Number.isSafeInteger(row.population) && row.population >= 0 && Number.isFinite(row.percentage) && row.percentage >= 0 && row.percentage <= 100)
  if (Array.isArray(philAtlas.adjacentBarangays)) publicPhilAtlas.adjacentBarangays = philAtlas.adjacentBarangays.slice(0, 50).map(place => ({
    name: boundedText(place?.name, 160), municipality: boundedText(place?.municipality, 160), slug: boundedText(place?.slug, 160),
  })).filter(place => place.name && place.municipality)
  if (Array.isArray(philAtlas.sources)) publicPhilAtlas.sources = publicSources(philAtlas.sources)
  if (Object.keys(publicPhilAtlas).length) profile.philAtlas = publicPhilAtlas

  const geographic = plainObject(source.geographic)
  const publicGeographic = {}
  const coordinates = publicCoordinates(geographic.coordinates)
  if (coordinates) publicGeographic.coordinates = coordinates
  if (typeof geographic.address === 'string') publicGeographic.address = boundedText(geographic.address, 500)
  if (typeof geographic.classification === 'string') publicGeographic.classification = boundedText(geographic.classification, 160)
  if (typeof geographic.source === 'string') publicGeographic.source = boundedText(geographic.source, 200)
  if (typeof geographic.publishedAt === 'string' && Number.isFinite(Date.parse(geographic.publishedAt))) publicGeographic.publishedAt = geographic.publishedAt
  const isPublishedBoundary = geographic.status === 'verified' && geographic.mapVisible !== false
  const boundary = isPublishedBoundary ? publicGeoBoundary(geographic.boundaryGeoJson) : null
  if (boundary) {
    publicGeographic.status = 'verified'
    publicGeographic.boundaryGeoJson = boundary
  }
  if (Object.keys(publicGeographic).length) profile.geographic = publicGeographic

  if (Array.isArray(source.sources)) profile.sources = publicSources(source.sources)
  if (Array.isArray(source.images)) profile.images = source.images.slice(0, 30).map(image => ({
    url: publicUrl(image?.url), alt: boundedText(image?.alt, 255), caption: boundedText(image?.caption, 500),
    sourceLabel: boundedText(image?.sourceLabel || image?.source, 160), sourceUrl: publicUrl(image?.sourceUrl),
  })).filter(image => image.url)
  return profile
}

const publicUrl = value => {
  if (typeof value !== 'string' || !value.trim()) return ''
  const candidate = value.trim()
  if (candidate.startsWith('/') && !candidate.startsWith('//')) return candidate
  try {
    const parsed = new URL(candidate)
    return ['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password ? parsed.href : ''
  } catch {
    return ''
  }
}

const numberOrNull = value => value === null || value === undefined || value === '' ? null : Number.isFinite(Number(value)) ? Number(value) : null

export function toPublicCategory(category) {
  if (!category || typeof category !== 'object') return null
  return {
    id: category.id,
    name: text(category.name, 160),
    slug: text(category.slug, 160),
  }
}

export function toPublicPopularService(service) {
  if (!service || typeof service !== 'object') return null
  const id = text(service.id, 120)
  const label = text(service.label, 160)
  const href = typeof service.href === 'string' ? service.href.trim() : ''
  if (!id || !label || !href.startsWith('/') || href.startsWith('//')) return null
  // Legacy seed points a National ID label at municipal certificates. That
  // destination offers certificates, not national ID issuance.
  return { id, label: id === 'national-id' && href === '/services/certificates' ? 'Certificates & IDs' : label, href }
}

function toPublicGalleryImage(image) {
  if (!image || typeof image !== 'object') return null
  const url = publicUrl(image.url || image.thumbnail_url)
  if (!url) return null
  return {
    url,
    ...(publicUrl(image.thumbnail_url) ? { thumbnail_url: publicUrl(image.thumbnail_url) } : {}),
    alt: text(image.alt, 255),
    caption: text(image.caption, 1000),
    position: Number.isInteger(image.position) ? image.position : 0,
  }
}

export function toPublicNews(article) {
  if (!article || typeof article !== 'object') return null
  const publicationTime = Date.parse(article.published_at || '')
  if (article.status !== 'published' || !Number.isFinite(publicationTime) || publicationTime > Date.now()) return null
  return {
    id: article.id,
    title: text(article.title, 300),
    slug: text(article.slug, 200),
    excerpt: text(article.excerpt, 1000),
    content: sanitizeRichText(article.content),
    featured_image: publicUrl(article.featured_image),
    featured_video: publicUrl(article.featured_video),
    featured_media_type: /^(?:image\/(?:jpeg|png|webp|avif|gif)|video\/(?:mp4|x-m4v|webm|quicktime))$/.test(article.featured_media_type || '') ? article.featured_media_type : null,
    featured_video_type: /^(?:video\/(?:mp4|x-m4v|webm|quicktime))$/.test(article.featured_video_type || '') ? article.featured_video_type : null,
    gallery_images: (Array.isArray(article.gallery_images) ? article.gallery_images : [])
      .map(toPublicGalleryImage)
      .filter(Boolean),
    category: toPublicCategory(article.category),
    content_origin: ['human', 'ai_assisted', 'ai_generated'].includes(article.content_origin) ? article.content_origin : 'human',
    content_type: ['news', 'event', 'meeting', 'resolution'].includes(article.content_type) ? article.content_type : 'news',
    event_start_at: article.event_start_at || null,
    event_end_at: article.event_end_at || null,
    event_location: text(article.event_location, 300),
    event_performer: text(article.event_performer, 300),
    event_price: eventPrice(article.event_price),
    published_at: article.published_at || null,
    updated_at: article.updated_at || null,
    is_important: Boolean(article.is_important),
  }
}

export function toPublicLegacyOfficial(person) {
  if (!person || typeof person !== 'object') return null
  const slug = text(person.official_slug || person.slug, 200)
  return {
    name: text(person.name, 200),
    role: text(person.role || person.position?.name, 200),
    slug,
    biography: sanitizeRichText(person.biography),
    photo: publicUrl(person.photo),
    position_slug: text(person.position_slug || person.position?.slug, 160),
    termStart: person.termStart || null,
    termEnd: person.termEnd || null,
    serviceStart: person.serviceStart || null,
    serviceEnd: person.serviceEnd || null,
    termStatus: ['current', 'previous', 'future', 'unknown'].includes(person.termStatus) ? person.termStatus : 'unknown',
    electionYear: Number.isInteger(person.electionYear) ? person.electionYear : null,
    election: toPublicElection(person.election),
  }
}

function toPublicElection(election) {
  if (!election || typeof election !== 'object') return null
  return {
    year: Number.isInteger(election.year) ? election.year : null,
    type: text(election.type, 100),
    party: text(election.party, 160),
    votes: Number.isInteger(election.votes) ? election.votes : null,
    vote_link: publicUrl(election.vote_link),
    result: election.result === 'winner' ? 'winner' : null,
  }
}

export function toPublicOfficials(content) {
  if (!content || typeof content !== 'object') return {}
  const groups = ['mayor', 'viceMayor', 'abcPresident', 'sbMembers', 'punongBarangays', 'deptHeads']
  const result = {}
  for (const group of groups) {
    if (Array.isArray(content[group])) result[group] = content[group].map(toPublicLegacyOfficial).filter(Boolean)
    else if (content[group]) result[group] = toPublicLegacyOfficial(content[group])
  }
  if (content.directory && typeof content.directory === 'object') result.directory = toPublicOfficialsDirectory(content.directory)
  return result
}

function publicOfficialKey(official) {
  return [official.slug, official.position?.slug, official.term?.start, official.term?.end]
    .filter(Boolean)
    .join(':')
    .slice(0, 500)
}

function toPublicDirectoryOfficial(official) {
  if (!official || typeof official !== 'object') return null
  const positionSlug = text(official.position?.slug, 160)
  const slug = text(official.slug, 200)
  return {
    publicKey: publicOfficialKey(official),
    personSlug: slug,
    slug,
    name: text(official.name, 200),
    biography: sanitizeRichText(official.biography),
    photo: publicUrl(official.photo),
    role: text(official.role || official.position?.name, 200),
    position: {
      name: text(official.position?.name, 200),
      slug: positionSlug,
      cardinality: ['single', 'multiple'].includes(official.position?.cardinality) ? official.position.cardinality : 'single',
    },
    jurisdiction: {
      type: ['municipal', 'barangay'].includes(official.jurisdiction?.type) ? official.jurisdiction.type : 'municipal',
      id: text(official.jurisdiction?.id, 160) || null,
    },
    term: {
      start: official.term?.start || null,
      end: official.term?.end || null,
      status: ['current', 'previous', 'future', 'unknown'].includes(official.term?.status) ? official.term.status : 'unknown',
      assumption_type: text(official.term?.assumption_type, 100) || 'unknown',
      ...(official.term?.service ? { service: { start: official.term.service.start || null, end: official.term.service.end || null } } : {}),
    },
    election: toPublicElection(official.election),
  }
}

export function toPublicOfficialsDirectory(directory) {
  return {
    items: (Array.isArray(directory.items) ? directory.items : []).map(toPublicDirectoryOfficial).filter(Boolean),
    available: directory.available !== false,
    meta: { election_data: directory.meta?.election_data ? {
      provider: text(directory.meta.election_data.provider, 160),
      data_vintage: text(directory.meta.election_data.data_vintage, 80) || null,
    } : null },
  }
}

export function toPublicBarangay(item) {
  if (!item || typeof item !== 'object') return null
  const latitude = numberOrNull(item.coords?.lat ?? item.latitude)
  const longitude = numberOrNull(item.coords?.lng ?? item.longitude)
  return {
    id: text(item.id || item.slug || item.name, 160),
    slug: text(item.slug || item.id || item.name, 160),
    name: text(item.name, 160),
    population: item.population !== null && item.population !== undefined && item.population !== '' && Number.isFinite(Number(item.population)) ? Number(item.population) : null,
    captain: text(item.captain || item.punong_barangay, 200),
    coords: latitude !== null && longitude !== null ? { lat: latitude, lng: longitude } : null,
    latitude,
    longitude,
    description: text(item.description, 4000),
    more_information: sanitizeRichText(item.more_information),
    cover_image: publicUrl(item.cover_image),
    cover_image_alt: text(item.cover_image_alt, 255),
    lastUpdated: text(item.lastUpdated, 100),
    termStart: item.termStart || null,
    termEnd: item.termEnd || null,
    captainBio: text(item.captainBio, 4000),
    captainDetails: sanitizeRichText(item.captainDetails),
    captainPhoto: publicUrl(item.captainPhoto),
    researchData: publicResearchProfile(item.researchData || {}),
  }
}

export function toPublicBarangays(items) {
  return (Array.isArray(items) ? items : []).map(toPublicBarangay).filter(Boolean)
}
