import fs from 'node:fs/promises';
import path from 'node:path';
import { acquirePostgresPool } from '../services/postgresPool.js';
import { installPoolErrorHandler } from '../services/dependencyFailures.js';
import { DATABASE_MIGRATION_FREEZE_LOCK_ID, supabaseConnectionOptions } from '../services/postgres.js';
import { sqlNow, tableRepository } from '../database/tableRepository.js';
let pool;
function postgresPool() {
  const next = acquirePostgresPool({
    ...supabaseConnectionOptions('database'),
    max: Number(process.env.DB_CONNECTION_LIMIT || 5), connectionTimeoutMillis: Number(process.env.DB_CONNECT_TIMEOUT_MS || 10000), idleTimeoutMillis: Number(process.env.DB_IDLE_TIMEOUT_MS || 60000),
    query_timeout: Number(process.env.DB_QUERY_TIMEOUT_MS || 10000),
  });
  installPoolErrorHandler(next, 'settings');
  const adapt = sql => { let i = 0; return String(sql).replace(/\?/g, () => `$${++i}`); };
  next.driver = 'postgresql';
  next.execute = async (sql, params = []) => { const result = await next.query(adapt(sql), params); return [result.rows, result]; };
  const getConnection = next.connect.bind(next);
  next.getConnection = async () => { const client = await getConnection(); client.execute = async (sql, params = []) => { const result = await client.query(adapt(sql), params); return [result.rows, result]; }; client.beginTransaction = () => client.query('BEGIN'); client.commit = () => client.query('COMMIT'); client.rollback = () => client.query('ROLLBACK'); return client; };
  return next;
}
export async function getConfigPool() {
  return pool ??= postgresPool();
}
export async function closeConfigStore() {
  const current = pool;
  pool = undefined;
  await current?.end();
}
export class DatabaseSettingsProvider {
  constructor({ file = process.env.CONFIG_LOCAL_FILE || path.resolve('data/settings.json'), poolProvider = getConfigPool } = {}) { this.file = file; this.poolProvider = poolProvider; this.pending = Promise.resolve(); }
  async readFileSettings({ storageOnly = false } = {}) {
    try {
      const settings = JSON.parse(await fs.readFile(this.file, 'utf8')).settings || {}
      // The local settings snapshot may contain deployment-specific database
      // values. Only use its storage settings as a bootstrap fallback; all
      // other categories continue to resolve from the current environment.
      return storageOnly
        ? Object.fromEntries(Object.entries(settings).filter(([key]) => key.startsWith('storage.')))
        : settings
    }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      try { return JSON.parse(await fs.readFile(path.resolve('data/cms.json'), 'utf8')).system_settings || {}; }
      catch (legacyError) { if (legacyError.code !== 'ENOENT') throw legacyError; return {}; }
    }
  }
  async read() {
    const db = await this.poolProvider();
    if (db) {
      const rows = await tableRepository(db, 'system_settings').find({ select: ['setting_key', 'value'] });
      const current=Object.fromEntries(rows.map(row=>[row.setting_key,JSON.parse(row.value)]));
      // A fresh database can exist before the saved settings have been
      // imported. Keep the configured storage credentials usable in that state.
      return rows.length ? current : await this.readFileSettings({ storageOnly: true });
    }
    return this.readFileSettings();
  }
  async history() {
    const db = await this.poolProvider();
    if (db) return tableRepository(db, 'audit_logs').find({ select: '*', order: { created_at: 'DESC' }, take: 100 });
    try { return (JSON.parse(await fs.readFile(this.file, 'utf8')).history || []).slice(-100).reverse(); }
    catch (error) { if (error.code !== 'ENOENT') throw error; return []; }
  }
  transaction(work) {
    const run = this.pending.then(async () => {
      const db = await this.poolProvider();
    if (!db) {
        let document;
        try { document = JSON.parse(await fs.readFile(this.file, 'utf8')); }
        catch (error) { if (error.code !== 'ENOENT') throw error; document = { settings: await this.read(), history: [] }; }
        const result = await work(document.settings);
        try {
          document.settings = result.settings;
          document.history.push(...result.audit);
          await fs.mkdir(path.dirname(this.file), { recursive: true });
          const temporary = `${this.file}.${process.pid}.tmp`;
          await fs.writeFile(temporary, JSON.stringify(document, null, 2), { mode: 0o600 });
          await fs.rename(temporary, this.file);
        } catch (error) { await result.discard?.(); throw error; }
        await result.activate?.();
        return;
      }
      const connection = await db.getConnection();
      let result;
      let freezeLock = false;
      try {
        await connection.query('SELECT pg_advisory_lock_shared($1)',[DATABASE_MIGRATION_FREEZE_LOCK_ID]);freezeLock=true
        await connection.beginTransaction();
        // This existing singleton row serializes saves across application replicas.
        await tableRepository(connection, 'settings_lock').findOne({ select: ['id'], where: { id: 1 }, lock: true });
        const settings = tableRepository(connection, 'system_settings');
        const rows = await settings.find({ select: ['setting_key', 'value'] });
        result = await work(Object.fromEntries(rows.map(row => [row.setting_key, JSON.parse(row.value)])));
        for (const entry of result.audit) {
          if (result.settings[entry.setting_key] === undefined) await settings.delete({ setting_key: entry.setting_key });
          else await settings.insert({ setting_key: entry.setting_key, value: JSON.stringify(result.settings[entry.setting_key]), updated_by: entry.user_id, updated_at: sqlNow }, { conflict: ['setting_key'], overwrite: ['value', 'updated_by', 'updated_at'] });
          await tableRepository(connection, 'audit_logs').insert({ id: entry.id, user_id: entry.user_id, action: entry.action, category: entry.category, setting_key: entry.setting_key, old_value: JSON.stringify(entry.old_value), new_value: JSON.stringify(entry.new_value), ip_address: entry.ip_address });
        }
        await connection.commit();
        await result.activate?.();
      } catch (error) { await connection.rollback().catch(() => {}); await result?.discard?.(); throw error; }
      finally { if(freezeLock)await connection.query('SELECT pg_advisory_unlock_shared($1)',[DATABASE_MIGRATION_FREEZE_LOCK_ID]).catch(()=>{});connection.release(); }
    });
    this.pending = run.catch(() => {});
    return run;
  }
}
