import { loadConfig } from './config.js'
import { createConfiguredVerifier } from './identityProvider.js'
import { createRegistryPool } from './database.js'
import { createRegistryRedis } from './redis.js'
import { createResidentRepository } from './registryRepository.js'
import { createGetafePassApp } from './app.js'

const config = loadConfig()
const verifyAccessToken = await createConfiguredVerifier(config, { allowInsecureLocalhost: config.local })
const pool = createRegistryPool(config)
const redis = await createRegistryRedis(config)
const residentRepository = createResidentRepository({ pool, environment: config.environment })
const app = createGetafePassApp({ config, pool, redis, verifyAccessToken, residentRepository })
const server = app.listen(config.port, '0.0.0.0', () => console.info(JSON.stringify({ event: 'getafe_pass_started', environment: config.environment, port: config.port })))

let closing = false
const close = signal => {
  if (closing) return
  closing = true
  console.info(JSON.stringify({ event: 'getafe_pass_stopping', signal }))
  server.close(async () => {
    await Promise.allSettled([pool.end(), redis.quit()])
    process.exitCode = 0
  })
  setTimeout(() => process.exit(1), 10000).unref()
}
process.on('SIGTERM', () => close('SIGTERM'))
process.on('SIGINT', () => close('SIGINT'))
