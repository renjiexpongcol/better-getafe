import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import { registerNewsletterAdminRoutes } from '../server/src/services/newsletterAdminRoutes.js';
import { createNewsletterDelivery } from '../server/src/services/newsletterDelivery.js';
import { createNewsletterHandlers } from '../server/src/services/newsletterRoutes.js';
import { createPostgresResource } from '../server/src/services/postgres.js';

async function newsletterDatabase(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE TABLE news (id TEXT PRIMARY KEY);
    CREATE TABLE getafe_database_identity (id UUID, singleton BOOLEAN);
    CREATE TABLE auth_permissions (id TEXT PRIMARY KEY, category TEXT, label TEXT, description TEXT, sensitive BOOLEAN);
    CREATE TABLE auth_groups (id TEXT PRIMARY KEY, name TEXT, system_group BOOLEAN);
    CREATE TABLE auth_group_permissions (group_id TEXT, permission_id TEXT, created_at TIMESTAMPTZ, created_by TEXT);
  `);
  for (const migration of ['032_newsletter_subscriptions', '033_newsletter_confirmation', '068_newsletter_delivery']) {
    await db.exec(await readFile(new URL(`../database/migrations/postgresql/${migration}.sql`, import.meta.url), 'utf8'));
  }
  const previousUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgresql://fixture:fixture@fixture.pooler.supabase.com/postgres?sslmode=require';
  let resource;
  try { resource = createPostgresResource({}, 'portalDatabase'); }
  finally {
    if (previousUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousUrl;
  }
  t.after(() => resource.pool.end());
  t.mock.method(resource.pool, 'query', ({ text, values }) => db.query(text, values));
  t.mock.method(resource.pool, 'connect', async () => ({
    query: (statement, values) => typeof statement === 'string'
      ? db.query(statement, values)
      : db.query(statement.text, statement.values),
    release() {},
  }));
  return { db, resource };
}

test('subscriber listing uses the PostgreSQL adapter for pagination and optional filters', async t => {
  const { db, resource } = await newsletterDatabase(t);
  await db.exec(`
    INSERT INTO newsletter_subscriptions(id,email,status,created_at) VALUES
      ('newest','active_percent%_tag@example.test','active','2026-11-03'),
      ('next','active_percentXXtag@example.test','active','2026-11-02'),
      ('oldest','pending@example.test','pending','2026-11-01');
  `);
  const app = express();
  const next = (_req, _res, proceed) => proceed();
  registerNewsletterAdminRoutes(app, { admin: next, permission: () => next, getPortalPool: async () => resource });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/api/admin/newsletter/subscribers`;
  async function list(query) {
    const result = await fetch(url + '?' + new URLSearchParams(query));
    assert.equal(result.status, 200, 'Subscriber listing should return HTTP 200');
    return result.json();
  }
  const all = await list({ limit: 50, offset: 0, search: '', status: '' });
  assert.equal(all.total, 3);
  assert.deepEqual(all.items.map(item => item.id), ['newest', 'next', 'oldest']);
  const page = await list({ limit: 1, offset: 1, status: 'active' });
  assert.deepEqual([page.total, page.limit, page.offset, page.items[0].id], [2, 1, 1, 'next']);
  const search = await list({ search: '%_tag', status: 'active' });
  assert.deepEqual([search.total, search.items[0].id], [1, 'newest']);
  assert.equal((await list({ offset: '1.5' })).offset, 1);
});

test('newsletter settings save via the PostgreSQL adapter and record the editor', async t => {
  const { db, resource } = await newsletterDatabase(t);
  const app = express();
  app.use(express.json());
  registerNewsletterAdminRoutes(app, {
    admin: (req, _res, next) => { req.admin = { id: 'editor-fixture' }; next(); },
    permission: () => (_req, _res, next) => next(),
    getPortalPool: async () => resource,
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/api/admin/newsletter/settings`;
  const changes = { batch_size: 25, send_news: false };
  const saved = await fetch(url, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(changes),
  });
  assert.equal(saved.status, 200);
  const { settings } = await (await fetch(url)).json();
  assert.equal(settings.batch_size, 25);
  assert.equal(settings.send_news, false);
  assert.equal(settings.send_announcements, true);
  const { rows } = await db.query("SELECT actor_id, details FROM newsletter_audit_log WHERE event='settings.updated'");
  assert.deepEqual(rows, [{ actor_id: 'editor-fixture', details: changes }]);
});

test('newsletter worker sends queued test and unsubscribe deliveries without a campaign', async t => {
  const { db, resource } = await newsletterDatabase(t);
  await db.exec(`
    UPDATE newsletter_settings SET enabled = FALSE;
    INSERT INTO newsletter_deliveries(id,delivery_kind,idempotency_key,recipient_email,subject,text_body,html_body) VALUES
      ('test','test','test:one','editor@example.test','Test email','Test','<p>Test</p>'),
      ('unsubscribe','unsubscribe','unsubscribe:one','resident@example.test','Unsubscribed','Unsubscribed','<p>Unsubscribed</p>'),
      ('welcome','welcome','welcome:one','resident@example.test','Welcome','Welcome','<p>Welcome</p>');
  `);
  const sent = [];
  const delivery = createNewsletterDelivery({
    getPortalPool: async () => resource,
    sendEmail: async (_recipient, subject) => { sent.push(subject); return { messageId: 'fixture-message' }; },
  });
  assert.equal((await delivery.processDeliveries()).sent, 2);
  assert.equal((await delivery.processDeliveries()).sent, 0);
  assert.deepEqual(sent.sort(), ['Test email', 'Unsubscribed']);
  const { rows } = await db.query('SELECT id,status,attempts FROM newsletter_deliveries ORDER BY id');
  assert.deepEqual(rows, [
    { id: 'test', status: 'sent', attempts: 1 },
    { id: 'unsubscribe', status: 'sent', attempts: 1 },
    { id: 'welcome', status: 'queued', attempts: 0 },
  ]);
});

test('newsletter worker creates one campaign per article or emergency advisory', async t => {
  const { db, resource } = await newsletterDatabase(t);
  const article = { id: 'news-1', title: 'Municipal update', slug: 'municipal-update', content_type: 'news', show_in_news: true };
  const banner = { id: 'banner-1', title: 'Municipal advisory', message: 'Advisory text', severity: 'advisory' };
  const cmsQueries = [];
  const delivery = createNewsletterDelivery({
    getPortalPool: async () => resource,
    getCmsPool: async () => ({ execute: async sql => { cmsQueries.push(sql); return [[sql.includes('FROM "news"') ? article : banner]]; } }),
    getPublicOrigin: () => 'https://example.test',
  });
  assert.equal((await delivery.queuePublishedAnnouncements()).campaigns, 1);
  assert.equal((await delivery.queuePublishedAnnouncements()).campaigns, 0);
  assert.match(cmsQueries[0], /NOT EXISTS \(SELECT 1 FROM newsletter_campaigns c WHERE c\.source_article_id="news"\."id"\)/);
  assert.equal((await delivery.queueEmergencyAdvisories()).campaigns, 1);
  assert.equal((await delivery.queueEmergencyAdvisories()).campaigns, 0);
  const { rows } = await db.query('SELECT source_article_id FROM newsletter_campaigns ORDER BY source_article_id');
  assert.deepEqual(rows.map(row => row.source_article_id), ['emergency:banner-1', 'news-1']);
});

function makeHarness({ captchaValid = true } = {}) {
  const templates = {
    confirmation: { template_key: 'confirmation', subject_template: 'Confirm Getafe updates', heading_template: 'Confirm your email', body_template: 'Please confirm this address.' },
    welcome: { template_key: 'welcome', subject_template: 'Welcome to Getafe', heading_template: 'You are subscribed', body_template: 'You will receive {{portalName}} updates.' },
    unsubscribe: { template_key: 'unsubscribe', subject_template: 'Unsubscribed', heading_template: 'You are unsubscribed', body_template: 'You will receive no more updates.' },
  };
  const state = { subscriber: null, deliveries: [], audit: [], afterQueue: 0, captchaCalls: 0 };
  const connection = {
    async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
    async execute(sql, values = []) {
      if (/SELECT "newsletter_settings"\.\* FROM/.test(sql)) return [[{ enabled: true, require_verification: true, send_welcome: true }], {}];
      if (/SELECT .*"send_welcome" FROM "newsletter_settings"/.test(sql)) return [[{ send_welcome: true }], {}];
      if (/FROM "newsletter_subscriptions" .*"email" = \? FOR UPDATE/.test(sql)) return [[state.subscriber?.email === values[0] ? state.subscriber : null].filter(Boolean), {}];
      if (/INSERT INTO "newsletter_subscriptions"/.test(sql)) {
        assert.match(sql, /ON CONFLICT \( "email" \) DO NOTHING/);
        const [, columns, expressions] = sql.match(/\(([^)]*)\) VALUES \((.*)\) ON CONFLICT/);
        let index = 0;
        const row = Object.fromEntries(columns.replaceAll('"', '').split(', ').map((column, position) => [column, expressions.split(', ')[position].includes('?') ? values[index++] : null]));
        const { id, email, status, confirmed_at: confirmedAt, confirmation_token_hash: confirmationHash, unsubscribe_token_hash: unsubscribeHash, consent_at: consentAt } = row;
        state.subscriber = { id, email, status, confirmed_at: confirmedAt, confirmation_token_hash: confirmationHash, confirmation_expires_at: confirmationHash ? new Date(Date.now() + 86_400_000) : null, unsubscribe_token_hash: unsubscribeHash, consent_at: consentAt, unsubscribed_at: null, suppressed_at: null };
        return [[state.subscriber], {}];
      }
      if (/FROM "newsletter_subscriptions" .*"confirmation_token_hash" = \? .*FOR UPDATE/.test(sql)) {
        const valid = state.subscriber?.confirmation_token_hash === values[0] && state.subscriber.confirmation_expires_at > new Date();
        return [[valid ? state.subscriber : null].filter(Boolean), {}];
      }
      if (/UPDATE "newsletter_subscriptions" SET "status" = \?, "confirmed_at" = COALESCE/.test(sql)) { state.subscriber.status = 'active'; state.subscriber.confirmed_at ||= new Date(); state.subscriber.consent_at ||= new Date(); return [[], {}]; }
      if (/UPDATE "newsletter_subscriptions" SET "confirmation_sent_at"/.test(sql)) { state.subscriber.confirmation_sent_at = values[0]; return [[], {}]; }
      if (/INSERT INTO "newsletter_unsubscribe_tokens"/.test(sql)) return [[], {}];
      if (/FROM "newsletter_templates" .*"template_key" = \?/.test(sql)) return [[templates[values[0]]].filter(Boolean), {}];
      if (/INSERT INTO "newsletter_deliveries"/.test(sql)) {
        const columns = sql.match(/\(([^)]*)\) VALUES/)[1].replaceAll('"', '').split(', ');
        const row = Object.fromEntries(columns.map((column, index) => [column, values[index]]));
        state.deliveries.push({ id: row.id, subscriptionId: row.subscription_id, kind: row.delivery_kind, key: row.idempotency_key, email: row.recipient_email, subject: row.subject, text: row.text_body, html: row.html_body }); return [[], {}]; }
      if (/INSERT INTO "?newsletter_audit_log"?/.test(sql)) { state.audit.push(values); return [[], {}]; }
      throw new Error(`Unmocked newsletter SQL: ${sql}`);
    },
  };
  const pool = { getConnection: async () => connection };
  const handlers = createNewsletterHandlers({
    getPortalPool: async () => pool,
    getPublicOrigin: () => 'https://better-getafe.vercel.app',
    verifyCaptcha: async token => { state.captchaCalls++; return captchaValid && token === 'captcha-ok'; },
    captchaRequired: () => true,
    afterQueue: async () => { state.afterQueue++; },
    createId: crypto.randomUUID,
  });
  return { handlers, state };
}

function response() {
  return {
    statusCode: 200, body: null, contentType: '',
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    type(value) { this.contentType = value; return this; },
    send(body) { this.body = body; return this; },
  };
}

test('subscription requires valid captcha, queues one expiring confirmation, then queues a separate welcome only once', async () => {
  const { handlers, state } = makeHarness();
  const rejected = response();
  await handlers.subscribe({ body: { email: 'resident@example.com', captchaToken: 'wrong' } }, rejected);
  assert.equal(rejected.statusCode, 400);
  assert.equal(state.subscriber, null);

  const subscribed = response();
  await handlers.subscribe({ body: { email: 'Resident@example.com', captchaToken: 'captcha-ok' } }, subscribed);
  assert.equal(subscribed.statusCode, 200);
  assert.equal(state.subscriber.email, 'resident@example.com');
  assert.equal(state.subscriber.status, 'pending');
  assert.equal(state.subscriber.confirmed_at, null);
  assert.equal(state.deliveries.length, 1);
  assert.equal(state.deliveries[0].kind, 'confirmation');
  assert.match(state.deliveries[0].html, /expires in 24 hours/i);
  assert.match(state.deliveries[0].html, /https:\/\/better-getafe\.vercel\.app\/newsletter\/subscribe\//);

  const repeat = response();
  await handlers.subscribe({ body: { email: 'resident@example.com', captchaToken: 'captcha-ok' } }, repeat);
  assert.equal(repeat.statusCode, 200);
  assert.equal(state.deliveries.length, 1);

  const token = state.deliveries[0].html.match(/newsletter\/subscribe\/([A-Za-z0-9_-]{40,60})/)?.[1];
  assert.ok(token, 'confirmation message contains an opaque token');
  const confirmed = response();
  await handlers.confirm({ params: { token } }, confirmed);
  assert.equal(confirmed.statusCode, 200);
  assert.equal(state.subscriber.status, 'active');
  assert.ok(state.subscriber.confirmed_at);
  assert.equal(state.deliveries.length, 2);
  assert.equal(state.deliveries[1].kind, 'welcome');
  assert.match(state.deliveries[1].html, /Unsubscribe from email updates/);

  const replay = response();
  await handlers.confirm({ params: { token } }, replay);
  assert.equal(replay.statusCode, 200);
  assert.equal(state.deliveries.length, 2);
  assert.equal(state.audit.length, 2);
  assert.equal(state.afterQueue, 3);
});
