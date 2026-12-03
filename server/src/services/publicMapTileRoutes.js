import { publicCacheHeaders } from './publicCache.js'

const tileOrigin = 'https://tile.openstreetmap.org'
const isTileCoordinate = (value, zoom) => Number.isSafeInteger(value) && value >= 0 && value < 2 ** zoom

export function installPublicMapTileRoutes(app) {
  app.get('/api/map/tiles/:z/:x/:y.png', async (req, res) => {
    const zoom = Number(req.params.z)
    const x = Number(req.params.x)
    const y = Number(req.params.y)
    if (!Number.isInteger(zoom) || zoom < 0 || zoom > 19 || !isTileCoordinate(x, zoom) || !isTileCoordinate(y, zoom)) {
      return res.status(404).end()
    }

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 8000)
    try {
      const upstream = await fetch(`${tileOrigin}/${zoom}/${x}/${y}.png`, {
        headers: { Accept: 'image/png', Referer: 'https://getafe.gov.ph/', 'User-Agent': 'BetterGetafeMunicipalMap/1.0 (+https://getafe.gov.ph/)' },
        redirect: 'error',
        signal: controller.signal,
      })
      const contentType = upstream.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
      const declaredLength = Number(upstream.headers.get('content-length'))
      if (!upstream.ok || contentType !== 'image/png' || (Number.isFinite(declaredLength) && declaredLength > 1_000_000)) {
        return res.status(502).set('Cache-Control', 'no-store').end()
      }
      const image = Buffer.from(await upstream.arrayBuffer())
      if (!image.length || image.length > 1_000_000) return res.status(502).set('Cache-Control', 'no-store').end()
      publicCacheHeaders(res, 'openstreetmap-tiles', 86400)
      return res.status(200).set({ 'Content-Type': 'image/png', 'Content-Length': String(image.length), 'X-Content-Type-Options': 'nosniff' }).send(image)
    } catch {
      return res.status(502).set('Cache-Control', 'no-store').end()
    } finally {
      clearTimeout(timeout)
    }
  })
}
