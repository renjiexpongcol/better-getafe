import crypto from 'node:crypto';
import redis, { isRedisReady } from '../infrastructure/redis/redisClient.js';
import { redisKeys } from '../infrastructure/redis/redisKeys.js';
import {recoveryJobsAllowed} from '../database/workerRecovery.js';

export async function incrementCounter(name, id, ttlSeconds = 86400) {
  if (!isRedisReady()) return null;
  const key = redisKeys.counter(name, id);
  try {
    const value = await redis.incr(key);
    if (value === 1) await redis.expire(key, ttlSeconds);
    return value;
  } catch { return null; }
}

export async function withRedisLock(resource, ttlMs, work) {
  if (!isRedisReady()) throw Object.assign(new Error('Redis lock unavailable; operation was not started.'), { code: 'DEPENDENCY_UNAVAILABLE', status: 503 });
  const key = redisKeys.lock(resource);
  const token = crypto.randomUUID();
  if (await redis.set(key, token, { NX: true, PX: ttlMs }) !== 'OK') return { acquired: false };
  try { return { acquired: true, value: await work() }; }
  finally {
    await redis.eval("if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) else return 0 end", { keys: [key], arguments: [token] }).catch(() => {});
  }
}

export async function claimIdempotency(id, ttlSeconds = 86400) {
  if (!isRedisReady()) throw Object.assign(new Error('Redis idempotency store unavailable; operation was not started.'), { code: 'DEPENDENCY_UNAVAILABLE', status: 503 });
  return (await redis.set(redisKeys.idempotency(id), 'processing', { NX: true, EX: ttlSeconds })) === 'OK';
}

export async function enqueueEmail(message, { priority = message?.priority || 'normal' } = {}) {
  if (!isRedisReady()) throw Object.assign(new Error('Email queue unavailable.'), { code: 'DEPENDENCY_UNAVAILABLE', status: 503 });
  const queueName = priority === 'high' ? 'email:high' : priority === 'low' ? 'email:low' : 'email';
  const queueKey = redisKeys.queue(queueName);
  const job = { id: crypto.randomUUID(), attempts: 0, message };
  const accepted = await redis.eval("local length=redis.call('LLEN',KEYS[1]); if length>=tonumber(ARGV[1]) then return 0 end; return redis.call('RPUSH',KEYS[1],ARGV[2])", { keys: [queueKey], arguments: ['1000', JSON.stringify(job)] });
  if (Number(accepted) !== 1) throw new Error('Email queue is full.');
  globalThis.getafeMetrics ||= Object.create(null);
  globalThis.getafeMetrics.job_queued = (globalThis.getafeMetrics.job_queued || 0) + 1;
  globalThis.getafeMetrics.email_queued = (globalThis.getafeMetrics.email_queued || 0) + 1;
  // Vercel does not run the persistent local worker. Start a bounded,
  // waitUntil-backed drain as soon as work is queued so Hobby's daily cron is
  // only a recovery path, not the normal email delivery mechanism.
  if (process.env.VERCEL === '1') {
    try {
      const { kickEmailJobs } = await import('./serverlessJobs.js');
      kickEmailJobs();
    } catch (error) {
      const code = /^[A-Z0-9_]{2,48}$/.test(String(error?.code || '')) ? error.code : 'EMAIL_DRAIN_UNAVAILABLE';
      console.warn(JSON.stringify({ event: 'email_queue_drain_kick_failed', code }));
    }
  }
  return job.id;
}

let emailWorkerTimer;
let emailWorkerTask = null;
let emailWorkerStopping = false;
const processingKey = () => redisKeys.queue('email:processing');
const retryKey = () => redisKeys.queue('email:retry');
const queueKeysByPriority = () => [redisKeys.queue('email:high'), redisKeys.queue('email'), redisKeys.queue('email:low')];
let emailDependencyLogAt = 0;
function emailDependencyFailure() {
  if (Date.now() - emailDependencyLogAt < 60000) return;
  emailDependencyLogAt = Date.now();
  console.warn(JSON.stringify({ event: 'email_queue_unavailable', code: 'DEPENDENCY_UNAVAILABLE' }));
}
export function startEmailWorker(send, onFailure = undefined, canRun = () => true) {
  if (emailWorkerTimer) return;
  globalThis.getafeMetrics ||= Object.create(null);
  emailWorkerStopping = false;
  emailWorkerTimer = setInterval(() => {
    if (emailWorkerTask || emailWorkerStopping || !canRun()) return;
    emailWorkerTask = processEmailJob(send, onFailure).catch(error => {
      // Includes delivery callbacks and queue bookkeeping, not only SMTP.
      console.error(JSON.stringify({ event: 'email_worker_failed', code: error?.code || error?.name }));
    }).finally(() => { emailWorkerTask = null; });
  }, 500);
  emailWorkerTimer.unref?.();
}
export async function recoverEmailJobs() {
  if (!isRedisReady() || !await recoveryJobsAllowed()) return 0;
  // Only reclaim expired leases. A second Fluid invocation must not steal a
  // message another invocation is currently delivering. Legacy jobs receive
  // a grace lease on first observation, rather than immediate replay.
  return Number(await redis.eval(`
    local recovered=0
    local items=redis.call('LRANGE',KEYS[1],0,99)
    for _,item in ipairs(items) do
      local expiry=redis.call('ZSCORE',KEYS[3],item)
      if not expiry then redis.call('ZADD',KEYS[3],ARGV[2],item)
      elseif tonumber(expiry)<=tonumber(ARGV[1]) then
        if redis.call('LREM',KEYS[1],1,item)==1 then redis.call('LPUSH',KEYS[2],item); recovered=recovered+1 end
        redis.call('ZREM',KEYS[3],item)
      end
    end
    return recovered`, {keys:[processingKey(),redisKeys.queue('email'),redisKeys.queue('email:leases')],arguments:[String(Date.now()),String(Date.now()+120000)]}));
}

export async function stopEmailWorker() {
  emailWorkerStopping = true;
  clearInterval(emailWorkerTimer);
  emailWorkerTimer = null;
  await emailWorkerTask;
}

export async function processEmailJob(send, onFailure) {
  globalThis.getafeMetrics ||= Object.create(null);
    try{if(!await recoveryJobsAllowed())return;}catch{emailDependencyFailure();return;}
    if (!isRedisReady()) return;
    let raw;
    try {
      raw = await redis.eval(`
        local due=redis.call('ZRANGEBYSCORE',KEYS[1],0,ARGV[1],'LIMIT',0,1)
        local raw=nil
        if #due>0 and redis.call('ZREM',KEYS[1],due[1])==1 then raw=due[1] end
        if not raw then for i=4,#KEYS do raw=redis.call('RPOP',KEYS[i]); if raw then break end end end
        if raw then redis.call('LPUSH',KEYS[2],raw); redis.call('ZADD',KEYS[3],ARGV[2],raw) end
        return raw`, {keys:[retryKey(),processingKey(),redisKeys.queue('email:leases'),...queueKeysByPriority()],arguments:[String(Date.now()),String(Date.now()+120000)]});
    } catch { emailDependencyFailure(); return; }
    if (!raw) return false;
    let job;
    try {
      job = JSON.parse(raw);
      await send(job.message, job);
      await redis.multi().lRem(processingKey(), 1, raw).zRem(redisKeys.queue('email:leases'),raw).exec();
      globalThis.getafeMetrics.job_completed = (globalThis.getafeMetrics.job_completed || 0) + 1;
    } catch (error) {
      if (!job) {
        await redis.eval(`if redis.call('LREM',KEYS[1],1,ARGV[1])==1 then
          redis.call('RPUSH',KEYS[2],ARGV[1]); redis.call('LTRIM',KEYS[2],-1000,-1); redis.call('EXPIRE',KEYS[2],2592000) end
          redis.call('ZREM',KEYS[3],ARGV[1]); return 1`, {keys:[processingKey(),redisKeys.queue('email:dead'),redisKeys.queue('email:leases')],arguments:[raw]});
        console.error(JSON.stringify({ event: 'email_job_dead_letter', code: 'INVALID_JOB_JSON' }));
        return true;
      }
      job.attempts = (job.attempts || 0) + 1;
      globalThis.getafeMetrics.job_failed = (globalThis.getafeMetrics.job_failed || 0) + 1;
      const due = Date.now() + Math.min(300_000, 1000 * 2 ** job.attempts + Math.floor(Math.random() * 500));
      // Persist the next state before removing the processing record, in one
      // Redis transaction. An outage cannot discard the only copy of a job.
      const moved = await redis.eval(`
        if redis.call('LREM',KEYS[1],1,ARGV[1])==0 then return 0 end
        redis.call('ZREM',KEYS[4],ARGV[1])
        if tonumber(ARGV[3])<5 then redis.call('ZADD',KEYS[2],ARGV[4],ARGV[2])
        else redis.call('RPUSH',KEYS[3],ARGV[2]); redis.call('LTRIM',KEYS[3],-1000,-1); redis.call('EXPIRE',KEYS[3],2592000) end
        return 1`, { keys: [processingKey(), retryKey(), redisKeys.queue('email:dead'), redisKeys.queue('email:leases')], arguments: [raw, JSON.stringify(job), String(job.attempts), String(due)] });
      if (job.attempts >= 5 && Number(moved) === 1) {
        await onFailure?.(job.message, job, error);
        console.error(JSON.stringify({ event: 'email_job_dead_letter', job_id: job.id, attempts: job.attempts }));
      }
    }

  return true;
}

export async function drainEmailJobs(send, onFailure, { limit = 2, budgetMs = 20000 } = {}) {
  let processed = 0;
  const deadline = Date.now() + Math.min(40000, Math.max(1000, budgetMs));
  while (processed < Math.min(100, limit) && Date.now() < deadline) {
    if (!await processEmailJob(send, onFailure)) break;
    processed++;
  }
  return processed;
}
