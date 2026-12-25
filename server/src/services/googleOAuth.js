import crypto from 'node:crypto';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function publicRegistrationAllowed(config) {
  return config.get('authentication.registrationEnabled') === true
    && config.get('features.publicRegistration') === true;
}

export function googleAccountAction({ profile, existingAccount, registrationAllowed, captchaRequired }) {
  if (profile.email_verified !== true || typeof profile.email !== 'string'
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)) return 'verification';
  if (existingAccount) return 'verify_mailbox';
  if (!registrationAllowed) return 'registration_closed';
  if (captchaRequired) return 'email_registration';
  // Google can verify current ownership of Gmail and hosted Workspace addresses.
  const hostedDomain = typeof profile.hd === 'string' ? profile.hd.toLowerCase() : '';
  const emailDomain = profile.email.toLowerCase().split('@').at(-1);
  return emailDomain === 'gmail.com' || (hostedDomain && hostedDomain === emailDomain)
    ? 'create' : 'external_email';
}

const EMPLOYEE_ROLES = ['admin', 'super_admin', 'staff', 'it_support', 'content_manager'];

// Whether an existing account may sign in with Google and the emailed code that
// follows. QA Testers may while their account is active and has not expired.
export function mailboxSignInAllowed(kind, user, now = Date.now()) {
  if (!user) return false;
  if (kind !== 'cms') return user.role === 'resident';
  if (user.role !== 'qa_tester') return EMPLOYEE_ROLES.includes(user.role);
  return user.qa_active !== false && user.qa_active !== 0
    && !(user.qa_expires_at && Date.parse(user.qa_expires_at) <= now);
}

export function createPkcePair(verifier = crypto.randomBytes(32).toString('base64url')) {
  return {
    verifier,
    challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
  };
}

export function normalizeGoogleRedirectUri(value) {
  let redirectUri = String(value || '').trim();
  if ((redirectUri.startsWith('"') && redirectUri.endsWith('"')) || (redirectUri.startsWith("'") && redirectUri.endsWith("'"))) {
    redirectUri = redirectUri.slice(1, -1).trim();
  }
  return redirectUri;
}

export function getGoogleRedirectUri({ configured, publicSiteUrl, protocol, host, production = false }) {
  const configuredUri = normalizeGoogleRedirectUri(configured);
  const requestOrigin = `${protocol || 'http'}://${host || 'localhost'}`;
  const hasRequestOrigin = Boolean(protocol || host);
  let localRequest = false;
  try { localRequest = hasRequestOrigin && LOCAL_HOSTS.has(new URL(requestOrigin).hostname); } catch { /* Validate the selected URI below. */ }
  // The local browser and API share the Vite origin. Do not send a local
  // sign-in through a configured production origin: that would set the OAuth
  // state and session cookies on a different host from the open portal tab.
  const fallbackOrigin = !production && localRequest
    ? 'http://localhost:5173'
    : normalizeGoogleRedirectUri(publicSiteUrl) || requestOrigin;
  const redirectUri = !production && localRequest
    ? normalizeGoogleRedirectUri(configuredUri) || 'http://localhost:5173/auth/callback'
    : configuredUri || `${fallbackOrigin.replace(/\/$/, '')}/auth/callback`;
  let parsed;

  try {
    parsed = new URL(redirectUri);
  } catch {
    throw new Error('Google OAuth redirect URI must be a valid URL.');
  }

  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.hash
    || parsed.search || parsed.pathname !== '/auth/callback') {
    throw new Error('Google OAuth redirect URI must use the browser callback path /auth/callback without query parameters.');
  }
  if (production && parsed.protocol !== 'https:') {
    throw new Error('Google OAuth requires an HTTPS redirect URI in production.');
  }
  if (production && publicSiteUrl && parsed.origin !== new URL(publicSiteUrl).origin) {
    throw new Error('Google OAuth callback origin must match the configured application origin.');
  }
  if (parsed.protocol === 'http:' && !LOCAL_HOSTS.has(parsed.hostname)) {
    throw new Error('Google OAuth only permits HTTP callbacks on localhost during development.');
  }

  return redirectUri;
}

export function googleRedirectFromState({ redirectUri, configured, publicSiteUrl, protocol, host, production = false }) {
  if (typeof redirectUri === 'string' && redirectUri) {
    const selected = normalizeGoogleRedirectUri(redirectUri);
    let parsed;
    try { parsed = new URL(selected); } catch { throw new Error('Google OAuth redirect URI must be a valid URL.'); }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.hash || parsed.search
      || (production && parsed.protocol !== 'https:')
      || (!production && parsed.protocol === 'http:' && !local)
      || parsed.pathname !== '/auth/callback') {
      throw new Error('Google OAuth redirect URI changed during sign-in.');
    }
    const expected = getGoogleRedirectUri({ configured, publicSiteUrl, protocol, host, production });
    if (production && selected !== expected) throw new Error('Google OAuth redirect URI changed during sign-in.');
    return selected;
  }
  return getGoogleRedirectUri({ configured, publicSiteUrl, protocol, host, production });
}
