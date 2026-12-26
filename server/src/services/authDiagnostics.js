import { originOf } from './requestOrigin.js';

const safeAuthority = value => {
  if (!value) return null;
  try { return new URL(`http://${value}`).host.slice(0, 254); } catch { return '[invalid]'; }
};

// What each refusal means and what to do about it.
const HINTS = {
  no_session: 'No session was sent. Normal when a signed-out visitor opens a protected page; otherwise check that the cookie is allowed for this domain.',
  session_invalid_or_expired: 'The session has expired or was signed with another secret. If many users are affected at once, check whether AUTH_SESSION_SECRET changed.',
  session_proof_rejected: 'The session is valid but this browser could not prove it owns it. Usual causes: cleared site storage, a wrong device clock, or a copied cookie.',
  session_revoked_or_account_changed: 'The session was signed out elsewhere, or the account role, password or status changed after sign-in. Signing in again fixes it.',
  insufficient_permission: 'The account is signed in but lacks the permission. See `required_permissions` and review its groups in Access Management.',
  invalid_credentials: 'Wrong email or password. Repeated lines with one `account_id` suggest a forgotten password; many accounts from one `client_id` suggest an attack.',
  resident_sign_in_maintenance: 'The maintenance-mode flag is on in Vercel, which pauses resident sign-in.',
  not_configured: 'Google sign-in has no client ID or secret configured.',
  google_token_exchange: 'Google refused the sign-in code. `invalid_client` means a wrong client secret; `redirect_uri_mismatch` means the callback URL is not registered in Google Cloud.',
  google_state_invalid: 'The Google sign-in expired, was opened twice, or the state cookie was lost. Check that the site uses one domain throughout.',
};

function refusalReason({ req, res, path, status, note, sessionCookie }) {
  const known = note.reason || req.authDiagnostic?.rejection_reason;
  if (known) return known;
  const google = /[?&]google=([a-z_]+)/.exec(String(res.getHeader?.('Location') || ''))?.[1];
  if (google) return `google_${google}`;
  if (status !== 401 && status !== 403) return null;
  const isPublicFlow = req.apiSecurity?.access === 'AUTH_FLOW' && path !== '/api/auth/me';
  if (isPublicFlow) return null; // The response message states the reason.
  if (req.authProofFailure) return 'session_proof_rejected';
  if (!sessionCookie && !req.headers?.authorization) return 'no_session';
  if (status === 403) return 'insufficient_permission';
  return req.apiSession ? 'session_revoked_or_account_changed' : 'session_invalid_or_expired';
}

// Describes the outcome of a sign-in or session request, or of any API request
// that was refused for lack of access. Returns null for uneventful requests,
// such as a page checking a healthy session.
export function authRequestEvent({ req, res, path, status, note = {}, sessionCookie }) {
  const authRoute = /^\/api\/(?:auth|portal-auth)\//i.test(path);
  const google = path.startsWith('/api/auth/google');
  const failed = status >= 400;
  if (!authRoute && status !== 401 && status !== 403) return null;
  if (authRoute && !failed && req.method === 'GET' && !google) return null;
  const reason = refusalReason({ req, res, path, status, note, sessionCookie });
  const refused = failed || (google && Boolean(reason));
  const { rejection_reason: _reason, ...checks } = req.authDiagnostic || {};
  return {
    event: !authRoute ? 'access_denied' : failed && path === '/api/auth/renew' ? 'token_refresh_failed' : 'auth_request',
    severity: status >= 500 ? 'error' : refused ? 'warn' : 'info',
    outcome: refused ? 'refused' : 'accepted',
    reason,
    hint: HINTS[reason] || null,
    required_permissions: status === 403 ? note.required_permissions || req.apiSecurity?.permissions || null : null,
    session_cookie_present: sessionCookie,
    // Origin details only matter when a cross-site check could be the cause.
    ...(refused ? { origin: originOf(req.get('origin')) || null, host: safeAuthority(req.get('host')), forwarded_host: safeAuthority(req.get('x-forwarded-host')) } : {}),
    ...checks,
  };
}
