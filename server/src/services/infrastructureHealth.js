import { sqlText, tableRepository } from '../database/tableRepository.js';
import { config } from '../config/index.js';
import { deployment } from '../config/deployment.js';
import { getCmsPool } from './database.js';
import { isRedisReady, redisConfig } from '../infrastructure/redis/redisClient.js';
import { storageHealth } from './storage.js';
import { emailHealth } from './email.js';
import { systemStatus } from './runtimeConfiguration.js';
import { resourceStatus } from './resourceStatus.js';
import { indexNow } from './indexNow.js';
import { getPoolStatistics } from './postgresPool.js';

// Status comes from actual checks or persisted heartbeats, never credential
// presence alone. No connection URLs, provider errors or secrets are returned.
export async function infrastructureStatus() {
  const now = new Date().toISOString();
  let workers = { status: 'unavailable', reason: 'Worker heartbeat has not been verified.' };
  let scheduledTasks = { status: 'unavailable', reason: 'Scheduled execution has not been verified.' };
  try {
    const pool = await getCmsPool();
    if (!deployment.serverless) {
      const [row] = await tableRepository(pool, 'managed_worker_state').find({ select: [sqlText`heartbeat_at AS heartbeat`], where: { id: true } });
      const recent = row?.heartbeat && Date.now() - new Date(row.heartbeat).getTime() < 60000;
      workers = { provider: 'external Node worker', status: recent ? 'healthy' : 'unavailable', checkedAt: row?.heartbeat || null };
    }
    const runs = await tableRepository(pool, 'scheduled_job_runs').find({ select: ['name', 'status', 'updated_at'], order: { updated_at: 'DESC' }, take: 10 });
    if (deployment.serverless) {
      const latest = runs.find(row => ['notifications','knowledge','integrations'].includes(row.name));
      const recent = latest?.updated_at && Date.now() - new Date(latest.updated_at).getTime() < 26 * 3600000;
      workers = { provider: 'Bounded function batches', status: !latest ? 'unverified' : latest.status === 'succeeded' && recent ? 'healthy' : 'degraded',
        checkedAt: latest?.updated_at || null, reason: 'Durable queues resume on authenticated triggers. Hobby cron is a daily fallback.' };
    }
    scheduledTasks = { provider: 'Vercel Cron', status: !runs.length ? 'unconfigured' : runs[0].status === 'succeeded' && Date.now() - new Date(runs[0].updated_at).getTime() < 48 * 3600000 ? 'healthy' : 'degraded', checkedAt: runs[0]?.updated_at || null };
  } catch { /* Unapplied job migration is visible as unavailable. */ }
  return {
    resources: resourceStatus(getPoolStatistics()),
    application: { provider: deployment.serverless ? 'Vercel Node.js' : 'Node.js', status: config.available ? 'healthy' : 'degraded', checkedAt: now },
    redis: { provider: 'Vercel Marketplace Redis', status: redisConfig.source === 'invalid' ? 'unavailable' : !redisConfig.enabled ? 'unconfigured' : isRedisReady() ? 'healthy' : 'unavailable', checkedAt: now },
    authentication: { provider: 'Redis session registry', status: isRedisReady() ? 'healthy' : 'unavailable', checkedAt: now },
    storage: { ...systemStatus.storage, ...storageHealth() },
    email: { ...systemStatus.email, ...emailHealth() },
    ai: { provider: 'OpenAI', status: config.get('features.ai') ? 'unconfigured' : 'disabled', reason: 'Use AI Management for provider verification.' },
    backgroundJobs: workers, scheduledTasks,
    searchUpdates: await indexNow.status(),
  };
}
