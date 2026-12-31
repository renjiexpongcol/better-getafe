import { sqlNow, sqlText, tableRepository } from '../database/tableRepository.js';
import crypto from 'node:crypto';
import { applyNewsletterTemplate, newsletterConfirmationEmail, newsletterUnsubscribeEmail, newsletterWelcomeEmail } from '../email/templates/newsletter.js';

const validToken = token => /^[A-Za-z0-9_-]{40,60}$/.test(token);
const hashToken = token => crypto.createHash('sha256').update(token).digest('hex');
const createToken = () => crypto.randomBytes(32).toString('base64url');

export function newsletterPublicOrigin({ publicSiteUrl, configuredUrl, production = false }) {
  for (const candidate of [publicSiteUrl, configuredUrl]) {
    if (typeof candidate !== 'string' || !candidate.trim()) continue;
    try {
      const parsed = new URL(candidate.trim());
      const hostname = parsed.hostname.toLowerCase();
      const loopback = hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '0.0.0.0' || hostname === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(hostname);
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash || loopback) continue;
      if (production && parsed.protocol !== 'https:') continue;
      return parsed.origin;
    } catch { /* Try the next configured origin. */ }
  }
  return null;
}

function valueFromSettings(settings, key, fallback) {
  return typeof settings?.[key] === 'boolean' ? settings[key] : fallback;
}

function contextFor({ origin, getPortalName, getLogoUrl, getContactEmail, getPrivacyUrl }) {
  const portalName = getPortalName() || 'Municipality of Getafe';
  return {
    portalName,
    logoUrl: getLogoUrl(),
    websiteUrl: origin,
    contactEmail: getContactEmail?.() || '',
    privacyUrl: getPrivacyUrl?.() || `${origin}/legal/privacy`,
  };
}

async function queueDelivery(connection, { id, subscriptionId, kind, key, email, message }) {
  await tableRepository(connection, 'newsletter_deliveries').insert({ id, subscription_id: subscriptionId, delivery_kind: kind, idempotency_key: key, recipient_email: email, subject: message.subject, text_body: message.text, html_body: message.html }, { conflict: ['idempotency_key'] });
}

async function renderConfiguredTemplate(connection, key, context, values, fallback) {
  const rows = await tableRepository(connection, 'newsletter_templates').find({ select: '*', where: { template_key: key } });
  return applyNewsletterTemplate(rows[0], { ...context, ...values }) || fallback;
}

function publicResponse(res) {
  return res.status(200).json({ ok: true, message: 'If this address can be subscribed, check its inbox for the next step.' });
}

export function createNewsletterHandlers({
  getPortalPool,
  sendWelcome,
  verifyCaptcha = async () => false,
  captchaRequired = () => false,
  getPublicOrigin,
  getPortalName = () => 'Municipality of Getafe',
  getLogoUrl = () => '',
  getContactEmail = () => '',
  getPrivacyUrl,
  afterQueue = () => {},
  createId = crypto.randomUUID,
  now = () => new Date(),
}) {
  const getContext = () => {
    const origin = getPublicOrigin();
    if (!origin) throw new Error('Newsletter public website origin is not configured.');
    return contextFor({ origin, getPortalName, getLogoUrl, getContactEmail, getPrivacyUrl });
  };

  const subscribe = async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (captchaRequired() && !(await verifyCaptcha(req.body?.captchaToken, 'newsletter_subscribe'))) return res.status(400).json({ error: 'Please complete the verification and try again.' });

    let connection;
    try {
      const pool = await getPortalPool();
      const context = getContext();
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const settingRows = await tableRepository(connection, 'newsletter_settings').find({ select: '*', where: { id: true } });
      const settings = settingRows[0] || {};
      if (!valueFromSettings(settings, 'enabled', true)) {
        await connection.rollback();
        return res.status(503).json({ error: 'Newsletter subscriptions are temporarily unavailable.' });
      }

      const existingRows = await tableRepository(connection, 'newsletter_subscriptions').find({ select: '*', where: { email }, lock: true });
      let subscriber = existingRows[0] || null;
      let isNew = !subscriber;
      const nowValue = now();
      const verificationRequired = valueFromSettings(settings, 'require_verification', true);

      if (subscriber?.suppressed_at) {
        await connection.commit();
        return publicResponse(res);
      }
      if (subscriber?.status === 'active' && !subscriber.unsubscribed_at) {
        await connection.commit();
        return publicResponse(res);
      }
      if (subscriber?.status === 'pending' && subscriber.confirmation_sent_at && nowValue.getTime() - new Date(subscriber.confirmation_sent_at).getTime() < 15 * 60 * 1000) {
        await connection.commit();
        return publicResponse(res);
      }

      const confirmationToken = verificationRequired ? createToken() : null;
      const unsubscribeToken = createToken();
      const confirmationHash = confirmationToken ? hashToken(confirmationToken) : null;
      const unsubscribeHash = hashToken(unsubscribeToken);
      if (isNew) {
        const id = createId();
        const [inserted] = await connection.execute(`INSERT INTO newsletter_subscriptions
          (id,email,created_at,status,confirmed_at,confirmation_token_hash,confirmation_expires_at,unsubscribe_token_hash,consent_at,source)
          VALUES(?,?,NOW(),?,?,?,CASE WHEN ? THEN NOW()+INTERVAL '24 hours' ELSE NULL END,?,?, 'website')
          ON CONFLICT(email) DO NOTHING RETURNING *`,
        [id, email, verificationRequired ? 'pending' : 'active', verificationRequired ? null : nowValue, confirmationHash, verificationRequired, unsubscribeHash, verificationRequired ? null : nowValue]);
        if (!inserted[0]) {
          await connection.rollback();
          return publicResponse(res);
        }
        subscriber = inserted[0];
      } else if (subscriber.status === 'unsubscribed' || subscriber.unsubscribed_at) {
        const updated = await tableRepository(connection, 'newsletter_subscriptions').update({ id: subscriber.id }, { status: verificationRequired ? 'pending' : 'active', confirmed_at: null, unsubscribed_at: null, confirmation_token_hash: confirmationHash, confirmation_expires_at: sqlText`CASE WHEN ${verificationRequired} THEN NOW()+INTERVAL '24 hours' ELSE NULL END`, unsubscribe_token_hash: unsubscribeHash, confirmation_sent_at: null, consent_at: null, source: 'website' }, { returning: '*' });
        subscriber = updated[0];
        if (!verificationRequired) await tableRepository(connection, 'newsletter_subscriptions').update({ id: subscriber.id }, { confirmed_at: nowValue, consent_at: nowValue });
      } else {
        const updated = await tableRepository(connection, 'newsletter_subscriptions').update({ id: subscriber.id }, { status: verificationRequired ? 'pending' : 'active', confirmation_token_hash: confirmationHash, confirmation_expires_at: sqlText`CASE WHEN ${verificationRequired} THEN NOW()+INTERVAL '24 hours' ELSE NULL END`, unsubscribe_token_hash: unsubscribeHash, confirmation_sent_at: null }, { returning: '*' });
        subscriber = updated[0];
        if (!verificationRequired) await tableRepository(connection, 'newsletter_subscriptions').update({ id: subscriber.id }, { confirmed_at: nowValue, consent_at: nowValue });
      }
      if (!subscriber) throw new Error('Newsletter subscription could not be stored.');
      await tableRepository(connection, 'newsletter_unsubscribe_tokens').insert({ token_hash: unsubscribeHash, subscription_id: subscriber.id }, { conflict: ['token_hash'] });

      if (verificationRequired) {
        const confirmUrl = `${context.websiteUrl}/newsletter/subscribe/${encodeURIComponent(confirmationToken)}`;
        const message = await renderConfiguredTemplate(connection, 'confirmation', context, { confirmUrl }, newsletterConfirmationEmail({ ...context, confirmUrl }));
        await queueDelivery(connection, { id: createId(), subscriptionId: subscriber.id, kind: 'confirmation', key: `confirmation:${subscriber.id}:${confirmationHash}`, email, message });
        await tableRepository(connection, 'newsletter_subscriptions').update({ id: subscriber.id }, { confirmation_sent_at: nowValue });
      } else if (valueFromSettings(settings, 'send_welcome', true)) {
        const unsubscribeUrl = `${context.websiteUrl}/newsletter/unsubscribe/${encodeURIComponent(unsubscribeToken)}`;
        const message = await renderConfiguredTemplate(connection, 'welcome', context, { unsubscribeUrl }, newsletterWelcomeEmail({ ...context, unsubscribeUrl }));
        await queueDelivery(connection, { id: createId(), subscriptionId: subscriber.id, kind: 'welcome', key: `welcome:${subscriber.id}:${unsubscribeHash}`, email, message });
      }
      await tableRepository(connection, 'newsletter_audit_log').insert({ id: createId(), event: isNew ? 'subscription.requested' : 'subscription.reopted_in', subscription_id: subscriber.id, details: JSON.stringify({ verificationRequired, source: 'website' }) });
      await connection.commit();
      Promise.resolve(afterQueue()).catch(error => console.warn('Newsletter worker will process queued deliveries later:', error.message));
      return publicResponse(res);
    } catch (error) {
      await connection?.rollback().catch(() => {});
      console.error('Newsletter subscription could not be queued:', error.message);
      return res.status(503).json({ error: 'We could not process your newsletter request right now. Please try again.' });
    } finally { connection?.release(); }
  };

  const confirm = async (req, res) => {
    const token = String(req.params.token || '');
    if (!validToken(token)) return res.status(400).type('text').send('This confirmation link is invalid.');
    let connection;
    try {
      const pool = await getPortalPool();
      const context = getContext();
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const rows = await tableRepository(connection, 'newsletter_subscriptions').find({ select: '*', where: [{ confirmation_token_hash: hashToken(token) }, sqlText`confirmation_expires_at>NOW()`], lock: true });
      const subscriber = rows[0];
      if (!subscriber || subscriber.unsubscribed_at || subscriber.suppressed_at) {
        await connection.rollback();
        return res.status(410).type('text').send('This confirmation link is invalid or expired. Please subscribe again.');
      }
      if (subscriber.status !== 'active') {
        await tableRepository(connection, 'newsletter_subscriptions').update({ id: subscriber.id }, { status: 'active', confirmed_at: sqlText`COALESCE(confirmed_at,NOW())`, consent_at: sqlText`COALESCE(consent_at,NOW())` });
        const settingRows = await tableRepository(connection, 'newsletter_settings').find({ select: ['send_welcome'], where: { id: true } });
        if (valueFromSettings(settingRows[0], 'send_welcome', true)) {
          const unsubscribeToken = createToken();
          const unsubscribeHash = hashToken(unsubscribeToken);
          await tableRepository(connection, 'newsletter_unsubscribe_tokens').insert({ token_hash: unsubscribeHash, subscription_id: subscriber.id }, { conflict: ['token_hash'] });
          const unsubscribeUrl = `${context.websiteUrl}/newsletter/unsubscribe/${encodeURIComponent(unsubscribeToken)}`;
          const message = await renderConfiguredTemplate(connection, 'welcome', context, { unsubscribeUrl }, newsletterWelcomeEmail({ ...context, unsubscribeUrl }));
          await queueDelivery(connection, { id: createId(), subscriptionId: subscriber.id, kind: 'welcome', key: `welcome:${subscriber.id}:${hashToken(token)}`, email: subscriber.email, message });
        }
        await tableRepository(connection, 'newsletter_audit_log').insert({ id: createId(), event: 'subscription.confirmed', subscription_id: subscriber.id });
      }
      await connection.commit();
      Promise.resolve(afterQueue()).catch(error => console.warn('Newsletter worker will process queued deliveries later:', error.message));
      return res.type('text').send('Your Getafe newsletter subscription is confirmed. You can close this page.');
    } catch (error) {
      await connection?.rollback().catch(() => {});
      console.error('Newsletter confirmation failed:', error.message);
      return res.status(503).type('text').send('We could not confirm your subscription right now. Please try again later.');
    } finally { connection?.release(); }
  };

  const unsubscribe = async (req, res) => {
    const token = String(req.params.token || '');
    if (!validToken(token)) return res.status(400).type('text').send('This unsubscribe link is invalid.');
    let connection;
    try {
      const pool = await getPortalPool();
      const context = getContext();
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const tokenHash = hashToken(token);
      const rows = await tableRepository(connection, 'newsletter_subscriptions').update(sqlText`unsubscribe_token_hash=${tokenHash} OR id=(SELECT subscription_id FROM newsletter_unsubscribe_tokens WHERE token_hash=${tokenHash} AND used_at IS NULL)`, { status: 'unsubscribed', unsubscribed_at: sqlText`COALESCE(unsubscribed_at,NOW())`, confirmation_token_hash: null, confirmation_expires_at: null }, { returning: ['id', 'email'] });
      const subscriber = rows[0];
      if (!subscriber) {
        await connection.rollback();
        return res.status(410).type('text').send('This unsubscribe link is invalid or has been replaced.');
      }
      await tableRepository(connection, 'newsletter_deliveries').update([{ subscription_id: subscriber.id }, sqlText`status IN ('queued','failed')`, sqlText`delivery_kind IN ('welcome','campaign')`], { status: 'suppressed', updated_at: sqlNow, error_code: 'UNSUBSCRIBED' });
      await tableRepository(connection, 'newsletter_unsubscribe_tokens').update({ token_hash: tokenHash }, { used_at: sqlNow });
      await tableRepository(connection, 'newsletter_audit_log').insert({ id: createId(), event: 'subscription.unsubscribed', subscription_id: subscriber.id });
      const message = await renderConfiguredTemplate(connection, 'unsubscribe', context, {}, newsletterUnsubscribeEmail(context));
      await queueDelivery(connection, { id: createId(), subscriptionId: subscriber.id, kind: 'unsubscribe', key: `unsubscribe:${subscriber.id}`, email: subscriber.email, message });
      await connection.commit();
      Promise.resolve(afterQueue()).catch(error => console.warn('Newsletter worker will process queued deliveries later:', error.message));
      return res.type('text').send('You have been unsubscribed from Getafe updates.');
    } catch (error) {
      await connection?.rollback().catch(() => {});
      console.error('Newsletter unsubscribe failed:', error.message);
      return res.status(503).type('text').send('We could not process your request right now. Please try again later.');
    } finally { connection?.release(); }
  };

  return { subscribe, confirm, unsubscribe };
}
