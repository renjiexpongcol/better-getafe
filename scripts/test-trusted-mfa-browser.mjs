import assert from 'node:assert/strict';
import test from 'node:test';
import { createTrustedMfaBrowser, trustedBrowserCookie, TRUSTED_BROWSER_DURATION } from '../server/src/services/trustedMfaBrowser.js';
import { resolveApiRoutePolicy } from '../server/src/services/apiRoutePolicy.js';

function harness() {
  let now = 1000;
  const store = new Map();
  const service = createTrustedMfaBrowser('fixture-secret', {
    now: () => now,
    read: key => store.get(key)?.value,
    transact: async (key, work) => {
      const next = work(store.get(key)?.value);
      if (next.value) store.set(key, next);
      else store.delete(key);
      return next.result;
    },
  });
  const user = { id: 'user-1', role: 'resident', password: 'fixture-password-hash', updated_at: '2026-12-06T00:00:00Z', mfa_enabled: true, mfa_secret_encrypted: 'fixture-mfa' };
  const browser = { user, kind: 'portal', userAgent: 'Fixture browser A' };
  const session = { id: user.id, kind: 'portal', sid: 'fresh-mfa-session', authenticatorVerified: true };
  return { service, store, browser, session, advance: milliseconds => { now += milliseconds; } };
}

test('a remembered browser is account-bound and expires 24 hours after consent', async () => {
  const { service, store, browser, session, advance } = harness();
  const offerId = await service.offer({ ...browser, sessionId: session.sid });
  const choice = { ...browser, session, offerId, remember: true };
  assert.equal(await service.choose({ ...choice, userAgent: 'Fixture browser B' }), null);
  assert.equal(await service.choose({ ...choice, session: { ...session, sid: 'another-session' } }), null);
  const { token } = await service.choose(choice);
  assert.equal(await service.choose(choice), null);
  assert.ok(!JSON.stringify([...store.values()]).includes(token));
  assert.ok(!JSON.stringify([...store.values()]).includes(browser.userAgent));
  assert.equal(await service.matches({ ...browser, token }), true);
  assert.equal(await service.matches(browser), false);
  assert.equal(await service.matches({ ...browser, token, userAgent: 'Fixture browser B' }), false);
  assert.equal(await service.matches({ ...browser, token, kind: 'cms' }), false);
  assert.equal(await service.matches({ ...browser, token, user: { ...browser.user, id: 'another-user' } }), false);
  assert.equal(await service.matches({ ...browser, token, user: { ...browser.user, password: 'changed' } }), false);
  assert.equal(await service.matches({ ...browser, token, user: { ...browser.user, mfa_secret_encrypted: 'new-mfa' } }), false);
  advance(TRUSTED_BROWSER_DURATION - 1);
  assert.equal(await service.matches({ ...browser, token }), true);
  advance(1);
  assert.equal(await service.matches({ ...browser, token }), false);
  assert.match(trustedBrowserCookie(token, true), /^__Host-getafe_mfa_browser=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=86400; Secure$/);
});

test('decline, expired consent, and revocation cannot create a trusted browser', async () => {
  const { service, browser, session, advance } = harness();
  const freshOffer = () => service.offer({ ...browser, sessionId: session.sid });
  const choose = (offerId, remember) => service.choose({ ...browser, session, offerId, remember });
  const declined = await freshOffer();
  assert.deepEqual(await choose(declined, false), { token: null });
  assert.equal(await choose(declined, true), null);
  const expired = await freshOffer();
  advance(5 * 60 * 1000);
  assert.equal(await choose(expired, true), null);
  const { token } = await choose(await freshOffer(), true);
  const revoked = await freshOffer();
  await service.revoke(browser);
  assert.equal(await choose(revoked, true), null);
  assert.equal(await service.matches({ ...browser, token }), false);
});

test('signing out a rotated session revokes its browser credential without its cookie', async () => {
  const { service, browser, session } = harness();
  const offerId = await service.offer({ ...browser, sessionId: session.sid });
  const { token } = await service.choose({ ...browser, session, offerId, remember: true });
  const rotated = await service.rotate({ ...browser, token, sessionId: 'new-session' });
  assert.equal(await service.forget({ ...browser, sessionId: session.sid }), null);
  assert.deepEqual(await service.forget({ ...browser, sessionId: 'new-session' }), { current: false });
  assert.equal(await service.rotate({ ...browser, token: rotated.token }), null);
});

test('remembering a browser requires a protected session endpoint', () => {
  const policy = resolveApiRoutePolicy('POST', '/api/auth/mfa/browser');
  assert.equal(policy.access, 'SESSION');
  assert.equal(policy.csrf, 'cookie token + origin');
  assert.equal(resolveApiRoutePolicy('GET', '/api/auth/mfa/browser').methodAllowed, false);
});

test('server suppresses the prompt for exactly 24 hours without remembering MFA when No was selected', async () => {
  const { service, browser, session, advance } = harness();
  const offerId = await service.offer({ ...browser, sessionId: session.sid });
  const { token } = await service.choose({ ...browser, session, offerId, remember: false, suppressPrompt: true });
  const context = { ...browser, token };
  assert.equal(await service.matches(context), false);
  assert.equal(await service.isPromptSuppressed(context), true);
  assert.equal(await service.isPromptSuppressed(browser), false);
  assert.equal(await service.isPromptSuppressed({ ...context, userAgent: 'Fixture browser B' }), false);
  advance(TRUSTED_BROWSER_DURATION - 1);
  assert.equal(await service.isPromptSuppressed(context), true);
  advance(1);
  assert.equal(await service.isPromptSuppressed(context), false);
});

test('Yes with prompt suppression expires on the same schedule as MFA trust', async () => {
  const { service, browser, session, advance } = harness();
  const offerId = await service.offer({ ...browser, sessionId: session.sid });
  const { token } = await service.choose({ ...browser, session, offerId, remember: true, suppressPrompt: true });
  const context = { ...browser, token };
  assert.equal(await service.matches(context), true);
  assert.equal(await service.isPromptSuppressed(context), true);
  advance(TRUSTED_BROWSER_DURATION);
  assert.equal(await service.matches(context), false);
  assert.equal(await service.isPromptSuppressed(context), false);
});

test('a trusted credential rotates once, keeps its original expiration, and rejects replay', async () => {
  const { service, store, browser, session, advance } = harness();
  const offerId = await service.offer({ ...browser, sessionId: session.sid });
  const original = await service.choose({ ...browser, session, offerId, remember: true });
  const [listedBefore] = await service.list({ ...browser, token: original.token });
  advance(1000);
  const attempts = await Promise.all([
    service.rotate({ ...browser, token: original.token }),
    service.rotate({ ...browser, token: original.token }),
  ]);
  const [rotated] = attempts.filter(Boolean);
  assert.equal(attempts.filter(Boolean).length, 1);
  assert.equal(await service.matches({ ...browser, token: original.token }), false);
  assert.ok(!JSON.stringify([...store.values()]).includes(rotated.token));
  assert.equal(rotated.expiresAt, listedBefore.expiresAt);
  assert.equal((await service.list({ ...browser, token: rotated.token }))[0].id, listedBefore.id);
  advance(TRUSTED_BROWSER_DURATION - 1000);
  assert.equal(await service.rotate({ ...browser, token: rotated.token }), null);
});

test('device revocation is account-scoped and sign-out consumes pending consent', async () => {
  const { service, browser, session } = harness();
  const newOffer = () => service.offer({ ...browser, sessionId: session.sid });
  const choose = async offerId => service.choose({ ...browser, session, offerId, remember: true });
  const { token } = await choose(await newOffer());
  const [device] = await service.list({ ...browser, token });
  assert.equal(device.current, true);
  assert.equal(await service.forget({ ...browser, user: { ...browser.user, id: 'another-account' }, id: device.id }), null);
  assert.equal(await service.rotate({ ...browser, token: 'x'.repeat(43) }), null);
  assert.equal(await service.rotate({ ...browser, user: { ...browser.user, password: 'new-hash' }, token }), null);
  const pending = await newOffer();
  assert.deepEqual(await service.forget({ ...browser, token, sessionId: session.sid }), { current: true });
  assert.deepEqual(await service.list({ ...browser, token }), []);
  assert.equal(await service.rotate({ ...browser, token }), null);
  assert.equal(await choose(pending), null);
  const policy = resolveApiRoutePolicy('DELETE', '/api/auth/remembered-browsers/fixture');
  assert.equal(policy.access, 'SESSION');
  assert.equal(policy.csrf, 'cookie token + origin');
});
