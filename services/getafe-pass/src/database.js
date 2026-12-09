import { readFileSync } from 'node:fs'
import { Pool } from 'pg'

export function createRegistryPool(config, PoolClass = Pool) {
  const connectionUrl = new URL(config.databaseUrl)
  const sslMode = connectionUrl.searchParams.get('sslmode')
  connectionUrl.searchParams.delete('sslmode')
  connectionUrl.searchParams.delete('sslrootcert')
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(connectionUrl.hostname)
  if (!config.local && sslMode !== 'verify-full') throw new Error('Registry database TLS must verify the server hostname and certificate.')
  const ssl = loopback && config.local ? undefined : {
    rejectUnauthorized: true,
    ...(config.databaseCaFile ? { ca: readFileSync(config.databaseCaFile, 'utf8') } : {}),
  }
  const pool = new PoolClass({
    connectionString: connectionUrl.href,
    ...(ssl ? { ssl } : {}),
    max: 5,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10000,
    query_timeout: 8000,
    statement_timeout: 8000,
    idle_in_transaction_session_timeout: 8000,
    application_name: `getafe-pass-${config.environment}`,
  })
  pool.on('error', error => console.error(JSON.stringify({ event: 'getafe_pass_database_pool_error', code: error?.code || 'unknown' })))
  return pool
}
