import { sqlNow, tableRepository } from '../database/tableRepository.js';
import crypto from 'node:crypto';
import { getCmsPool } from './database.js';
import { syncGetafePsgc } from './psgcSyncService.js';
import { cleanupExpiredPendingUploads } from './mediaService.js';
import { syncMunicipalCalendar } from './calendarSyncService.js';

export function authorizedCron(header, secret = process.env.CRON_SECRET) {
  if (typeof secret !== 'string' || secret.length < 32 || typeof header !== 'string') return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const supplied = Buffer.from(header);
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

export async function runScheduledJob(name, { now = new Date(), pool, work } = {}) {
  // Each waiting page has its own claim and retry time, so this job needs no
  // daily claim and may safely run more than once.
  if (name === 'indexnow') {
    const result = await (work || (async () => (await import('./indexNow.js')).indexNow.runJob({ cleanup: true })))();
    return { accepted: true, completed: true, ...result };
  }
  if (!['psgc', 'media-cleanup', 'civictech-discord', 'notifications', 'knowledge', 'integrations', 'newsletter', 'calendar'].includes(name)) throw Object.assign(new Error('Unknown job.'), { status: 404 });
  pool ||= await getCmsPool();
  const bounded = ['notifications', 'knowledge', 'integrations', 'newsletter'].includes(name);
  // Daily Hobby cron is a fallback. An existing external authenticated trigger
  // can resume bounded queues in five-minute windows without replaying a batch.
  const key = `${name}:${bounded ? Math.floor(now.getTime() / 300000) : now.toISOString().slice(0, 10)}`;
  const [claimed] = await pool.execute(`INSERT INTO scheduled_job_runs(run_key,name,status,attempts,lease_until)
    VALUES (?,?,'running',1,CURRENT_TIMESTAMP + INTERVAL '2 minutes')
    ON CONFLICT(run_key) DO UPDATE SET status='running',attempts=scheduled_job_runs.attempts+1,
      lease_until=CURRENT_TIMESTAMP+INTERVAL '2 minutes',updated_at=CURRENT_TIMESTAMP
    WHERE scheduled_job_runs.status <> 'succeeded' AND scheduled_job_runs.attempts < 3
      AND scheduled_job_runs.lease_until < CURRENT_TIMESTAMP AND scheduled_job_runs.available_at <= CURRENT_TIMESTAMP
    RETURNING attempts`, [key, name]);
  if (!claimed.length) return { accepted: false, reason: 'already_claimed_or_completed' };
  try {
    const result = await (work || (name === 'psgc'
      ? () => syncGetafePsgc({ force: true, budgetMs: 35000 })
      : ['notifications', 'knowledge', 'integrations', 'newsletter'].includes(name)
        ? async () => (await import('./serverlessJobs.js')).runServerlessJob(name)
      : name === 'calendar'
        ? () => syncMunicipalCalendar({ triggerType: 'scheduled', pool, now })
      : name === 'media-cleanup'
        ? () => cleanupExpiredPendingUploads({ limit: 100 })
        : async () => {
          const { retryCivicTechDiscordNotifications } = await import('./civictechRoutes.js');
          return retryCivicTechDiscordNotifications({ limit: 25 });
        }))();
    // Another invocation may already be draining this queue (for example, a
    // request-triggered worker). That is a successful no-op for cron: the
    // existing worker owns the lock and will process the queue.
    if (result?.busy) {
      await tableRepository(pool, 'scheduled_job_runs').update({ run_key: key }, { status: 'succeeded', last_error: null, updated_at: sqlNow });
      return { accepted: true, completed: false, reason: 'already_running' };
    }
    if (result?.paused) throw Object.assign(new Error('Scheduled job is paused.'), { code: result.reason || 'JOB_PAUSED' });
    if (result?.error || result?.failed > 0) throw Object.assign(new Error('Scheduled dependency failed.'), { code: 'DEPENDENCY_UNAVAILABLE' });
    await tableRepository(pool, 'scheduled_job_runs').update({ run_key: key }, { status: 'succeeded', last_error: null, updated_at: sqlNow });
    return { accepted: true, completed: true };
  } catch (error) {
    const safeCode = /^[A-Z][A-Z0-9_]{1,47}$/.test(String(error?.code || '')) ? error.code : 'DEPENDENCY_UNAVAILABLE';
    await pool.execute(`UPDATE scheduled_job_runs SET status='failed',last_error=?,
      lease_until=CURRENT_TIMESTAMP,available_at=CURRENT_TIMESTAMP + (INTERVAL '1 minute' * power(2,attempts)),updated_at=CURRENT_TIMESTAMP WHERE run_key=?`, [safeCode, key]);
    throw Object.assign(new Error('Scheduled job could not complete.'), { status: 503, code: safeCode });
  }
}
