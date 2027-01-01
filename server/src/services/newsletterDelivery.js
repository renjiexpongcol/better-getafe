import { sqlIncrement, sqlNotNull, sqlNow, sqlNull, sqlText, tableRepository } from '../database/tableRepository.js';
import crypto from 'node:crypto';
import { applyNewsletterTemplate, announcementNewsletterEmail, newsletterPreviewEmail } from '../email/templates/newsletter.js';
import { config } from '../config/index.js';

const id = () => crypto.randomUUID();
const positive = (value, fallback) => Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : fallback;

function absoluteUrl(value, origin) {
  const candidate = String(value || '').trim();
  if (!candidate) return '';
  try {
    const url = new URL(candidate, `${origin}/`);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
    return url.href;
  } catch { return ''; }
}

function articleCampaignType(article) {
  if (['event', 'meeting'].includes(article.content_type)) return 'event';
  return article.is_important ? 'announcement' : 'news';
}

export function createNewsletterDelivery({
  getPortalPool,
  getCmsPool,
  getPublicOrigin,
  sendEmail,
  emailHealth = () => ({ status: 'healthy' }),
  getPortalName = () => 'Municipality of Getafe',
  getLogoUrl = () => '',
  getContactEmail = () => '',
  getPrivacyUrl,
  now = () => new Date(),
  createId = id,
}) {
  const context = () => {
    const websiteUrl = getPublicOrigin();
    if (!websiteUrl) throw new Error('Newsletter website URL is not configured.');
    return { portalName: getPortalName(), logoUrl: getLogoUrl(), websiteUrl, contactEmail: getContactEmail(), privacyUrl: getPrivacyUrl?.() || `${websiteUrl}/legal/privacy` };
  };

  async function queuePublishedAnnouncements({ limit = 20 } = {}) {
    const portal = await getPortalPool();
    const cms = await getCmsPool();
    const settingRows = await tableRepository(portal, 'newsletter_settings').find({ select: '*', where: { id: true } });
    const templateRows = await tableRepository(portal, 'newsletter_templates').find({ select: '*' });
    const templates = Object.fromEntries(templateRows.map(row => [row.template_key, row]));
    const settings = settingRows[0] || {};
    if (settings.enabled === false || settings.send_announcements === false && settings.send_news === false && settings.send_events === false) return { campaigns: 0, recipients: 0 };
    // Left out here, not after the limit: articles that are never sent would
    // otherwise fill every run and hold back the ones behind them.
    const sendable = sqlText`CASE
      WHEN content_type IN ('event','meeting') THEN ${settings.send_events !== false} AND (show_in_events OR show_in_upcoming)
      WHEN is_important THEN ${settings.send_announcements !== false}
      ELSE ${settings.send_news !== false} AND show_in_news END`;
    const articles = await tableRepository(cms, 'news').find({ select: ['id', 'title', 'slug', 'excerpt', 'featured_image', 'published_at', 'content_type', 'is_important'], where: [{ status: 'published' }, sqlText`content_type<>'resolution'`, { send_to_newsletter: true, published_at: sqlNotNull }, sqlText`published_at<=NOW()`, sqlText`NOT EXISTS (SELECT 1 FROM newsletter_campaigns c WHERE c.source_article_id=news.id)`, sendable], order: { published_at: 'ASC' }, take: Math.max(1, Math.min(100, limit)) });
    let campaigns = 0, recipients = 0;
    const values = context();

    for (const article of articles) {
      const kind = articleCampaignType(article);
      const campaignId = createId();
      const readUrl = `${values.websiteUrl}/news/${encodeURIComponent(article.slug)}`;
      const isFeaturedVideo = /\.(?:mp4|m4v|webm|mov)(?:[?#]|$)/i.test(article.featured_image || '');
      const imageUrl = isFeaturedVideo ? '' : absoluteUrl(article.featured_image, values.websiteUrl);
      const templateKey = kind === 'event' ? 'event' : kind === 'announcement' ? 'announcement' : 'news';
      const templateOptions = { ...values, title: article.title, excerpt: article.excerpt, publishedAt: article.published_at, imageUrl, readUrl };
      const message = applyNewsletterTemplate(templates[templateKey], templateOptions) || announcementNewsletterEmail(templateOptions);
      const connection = await portal.getConnection();
      try {
        await connection.beginTransaction();
        const exists = await tableRepository(connection, 'newsletter_campaigns').find({ select: ['id'], where: { source_article_id: article.id }, lock: true });
        if (exists.length) { await connection.commit(); continue; }
        const created = await tableRepository(connection, 'newsletter_campaigns').insert({ id: campaignId, campaign_type: kind, source_article_id: article.id, title: article.title, subject: message.subject, excerpt: article.excerpt || '', featured_image: imageUrl, source_url: readUrl, status: 'queued', created_by: null, metadata: JSON.stringify({ publishedAt: article.published_at }) }, { conflict: ['source_article_id'], conflictWhere: sqlText`source_article_id IS NOT NULL`, returning: ['id'] });
        if (!created.length) { await connection.commit(); continue; }
        await tableRepository(connection, 'newsletter_audit_log').insert({ id: createId(), event: 'campaign.created', campaign_id: campaignId, details: JSON.stringify({ type: kind, articleId: article.id }) });
        await connection.commit();
        campaigns++;
        const page = await fanOutCampaign(campaignId);
        recipients += page.recipients || 0;
      } catch (error) {
        await connection.rollback().catch(() => {});
        throw error;
      } finally { connection.release(); }
    }
    return { campaigns, recipients };
  }

  async function queueEmergencyAdvisories({ limit = 10 } = {}) {
    const portal = await getPortalPool();
    const cms = await getCmsPool();
    const settingRows = await tableRepository(portal, 'newsletter_settings').find({ select: ['enabled', 'send_emergency_advisories'], where: { id: true } });
    if (settingRows[0]?.enabled === false || settingRows[0]?.send_emergency_advisories === false) return { campaigns: 0, recipients: 0 };
    const banners = await tableRepository(cms, 'emergency_banners').find({ select: ['id', 'title', 'message', 'severity', 'action_label', 'action_destination', 'starts_at', 'ends_at'], where: [{ active: true }, sqlText`(starts_at IS NULL OR starts_at<=NOW())`, sqlText`(ends_at IS NULL OR ends_at>NOW())`, sqlText`severity IN ('advisory','warning','critical')`], order: { created_at: 'DESC' }, take: Math.max(1, Math.min(50, limit)) });
    const templates = await tableRepository(portal, 'newsletter_templates').find({ select: '*', where: { template_key: 'emergency' } });
    let campaigns = 0, recipients = 0;
    const values = context();
    for (const banner of banners) {
      const id = createId();
      const title = `${banner.severity.toUpperCase()}: ${banner.title}`.slice(0, 255);
      const excerpt = [banner.message, banner.action_label, banner.action_destination].filter(Boolean).join('\n\n').slice(0, 4000);
      const readUrl = `${values.websiteUrl}/emergency-hotlines`;
      const message = applyNewsletterTemplate(templates[0], { ...values, title, excerpt, readUrl }) || announcementNewsletterEmail({ ...values, title, excerpt, readUrl });
      const connection = await portal.getConnection();
      try {
        await connection.beginTransaction();
        const created = await tableRepository(connection, 'newsletter_campaigns').insert({ id, campaign_type: 'emergency', source_article_id: `emergency:${banner.id}`, title, subject: message.subject, excerpt, source_url: readUrl, status: 'queued', metadata: JSON.stringify({ bannerId: banner.id, severity: banner.severity, startsAt: banner.starts_at }) }, { conflict: ['source_article_id'], conflictWhere: sqlText`source_article_id IS NOT NULL`, returning: ['id'] });
        if (!created.length) { await connection.commit(); continue; }
        await tableRepository(connection, 'newsletter_audit_log').insert({ id: createId(), event: 'emergency_advisory.queued', campaign_id: id, details: JSON.stringify({ bannerId: banner.id, severity: banner.severity }) });
        await connection.commit();
        campaigns++;
        recipients += (await fanOutCampaign(id)).recipients || 0;
      } catch (error) { await connection.rollback().catch(() => {}); throw error; }
      finally { connection.release(); }
    }
    return { campaigns, recipients };
  }

  async function fanOutCampaign(campaignId, { pageSize = 250 } = {}) {
    const portal = await getPortalPool();
    const connection = await portal.getConnection();
    const values = context();
    try {
      await connection.beginTransaction();
      const campaignRows = await tableRepository(connection, 'newsletter_campaigns').find({ select: '*', where: { id: campaignId }, lock: true });
      const campaign = campaignRows[0];
      if (!campaign || campaign.status === 'cancelled' || campaign.sent_at || campaign.scheduled_at && new Date(campaign.scheduled_at) > now()) {
        await connection.commit();
        return { recipients: 0 };
      }
      if (campaign.fanout_complete) { await connection.commit(); return { recipients: 0, alreadyQueued: true, complete: true }; }
      const templateKey = campaign.campaign_type === 'event' ? 'event' : campaign.campaign_type === 'announcement' ? 'announcement' : campaign.campaign_type === 'emergency' ? 'emergency' : 'news';
      const templates = await tableRepository(connection, 'newsletter_templates').find({ select: '*', where: { template_key: templateKey } });
      const template = templates[0];
      const subscribers = await tableRepository(connection, 'newsletter_subscriptions').find({ select: ['id', 'email'], where: [{ status: 'active', confirmed_at: sqlNotNull, unsubscribed_at: sqlNull, suppressed_at: sqlNull }, sqlText`COALESCE(consent_at,created_at)<=${campaign.created_at}`, sqlText`(${campaign.fanout_cursor || null}::text IS NULL OR id>${campaign.fanout_cursor || null})`], order: { id: 'ASC' }, take: Math.max(1, Math.min(500, pageSize)) });
      for (const subscriber of subscribers) {
        const unsubscribeToken = crypto.randomBytes(32).toString('base64url');
        const unsubscribeHash = crypto.createHash('sha256').update(unsubscribeToken).digest('hex');
        await tableRepository(connection, 'newsletter_unsubscribe_tokens').insert({ token_hash: unsubscribeHash, subscription_id: subscriber.id }, { conflict: ['token_hash'] });
        const options = { ...values, title: campaign.title, excerpt: campaign.excerpt, publishedAt: campaign.created_at, imageUrl: campaign.featured_image, readUrl: campaign.source_url || values.websiteUrl, unsubscribeUrl: `${values.websiteUrl}/newsletter/unsubscribe/${encodeURIComponent(unsubscribeToken)}` };
        const message = applyNewsletterTemplate(template, options) || announcementNewsletterEmail(options);
        await tableRepository(connection, 'newsletter_deliveries').insert({ id: createId(), campaign_id: campaign.id, subscription_id: subscriber.id, delivery_kind: 'campaign', idempotency_key: `campaign:${campaign.id}:${subscriber.id}`, recipient_email: subscriber.email, subject: message.subject, text_body: message.text, html_body: message.html }, { conflict: ['idempotency_key'] });
      }
      const complete = subscribers.length < Math.max(1, Math.min(500, pageSize));
      const cursor = subscribers.at(-1)?.id || campaign.fanout_cursor || null;
      await tableRepository(connection, 'newsletter_campaigns').update({ id: campaign.id }, { status: 'queued', fanout_cursor: cursor, fanout_complete: complete, updated_at: sqlNow });
      if (complete) await tableRepository(connection, 'newsletter_audit_log').insert({ id: createId(), event: 'campaign.queued', campaign_id: campaign.id, details: JSON.stringify({ type: campaign.campaign_type }) });
      await connection.commit();
      return { recipients: subscribers.length, complete, hasMore: !complete };
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    } finally { connection.release(); }
  }

  async function queueScheduledCampaigns({ limit = 10 } = {}) {
    const rows = await tableRepository(await getPortalPool(), 'newsletter_campaigns').find({ select: ['id'], where: [{ status: 'scheduled' }, sqlText`scheduled_at<=NOW()`], order: { scheduled_at: 'ASC' }, take: Math.max(1, Math.min(50, limit)) });
    let queued = 0;
    for (const row of rows) queued += (await fanOutCampaign(row.id)).recipients || 0;
    return { campaigns: rows.length, recipients: queued };
  }

  async function queueIncompleteCampaigns({ limit = 10 } = {}) {
    const rows = await tableRepository(await getPortalPool(), 'newsletter_campaigns').find({ select: ['id'], where: [sqlText`status IN ('queued','sending')`, { fanout_complete: false }, sqlText`(scheduled_at IS NULL OR scheduled_at<=NOW())`], order: { created_at: 'ASC' }, take: Math.max(1, Math.min(50, limit)) });
    let recipients = 0;
    for (const row of rows) recipients += (await fanOutCampaign(row.id)).recipients || 0;
    return { campaigns: rows.length, recipients };
  }

  async function createManualCampaign(data, actorId) {
    const values = context();
    const title = String(data.title || '').trim().slice(0, 255);
    const excerpt = String(data.excerpt || '').trim().slice(0, 4000);
    const readUrl = absoluteUrl(data.readUrl || values.websiteUrl, values.websiteUrl);
    const imageUrl = absoluteUrl(data.imageUrl, values.websiteUrl);
    if (!title || !excerpt || !readUrl) throw Object.assign(new Error('Enter a title, excerpt and valid read link.'), { status: 422 });
    const scheduledAt = data.scheduledAt ? new Date(data.scheduledAt) : null;
    if (scheduledAt && Number.isNaN(scheduledAt.getTime())) throw Object.assign(new Error('Enter a valid scheduled delivery date.'), { status: 422 });
    const id = createId();
    const templateRows = await tableRepository(await getPortalPool(), 'newsletter_templates').find({ select: '*', where: { template_key: 'news' } });
    const message = applyNewsletterTemplate(templateRows[0], { ...values, title, excerpt, imageUrl, readUrl }) || announcementNewsletterEmail({ ...values, title, excerpt, imageUrl, readUrl });
    const status = scheduledAt && scheduledAt > now() ? 'scheduled' : 'queued';
    await tableRepository(await getPortalPool(), 'newsletter_campaigns').insert({ id, campaign_type: 'manual', title, subject: message.subject, excerpt, featured_image: imageUrl, source_url: readUrl, scheduled_at: scheduledAt, status, created_by: actorId });
    if (status === 'queued') await fanOutCampaign(id);
    return { id, status };
  }

  async function claimBatch(limit = 40) {
    const pool = await getPortalPool();
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const rows = await tableRepository(connection, 'newsletter_deliveries').find({
        as: 'd',
        select: ['*', sqlText`c.campaign_type`, sqlText`c.source_article_id`],
        join: [{ inner: 'newsletter_settings', as: 's', on: sqlText`TRUE` }, { left: 'newsletter_campaigns', as: 'c', on: sqlText`c.id=d.campaign_id` }],
        where: [
          sqlText`(s.enabled OR d.delivery_kind IN ('test','unsubscribe'))`,
          sqlText`(d.delivery_kind<>'welcome' OR s.send_welcome)`,
          sqlText`(d.delivery_kind<>'campaign' OR c.campaign_type='manual'
            OR (c.campaign_type='announcement' AND s.send_announcements)
            OR (c.campaign_type='news' AND s.send_news)
            OR (c.campaign_type='event' AND s.send_events)
            OR (c.campaign_type='emergency' AND s.send_emergency_advisories))`,
          sqlText`((d.status='queued' AND d.available_at<=NOW()) OR (d.status='sending' AND d.lease_until<NOW()))`,
          sqlText`d.attempts<5`,
        ],
        order: { available_at: 'ASC', queued_at: 'ASC' }, take: Math.max(1, Math.min(100, limit)), lock: { of: 'd', skip: true },
      });
      for (const row of rows) await tableRepository(connection, 'newsletter_deliveries').update({ id: row.id }, { status: 'sending', attempts: sqlIncrement(1), lease_until: sqlText`NOW()+INTERVAL '2 minutes'`, updated_at: sqlNow });
      await connection.commit();
      return rows.map(row => ({ ...row, attempts: Number(row.attempts || 0) + 1 }));
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    } finally { connection.release(); }
  }

  async function processDeliveries({ limit = 40, budgetMs = 40000 } = {}) {
    if (emailHealth().status !== 'healthy') return { sent: 0, failed: 0, paused: true, reason: 'EMAIL_UNAVAILABLE' };
    const settingsRows = await tableRepository(await getPortalPool(), 'newsletter_settings').find({ select: ['enabled', 'batch_size'], where: { id: true } });
    if (!settingsRows.length) return { sent: 0, failed: 0, paused: true };
    const batchSize = Math.min(limit, positive(settingsRows[0]?.batch_size, 40), 100);
    const batch = await claimBatch(batchSize);
    const pool = await getPortalPool();
    const deadline = Date.now() + budgetMs;
    let sent = 0, failed = 0, suppressed = 0;
    for (const delivery of batch) {
      if (Date.now() >= deadline) {
        await tableRepository(pool, 'newsletter_deliveries').update({ id: delivery.id, status: 'sending' }, { status: 'queued', attempts: sqlText`GREATEST(attempts-1,0)`, lease_until: null, updated_at: sqlNow });
        continue;
      }
      if (delivery.subscription_id && ['welcome', 'campaign'].includes(delivery.delivery_kind)) {
        const active = await tableRepository(pool, 'newsletter_subscriptions').find({ select: ['id'], where: { id: delivery.subscription_id, status: 'active', confirmed_at: sqlNotNull, unsubscribed_at: sqlNull, suppressed_at: sqlNull } });
        if (!active.length) {
          await tableRepository(pool, 'newsletter_deliveries').update({ id: delivery.id }, { status: 'suppressed', error_code: 'SUBSCRIPTION_INACTIVE', lease_until: null, updated_at: sqlNow });
          suppressed++;
          continue;
        }
      }
      if (delivery.delivery_kind === 'confirmation' && delivery.subscription_id) {
        const hash = delivery.idempotency_key.split(':').at(-1);
        const active = await tableRepository(pool, 'newsletter_subscriptions').find({ select: ['id'], where: [{ id: delivery.subscription_id, status: 'pending', confirmation_token_hash: hash }, sqlText`confirmation_expires_at>NOW()`, { unsubscribed_at: sqlNull }] });
        if (!active.length) {
          await tableRepository(pool, 'newsletter_deliveries').update({ id: delivery.id }, { status: 'suppressed', error_code: 'CONFIRMATION_EXPIRED', lease_until: null, updated_at: sqlNow });
          suppressed++;
          continue;
        }
      }
      if (delivery.campaign_type === 'emergency' && delivery.source_article_id) {
        const bannerId = String(delivery.source_article_id).replace(/^emergency:/, '');
        const activeBanner = await tableRepository(await getCmsPool(), 'emergency_banners').find({ select: ['id'], where: [{ id: bannerId, active: true }, sqlText`(starts_at IS NULL OR starts_at<=NOW())`, sqlText`(ends_at IS NULL OR ends_at>NOW())`] });
        if (!activeBanner.length) {
          await tableRepository(pool, 'newsletter_deliveries').update([{ campaign_id: delivery.campaign_id }, sqlText`status IN ('queued','sending')`], { status: 'suppressed', error_code: 'ADVISORY_INACTIVE', lease_until: null, updated_at: sqlNow });
          await tableRepository(pool, 'newsletter_campaigns').update({ id: delivery.campaign_id }, { status: 'cancelled', updated_at: sqlNow });
          suppressed++;
          continue;
        }
      }
      if (['announcement', 'news', 'event'].includes(delivery.campaign_type) && delivery.source_article_id) {
        const publishedArticle = await tableRepository(await getCmsPool(), 'news').find({ select: ['id'], where: [{ id: delivery.source_article_id, status: 'published', published_at: sqlNotNull }, sqlText`published_at<=NOW()`, { send_to_newsletter: true }, sqlText`content_type<>'resolution'`] });
        if (!publishedArticle.length) {
          await tableRepository(pool, 'newsletter_deliveries').update([{ campaign_id: delivery.campaign_id }, sqlText`status IN ('queued','sending')`], { status: 'suppressed', error_code: 'ARTICLE_NOT_PUBLIC', lease_until: null, updated_at: sqlNow });
          await tableRepository(pool, 'newsletter_campaigns').update({ id: delivery.campaign_id }, { status: 'cancelled', updated_at: sqlNow });
          suppressed++;
          continue;
        }
      }
      try {
        const result = await sendEmail(delivery.recipient_email, delivery.subject, delivery.text_body, undefined, config.values, [], delivery.html_body,
          { purpose: delivery.campaign_type === 'emergency' ? 'alerts' : 'newsletter' });
        await tableRepository(pool, 'newsletter_deliveries').update({ id: delivery.id }, { status: 'sent', sent_at: sqlNow, lease_until: null, error_code: null, provider_message_id: String(result?.messageId || '').slice(0, 500) || null, updated_at: sqlNow });
        if (delivery.delivery_kind === 'welcome' && delivery.subscription_id) await tableRepository(pool, 'newsletter_subscriptions').update({ id: delivery.subscription_id }, { welcome_sent_at: sqlText`COALESCE(welcome_sent_at,NOW())` });
        if (delivery.campaign_id) await tableRepository(pool, 'newsletter_campaigns').update([{ id: delivery.campaign_id }, sqlText`status IN ('queued','scheduled')`], { status: 'sending', updated_at: sqlNow });
        sent++;
      } catch (error) {
        const terminal = delivery.attempts >= 5;
        const delayMinutes = Math.min(1440, 2 ** delivery.attempts);
        const errorCode = String(error?.code || error?.name || 'EMAIL_DELIVERY_FAILED').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48) || 'EMAIL_DELIVERY_FAILED';
        await tableRepository(pool, 'newsletter_deliveries').update({ id: delivery.id }, { status: terminal ? 'failed' : 'queued', available_at: sqlText`NOW()+(INTERVAL '1 minute' * ${delayMinutes})`, lease_until: null, error_code: errorCode, updated_at: sqlNow });
        failed++;
      }
    }
    await tableRepository(pool, 'newsletter_campaigns').update(sqlText`status IN ('queued','sending','failed')`, {
      status: sqlText`CASE
        WHEN fanout_complete=FALSE THEN 'sending'
        WHEN EXISTS(SELECT 1 FROM newsletter_deliveries d WHERE d.campaign_id=newsletter_campaigns.id AND d.status IN ('queued','sending')) THEN 'sending'
        WHEN EXISTS(SELECT 1 FROM newsletter_deliveries d WHERE d.campaign_id=newsletter_campaigns.id AND d.status='failed') THEN 'failed'
        ELSE 'sent' END`,
      sent_at: sqlText`CASE WHEN fanout_complete AND NOT EXISTS(SELECT 1 FROM newsletter_deliveries d WHERE d.campaign_id=newsletter_campaigns.id AND d.status IN ('queued','sending')) THEN COALESCE(sent_at,NOW()) ELSE sent_at END`,
      updated_at: sqlNow,
    });
    return { sent, failed, suppressed, remaining: batch.length - sent - failed - suppressed };
  }

  async function run({ campaignLimit = 20, deliveryLimit = 40, budgetMs = 40000 } = {}) {
    const [scheduled, queued, continuing, emergency] = await Promise.all([
      queueScheduledCampaigns({ limit: 10 }),
      queuePublishedAnnouncements({ limit: campaignLimit }),
      queueIncompleteCampaigns({ limit: 10 }),
      queueEmergencyAdvisories({ limit: 10 }),
    ]);
    const deliveries = await processDeliveries({ limit: deliveryLimit, budgetMs });
    return { campaigns: queued.campaigns + scheduled.campaigns + continuing.campaigns + emergency.campaigns, recipients: queued.recipients + scheduled.recipients + continuing.recipients + emergency.recipients, ...deliveries };
  }

  async function previewCampaign(values) {
    const defaults = context();
    const readUrl = absoluteUrl(values.readUrl || defaults.websiteUrl, defaults.websiteUrl);
    const input = { ...defaults, ...values, readUrl, imageUrl: absoluteUrl(values.imageUrl, defaults.websiteUrl) };
    const key = ['announcement', 'news', 'event', 'emergency', 'welcome', 'unsubscribe'].includes(values.templateKey) ? values.templateKey : 'news';
    const templates = await tableRepository(await getPortalPool(), 'newsletter_templates').find({ select: '*', where: { template_key: key } });
    let template = templates[0];
    const custom = ['subject', 'heading', 'body'].some(field => values[field] !== undefined);
    if (custom) {
      if (!['subject', 'heading', 'body'].every(field => typeof values[field] === 'string') || values.subject.length > 255 || values.heading.length > 255 || values.body.length > 4000) {
        throw Object.assign(new Error('Enter a valid subject, heading and message for this preview.'), { status: 422 });
      }
      template = { ...template, subject_template: values.subject, heading_template: values.heading, body_template: values.body };
    }
    if (template) return applyNewsletterTemplate(template, input);
    return newsletterPreviewEmail(input);
  }

  return { queuePublishedAnnouncements, queueEmergencyAdvisories, queueScheduledCampaigns, queueIncompleteCampaigns, fanOutCampaign, createManualCampaign, processDeliveries, run, previewCampaign };
}

export async function runNewsletterDeliveryJob(options = {}) {
  const [{ getPortalPool, getCmsPool }, email] = await Promise.all([
    import('./database.js'),
    import('./email.js'),
  ]);
  const delivery = createNewsletterDelivery({
    getPortalPool,
    getCmsPool,
    sendEmail: email.sendEmail,
    emailHealth: email.emailHealth,
    getPublicOrigin: () => {
      const configured = config.get('general.url') || process.env.PUBLIC_SITE_URL;
      if (!configured) return null;
      try {
        const url = new URL(configured);
        if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') return null;
        if (!['http:', 'https:'].includes(url.protocol) || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return null;
        return url.origin;
      } catch { return null; }
    },
    getPortalName: () => config.get('general.name') || 'Municipality of Getafe',
    getLogoUrl: () => config.get('general.logo'),
    getContactEmail: () => config.get('contact.email') || config.get('general.supportEmail'),
  });
  return delivery.run(options);
}
