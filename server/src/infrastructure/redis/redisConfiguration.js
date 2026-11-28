export function resolveRedisConfiguration(env = process.env) {
  const primary = String(env.MY_REDIS_REDIS_URL || '').trim();
  const legacy = String(env.REDIS_URL || '').trim();
  // The Vercel Marketplace variable is authoritative. REDIS_URL is retained
  // only as a migration fallback; a stale legacy value cannot invalidate a
  // valid managed connection.
  const value = primary || legacy;
  if (!value) return Object.freeze({ enabled: false, url: null, source: 'unconfigured' });
  let url;
  try { url = new URL(value); } catch { throw new Error('MY_REDIS_REDIS_URL must be a valid Redis URL.'); }
  if (['localhost', '127.0.0.1', '::1', 'redis', 'getafe-redis'].includes(url.hostname.toLowerCase())) {
    throw new Error('MY_REDIS_REDIS_URL must point to the Vercel-managed Redis service, not a local Redis server.');
  }
  if (!['redis:', 'rediss:'].includes(url.protocol) || !url.hostname || !url.password || url.hash || url.search) {
    throw new Error('MY_REDIS_REDIS_URL must be an authenticated redis:// or rediss:// URL.');
  }
  // Native Marketplace variables can use redis:// even when the same endpoint
  // supports TLS. Upgrade on Vercel; never retry with plaintext if TLS fails.
  if(env.VERCEL==='1'&&url.protocol==='redis:'){if(!url.port)url.port='6379';url.protocol='rediss:';}
  return Object.freeze({ enabled: true, url: env.VERCEL==='1'?url.toString():value, source: primary ? 'MY_REDIS_REDIS_URL' : 'REDIS_URL' });
}
