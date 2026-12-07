import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { chromium } from 'playwright'

const name = `__resolutions-fixture-${process.pid}.jsx`
const fixture = path.resolve('artifacts', name)
await fs.mkdir('artifacts/resolutions', { recursive: true })
await fs.writeFile(fixture, `
  import React from 'react'; import {createRoot} from 'react-dom/client';
  import {BrowserRouter,Routes,Route,useLocation,Navigate} from 'react-router-dom';
  import {ownedSearch} from '/src/routeRegistry.js';
  import Resolutions from '/src/pages/info/Resolutions.jsx';
  import ResolutionArticle from '/src/pages/info/ResolutionArticle.jsx';
  import Admin from '/src/pages/admin/Admin.jsx';
  import '/src/index.css'; import '/src/pages/admin/AdminDashboard.css'; import '/src/pages/news/News.css';
  function Canonical({children}) { const location=useLocation(); const search=ownedSearch(location.pathname,location.search); return search!==location.search ? <Navigate to={location.pathname+search} replace/> : children; }
  createRoot(document.getElementById('root')).render(<BrowserRouter><Canonical><Routes>
    <Route path="/resolutions" element={<Resolutions/>}/><Route path="/resolutions/:slug" element={<ResolutionArticle/>}/>
    <Route path="/admin/*" element={<Admin/>}/>
  </Routes></Canonical></BrowserRouter>);
`)
const server = await createServer({ configFile: false, plugins: [{
  name: 'resolution-auth-fixture',
  enforce: 'pre',
  resolveId(source) { if (source.includes('context/AuthContext')) return '\0resolution-auth' },
  load(id) { if (id === '\0resolution-auth') return `const user={id:'editor',name:'Content Editor',role:'content_manager',permissions:['content.news.manage','content.media.manage']}; export const useAuth=()=>({user,loading:false,logout:()=>{},refreshUser:async()=>{}}); export const useOptionalAuth=useAuth;` },
}, react(), {
  name: 'resolutions-fixture', configureServer(vite) {
    vite.middlewares.use(async (req, res, next) => {
      if (!/^\/(resolutions|admin)(\/|\?|$)/.test(req.url)) return next()
      res.setHeader('Content-Type', 'text/html')
      res.end(await vite.transformIndexHtml(req.url, `<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/artifacts/${name}"></script></body></html>`))
    })
  },
}], server: { host: '127.0.0.1', port: 0 } })
let browser
try {
  await server.listen()
  browser = await chromium.launch({ headless: true, ...(process.platform === 'win32' ? { channel: 'msedge' } : {}) })
  const page = await browser.newPage()
  page.setDefaultTimeout(15000)
  const errors = [], writes = []
  const uploadGrants = []
  const uploadedFiles = new Map()
  const pdfId = '11111111-1111-4111-8111-111111111111'
  const docId = '22222222-2222-4222-8222-222222222222'
  const records = [
    { id: 'r1', slug: 'resolution-17', title: 'A Resolution Adopting Municipal Executive Order No. 17, Series of 2013, Reorganizing the Municipal Disaster Coordinating Council', published_at: '2013-09-24T00:00:00Z' },
    { id: 'r2', slug: 'resolution-16', title: 'A Resolution Adopting Municipal Executive Order No. 16, Series of 2013, Declaring All Barangays in a State of Calamity', published_at: '2013-09-23T00:00:00Z' },
    { id: 'r3', slug: 'august-resolution', title: 'Resolution on municipal public services', published_at: '2013-08-02T00:00:00Z' },
  ].map(record => ({ ...record, content_type: 'resolution', status: 'published', content: '<p>Resolution text for browser verification.</p>', excerpt: 'Resolution summary.', gallery_images: [] }))
  let fail = false, noRecords = false
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/**', async route => {
    const req = route.request(), url = new URL(req.url())
    if (url.pathname === '/api/auth/csrf') return route.fulfill({ json: { token: 'fixture' } })
    if (url.pathname === '/api/categories') return route.fulfill({ json: [] })
    if (url.pathname === '/api/storage/upload-url') {
      const body = req.postDataJSON()
      uploadGrants.push(body)
      const id = body.filename.endsWith('.pdf') ? pdfId : docId
      uploadedFiles.set(id, body)
      return route.fulfill({ json: { uploadUrl: `/api/media/upload-proxy?storagePath=${id}`, storagePath: id } })
    }
    if (url.pathname === '/api/media/upload-proxy') {
      const file = uploadedFiles.get(url.searchParams.get('storagePath'))
      assert.equal(req.headers()['content-type'], file.contentType)
      assert.equal(req.postDataBuffer().length, file.fileSize)
      return route.fulfill({ status: 204 })
    }
    if (url.pathname === '/api/media/complete') {
      const { storagePath: id } = req.postDataJSON()
      const file = uploadedFiles.get(id)
      return route.fulfill({ json: { id, original_filename: file.filename, content_type: file.contentType, preview_url: `/api/media/preview/${id}` } })
    }
    if (url.pathname === '/api/news/drafts' || /^\/api\/news\/[^/]+(?:\/draft)?$/.test(url.pathname) && req.method() !== 'GET') {
      const body = req.postDataJSON()
      writes.push(body)
      const saved = { ...records.find(item => item.id === 'new-resolution'), ...body, id: 'new-resolution', autosave_version: 1 }
      const index = records.findIndex(item => item.id === saved.id)
      if (index < 0) records.push(saved); else records[index] = saved
      return route.fulfill({ json: saved })
    }
    if (/^\/api\/news\/[^/]+$/.test(url.pathname)) {
      const item = records.find(record => record.slug === url.pathname.split('/').at(-1))
      if (url.searchParams.has('attachment')) return route.fulfill({ body: 'Test attachment' })
      if (!item) return route.fulfill({ status: 404, json: { error: 'Not found' } })
      const content = item.content.replace(/\/api\/media\/preview\/([a-f0-9-]+)/g, `${url.pathname}?attachment=$1`)
      return route.fulfill({ json: { ...item, content } })
    }
    if (url.pathname === '/api/news' || url.pathname === '/api/admin/news') {
      if (fail) return route.fulfill({ status: 503, json: { error: 'Unavailable' } })
      let items = noRecords ? [] : records.filter(record => url.pathname.includes('/admin/') || record.status === 'published')
      const archives = [...new Set(items.filter(item => item.status === 'published').map(item => item.published_at.slice(0, 7)))].sort().reverse().map(month => ({ month, count: items.filter(item => item.status === 'published' && item.published_at.startsWith(month)).length }))
      if (url.searchParams.get('type')) items = items.filter(item => item.content_type === url.searchParams.get('type'))
      if (url.searchParams.get('status')) items = items.filter(item => item.status === url.searchParams.get('status'))
      if (url.searchParams.get('search')) items = items.filter(item => item.title.toLowerCase().includes(url.searchParams.get('search').toLowerCase()))
      if (url.searchParams.get('published_month')) items = items.filter(item => item.published_at.startsWith(url.searchParams.get('published_month')))
      if (url.searchParams.get('search')) items = items.filter(item => item.title.toLowerCase().includes(url.searchParams.get('search').toLowerCase()))
      return route.fulfill({ json: { items, archives, total: items.length, page: 1, pages: 1, hasNext: false, hasPrevious: false } })
    }
    return route.fulfill({ json: {} })
  })
  const base = `http://127.0.0.1:${server.httpServer.address().port}`
  await page.goto(base + '/resolutions')
  await page.getByRole('link', { name: records[0].title }).waitFor()
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true)
    await page.screenshot({ path: `artifacts/resolutions/public-${width}.png`, fullPage: true })
  }
  await page.getByRole('link', { name: 'August 2013 1' }).click()
  await page.getByRole('link', { name: records[2].title }).waitFor()
  assert.equal(await page.getByRole('link', { name: records[0].title }).count(), 0)
  await page.getByRole('link', { name: records[2].title }).click()
  await page.getByRole('heading', { name: records[2].title, exact: true }).waitFor()
  await page.getByRole('link', { name: 'SB Resolutions', exact: true }).click()
  await page.getByRole('searchbox', { name: 'Search resolutions' }).fill('Calamity')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByRole('link', { name: records[1].title }).waitFor()
  assert.equal(await page.getByRole('link', { name: records[0].title }).count(), 0)
  await page.getByRole('searchbox', { name: 'Search resolutions' }).fill('unmatched-keyword')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByText('No matching resolutions', { exact: true }).waitFor()

  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(base + '/admin/news')
  await page.getByText(records[0].title, { exact: true }).waitFor({ timeout: 5000 })
  const resolutionList = page.waitForRequest(request => new URL(request.url()).searchParams.get('type') === 'resolution' && request.url().includes('/api/admin/news'))
  await page.getByRole('combobox', { name: 'Filter by content type' }).selectOption('resolution')
  await resolutionList
  await page.getByRole('button', { name: 'Add resolution', exact: true }).click()
  await page.getByLabel(/^Content type/).locator('option[value="resolution"]:checked').waitFor({ state: 'attached' })
  await page.screenshot({ path: 'artifacts/resolutions/admin-start.png', fullPage: true })
  assert.equal(await page.getByLabel('Content type').inputValue(), 'resolution')
  await page.getByLabel('Title', { exact: true }).fill('Resolution on community facilities')
  await page.getByLabel('Short excerpt', { exact: true }).fill('Approved community facilities resolution.')
  await page.getByRole('button', { name: 'Upload document', exact: true }).waitFor()
  await page.getByLabel('Choose document files').setInputFiles([
    { name: 'Resolution.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') },
    { name: 'Supporting notes.docx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK') },
  ])
  await page.locator(`[contenteditable="true"] a[data-news-media="${pdfId}"]`).waitFor()
  await page.locator(`[contenteditable="true"] a[data-news-media="${docId}"]`).waitFor()
  assert.deepEqual(uploadGrants.map(({ context, contentType }) => [context, contentType]), [
    ['news', 'application/pdf'],
    ['news', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ])
  await page.getByLabel('Publication date', { exact: true }).fill('2013-09-25T09:00')
  await page.getByRole('combobox', { name: /^Status/ }).selectOption('published')
  await page.screenshot({ path: 'artifacts/resolutions/admin-editor.png', fullPage: true })
  await page.getByRole('button', { name: 'Publish changes', exact: true }).click()
  await page.getByRole('heading', { name: 'Content', exact: true }).waitFor()
  await page.getByText('Resolution on community facilities', { exact: true }).waitFor()
  assert.ok(writes.some(body => body.content_type === 'resolution' && body.status === 'published'))
  const saved = records.find(item => item.id === 'new-resolution')
  assert.equal(saved.show_in_news, false)
  assert.equal(saved.show_in_upcoming, false)
  assert.equal(saved.show_on_homepage, false)
  await page.goto(base + '/resolutions')
  await page.getByRole('link', { name: saved.title }).waitFor()
  await page.getByRole('link', { name: saved.title }).click()
  await page.getByRole('heading', { name: saved.title }).waitFor()
  await page.getByRole('link', { name: 'Supporting notes.docx' }).waitFor()
  assert.equal(await page.locator('.resolution-pdf-frame').getAttribute('src'), `/api/news/${saved.slug}?attachment=${pdfId}`)
  await page.getByRole('link', { name: 'SB Resolutions', exact: true }).click()

  noRecords = true
  await page.reload()
  await page.getByText('No resolutions published yet', { exact: true }).waitFor()
  noRecords = false
  fail = true
  await page.reload()
  await page.getByText('We could not load the resolutions. Please try again.', { exact: true }).waitFor()
  fail = false
  await page.getByRole('button', { name: /try again/i }).click()
  await page.getByRole('link', { name: saved.title }).waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS: content manager listing, PDF and DOCX uploads and publication, public resolution preview and links, archive search and recovery, desktop/mobile layout (mocked APIs).')
} finally {
  await browser?.close()
  await server.close()
  await fs.unlink(fixture)
}
