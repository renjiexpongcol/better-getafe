import crypto from 'node:crypto';
import { readState, stateKey, stateTransaction } from './authState.js';

export const TRUSTED_BROWSER_DURATION = 24 * 60 * 60 * 1000;
const OFFER_DURATION = 5 * 60 * 1000;
const tokenPattern = /^[\w-]{43}$/;
const validToken = value => typeof value === 'string' && tokenPattern.test(value);
const enabled = user => [true, 1].includes(user?.mfa_enabled) && Boolean(user.mfa_secret_encrypted);
const digest = token => crypto.createHash('sha256').update(token).digest('hex');

export function trustedBrowserCookieName(secure = process.env.NODE_ENV === 'production') {
  return secure ? '__Host-getafe_mfa_browser' : 'getafe_mfa_browser_dev';
}

export function trustedBrowserCookie(token, secure = process.env.NODE_ENV === 'production', expiresAt = Date.now() + TRUSTED_BROWSER_DURATION) {
  const maxAge = token ? Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)) : 0;
  return `${trustedBrowserCookieName(secure)}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

// "Don't show this again" outlives the 24-hour trust and signing out. The
// cookie only records the answer; it never replaces an authenticator code.
export const BROWSER_PREFERENCE_DURATION = 180 * 24 * 60 * 60 * 1000;
export function browserPreferenceCookieName(secure = process.env.NODE_ENV === 'production') {
  return secure ? '__Host-getafe_mfa_prompt' : 'getafe_mfa_prompt_dev';
}
export function browserPreferenceCookie(value, secure = process.env.NODE_ENV === 'production') {
  return `${browserPreferenceCookieName(secure)}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${value ? BROWSER_PREFERENCE_DURATION / 1000 : 0}${secure ? '; Secure' : ''}`;
}

export function createTrustedMfaBrowser(secret, { read = readState, transact = stateTransaction, now = Date.now } = {}) {
  const proof = parts => crypto.createHmac('sha256', secret).update(JSON.stringify(parts)).digest('hex');
  const fingerprint = userAgent => proof(['mfa-browser-agent', String(userAgent || '').trim().slice(0, 512)]);
  // Bind trust to authentication/access credentials, not the general profile
  // updated_at timestamp. Saving an unrelated profile field must not silently
  // revoke a browser the account holder explicitly trusted.
  const accountProof = (user, kind) => proof([
    'mfa-browser-account', kind, user.id, user.role, user.password,
    [true, 1].includes(user.mfa_enabled), user.mfa_secret_encrypted,
  ]);
  const accountKey = (user, kind) => stateKey('mfa-browsers', JSON.stringify([kind, user.id]));
  const browserId = grant => grant.id || proof(['mfa-browser-public-id', grant.token]);
  const active = (current, timestamp) => ({
    offers: (current?.offers || []).filter(offer => offer.expires > timestamp),
    grants: (current?.grants || []).filter(grant => grant.expires > timestamp),
  });
  const update = (value, result) => {
    const expires = [...value.offers, ...value.grants].reduce((latest, entry) => Math.max(latest, entry.expires), 0);
    return { value: expires ? value : null, expires, result };
  };

  // One entry per account, so two people sharing a browser keep their own answer.
  // A changed password or authenticator makes the entry invalid.
  const preferenceEntry = (user, kind, choice) => `${choice}-${proof(['mfa-browser-preference', choice, accountProof(user, kind)])}`;
  const preferenceEntries = value => String(value || '').split('.').filter(entry => /^(yes|no)-[a-f0-9]{64}$/.test(entry));
  const readPreference = ({ user, kind, value }) => enabled(user)
    ? ['yes', 'no'].find(choice => preferenceEntries(value).includes(preferenceEntry(user, kind, choice))) || null : null;
  const writePreference = ({ user, kind, value, choice = null }) => {
    const own = ['yes', 'no'].map(option => preferenceEntry(user, kind, option));
    const others = preferenceEntries(value).filter(entry => !own.includes(entry));
    return [...(choice ? [preferenceEntry(user, kind, choice)] : []), ...others].slice(0, 5).join('.');
  };

  async function offer({ user, kind, sessionId, userAgent }) {
    const id = crypto.randomBytes(32).toString('base64url');
    await transact(accountKey(user, kind), current => {
      const timestamp = now();
      const value = active(current, timestamp);
      value.offers.push({ id: digest(id), sessionId, account: accountProof(user, kind), agent: fingerprint(userAgent), expires: timestamp + OFFER_DURATION });
      return update(value);
    });
    return id;
  }

  async function choose({ user, session, userAgent, offerId, remember, suppressPrompt = false, previousToken = '' }) {
    if (!enabled(user) || !session?.sid || session.authenticatorVerified !== true || !validToken(offerId)) return null;
    const { kind } = session;
    const account = accountProof(user, kind);
    const agent = fingerprint(userAgent);
    const offerHash = digest(offerId);
    const previousDigest = validToken(previousToken) ? digest(previousToken) : null;
    return transact(accountKey(user, kind), current => {
      const timestamp = now();
      const value = active(current, timestamp);
      const index = value.offers.findIndex(offer => offer.id === offerHash
        && offer.sessionId === session.sid && offer.account === account && offer.agent === agent);
      if (index < 0) return update(value, null);
      value.offers.splice(index, 1);
      value.grants = value.grants.filter(grant => grant.token !== previousDigest);
      if (!remember && !suppressPrompt) return update(value, { token: null });
      const token = crypto.randomBytes(32).toString('base64url');
      value.grants.push({ id: crypto.randomUUID(), token: digest(token), account, agent, remember, suppressPrompt, sessionId: session.sid,
        createdAt: timestamp, expires: timestamp + TRUSTED_BROWSER_DURATION });
      return update(value, { token });
    });
  }

  async function findGrant({ user, kind, userAgent, token }) {
    if (!enabled(user) || !validToken(token)) return null;
    const tokenHash = digest(token);
    const account = accountProof(user, kind);
    const agent = fingerprint(userAgent);
    const current = await read(accountKey(user, kind));
    return current?.grants.find(grant => grant.token === tokenHash && grant.account === account && grant.agent === agent && grant.expires > now()) || null;
  }

  async function matches(context) {
    const grant = await findGrant(context);
    // Earlier records only existed for browsers that were remembered.
    return Boolean(grant && grant.remember !== false);
  }

  async function isPromptSuppressed(context) {
    return (await findGrant(context))?.suppressPrompt === true;
  }

  async function rotate({ user, kind, userAgent, token, sessionId }) {
    if (!enabled(user) || !validToken(token)) return null;
    const tokenHash = digest(token);
    const account = accountProof(user, kind);
    const agent = fingerprint(userAgent);
    return transact(accountKey(user, kind), current => {
      const timestamp = now();
      const value = active(current, timestamp);
      const grant = value.grants.find(entry => entry.token === tokenHash && entry.account === account && entry.agent === agent && entry.remember !== false);
      if (!grant) return update(value, null);
      const replacement = crypto.randomBytes(32).toString('base64url');
      grant.id = browserId(grant);
      grant.token = digest(replacement);
      grant.lastUsedAt = timestamp;
      grant.sessionId = sessionId || grant.sessionId;
      return update(value, { token: replacement, expiresAt: grant.expires });
    });
  }

  async function list({ user, kind, token }) {
    if (!enabled(user)) return [];
    const account = accountProof(user, kind);
    const currentToken = validToken(token) ? digest(token) : null;
    return active(await read(accountKey(user, kind)), now()).grants
      .filter(grant => grant.account === account && grant.remember !== false)
      .map(grant => ({ id: browserId(grant), current: grant.token === currentToken,
        createdAt: grant.createdAt || grant.expires - TRUSTED_BROWSER_DURATION,
        lastUsedAt: grant.lastUsedAt || null, expiresAt: grant.expires }));
  }

  async function forget({ user, kind, id, token, sessionId }) {
    const tokenHash = validToken(token) ? digest(token) : null;
    if (!id && !tokenHash && !sessionId) return false;
    return transact(accountKey(user, kind), current => {
      const value = active(current, now());
      const shouldRevoke = entry => id ? browserId(entry) === id : tokenHash === entry.token || (sessionId && sessionId === entry.sessionId);
      const revoked = value.grants.filter(shouldRevoke);
      value.grants = value.grants.filter(entry => !shouldRevoke(entry));
      if (sessionId) value.offers = value.offers.filter(offer => offer.sessionId !== sessionId);
      return update(value, revoked.length ? { current: revoked.some(entry => entry.token === tokenHash) } : null);
    });
  }

  async function revoke({ user, kind, keepToken = '', keepSessionId = null }) {
    const keepDigest = validToken(keepToken) ? digest(keepToken) : null;
    await transact(accountKey(user, kind), current => {
      const value = active(current, now());
      value.offers = value.offers.filter(offer => offer.sessionId === keepSessionId);
      value.grants = value.grants.filter(grant => grant.token === keepDigest);
      return update(value);
    });
  }

  return { readPreference, writePreference, offer, choose, matches, isPromptSuppressed, rotate, list, forget, revoke };
}
