import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { installPublicMapTileRoutes } from '../server/src/services/publicMapTileRoutes.js'
import http from 'node:http'

test('map tile endpoint validates coordinates and fetches only fixed same-origin tile paths', async () => {
  let upstreamUrl = ''
  mock.method(globalThis, 'fetch', async url => {
    upstreamUrl = String(url)
    return new Response(Buffer.from('png-test'), { headers: { 'Content-Type': 'image/png', 'Content-Length': '8' } })
  })
  const app = express()
  installPublicMapTileRoutes(app)
  const server = http.createServer(app)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const request = path => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: server.address().port, path }, response => {
      const chunks = []
      response.on('data', chunk => chunks.push(chunk))
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }))
    }).on('error', reject)
  })
  try {
    const tile = await request('/api/map/tiles/2/1/3.png')
    assert.equal(tile.status, 200)
    assert.equal(tile.headers['content-type'], 'image/png')
    assert.match(tile.headers['vercel-cdn-cache-control'], /s-maxage=86400/)
    assert.equal(tile.body.toString(), 'png-test')
    assert.equal(upstreamUrl, 'https://tile.openstreetmap.org/2/1/3.png')

    const invalid = await request('/api/map/tiles/2/4/0.png')
    assert.equal(invalid.status, 404)
    assert.equal(upstreamUrl, 'https://tile.openstreetmap.org/2/1/3.png')
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
})
