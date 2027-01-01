import { logger } from './logger.js';
import pg from 'pg';
import { attachDatabasePool } from '@vercel/functions';
import { deployment } from '../config/deployment.js';
import { isSessionCapacityError } from './dependencyFailures.js';

const pools = new Map();
export function getPoolStatistics() {
  const result = { pools: pools.size, connections: 0, idle: 0, waiting: 0 };
  for (const { pool } of pools.values()) {
    result.connections += pool.totalCount || 0;
    result.idle += pool.idleCount || 0;
    result.waiting += pool.waitingCount || 0;
  }
  return result;
}
const SESSION_CAPACITY_RETRY_DELAYS_MS = [150, 300, 600, 1000];

async function withSessionCapacityRetry(operation) {
  for (let attempt = 0; ; attempt++) {
    try { return await operation(); }
    catch (error) {
      const delay = SESSION_CAPACITY_RETRY_DELAYS_MS[attempt];
      if (delay === undefined || !isSessionCapacityError(error)) throw error;
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}

// Settings, CMS and resident repositories target the same database. A lease
// keeps retiring one resource from closing the pool used by the other two.
// Separate pools would let one process take every session the pooler allows.
export function acquirePostgresPool(options, { separate = false } = {}) {
  if (separate) return new pg.Pool(options);
  const normalized = deployment.serverless ? {
    ...options, max: 1, idleTimeoutMillis: 1000, allowExitOnIdle: true,
    connectionTimeoutMillis: 5000, query_timeout: 10000,
    application_name: 'getafe-portal',
  } : { ...options, allowExitOnIdle: false, application_name: 'getafe-portal' };
  // Limits saved in the admin portal apply to a new pool, never to a shared one.
  const limits = deployment.serverless ? [] : [normalized.max, normalized.idleTimeoutMillis, normalized.connectionTimeoutMillis, normalized.query_timeout].map(Number);
  const identity = JSON.stringify([normalized.connectionString, normalized.ssl, ...limits]);
  let entry = pools.get(identity);
  if (!entry) {
    entry = { pool: new pg.Pool(normalized), leases: 0 };
    // Fluid can suspend before pg's idle timer fires. Keep the instance alive
    // until idle clients are released instead of stranding database sessions.
    if (deployment.serverless) attachDatabasePool(entry.pool);
    // Record only the non-secret project reference, never the connection URL.
    const databaseUrl = new URL(normalized.connectionString);
    const projectRef = decodeURIComponent(databaseUrl.username).split('.').at(-1);
    if (/^[a-z0-9]{20}$/.test(projectRef)) logger.debug('database_pool_created', { project_ref: projectRef });
    pools.set(identity, entry);
  }
  entry.leases++;
  let released = false;
  const lease = {
    sharedTarget: entry.pool,
    options: entry.pool.options,
    query: (...args) => typeof args.at(-1) === 'function'
      ? entry.pool.query(...args)
      : withSessionCapacityRetry(() => entry.pool.query(...args)),
    connect: (...args) => typeof args.at(-1) === 'function'
      ? entry.pool.connect(...args)
      : withSessionCapacityRetry(() => entry.pool.connect(...args)),
    on: (...args) => { entry.pool.on(...args); return lease; },
    async end() {
      if (released) return;
      released = true;
      if (--entry.leases === 0) {
        pools.delete(identity);
        await entry.pool.end();
      }
    },
  };
  return lease;
}
