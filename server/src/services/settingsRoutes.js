import { noteCause } from './diagnostics.js';
import { config } from '../config/index.js';
import { installDatabaseManagementRoutes } from '../database/managementRoutes.js';
import { categories, definitions, validate, visibleSettingDependencies } from '../config/defaults.js';
import { authorizeChanges, permissionsFor, requirePermission } from '../config/permissions.js';
import { databaseHealth, getDatabaseRuntimeStatus } from './database.js';
import { testDatabaseConnection } from './databaseConnectionTest.js';
import { randomUUID } from 'node:crypto';
import { buildStorage, storageLocation } from './storage.js';
import { testAzureStorage } from './azureStorageTest.js';
import { buildEmail, sendEmail } from './email.js';
import { activeSenders } from './emailSenders.js';
import { systemStatus } from './runtimeConfiguration.js';
import { getCmsUsers } from '../repositories/cmsUserRepository.js';
import { checkRequestOrigin } from './requestOrigin.js';
import { cacheService } from './cacheService.js';
import { publicConfigKeys } from './publicApiDtos.js';
export function installSettingsRoutes(app, admin, { isTrustedProxy } = {}) {
  const permission = name => (req, res, next) => { try { requirePermission(req.admin, name); next(); } catch { res.status(403).json({ error: `Permission required: ${name}` }); } };
  const originCheck = (req, res, next) => {
    if (['GET', 'HEAD'].includes(req.method)) return next();
    const decision = checkRequestOrigin(req, () => config.get('general.url'), { isTrustedProxy });
    if (req.get('origin') && !decision.allowed) return res.status(403).json({ error: 'Cross-origin settings changes are not allowed.' });
    if (!req.is('application/json')) return res.status(415).json({ error: 'Use application/json.' });
    next();
  };
  app.use('/api/admin/settings', admin, originCheck, (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  installDatabaseManagementRoutes(app);
  const snapshot = user => ({
    ...config.snapshot(), permissions: permissionsFor(user), categories,
    canManageGlobalMfa: user.role === 'super_admin',
    bootstrap: ['Database connection', 'Settings encryption key', 'Session signing key'],
    authenticationMethod: 'Environment configuration',
    databaseRuntime: Object.fromEntries(['database', 'portalDatabase'].map(category => [category, getDatabaseRuntimeStatus(category)])),
    storageRuntime: {
      activeProvider: storageLocation().provider,
      source: config.sources['storage.provider'],
      environmentVariable: config.sources['storage.provider'] === 'environment'
        ? definitions['storage.provider'].env.find(name => config.env[name]) : undefined,
    },
  });
  app.get('/api/admin/settings', permission('settings.view'), (req, res) => res.json(snapshot(req.admin)));
  const retiredMediaMigration = (_req, res) => res.status(410).json({ error: 'Media migration tooling is retired. Configure Azure storage directly.' });
  app.get('/api/admin/settings/media-migration', permission('settings.storage.edit'), retiredMediaMigration);
  app.post('/api/admin/settings/media-migration', permission('settings.storage.edit'), permission('settings.edit'), retiredMediaMigration);
  const retiredDatabaseMigration = (_req, res) => res.status(410).json({ error: 'The portal uses Supabase PostgreSQL. Local database migration and rollback are retired.' });
  app.get('/api/admin/settings/database-migration', permission('settings.database.edit'), retiredDatabaseMigration);
  app.post('/api/admin/settings/database-migration', permission('settings.database.edit'), permission('settings.edit'), retiredDatabaseMigration);
  app.get('/api/admin/settings/principals', permission('settings.security.edit'), async (req, res) => {
    try { res.json((await getCmsUsers()).filter(user => ['admin', 'super_admin'].includes(user.role)).map(user => ({ id: user.id, name: user.name, role: user.role }))); }
    catch (error) { noteCause(error); res.status(503).json({ error: 'Administrator list unavailable.' }); }
  });
  app.get('/api/admin/settings/history', permission('settings.audit.view'), async (req, res) => {
    try { const history = await config.provider.history(); const users = await getCmsUsers(); res.json(history.map(entry => { const user = users.find(user => user.id === entry.user_id); return { ...entry, employee_label:user ? `${user.name} · EID ${user.eid}` : 'System' }; })); } catch (error) { noteCause(error); res.status(503).json({ error: 'Settings history is unavailable.' }); }
  });
  app.get('/api/admin/settings/status', permission('settings.view'), async (req, res) => {
    const status = Object.fromEntries(Object.entries(systemStatus).map(([key, value]) => [key, { ...value, source: config.sources[`${key}.provider`] || config.sources['email.enabled'] }]));
    for (const category of ['database', 'portalDatabase']) { if (status[category]) status[category] = { ...status[category], ...(await databaseHealth(category)) }; }
    const { infrastructureStatus } = await import('./infrastructureHealth.js');
    res.set('Cache-Control', 'private, no-store').json({ ...status, ...await infrastructureStatus() });
  });
  app.post('/api/admin/settings/test/:service', permission('settings.view'), async (req, res) => {
    let resource;
    const start = Date.now();
    try {
      const service = req.params.service;
      if (service === 'redis') {
        requirePermission(req.admin, 'system.infrastructure.view');
        const { connectRedis, pingRedis } = await import('../infrastructure/redis/redisClient.js');
        const ok = await connectRedis() && await pingRedis();
        return res.status(ok ? 200 : 503).json({ ok, status: ok ? 'healthy' : 'unavailable', checkedAt: new Date().toISOString(), latencyMs: Date.now() - start, ...(ok ? {} : { error: 'Redis connection could not be verified. Check its TLS endpoint and configuration.' }) });
      }
      if (service === 'database' || service === 'portalDatabase') {
        requirePermission(req.admin, 'settings.edit');
        requirePermission(req.admin, 'settings.database.edit');
        const target = req.body?.target ?? 'active';
        if (target !== 'active') return res.status(422).json({ error: 'Only the active Supabase connection can be tested.' });
        const result = await testDatabaseConnection(service, target, req.requestId || randomUUID());
        return res.status(result.ok ? 200 : 422).json({ databaseConnectionTest: result });
      }
      if (req.params.service === 'azure-storage') {
        requirePermission(req.admin, 'settings.storage.edit');
        const createMissingContainer = req.body?.createMissingContainer === true;
        if (createMissingContainer) requirePermission(req.admin, 'settings.edit');
        return res.json(await testAzureStorage(config.values, { createMissingContainer }));
      }
      const patch = req.body.values || {};
      authorizeChanges(req.admin, patch);
      const values = Object.keys(patch).length ? config.candidate(patch) : { ...config.values };
      validate(values);
      if (service === 'storage') {
        requirePermission(req.admin, 'settings.storage.edit');
        const provider = values['storage.configuredProvider'];
        if (provider === 'azure') return res.json(await testAzureStorage(values));
        resource = await buildStorage({ ...values, 'storage.provider': provider });
        resource.client?.destroy();
      }
      else if (service === 'email') {
        resource = await buildEmail(values);
        if (!resource) throw new Error('Enable SMTP to test email.');
        // Only the explicit Test Email action sends a message, to the signed-in admin.
        if (req.body.send === true) {
          const recipient = String(req.body.recipient || req.admin.email || '').trim();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) throw new Error('Enter a valid email address to receive the test email.');
          // One message per sender shows whether the mail account accepts each alias.
          const refused = [];
          for (const sender of activeSenders(values)) {
            try {
              await sendEmail(recipient, `Settings test email · ${sender.name}`, `Your SMTP configuration can send from ${sender.address}.`, resource, values, [], undefined, { purpose: sender.purpose, strictSender: true });
            } catch (error) {
              noteCause(error);
              console.warn(JSON.stringify({ event: 'settings_test_email_failed', purpose: sender.purpose, response_code: Number(error?.responseCode) || null }));
              refused.push(sender.address);
            }
          }
          if (refused.length) throw new Error(`Sender test failed for ${refused.join(', ')}. Check that each address is an alias of the SMTP account and is allowed to send.`);
          resource.close();
          return res.json({ ok: true, recipient, checkedAt: new Date().toISOString(), latencyMs: Date.now() - start });
        }
        resource.close();
      } else return res.status(404).json({ error: 'Unknown service.' });
      res.json({ ok: true, checkedAt: new Date().toISOString(), latencyMs: Date.now() - start });
    } catch (error) {
      if (req.params.service === 'email') resource?.close();
      const message = String(error?.message || '');
      const safe = /Permission required:|Sender test failed for|Enter a valid email address|Database connection or schema validation failed|Storage test failed|SMTP connection failed|does not exist or is not accessible|TLS certificate validation failed|host is required|IP address is required|A persistent configuration database is required/.test(message);
      const forbidden = message.startsWith('Permission required:') || message.startsWith('Cannot grant');
      res.status(forbidden ? 403 : 422).json({ error: safe ? message : 'Connection test failed. Check the connection fields, credentials and required service permissions.' });
    }
  });
  const save = async (req, res) => {
    const patch = config.visiblePatch(req.body.values);
    if (Object.hasOwn(patch, 'authentication.authenticatorMfaEnabled') && req.admin.role !== 'super_admin') {
      return res.status(403).json({ error: 'Only a super administrator can change the global authenticator MFA setting.' });
    }
    try {
      validate(patch, { visiblePatch: true });
      if (req.params.category && Object.keys(patch).some(key => !key.startsWith(`${req.params.category}.`))) return res.status(422).json({ error: 'Settings must belong to the requested category.' });
      authorizeChanges(req.admin, patch);
    } catch (error) {
      const forbidden = error.message.startsWith('Permission') || error.message.startsWith('Cannot grant');
      const emailValidation = /^(?:Supply settings to update\.|Invalid value for SMTP (?:host|port|username|password|security|sender name|sender email|reply-to email)|Invalid (?:SMTP security|Sender email|Reply-to email)|SMTP password cannot use a masked placeholder)$/.test(error.message);
      return res.status(forbidden ? 403 : 422).json({ error: emailValidation ? error.message : 'Invalid settings or insufficient permission for this change.' });
    }
    if (Object.hasOwn(patch, 'storage.provider')) return res.status(422).json({ error: 'Provider activation is separate from Storage settings. Use the verified deployment cutover.' });
    try {
      await config.update(patch, { ...req.admin, ip: req.ip });
      if (Object.keys(patch).some(key => publicConfigKeys.includes(key))) await cacheService.invalidate('public-config');
      res.json({ ...snapshot(req.admin), saved: true });
    }
    catch (error) {
      const safe = / is controlled in Vercel Flags\. |^(Azure runtime storage requires Connection string authentication|Set AZURE_STORAGE_CONNECTION_STRING or save the Azure connection string|Use an HTTPS Azure account-key connection string|Google OAuth requires both a client ID and client secret|Google OAuth redirect URI must be the registered browser callback|Database connection or schema validation failed|Storage test failed|SMTP connection failed|Configure the bootstrap SETTINGS_ENCRYPTION_KEY|Configure SETTINGS_SECRET_PROJECT|Enable and configure SMTP|SMTP host and sender email are required|SMTP TLS is required|Could not load the default credentials|A persistent configuration database is required)/.test(error.message);
      res.status(422).json({ error: safe ? error.message : 'Settings could not be saved. Current configuration remains active. Check validation, secret store and configuration database availability.' });
    }
  };
  app.put('/api/admin/settings', save);
  app.put('/api/admin/settings/:category', save);
  app.patch('/api/admin/settings/:category', save);
  app.get('/api/admin/settings/:category', permission('settings.view'), (req, res) => {
    if (!categories.includes(req.params.category)) return res.status(404).json({ error: 'Unknown category.' });
    const body = snapshot(req.admin);
    // Keep the payload scoped to the active category. Metadata is safe to
    // share across categories and lets the client search the horizontal
    // navigation without fetching another full settings snapshot; values are
    // the potentially sensitive part and stay category-scoped.
    const categoryKeys = Object.keys(body.metadata).filter(key => key.startsWith(`${req.params.category}.`));
    const dependencies = [...new Set(categoryKeys.flatMap(key => visibleSettingDependencies(definitions[key]?.editVisibleWhen || definitions[key]?.visibleWhen)))].filter(key => !key.startsWith(`${req.params.category}.`));
    body.dependencyValues = Object.fromEntries(dependencies.map(key => [key, config.get(key)]));
    body.values = Object.fromEntries(Object.entries(body.values).filter(([key]) => key.startsWith(`${req.params.category}.`)));
    res.json(body);
  });
}
