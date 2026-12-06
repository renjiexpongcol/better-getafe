import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Info, KeyRound, LoaderCircle, Mail } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { loginDestination } from '../../authNavigation'
import { usePublicConfig } from '../../context/PublicConfig'
import { getPasswordPolicyChecks } from '../../passwordPolicy'
import { apiFetch } from '../../services/apiTransport'
import { focusContentTarget } from '../../services/focusManagement'
import { getDeviceProofKey } from '../../services/deviceProof.js'

const resetRequest = async (endpoint, payload) => {
  const response = await apiFetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, proofKey: await getDeviceProofKey() }),
    signal: AbortSignal.timeout(15_000),
  })
  const data = await response.json().catch(() => null)
  return { response, data }
}

const formatCooldown = seconds => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`

export default function ForgotPassword() {
  const publicConfig = usePublicConfig()
  const minimumLength = Number(publicConfig['authentication.passwordMinLength'] || 12)
  const [searchParams] = useSearchParams()
  const signInPath = loginDestination(searchParams.get('returnUrl'))
  const [stage, setStage] = useState('email')
  const [email, setEmail] = useState('')
  const [challenge, setChallenge] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState('')
  const [resendUntil, setResendUntil] = useState(0)
  const [resendAfter, setResendAfter] = useState(0)
  const heading = useRef(null)
  const actionInFlight = useRef(false)
  const loading = pending !== ''
  const checks = getPasswordPolicyChecks(password, minimumLength)

  useEffect(() => {
    focusContentTarget(heading.current)
  }, [stage])

  useEffect(() => {
    if (!resendUntil) return
    const update = () => {
      const remaining = Math.max(0, Math.ceil((resendUntil - Date.now()) / 1000))
      setResendAfter(remaining)
      if (!remaining) setResendUntil(0)
    }
    update()
    const timer = window.setInterval(update, 1000)
    return () => window.clearInterval(timer)
  }, [resendUntil])

  const startCooldown = value => {
    const parsed = Number(value)
    const seconds = Number.isFinite(parsed) && parsed > 0 ? Math.ceil(parsed) : 300
    setResendAfter(seconds)
    setResendUntil(Date.now() + seconds * 1000)
  }

  const run = async (action, task, failureMessage) => {
    if (actionInFlight.current) return
    actionInFlight.current = true
    setPending(action)
    setMessage('')
    setError('')
    try {
      await task()
    } catch {
      setError(failureMessage)
    } finally {
      actionInFlight.current = false
      setPending('')
    }
  }

  const requestCode = () => {
    if (Date.now() < resendUntil) return
    return run('send', async () => {
      const { response, data } = await resetRequest('/api/auth/forgot-password', { email: email.trim() })
      if (response.status === 429) {
        startCooldown(data?.retryAfter || response.headers.get('Retry-After'))
        setMessage('You can request another code when the retry timer ends.')
        return
      }
      if (response.status === 422) {
        setError('Enter a valid email address.')
        return
      }
      if (!response.ok || typeof data?.challengeId !== 'string' || !data.challengeId) throw new Error()
      startCooldown(data.retryAfter)
      setChallenge(data.challengeId)
      setCode('')
      setStage('code')
      setMessage('A verification code was sent if an account is registered with this email.')
    }, 'We couldn’t request a verification code. Try again.')
  }

  const submit = event => {
    event.preventDefault()
    if (stage === 'email') return requestCode()
    if (stage === 'code') {
      return run('verify', async () => {
        const { response, data } = await resetRequest('/api/auth/forgot-password/verify', { challengeId: challenge, code })
        if (response.status === 401) {
          setError('This code is incorrect or has expired. Check it or request a new code.')
          return
        }
        if (!response.ok || data?.verified !== true) throw new Error()
        setChallenge('')
        setCode('')
        setStage('password')
      }, 'We couldn’t verify the code. Try again.')
    }
    if (stage === 'password') {
      return run('update', async () => {
        if (!Object.values(checks).every(Boolean)) {
          setError('Choose a password that meets all the requirements.')
          return
        }
        if (password !== confirmPassword) {
          setError('Passwords do not match.')
          return
        }
        const { response, data } = await resetRequest('/api/auth/renew-password', { password })
        if (response.status === 401) {
          setPassword('')
          setConfirmPassword('')
          setStage('email')
          setError('Your password reset session has ended. Request a new code to continue.')
          return
        }
        if (response.status === 422) {
          setError('Choose a password that meets all the requirements.')
          return
        }
        if (!response.ok || data?.ok !== true) throw new Error()
        setPassword('')
        setConfirmPassword('')
        setStage('done')
      }, 'We couldn’t update your password. Try again.')
    }
  }

  const awaitingCode = stage === 'code'
  const cooldownActive = stage === 'email' && resendAfter > 0
  const buttonLabel = pending === 'send' ? 'Sending code…' : pending === 'verify' ? 'Verifying…' : pending === 'update' ? 'Updating password…'
    : awaitingCode ? 'Verify code' : stage === 'password' ? 'Update password' : cooldownActive ? `Try again in ${formatCooldown(resendAfter)}` : 'Send code'

  return (
    <main className="login-page login-challenge-page">
      <Link className="reset-back" to={signInPath}><ArrowLeft size={16} aria-hidden="true" /> Back to sign in</Link>
      <section className="login-main">
        <form className={`login-card ${awaitingCode ? 'check-email-card' : ''}`} onSubmit={submit}>
          <div className="reset-icon"><KeyRound size={22} aria-hidden="true" /></div>
          <h1 ref={heading}>{stage === 'done' ? 'Password updated' : awaitingCode ? 'Check your email' : 'Reset your password'}</h1>
          {stage === 'email' && <>
            <p>Enter your email address to request a verification code.</p>
            <label htmlFor="reset-email">Email address
              <div className="login-input-wrap">
                <Mail size={18} aria-hidden="true" />
                <input id="reset-email" required type="email" autoComplete="username" maxLength={254}
                  disabled={loading} value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com" />
              </div>
            </label>
          </>}
          {awaitingCode && <>
            <p>Enter your six-digit verification code.</p>
            <label htmlFor="reset-code">Verification code
              <input id="reset-code" required inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code"
                disabled={loading} aria-describedby={error ? 'reset-error' : undefined}
                value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} />
            </label>
          </>}
          {stage === 'password' && <>
            <p>Choose a new password for your account.</p>
            <label htmlFor="new-password">New password
              <input id="new-password" required minLength={minimumLength} maxLength={1024} type="password"
                disabled={loading} autoComplete="new-password" aria-describedby="reset-password-requirements"
                value={password} onChange={event => setPassword(event.target.value)} />
            </label>
            <ul className="password-requirements" id="reset-password-requirements">
              <li className={checks.length ? 'met' : ''}>At least {minimumLength} characters</li>
              <li className={checks.mixed ? 'met' : ''}>Uppercase, lowercase, and a number</li>
              <li className={checks.symbol ? 'met' : ''}>At least one special character</li>
              <li className={checks.common ? 'met' : ''}>Avoid common passwords</li>
            </ul>
            <label htmlFor="confirm-password">Confirm password
              <input id="confirm-password" required minLength={minimumLength} maxLength={1024} type="password"
                disabled={loading} autoComplete="new-password"
                value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} />
            </label>
          </>}
          {error && <div id="reset-error" className="login-error" role="alert">{error}</div>}
          {message && <p className={`reset-message ${awaitingCode ? 'reset-info-message' : ''}`} role="status">
            {awaitingCode && <Info size={16} aria-hidden="true" />}<span>{message}</span>
          </p>}
          {stage === 'done' ? <Link to={signInPath} replace className="login-submit reset-signin">Sign in</Link>
            : <button className="login-submit" disabled={loading || cooldownActive}>
              {loading && <LoaderCircle size={17} className="spin" aria-hidden="true" />}{buttonLabel}
            </button>}
          {awaitingCode && <button type="button" className="reset-resend" disabled={loading || resendAfter > 0} onClick={requestCode}>
            {resendAfter > 0 ? `Resend code in ${formatCooldown(resendAfter)}` : 'Resend code'}
          </button>}
        </form>
      </section>
    </main>
  )
}
