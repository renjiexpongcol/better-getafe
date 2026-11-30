import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { inspectRuntimeDatabase, supportsCoreRuntime } from '../server/src/database/readiness.js';
import { withRequestScope, requestMemo } from '../server/src/services/requestScope.js';

const manifest = { catalog: { tables: [{ name: 'news' }] }, migrations: [{ version: '001.sql', checksum: 'one' }] };
test('reviewed optional migrations can remain pending without disabling core services', () => {
  const report = { state: 'outdated', pendingMigrations: ['060_civictech_discord_delivery.sql'], identity: { instance: 'verified-installation' } };
  assert.equal(supportsCoreRuntime(report), true);
  const philAtlasPending = { ...report, pendingMigrations: ['065_enable_philatlas_barangay_fallback.sql'] };
  assert.equal(supportsCoreRuntime(philAtlasPending), true);
  assert.equal(supportsCoreRuntime({ ...philAtlasPending, missingObjects: [{ kind: 'tables', name: 'users' }] }), false);
  assert.equal(supportsCoreRuntime({ ...philAtlasPending, state: 'inconsistent_migrations' }), false);
  assert.equal(supportsCoreRuntime({ ...report, pendingMigrations: ['056_restrict_browser_database_access.sql'] }), false);
  assert.equal(supportsCoreRuntime({ ...report, pendingMigrations: ['062_emergency_hotlines.sql'], missingObjects: [{kind:'tables',name:'emergency_agencies'}] }), true);
  assert.equal(supportsCoreRuntime({ ...report, missingObjects: [{ name: 'users' }] }), false);
  assert.equal(supportsCoreRuntime({ ...report, missingObjects: [{ kind: 'columns', table: 'civictech_requests', name: 'discord_notification_status' }] }), true);
  assert.equal(supportsCoreRuntime({ ...report, runtimeRole: { ready: false } }), false);
});
test('request memoization isolates concurrent users and retries rejected reads', async () => {
  let calls = 0;
  const run = user => withRequestScope({}, {}, async () => {
    const loader = async () => { calls++; await new Promise(done => setTimeout(done, 5)); return user; };
    return Promise.all([requestMemo('account', loader), requestMemo('account', loader)]);
  });
  assert.deepEqual(await Promise.all([run('resident-a'), run('resident-b')]), [['resident-a','resident-a'],['resident-b','resident-b']]);
  assert.equal(calls, 2);
  await withRequestScope({}, {}, async () => {
    await assert.rejects(requestMemo('failure', async () => { throw new Error('outage'); }), /outage/);
    assert.equal(await requestMemo('failure', async () => 'recovered'), 'recovered');
  });
});
test('runtime readiness uses two bounded queries and detects identity/history problems', async () => {
  let queries = [];
  const snapshot = { instance: 'installation', migrations: [{ version: '001.sql', checksum: 'one' }] };
  const client = { query: async sql => {
    queries.push(sql);
    return { rows: sql.includes('pg_class') ? ['news','schema_migrations','getafe_database_identity'].map(name => ({ name })) : [snapshot] };
  } };
  assert.equal((await inspectRuntimeDatabase(client, manifest)).state, 'healthy');
  assert.equal(queries.length, 2);
  assert.ok(queries.every(sql => !/pg_get_functiondef|pg_get_constraintdef|pg_get_viewdef|CREATE|ALTER/i.test(sql)));
  snapshot.migrations[0].checksum = 'changed';
  assert.equal((await inspectRuntimeDatabase(client, manifest)).state, 'inconsistent_migrations');
  snapshot.migrations = [];
  assert.equal((await inspectRuntimeDatabase(client, manifest)).state, 'outdated');
});

const values = new Map();
let commands = 0, ready = true;
const redis = {
  eval: async (_sql, { keys, arguments: args }) => { commands++; const version = values.get(keys[0]) || '0'; return [version, values.get(args[0] + version + args[1]) || null]; },
  get: async key => { commands++; return values.get(key) || null; },
  set: async (key, value) => { commands++; values.set(key, value); return 'OK'; },
  del: async key => { commands++; values.delete(key); },
  incr: async key => { commands++; values.set(key, String(Number(values.get(key) || 0) + 1)); },
};
mock.module('../server/src/infrastructure/redis/redisClient.js', { defaultExport: redis, namedExports: { isRedisReady: () => ready, redisPrefix: 'efficiency-fixture' } });
mock.module('../server/src/services/redisInfrastructure.js', { namedExports: { withRedisLock: async (_key, _ttl, work) => ({ acquired: true, value: await work() }) } });
const { cacheService } = await import('../server/src/services/cacheService.js');
const { redisKeys } = await import('../server/src/infrastructure/redis/redisKeys.js');

test('cache hit requires one Redis command and long resources cannot collide', async () => {
  values.clear();
  await cacheService.set('news', 'item', { title: 'published' });
  commands = 0;
  assert.deepEqual(await cacheService.get('news', 'item'), { title: 'published' });
  assert.equal(commands, 1);
  assert.notEqual(redisKeys.cache('news', 'x'.repeat(200) + 'a'), redisKeys.cache('news', 'x'.repeat(200) + 'b'));
});
test('invalidation during a loader cannot reintroduce an unpublished response', async () => {
  values.clear();
  let resolve, started;
  const entered = new Promise(done => { started = done; });
  const pending = cacheService.getOrSet('news', 'race', () => { started(); return new Promise(done => { resolve = done; }); });
  await entered;
  await cacheService.invalidate('news');
  resolve({ title: 'old' });
  await pending;
  assert.equal(await cacheService.get('news', 'race'), null);
  assert.equal(await cacheService.getOrSet('news', 'race', async () => 'new'), 'new');
});
test('concurrent requests share one loader; loader rejection never triggers a second read', async () => {
  values.clear();
  let calls = 0;
  const loader = async () => { calls++; await new Promise(done => setTimeout(done, 5)); return 42; };
  assert.deepEqual(await Promise.all(Array.from({ length: 40 }, () => cacheService.getOrSet('concurrency', 'one', loader))), Array(40).fill(42));
  assert.equal(calls, 1);
  calls = 0;
  await assert.rejects(cacheService.getOrSet('concurrency', 'error', async () => { calls++; throw new Error('loader failed'); }), /loader failed/);
  assert.equal(calls, 1);
});
test('cache deletion uses the current version and optional Redis failure still coalesces', async () => {
  values.clear();
  await cacheService.invalidate('delete');
  await cacheService.set('delete', 'one', 1);
  await cacheService.del('delete', 'one');
  assert.equal(await cacheService.get('delete', 'one'), null);
  ready = false;
  let calls = 0;
  try { await Promise.all(Array.from({ length: 20 }, () => cacheService.getOrSet('offline', 'one', async () => { calls++; return 1; }))); }
  finally { ready = true; }
  assert.equal(calls, 1);
});
