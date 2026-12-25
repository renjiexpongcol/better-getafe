import { PUBLIC_SERVICE_REGISTRY } from '../data/publicServiceRegistry.js'

const NATIONAL_ID_ITEMS = [
  { name: 'Access your Digital National ID', url: 'https://national-id.gov.ph/', description: 'Access the PSA Digital National ID portal', icon: 'FileCheck2', category: 'national-id' },
  { name: 'Frequently Asked Questions', url: 'https://philsys.gov.ph/faq/', description: 'Read official PhilSys answers and guidance', icon: 'Info', category: 'national-id' },
  { name: 'Registration Centers', url: 'https://philsys.gov.ph/registration-center/', description: 'Find National ID registration information', icon: 'Map', category: 'national-id' },
  { name: 'Use Case Bulletin', url: 'https://philsys.gov.ph/use-cases/', description: 'Learn how the National ID can be used', icon: 'BookOpen', category: 'national-id' },
  { name: 'Philippine Digital National Identity Project', url: 'https://ppp.gov.ph/project_advisories/project-information-memorandum-philippine-digital-national-identity-pdni-project/', description: 'View the project information memorandum', icon: 'Landmark', category: 'national-id' },
]

export const DEFAULT_PUBLIC_MENUS = [
  {
    key: 'services',
    label: 'Services',
    items: [...PUBLIC_SERVICE_REGISTRY.map(item => ({ name: item.name, url: item.href, description: item.description, icon: item.icon, category: item.categoryId })), { name: 'Emergency hotlines', url: '/emergency-hotlines', description: 'Call verified emergency contacts and reach public safety agencies.', icon: 'Siren', category: 'emergency' }, ...NATIONAL_ID_ITEMS],
  },
  {
    key: 'discover',
    label: 'Discover',
    items: [
      { name: 'Destinations', url: '/discover', description: 'Explore places around Getafe', icon: 'Compass' },
      
      { name: 'Events & meetings', url: '/events', description: 'See upcoming municipal events', icon: 'CalendarDays' },
    ],
  },
  {
    key: 'municipality',
    label: 'Municipality',
    items: [
      { name: 'About Getafe', url: '/info/about', description: 'Learn about the Municipality', icon: 'Info' },
      { name: 'Municipal officials', url: '/officials', description: 'Meet elected officials and local leaders', icon: 'Users' },
      { name: 'Resolution', url: '/resolutions', description: 'Read Sangguniang Bayan resolutions and archives', icon: 'FileText' },
      { name: 'Live broadcasts', url: '/live', description: 'Watch municipal sessions and events live', icon: 'Radio' },
      { name: 'Barangays', url: '/barangays', description: 'Explore Getafe’s barangays', icon: 'Map' },
      { name: 'Contact the Municipality', url: '/contact', description: 'Get in touch with the LGU', icon: 'Mail' },
      { name: 'Frequently Asked Questions', url: '/help', description: 'Find quick answers to common questions', icon: 'Info' },
      { name: 'History, Seal & Hymn', url: '/info/history', description: 'Explore Getafe’s history and symbols', icon: 'BookOpen' },
      { name: 'Departments & Offices', url: '/departments', description: 'Find municipal offices and responsibilities', icon: 'Building2' },
      { name: 'Accessibility', url: '/accessibility', description: 'Learn about accessibility support', icon: 'Accessibility' },
      { name: 'Legal and policies', url: '/legal', description: 'View privacy, terms, and cookie notices', icon: 'FileCheck2' },
    ],
  },
]

const ROUTE_GROUP = new Map([
  ['/accessibility', 'municipality'],
  ['/discover', 'discover'],
  ['/events', 'discover'],
  ['/resolutions', 'municipality'],
  ['/live', 'municipality'],
  ['/news', 'omit'], // News already has a direct top-level link.
  ['/services/hotlines', 'services'], ['/emergency-hotlines', 'services'],
])

// Managed content can store escaped ampersands even in plain-text labels.
const navigationText = value => typeof value === 'string' ? value.replace(/&(?:amp|#0*38|#x0*26);/gi, '&') : value

function uniqueByUrl(items) {
  const seen = new Set()
  return items.filter(item => {
    if (!item || typeof item.name !== 'string' || typeof item.url !== 'string') return false
    if (seen.has(item.url)) return false
    seen.add(item.url)
    return true
  }).map(item => ({
    ...item,
    name: navigationText(item.name),
    description: navigationText(item.description),
  }))
}

function addForRoute(menus, item, fallbackGroup) {
  const group = ROUTE_GROUP.get(item.url) || fallbackGroup
  if (group !== 'omit') menus[group].push(item)
}

/** Merge audience/service menus and fold duplicate civic destinations into three clear groups. */
export function buildPublicHeaderMenus(configuredMenus = []) {
  const menus = Object.fromEntries(DEFAULT_PUBLIC_MENUS.map(menu => [menu.key, [...menu.items]]))
  const knownKeys = new Set(['services', 'business', 'residents', 'discover', 'municipality', 'information', 'info', 'explore'])
  const extras = []

  for (const configured of Array.isArray(configuredMenus) ? configuredMenus : []) {
    if (!configured || !Array.isArray(configured.items)) continue
    const key = configured.key
    if (['services', 'business', 'residents'].includes(key)) {
      for (const item of configured.items) addForRoute(menus, item, 'services')
    } else if (['discover', 'explore'].includes(key)) {
      for (const item of configured.items) addForRoute(menus, item, 'discover')
    } else if (['municipality', 'information', 'info'].includes(key)) {
      for (const item of configured.items) addForRoute(menus, item, 'municipality')
    } else if (!knownKeys.has(key)) {
      extras.push({ ...configured, label: navigationText(configured.label), items: uniqueByUrl(configured.items) })
    }
  }

  const canonical = DEFAULT_PUBLIC_MENUS.map(menu => ({ ...menu, items: uniqueByUrl(menus[menu.key]) }))
  return [...canonical, ...extras.filter(menu => menu.items.length)]
}

const SERVICE_MENU_SECTIONS = [
  { key: 'residents', label: 'Resident services' },
  { key: 'offices', label: 'Municipal offices' },
  { key: 'business', label: 'Business & payments' },
  { key: 'community', label: 'Community & public safety' },
  { key: 'online', label: 'Online services & assistance' },
  { key: 'national-id', label: 'National ID' },
]

function serviceMenuSection(item) {
  if (['residents', 'business', 'community', 'online', 'national-id'].includes(item.category)) return item.category
  if (item.category === 'national-id' || /national-id\.gov\.ph|philsys\.gov\.ph|national identity project/i.test(`${item.name} ${item.url}`)) return 'national-id'
  if (item.url.startsWith('/departments/')) return 'offices'
  if (/business|billing|payment|realty|water/i.test(`${item.name} ${item.url}`)) return 'business'
  return 'residents'
}

export function groupPublicHeaderMenuItems(menuKey, items = []) {
  if (menuKey !== 'services') return [{ key: 'all', label: '', items }]

  return SERVICE_MENU_SECTIONS
    .map(section => ({ ...section, items: items.filter(item => serviceMenuSection(item) === section.key) }))
    .filter(section => section.items.length > 0)
}

export function getPublicNationalIdItems(configuredMenus = []) {
  const services = buildPublicHeaderMenus(configuredMenus).find(menu => menu.key === 'services')
  return (services?.items || []).filter(item => serviceMenuSection(item) === 'national-id')
}
