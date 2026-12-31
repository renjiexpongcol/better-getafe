import { sqlNow, sqlText, tableRepository } from '../database/tableRepository.js';
import { noteCause } from './diagnostics.js';
import crypto from 'node:crypto';

const settingKeys = ['enabled', 'require_verification', 'send_welcome', 'send_announcements', 'send_news', 'send_events', 'send_emergency_advisories', 'batch_size'];
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const bounded = (value, fallback, max) => Math.min(max, Math.max(1, Number.isInteger(Number(value)) ? Number(value) : fallback));
const safeError = error => error?.status ? error.message : 'Newsletter management is temporarily unavailable.';

export function registerNewsletterAdminRoutes(app, { admin, permission, getPortalPool, delivery, afterQueue = () => {}, deliveryHealth = () => ({ status: 'unknown' }) }) {
  const guard = [admin, permission('newsletter.manage')];
  const handle = work => async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { await work(req, res); }
    catch (error) { noteCause(error); res.status(error.status || 503).json({ error: safeError(error) }); }
  };

  app.get('/api/admin/newsletter/overview', ...guard, handle(async (_req, res) => {
    const pool = await getPortalPool();
    const [subscriptionRows, deliveryRows, campaignRows, recent] = await Promise.all([
      tableRepository(pool, 'newsletter_subscriptions').find({ select: [sqlText`COUNT(*)::int AS total`, sqlText`COUNT(*) FILTER (WHERE status='active' AND confirmed_at IS NOT NULL AND unsubscribed_at IS NULL AND suppressed_at IS NULL)::int AS active`, sqlText`COUNT(*) FILTER (WHERE status='pending')::int AS pending`, sqlText`COUNT(*) FILTER (WHERE status='unsubscribed')::int AS unsubscribed`, sqlText`COUNT(*) FILTER (WHERE suppressed_at IS NOT NULL)::int AS suppressed`] }),
      tableRepository(pool, 'newsletter_deliveries').find({ select: [sqlText`COUNT(*) FILTER (WHERE status='sent')::int AS sent`, sqlText`COUNT(*) FILTER (WHERE status IN ('queued','sending'))::int AS queued`, sqlText`COUNT(*) FILTER (WHERE status='failed')::int AS failed`] }),
      tableRepository(pool, 'newsletter_campaigns').find({ select: [sqlText`COUNT(*)::int AS total`, sqlText`COUNT(*) FILTER (WHERE status='scheduled')::int AS scheduled`, sqlText`COUNT(*) FILTER (WHERE status='sent')::int AS sent`] }),
      tableRepository(pool, 'newsletter_campaigns').find({ select: ['id', 'campaign_type', 'title', 'status', 'created_at', 'sent_at'], order: { created_at: 'DESC' }, take: 8 }),
    ]);
    res.json({ subscriptions: subscriptionRows[0], deliveries: deliveryRows[0], campaigns: campaignRows[0], recent: recent });
  }));

  app.get('/api/admin/newsletter/subscribers', ...guard, handle(async (req, res) => {
    const pool = await getPortalPool();
    const limit = bounded(req.query.limit, 50, 100);
    const offset = Math.max(0, Math.min(1000000, Math.trunc(Number(req.query.offset) || 0)));
    const search = String(req.query.search || '').trim().slice(0, 254);
    const status = ['active', 'pending', 'unsubscribed', 'suppressed'].includes(req.query.status) ? req.query.status : '';
    const conditions = [], values = [];
    if (search) { values.push(`%${search.replace(/[\\%_]/g, '\\$&')}%`); conditions.push("email ILIKE ? ESCAPE '\\'"); }
    if (status === 'suppressed') conditions.push('suppressed_at IS NOT NULL');
    else if (status) { values.push(status); conditions.push('status=?'); }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const [items] = await pool.execute(`SELECT id,email,status,created_at,confirmed_at,unsubscribed_at,suppressed_at,suppression_reason,consent_at,source
      FROM newsletter_subscriptions ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`, [...values, limit, offset]);
    const [counts] = await pool.execute(`SELECT COUNT(*)::int AS total FROM newsletter_subscriptions ${where}`, values);
    res.json({ items, total: counts[0]?.total || 0, limit, offset });
  }));

  app.patch('/api/admin/newsletter/subscribers/:id', ...guard, handle(async (req, res) => {
    const status = req.body?.status;
    if (!['active', 'unsubscribed', 'suppressed'].includes(status)) return res.status(422).json({ error: 'Choose active, unsubscribed, or suppressed.' });
    const pool = await getPortalPool();
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const before = await tableRepository(connection, 'newsletter_subscriptions').find({ select: '*', where: { id: req.params.id }, lock: true });
      if (!before[0]) { await connection.rollback(); return res.sendStatus(404); }
      if (status === 'active' && !before[0].confirmed_at) {
        await connection.rollback();
        return res.status(422).json({ error: 'A pending address must confirm its email before activation.' });
      }
      if (status === 'active' && (before[0].unsubscribed_at || before[0].status === 'unsubscribed')) {
        await connection.rollback();
        return res.status(422).json({ error: 'This address must opt in again through the public subscription form before it can receive updates.' });
      }
      if (status === 'active' && before[0].suppressed_at && before[0].suppression_reason !== 'administrator') {
        await connection.rollback();
        return res.status(422).json({ error: 'This address is suppressed and cannot be reactivated from the admin portal.' });
      }
      const after = await tableRepository(connection, 'newsletter_subscriptions').update({ id: req.params.id }, { status, unsubscribed_at: status === 'unsubscribed' ? new Date() : null, suppressed_at: status === 'suppressed' ? new Date() : null, suppression_reason: status === 'suppressed' ? 'administrator' : null }, { returning: ['id', 'email', 'status'] });
      await tableRepository(connection, 'newsletter_audit_log').insert({ id: crypto.randomUUID(), actor_id: req.admin.id, event: 'subscriber.status_changed', subscription_id: req.params.id, details: JSON.stringify({ from: before[0].status, to: status }) });
      if (status !== 'active') await tableRepository(connection, 'newsletter_deliveries').update([{ subscription_id: req.params.id }, sqlText`status IN ('queued','failed')`, sqlText`delivery_kind IN ('welcome','campaign')`], { status: 'suppressed', error_code: 'ADMIN_SUPPRESSED', updated_at: sqlNow });
      await connection.commit();
      res.json({ item: after[0] });
    } catch (error) { await connection.rollback().catch(() => {}); throw error; }
    finally { connection.release(); }
  }));

  app.get('/api/admin/newsletter/subscribers/export', ...guard, handle(async (_req, res) => {
    const rows = await tableRepository(await getPortalPool(), 'newsletter_subscriptions').find({ select: ['email', 'status', 'created_at', 'confirmed_at', 'consent_at', 'unsubscribed_at', 'suppressed_at', 'source'], order: { created_at: 'DESC' }, take: 100000 });
    const cell = value => {
      const text = String(value ?? '');
      const safe = /^[\s]*[=+@-]/.test(text) ? `'${text}` : text;
      return `"${safe.replaceAll('"', '""')}"`;
    };
    res.type('text/csv').set('Content-Disposition', 'attachment; filename="getafe-newsletter-subscribers.csv"').send([
      ['Email', 'Status', 'Subscribed at', 'Confirmed at', 'Consent recorded at', 'Unsubscribed at', 'Suppressed at', 'Source'].map(cell).join(','),
      ...rows.map(row => [row.email, row.status, row.created_at, row.confirmed_at, row.consent_at, row.unsubscribed_at, row.suppressed_at, row.source].map(cell).join(',')),
    ].join('\r\n'));
  }));

  app.get('/api/admin/newsletter/campaigns', ...guard, handle(async (req, res) => {
    const limit = bounded(req.query.limit, 50, 100);
    const items = await tableRepository(await getPortalPool(), 'newsletter_campaigns').find({ as: 'c', select: [sqlText`c.id`, sqlText`c.campaign_type`, sqlText`c.title`, sqlText`c.subject`, sqlText`c.excerpt`, sqlText`c.featured_image`, sqlText`c.source_url`, sqlText`c.scheduled_at`, sqlText`c.status`, sqlText`c.created_at`, sqlText`c.sent_at`, sqlText`COUNT(d.id)::int AS recipient_count`, sqlText`COUNT(d.id) FILTER(WHERE d.status='sent')::int AS delivered_count`, sqlText`COUNT(d.id) FILTER(WHERE d.status='failed')::int AS failed_count`], join: [{ left: 'newsletter_deliveries', as: 'd', on: sqlText`d.campaign_id=c.id` }], group: sqlText`c.id`, order: sqlText`c.created_at DESC`, take: limit });
    res.json({ items });
  }));

  app.post('/api/admin/newsletter/campaigns', ...guard, handle(async (req, res) => {
    const result = await delivery.createManualCampaign(req.body || {}, req.admin.id);
    await tableRepository(await getPortalPool(), 'newsletter_audit_log').insert({ id: crypto.randomUUID(), actor_id: req.admin.id, event: 'campaign.created', campaign_id: result.id, details: JSON.stringify({ status: result.status }) });
    if (result.status === 'queued') Promise.resolve(afterQueue()).catch(() => {});
    res.status(201).json(result);
  }));

  app.post('/api/admin/newsletter/campaigns/:id/cancel', ...guard, handle(async (req, res) => {
    const pool = await getPortalPool();
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const rows = await tableRepository(connection, 'newsletter_campaigns').update([{ id: req.params.id }, sqlText`status IN ('draft','scheduled','queued')`], { status: 'cancelled', updated_at: sqlNow }, { returning: ['id'] });
      if (!rows.length) { await connection.rollback(); return res.status(409).json({ error: 'This campaign can no longer be cancelled.' }); }
      await tableRepository(connection, 'newsletter_deliveries').update({ campaign_id: req.params.id, status: 'queued' }, { status: 'suppressed', error_code: 'CAMPAIGN_CANCELLED', updated_at: sqlNow });
      await tableRepository(connection, 'newsletter_audit_log').insert({ id: crypto.randomUUID(), actor_id: req.admin.id, event: 'campaign.cancelled', campaign_id: req.params.id });
      await connection.commit();
      res.json({ ok: true });
    } catch (error) { await connection.rollback().catch(() => {}); throw error; }
    finally { connection.release(); }
  }));

  app.post('/api/admin/newsletter/test-email', ...guard, handle(async (req, res) => {
    const to = String(req.body?.email || '').trim().toLowerCase();
    if (!emailPattern.test(to) || to.length > 254) return res.status(422).json({ error: 'Enter a valid test recipient email.' });
    const message = await delivery.previewCampaign({ ...req.body, title: req.body?.title || 'Newsletter test', excerpt: req.body?.excerpt || 'This is a test preview of the Getafe newsletter email.' });
    const pool = await getPortalPool();
    await tableRepository(pool, 'newsletter_deliveries').insert({ id: crypto.randomUUID(), delivery_kind: 'test', idempotency_key: `test:${crypto.randomUUID()}`, recipient_email: to, subject: message.subject, text_body: message.text, html_body: message.html });
    Promise.resolve(afterQueue()).catch(() => {});
    res.status(202).json({ ok: true, message: 'The test email has been queued.' });
  }));

  app.post('/api/admin/newsletter/templates/preview', ...guard, handle(async (req, res) => {
    const message = await delivery.previewCampaign(req.body || {});
    res.json({ message });
  }));

  app.get('/api/admin/newsletter/templates', ...guard, handle(async (_req, res) => {
    const items = await tableRepository(await getPortalPool(), 'newsletter_templates').find({ select: ['template_key', 'label', 'subject_template', 'heading_template', 'body_template', 'updated_at'], order: { template_key: 'ASC' } });
    res.json({ items });
  }));
  app.put('/api/admin/newsletter/templates/:key', ...guard, handle(async (req, res) => {
    const { subject, heading, body } = req.body || {};
    if (![subject, heading, body].every(value => typeof value === 'string') || subject.trim().length < 1 || subject.length > 255 || heading.trim().length < 1 || heading.length > 255 || body.trim().length < 1 || body.length > 4000 || /\{\{(?!title\}\}|excerpt\}\}|portalName\}\})/.test(`${subject}${heading}${body}`)) return res.status(422).json({ error: 'Enter a valid email subject, heading and body. Supported fields are {{title}}, {{excerpt}}, and {{portalName}}.' });
    const rows = await tableRepository(await getPortalPool(), 'newsletter_templates').update({ template_key: req.params.key }, { subject_template: subject.trim(), heading_template: heading.trim(), body_template: body.trim(), updated_by: req.admin.id, updated_at: sqlNow }, { returning: ['template_key', 'label', 'subject_template', 'heading_template', 'body_template', 'updated_at'] });
    if (!rows.length) return res.sendStatus(404);
    await tableRepository(await getPortalPool(), 'newsletter_audit_log').insert({ id: crypto.randomUUID(), actor_id: req.admin.id, event: 'template.updated', details: JSON.stringify({ templateKey: req.params.key }) });
    res.json({ item: rows[0] });
  }));

  app.get('/api/admin/newsletter/settings', ...guard, handle(async (_req, res) => {
    const rows = await tableRepository(await getPortalPool(), 'newsletter_settings').find({ select: '*', where: { id: true } });
    res.json({ settings: rows[0] || {} });
  }));
  app.patch('/api/admin/newsletter/settings', ...guard, handle(async (req, res) => {
    const patch = req.body || {};
    if (!Object.keys(patch).length || Object.entries(patch).some(([key, value]) => !settingKeys.includes(key) || (key === 'batch_size' ? !Number.isInteger(value) || value < 1 || value > 100 : typeof value !== 'boolean'))) return res.status(422).json({ error: 'Choose valid newsletter settings. Delivery batch size must be an integer from 1 to 100.' });
    const keys = Object.keys(patch);
    const values = keys.map(key => patch[key]);
    const assignments = keys.map(key => `${key}=?`).join(',');
    const pool = await getPortalPool();
    const [rows] = await pool.execute(`UPDATE newsletter_settings SET ${assignments},updated_by=?,updated_at=NOW() WHERE id=TRUE RETURNING *`, [...values, req.admin.id]);
    await tableRepository(pool, 'newsletter_audit_log').insert({ id: crypto.randomUUID(), actor_id: req.admin.id, event: 'settings.updated', details: JSON.stringify(patch) });
    res.json({ settings: rows[0] });
  }));

  app.get('/api/admin/newsletter/deliveries', ...guard, handle(async (req, res) => {
    const limit = bounded(req.query.limit, 50, 100);
    const status = ['queued', 'sending', 'sent', 'failed', 'suppressed'].includes(req.query.status) ? req.query.status : '';
    const [items] = await (await getPortalPool()).execute(`SELECT d.id,d.campaign_id,c.title AS campaign_title,d.delivery_kind,d.recipient_email,d.subject,d.status,d.attempts,d.error_code,d.queued_at,d.sent_at,d.available_at
      FROM newsletter_deliveries d LEFT JOIN newsletter_campaigns c ON c.id=d.campaign_id
      ${status ? 'WHERE d.status=?' : ''} ORDER BY d.queued_at DESC LIMIT ?`, status ? [status, limit] : [limit]);
    res.json({ items, worker: { emailStatus: deliveryHealth().status } });
  }));
  app.post('/api/admin/newsletter/deliveries/process', ...guard, handle(async (_req, res) => {
    const result = await afterQueue();
    res.json({ ok: true, paused: result?.paused === true, sent: Number(result?.sent || 0), failed: Number(result?.failed || 0) });
  }));
  app.post('/api/admin/newsletter/deliveries/:id/retry', ...guard, handle(async (req, res) => {
    const pool = await getPortalPool();
    const rows = await tableRepository(pool, 'newsletter_deliveries').update({ id: req.params.id, status: 'failed' }, { status: 'queued', attempts: 0, available_at: sqlNow, lease_until: null, error_code: null, updated_at: sqlNow }, { returning: ['id', 'campaign_id'] });
    if (!rows.length) return res.status(409).json({ error: 'Only failed deliveries can be retried.' });
    if (rows[0].campaign_id) await tableRepository(pool, 'newsletter_campaigns').update({ id: rows[0].campaign_id, status: 'failed' }, { status: 'queued', sent_at: null, updated_at: sqlNow });
    Promise.resolve(afterQueue()).catch(() => {});
    res.json({ ok: true });
  }));
}
