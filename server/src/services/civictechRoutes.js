import { sqlNow, tableRepository } from '../database/tableRepository.js';
import { noteCause } from './diagnostics.js';
import crypto from 'node:crypto';
import { getPortalPool } from './database.js';
import { stateKey, stateTransaction } from './authState.js';
import { resolveClient } from './trafficProtection.js';

const categories = new Set([
  'Feature Request', 'Improvement', 'Bug Report', 'User Experience',
  'Accessibility', 'Data Correction', 'Digital Services', 'Open Data',
  'Integration', 'Community Initiative', 'General Suggestion',
]);

const cleanText = (value, limit) => typeof value === 'string'
  ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, limit)
  : '';

async function consumeSubmissionLimit(client) {
  const key = stateKey('civictech-submit', client);
  return stateTransaction(key, current => {
    const now = Date.now();
    const timestamps = Array.isArray(current) ? current.filter(value => Number.isFinite(value) && value > now - 86400000) : [];
    const recent = timestamps.filter(value => value > now - 600000).length;
    if (recent >= 5 || timestamps.length >= 20) return { value: timestamps, expires: timestamps[0] + 86400000, result: false };
    const next = [...timestamps, now];
    return { value: next, expires: now + 86400000, result: true };
  });
}

function createReference() {
  const year = new Date().getUTCFullYear();
  const suffix = [...crypto.randomBytes(6)].map(byte => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[byte % 32]).join('');
  return `CIVIC-${year}-${suffix}`;
}

function discordWebhook() {
  const value = String(process.env.CIVICTECH_DISCORD_WEBHOOK_URL || '').trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'discord.com' || !/^\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/.test(url.pathname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

async function notifyDiscord({ reference, category, moduleName }) {
  const webhook = discordWebhook();
  if (!webhook) return 'not_configured';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const response = await fetch(webhook, {
      method: 'POST',
      redirect: 'error',
      signal: controller.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        allowed_mentions: { parse: [] },
        embeds: [{
          title: 'New CivicTech idea submitted',
          color: 15418713,
          fields: [
            { name: 'Reference', value: reference, inline: true },
            { name: 'Category', value: category, inline: true },
            { name: 'Portal area', value: moduleName || 'Not specified', inline: true },
          ],
          footer: { text: 'Saved for CivicTech moderation' },
          timestamp: new Date().toISOString(),
        }],
      }),
    });
    return response.ok ? 'sent' : 'failed';
  } catch {
    return 'failed';
  } finally {
    clearTimeout(timeout);
  }
}

async function drainDiscordNotifications(pool, { reference, limit = 10 } = {}) {
  const [claimed] = await pool.execute(`WITH candidates AS (
      SELECT id FROM civictech_requests
      WHERE discord_notification_status IN ('pending', 'sending')
        AND discord_notification_next_attempt_at <= CURRENT_TIMESTAMP
        AND (?::text IS NULL OR reference_number = ?)
      ORDER BY created_at
      LIMIT ?
      FOR UPDATE SKIP LOCKED
    )
    UPDATE civictech_requests AS request
    SET discord_notification_status = 'sending',
        discord_notification_next_attempt_at = CURRENT_TIMESTAMP + INTERVAL '5 minutes'
    FROM candidates
    WHERE request.id = candidates.id
    RETURNING request.id, request.reference_number, request.category, request.portal_module,
      request.discord_notification_attempts`, [reference || null, reference || null, limit]);

  let sent = 0;
  for (const item of claimed || []) {
    const result = await notifyDiscord({ reference: item.reference_number, category: item.category, moduleName: item.portal_module });
    if (result === 'sent') {
      await tableRepository(pool, 'civictech_requests').update({ id: item.id }, { discord_notification_status: 'sent', discord_notification_sent_at: sqlNow });
      sent += 1;
      continue;
    }
    const attempts = Number(item.discord_notification_attempts || 0) + (result === 'failed' ? 1 : 0);
    const delayMinutes = result === 'not_configured' ? 15 : Math.min(1440, 2 ** Math.min(attempts, 10));
    await pool.execute(`UPDATE civictech_requests SET discord_notification_status = 'pending',
      discord_notification_attempts = ?,
      discord_notification_next_attempt_at = CURRENT_TIMESTAMP + (? * INTERVAL '1 minute')
      WHERE id = ?`, [attempts, delayMinutes, item.id]);
    console.warn(JSON.stringify({ event: 'civictech_discord_delivery_deferred', reference: item.reference_number, reason: result }));
  }
  return { claimed: claimed?.length || 0, sent };
}

export async function retryCivicTechDiscordNotifications({ limit = 25 } = {}) {
  const pool = await getPortalPool();
  return drainDiscordNotifications(pool, { limit: Math.max(1, Math.min(100, limit)) });
}

export function registerCivicTechRoutes(app) {
  app.post('/api/civictech/requests', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const title = cleanText(body.title, 120);
    const description = cleanText(body.description, 4000);
    const category = cleanText(body.category, 40);
    const moduleName = cleanText(body.module, 80);
    if (title.length < 8 || description.length < 20 || !categories.has(category)) {
      return res.status(422).json({ error: 'Enter a title, choose a category, and describe your idea in at least 20 characters.' });
    }
    const client = resolveClient(req).value;
    if (!await consumeSubmissionLimit(client)) return res.status(429).json({ error: 'Too many ideas were submitted from this connection. Please try again later.' });

    let pool;
    try { pool = await getPortalPool(); }
    catch (error) { noteCause(error); return res.status(503).json({ error: 'Idea submissions are temporarily unavailable. Please try again later.' }); }
    let saved;
    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
        const reference = createReference();
        const [rows] = await pool.execute(
          `INSERT INTO civictech_requests (id, reference_number, title, description, category, portal_module, status, discord_notification_status)
           VALUES (?, ?, ?, ?, ?, ?, 'pending_moderation', 'pending') RETURNING reference_number`,
          [crypto.randomUUID(), reference, title, description, category, moduleName || null],
        );
        saved = rows?.[0];
        if (saved) break;
        } catch (error) {
          if (error?.code !== '23505' || attempt === 2) throw error;
        }
      }
    } catch (error) { noteCause(error);
      return res.status(503).json({ error: 'Your idea could not be saved. Please try again.' });
    }
    if (!saved?.reference_number) return res.status(503).json({ error: 'Your idea could not be saved. Please try again.' });

    let notification = 'pending';
    try {
      const result = await drainDiscordNotifications(pool, { reference: saved.reference_number, limit: 1 });
      notification = result.sent ? 'sent' : 'pending';
    } catch {
      console.warn(JSON.stringify({ event: 'civictech_discord_delivery_deferred', reference: saved.reference_number, reason: 'delivery_error' }));
    }
    console.info(JSON.stringify({ event: 'civictech_submission_saved', reference: saved.reference_number, notification }));
    return res.status(201).json({ message: 'Your idea was received and is awaiting community moderation.', referenceNumber: saved.reference_number, notificationStatus: notification });
  });
}
