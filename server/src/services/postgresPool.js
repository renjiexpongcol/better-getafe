import pg from 'pg';
import { deployment } from '../config/deployment.js';

const pools = new Map();
const SESSION_CAPACITY_RETRY_DELAYS_MS = [150, 300, 600, 1000];

function isSessionCapacityError(error) {
  return error?.code === 'EMAXCONNSESSION'
    || /max clients reached in session mode/i.test(String(error?.message || ''));
}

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
export function acquirePostgresPool(options, { separate = false } = {}) {
  if (!deployment.serverless || separate) return new pg.Pool(options);
  const normalized = {
    ...options, max: 1, idleTimeoutMillis: 1000, allowExitOnIdle: true,
    connectionTimeoutMillis: 5000, query_timeout: 10000,
    application_name: 'getafe-portal',
  };
  const identity = JSON.stringify([normalized.connectionString, normalized.ssl]);
  let entry = pools.get(identity);
  if (!entry) {
    entry = { pool: new pg.Pool(normalized), leases: 0 };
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
