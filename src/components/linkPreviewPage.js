// Every public page is delivered with its own heading, opening text and picture
// for readers without JavaScript. A link preview reads the same content, so any
// page of the portal can be previewed and the preview always matches the page.
const PORTAL_HOSTS = new Set(['www.bettergetafe.app', 'bettergetafe.app', 'better-getafe.vercel.app'])
const PRIVATE_PATH = /^\/(auth|app|admin|api|uploads|assets|newsletter|search)(\/|$)/
const SECTIONS = { barangays: 'Barangay', discover: 'Tourism guide', tourism: 'Tourism guide', news: 'News', events: 'Event', resolutions: 'Resolution', departments: 'Office', officials: 'Official', services: 'Service', data: 'Open data', live: 'Broadcast' }
const SUMMARY_LENGTH = 320
const loaded = new Map()

// The path of a portal page, whichever of its addresses the link uses.
export function portalPath(url) {
  if (!['http:', 'https:'].includes(url.protocol)) return null
  if (url.origin !== window.location.origin && !PORTAL_HOSTS.has(url.hostname)) return null
  return url.pathname
}

const clean = value => String(value || '').replace(/\s+/g, ' ').trim()

function openingText(page) {
  let text = ''
  for (const paragraph of page.querySelectorAll('noscript > p')) {
    text = clean(`${text} ${paragraph.textContent}`)
    if (text.length >= SUMMARY_LENGTH) return `${text.slice(0, SUMMARY_LENGTH).replace(/\s+\S*$/, '')}…`
  }
  return text || clean(page.querySelector('meta[name="description"]')?.content)
}

async function readPage(path) {
  const response = await fetch(path, { headers: { Accept: 'text/html' }, credentials: 'omit' })
  if (!response.ok) return null
  const page = new DOMParser().parseFromString(await response.text(), 'text/html')
  // Without a canonical address this is not a rendered public page.
  const canonical = page.querySelector('link[rel="canonical"][data-seo]')?.getAttribute('href')
  const title = clean(page.querySelector('noscript > h1')?.textContent)
  if (!canonical || !title) return null
  const section = new URL(canonical, window.location.origin).pathname.split('/')[1]
  const image = page.querySelector('meta[property="og:image"]')?.content || ''
  const imageUrl = image && new URL(image, window.location.origin)
  return {
    kind: SECTIONS[section] || 'Better Getafe',
    title,
    summary: openingText(page),
    // The shared town photo says nothing about this page.
    image: !imageUrl || imageUrl.pathname === '/assets/Getafe_Bohol_1.jpg' ? '' : portalPath(imageUrl) ? imageUrl.pathname + imageUrl.search : imageUrl.href,
  }
}

export function loadPagePreview(path) {
  if (PRIVATE_PATH.test(path)) return Promise.resolve(null)
  if (!loaded.has(path)) {
    const request = readPage(path)
    loaded.set(path, request)
    // A failed request may work the next time the visitor points at the link.
    request.catch(() => loaded.delete(path))
  }
  return loaded.get(path)
}
