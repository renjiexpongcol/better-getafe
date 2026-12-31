import test from 'node:test';
import assert from 'node:assert/strict';
import { drainEserviceOutbox } from '../server/src/services/eserviceRoutes.js';
import { expandKnowledgeRebuild } from '../server/src/services/knowledgeRebuild.js';
import { runServerlessJob } from '../server/src/services/serverlessJobs.js';
import { withOptionalWork } from '../server/src/services/optionalWork.js';
import { splitStatisticsSelection, mergeStatisticsResponses } from '../src/services/statisticsBatches.js';

test('outbox commits a fenced lease before nested notification work', async () => {
  const operations = [];
  let claimed = false;
  const engine = {
    transaction() { throw new Error('An outbox delivery must not hold a DB transaction.'); },
    async read(sql, parameters) {
      operations.push({ sql, parameters });
      if (sql.includes('RETURNING')) {
        if (claimed) return [];
        claimed = true;
        return [{ id: 'synthetic-event', attempts: 2, user_id: 'synthetic-user', event_type: 'request_update' }];
      }
      return [];
    },
  };
  const processed = await drainEserviceOutbox(engine, { allowed: async () => true, runtime: async () => ({}),
    notify: async () => { assert.equal(claimed, true); }, queue: async () => ({ status: 'queued' }) });
  assert.equal(processed, 1);
  assert.match(operations[0].sql, /FOR UPDATE SKIP LOCKED/);
  assert.match(operations[1].sql, /"delivered_at" = CURRENT_TIMESTAMP.*"attempts" = \?/);
  assert.deepEqual(operations[1].parameters, ['synthetic-event',2]);
});
test('knowledge rebuild persists bounded continuations instead of indexing all records', async () => {
  const inserted = [];
  const pool = { execute: async (sql, values) => {
    if (sql.startsWith('SELECT')) { assert.match(sql, /LIMIT 51/); return [Array.from({ length: 51 }, (_, i) => ({ id: `record-${String(i).padStart(3,'0')}` }))]; }
    inserted.push(...JSON.parse(values[2])); return [[]];
  } };
  assert.deepEqual(await expandKnowledgeRebuild(pool, { source_key: 'published_news_updates', source_record_id: '*' }), { queued: 51, continuation: true });
  assert.equal(inserted.filter(row => row.operation === 'sync').length, 50);
  assert.equal(inserted.at(-1).id, '*:record-049');
});
test('the scheduled knowledge worker drains more than three batches while work remains', async () => {
  let remaining = 25;
  const result = await runServerlessJob('knowledge', {
    recovery: async () => true,
    lock: async (_name, _duration, callback) => ({ acquired: true, value: await callback() }),
    importModule: async path => path.endsWith('aiManagement.js')
      ? { isAiOperationEnabled: async () => true }
      : { processAiKnowledgeJobs: async limit => { const processed = Math.min(limit, remaining); remaining -= processed; return processed; } },
  });
  assert.equal(result.processed, 25);
  assert.equal(remaining, 0);
});
test('optional AI concurrency sheds excess work and releases capacity on error', async () => {
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  const requests = Array.from({ length: 3 }, () => withOptionalWork(() => waiting));
  await assert.rejects(withOptionalWork(async () => 4), error => error.status === 503);
  release(); await Promise.all(requests);
  await assert.rejects(withOptionalWork(async () => { throw new Error('provider outage'); }), /provider outage/);
  assert.equal(await withOptionalWork(async () => 'recovered'), 'recovered');
});
test('large dataset selections are transferred in bounded batches without losing rows', () => {
  const request = { selection: { geography: Array.from({ length: 100 }, (_,i) => String(i)), year: Array.from({ length: 100 }, (_,i) => String(i)) } };
  const batches = splitStatisticsSelection(request);
  assert.equal(batches.length, 2);
  assert.equal(batches.reduce((sum, batch) => sum + batch.selection.geography.length * batch.selection.year.length, 0), 10000);
  const result = mergeStatisticsResponses(batches.map((_, i) => ({ data: { rows: [{ id: i }], total: 1 }, cache: 'HIT' })));
  assert.equal(result.data.rows.length, 2);
  assert.equal(result.data.total, 2);
});
