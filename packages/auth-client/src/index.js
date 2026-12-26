export const authSurfaceKinds = Object.freeze(['resident', 'cms'])
export { sessionDeadline, sessionWarningMinutes, sessionWarningStartsAt, formatSessionCountdown } from './sessionDeadline.js'
export { sessionWarningVisible, sessionMaximumWarningVisible, shouldSendActivityUpdate, nextSessionDeadline } from './sessionDeadlineState.js'

export const AUTH_ENDPOINTS = Object.freeze({
  session: '/api/auth/me',
  renew: '/api/auth/renew',
  login: '/api/auth/login',
  register: '/api/portal-auth/register',
  logout: '/api/auth/logout',
  mfaVerify: '/api/auth/mfa/verify',
  mfaBrowser: '/api/auth/mfa/browser',
  mfaEnrollSetup: '/api/auth/mfa/enroll/setup',
  mfaEnrollActivate: '/api/auth/mfa/enroll/activate',
})

export const privilegedRoles = Object.freeze(['admin', 'super_admin', 'staff', 'it_support', 'content_manager', 'qa_tester'])
import { getDeviceProofKey } from '../../../src/services/deviceProof.js'

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase()
}

export function isPrivilegedRole(role) {
  return privilegedRoles.includes(role)
}

export const roleSets = Object.freeze({
  admin: Object.freeze(['admin', 'super_admin']),
  staff: Object.freeze(['staff', 'it_support', 'content_manager', 'admin', 'super_admin']),
  citizen: Object.freeze(['resident']),
})

export function hasRole(user, requiredRole) {
  if (!user) return false
  return requiredRole ? (roleSets[requiredRole] || []).includes(user.role) : true
}

export function hasPermission(userOrPermissions, permission) {
  if (!permission) return true
  const permissions = Array.isArray(userOrPermissions) ? userOrPermissions : userOrPermissions?.permissions
  return Array.isArray(permissions) && permissions.includes(permission)
}

export function accessState(user, requiredRole) {
  if (!user) return 'unauthenticated'
  return hasRole(user, requiredRole) ? 'allowed' : 'forbidden'
}

function parseRetryAfter(response, body) {
  const retryAfter = Number(body?.retryAfter || response.headers?.get?.('Retry-After') || 0)
  return Number.isFinite(retryAfter) ? Math.max(0, retryAfter) : 0
}

export function createAuthClient({ request, normalizeError, refreshSession, onBeforeRefresh, onSignedOut, recoverSession, getProofKey = getDeviceProofKey }) {
  if (typeof request !== 'function') throw new TypeError('createAuthClient requires a request function')
  const publicAuthError = (response, body, fallback) => {
    // A browser-proof failure is not a wrong password: telling the person to
    // re-check their password would send them in circles.
    if (response.status === 401 && body?.code === 'browser_proof_invalid') return { ok: false, error: 'This browser could not be verified. Refresh the page and try again.', code: body.code }
    // Scheduled maintenance pauses resident sign-in only; say so rather than
    // showing the generic service-unavailable copy.
    if (response.status === 503 && body?.code === 'RESIDENT_SIGN_IN_MAINTENANCE') return { ok: false, error: body.error, code: body.code, expectedCompletion: body.expectedCompletion || '' }
    if (response.status === 401) return { ok: false, error: 'Unable to sign in. Check your email and password and try again.' }
    if (response.status === 403 && body?.error === 'Public registration is disabled.') return { ok: false, error: 'Public registration is currently closed.' }
    if (response.status === 403) return { ok: false, error: 'Unable to complete sign-in. Refresh the page and try again.' }
    if (response.status === 409 && body?.error === 'An account with that email already exists.') {
      return { ok: false, error: body.error }
    }
    const publicError = normalizeError?.({ status: response.status, body }, 'auth') || {}
    if (response.status !== 429) return { ok: false, error: publicError.message || fallback, referenceId: publicError.referenceId }
    return { ok: false, error: publicError.message || fallback, referenceId: publicError.referenceId, retryAfter: parseRetryAfter(response, body) }
  }
  const requestJson = async (endpoint, options = {}) => {
    const response = await request(endpoint, options)
    const body = await response.json().catch(() => ({}))
    return { response, body }
  }
  const refreshAfterMutation = async () => {
    try { await onBeforeRefresh?.() } catch { /* Session refresh still determines whether sign-in completed. */ }
    try { return await refreshSession?.() || null } catch { return null }
  }
  const recoverSessionQuietly = async () => {
    try { await recoverSession?.() } catch { /* Recovery is best-effort after a failed sign-out request. */ }
  }
  return {
    async login(email, password, remember = false) {
      try {
        const proofKey = await getProofKey()
        const { response, body } = await requestJson(AUTH_ENDPOINTS.login, {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GetafeCitizenPortal' },
          body: JSON.stringify({ email: normalizeEmail(email), password, remember, proofKey }),
        })
        if (!response.ok) return publicAuthError(response, body, 'Invalid email or password.')
        if (body.verificationRequired || body.passwordExpired || body.mfaRequired || body.mfaEnrollmentRequired) return { ok: false, ...body }
        const current = await refreshAfterMutation()
        if (!current) return { ok: false, error: 'The sign-in session could not be established. Please try again.' }
        return { ok: true, admin: isPrivilegedRole(current.role) }
      } catch (error) {
        return { ok: false, error: error?.code === 'REQUEST_TIMEOUT'
          ? 'Sign-in took too long to respond. Please try again.'
          : 'The sign-in service is temporarily unavailable.' }
      }
    },
    async register(name, email, password, captchaToken) {
      try {
        const proofKey = await getProofKey()
        const { response, body } = await requestJson(AUTH_ENDPOINTS.register, {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, email, password, captchaToken, proofKey }),
        })
        if (!response.ok) return publicAuthError(response, body, 'The account could not be created.')
        if (body.verificationRequired) return { ok: false, ...body }
        const current = await refreshAfterMutation()
        if (!current) return { ok: false, error: 'The sign-in session could not be established. Please try again.' }
        return { ok: true, setup: true }
      } catch {
        return { ok: false, error: 'The account service is temporarily unavailable.' }
      }
    },
    async completeMfa(challengeId, code) {
      try {
        const { response, body } = await requestJson(AUTH_ENDPOINTS.mfaVerify, {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GetafeCitizenPortal' },
          body: JSON.stringify({ challengeId, code, offerTrustedBrowser: true }),
        })
        if (response.status === 401) {
          if (body.code === 'mfa_restart_required') return {
            ok: false, error: 'This verification attempt has ended. Return to sign in to try again.', restartRequired: true,
          }
          return { ok: false, error: 'Check your authenticator or recovery code and try again.' }
        }
        if (!response.ok) return publicAuthError(response, body, 'MFA verification failed.')
        const current = await refreshAfterMutation()
        if (!current) return { ok: false, error: 'The sign-in session could not be established. Please try again.' }
        return { ok: true, recoveryCodeUsed: body.recoveryCodeUsed === true, browserOffer: body.browserOffer || null }
      } catch {
        return { ok: false, error: 'MFA verification is temporarily unavailable.' }
      }
    },
    async startMfaEnrollment(challengeId) {
      try {
        const proofKey = await getProofKey()
        const { response, body } = await requestJson(AUTH_ENDPOINTS.mfaEnrollSetup, {
          method: 'POST', credentials: 'include', timeoutMs: 15000,
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GetafeCitizenPortal' },
          body: JSON.stringify({ challengeId, proofKey }),
        })
        if (!response.ok) return publicAuthError(response, body, 'Authenticator setup could not be started.')
        return { ok: true, ...body }
      } catch { return { ok: false, error: 'Authenticator setup is temporarily unavailable.' } }
    },
    async completeMfaEnrollment(challengeId, enrollmentId, code) {
      try {
        const proofKey = await getProofKey()
        const { response, body } = await requestJson(AUTH_ENDPOINTS.mfaEnrollActivate, {
          method: 'POST', credentials: 'include', timeoutMs: 20000,
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GetafeCitizenPortal' },
          body: JSON.stringify({ challengeId, enrollmentId, code, proofKey }),
        })
        if (!response.ok) return publicAuthError(response, body, 'Authenticator enrollment could not be completed.')
        const current = await refreshAfterMutation()
        if (!current) return { ok: false, error: 'The sign-in session could not be established. Please try again.' }
        return { ok: true, recoveryCodes: body.recoveryCodes || [] }
      } catch { return { ok: false, error: 'Authenticator enrollment could not be completed.' } }
    },
    async chooseMfaBrowser(offerId, remember, suppressPrompt = false) {
      try {
        const { response, body } = await requestJson(AUTH_ENDPOINTS.mfaBrowser, {
          method: 'POST', credentials: 'include', timeoutMs: 5000,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ offerId, remember, suppressPrompt }),
        })
        if (!response.ok || body.remembered !== remember || (suppressPrompt && body.promptSuppressed !== true)) {
          return { ok: false, reauthenticate: response.status === 401 }
        }
        if (remember) await refreshAfterMutation()
        return { ok: true }
      } catch {
        return { ok: false }
      }
    },
    async logout() {
      try {
        const { response } = await requestJson(AUTH_ENDPOINTS.logout, {
          method: 'POST', credentials: 'include', cache: 'no-store',
          headers: { 'X-Requested-With': 'GetafeCitizenPortal' },
        })
        if (!response.ok) {
          await recoverSessionQuietly()
          return { ok: false, error: 'Could not complete sign out. Please try again.' }
        }
      } catch {
        await recoverSessionQuietly()
        return { ok: false, error: 'Could not complete sign out. Please check your connection and try again.' }
      }
      await onSignedOut?.()
      return { ok: true }
    },
  }
}
