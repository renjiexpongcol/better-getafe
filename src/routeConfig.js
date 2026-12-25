import { accessState, hasPermission, isPrivilegedRole } from '@getafe/auth-client'
import { ADMIN_MODULE_PATHS, ROUTES } from './routeRegistry.js'
import { hasModulePermission, resolveModule } from './applicationModuleRegistry.js'

export const routeOverrides = {
  './pages/app/School.jsx': '/app/school',
  './pages/search/Search.jsx': '/search',
  './pages/newsletter/Subscribe.jsx': '/newsletter/subscribe/:token',
  './pages/newsletter/Unsubscribe.jsx': '/newsletter/unsubscribe/:token',
  './pages/services/Eservice.jsx': '/services/e-services/:slug',
  './pages/app/Eservice.jsx': '/app/services/:slug',
  './pages/app/Erequests.jsx': '/app/e-requests',
  './pages/app/Erequest.jsx': '/app/e-requests/:id',
  './pages/app/Ebilling.jsx': '/app/e-billing/:kind',
  './pages/app/Epayment.jsx': '/app/e-payment/:id',
  './pages/departments/Department.jsx': '/departments/:slug',
  './pages/discover/Destination.jsx': '/discover/:slug',
  './pages/admin/Admin.jsx': '/admin',
  './pages/news/Article.jsx': '/news/:slug',
  './pages/info/Resolutions.jsx': '/resolutions',
  './pages/info/ResolutionArticle.jsx': '/resolutions/:slug',
  './pages/events/EventArticle.jsx': '/events/:slug',
  './pages/info/Officials.jsx': '/officials',
  './pages/info/OfficialProfile.jsx': '/officials/:id',
  './pages/info/Accessibility.jsx': '/accessibility',
  './pages/tourism/Banacon.jsx': '/tourism/banacon',
  './pages/info/AboutUs.jsx': '/info/about',
  './pages/dashboard/Dashboard.jsx': '/app/dashboard',
  './pages/app/Application.jsx': '/app/requests/:id',
  './pages/dashboard/Profile.jsx': '/app/profile',
  './pages/app/Setup.jsx': '/app/setup',
  './pages/dashboard/RequestDocument.jsx': '/app/requests/new',
  './pages/info/Contact.jsx': '/contact',
  './pages/info/Faq.jsx': '/help',
  './pages/community/CivicTechCommunity.jsx': '/community/civictech',
  './pages/legal/PrivacyPolicy.jsx': '/legal/privacy',
  './pages/legal/TermsOfUse.jsx': '/legal/terms',
  './pages/legal/LegalCenter.jsx': '/legal',
  './pages/services/EmergencyHotlines.jsx': '/emergency-hotlines',
  './pages/services/OfficeDetail.jsx': '/services/offices/:slug',
  './pages/services/Barangays.jsx': '/barangays',
  './pages/services/BarangayDetail.jsx': '/barangays/:id',
  './pages/services/BarangayServices.jsx': '/services/barangay/:id',
  './pages/services/BarangayOfficial.jsx': '/barangays/:id/official',
  './pages/services/BarangayOfficials.jsx': '/barangays/:id/officials',
  './pages/services/BarangayOfficialProfile.jsx': '/barangays/:id/officials/:officialSlug',
  './pages/data/Data.jsx': '/data',
  './pages/data/Datasets.jsx': '/data/datasets',
  './pages/data/DatasetDetail.jsx': '/data/datasets/:id',
  './pages/data/Barangays.jsx': '/data/barangays',
  './pages/data/BarangayStatistics.jsx': '/data/barangays/:slug',
  './pages/app/StaffSysparm.jsx': '/app/staff',
  './pages/live/Broadcast.jsx': '/live/:slug',
  './pages/live/Live.jsx': '/live',
}

const nonPageFiles = new Set([
  './pages/app/AppPage.jsx',
  './pages/app/FulfillmentNoteModal.jsx',
  './pages/app/StaffRequestModal.jsx',
  // Sections shown inside another page.
  './pages/departments/AssessmentServices.jsx',
  './pages/departments/CivilRegistryServices.jsx',
  './pages/departments/EngineeringServices.jsx',
  './pages/departments/HealthServices.jsx',
  './pages/departments/SocialWelfareServices.jsx',
  './pages/departments/TreasuryServices.jsx',
  './pages/discover/DiscoverSpotlight.jsx',
])

const toKebab = (str) => str.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()

export function pagePathForFile(file) {
  const normalizedFile = file.replaceAll('\\', '/')
  if (routeOverrides[normalizedFile]) return routeOverrides[normalizedFile]
  const [, folder, name] = normalizedFile.match(/^\.\/pages\/([^/]+)\/([^/]+)\.jsx$/) || []
  if (!folder || !name) return null
  const kebab = toKebab(name)
  return folder === 'home' ? '/' : kebab === folder ? `/${folder}` : `/${folder}/${kebab}`
}

export function buildPageRouteManifest(files) {
  const routes = files
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => file.startsWith('./pages/') && file.endsWith('.jsx') && !nonPageFiles.has(file))
    .map((file) => ({ file, path: pagePathForFile(file) }))
    .filter((route) => route.path)

  const paths = new Set()
  for (const route of routes) {
    if (paths.has(route.path)) throw new Error(`Duplicate page route: ${route.path}`)
    paths.add(route.path)
  }
  return routes
}

export function getProtectedRouteState({ user, requiredRole, pathname }) {
  if (requiredRole === 'admin' && user?.role === 'qa_tester') {
    const module = Object.entries(ADMIN_MODULE_PATHS).find(([, path]) => path === pathname)?.[0]
    if (module && hasModulePermission(resolveModule('admin', module), user)) return 'allowed'
  }
  if (requiredRole === 'admin' && [ROUTES.admin.news, ROUTES.admin.editor].includes(pathname)
    && isPrivilegedRole(user?.role) && hasPermission(user, 'content.news.manage')) return 'allowed'
  return accessState(user, requiredRole)
}

export function resolveResourceResponse(status) {
  if (status >= 200 && status < 300) return 'found'
  if (status === 404) return 'not-found'
  if (status === 400) return 'bad-request'
  if (status === 401) return 'authentication-required'
  if (status === 403) return 'access-denied'
  if (status === 408) return 'timed-out'
  if (status === 409) return 'conflict'
  if (status === 410) return 'gone'
  if (status === 422) return 'invalid-request'
  if (status === 429) return 'rate-limited'
  if (status === 502) return 'bad-gateway'
  if (status === 503) return 'service-unavailable'
  if (status === 504) return 'gateway-timeout'
  if (status >= 500) return 'server-error'
  return 'error'
}

export const LEGACY_REDIRECTS = [
  ['/login', '/auth/login'],
  ['/dashboard', '/app'],
  ['/dashboard/profile', '/app/profile'],
  ['/dashboard/request-document', '/app/requests/new'],
  ['/account', '/app/profile'],
  ['/settings', '/app/settings'],
  ['/app/dashboard', '/app'],
  ['/app/staff-syparm', '/app/staff'],
  ['/hotlines', '/emergency-hotlines'],
  ['/services/hotlines', '/emergency-hotlines'],
  ['/info/accessibility', '/accessibility'],
  ['/info/officials', '/officials'],
  ['/faq', '/help'],
  ['/faqs', '/help'],
  ['/services/barangays', '/barangays'],
  ['/services/barangay-services', '/barangays'],
  ['/tourism', '/discover'],
]

