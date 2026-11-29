import redis, { isRedisReady } from '../infrastructure/redis/redisClient.js';
import { redisKeys } from '../infrastructure/redis/redisKeys.js';
import { withRedisLock } from './redisInfrastructure.js';
import { retainBackgroundTask } from './backgroundTask.js';
import { purgePublicCache } from './publicCache.js';

const inFlight = new Map();
const MAX_FLIGHTS = 200;
const READ = "local v=redis.call('GET',KEYS[1]) or '0'; return {v,redis.call('GET',ARGV[1]..v..ARGV[2]) or false}";
const metric = event => {
  globalThis.getafeMetrics ||= Object.create(null);
  globalThis.getafeMetrics[event] = (globalThis.getafeMetrics[event] || 0) + 1;
};
async function read(group, resource) {
  if (!isRedisReady()) return { version: null, value: null };
  try {
    const [prefix, suffix] = redisKeys.cache(group, resource, 'VERSION').split('vVERSION:');
    const [version, raw] = await redis.eval(READ, { keys: [redisKeys.cacheVersion(group)], arguments: [prefix + 'v', ':' + suffix] });
    metric(raw ? 'cache_hit' : 'cache_miss');
    return { version: String(version), value: raw ? JSON.parse(raw) : null };
  } catch { metric('cache_error'); return { version: null, value: null }; }
}
async function write(group, resource, value, seconds, version) {
  if (!isRedisReady() || version === null) return false;
  try {
    const raw = JSON.stringify(value);
    if (!raw || Buffer.byteLength(raw) > 1024 * 1024) return false;
    const ttl = Math.max(1, Math.min(86400, Math.trunc(Number(seconds) || 300)));
    await redis.set(redisKeys.cache(group, resource, version), raw, { EX: ttl });
    return true;
  } catch { metric('cache_error'); return false; }
}
function coalesce(key, work) {
  if (inFlight.has(key)) return inFlight.get(key);
  if (inFlight.size >= MAX_FLIGHTS) throw Object.assign(new Error('Cache refresh capacity reached.'), { status: 503, code: 'CACHE_BUSY' });
  const pending = Promise.resolve().then(work).finally(() => inFlight.delete(key));
  inFlight.set(key, pending);
  return pending;
}
async function load(group, resource, loader, ttl, snapshot, staleSeconds = 0) {
  return coalesce(redisKeys.cache(group, resource, snapshot.version || 'unavailable'), async () => {
    let loading;
    const loadOnce = () => loading ||= Promise.resolve().then(loader);
    const refresh = async () => {
      const value = await loadOnce();
      const now = Date.now();
      const stored = staleSeconds ? { data: value, cacheMeta: { freshUntil: now + ttl * 1000, staleUntil: now + (ttl + staleSeconds) * 1000 } } : value;
      // A concurrent invalidation must never publish old data in the new version.
      await write(group, resource, stored, ttl + staleSeconds, snapshot.version);
      return value;
    };
    if (isRedisReady() && snapshot.version !== null) {
      const lock = await withRedisLock(`cache-refresh:${group}:${resource}`, 10000, refresh).catch(error => {
        if (loading) throw error;
        return null;
      });
      if (lock?.acquired) return lock.value;
      for (const delay of [40, 80, 160]) {
        await new Promise(resolve => setTimeout(resolve, delay));
        const latest = await read(group, resource);
        if (latest.value !== null) return latest.value?.cacheMeta ? latest.value.data : latest.value;
      }
    }
    return refresh();
  });
}
export const cacheService = {
  async get(group, resource) { return (await read(group, resource)).value; },
  async set(group, resource, value, ttl = 300) {
    const snapshot = await read(group, resource);
    return write(group, resource, value, ttl, snapshot.version);
  },
  async del(group, resource) {
    if (!isRedisReady()) return false;
    try { const snapshot = await read(group, resource); await redis.del(redisKeys.cache(group, resource, snapshot.version)); return true; }
    catch { return false; }
  },
  async getOrSet(group, resource, loader, ttl = 300) {
    const snapshot = await read(group, resource);
    if (snapshot.value !== null) return snapshot.value;
    return load(group, resource, loader, ttl, snapshot);
  },
  async getOrSetNegative(group, resource, loader, ttl = 600, negativeTtl = 45) {
    const snapshot = await read(group, resource);
    if (snapshot.value !== null) return snapshot.value.negative ? null : snapshot.value.data;
    return coalesce(`negative:${redisKeys.cache(group, resource, snapshot.version || 'unavailable')}`, async () => {
      const value = await loader();
      await write(group, resource, value == null ? { negative: true } : { data: value }, value == null ? negativeTtl : ttl, snapshot.version);
      return value ?? null;
    });
  },
  async getOrSetStale(group, resource, loader, { ttlSeconds = 300, staleSeconds = 600 } = {}) {
    const snapshot = await read(group, resource);
    const entry = snapshot.value;
    if (entry?.cacheMeta && Date.now() <= entry.cacheMeta.staleUntil) {
      if (Date.now() > entry.cacheMeta.freshUntil) retainBackgroundTask(load(group, resource, loader, ttlSeconds, snapshot, staleSeconds));
      return entry.data;
    }
    return load(group, resource, loader, ttlSeconds, snapshot, staleSeconds);
  },
  async invalidate(group) {
    const purged = purgePublicCache(group);
    if (!isRedisReady()) { await purged; return false; }
    try { await redis.incr(redisKeys.cacheVersion(group)); await purged; return true; }
    catch { metric('cache_error'); return false; }
  },
};
