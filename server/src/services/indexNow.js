import { logger } from './logger.js';
import { sqlText, tableRepository } from '../database/tableRepository.js';
import crypto from 'node:crypto';
import { articlePath } from '../../../src/seo/siteMetadata.js';
import { config } from '../config/index.js';
import { retainBackgroundTask } from './backgroundTask.js';
import { getCmsPool } from './database.js';

// IndexNow tells Bing and the other participating search engines that a public
// page was published, updated or removed. See docs/BING_SEO.md.
//
// The key proves that the sender controls this website, so the protocol
// requires it to be readable at /<key>.txt. It is still kept in the
// environment and out of logs, so it can be replaced without a code change.
const ENDPOINT = 'https://api.indexnow.org/indexnow';
const KEY_PATTERN = /^[A-Za-z0-9-]{8,128}$/;
const BATCH_SIZE = 1000; // The protocol allows 10,000 addresses a request.
const MAX_ATTEMPTS = 12;
const REQUEST_TIMEOUT_MS = 10_000;
const QUICK_RETRY_MS = [1500, 4000];
const KICK_INTERVAL_MS = 5 * 60_000;
// Undefined table and insufficient privilege: migration 078 is not applied.
const LOG_UNAVAILABLE = new Set(['42P01', '42501']);

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const logEvent = (event, details) => logger[details.success ? 'info' : 'warn'](event, details);

// Content is compared, so saving a page without changing it announces nothing.
export function changedPages(before, after) {
  const read = pages => new Map(pages.filter(page => page?.path).map(page => [page.path, JSON.stringify(page.content ?? null)]));
  const now = read(after);
  // The earlier state could not be read: report the current pages.
  if (!before) return [...now.keys()].map(path => ({ path, reason: 'updated' }));
  const old = read(before);
  return [
    ...[...now].filter(([path, content]) => old.get(path) !== content).map(([path]) => ({ path, reason: old.has(path) ? 'updated' : 'published' })),
    ...[...old.keys()].filter(path => !now.has(path)).map(path => ({ path, reason: 'removed' })),
  ];
}

// Drafts and posts scheduled for later are not public, so they have no page.
export function articlePages(articles, now = Date.now()) {
  return (articles || []).filter(article => article?.status === 'published' && article.slug && article.published_at && new Date(article.published_at).getTime() <= now)
    .map(article => ({
      path: articlePath(article),
      content: [article.title, article.excerpt, article.content, article.featured_image, article.event_start_at, article.event_end_at, article.event_location, article.event_performer, article.event_price],
    }));
}

export function createIndexNow({ env = process.env, getOrigin = () => config.get('general.url'), getPool = getCmsPool, request = (...args) => fetch(...args), pause = wait, retain = retainBackgroundTask } = {}) {
  let nextKickAt = 0;

  const key = () => {
    const value = String(env.INDEXNOW_KEY || '').trim();
    return KEY_PATTERN.test(value) ? value : null;
  };
  const origin = () => {
    try {
      const url = new URL(getOrigin());
      return url.protocol === 'https:' && !url.hostname.endsWith('.vercel.app') && url.hostname.includes('.') ? url.origin : null;
    } catch { return null; }
  };
  // Only the live website may announce pages: a preview shows unfinished work.
  const enabled = () => env.VERCEL_ENV === 'production' && Boolean(key() && origin());

  function toItems(changes) {
    const items = new Map();
    for (const { path, reason } of changes) {
      if (typeof path !== 'string' || !/^\/(?!\/)/.test(path) || /^\/(?:api|admin|app|auth)(?:\/|$)/.test(path)) continue;
      const url = new URL(path, origin());
      if (url.origin === origin() && url.href.length <= 2048) items.set(url.href, { url: url.href, reason });
    }
    return [...items.values()];
  }

  // Resolves with the outcome instead of throwing, so it can always be logged.
  async function submit(urls) {
    let outcome;
    for (let tries = 1; tries <= QUICK_RETRY_MS.length + 1; tries += 1) {
      try {
        const response = await request(ENDPOINT, {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
          body: JSON.stringify({ host: new URL(origin()).host, key: key(), keyLocation: `${origin()}/${key()}.txt`, urlList: urls }),
        });
        await response.body?.cancel?.().catch(() => {});
        // 202 means accepted while the search engine still checks the key.
        const ok = response.status === 200 || response.status === 202;
        const retryAfter = Number(response.headers?.get?.('retry-after'));
        outcome = { ok, status: response.status, tries, error: ok ? null : `HTTP_${response.status}`, retryAfterMs: Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 86_400) * 1000 : 0 };
        if (response.status < 500) return outcome;
      } catch (error) {
        outcome = { ok: false, status: null, tries, error: error?.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK_ERROR', retryAfterMs: 0 };
      }
      if (tries <= QUICK_RETRY_MS.length) await pause(QUICK_RETRY_MS[tries - 1]);
    }
    return outcome;
  }

  async function enqueue(items) {
    const pool = await getPool();
    // Search engines ask for ten minutes between updates of the same page. New
    // and removed pages are significant changes and do not wait.
    await pool.execute(`INSERT INTO indexnow_submissions AS queued (id,url,reason,next_attempt_at)
      SELECT item.id,item.url,item.reason,CASE WHEN item.reason='updated' THEN GREATEST(CURRENT_TIMESTAMP,COALESCE(
        (SELECT MAX(sent.submitted_at) FROM indexnow_submissions sent WHERE sent.url=item.url)+INTERVAL '10 minutes',CURRENT_TIMESTAMP)) ELSE CURRENT_TIMESTAMP END
      FROM unnest(?::text[],?::text[],?::text[]) AS item(id,url,reason)
      ON CONFLICT (url) WHERE status='pending' DO UPDATE SET reason=EXCLUDED.reason`,
    [items.map(() => crypto.randomUUID()), items.map(item => item.url), items.map(item => item.reason)]);
  }

  // Claimed rows are hidden for five minutes, so two servers never send the
  // same page, and a server that stops halfway leaves its rows to be retried.
  async function drain() {
    const pool = await getPool();
    const totals = { submitted: 0, waiting: 0, failed: 0 };
    for (;;) {
      const [claimed] = await pool.execute(`UPDATE indexnow_submissions SET next_attempt_at=CURRENT_TIMESTAMP+INTERVAL '5 minutes'
        WHERE id IN (SELECT id FROM indexnow_submissions WHERE status='pending' AND next_attempt_at<=CURRENT_TIMESTAMP
          ORDER BY next_attempt_at LIMIT ${BATCH_SIZE} FOR UPDATE SKIP LOCKED) RETURNING id,url,attempts`);
      if (!claimed.length) return totals;
      const outcome = await submit(claimed.map(row => row.url));
      const refused = [400, 422].includes(outcome.status);
      const [updated] = await pool.execute(`UPDATE indexnow_submissions SET attempts=attempts+?::int,http_status=?::int,last_error=?,last_attempt_at=CURRENT_TIMESTAMP,
          submitted_at=CASE WHEN ?::boolean THEN CURRENT_TIMESTAMP ELSE submitted_at END,
          status=CASE WHEN ?::boolean THEN 'submitted' WHEN ?::boolean OR attempts+?::int>=${MAX_ATTEMPTS} THEN 'failed' ELSE 'pending' END,
          next_attempt_at=CURRENT_TIMESTAMP+GREATEST(?::int*INTERVAL '1 second',LEAST(INTERVAL '12 hours',INTERVAL '10 minutes'*power(2,LEAST(attempts,8))))
        WHERE id=ANY(?::text[]) RETURNING status`,
      [outcome.tries, outcome.status, outcome.error, outcome.ok, outcome.ok, refused, outcome.tries, Math.ceil(outcome.retryAfterMs / 1000), claimed.map(row => row.id)]);
      for (const row of updated) totals[row.status === 'pending' ? 'waiting' : row.status] += 1;
      logEvent('indexnow_submission', { urls: claimed.length, status: outcome.status, success: outcome.ok, attempts: outcome.tries, code: outcome.error });
      // The search engine is refusing or unreachable; the rest can wait.
      if (!outcome.ok) return totals;
    }
  }

  async function deliver(changes) {
    const items = toItems(changes);
    if (!items.length) return;
    try { await enqueue(items); }
    catch (error) {
      if (!LOG_UNAVAILABLE.has(error?.code)) throw error;
      const outcome = await submit(items.slice(0, BATCH_SIZE).map(item => item.url));
      logEvent('indexnow_submission', { urls: items.length, status: outcome.status, success: outcome.ok, attempts: outcome.tries, code: outcome.error, stored: false });
      return;
    }
    await drain();
  }

  // Posts given a future publication date become public without anyone saving
  // them again, so recently published ones that were never announced are added.
  async function queueScheduledArticles() {
    const pool = await getPool();
    const recent = await tableRepository(pool, 'news').find({ select: ['slug', 'content_type', 'status', 'published_at'], where: [{ status: 'published' }, sqlText`published_at<=CURRENT_TIMESTAMP`, sqlText`published_at>CURRENT_TIMESTAMP-INTERVAL '3 days'`] });
    const items = toItems(articlePages(recent).map(page => ({ path: page.path, reason: 'published' })));
    if (!items.length) return;
    const known = await tableRepository(pool, 'indexnow_submissions').find({ select: ['url'], distinct: true, where: [sqlText`url=ANY(${items.map(item => item.url)}::text[])`, sqlText`reason<>'removed'`, sqlText`created_at>CURRENT_TIMESTAMP-INTERVAL '4 days'`] });
    const announced = new Set(known.map(row => row.url));
    const missing = items.filter(item => !announced.has(item.url));
    if (missing.length) await enqueue(missing);
  }

  async function runJob({ cleanup = false } = {}) {
    if (!enabled()) return { skipped: true };
    try {
      await queueScheduledArticles();
      const totals = await drain();
      if (cleanup) await tableRepository(await getPool(), 'indexnow_submissions').delete([sqlText`status<>'pending'`, sqlText`created_at<CURRENT_TIMESTAMP-INTERVAL '180 days'`]);
      return totals;
    } catch (error) {
      if (LOG_UNAVAILABLE.has(error?.code)) return { skipped: true };
      throw error;
    }
  }

  return {
    enabled,
    runJob,
    // Announcing a page must never delay or break the save that changed it.
    // Returns null when the earlier state is unknown.
    async snapshot(readPages) {
      if (!enabled()) return [];
      try { return await readPages(); } catch { return null; }
    },
    // readPages runs after the response. `listing` adds pages that show the
    // changed ones, for example /news for an article.
    announce(before, readPages, listing = () => []) {
      if (!enabled()) return undefined;
      return retain((async () => {
        const changes = changedPages(before, await readPages());
        if (changes.length) await deliver([...listing(changes).map(path => ({ path, reason: 'updated' })), ...changes]);
      })());
    },
    // Visits resume waiting submissions, so a retry does not need the daily job.
    kick() {
      if (Date.now() < nextKickAt || !enabled()) return undefined;
      nextKickAt = Date.now() + KICK_INTERVAL_MS;
      return retain(runJob());
    },
    isKeyFile: pathname => Boolean(key()) && pathname === `/${key()}.txt`,
    key,
    async status() {
      if (!key()) return { provider: 'IndexNow (Bing)', status: 'unconfigured', checkedAt: null, reason: 'Add INDEXNOW_KEY to the production environment in Vercel to tell search engines about new pages.' };
      if (!enabled()) return { provider: 'IndexNow (Bing)', status: 'disabled', checkedAt: null, reason: 'Only the live website tells search engines about its pages.' };
      try {
        const submissions = await tableRepository(await getPool(), 'indexnow_submissions').find({ select: ['url', 'reason', 'status', 'http_status', 'attempts', 'last_error', 'created_at', 'last_attempt_at', 'submitted_at'], order: sqlText`COALESCE(last_attempt_at,created_at) DESC,id`, take: 25 });
        const latest = submissions.find(row => row.last_attempt_at);
        return {
          provider: 'IndexNow (Bing)', status: !latest ? 'unverified' : latest.status === 'submitted' ? 'healthy' : 'degraded',
          checkedAt: latest?.last_attempt_at || null, submissions,
          ...(latest ? {} : { reason: 'No page has been submitted yet. Publish or update a page to start.' }),
        };
      } catch (error) {
        return { provider: 'IndexNow (Bing)', status: 'degraded', checkedAt: null, reason: LOG_UNAVAILABLE.has(error?.code) ? 'Pages are submitted, but the log needs database migration 078.' : 'The submission log is temporarily unavailable.' };
      }
    },
  };
}

export const indexNow = createIndexNow();
export const sectionPages = changes => [...new Set(changes.map(({ path }) => `/${path.split('/')[1]}`))];
