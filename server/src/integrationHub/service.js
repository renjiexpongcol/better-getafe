import { sqlIncrement, sqlNow, tableRepository } from '../database/tableRepository.js';
import crypto from 'node:crypto';
import { registry, connector, validateConfiguration, validateCredentials, webhookEvent, executeConnector } from './registry.js';
import { CredentialVault, HubError, safeCode, retryDelay, hash } from './security.js';
import { HubRepository } from './repository.js';
import { GoogleAuthorization } from './oauth.js';

export class IntegrationHub {
  constructor({ repository = new HubRepository(), vault = new CredentialVault(), env = process.env, execute = executeConnector, oauth } = {}) {
    this.repo = repository; this.vault = vault; this.env = env; this.execute = execute;
    this.oauth = oauth || new GoogleAuthorization(repository, vault, { env });
  }
  async overview() {
    const [installations, usage, worker] = await Promise.all([this.repo.list(), this.repo.usage(), this.repo.workerHealth()]);
    const alerts = installations.flatMap(installation => {
      const sample = usage.find(row => row.installation_id === installation.id), messages = [];
      if (['failed','degraded'].includes(installation.status)) messages.push('Connection needs attention');
      if (sample?.requests >= 5 && sample.failed / sample.requests * 100 >= (installation.configuration.failureAlertPercent || 50)) messages.push('Failure threshold reached');
      if (sample?.requests >= (installation.configuration.dailyRequestLimit || 1000) * .8) messages.push('Approaching daily execution limit');
      return messages.map(message => ({ installationId: installation.id, connectorId: installation.connector_id, message }));
    });
    return { catalog: registry, installations, usage, worker, alerts, stats: Object.fromEntries(['configured','connected','disconnected','degraded','failed','disabled','pending_authorization'].map(status => [status, installations.filter(row => row.status === status).length])), billing: 'Usage measurements only; provider billing and quotas are unavailable.' };
  }
  async configure(connectorId, configuration, actor) {
    validateConfiguration(connectorId, configuration, this.env);
    return this.repo.transaction(async db => {
      await db.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get(`getafe-integration-config:${connectorId}`);
      const existing = await db.prepare('SELECT * FROM integration_installations WHERE connector_id=? FOR UPDATE').get(connectorId);
      if (existing?.connector_id === 'google-calendar' && existing.credential) await this.oauth.revoke(this.vault.open(existing.id, existing.credential));
      const row = await db.prepare(`INSERT INTO integration_installations(id,connector_id,configuration,created_by) VALUES (?,?,?,?)
        ON CONFLICT(connector_id) DO UPDATE SET configuration=EXCLUDED.configuration,credential=NULL,enabled=FALSE,status='disconnected',revision=integration_installations.revision+1,updated_at=now()
        RETURNING id`).get(crypto.randomUUID(), connectorId, JSON.stringify(configuration), actor);
      await tableRepository(db, 'integration_jobs').update({ installation_id: row.id, status: 'queued' }, { status: 'cancelled', finished_at: sqlNow });
      await tableRepository(db, 'integration_oauth_states').delete({ installation_id: row.id });
      await this.repo.audit(db, row.id, actor, 'configuration.saved');
      return row;
    });
  }
  async credentials(id, value, actor) {
    return this.repo.transaction(async db => {
      const installation = await db.prepare('SELECT * FROM integration_installations WHERE id=? FOR UPDATE').get(id);
      if (!installation) throw new HubError('installation_not_found', 404);
      validateCredentials(installation.connector_id, value);
      if (installation.connector_id === 'google-calendar' && installation.credential) await this.oauth.revoke(this.vault.open(id, installation.credential));
      const status = installation.connector_id === 'google-calendar' ? 'disconnected' : 'configured';
      await tableRepository(db, 'integration_installations').update({ id }, { credential: JSON.stringify(this.vault.seal(id, value)), enabled: status === 'configured', status, revision: sqlIncrement(1), failures: 0, circuit_until: null, updated_at: sqlNow });
      await tableRepository(db, 'integration_oauth_states').delete({ installation_id: id });
      await this.repo.audit(db, id, actor, 'credentials.rotated');
      return { saved: true };
    });
  }
  async action(id, action, actor, key) {
    return this.repo.transaction(async db => {
      const row = await db.prepare('SELECT * FROM integration_installations WHERE id=? FOR UPDATE').get(id);
      if (!row) throw new HubError('installation_not_found', 404);
      if (action === 'test') {
        if (!row.enabled || !row.credential) throw new HubError('connector_disabled', 409);
        if (!connector(row.connector_id).operations.includes('test_connection')) throw new HubError('health_check_not_supported', 409);
        const job = await this.repo.enqueue(db, row, 'test_connection', key, actor);
        await this.repo.audit(db, id, actor, 'connection.test_queued'); return job;
      }
      if (!['disable', 'disconnect'].includes(action)) throw new HubError('invalid_action', 400);
      // Revocation must succeed before deleting custody; on failure retain credentials for recovery.
      if (action === 'disconnect' && row.connector_id === 'google-calendar' && row.credential) await this.oauth.revoke(this.vault.open(id, row.credential));
      await db.prepare('UPDATE integration_installations SET enabled=FALSE,status=?,credential=CASE WHEN ? THEN NULL ELSE credential END,revision=revision+1,updated_at=now() WHERE id=?').run(action === 'disable' ? 'disabled' : 'disconnected', action === 'disconnect', id);
      await db.prepare("UPDATE integration_jobs SET status='cancelled',finished_at=now() WHERE installation_id=? AND status IN ('queued','running')").run(id);
      await tableRepository(db, 'integration_oauth_states').delete({ installation_id: id });
      await this.repo.audit(db, id, actor, `connector.${action}`);
      return { saved: true };
    });
  }
  async retry(jobId, actor) {
    return this.repo.transaction(async db => {
      const found = await tableRepository(db, 'integration_jobs').findOne({ select: ['installation_id'], where: { id: jobId } });
      if (!found) throw new HubError('job_not_found', 404);
      const installation = await db.prepare('SELECT * FROM integration_installations WHERE id=? FOR UPDATE').get(found.installation_id);
      const job = await db.prepare('SELECT * FROM integration_jobs WHERE id=? FOR UPDATE').get(jobId);
      if (job.status !== 'dead' || !installation.enabled || installation.revision !== job.revision || !['provider_network','provider_timeout','provider_rate_limit','provider_unavailable','worker_recovery_exhausted'].includes(job.error_code)) throw new HubError('job_not_retryable', 409);
      await tableRepository(db, 'integration_jobs').update({ id: jobId }, { status: 'queued', attempts: 0, error_code: null, available_at: sqlNow, finished_at: null });
      await this.repo.audit(db, installation.id, actor, 'job.retry'); return { queued: true };
    });
  }
  async webhook(provider, raw, headers) {
    if (provider !== 'municipal-events') throw new HubError('unknown_webhook_provider', 404);
    if (!Buffer.isBuffer(raw) || raw.length > 65536) throw new HubError('invalid_webhook_payload', 400);
    return this.repo.transaction(async db => {
      const row = await db.prepare('SELECT * FROM integration_installations WHERE connector_id=? FOR UPDATE').get(provider);
      if (!row?.enabled || !row.credential) throw new HubError('connector_disabled', 409);
      const event = webhookEvent(raw, headers, this.vault.open(row.id, row.credential), row.configuration);
      const old = await tableRepository(db, 'integration_webhook_events').findOne({ select: ['payload_hash'], where: { installation_id: row.id, external_id: event.eventId } });
      if (old) { if (old.payload_hash !== hash(raw)) throw new HubError('event_id_conflict', 409); return { accepted: true, duplicate: true }; }
      const job = await this.repo.enqueue(db, row, 'receive_webhook', `webhook:${hash(event.eventId)}`, null);
      await tableRepository(db, 'integration_webhook_events').insert({ installation_id: row.id, external_id: event.eventId, payload_hash: hash(raw), event: JSON.stringify(event), job_id: job.id });
      return { accepted: true, jobId: job.id };
    });
  }
  async run(job, signal) {
    return this.repo.transaction(async db => {
      // One installation lock serializes executions, refresh, rotation and disconnect.
      const installation = await db.prepare('SELECT * FROM integration_installations WHERE id=? FOR UPDATE').get(job.installation_id);
      const current = await db.prepare('SELECT * FROM integration_jobs WHERE id=? FOR UPDATE').get(job.id);
      if (!current || current.status !== 'running' || current.lease_token !== job.lease_token) return;
      if (!installation.enabled || installation.revision !== job.revision) {
        await tableRepository(db, 'integration_jobs').update({ id: job.id }, { status: 'cancelled', finished_at: sqlNow }); return;
      }
      const usage = await db.prepare("SELECT count(*)::integer AS requests FROM integration_executions WHERE installation_id=? AND created_at>now()-interval '24 hours'").get(installation.id);
      if (usage.requests >= (installation.configuration.dailyRequestLimit || 1000)) {
        await db.prepare("UPDATE integration_jobs SET status='queued',available_at=now()+interval '1 hour',attempts=attempts-1,lease_until=NULL,error_code='daily_limit_reached' WHERE id=?").run(job.id);
        return;
      }
      const start = Date.now(); let result, error;
      try {
        let credentials = this.vault.open(installation.id, installation.credential);
        if (installation.connector_id === 'google-calendar') {
          credentials = await this.oauth.refresh(installation, credentials);
          await tableRepository(db, 'integration_installations').update({ id: installation.id }, { credential: JSON.stringify(this.vault.seal(installation.id, credentials)) });
        }
        result = await this.execute(installation, credentials, job.operation, { env: this.env, signal });
      } catch (failure) { error = failure; }
      const code = error ? safeCode(error) : null, retry = error?.retryable && job.attempts < connector(installation.connector_id).retryPolicy.attempts;
      await tableRepository(db, 'integration_executions').insert({ id: crypto.randomUUID(), job_id: job.id, installation_id: installation.id, correlation_id: job.id, outcome: error ? 'failed' : 'succeeded', error_code: code, latency_ms: Date.now() - start, bytes: result?.bytes || 0, attempt: job.attempts });
      await tableRepository(db, 'integration_jobs').update({ id: job.id }, { status: error ? retry ? 'queued' : 'dead' : 'succeeded', error_code: code, available_at: new Date(Date.now() + (retry ? Math.max(retryDelay(job.attempts), error.retryAfterMs || 0) : 0)).toISOString(), lease_until: null, finished_at: retry ? null : new Date().toISOString() });
      const failures = error ? installation.failures + 1 : 0;
      await db.prepare('UPDATE integration_installations SET status=?,failures=?,circuit_until=?,next_request_at=?,last_health_at=CASE WHEN ? THEN now() ELSE last_health_at END,last_success_at=CASE WHEN ? THEN now() ELSE last_success_at END WHERE id=?').run(error ? retry ? 'degraded' : 'failed' : 'connected', failures, error && failures >= 3 ? new Date(Date.now() + 60000).toISOString() : null, new Date(Date.now() + 1000).toISOString(), job.operation === 'test_connection', !error, installation.id);
      if (!error && job.operation === 'receive_webhook') await db.prepare("UPDATE integration_webhook_events SET event=jsonb_set(event,'{processingStatus}','\"processed\"'::jsonb) WHERE job_id=?").run(job.id);
    });
  }
}

export const integrationHub = new IntegrationHub();
