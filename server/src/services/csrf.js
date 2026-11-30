import crypto from 'node:crypto';
import { checkRequestOrigin } from './requestOrigin.js';
export const ANONYMOUS_CSRF_COOKIE = 'getafe_csrf_session';
const TOKEN_TTL_MS = 15 * 60 * 1000;
const ANONYMOUS_SESSION_TTL_SECONDS = 30 * 60;
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const cookie = (req, name) => {
  const entry = String(req.headers.cookie || '').split(';').map(item => item.trim()).find(item => item.startsWith(`${name}=`));
  if (!entry) return '';
  try { return decodeURIComponent(entry.slice(name.length + 1)); } catch { return ''; }
};
const anonymousBinding = req => {
  const value = cookie(req, ANONYMOUS_CSRF_COOKIE);
  return /^[\w-]{43}$/.test(value) ? value : '';
};
const binding = (req, anonymousOverride = '') => cookie(req, 'getafe_session') || cookie(req, 'getafe_password_reset') || anonymousOverride || anonymousBinding(req);
const header = (req, name) => typeof req.get === 'function' ? req.get(name) || '' : req.headers?.[name.toLowerCase()] || '';

// The browser's Fetch Metadata makes ordinary URL navigation distinguishable
// from the portal's fetch call. Origin remains authoritative when supplied.
export function validateCsrfTokenRequest(req, originDecision = { allowed: false }) {
  if (String(req.method || '').toUpperCase() !== 'GET') return { allowed: false, status: 405 };
  const target = String(req.originalUrl || req.url || '');
  const query = target.includes('?') ? target.slice(target.indexOf('?') + 1).split('#', 1)[0] : '';
  const queryParameters = new URLSearchParams(query);
  const containsToken = [...queryParameters].some(([key, value]) =>
    /(?:csrf|token|access[_-]?token|session|auth)/i.test(key)
    || /^\d{13}\.[\w-]{32}\.[\w-]{43}$/.test(value),
  );
  // Vercel may preserve internal routing parameters on a rewritten request.
  // Reject credential-bearing query values, while allowing ordinary routing
  // parameters. Fetch Metadata and Origin checks below still block navigation
  // and cross-origin token retrieval.
  if (target.includes('#') || containsToken) return { allowed: false, status: 400 };

  const mode = String(header(req, 'sec-fetch-mode')).toLowerCase();
  const destination = String(header(req, 'sec-fetch-dest')).toLowerCase();
  const site = String(header(req, 'sec-fetch-site')).toLowerCase();
  if (mode === 'navigate' || (destination && destination !== 'empty') || site === 'none') {
    return { allowed: false, status: 403 };
  }

  const origin = header(req, 'origin');
  if (origin && !originDecision.allowed) return { allowed: false, status: 403 };
  if (site === 'cross-site' && (!origin || !originDecision.allowed)) return { allowed: false, status: 403 };
  const accept = String(header(req, 'accept')).toLowerCase();
  if (accept.includes('text/html') && !accept.includes('application/json')) return { allowed: false, status: 403 };
  return { allowed: true, status: 200 };
}

export function anonymousCsrfCookie(value, { secure = process.env.NODE_ENV === 'production' } = {}) {
  return `${ANONYMOUS_CSRF_COOKIE}=${encodeURIComponent(value)}; HttpOnly; Path=/api; SameSite=Lax; Max-Age=${ANONYMOUS_SESSION_TTL_SECONDS}${secure ? '; Secure' : ''}`;
}

export function clearAnonymousCsrfCookie({ secure = process.env.NODE_ENV === 'production' } = {}) {
  return `${ANONYMOUS_CSRF_COOKIE}=; HttpOnly; Path=/api; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}

export function createCsrfTokenEndpoint({ csrf, configuredOrigin, isTrustedProxy, secretAvailable = () => true, secure = () => process.env.NODE_ENV === 'production' }) {
  return (req, res) => {
    res.set({
      'Cache-Control': 'no-store, no-cache, private, max-age=0, must-revalidate',
      'CDN-Cache-Control': 'no-store',
      'Vercel-CDN-Cache-Control': 'no-store',
      Pragma: 'no-cache',
      Expires: '0',
      Vary: 'Cookie, Origin, Sec-Fetch-Site, Sec-Fetch-Mode, Sec-Fetch-Dest',
    });
    const originDecision = checkRequestOrigin(req, configuredOrigin, { isTrustedProxy });
    const requestDecision = validateCsrfTokenRequest(req, originDecision);
    if (!requestDecision.allowed) return res.status(requestDecision.status).json({ error: requestDecision.status === 400 ? 'Invalid token request.' : 'Token request not allowed.' });
    if (!secretAvailable()) return res.status(503).json({ error: 'Request protection is temporarily unavailable.' });

    let anonymousBinding = '';
    if (!csrf.hasCredentialBinding(req) && !csrf.hasAnonymousBinding(req)) {
      anonymousBinding = csrf.createAnonymousBinding();
      res.append('Set-Cookie', anonymousCsrfCookie(anonymousBinding, { secure: secure(req) }));
    }
    try {
      return res.json({ token: csrf.issue(req, { anonymousBinding }) });
    } catch {
      return res.status(503).json({ error: 'Request protection is temporarily unavailable.' });
    }
  };
}

export function createCsrfProtection(secret, { now = Date.now } = {}) {
  const validSecret = typeof secret === 'string' && secret.length >= 32;
  const digest = (payload, req, anonymousOverride = '') => crypto.createHmac('sha256', String(secret)).update(`csrf:v1:${payload}:${binding(req, anonymousOverride)}`).digest('base64url');
  return {
    issue(req, { anonymousBinding: anonymousOverride = '' } = {}) {
      if (!validSecret) throw new Error('CSRF signing is unavailable.');
      const payload = `${now() + TOKEN_TTL_MS}.${crypto.randomBytes(24).toString('base64url')}`;
      return `${payload}.${digest(payload, req, anonymousOverride)}`;
    },
    createAnonymousBinding() { return crypto.randomBytes(32).toString('base64url'); },
    hasAnonymousBinding(req) { return Boolean(anonymousBinding(req)); },
    hasCredentialBinding(req) { return Boolean(cookie(req, 'getafe_session') || cookie(req, 'getafe_password_reset')); },
    verify(req) {
      if (!validSecret) return false;
      const token = String(header(req, 'X-CSRF-Token'));
      if (token.length > 200) return false;
      const [expires, nonce, signature, extra] = token.split('.');
      if (extra || !/^\d{13}$/.test(expires || '') || !/^[\w-]{32}$/.test(nonce || '') || !/^[\w-]{43}$/.test(signature || '') || Number(expires) <= now() || Number(expires) > now() + TOKEN_TTL_MS) return false;
      const expected = Buffer.from(digest(`${expires}.${nonce}`, req));
      const provided = Buffer.from(signature);
      return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
    },
    requiresToken(req, policy) { return policy.access !== 'PUBLIC' && Boolean(binding(req)) && MUTATING_METHODS.has(String(req.method || '').toUpperCase()); },
  };
}
