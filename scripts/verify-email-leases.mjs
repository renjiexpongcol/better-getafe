// Explicit integration check: uses only a unique, disposable Redis namespace.
// No SMTP calls and no application/database records are read or written.
import { mock } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import dotenv from 'dotenv';

Object.assign(process.env, dotenv.config({ path: '.env.development.local', quiet: true }).parsed || {});
process.env.NODE_ENV = 'test';
process.env.REDIS_PREFIX = `getafe-resource-fixture-${crypto.randomUUID()}`;
delete process.env.VERCEL_ENV;
delete process.env.VERCEL;
let jobsAllowed = true;
mock.module('../server/src/database/workerRecovery.js', { namedExports: { recoveryJobsAllowed: async () => jobsAllowed } });
const { default: redis, connectRedis, closeRedis } = await import('../server/src/infrastructure/redis/redisClient.js');
const { redisKeys } = await import('../server/src/infrastructure/redis/redisKeys.js');
const { enqueueEmail, processEmailJob, recoverEmailJobs } = await import('../server/src/services/redisInfrastructure.js');
const keys = ['email','email:high','email:low','email:processing','email:retry','email:dead','email:leases'].map(redisKeys.queue);
const day = new Date().toISOString().slice(0,10);
keys.push(redisKeys.counter('ai-daily-requests',day),redisKeys.counter('ai-daily-reservations',day));
try {
  assert.equal(await connectRedis(), true);
  await enqueueEmail({ to: 'fixture@example.invalid', subject: 'Synthetic lease test', text: 'Never sent.' });
  let release, entered;
  const started = new Promise(resolve => { entered = resolve; });
  let deliveries = 0;
  const first = processEmailJob(async () => { deliveries++; entered(); await new Promise(resolve => { release = resolve; }); });
  await started;
  assert.equal(await recoverEmailJobs(), 0, 'an active delivery cannot be stolen');
  release(); await first;
  assert.equal(await redis.lLen(redisKeys.queue('email:processing')), 0);
  assert.equal(await redis.zCard(redisKeys.queue('email:leases')), 0);
  await enqueueEmail({ to: 'fixture@example.invalid', text: 'Retry fixture.' });
  await processEmailJob(async () => { throw new Error('Synthetic SMTP outage'); });
  const [retry] = await redis.zRange(redisKeys.queue('email:retry'), 0, 0);
  assert.ok(retry);
  await redis.zAdd(redisKeys.queue('email:retry'), { score: 0, value: retry });
  await processEmailJob(async () => { deliveries++; });
  assert.equal(deliveries, 2);
  const interrupted = JSON.stringify({ id: 'interrupted-fixture', attempts: 0, message: { to: 'fixture@example.invalid' } });
  await redis.lPush(redisKeys.queue('email:processing'), interrupted);
  await redis.zAdd(redisKeys.queue('email:leases'), { score: 0, value: interrupted });
  jobsAllowed = false;
  assert.equal(await recoverEmailJobs(), 0, 'restored jobs remain paused');
  jobsAllowed = true;
  assert.equal(await recoverEmailJobs(), 1);
  assert.equal(await processEmailJob(async () => { deliveries++; }), true);
  assert.equal(deliveries, 3);
  process.env.AI_DAILY_REQUEST_LIMIT = '2';
  const { reserveAiRequest } = await import('../server/src/services/aiBudget.js');
  const reservations = await Promise.allSettled(Array.from({length:3}, () => reserveAiRequest(JSON.stringify({ input: 'Synthetic fixture', max_output_tokens: 10 }))));
  assert.equal(reservations.filter(result => result.status === 'fulfilled').length,2);
  assert.equal(reservations.find(result => result.status === 'rejected').reason.status,429);
  console.log('PASS: active lease isolation, retry durability, interrupted recovery, restore approval gate, atomic AI quota; no messages sent.');
} finally {
  if (redis.isReady) await redis.del(keys);
  await closeRedis();
}
