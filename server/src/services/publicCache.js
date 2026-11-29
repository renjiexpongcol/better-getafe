import { dangerouslyDeleteByTag } from '@vercel/functions';

export function publicCacheHeaders(res, tag, seconds = 30) {
  // Browser always revalidates; only explicitly public DTOs enter the CDN.
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  res.setHeader('Vercel-CDN-Cache-Control', `public, s-maxage=${seconds}`);
  res.setHeader('Vercel-Cache-Tag', tag);
}
export async function purgePublicCache(tag) {
  if (process.env.VERCEL !== '1') return true;
  try { await dangerouslyDeleteByTag(tag); return true; }
  catch {
    // Database save already committed. Keep its result and surface the purge
    // failure to operators; short CDN TTL bounds propagation during an outage.
    console.warn(JSON.stringify({ event: 'cdn_purge_failed', tag }));
    globalThis.getafeMetrics ||= Object.create(null);
    globalThis.getafeMetrics.cdn_purge_error = (globalThis.getafeMetrics.cdn_purge_error || 0) + 1;
    return false;
  }
}
