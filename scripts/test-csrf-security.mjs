import assert from 'node:assert/strict';
import test from 'node:test';
import { apiRouteInventory, mutatingMethods } from '../server/src/services/apiRoutePolicy.js';
import { anonymousCsrfCookie, createCsrfProtection, createCsrfTokenEndpoint, validateCsrfTokenRequest } from '../server/src/services/csrf.js';
import { policies, policyFor } from '../server/src/services/trafficProtection.js';
import { securityFetch } from '../src/services/securityFetch.js';

const secret = 'csrf-test-signing-secret-with-more-than-32-characters';
const now = 1_800_000_000_000;
const csrf = createCsrfProtection(secret, { now: () => now });
const request = (headers = {}, overrides = {}) => ({
  method: 'GET',
  url: '/api/auth/csrf',
  originalUrl: '/api/auth/csrf',
  protocol: 'https',
  headers: { accept: 'application/json', ...headers },
  get(name) { return this.headers[name.toLowerCase()] || ''; },
  ...overrides,
});
const response = () => ({
  statusCode: 200,
  headers: {},
  cookies: [],
  set(values) { Object.assign(this.headers, values); return this; },
  append(name, value) { if (name === 'Set-Cookie') this.cookies.push(value); return this; },
  status(value) { this.statusCode = value; return this; },
  json(value) { this.body = value; return this; },
});
const endpoint = createCsrfTokenEndpoint({
  csrf,
  configuredOrigin: 'https://portal.example',
  secretAvailable: () => true,
  secure: () => true,
});

test('token endpoint rejects direct browser navigation and query-string token requests', () => {
  for (const headers of [
    { accept: 'text/html,application/xhtml+xml', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-site': 'none' },
    { accept: 'application/json', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty', 'sec-fetch-site': 'cross-site', origin: 'https://attacker.example' },
  ]) {
    const res = response();
    endpoint(request(headers), res);
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.token, undefined);
  }
  const queryResponse = response();
  endpoint(request({ 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' }, { url: '/api/auth/csrf?token=should-never-be-logged', originalUrl: '/api/auth/csrf?token=should-never-be-logged' }), queryResponse);
  assert.equal(queryResponse.statusCode, 400);
  assert.equal(queryResponse.body.token, undefined);
});

test('same-origin and explicitly allowlisted JSON fetches receive no-store session-bound tokens', () => {
  for (const headers of [
    { origin: 'https://portal.example', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty', 'sec-fetch-site': 'same-origin' },
    { origin: 'https://portal.example', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty', 'sec-fetch-site': 'cross-site' },
  ]) {
    const req = request(headers);
    const res = response();
    endpoint(req, res);
    assert.equal(res.statusCode, 200);
    assert.match(res.headers['Cache-Control'], /no-store/);
    assert.equal(res.headers['CDN-Cache-Control'], 'no-store');
    assert.equal(res.headers['Vercel-CDN-Cache-Control'], 'no-store');
    assert.equal(res.cookies.length, 1);
    assert.match(res.cookies[0], /HttpOnly/);
    assert.match(res.cookies[0], /Secure/);
    assert.match(res.cookies[0], /SameSite=Lax/);
    const cookiePair = res.cookies[0].split(';')[0];
    const tokenRequest = request({ cookie: cookiePair, 'x-csrf-token': res.body.token });
    assert.equal(csrf.verify(tokenRequest), true);
    assert.equal(csrf.verify(request({ 'x-csrf-token': res.body.token })), false);
  }
});

test('CSRF signatures are bound to authenticated sessions, expire, and rotate', () => {
  const token = csrf.issue(request({ cookie: 'getafe_session=session-a' }));
  assert.equal(csrf.verify(request({ cookie: 'getafe_session=session-a', 'x-csrf-token': token })), true);
  assert.equal(csrf.verify(request({ cookie: 'getafe_session=session-b', 'x-csrf-token': token })), false);
  const nextToken = csrf.issue(request({ cookie: 'getafe_session=session-a' }));
  assert.notEqual(nextToken, token);
  const expiredCsrf = createCsrfProtection(secret, { now: () => now + 15 * 60 * 1000 });
  assert.equal(expiredCsrf.verify(request({ cookie: 'getafe_session=session-a', 'x-csrf-token': token })), false);
  assert.equal(csrf.verify(request({ cookie: 'getafe_session=session-a', 'x-csrf-token': `${token}x` })), false);
});

test('anonymous cookie is a secure HttpOnly session binding and request checks reject HTML navigation', () => {
  const value = csrf.createAnonymousBinding();
  assert.match(anonymousCsrfCookie(value, { secure: true }), /HttpOnly; Path=\/api; SameSite=Lax; Max-Age=1800; Secure/);
  assert.equal(validateCsrfTokenRequest(request({ accept: 'text/html,*/*' }), { allowed: true }).allowed, false);
  assert.equal(validateCsrfTokenRequest(request({ 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty', 'sec-fetch-site': 'same-origin' }), { allowed: true }).allowed, true);
});

test('every authenticated state-changing API route declares cookie CSRF and origin enforcement', () => {
  const missing = apiRouteInventory.filter(route => mutatingMethods.includes(route.method)
    && route.access !== 'PUBLIC' && route.csrf !== 'cookie token + origin');
  assert.deepEqual(missing, []);
});

test('CSRF token issuance uses a dedicated bounded rate-limit policy', () => {
  assert.equal(policyFor({ method: 'GET', originalUrl: '/api/auth/csrf' }), 'csrf');
  assert.deepEqual(policies.csrf.limits[0], { rate: 60, windowMs: 60_000, burst: 15 });
});

test('frontend securityFetch still obtains a fresh token and submits it in a header', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    return url === '/api/auth/csrf' ? Response.json({ token: 'fresh-token' }) : Response.json({ ok: true });
  };
  await securityFetch('/api/auth/login', { method: 'POST', body: '{}' });
  assert.equal(calls[0].options.cache, 'no-store');
  assert.equal(calls[0].options.credentials, 'include');
  assert.equal(calls[1].options.headers.get('X-CSRF-Token'), 'fresh-token');
  assert.equal(calls[1].options.credentials, 'include');
  assert.equal(calls.some(call => String(call.url).includes('token=')), false);
});
