import { createClient } from 'redis'

export async function createRegistryRedis(config) {
  const client = createClient({ url: config.redisUrl.href, socket: { connectTimeout: 5000, reconnectStrategy: retries => retries >= 3 ? new Error('Redis connection unavailable.') : Math.min(retries * 250, 1000) } })
  client.on('error', error => console.error(JSON.stringify({ event: 'getafe_pass_redis_error', code: error?.code || 'unknown' })))
  await client.connect()
  return client
}
