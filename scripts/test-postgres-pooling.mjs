import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

const pools = [];
const attachedPools = [];
class Pool {
  constructor(options) { this.options = options; this.closed = false; pools.push(this); }
  query(...args) { assert.equal(this.closed, false); return this.queryOperation?.(...args) ?? Promise.resolve({ rows: [{ ok: 1 }] }); }
  connect(...args) { assert.equal(this.closed, false); return this.connectOperation?.(...args) ?? Promise.resolve({ release() {} }); }
  async end() { assert.equal(this.closed, false); this.closed = true; }
}
mock.module('pg', { defaultExport: { Pool } });
mock.module('@vercel/functions', { namedExports: { attachDatabasePool: pool => attachedPools.push(pool) } });
mock.module('../server/src/config/deployment.js', { namedExports: { deployment: { serverless: true } } });
const { acquirePostgresPool } = await import('../server/src/services/postgresPool.js');

test('CMS, resident and settings leases share bounded connections without premature shutdown', async () => {
  const options = { connectionString: 'postgresql://fixture.invalid', ssl: { rejectUnauthorized: true } };
  const cms = acquirePostgresPool({ ...options, max: 100 });
  const resident = acquirePostgresPool({ ...options, application_name: 'resident' });
  const settings = acquirePostgresPool(options);
  assert.equal(pools.length, 1);
  assert.deepEqual(attachedPools, [pools[0]]);
  assert.equal(cms.options.max, 1);
  assert.equal(cms.options.idleTimeoutMillis, 1000);
  assert.equal(cms.options.connectionTimeoutMillis, 5000);
  await cms.end();
  await cms.end();
  assert.equal((await resident.query('SELECT 1')).rows[0].ok, 1);
  await resident.end();
  assert.equal(pools[0].closed, false);
  await settings.end();
  assert.equal(pools[0].closed, true);
  const replacement = acquirePostgresPool(options);
  assert.equal(pools.length, 2);
  assert.deepEqual(attachedPools, pools);
  await replacement.end();
});

test('a temporary Supabase session limit is retried for checkout and query', async () => {
  const pool = acquirePostgresPool({ connectionString: 'postgresql://capacity-fixture.invalid' });
  const capacityError = Object.assign(new Error('(EMAXCONNSESSION) max clients reached in session mode'), { code: 'XX000' });
  let connects = 0, queries = 0;
  pool.sharedTarget.connectOperation = async () => {
    if (++connects === 1) throw capacityError;
    return { release() {} };
  };
  pool.sharedTarget.queryOperation = async () => {
    if (++queries === 1) throw capacityError;
    return { rows: [{ ok: 1 }] };
  };
  try {
    const client = await pool.connect();
    client.release();
    assert.equal((await pool.query('SELECT 1')).rows[0].ok, 1);
    assert.equal(connects, 2);
    assert.equal(queries, 2);
  } finally { await pool.end(); }
});

test('session capacity retries are bounded and do not retry unrelated database errors', async () => {
  const pool = acquirePostgresPool({ connectionString: 'postgresql://bounded-capacity-fixture.invalid' });
  let attempts = 0;
  const capacityError = Object.assign(new Error('(EMAXCONNSESSION) max clients reached in session mode'), { code: 'XX000' });
  pool.sharedTarget.connectOperation = async () => { attempts++; throw capacityError; };
  try {
    await assert.rejects(pool.connect(), error => error === capacityError);
    assert.equal(attempts, 5);
    for (const error of [Object.assign(new Error('internal error'), { code: 'XX000' }), Object.assign(new Error('authentication failed'), { code: '28P01' })]) {
      attempts = 0;
      pool.sharedTarget.queryOperation = async () => { attempts++; throw error; };
      await assert.rejects(pool.query('SELECT 1'), actual => actual === error);
      assert.equal(attempts, 1);
    }
  } finally { await pool.end(); }
});
