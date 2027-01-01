import { sqlIncrement, sqlNow, sqlText, tableRepository } from '../database/tableRepository.js';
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
  const runs = tableRepository(pool, 'scheduled_job_runs');
  const lease = { status: 'running', lease_until: sqlText`CURRENT_TIMESTAMP + INTERVAL '2 minutes'` };
  // Each statement is atomic: only one caller can add the run, and only one can take over an expired one.
  let claimed = await runs.insert({ run_key: key, name, attempts: 1, ...lease }, { conflict: ['run_key'], returning: ['attempts'] });
  if (!claimed.length) claimed = await runs.update(
    [{ run_key: key }, sqlText`status <> 'succeeded'`, sqlText`attempts < 3`, sqlText`lease_until < CURRENT_TIMESTAMP`, sqlText`available_at <= CURRENT_TIMESTAMP`],
    { ...lease, attempts: sqlIncrement(1), updated_at: sqlNow }, { returning: ['attempts'] },
  );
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
    await tableRepository(pool, 'scheduled_job_runs').update({ run_key: key }, { status: 'failed', last_error: safeCode, lease_until: sqlNow, available_at: sqlText`CURRENT_TIMESTAMP + (INTERVAL '1 minute' * power(2,attempts))`, updated_at: sqlNow });
    throw Object.assign(new Error('Scheduled job could not complete.'), { status: 503, code: safeCode });
  }
}
