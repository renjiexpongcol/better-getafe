import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createNewsletterDelivery } from '../server/src/services/newsletterDelivery.js';

// One queued email in an in-memory PostgreSQL database built from the migrations.
async function harness(t, { subscriberActive = true, articlePublished = true } = {}) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE TABLE news (id TEXT PRIMARY KEY, status TEXT, published_at TIMESTAMPTZ, send_to_newsletter BOOLEAN, content_type TEXT);
    CREATE TABLE getafe_database_identity (id UUID, singleton BOOLEAN);
    CREATE TABLE auth_permissions (id TEXT PRIMARY KEY, category TEXT, label TEXT, description TEXT, sensitive BOOLEAN);
    CREATE TABLE auth_groups (id TEXT PRIMARY KEY, name TEXT, system_group BOOLEAN);
    CREATE TABLE auth_group_permissions (group_id TEXT, permission_id TEXT, created_at TIMESTAMPTZ, created_by TEXT);
  `);
  for (const migration of ['032_newsletter_subscriptions', '033_newsletter_confirmation', '068_newsletter_delivery']) {
    await db.exec(await readFile(new URL(`../database/migrations/postgresql/${migration}.sql`, import.meta.url), 'utf8'));
  }
  await db.query("INSERT INTO news VALUES('article-1',$1,NOW()-INTERVAL '1 hour',TRUE,'news')", [articlePublished ? 'published' : 'draft']);
  await db.query("INSERT INTO newsletter_subscriptions(id,email,status,confirmed_at) VALUES('subscriber-1','resident@example.com',$1,NOW())", [subscriberActive ? 'active' : 'unsubscribed']);
  await db.exec(`
    INSERT INTO newsletter_campaigns(id,campaign_type,source_article_id,title,subject,status,fanout_complete)
      VALUES('campaign-1','announcement','article-1','Getafe update','Getafe update','queued',TRUE);
    INSERT INTO newsletter_deliveries(id,campaign_id,subscription_id,delivery_kind,idempotency_key,recipient_email,subject,text_body,html_body)
      VALUES('delivery-1','campaign-1','subscriber-1','campaign','campaign:campaign-1:subscriber-1','resident@example.com','Getafe update','Read the Getafe update','<p>Getafe update</p>');
  `);
  const execute = async (sql, values = []) => {
    let index = 0;
    const result = await db.query(sql.replace(/\?/g, () => `$${++index}`), values);
    return [result.rows, { rowCount: result.affectedRows }];
  };
  const pool = { execute, getConnection: async () => ({
    execute, release() {},
    beginTransaction: () => db.exec('BEGIN'), commit: () => db.exec('COMMIT'), rollback: () => db.exec('ROLLBACK'),
  }) };
  const sent = [];
  const delivery = createNewsletterDelivery({
    getPortalPool: async () => pool,
    getCmsPool: async () => pool,
    getPublicOrigin: () => 'https://better-getafe.vercel.app',
    sendEmail: async (...args) => { sent.push(args); return { messageId: 'provider-123' }; },
    emailHealth: () => ({ status: 'healthy' }),
  });
  const statuses = async () => (await db.query('SELECT status FROM newsletter_deliveries')).rows.map(row => row.status);
  return { delivery, sent, statuses };
}

test('delivery worker emails only still-active subscribers for still-published newsletter content', async t => {
  const { delivery, sent, statuses } = await harness(t);
  const result = await delivery.processDeliveries({ limit: 1 });
  assert.equal(result.sent, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], 'resident@example.com');
  assert.equal(sent[0][1], 'Getafe update');
  assert.deepEqual(await statuses(), ['sent']);
});

test('delivery worker suppresses a campaign if the subscriber opted out before sending', async t => {
  const { delivery, sent, statuses } = await harness(t, { subscriberActive: false });
  const result = await delivery.processDeliveries({ limit: 1 });
  assert.equal(result.suppressed, 1);
  assert.equal(sent.length, 0);
  assert.deepEqual(await statuses(), ['suppressed']);
});

test('delivery worker suppresses an article after it is unpublished or deleted', async t => {
  const { delivery, sent, statuses } = await harness(t, { articlePublished: false });
  const result = await delivery.processDeliveries({ limit: 1 });
  assert.equal(result.suppressed, 1);
  assert.equal(sent.length, 0);
  assert.deepEqual(await statuses(), ['suppressed']);
});
