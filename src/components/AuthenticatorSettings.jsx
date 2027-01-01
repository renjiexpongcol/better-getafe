import { useRef, useState } from 'react'
import { CircleCheck } from 'lucide-react'
import { FormActions } from '@getafe/ui'
import { useEservice, esApi, Feedback } from './EserviceUI'
import { routeRequest } from '../services/routeRequests'
import { Button } from './ui/Primitives'
import ModalDialog from './ModalDialog'
import ModalFrame from './ModalFrame'
import './AuthenticatorSettings.css'

// Authenticator apps show codes as "123 456", and people paste them that way.
const sixDigits = value => value.replace(/\D/g, '').slice(0, 6)

// The sign-in context lets "Current password is incorrect." reach the person.
const mfaRequest = (action, data) => esApi(`/account/mfa/${action}`, 'POST', data, undefined, { errorContext: 'auth' })

function downloadCodes(codes) {
  const text = ['Better Getafe recovery codes', `Created ${new Date().toLocaleDateString('en-PH', { dateStyle: 'long' })}`, '', 'Each code signs you in once. Keep this file private.', '', ...codes, ''].join('\r\n')
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'better-getafe-recovery-codes.txt'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function describe({ enabled, verifiedAt, readable, requiredAtSignIn }) {
  if (!enabled) return 'Protect sign-in with a code from an app such as Google Authenticator.'
  if (!verifiedAt) return 'An authenticator is required for your account, but setup was not finished. Set it up now.'
  if (!readable) return 'Your authenticator can no longer be read by this website. Turn it off with a recovery code, then set it up again.'
  if (!requiredAtSignIn) return 'Your authenticator is set up. Sign-in does not ask for it now because authenticator verification is switched off for the whole website. Database updates still need it.'
  return 'Sign-in asks for your authenticator or a recovery code.'
}

function statusOf({ enabled, verifiedAt, readable }) {
  if (!enabled) return ['neutral', 'Off']
  return verifiedAt && readable ? ['success', 'On'] : ['warning', 'Needs attention']
}

export default function AuthenticatorSettings({ heading, onChange }) {
  const state = useEservice(signal => routeRequest('/api/account/mfa', { signal, scope: 'staff:self' }), [])
  const [password, setPassword] = useState(''), [code, setCode] = useState('')
  const [enrollment, setEnrollment] = useState(null), [recovery, setRecovery] = useState([])
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState('')
  const [open, setOpen] = useState(false)
  const pending = useRef(false), toggleRef = useRef(null)
  const submit = task => async event => {
    event.preventDefault()
    if (pending.current) return
    pending.current = true; setBusy(true); setNotice(''); state.setError('')
    try { await task() } catch (error) { state.setError(error.message) } finally { pending.current = false; setBusy(false) }
  }
  const finish = async message => { setPassword(''); setCode(''); await state.refresh(); await onChange?.(); setNotice(message) }
  const setup = submit(async () => { setEnrollment(await mfaRequest('setup', { password })); setPassword(''); setCode('') })
  const activate = submit(async () => {
    const result = await mfaRequest('activate', { enrollmentId: enrollment.enrollmentId, code })
    setEnrollment(null); setRecovery(result.recoveryCodes)
    await finish('')
  })
  const disable = submit(async () => {
    await mfaRequest('disable', { password, code })
    setRecovery([]); setOpen(false)
    await finish('Authenticator turned off.')
  })
  const active = state.data?.enabled && state.data.verifiedAt
  const status = state.data && statusOf(state.data)
  const close = () => { setOpen(false); setEnrollment(null); setRecovery([]); setPassword(''); setCode(''); state.setError('') }
  const step = recovery.length ? {
    title: 'Authenticator turned on', text: state.data?.requiredAtSignIn ? 'Sign-in will now ask for a code from your app.' : 'Your authenticator app is connected.', success: true,
    actions: <FormActions secondary={<Button variant="secondary" onClick={() => downloadCodes(recovery)}>Download .txt</Button>} primary={<Button type="submit">I have saved my codes</Button>}/>,
    submit: event => { event.preventDefault(); close() },
  } : enrollment ? {
    title: 'Scan the code', text: 'Scan this with your authenticator app, then enter the six digits it shows.',
    action: 'Turn on', submit: activate, disabled: code.length !== 6,
  } : active ? {
    title: 'Turn off authenticator', text: 'Sign-in will ask only for your password.', action: 'Turn off', submit: disable, danger: true,
  } : {
    title: 'Set up authenticator', text: 'First, confirm it’s you.', action: 'Continue', submit: setup,
  }
  const confirm = <Button type="submit" variant={step.danger ? 'danger' : 'primary'} busy={busy} disabled={step.disabled}>{step.action}</Button>
  return <div className="authenticator-settings">
    <div className="authenticator-settings-row">
      <div><div className="authenticator-settings-title">{heading}{status && <span className={`ui-badge ui-badge--${status[0]}`}>{status[1]}</span>}</div>{state.data && <p>{describe(state.data)}</p>}</div>
      {state.data && <Button ref={toggleRef} size="small" variant={active ? 'outline' : 'primary'} aria-label={`${active ? 'Turn off' : 'Set up'} authenticator`} onClick={() => { setNotice(''); state.setError(''); setOpen(true) }}>{active ? 'Turn off' : 'Set up'}</Button>}
    </div>
    <Feedback loading={state.loading && !state.data} error={!open && state.error}/>
    {/* The On/Off badge shows the result; this announces it to screen readers. */}
    <span className="sr-only" role="status">{notice}</span>
    {open && <ModalDialog size="small" labelledBy="authenticator-title" describedBy="authenticator-description" busy={busy} dismissible={!recovery.length} guardUnsavedChanges={false} returnFocusRef={toggleRef} onClose={close}>
      <ModalFrame as="form" className="authenticator-dialog" onSubmit={step.submit}
        header={<div className={step.success ? 'authenticator-dialog-success' : undefined}>{step.success && <CircleCheck size={40} aria-hidden="true"/>}<h2 id="authenticator-title">{step.title}</h2><p id="authenticator-description">{step.text}</p></div>}
        footer={step.actions || <FormActions secondary={<Button variant="secondary" disabled={busy} onClick={close}>Cancel</Button>} {...{ [step.danger ? 'destructive' : 'primary']: confirm }}/>}>
        <Feedback error={state.error}/>
        {recovery.length ? <>
          <div><h3>Save your recovery codes</h3><p>If you lose your phone, each code signs you in once. They are shown only now.</p></div>
          <ul>{recovery.map(value => <li key={value}><code>{value}</code></li>)}</ul>
        </>
          : enrollment ? <>
            <img src={enrollment.qrCode} width={176} height={176} alt="Authenticator setup QR code"/>
            {enrollment.secret && <p className="authenticator-dialog-key">Can’t scan? Enter this key in the app:<code>{enrollment.secret}</code></p>}
            <label key="code" className="authenticator-dialog-code">Authenticator code<input autoFocus required inputMode="numeric" autoComplete="one-time-code" value={code} onChange={event => setCode(sixDigits(event.target.value))}/></label>
          </> : <>
            <label>Current password<input autoFocus type="password" required autoComplete="current-password" maxLength={1024} value={password} onChange={event => setPassword(event.target.value)}/></label>
            {active && <label>Authenticator or recovery code<input required autoComplete="one-time-code" maxLength={24} value={code} onChange={event => setCode(event.target.value)}/></label>}
          </>}
      </ModalFrame>
    </ModalDialog>}
  </div>
}
