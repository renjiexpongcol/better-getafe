import crypto from 'node:crypto'
import express from 'express'
import { initializeServices } from '../../server/src/services/initialization.js'
import { analyzeBarangayGeoMetadata } from '../../server/src/services/aiManagement.js'
import { closeDatabaseConnection } from '../../server/src/services/database.js'
import { closeRedis } from '../../server/src/infrastructure/redis/redisClient.js'
import { closeConfigStore } from '../../server/src/config/DatabaseSettingsProvider.js'
import { withOptionalWork } from '../../server/src/services/optionalWork.js'

const token = String(process.env.AI_SERVICE_TOKEN || '')
if (Buffer.byteLength(token) < 32) throw new Error('AI_SERVICE_TOKEN must contain at least 32 characters.')

const app = express()
app.disable('x-powered-by')
app.use(express.json({ limit: '2mb', strict: true }))
app.get('/health/live', (_req, res) => res.status(200).json({ status: 'ok', service: 'ai' }))
app.post('/internal/geography/analyze', async (req, res) => {
  res.set('Cache-Control', 'no-store, private')
  const supplied = String(req.get('authorization') || '').replace(/^Bearer\s+/i, '')
  const expectedBytes = Buffer.from(token)
  const suppliedBytes = Buffer.from(supplied)
  if (expectedBytes.length !== suppliedBytes.length || !crypto.timingSafeEqual(expectedBytes, suppliedBytes)) {
    return res.status(401).json({ error: 'Internal service authentication required.' })
  }
  const { filename, features, actor } = req.body || {}
  if (typeof filename !== 'string' || filename.length > 255 || !Array.isArray(features) || features.length > 100 || !actor || typeof actor.id !== 'string' || actor.id.length > 128) {
    return res.status(422).json({ error: 'Geographic analysis request is invalid.' })
  }
  try {
    const result = await withOptionalWork(() => analyzeBarangayGeoMetadata({ filename, features }, { id: actor.id, ip: String(actor.ip || '').slice(0, 100) }))
    return res.json(result)
  } catch (error) {
    return res.status(error.status || 503).json({ error: error.status ? error.message : 'Geographic analysis is unavailable.' })
  }
})
app.use((error, _req, res, _next) => {
  if (error?.type === 'entity.too.large') return res.status(413).json({ error: 'Geographic analysis request is too large.' })
  if (error?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Geographic analysis request is invalid.' })
  return res.status(500).json({ error: 'AI service request failed.' })
})

await initializeServices()
const port = Number(process.env.AI_SERVICE_PORT || 8081)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('AI_SERVICE_PORT must be a valid TCP port.')
const server = app.listen(port, '0.0.0.0', () => console.info(JSON.stringify({ event: 'service_ready', service: 'ai', port })))
server.requestTimeout = 30000
server.headersTimeout = 10000
server.keepAliveTimeout = 5000

let closing = false
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
  if (closing) return
  closing = true
  server.close(() => {
    Promise.allSettled([closeDatabaseConnection(), closeRedis(), closeConfigStore()]).finally(() => process.exit(0))
  })
  setTimeout(() => process.exit(1), 35000).unref()
})
