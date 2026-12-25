import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { ROUTE_METADATA, SITE_NAME, homepageMetadata, metadataForPath, siteGraph } from '../server/src/services/homepageMetadata.js'
import { ROUTE_SEO, siteGraph as clientGraph } from '../src/seo/siteMetadata.js'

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

test('rendering rejects an unusable public site URL', () => {
  assert.throws(() => homepageMetadata(shell, 'javascript:alert(1)', SETTINGS, '/'))
  assert.throws(() => homepageMetadata(shell, 'https://user:pass@example.com', SETTINGS, '/'))
})

test('rendered values are escaped into the document', () => {
  const html = homepageMetadata(shell, ORIGIN, { ...SETTINGS, 'general.company': 'Getafe "<script>"' }, '/info/about')
  assert.ok(!/<script>(?!<\/)/.test(html.replace(/<script type="application\/ld\+json"[\s\S]*?<\/script>/, '')))
})

test('the shipped document carries no canonical to a domain the portal does not serve', async () => {
  const source = await readFile(new URL('../index.html', import.meta.url), 'utf8')
  assert.ok(!source.includes('rel="canonical"'), 'the canonical is rendered per route by the server')
  assert.ok(!source.includes('getafe.gov.ph'), 'a hardcoded third-party canonical caused the original indexing failure')
  assert.match(source, /<noscript>/, 'crawlers need readable content without executing the SPA')
})
