import { useRef, useState } from 'react'
import { useEservice, esApi, Feedback } from './EserviceUI'
import { routeRequest } from '../services/routeRequests'
import { Button } from './ui/Primitives'
import './AuthenticatorSettings.css'

// Authenticator apps show codes as "123 456", and people paste them that way.
const sixDigits = value => value.replace(/\D/g, '').slice(0, 6)

function describe({ enabled, verifiedAt, readable, requiredAtSignIn }) {
  if (!enabled) return 'Add a code from an authenticator app, such as Google Authenticator, to protect your account.'
  if (!verifiedAt) return 'An authenticator is required for your account, but setup was not finished. Set it up now.'
  if (!readable) return 'Your authenticator can no longer be read by this website. Disable it with a recovery code, then set it up again.'
  if (!requiredAtSignIn) return 'Your authenticator is set up. Sign-in does not ask for it now because authenticator verification is switched off for the whole website. Database updates still need it.'
  return 'Enabled. Sign-in asks for your authenticator or a recovery code.'
}

export default function AuthenticatorSettings({ onChange }) {
  const state = useEservice(signal => routeRequest('/api/account/mfa', { signal, scope: 'staff:self' }), [])
  const [password, setPassword] = useState(''), [code, setCode] = useState('')
  const [enrollment, setEnrollment] = useState(null), [recovery, setRecovery] = useState([])
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState('')
  const pending = useRef(false)
  const submit = task => async event => {
    event.preventDefault()
    if (pending.current) return
    pending.current = true; setBusy(true); setNotice(''); state.setError('')
    try { await task() } catch (error) { state.setError(error.message) } finally { pending.current = false; setBusy(false) }
  }
  const finish = async message => { setPassword(''); setCode(''); await state.refresh(); await onChange?.(); setNotice(message) }
  const setup = submit(async () => { setEnrollment(await esApi('/account/mfa/setup', 'POST', { password })); setPassword(''); setCode('') })
  const activate = submit(async () => {
    const result = await esApi('/account/mfa/activate', 'POST', { enrollmentId: enrollment.enrollmentId, code })
    setEnrollment(null); setRecovery(result.recoveryCodes)
    await finish('Authenticator enabled. Save your recovery codes.')
  })
  const disable = submit(async () => {
    await esApi('/account/mfa/disable', 'POST', { password, code })
    setRecovery([])
    await finish('Authenticator disabled.')
  })
  const active = state.data?.enabled && state.data.verifiedAt
  return <div className="authenticator-settings">
    <Feedback loading={state.loading} error={state.error} notice={notice}/>
    {state.data && <p>{describe(state.data)}</p>}
    {state.data && recovery.length === 0 && (enrollment ? <form onSubmit={activate}>
      <p>Scan this code with your authenticator app, then enter the six digits it shows.</p>
      <img src={enrollment.qrCode} width={200} height={200} alt="Authenticator setup QR code"/>
      {enrollment.secret && <p>Can’t scan? Enter this key in the app: <code>{enrollment.secret}</code></p>}
      <label>Authenticator code<input required inputMode="numeric" autoComplete="one-time-code" value={code} onChange={event => setCode(sixDigits(event.target.value))}/></label>
      <div className="authenticator-settings-actions"><Button type="submit" busy={busy} disabled={code.length !== 6}>Enable authenticator</Button><Button variant="outline" disabled={busy} onClick={() => { setEnrollment(null); setCode('') }}>Cancel setup</Button></div>
    </form> : <form onSubmit={active ? disable : setup}>
      <label>Current password<input type="password" required autoComplete="current-password" maxLength={1024} value={password} onChange={event => setPassword(event.target.value)}/></label>
      {active && <label>Authenticator or recovery code<input required autoComplete="one-time-code" maxLength={24} value={code} onChange={event => setCode(event.target.value)}/></label>}
      <div className="authenticator-settings-actions"><Button type="submit" variant={active ? 'outline' : undefined} busy={busy}>{active ? 'Disable authenticator' : 'Set up authenticator'}</Button></div>
    </form>)}
    {recovery.length > 0 && <div role="status"><h4>Save these recovery codes</h4><p>Each code works once. They are shown only now.</p><ul>{recovery.map(value => <li key={value}><code>{value}</code></li>)}</ul><Button variant="outline" onClick={() => setRecovery([])}>I have saved my codes</Button></div>}
  </div>
}
