import { sqlIncrement, sqlNotNull, sqlNow, sqlText, tableRepository } from '../database/tableRepository.js';
import crypto from 'node:crypto';
import { getPostgresRuntime } from '../repositories/postgresRuntime.js';
import { HubError } from './security.js';
import {recoveryJobsAllowed} from '../database/workerRecovery.js';

export class HubRepository {
  constructor(database = () => getPostgresRuntime('database')) { this.database = database; }
  async transaction(work, options) {
    const db = await this.database(); await db.exec('BEGIN', options);
    try { const result = await work(db); await db.exec('COMMIT'); return result; }
    catch (error) { await db.exec('ROLLBACK').catch(() => {}); throw error; }
  }
  async list() { return tableRepository(await this.database(), 'integration_installations').find({ select: ['id', 'connector_id', 'configuration', 'enabled', 'status', 'revision', 'last_success_at', 'last_health_at', sqlText`credential IS NOT NULL AS credentials_configured`], order: { created_at: 'ASC' } }); }
  async get(id, db) { const row = await tableRepository(db || await this.database(), 'integration_installations').findOne({ select: '*', where: { id } }); if (!row) throw new HubError('installation_not_found', 404); return row; }
  async audit(db, installationId, actor, action) { await tableRepository(db, 'integration_audit').insert({ id: crypto.randomUUID(), installation_id: installationId, actor_id: actor, action }); }
  async history(id) {
    const db = await this.database();
    await this.get(id, db);
    return { jobs: await tableRepository(db, 'integration_jobs').find({ select: ['id', 'operation', 'status', 'attempts', 'error_code', 'created_at', 'finished_at'], where: { installation_id: id }, order: { created_at: 'DESC' }, take: 50 }), audit: await tableRepository(db, 'integration_audit').find({ select: ['action', 'actor_id', 'created_at'], where: { installation_id: id }, order: { created_at: 'DESC' }, take: 50 }) };
  }
  async usage() {
    const db = await this.database();
    return tableRepository(db, 'integration_executions').find({ select: ['installation_id', sqlText`count(*)::integer AS requests`, sqlText`count(*) FILTER(WHERE outcome='succeeded')::integer AS successful`, sqlText`count(*) FILTER(WHERE outcome='failed')::integer AS failed`, sqlText`count(*) FILTER(WHERE error_code='provider_timeout')::integer AS timeouts`, sqlText`count(*) FILTER(WHERE error_code='provider_rate_limit')::integer AS rate_limits`, sqlText`count(*) FILTER(WHERE attempt>1)::integer AS retries`, sqlText`round(avg(latency_ms))::integer AS average_latency_ms`, sqlText`sum(bytes)::text AS bytes`, sqlText`max(created_at) FILTER(WHERE outcome='succeeded') AS last_success`], where: sqlText`created_at>now()-interval '24 hours'`, group: sqlText`installation_id` });
  }
  async workerHealth() { return { ready: Boolean(await tableRepository(await this.database(), 'integration_workers').findOne({ select: [sqlText`1`], where: sqlText`heartbeat_at>now()-interval '30 seconds'`, take: 1 })) }; }
  async maintenance(env = process.env) {
    const days = Math.min(3650, Math.max(1, Number(env.INTEGRATION_HISTORY_RETENTION_DAYS) || 90));
    const cutoff = new Date(Date.now() - days * 86400000).toISOString();
    return this.transaction(async db => {
      await tableRepository(db, 'integration_oauth_states').delete(sqlText`expires_at<now()`);
      await tableRepository(db, 'integration_workers').delete(sqlText`heartbeat_at<now()-interval '1 day'`);
      await tableRepository(db, 'integration_executions').delete(sqlText`created_at<${cutoff}`);
      await tableRepository(db, 'integration_webhook_events').update([sqlText`received_at<${cutoff}`, sqlText`event->>'processingStatus'='processed'`], { event: sqlText`'{"processingStatus":"expired"}'::jsonb` });
      await tableRepository(db, 'integration_jobs').delete([sqlText`status IN ('succeeded','cancelled')`, sqlText`finished_at<${cutoff}`]);
      // Keep event IDs/digests to prevent replay after payload retention expires.
      // Audit and dead-letter records require an approved records-retention policy.
    }, { waitForMigration: false });
  }
  async rotateVault(vault) {
    return this.transaction(async db => {
      const rows = await tableRepository(db, 'integration_installations').find({ select: ['id', 'credential'], where: { credential: sqlNotNull }, order: { id: 'ASC' }, lock: true });
      for (const row of rows) {
        await tableRepository(db, 'integration_installations').update({ id: row.id }, { credential: JSON.stringify(vault.seal(row.id, vault.open(row.id, row.credential))) });
        await this.audit(db, row.id, null, 'vault.key_rotated');
      }
      // Authorization verifier envelopes also need the previous key during rotation.
      const states = await tableRepository(db, 'integration_oauth_states').find({ select: ['state_hash', 'installation_id', 'verifier'], lock: true });
      for (const state of states) await tableRepository(db, 'integration_oauth_states').update({ state_hash: state.state_hash }, { verifier: JSON.stringify(vault.seal(state.installation_id, vault.open(state.installation_id, state.verifier))) });
      return rows.length;
    });
  }
  async enqueue(db, installation, operation, key, actor) {
    if (typeof key !== 'string' || !/^[\w.:-]{8,160}$/.test(key)) throw new HubError('idempotency_key_required', 400);
    const row = (await tableRepository(db, 'integration_jobs').insert({ id: crypto.randomUUID(), installation_id: installation.id, operation, idempotency_key: key, revision: installation.revision, created_by: actor }, { conflict: ['installation_id', 'idempotency_key'], returning: ['id', 'status'] }))[0];
    return row || tableRepository(db, 'integration_jobs').findOne({ select: ['id', 'status'], where: { installation_id: installation.id, idempotency_key: key } });
  }
  async claim(workerId) {
    if(!await recoveryJobsAllowed())return null;
    return this.transaction(async db => {
      await tableRepository(db, 'integration_workers').insert({ id: workerId, heartbeat_at: sqlNow }, { conflict: ['id'], overwrite: ['heartbeat_at'] });
      // Serialize claim selection globally; execution still runs independently per installation.
      const claimLock = await db.prepare('SELECT pg_try_advisory_xact_lock(782841) AS acquired').get();
      if (!claimLock.acquired) return null;
      const job = await tableRepository(db, 'integration_jobs').findOne({
        as: 'j', select: '*', join: [{ inner: 'integration_installations', as: 'i', on: sqlText`i.id=j.installation_id` }],
        where: [
          sqlText`i.enabled=TRUE`, sqlText`j.available_at<=now()`,
          sqlText`((j.status='queued' AND NOT EXISTS(SELECT 1 FROM integration_jobs r WHERE r.installation_id=j.installation_id AND r.status='running' AND r.lease_until>now())) OR (j.status='running' AND j.lease_until<now()))`,
          sqlText`(i.circuit_until IS NULL OR i.circuit_until<=now())`, sqlText`(i.next_request_at IS NULL OR i.next_request_at<=now())`,
        ],
        order: { created_at: 'ASC' }, take: 1, lock: { of: 'i', skip: true },
      });
      if (!job) return null;
      await tableRepository(db, 'integration_jobs').findOne({ select: ['id'], where: { id: job.id }, lock: true });
      if (job.attempts >= 4) { await tableRepository(db, 'integration_jobs').update({ id: job.id }, { status: 'dead', error_code: 'worker_recovery_exhausted', finished_at: sqlNow }); await tableRepository(db, 'integration_installations').update({ id: job.installation_id }, { status: 'failed' }); return null; }
      const token = crypto.randomUUID();
      await tableRepository(db, 'integration_jobs').update({ id: job.id }, { status: 'running', attempts: sqlIncrement(1), lease_token: token, lease_until: sqlText`now()+interval '60 seconds'` });
      return { ...job, attempts: job.attempts + 1, lease_token: token };
    }, { waitForMigration: false });
  }
}
