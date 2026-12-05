import assert from 'node:assert/strict';
import test from 'node:test';
import { createNewsletterDelivery } from '../server/src/services/newsletterDelivery.js';

function harness({ subscriberActive = true, articlePublished = true } = {}) {
  const calls = { sent: [], statuses: [] };
  const deliveryRow = {
    id: 'delivery-1', campaign_id: 'campaign-1', subscription_id: 'subscriber-1', delivery_kind: 'campaign',
    idempotency_key: 'campaign:campaign-1:subscriber-1', recipient_email: 'resident@example.com',
    subject: 'Getafe update', text_body: 'Read the Getafe update', html_body: '<p>Getafe update</p>',
    status: 'queued', attempts: 0, campaign_type: 'announcement', source_article_id: 'article-1',
  };
  const campaign = { status: 'queued' };
  const portal = {
    async execute(sql, values = []) {
      if (/SELECT enabled,batch_size FROM newsletter_settings/.test(sql)) return [[{ enabled: true, batch_size: 20 }], {}];
      if (/SELECT id FROM newsletter_subscriptions/.test(sql)) return [[subscriberActive ? { id: 'subscriber-1' } : null].filter(Boolean), {}];
      if (/UPDATE newsletter_deliveries SET status='sent'/.test(sql)) { calls.statuses.push('sent'); return [[], {}]; }
      if (/UPDATE newsletter_deliveries SET status='suppressed'/.test(sql)) { calls.statuses.push('suppressed'); return [[], {}]; }
      if (/UPDATE newsletter_deliveries SET status=\?/.test(sql)) return [[], {}];
      if (/UPDATE newsletter_campaigns SET status='cancelled'/.test(sql)) return [[], {}];
      if (/UPDATE newsletter_campaigns SET status='sending'/.test(sql)) return [[], {}];
      if (/UPDATE newsletter_campaigns c SET status=CASE/.test(sql)) return [[], {}];
      throw new Error(`Unmocked portal SQL: ${sql}`);
    },
    async getConnection() {
      return {
        async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
        async execute(sql) {
          if (/SELECT d\.\*,c\.campaign_type,c\.source_article_id/.test(sql)) return [[deliveryRow.status === 'queued' ? { ...deliveryRow } : null].filter(Boolean), {}];
          if (/UPDATE newsletter_deliveries SET status='sending'/.test(sql)) { deliveryRow.status = 'sending'; deliveryRow.attempts++; return [[], {}]; }
          throw new Error(`Unmocked portal connection SQL: ${sql}`);
        },
      };
    },
  };
  const cms = { async execute(sql) {
    assert.match(sql, /status='published'/);
    assert.match(sql, /send_to_newsletter=TRUE/);
    return [[articlePublished ? { id: 'article-1' } : null].filter(Boolean), {}];
  } };
  const delivery = createNewsletterDelivery({
    getPortalPool: async () => portal,
    getCmsPool: async () => cms,
    getPublicOrigin: () => 'https://better-getafe.vercel.app',
    sendEmail: async (...args) => { calls.sent.push(args); return { messageId: 'provider-123' }; },
    emailHealth: () => ({ status: 'healthy' }),
  });
  return { delivery, calls };
}

test('delivery worker emails only still-active subscribers for still-published newsletter content', async () => {
  const { delivery, calls } = harness();
  const result = await delivery.processDeliveries({ limit: 1 });
  assert.equal(result.sent, 1);
  assert.equal(calls.sent.length, 1);
  assert.equal(calls.sent[0][0], 'resident@example.com');
  assert.equal(calls.sent[0][1], 'Getafe update');
  assert.deepEqual(calls.statuses, ['sent']);
});

test('delivery worker suppresses a campaign if the subscriber opted out before sending', async () => {
  const { delivery, calls } = harness({ subscriberActive: false });
  const result = await delivery.processDeliveries({ limit: 1 });
  assert.equal(result.suppressed, 1);
  assert.equal(calls.sent.length, 0);
  assert.deepEqual(calls.statuses, ['suppressed']);
});

test('delivery worker suppresses an article after it is unpublished or deleted', async () => {
  const { delivery, calls } = harness({ articlePublished: false });
  const result = await delivery.processDeliveries({ limit: 1 });
  assert.equal(result.suppressed, 1);
  assert.equal(calls.sent.length, 0);
  assert.deepEqual(calls.statuses, ['suppressed']);
});
