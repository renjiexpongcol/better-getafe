import { focusContentTarget } from '../../services/focusManagement'
import { apiFetch } from '../../services/apiTransport.js'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, Link, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft, Mail, Lock, Eye, EyeOff, Copy,
  Loader2,
  User, Info,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { usePublicConfig } from '../../context/PublicConfig'
import { safeReturnPath, setPendingReturnUrl, getPendingReturnUrl, clearPendingReturnUrl, consumePostAuthDestination } from '../../authNavigation'
import { passwordPassesPolicy } from '../../passwordPolicy'
import { validatePasswordLogin } from '../../services/loginValidation'
import AuthBranding from '../../components/AuthBranding'
import { createDeviceProof, getDeviceProofKey } from '../../services/deviceProof.js'
import './RememberBrowser.css'

const loginChallengeStorageKey = 'getafe:login:email-challenge'
const postChallenge = async (endpoint, body) => apiFetch(endpoint, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, proofKey: await getDeviceProofKey() }),
  signal: AbortSignal.timeout(15_000),
})
const secondsUntil = timestamp => Math.max(0, Math.ceil((Number(timestamp || 0) - Date.now()) / 1000))
const formatCooldown = seconds => {
  const value = Math.max(0, Math.ceil(Number(seconds) || 0))
  if (value < 60) return `${value} second${value === 1 ? '' : 's'}`
  const minutes = Math.ceil(value / 60)
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`
  const hours = Math.floor(minutes / 60)
  const remainingMinutes = minutes % 60
  if (!remainingMinutes) return `${hours} hour${hours === 1 ? '' : 's'}`
  return `${hours} hour${hours === 1 ? '' : 's'} ${remainingMinutes} minute${remainingMinutes === 1 ? '' : 's'}`
}
const readStoredLoginChallenge = () => {
  if (typeof window === 'undefined') return null
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(loginChallengeStorageKey) || 'null')
    return stored?.challengeId ? stored : null
  } catch { return null }
}

export default function Login() {
  const { user, loading: authLoading, login, completeMfa, startMfaEnrollment, completeMfaEnrollment, chooseMfaBrowser, register, refreshUser } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [mode, setMode] = useState('signin') // 'signin' | 'register'
  const [showPassword, setShowPassword] = useState(false)
  const [pendingAction, setPendingAction] = useState(null)
  const loading = pendingAction !== null
  const [cooldown, setCooldown] = useState(0)
  const [cooldownUntil, setCooldownUntil] = useState(0)
  const [error, setError] = useState('')
  const [invalidField, setInvalidField] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const settings = usePublicConfig()
  const minimumPasswordLength = Math.max(12, Math.min(128, Number(settings['authentication.passwordMinLength'] || 12)))
  const registrationAllowed = settings['features.publicRegistration'] === true
  const storedChallenge = readStoredLoginChallenge()
  const [challenge, setChallenge] = useState(storedChallenge?.challengeId || null)
  const [mfaChallenge, setMfaChallenge] = useState(null)
  const [mfaEnrollmentChallenge, setMfaEnrollmentChallenge] = useState(null)
  const [mfaEnrollment, setMfaEnrollment] = useState(null)
  const [mfaEnrollmentAttempt, setMfaEnrollmentAttempt] = useState(0)
  const [mfaEnrollmentCode, setMfaEnrollmentCode] = useState('')
  const [mfaRecoveryCodes, setMfaRecoveryCodes] = useState([])
  const [browserOffer, setBrowserOffer] = useState(null)
  const [hideBrowserPrompt, setHideBrowserPrompt] = useState(false)
  const [mfaRestartRequired, setMfaRestartRequired] = useState(false)
  const [code, setCode] = useState('')
  const [resendUntil, setResendUntil] = useState(storedChallenge?.nextResendAt || 0)
  const [resendCooldown, setResendCooldown] = useState(() => secondsUntil(storedChallenge?.nextResendAt))
  const [challengeMessage, setChallengeMessage] = useState('')
  const [renewal, setRenewal] = useState(null)
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')
  const [captchaToken, setCaptchaToken] = useState('')
  const [info, setInfo] = useState('')
  const actionInFlight = useRef(false)
  const redirectStarted = useRef(false)
  const codeRef = useRef(null)
  const formHeadingRef = useRef(null)
  useEffect(() => {
    const title = mfaRecoveryCodes.length ? 'Save your recovery codes' : browserOffer ? 'Stay signed in?' : mfaEnrollmentChallenge ? 'Set up authenticator' : mfaChallenge ? 'Two-factor authentication' : renewal ? 'Update your password' : challenge ? 'Check your email' : mode === 'register' ? 'Create your account' : 'Sign in'
    document.title = `${settings['general.name'] || 'Getafe'} | ${title}`
    if (browserOffer || mfaEnrollmentChallenge || mfaRecoveryCodes.length || mfaChallenge || challenge || renewal) {
      const heading = document.querySelector('.login-challenge-page h1')
      focusContentTarget(heading)
    }
  }, [browserOffer, mfaEnrollmentChallenge, mfaRecoveryCodes.length, mfaChallenge, challenge, renewal, mode, settings['general.name']])
  const returnUrl = safeReturnPath(searchParams.get('returnUrl'))
  const hasReturnUrl = searchParams.has('returnUrl')
  const recoveryReturnUrl = hasReturnUrl ? returnUrl : getPendingReturnUrl()
  const recoveryPath = '/auth/forgot-password' + (recoveryReturnUrl ? '?' + new URLSearchParams({ returnUrl: recoveryReturnUrl }) : '')
  useEffect(() => {
    if (hasReturnUrl) {
      if (returnUrl) setPendingReturnUrl(returnUrl)
      else clearPendingReturnUrl()
    }
  }, [hasReturnUrl, returnUrl])
  const setEmailChallenge = (challengeId, nextResendAt, retryAfter = 30) => {
    const target = Number(nextResendAt) || Date.now() + Math.max(1, Number(retryAfter) || 30) * 1000
    setChallenge(challengeId)
    setResendUntil(target)
    setResendCooldown(secondsUntil(target))
    setChallengeMessage('')
    try { window.sessionStorage.setItem(loginChallengeStorageKey, JSON.stringify({ challengeId, nextResendAt: target })) } catch { /* storage is optional */ }
  }
  const clearEmailChallenge = () => {
    setChallenge(null)
    setResendUntil(0)
    setResendCooldown(0)
    try { window.sessionStorage.removeItem(loginChallengeStorageKey) } catch { /* storage is optional */ }
  }
  const applyResendCooldown = (nextResendAt, retryAfter = 30) => {
    const target = Number(nextResendAt) || Date.now() + Math.max(1, Number(retryAfter) || 30) * 1000
    setResendUntil(target)
    setResendCooldown(secondsUntil(target))
    if (challenge) {
      try { window.sessionStorage.setItem(loginChallengeStorageKey, JSON.stringify({ challengeId: challenge, nextResendAt: target })) } catch { /* storage is optional */ }
    }
  }
  useEffect(() => {
    if (searchParams.get('google') === 'existing') setInfo('You already have a portal account. Choose Sign in with Google or enter your portal password.')
    if (searchParams.get('google') === 'expired') setInfo('This Google sign-in attempt expired. Select Google again to start a new sign-in.')
    if (searchParams.get('google') === 'provider') setInfo('The portal could not verify your sign-in with Google. Try again in a moment or sign in with your portal password.')
    if (searchParams.get('google') === 'verification') setInfo('Choose a Google account with a verified email address.')
    if (searchParams.get('google') === 'registration_closed') setInfo('Public registration is currently closed.')
    if (['external_email', 'email_registration'].includes(searchParams.get('google'))) setInfo('Use the email registration form to create an account.')
    if (searchParams.get('google') === 'verification_limited') setInfo('Too many verification emails were requested. Wait a few minutes or sign in with your password.')
    if (searchParams.get('google') === 'unavailable') setInfo('The portal could not finish signing you in. Try again or use your portal password.')
    if (searchParams.get('google') === 'account') setInfo('This account can’t use Google sign-in. Use your portal password, or contact the portal administrator for help.')
    if (searchParams.get('google') === 'maintenance') setInfo('Resident sign-in is temporarily unavailable due to scheduled maintenance. Please try again later.')
    if (searchParams.get('google') === 'cancelled') setInfo('Google sign-in was cancelled. You can try again or sign in with your password.')
    const fragment = new URLSearchParams(window.location.hash.slice(1))
    const emailChallengeId = fragment.get('email-verification')
    if (/^[a-f0-9]{48}$/.test(emailChallengeId || '')) {
      setEmailChallenge(emailChallengeId)
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`)
    }
  }, [searchParams])
  useEffect(() => {
    if (!resendUntil) return undefined
    const update = () => {
      const remaining = secondsUntil(resendUntil)
      setResendCooldown(remaining)
      if (!remaining) window.clearInterval(timer)
    }
    const timer = window.setInterval(update, 1000)
    update()
    return () => window.clearInterval(timer)
  }, [resendUntil])
  useEffect(() => {
    if (!cooldownUntil) return undefined
    const update = () => {
      const remaining = secondsUntil(cooldownUntil)
      setCooldown(remaining)
      if (!remaining) setCooldownUntil(0)
    }
    update()
    const timer = setInterval(update, 1000)
    return () => clearInterval(timer)
  }, [cooldownUntil])
  const applyRateLimit = result => {
    if (!result?.retryAfter && result?.error !== 'rate_limited') return false
    const seconds = Math.max(1, Math.ceil(Number(result.retryAfter) || 60))
    setCooldown(seconds)
    setCooldownUntil(Date.now() + seconds * 1000)
    setError('Too many attempts.')
    return true
  }
  const handleResult = res => {
    if (res.verificationRequired || res.mfaRequired || res.mfaEnrollmentRequired || res.passwordExpired || res.ok) {
      setShowPassword(false)
      setForm(previous => ({ ...previous, password: '', confirm: '' }))
      setCode('')
    }
    if (res.verificationRequired) { setEmailChallenge(res.challengeId, res.nextResendAt, res.retryAfter); setError(''); return }
    if (res.mfaEnrollmentRequired) { clearEmailChallenge(); setMfaEnrollmentChallenge(res.mfaEnrollmentChallengeId); setMfaEnrollment(null); setMfaEnrollmentCode(''); setError(''); return }
    if (res.mfaRequired) { clearEmailChallenge(); setMfaChallenge(res.mfaChallengeId); setError(''); return }
    if (res.passwordExpired) { clearEmailChallenge(); setRenewal(true); setError(''); return }
    if (!res.ok) { if (!applyRateLimit(res)) setError(res.error); return }
    else { clearEmailChallenge() }
  }
  useEffect(() => {
    if (!mfaEnrollmentChallenge) return undefined
    let cancelled = false
    setMfaEnrollment(null)
    setError('')
    setPendingAction('enrollment-setup')
    startMfaEnrollment(mfaEnrollmentChallenge)
      .then(result => { if (!cancelled) { if (result.ok) setMfaEnrollment(result); else setError(result.error || 'Could not prepare authenticator setup. Please retry.') } })
      .catch(() => { if (!cancelled) setError('Could not prepare authenticator setup. Please retry.') })
      .finally(() => { if (!cancelled) setPendingAction(null) })
    return () => { cancelled = true }
  }, [mfaEnrollmentChallenge, mfaEnrollmentAttempt, startMfaEnrollment])
  const completeRequiredMfaEnrollment = async event => {
    event.preventDefault()
    if (actionInFlight.current || loading || mfaEnrollmentCode.length !== 6) return
    actionInFlight.current = true; setPendingAction('enrollment-activate'); setError('')
    try {
      const result = await completeMfaEnrollment(mfaEnrollmentChallenge, mfaEnrollment?.enrollmentId, mfaEnrollmentCode)
      if (!result.ok) { if (!applyRateLimit(result)) setError(result.error || 'That code could not be verified. Try again.') }
      else { setMfaEnrollmentChallenge(null); setMfaEnrollment(null); setMfaEnrollmentCode(''); setMfaRecoveryCodes(result.recoveryCodes || []) }
    } catch { setError('Authenticator setup is temporarily unavailable.') }
    finally { actionInFlight.current = false; setPendingAction(null) }
  }
  const completeMfaChallenge = async event => {
    event.preventDefault(); if (actionInFlight.current || loading || cooldown > 0) return; actionInFlight.current = true; setPendingAction('verify'); setError('')
    try {
      const result = await completeMfa(mfaChallenge, code)
      if (!result.ok) {
        setMfaRestartRequired(result.restartRequired === true)
        if (!applyRateLimit(result)) setError(result.error)
      } else {
        setBrowserOffer(result.browserOffer)
        setMfaChallenge(null)
        setCode('')
      }
    } catch { setError('Verification is temporarily unavailable.') } finally { setPendingAction(null); actionInFlight.current = false }
  }
  const finishBrowserChoice = async remember => {
    if (actionInFlight.current) return
    actionInFlight.current = true
    setPendingAction(remember ? 'remember-browser' : 'skip-browser')
    setError('')
    try {
      const saved = await chooseMfaBrowser(browserOffer, remember, hideBrowserPrompt)
      if (saved.reauthenticate) {
        window.dispatchEvent(new Event('auth-session-expired'))
        setBrowserOffer(null)
        returnToSignIn()
        setError('This browser could not be verified. Your cookies or site data may have been cleared. Please sign in again.')
        return
      }
      if (!saved.ok && (remember || hideBrowserPrompt)) {
        setError(hideBrowserPrompt
          ? 'Your choice couldn’t be saved. Clear the checkbox and select No to continue.'
          : 'This browser couldn’t be remembered. Select No to continue.')
        return
      }
      setBrowserOffer(null)
    } finally {
      setPendingAction(null)
      actionInFlight.current = false
    }
  }
  const completeChallenge = async event => {
    event.preventDefault(); if (actionInFlight.current || loading || cooldown > 0) return; actionInFlight.current = true; setPendingAction('verify'); setError('')
    try {
      if (renewal && !passwordPassesPolicy(newPassword, minimumPasswordLength)) throw new Error('Choose a stronger password that meets the password requirements.')
      if (renewal && newPassword !== confirmNewPassword) throw new Error('Passwords do not match.')
      if (!renewal && code.length !== 6) throw new Error('Enter the six-digit verification code.')
      const response = await postChallenge(renewal ? '/api/auth/renew-password' : '/api/auth/verify-code', renewal ? { password: newPassword } : { challengeId: challenge, code })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) {
        if (response.status === 429) {
          applyRateLimit({ retryAfter: body.retryAfter || response.headers.get('Retry-After'), error: 'rate_limited' })
          return
        }
        if (response.status === 401 && (renewal || body.code === 'email_challenge_ended')) {
          returnToSignIn()
          setError(renewal ? 'Your password update session has ended. Sign in to try again.' : 'This verification request has expired. Sign in to try again.')
          return
        }
        if (!renewal && response.status === 401 && body.code === 'email_code_expired') {
          setResendUntil(0)
          setResendCooldown(0)
          setChallengeMessage('')
          throw new Error('This code has expired. Request a new code.')
        }
        if (!renewal && response.status === 401) throw new Error('The verification code is incorrect.')
        throw new Error(renewal ? 'We couldn’t update your password. Try again.' : 'We couldn’t verify the code. Try again.')
      }
      if (renewal) {
        returnToSignIn()
        setStatusMessage('Password updated. Sign in with your new password.')
      }
      else {
        clearEmailChallenge()
        if (body.mfaRequired) {
          setCode('')
          setMfaChallenge(body.mfaChallengeId)
          return
        }
        if (body.mfaEnrollmentRequired) {
          setCode('')
          setMfaEnrollmentChallenge(body.mfaEnrollmentChallengeId)
          setMfaEnrollment(null)
          setMfaEnrollmentCode('')
          return
        }
        if (!await refreshUser()) {
          returnToSignIn()
          throw new Error('The sign-in session could not be established. Please try again.')
        }
      }
    } catch (error) { setError(error.message) } finally { actionInFlight.current = false; setPendingAction(null) }
  }
  const resendVerificationCode = async () => {
    if (actionInFlight.current || loading || resendCooldown > 0 || !challenge) return
    actionInFlight.current = true
    setPendingAction('resend')
    setError('')
    setChallengeMessage('')
    try {
      const response = await postChallenge('/api/auth/resend-code', { challengeId: challenge })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) {
        if (response.status === 429) {
          const retryAfter = Math.max(1, Math.ceil(Number(body.retryAfter || response.headers.get('Retry-After')) || 30))
          applyResendCooldown(body.nextResendAt, retryAfter)
          throw new Error('Wait for the resend timer before requesting another code.')
        }
        if (response.status === 401) {
          returnToSignIn()
          throw new Error('This verification request has expired. Sign in to try again.')
        }
        throw new Error("We couldn't send a new code. Please try again.")
      }
      setCode('')
      setChallengeMessage(body.message || 'A new code has been sent to your email.')
      applyResendCooldown(body.nextResendAt, body.retryAfter)
      window.requestAnimationFrame(() => codeRef.current?.focus())
    } catch (error) { setError(error.message) } finally { actionInFlight.current = false; setPendingAction(null) }
  }
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    confirm: '',
    remember: false,
  })

  // Keep the login page from being used as an authenticated landing page.
  useEffect(() => {
    if (!authLoading && user && !mfaChallenge && !mfaEnrollmentChallenge && !mfaRecoveryCodes.length && !browserOffer && !redirectStarted.current) {
      redirectStarted.current = true
      const target = consumePostAuthDestination(user, hasReturnUrl ? returnUrl : undefined)
      navigate(target, { replace: true, state: { authDestination: target } })
    }
  }, [user, authLoading, mfaChallenge, mfaEnrollmentChallenge, mfaRecoveryCodes.length, browserOffer, navigate, returnUrl, hasReturnUrl])

  useEffect(() => {
    if (mode !== 'register' || settings['security.registrationCaptcha'] !== true || !settings['security.recaptchaSiteKey']) return
    setCaptchaToken('')
    let script = document.querySelector('script[data-recaptcha]')
    const v3 = settings['security.recaptchaVersion'] === 'v3'
    const enterprise = settings['security.recaptchaProvider'] === 'google-enterprise'
    if (!script) { script = document.createElement('script'); script.src = enterprise ? `https://www.google.com/recaptcha/enterprise.js?render=${encodeURIComponent(settings['security.recaptchaSiteKey'])}` : v3 ? `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(settings['security.recaptchaSiteKey'])}` : 'https://www.google.com/recaptcha/api.js?render=explicit'; script.async = true; script.defer = true; script.dataset.recaptcha = 'true'; script.dataset.recaptchaVersion = v3 ? 'v3' : 'v2'; script.dataset.recaptchaProvider = enterprise ? 'google-enterprise' : 'google-standard' }
    if (!script.parentNode) document.head.appendChild(script)
    const render = () => { const node = document.getElementById('recaptcha-widget'); const api = enterprise ? window.grecaptcha?.enterprise : window.grecaptcha; if (api && node && !v3 && !node.dataset.rendered) { api.render(node, { sitekey: settings['security.recaptchaSiteKey'], callback: setCaptchaToken, 'expired-callback': () => setCaptchaToken(''), 'error-callback': () => setCaptchaToken('') }); node.dataset.rendered = 'true' } }
    script.addEventListener('load', render); const timer = setInterval(render, 250)
    return () => { clearInterval(timer); script.removeEventListener('load', render) }
  }, [mode, settings['security.registrationCaptcha'], settings['security.recaptchaSiteKey'], settings['security.recaptchaProvider'], settings['security.recaptchaVersion']])

  const update = key => event => {
    setForm(previous => ({ ...previous, [key]: event.target.value }))
    if (invalidField === key) {
      setInvalidField('')
      setError('')
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (actionInFlight.current || loading || cooldown > 0) return
    setError('')
    setStatusMessage('')
    setInvalidField('')
    const email = form.email.trim().toLowerCase()
    const invalid = (field, message) => {
      setInvalidField(field)
      setError(message)
      e.currentTarget.elements.namedItem(field)?.focus()
    }
    if (mode === 'register' && !registrationAllowed) {
      setError('Public registration is currently closed.')
      return
    }
    if (mode === 'register' && !form.name.trim()) return invalid('name', 'Enter your full name.')
    const validation = validatePasswordLogin(email, form.password)
    if (validation) return invalid(validation.field, validation.message)
    if (mode === 'register') {
      if (!passwordPassesPolicy(form.password, minimumPasswordLength)) {
        return invalid('password', 'Choose a stronger password with uppercase and lowercase letters, a number, and a special character. Avoid common passwords.')
      }
      if (form.password !== form.confirm) {
        return invalid('confirm', 'Passwords do not match.')
      }
    }

    actionInFlight.current = true
    setPendingAction(mode)
    try {
      if (mode === 'signin') {
        handleResult(await login(email, form.password, form.remember))
        return
      }
      let token = captchaToken
      if (settings['security.registrationCaptcha'] === true && settings['security.recaptchaSiteKey']) {
        if (settings['security.recaptchaVersion'] === 'v3') {
          const api = settings['security.recaptchaProvider'] === 'google-enterprise' ? window.grecaptcha?.enterprise : window.grecaptcha
          if (!api) { setError('Verification is loading. Please try again.'); return }
          try {
            await new Promise(resolve => api.ready(resolve))
            token = await api.execute(settings['security.recaptchaSiteKey'], { action: 'register' })
          } catch {
            setError('Verification failed. Please try again.')
            return
          }
        }
        if (!token) { setError('Please complete the reCAPTCHA verification.'); return }
      }
      const result = await register(form.name, email, form.password, token)
      // reCAPTCHA tokens are single-use: a failed attempt must get a fresh challenge.
      if (!result.ok && !result.verificationRequired) resetCaptcha()
      handleResult(result)
    } catch {
      setError(mode === 'signin' ? 'Sign-in is temporarily unavailable. Please try again.' : 'Registration is temporarily unavailable. Please try again.')
    } finally {
      actionInFlight.current = false
      setPendingAction(null)
    }
  }

  const resetCaptcha = () => {
    setCaptchaToken('')
    if (settings['security.recaptchaVersion'] === 'v3') return
    const api = settings['security.recaptchaProvider'] === 'google-enterprise' ? window.grecaptcha?.enterprise : window.grecaptcha
    try { if (document.getElementById('recaptcha-widget')?.dataset.rendered) api?.reset?.() } catch { /* The widget re-renders on the next registration view. */ }
  }
  const switchMode = next => {
    setMode(next)
    setShowPassword(false)
    setForm(previous => ({ ...previous, password: '', confirm: '' }))
    setInvalidField('')
    setError('')
    setInfo('')
    setStatusMessage('')
    window.requestAnimationFrame(() => focusContentTarget(formHeadingRef.current))
  }
  const returnToSignIn = () => {
    clearEmailChallenge()
    setMfaChallenge(null)
    setMfaEnrollmentChallenge(null)
    setMfaEnrollment(null)
    setMfaEnrollmentCode('')
    setMfaRecoveryCodes([])
    setMfaRestartRequired(false)
    setRenewal(null)
    setCode('')
    setNewPassword('')
    setConfirmNewPassword('')
    setChallengeMessage('')
    switchMode('signin')
  }

  const fieldErrorProps = field => ({
    'aria-invalid': invalidField === field || undefined,
    'aria-describedby': invalidField === field ? 'login-form-error' : undefined,
  })

  if (browserOffer) return (
    <main className="login-page login-challenge-page">
      <section className="login-main">
        <section className="login-card remember-browser-card" aria-labelledby="remember-browser-title">
          <div className="remember-browser-brand">
            <img className="remember-browser-logo" src={settings['general.logo'] || '/assets/getafe-seal.png'}
              alt="" width="48" height="48" />
            <strong>Municipality of Getafe</strong>
          </div>
          {user?.email && <div className="remember-browser-account">{user.email}</div>}
          <h1 id="remember-browser-title">Stay signed in?</h1>
          <p>Do this to reduce the number of times you are asked to sign in.</p>
          {error && <p className="login-error" role="alert">{error}</p>}
          <div className="remember-browser-actions">
            <button className="ui-button ui-button--outline" type="button" disabled={loading} onClick={() => void finishBrowserChoice(false)}>
              {pendingAction === 'skip-browser' ? 'Continuing…' : 'No'}
            </button>
            <button className="ui-button ui-button--primary" type="button" disabled={loading} aria-label="Yes"
              aria-busy={pendingAction === 'remember-browser'} onClick={() => void finishBrowserChoice(true)}>
              {pendingAction === 'remember-browser' ? <Loader2 size={18} className="ui-button-spinner" aria-hidden="true" /> : 'Yes'}
            </button>
          </div>
          <div className="remember-browser-preference">
            <label>
              <input type="checkbox" checked={hideBrowserPrompt} disabled={loading} onChange={event => setHideBrowserPrompt(event.target.checked)} />
              Don&apos;t show this again
            </label>
          </div>
        </section>
      </section>
    </main>
  )

  if (mfaRecoveryCodes.length) return (
    <main className="login-page login-challenge-page">
      <section className="login-main">
        <section className="login-card password-renewal-card" aria-labelledby="recovery-codes-title">
          <h1 id="recovery-codes-title">Save your recovery codes</h1>
          <p>Authenticator setup is complete. Save these codes somewhere secure; each code can be used once if you lose access to your authenticator.</p>
          <ul className="mfa-recovery-codes">{mfaRecoveryCodes.map(code => <li key={code}><code>{code}</code></li>)}</ul>
          {error && <p className="login-error" role="alert">{error}</p>}
          {statusMessage && <p className="login-info" role="status">{statusMessage}</p>}
          <button className="ui-button ui-button--outline" type="button" onClick={async () => {
            try { await navigator.clipboard.writeText(mfaRecoveryCodes.join('\n')); setStatusMessage('Recovery codes copied.') }
            catch { setError('Clipboard access is unavailable. Select and copy the codes manually.') }
          }}><Copy size={17} aria-hidden="true" /> Copy codes</button>
          <button className="login-submit" type="button" onClick={() => { setMfaRecoveryCodes([]); setStatusMessage('Authenticator MFA is ready.'); }}>
            I saved my codes — continue
          </button>
        </section>
      </section>
    </main>
  )

  if (mfaEnrollmentChallenge) return (
    <main className="login-page login-challenge-page">
      <section className="login-main">
        <form className="login-card password-renewal-card" onSubmit={completeRequiredMfaEnrollment}>
          <img className="mfa-authentication-icon" src="/assets/icons/auth-pack/authentication.png" alt="" />
          <h1>Set up authenticator MFA</h1>
          <p>Your administrator requires authenticator verification for this account. Scan the QR code with an authenticator app, then enter the six-digit code it provides.</p>
          {mfaEnrollment?.qrCode && <img className="mfa-enrollment-qr" src={mfaEnrollment.qrCode} alt="Authenticator setup QR code" />}
          {mfaEnrollment?.secret && <p>Can&apos;t scan? Enter this setup key manually: <code>{mfaEnrollment.secret}</code></p>}
          {!mfaEnrollment && <p role="status">{error ? 'Authenticator setup could not be loaded.' : 'Preparing secure setup…'}</p>}
          {!mfaEnrollment && error && <button className="renewal-cancel" type="button" disabled={loading} onClick={() => { setError(''); setMfaEnrollmentAttempt(value => value + 1) }}>Retry setup</button>}
          <label htmlFor="required-mfa-code">Authenticator code
            <input id="required-mfa-code" disabled={loading || !mfaEnrollment} required type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength="6" autoComplete="one-time-code" value={mfaEnrollmentCode}
              onChange={event => setMfaEnrollmentCode(event.target.value.replace(/\D/g, '').slice(0, 6))} aria-describedby={error ? 'required-mfa-error' : undefined} />
          </label>
          {error && <p id="required-mfa-error" className="login-error" role="alert">{error}</p>}
          <button className="login-submit" disabled={loading || !mfaEnrollment || mfaEnrollmentCode.length !== 6}>
            {pendingAction === 'enrollment-activate' ? 'Verifying…' : pendingAction === 'enrollment-setup' ? 'Preparing setup…' : 'Verify and continue'}
          </button>
          <button className="renewal-cancel" type="button" disabled={loading} onClick={returnToSignIn}>Return to sign in</button>
        </form>
      </section>
    </main>
  )

  if (mfaChallenge) return (
    <main className="login-page login-challenge-page">
      <section className="login-main">
        <form className="login-card password-renewal-card" onSubmit={completeMfaChallenge}>
          <img className="mfa-authentication-icon" src="/assets/icons/auth-pack/authentication.png" alt="" />
          <h1>Two-factor authentication</h1>
          {!mfaRestartRequired && <>
            <p>Enter the six-digit code from your authenticator app, or one of your recovery codes.</p>
            <label>Authenticator or recovery code
              <input disabled={loading} required type="text" autoComplete="one-time-code" value={code}
                aria-describedby={error ? 'mfa-error' : undefined} onChange={event => { setCode(event.target.value); setError('') }} />
            </label>
          </>}
          {error && <p id="mfa-error" className="login-error" role="alert">{error}</p>}
          {!mfaRestartRequired && <button className="login-submit" disabled={loading || cooldown > 0}>{loading ? 'Verifying…' : cooldown > 0 ? `Try again in ${formatCooldown(cooldown)}` : 'Verify and sign in'}</button>}
          <button className="renewal-cancel" type="button" disabled={loading} onClick={returnToSignIn}>Return to sign in</button>
        </form>
      </section>
    </main>
  )

  if (challenge || renewal) return (
    <main className="login-page login-challenge-page">
      {!renewal && <button className="reset-back" type="button" disabled={loading} onClick={returnToSignIn}><ArrowLeft size={16} aria-hidden="true" /> Back to sign in</button>}
      <section className="login-main">
        <form className={`login-card ${renewal ? 'password-renewal-card' : 'email-code-card'}`} onSubmit={completeChallenge}>
          {renewal && <img className="renewal-logo" src="/assets/getafe-seal.png" alt="Municipality of Getafe" />}
          <h1>{renewal ? 'Update your password' : 'Check your email'}</h1>
          <p>{renewal ? 'Your password has expired. Choose a new password to continue.' : 'Enter the six-digit sign-in code sent to your email address.'}</p>
          {renewal ? <>
            <label htmlFor="new-password">New password<input disabled={loading} id="new-password" required minLength={minimumPasswordLength} maxLength="128" type="password" autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} placeholder="New password" /></label>
            <label htmlFor="confirm-new-password">Confirm password<input disabled={loading} id="confirm-new-password" required minLength={minimumPasswordLength} maxLength="128" type="password" autoComplete="new-password" value={confirmNewPassword} onChange={event => setConfirmNewPassword(event.target.value)} placeholder="Confirm password" /></label>
          </> : <>
            <label htmlFor="verification-code">Verification code<input disabled={loading} ref={codeRef} id="verification-code" required type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength="6" autoComplete="one-time-code" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} aria-describedby={`${error ? 'verification-code-error' : ''}${challengeMessage ? ' verification-code-status' : ''}`} aria-invalid={Boolean(error)} /></label>
            {challengeMessage && <p id="verification-code-status" className="email-code-message" role="status"><Info size={16} aria-hidden="true"/><span>{challengeMessage}</span></p>}
          </>}
          {error && <p id={renewal ? undefined : 'verification-code-error'} className="login-error" role="alert">{error}</p>}
          <button className="login-submit" disabled={loading || cooldown > 0}>{pendingAction === 'verify' ? (renewal ? 'Updating…' : 'Verifying…') : cooldown > 0 ? `Try again in ${formatCooldown(cooldown)}` : renewal ? 'Update password' : 'Continue'}</button>
          {!renewal && <>
            <p className="email-resend-prompt">Didn't receive the code?</p>
            <button className="email-resend-button" type="button" onClick={resendVerificationCode} disabled={loading || resendCooldown > 0}>{pendingAction === 'resend' ? 'Sending…' : resendCooldown > 0 ? `Resend code in ${formatCooldown(resendCooldown)}` : 'Resend code'}</button>
          </>}
          {renewal && <button className="renewal-cancel" type="button" disabled={loading} onClick={returnToSignIn}>Return to sign in</button>}
        </form>
      </section>
    </main>
  )

  return (
    <div className="login-page">
      <main className="login-main">
        <div className={`login-card login-card-${mode}`}>
          <AuthBranding />
          <section><h1 ref={formHeadingRef} className="login-heading">
            {mode === 'signin' ? 'Welcome back' : 'Create your account'}
          </h1>
          <p className={`login-subheading login-subtitle login-subtitle-${mode}`}>
            {mode === 'signin' ? 'Sign in to access Getafe’s online services.' : 'Create an account to access Getafe’s online services.'}
          </p>

          {error && (
            <div id="login-form-error" className="login-error" role="alert">{error}</div>
          )}

          {mode === 'signin' && settings['maintenance.enabled'] === true && <div className="login-info login-maintenance-notice" role="status">
            <strong>Scheduled maintenance:</strong> resident sign-in is temporarily unavailable. Administrators can still sign in.
          </div>}
          {info && <div className="login-info" role="status">{info}</div>}
          {statusMessage && <div className="login-info" role="status">{statusMessage}</div>}

          <form className="login-form" onSubmit={handleSubmit} noValidate>
            {mode === 'register' && (
              <div className="login-field">
                <label htmlFor="name">Full name</label>
                <div className="login-input-wrap">
                  <User size={18} aria-hidden="true" />
                  <input
                    disabled={loading} id="name" name="name" required
                    type="text"
                    autoComplete="name"
                    {...fieldErrorProps('name')}
                    placeholder="e.g. Juan Dela Cruz"
                    value={form.name}
                    onChange={update('name')}
                  />
                </div>
              </div>
            )}

            {mode === 'register' && settings['security.registrationCaptcha'] === true && settings['security.recaptchaSiteKey'] && settings['security.recaptchaVersion'] !== 'v3' && <div className="login-field"><div id="recaptcha-widget" aria-label="reCAPTCHA verification" /></div>}

            <div className="login-field">
              <label htmlFor="email">Email address</label>
              <div className="login-input-wrap">
                <Mail size={18} aria-hidden="true" />
                <input
                  disabled={loading} id="email" name="email" required
                  type="email"
                  autoComplete="username"
                  {...fieldErrorProps('email')}
                  placeholder="you@example.com"
                  value={form.email}
                  onChange={update('email')}
                />
              </div>
            </div>

            <div className="login-field">
              <div className="login-label-row">
                <label htmlFor="password">Password</label>
                {mode === 'signin' && (
                  loading ? <span className="login-link-btn" aria-disabled="true">Forgot password?</span> : <Link className="login-link-btn" to={recoveryPath}>
                    Forgot password?
                  </Link>
                )}
              </div>
              <div className="login-input-wrap">
                <Lock size={18} aria-hidden="true" />
                <input
                  disabled={loading} id="password" name="password" required
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  {...fieldErrorProps('password')}
                  minLength={mode === 'register' ? minimumPasswordLength : undefined}
                  maxLength={mode === 'register' ? 128 : 1024}
                  placeholder={mode === 'signin' ? '••••••••' : `At least ${minimumPasswordLength} characters`}
                  value={form.password}
                  onChange={update('password')}
                />
                <button
                  type="button" disabled={loading}
                  className="login-eye"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-controls={mode === 'register' ? 'password confirm' : 'password'}
                  title={showPassword ? 'Hide password' : 'Show password'}
                 data-icon-button="ghost">
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            {mode === 'register' && (
              <div className="login-field">
                <label htmlFor="confirm">Confirm password</label>
                <div className="login-input-wrap">
                  <Lock size={18} aria-hidden="true" />
                  <input
                    disabled={loading} id="confirm" name="confirm" required
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    {...fieldErrorProps('confirm')}
                    placeholder="Repeat your password"
                    value={form.confirm}
                    onChange={update('confirm')}
                  />
                </div>
              </div>
            )}

            {mode === 'signin' && (
              <div className="login-options-row">
                <label className="login-checkbox">
                  <input
                    disabled={loading} type="checkbox"
                    checked={form.remember}
                    onChange={(e) => setForm((f) => ({ ...f, remember: e.target.checked }))}
                  />
                  <span>Remember me</span>
                </label>
              </div>
            )}

            {mode === 'register' && <p className="login-policy-note">Before you create an account, please read the <Link to="/legal/terms" target="_blank">Terms of Use</Link> and <Link to="/legal/privacy" target="_blank">Privacy Policy</Link>.</p>}

            <button type="submit" className="login-submit" disabled={loading || cooldown > 0}>
              {loading ? (
                <><Loader2 size={18} className="spin" /> {mode === 'signin' ? 'Signing in…' : 'Creating account…'}</>
              ) : cooldown > 0 ? (
                <>Try again in {formatCooldown(cooldown)}</>
              ) : (
                mode === 'signin' ? 'Sign in' : 'Create account'
              )}
            </button>
          </form></section>

          <div className="login-divider"><span>or continue with</span></div>

          <div className="login-social-row">
            <button type="button" disabled={loading} className="login-social" onClick={async () => { try {
              const intended = hasReturnUrl ? returnUrl : getPendingReturnUrl()
              if (intended) setPendingReturnUrl(intended)
              const query = new URLSearchParams({ intent: mode === 'register' ? 'signup' : 'signin' })
              if (mode === 'signin') query.set('remember', String(form.remember))
              if (intended) query.set('returnUrl', intended)
              const proofKey = await getDeviceProofKey()
              query.set('proofKey', JSON.stringify(proofKey))
              const proofQuery = new URLSearchParams(query)
              proofQuery.sort()
              const target = `/api/auth/google?${proofQuery.toString()}`
              query.set('proof', await createDeviceProof('GET', target))
              window.location.href = `/api/auth/google?${query}`
            } catch { setError('Secure sign-in could not access this browser’s protected storage. Enable site storage and try again.') } }}>
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1Z" />
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z" />
                <path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84Z" />
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A11 11 0 0 0 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52Z" />
              </svg>
              Google
            </button>
            <button type="button" disabled className="login-social login-social-unavailable">
              <img src="/assets/icons/gov/e-gov.png" alt="" className="login-egov-icon" />
              <span>eGovPH<small>Unavailable</small></span>
            </button>
          </div>

          {mode === 'signin' ? registrationAllowed && (
            <p className="login-switch">
              New to Getafe e-services?{' '}
              <button type="button" disabled={loading} className="login-link-btn" onClick={() => switchMode('register')}>
                Create an account
              </button>
            </p>
          ) : (
            <p className="login-switch">
              Already have an account?{' '}
              <button type="button" disabled={loading} className="login-link-btn" onClick={() => switchMode('signin')}>
                Sign in
              </button>
            </p>
          )}
        </div>
      </main>
    </div>
  )
}
