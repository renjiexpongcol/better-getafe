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

export function trustedBrowserCookie(token, secure = process.env.NODE_ENV === 'production') {
  const maxAge = token ? TRUSTED_BROWSER_DURATION / 1000 : 0;
  return `${trustedBrowserCookieName(secure)}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

export function createTrustedMfaBrowser(secret, { read = readState, transact = stateTransaction, now = Date.now } = {}) {
  const proof = parts => crypto.createHmac('sha256', secret).update(JSON.stringify(parts)).digest('hex');
  const fingerprint = userAgent => proof(['mfa-browser-agent', String(userAgent || '').trim().slice(0, 512)]);
  const accountProof = (user, kind) => proof(['mfa-browser-account', kind, user.id, user.role, user.updated_at ?? user.updatedAt, user.password, user.mfa_secret_encrypted]);
  const accountKey = (user, kind) => stateKey('mfa-browsers', JSON.stringify([kind, user.id]));
  const active = (current, timestamp) => ({
    offers: (current?.offers || []).filter(offer => offer.expires > timestamp),
    grants: (current?.grants || []).filter(grant => grant.expires > timestamp),
  });
  const update = (value, result) => {
    const expires = [...value.offers, ...value.grants].reduce((latest, entry) => Math.max(latest, entry.expires), 0);
    return { value: expires ? value : null, expires, result };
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
      value.grants.push({ token: digest(token), account, agent, remember, suppressPrompt, expires: timestamp + TRUSTED_BROWSER_DURATION });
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

  async function revoke({ user, kind, keepToken = '', keepSessionId = null }) {
    const keepDigest = validToken(keepToken) ? digest(keepToken) : null;
    await transact(accountKey(user, kind), current => {
      const value = active(current, now());
      value.offers = value.offers.filter(offer => offer.sessionId === keepSessionId);
      value.grants = value.grants.filter(grant => grant.token === keepDigest);
      return update(value);
    });
  }

  return { offer, choose, matches, isPromptSuppressed, revoke };
}
