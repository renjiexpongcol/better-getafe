import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { createNewsletterHandlers } from '../server/src/services/newsletterRoutes.js';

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
      if (/SELECT \* FROM newsletter_settings WHERE id=TRUE/.test(sql)) return [[{ enabled: true, require_verification: true, send_welcome: true }], {}];
      if (/SELECT send_welcome FROM newsletter_settings/.test(sql)) return [[{ send_welcome: true }], {}];
      if (/SELECT \* FROM newsletter_subscriptions WHERE email=\? FOR UPDATE/.test(sql)) return [[state.subscriber?.email === values[0] ? state.subscriber : null].filter(Boolean), {}];
      if (/INSERT INTO newsletter_subscriptions/.test(sql)) {
        const [id, email, status, confirmedAt, confirmationHash, _verification, unsubscribeHash, consentAt] = values;
        state.subscriber = { id, email, status, confirmed_at: confirmedAt, confirmation_token_hash: confirmationHash, confirmation_expires_at: confirmationHash ? new Date(Date.now() + 86_400_000) : null, unsubscribe_token_hash: unsubscribeHash, consent_at: consentAt, unsubscribed_at: null, suppressed_at: null };
        return [[state.subscriber], {}];
      }
      if (/SELECT \* FROM newsletter_subscriptions\s+WHERE confirmation_token_hash=\?/.test(sql)) {
        const valid = state.subscriber?.confirmation_token_hash === values[0] && state.subscriber.confirmation_expires_at > new Date();
        return [[valid ? state.subscriber : null].filter(Boolean), {}];
      }
      if (/UPDATE newsletter_subscriptions SET status='active'/.test(sql)) { state.subscriber.status = 'active'; state.subscriber.confirmed_at ||= new Date(); state.subscriber.consent_at ||= new Date(); return [[], {}]; }
      if (/UPDATE newsletter_subscriptions SET confirmation_sent_at/.test(sql)) { state.subscriber.confirmation_sent_at = values[0]; return [[], {}]; }
      if (/INSERT INTO newsletter_unsubscribe_tokens/.test(sql)) return [[], {}];
      if (/SELECT \* FROM newsletter_templates WHERE template_key=\?/.test(sql)) return [[templates[values[0]]].filter(Boolean), {}];
      if (/INSERT INTO newsletter_deliveries/.test(sql)) { state.deliveries.push({ id: values[0], subscriptionId: values[1], kind: values[2], key: values[3], email: values[4], subject: values[5], text: values[6], html: values[7] }); return [[], {}]; }
      if (/INSERT INTO newsletter_audit_log/.test(sql)) { state.audit.push(values); return [[], {}]; }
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
