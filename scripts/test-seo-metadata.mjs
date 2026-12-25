import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { ROUTE_METADATA, SITE_NAME, homepageMetadata, isKnownRoute, metadataForPath, siteGraph } from '../server/src/services/homepageMetadata.js'
import { ROUTE_SEO, isKnownRoute as clientKnownRoute, siteGraph as clientGraph } from '../src/seo/siteMetadata.js'

const ORIGIN = 'https://www.bettergetafe.app'
const SETTINGS = { 'general.name': 'Municipality of Getafe', 'general.company': 'Municipality of Getafe', 'general.locale': 'en-PH' }
const shell = '<!DOCTYPE html><html lang="en"><head><title>placeholder</title><meta name="description" content="placeholder"><link rel="canonical" href="https://getafe.gov.ph/"><meta property="og:title" content="old"></head><body></body></html>'

test('the rendered document identifies the site as Better Getafe', () => {
  const html = homepageMetadata(shell, ORIGIN, SETTINGS, '/')
  assert.match(html, /<meta property="og:site_name" content="Better Getafe"/)
  assert.match(html, /<title data-seo>Better Getafe \| Municipality of Getafe, Bohol, Philippines<\/title>/)
})

test('the stale third-party canonical never survives rendering', () => {
  const html = homepageMetadata(shell, ORIGIN, SETTINGS, '/news')
  assert.ok(!html.includes('getafe.gov.ph'), 'a canonical pointing at another domain suppresses indexing')
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.bettergetafe\.app\/news" data-seo>/)
})

test('each public route renders its own title, description and canonical', () => {
  const seen = new Map()
  for (const pathname of Object.keys(ROUTE_METADATA)) {
    const html = homepageMetadata(shell, ORIGIN, SETTINGS, pathname)
    const title = html.match(/<title data-seo>([^<]*)<\/title>/)?.[1]
    const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1]
    assert.ok(title && description, `${pathname} must carry a title and description`)
    assert.ok(!seen.has(title), `duplicate title on ${pathname}: ${title}`)
    seen.set(title, pathname)
    assert.match(html, new RegExp(`<link rel="canonical" href="${ORIGIN}${pathname === '/' ? '/' : pathname}" data-seo>`))
  }
  assert.ok(seen.size >= 20, 'every documented public route needs curated metadata')
})

test('only one title element remains after rendering', () => {
  const html = homepageMetadata(shell, ORIGIN, SETTINGS, '/weather')
  assert.equal(html.match(/<title/g).length, 1)
  assert.equal(html.match(/rel="canonical"/g).length, 1)
})

test('private routes are marked noindex and carry no page schema', () => {
  const html = homepageMetadata(shell, ORIGIN, SETTINGS, '/admin/dashboard')
  assert.match(html, /<meta name="robots" content="noindex, nofollow"/)
  assert.ok(!html.includes('"@type":"WebPage"'))
})

test('public routes invite full indexing', () => {
  const html = homepageMetadata(shell, ORIGIN, SETTINGS, '/services')
  assert.match(html, /content="index, follow, max-image-preview:large/)
})

test('the graph publishes one Organization and one WebSite on stable ids', () => {
  const html = homepageMetadata(shell, ORIGIN, SETTINGS, '/')
  const payload = JSON.parse(html.match(/<script type="application\/ld\+json" data-seo>([\s\S]*?)<\/script>/)[1].replaceAll('\\u003c', '<'))
  const types = payload['@graph'].map(node => node['@type'])
  assert.equal(types.filter(type => type === 'GovernmentOrganization').length, 1)
  assert.equal(types.filter(type => type === 'WebSite').length, 1)
  const website = payload['@graph'].find(node => node['@type'] === 'WebSite')
  assert.equal(website.name, SITE_NAME, 'Google reads the site name from the WebSite node')
  assert.equal(website['@id'], `${ORIGIN}/#website`)
  assert.equal(payload['@graph'].find(node => node['@type'] === 'WebPage').isPartOf['@id'], website['@id'])
})

test('contact details are published only when configured', () => {
  const [bare] = siteGraph(ORIGIN, SETTINGS)
  assert.ok(!('telephone' in bare), 'an unset phone number must not be invented')
  const [filled] = siteGraph(ORIGIN, { ...SETTINGS, 'contact.phone': '+63 38 000 0000' })
  assert.equal(filled.telephone, '+63 38 000 0000')
})

test('the client and server describe the site identically', () => {
  assert.deepEqual(clientGraph(ORIGIN, SETTINGS), siteGraph(ORIGIN, SETTINGS))
  for (const [pathname, entry] of Object.entries(ROUTE_SEO)) {
    if (pathname === '/') continue
    assert.equal(entry.description, ROUTE_METADATA[pathname]?.description, `${pathname} description drifted between client and server`)
    assert.equal(`${entry.title} | Municipality of Getafe, Bohol`, metadataForPath(pathname, SETTINGS).title, `${pathname} title drifted between client and server`)
  }
})

test('an unknown path is never offered to the index as a real page', () => {
  // Serving 200 with a self-referencing canonical turns every typo, probe and
  // dead link into an indexable duplicate of the portal.
  for (const pathname of ['/does-not-exist', '/spam-casino-viagra', '/wp-admin', '/news/']) {
    assert.equal(isKnownRoute(pathname), false, `${pathname} must be treated as unknown`)
    const html = homepageMetadata(shell, ORIGIN, SETTINGS, pathname)
    assert.match(html, /<meta name="robots" content="noindex, nofollow"/, `${pathname} must not invite indexing`)
    assert.ok(!html.includes('rel="canonical"'), `${pathname} must not claim a canonical URL`)
    assert.ok(!html.includes('"@type":"WebPage"'), `${pathname} must not publish page schema`)
    assert.ok(!html.includes('og:url'), `${pathname} must not advertise a sharing URL`)
  }
})

test('public detail routes stay indexable and self-canonical', () => {
  // These render their metadata from the loaded record, so the soft-404 guard
  // must not mistake them for unknown paths.
  for (const pathname of ['/news/an-article', '/events/fiesta-2026', '/resolutions/sb-001', '/discover/pandanon', '/tourism/banacon', '/departments/engineering', '/officials/mayor', '/barangays/12', '/barangays/12/officials', '/services/offices/mayor']) {
    assert.equal(isKnownRoute(pathname), true, `${pathname} is a real page and must stay indexable`)
    const html = homepageMetadata(shell, ORIGIN, SETTINGS, pathname)
    assert.match(html, /content="index, follow/, `${pathname} must remain indexable`)
    assert.match(html, new RegExp(`<link rel="canonical" href="${ORIGIN}${pathname}" data-seo>`))
  }
})

test('the client cannot re-index a path the server marked noindex', () => {
  // PageTitleManager rewrites robots and the canonical after hydration; if it
  // classified routes differently it would undo the server's soft-404 guard.
  for (const pathname of ['/', '/news', '/weather', '/news/an-article', '/barangays/12', '/barangays/12/officials', '/tourism/banacon', '/services/offices/mayor', '/does-not-exist', '/wp-admin', '/news/', '/spam-casino-viagra']) {
    assert.equal(clientKnownRoute(pathname), isKnownRoute(pathname), `${pathname} is classified differently on the client and server`)
  }
})

test('inline scripts carry the request nonce so the CSP does not block them', async () => {
  const nonce = 'dGVzdE5vbmNlVmFsdWUxMjM0'
  const withScript = shell.replace('</head>', "<script>document.documentElement.dataset.x='1'</script></head>")
  const html = homepageMetadata(withScript, ORIGIN, SETTINGS, '/auth/login', nonce)
  const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>/gi)].map(match => match[1])
  assert.ok(inline.length >= 2, 'the bootstrap script and the JSON-LD block are both inline')
  for (const attributes of inline) {
    assert.ok(attributes.includes(`nonce="${nonce}"`), `an inline script without the nonce is blocked: ${attributes}`)
  }
})

test('a nonce is never taken from untrusted input', () => {
  const hostile = homepageMetadata(shell, ORIGIN, SETTINGS, '/', 'x" onload="alert(1)')
  assert.ok(!hostile.includes('onload'), 'a crafted nonce must not inject attributes')
  assert.ok(!hostile.includes('nonce='), 'an invalid nonce is dropped rather than echoed')
})

test('rendering without a nonce leaves scripts untouched', () => {
  // Development serves no CSP, so no nonce is issued and none is written.
  assert.ok(!homepageMetadata(shell, ORIGIN, SETTINGS, '/').includes('nonce='))
})

test('the production CSP authorizes the document nonce', async () => {
  const server = await readFile(new URL('../server/index.js', import.meta.url), 'utf8')
  assert.match(server, /res\.locals\.cspNonce = crypto\.randomBytes\(16\)/, 'each response needs its own nonce')
  assert.match(server, /'nonce-\$\{res\.locals\.cspNonce\}'/, 'the CSP must authorize the nonce it issued')
  assert.match(server, /homepageMetadata\(html, siteUrl\(req\), settings, pathname, res\.locals\.cspNonce\)/, 'the rendered document must receive that same nonce')
  // A raw shell served by express.static would carry a nonce-less script, so
  // the only route to the document is the renderer.
  assert.match(server, /^\s*index: false,$/m, 'static must not resolve a directory index to the HTML shell')
  assert.match(server, /if \(\/\^\\\/index\\\.html\$\/i\.test\(req\.path\)\) return res\.redirect\(308, '\/'\)/, 'an explicit /index.html request must not serve the unrendered shell')
})

test('rendering rejects an unusable public site URL', () => {
  assert.throws(() => homepageMetadata(shell, 'javascript:alert(1)', SETTINGS, '/'))
  assert.throws(() => homepageMetadata(shell, 'https://user:pass@example.com', SETTINGS, '/'))
})

test('rendered values are escaped into the document', () => {
  const html = homepageMetadata(shell, ORIGIN, { ...SETTINGS, 'general.company': 'Getafe "<script>"' }, '/info/about')
  assert.ok(!/<script>(?!<\/)/.test(html.replace(/<script type="application\/ld\+json"[\s\S]*?<\/script>/, '')))
})

test('the SPA fallback answers unknown paths with a 404 status', async () => {
  const server = await readFile(new URL('../server/index.js', import.meta.url), 'utf8')
  assert.match(server, /renderDocument\(req, res, next, req\.path, known \? 200 : 404\)/, 'a soft 404 lets search engines index unlimited dead URLs')
  assert.match(server, /res\.status\(status\)/, 'renderDocument must apply the status it is given')
})

test('the shipped document carries no canonical to a domain the portal does not serve', async () => {
  const source = await readFile(new URL('../index.html', import.meta.url), 'utf8')
  assert.ok(!source.includes('rel="canonical"'), 'the canonical is rendered per route by the server')
  assert.ok(!source.includes('getafe.gov.ph'), 'a hardcoded third-party canonical caused the original indexing failure')
  assert.match(source, /<noscript>/, 'crawlers need readable content without executing the SPA')
})
