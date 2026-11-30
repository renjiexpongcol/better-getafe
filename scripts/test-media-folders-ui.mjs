import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { chromium } from 'playwright'

const name = `__media-folders-fixture-${process.pid}.jsx`
const fixture = path.resolve('artifacts', name)
await fs.mkdir('artifacts/media-folders', { recursive: true })
await fs.writeFile(fixture, `
  import React from 'react'; import {createRoot} from 'react-dom/client';
  import {MediaFolderBrowser} from '/src/components/MediaFolderBrowser.jsx';
  import '/src/index.css'; import '/src/pages/admin/AdminDashboard.css';
  createRoot(document.getElementById('root')).render(<main className="cms citizen-portal admin-portal portal-v2" style={{display:'block'}}><section className="media-library"><div className="cms-title"><h1>Media Library</h1></div><MediaFolderBrowser kind="all" /></section></main>);
`)
const server = await createServer({ configFile: false, plugins: [react(), {
  name: 'media-folders-fixture', configureServer(vite) {
    vite.middlewares.use(async (req, res, next) => {
      if (req.url !== '/__media-folders') return next()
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
  const errors = [], created = [], folders = new Set(['media/2026', 'media/2026/11'])
  let fail = false
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/auth/csrf') return route.fulfill({ json: { token: 'fixture' } })
    if (url.pathname === '/api/media/folders') {
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON()
        created.push(body)
        assert.equal(route.request().headers()['x-csrf-token'], 'fixture')
        if (fail) return route.fulfill({ status: 422, json: { error: 'Choose a valid folder name.' } })
        const folder = `${body.parent}/${body.name.trim()}`
        folders.add(folder)
        return route.fulfill({ status: 201, json: { folder } })
      }
      const folder = url.searchParams.get('folder') || 'media'
      return route.fulfill({ json: { root: 'media', provider: 'azure', folder,
        folders: [...folders].filter(key => key.startsWith(folder + '/') && !key.slice(folder.length + 1).includes('/')),
        items: [], next: null, rootFiles: false,
      } })
    }
    return route.fulfill({ json: {} })
  })
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/__media-folders`)
  await page.getByRole('button', { name: '2026', exact: true }).click()
  await page.getByRole('button', { name: 'New folder', exact: true }).click()
  await page.getByLabel('Folder name', { exact: true }).fill('Events')
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true)
    await page.screenshot({ path: `artifacts/media-folders/create-${width}.png`, fullPage: true })
  }
  await page.getByLabel('Folder name', { exact: true }).press('Enter')
  await page.locator('[aria-current="page"]').filter({ hasText: 'Events' }).waitFor()
  assert.deepEqual(created[0], { parent: 'media/2026', name: 'Events' })
  await page.getByRole('button', { name: '2026', exact: true }).click()
  await page.getByRole('button', { name: 'Events', exact: true }).waitFor()
  await page.getByRole('button', { name: 'New folder', exact: true }).click()
  await page.getByLabel('Folder name', { exact: true }).fill('Cancel me')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  assert.equal(await page.getByLabel('Folder name', { exact: true }).count(), 0)
  assert.equal(created.length, 1)
  await page.getByRole('button', { name: 'New folder', exact: true }).click()
  await page.getByLabel('Folder name', { exact: true }).fill('bad/name')
  fail = true
  await page.getByRole('button', { name: 'Create folder', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: 'Choose a valid folder name.' }).waitFor()
  assert.equal(await page.getByLabel('Folder name', { exact: true }).inputValue(), 'bad/name')
  fail = false
  await page.getByLabel('Folder name', { exact: true }).fill('Recovered')
  await page.getByRole('button', { name: 'Create folder', exact: true }).click()
  await page.locator('[aria-current="page"]').filter({ hasText: 'Recovered' }).waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS: nested folder creation, CSRF, refreshed listing, cancellation, error recovery, desktop and mobile layout.')
} finally {
  await browser?.close()
  await server.close()
  await fs.unlink(fixture)
}
