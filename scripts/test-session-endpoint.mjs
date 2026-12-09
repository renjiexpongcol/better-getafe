import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { createSessionEndpoint } from '../server/src/services/sessionEndpoint.js';
import { persistentMfaSession, signSessionToken, verifySessionToken } from '../server/src/services/sessionToken.js';
import { proofKeyThumbprint, verifySessionProof } from '../server/src/services/sessionProof.js';
import { requestJson } from '../src/services/apiTransport.js';
import { createSessionRegistry } from '../server/src/services/sessionRegistry.js';

const secret = 'session-test-secret';
const user = { id: 'fixture', name: 'Staff', email: 'staff@example.test', role: 'staff', updated_at: 'version', password: 'NEVER_RETURN', mfa_secret: 'NEVER_RETURN', recovery_codes: ['NEVER_RETURN'] };
const proofPair = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const proofKey = proofPair.publicKey.export({ format: 'jwk' });
const publicProofKey = { kty: 'EC', crv: 'P-256', x: proofKey.x, y: proofKey.y };
const signProof = (privateKey, claims) => {
  const encoded = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signature = crypto.sign('sha256', Buffer.from(encoded), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${encoded}.${signature}`;
};
const makeProof = (privateKey = proofPair.privateKey, jti = crypto.randomBytes(18).toString('base64url'), target = '/api/auth/me') => signProof(privateKey, { htm: 'GET', htu: target, iat: Date.now(), jti });
function signed(patch = {}) {
  const payload = Buffer.from(JSON.stringify({ id: user.id, sid: 'fixture-session', kind: 'cms', role: user.role, updatedAt: 'version', proofKey: publicProofKey, proofJkt: proofKeyThumbprint(publicProofKey), iat: Date.now() - 1000, exp: Date.now() + 60000, ...patch })).toString('base64url');
  return payload + '.' + crypto.createHmac('sha256', secret).update(payload).digest('base64url');
}
async function request(token, overrides = {}, headers = {}, withProof = true) {
  let lookups = 0;
  const endpoint = createSessionEndpoint({
    authenticated: req => {
      const session = verifySessionToken(token || '', secret, { sessionMinutes: 60, rememberDays: 30 });
      const proof = withProof && verifySessionProof(session, headers['x-getafe-proof'] || makeProof(), req.method, req.originalUrl);
      req.sessionProof = proof;
      return proof ? session : null;
    },
    readCookies: () => token ? { getafe_session: token } : {}, SESSION_COOKIE: 'getafe_session',
    config: { get: key => key === 'authentication.sessionWarningMinutes' ? 5 : false },
    clearSessionCookie: res => { res.cleared = true; }, tokenIsRevoked: async () => false,
    getCmsUserById: async () => { lookups++; return user; }, getPortalUserById: async () => ({ ...user, role: 'resident' }),
    sessionUpdatedAt: account => account.updated_at,
    effectiveAccessFor: async () => ({ groups: [{ id: 'support', name: 'Support', secret: 'NEVER_RETURN' }], permissions: [{ id: 'content.read', allowed: true }, { id: 'users.manage', allowed: false }] }),
    googleOnboarding: async () => ({ setupRequired: false }), logApiFailure: () => {}, ...overrides,
  });
  const response = { statusCode: 200, headers: {}, setHeader(key, value) { this.headers[key] = value; }, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await endpoint({ headers, method: 'GET', originalUrl: '/api/auth/me' }, response);
  assert.match(response.headers['Cache-Control'], /no-store/);
  return { ...response, lookups };
}
test('a session check without credentials returns a cache-private signed-out response', async () => {
  const response = await request(undefined, {}, { cookie: 'preferences=fixture' });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, { user: null });
  assert.equal(response.headers.Vary, 'Cookie');
  assert.equal(response.lookups, 0);
  assert.equal(response.cleared, undefined);
});
test('MFA stay-signed-in tokens preserve the registered session ID and expire at 24 hours', () => {
  const now = Date.now();
  const policy = { sessionMinutes: 30, rememberDays: 30 };
  const original = verifySessionToken(signed({ authenticatorVerified: true }), secret, policy, now);
  const persistent = persistentMfaSession(original, now);
  const token = signSessionToken(persistent, secret);
  const expires = now + 86_400_000;
  assert.equal(persistent.sid, original.sid);
  assert.equal(persistent.exp, expires);
  assert.equal(verifySessionToken(token, secret, policy, expires - 1)?.authenticatorVerified, true);
  assert.equal(verifySessionToken(token, secret, policy, expires), null);
  assert.equal(verifySessionToken('', secret, policy, now), null);
});
test('malformed, forged and expired sessions return 401 without an account lookup', async () => {
  for (const token of ['invalid', signed() + 'forged', signed({ exp: Date.now() - 1 }), signed({ iat: Date.now() - 3600001 })]) {
    const response = await request(token);
    assert.equal(response.statusCode, 401);
    assert.equal(response.body.user, null);
    assert.equal(response.lookups, 0);
    assert.equal(response.cleared, true);
  }
  const invalidBearer = await request(undefined, {}, { authorization: 'Bearer invalid' });
  assert.equal(invalidBearer.statusCode, 401);
  assert.equal(invalidBearer.cleared, undefined);
});
test('valid sessions return only allowlisted account and access fields', async () => {
  const response = await request(signed());
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.user.id, user.id);
  assert.deepEqual(response.body.user.permissions, ['content.read']);
  assert.deepEqual(response.body.user.groups, [{ id: 'support', name: 'Support' }]);
  assert.doesNotMatch(JSON.stringify(response.body), /NEVER_RETURN|password|mfa_secret|recovery_codes/);
});
test('active QA tester sessions expose only their explicitly assigned read-only modules and permissions', async () => {
  const tester = { ...user, role: 'qa_tester', qa_active: true, qa_modules: ['dashboard', 'content'] };
  const response = await request(signed({ role: 'qa_tester' }), {
    getCmsUserById: async () => tester,
    effectiveAccessFor: async () => ({ groups: [], permissions: [] }),
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.user.role, 'qa_tester');
  assert.deepEqual(response.body.user.qaModules, ['dashboard', 'content']);
  assert.deepEqual(response.body.user.permissions, ['admin.dashboard.view', 'content.news.manage']);
  assert.equal(response.body.admin, true);
  assert.doesNotMatch(JSON.stringify(response.body), /password|mfa_secret|recovery_codes/);
});
test('disabled QA tester sessions are revoked and their cookie is cleared', async () => {
  const response = await request(signed({ role: 'qa_tester' }), {
    getCmsUserById: async () => ({ ...user, role: 'qa_tester', qa_active: false, qa_modules: ['dashboard'] }),
  });
  assert.equal(response.statusCode, 401);
  assert.equal(response.cleared, true);
});
test('a copied session cookie without the browser private-key proof is rejected', async () => {
  const response = await request(signed(), {}, { cookie: 'getafe_session=copied' }, false);
  assert.equal(response.statusCode, 401);
  assert.equal(response.body.user, null);
  assert.equal(response.lookups, 0);
  assert.equal(response.cleared, true);
});
test('legacy bearer sessions without a bound browser key fail closed', async () => {
  const response = await request(signed({ proofKey: null, proofJkt: null }));
  assert.equal(response.statusCode, 401);
  assert.equal(response.lookups, 0);
  assert.equal(response.cleared, true);
});
test('a proof signed by another device key cannot present a copied session cookie', async () => {
  const other = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const response = await request(signed(), {}, { cookie: 'getafe_session=copied', 'x-getafe-proof': makeProof(other.privateKey) });
  assert.equal(response.statusCode, 401);
  assert.equal(response.lookups, 0);
});
test('request proofs are bound to method, exact path, and a short time window', () => {
  const session = { proofKey: publicProofKey, proofJkt: proofKeyThumbprint(publicProofKey) };
  const proof = signProof(proofPair.privateKey, { htm: 'GET', htu: '/api/auth/me', iat: Date.now(), jti: 'proof-identifier-that-is-long-enough' });
  assert.ok(verifySessionProof(session, proof, 'GET', '/api/auth/me'));
  assert.equal(verifySessionProof(session, proof, 'POST', '/api/auth/me'), null);
  assert.equal(verifySessionProof(session, proof, 'GET', '/api/admin/users'), null);
  const expired = signProof(proofPair.privateKey, { htm: 'GET', htu: '/api/auth/me', iat: Date.now() - 61_000, jti: 'expired-proof-identifier-long-enough' });
  assert.equal(verifySessionProof(session, expired, 'GET', '/api/auth/me'), null);
});
test('a separately authenticated device remains valid with its own bound key', async () => {
  const other = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const exported = other.publicKey.export({ format: 'jwk' });
  const otherPublicKey = { kty: 'EC', crv: 'P-256', x: exported.x, y: exported.y };
  const otherToken = signed({ sid: 'other-device-session', proofKey: otherPublicKey, proofJkt: proofKeyThumbprint(otherPublicKey) });
  const response = await request(otherToken, {}, { cookie: 'getafe_session=other-device', 'x-getafe-proof': makeProof(other.privateKey) });
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.user.id, user.id);
});
test('a request proof identifier cannot be replayed, while a fresh proof permits another tab', async () => {
  const used = new Set();
  const session = { id: 'fixture', sid: 'tab-session', kind: 'cms', role: 'staff', exp: Date.now() + 60_000 };
  const registry = createSessionRegistry({
    redis: {
      set: async key => used.has(key) ? null : (used.add(key), 'OK'),
      eval: async () => [1, Date.now() + 60_000, Date.now(), Date.now() + 60_000],
    },
    redisKeys: { session: id => `session:${id}`, userSessions: () => 'sessions', userSessionKeys: () => 'keys', sessionProof: (sid, jti) => `proof:${sid}:${jti}` },
    isRedisReady: () => true,
    config: { get: key => key === 'authentication.sessionIdleEnabled' ? false : 30 },
    readState: async () => false, putState: async () => {}, stateKey: (...parts) => parts.join(':'),
    environment: 'production',
  });
  assert.equal(await registry.tokenIsRevoked(session, { proofJti: 'shared-proof-id' }), false);
  assert.equal(await registry.tokenIsRevoked(session, { proofJti: 'shared-proof-id' }), true);
  assert.equal(await registry.tokenIsRevoked(session, { proofJti: 'fresh-proof-id' }), false);
});
test('revoked, idle-expired, missing-account and changed-account sessions return 401', async () => {
  for (const overrides of [
    { tokenIsRevoked: async () => true },
    { tokenIsRevoked: async session => { session.idleExpiresAt = Date.now() - 1; return true; } },
    { getCmsUserById: async () => null },
    { getCmsUserById: async () => ({ ...user, role: 'resident' }) },
    { getCmsUserById: async () => ({ ...user, updated_at: 'changed' }) },
  ]) assert.equal((await request(signed(), overrides)).statusCode, 401);
});

test('a password change rejects both existing session cookies while a freshly issued session works', async () => {
  const current = { ...user, updated_at: 'new-password-version' };
  const overrides = { getCmsUserById: async () => current };
  const prior = signed({ sid: 'first-device', remember: true });
  const other = signed({ sid: 'second-device' });
  assert.equal((await request(prior, overrides)).statusCode, 401);
  assert.equal((await request(other, overrides)).statusCode, 401);
  assert.equal((await request(signed({ sid: 'new-session', updatedAt: current.updated_at }), overrides)).statusCode, 200);
});
test('session registry outages remain 503 rather than signing out a valid account', async () => {
  const response = await request(signed(), { tokenIsRevoked: async () => { throw Error('private dependency detail'); } });
  assert.equal(response.statusCode, 503);
  assert.equal(response.cleared, undefined);
  assert.doesNotMatch(JSON.stringify(response.body), /private dependency/);
});
test('a session 401 is not retried or redirected and public API access continues', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const calls = [];
  globalThis.fetch = async path => { calls.push(path); return path.includes('auth/me') ? Response.json({ user: null }, { status: 401 }) : Response.json({ news: [] }); };
  await assert.rejects(requestJson('/api/auth/me'), error => error.status === 401);
  assert.deepEqual(await requestJson('/api/news'), { news: [] });
  assert.deepEqual(calls, ['/api/auth/me', '/api/news']);
});
