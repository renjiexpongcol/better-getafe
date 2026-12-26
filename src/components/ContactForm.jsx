import { useCallback, useEffect, useRef, useState } from 'react'
import { CircleCheck, LoaderCircle, Mail, Phone, RefreshCw, Send, User } from 'lucide-react'
import { securityFetch } from '../services/securityFetch.js'

const EMPTY = { firstName: '', lastName: '', mobile: '', email: '', message: '', website: '', code: '' }
const FIELDS = [
  { key: 'firstName', label: 'First name', icon: User, required: true, maxLength: 49, autoComplete: 'given-name' },
  { key: 'lastName', label: 'Last name', icon: User, maxLength: 50, autoComplete: 'family-name' },
  { key: 'mobile', label: 'Mobile number', icon: Phone, required: true, maxLength: 25, type: 'tel', autoComplete: 'tel' },
  { key: 'email', label: 'Email', icon: Mail, required: true, maxLength: 254, type: 'email', autoComplete: 'email' },
]
const ORDER = [...FIELDS.map(field => field.key), 'message', 'code']

function validate(form) {
  const errors = {}
  if (!form.firstName.trim()) errors.firstName = 'Enter your first name.'
  if (!/^\+?[\d\s().-]{7,25}$/.test(form.mobile.trim()) || form.mobile.replace(/\D/g, '').length < 7) errors.mobile = 'Enter a valid mobile number.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errors.email = 'Enter a valid email address.'
  if (!form.message.trim()) errors.message = 'Enter your message.'
  if (!form.code.trim()) errors.code = 'Enter the number shown in the picture.'
  return errors
}

export default function ContactForm() {
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [problem, setProblem] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(null)
  const [challenge, setChallenge] = useState({ state: 'loading' })
  const formRef = useRef(null), sentRef = useRef(null), requestRef = useRef(0)

  const loadChallenge = useCallback(async () => {
    const request = ++requestRef.current
    setChallenge({ state: 'loading' })
    setForm(current => ({ ...current, code: '' }))
    let next = { state: 'failed' }
    try {
      const response = await securityFetch('/api/contact/challenge', { cache: 'no-store' })
      const data = response.ok ? await response.json() : null
      if (data?.ticket && data?.image) next = { state: 'ready', ticket: data.ticket, image: data.image }
    } catch { /* The failed state offers another try. */ }
    if (request === requestRef.current) setChallenge(next)
  }, [])
  useEffect(() => { loadChallenge(); return () => { requestRef.current += 1 } }, [loadChallenge])
  useEffect(() => { if (sent) sentRef.current?.focus() }, [sent])

  const change = key => event => {
    const { value } = event.target
    setForm(current => ({ ...current, [key]: value }))
    setErrors(current => { if (!current[key]) return current; const next = { ...current }; delete next[key]; return next })
  }
  const showErrors = next => {
    setErrors(next)
    const first = ORDER.find(key => next[key])
    if (first) formRef.current?.elements[first]?.focus()
  }

  const submit = async event => {
    event.preventDefault()
    if (sending) return
    setProblem('')
    const found = validate(form)
    if (Object.keys(found).length) { showErrors(found); return }
    if (challenge.state !== 'ready') { setProblem('The number check has not loaded. Load a new number and try again.'); return }
    setSending(true)
    try {
      const response = await securityFetch('/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, ticket: challenge.ticket }) })
      const data = await response.json().catch(() => ({}))
      if (response.ok) { setSent({ reference: data.referenceNumber || '', copied: data.acknowledgementStatus === 'sent', email: form.email.trim() }); return }
      if (response.status === 400 && data.fields) {
        showErrors(data.fields)
        if (data.fields.code) await loadChallenge()
        return
      }
      setProblem(response.status === 429 ? 'Too many messages were sent. Please wait a while and try again.' : 'Your message was not sent. Please try again, or use the email address on this page.')
      await loadChallenge()
    } catch {
      setProblem('Your message was not sent. Check your connection and try again.')
      await loadChallenge()
    } finally { setSending(false) }
  }

  if (sent) return <div className="contact-sent" ref={sentRef} tabIndex={-1} role="status">
    <CircleCheck size={44} aria-hidden="true" />
    <h3>Your message was sent</h3>
    {sent.reference && <p>Reference number: <strong>{sent.reference}</strong></p>}
    <p>{sent.copied ? `We sent a confirmation to ${sent.email}.` : 'Keep the reference number so you can follow up.'}</p>
    <button type="button" onClick={() => { setForm(EMPTY); setErrors({}); setSent(null); loadChallenge() }}>Send another message</button>
  </div>

  const describe = key => errors[key] ? { 'aria-invalid': true, 'aria-describedby': `contact-${key}-error` } : {}
  const errorText = key => errors[key] && <span className="contact-error" id={`contact-${key}-error`}>{errors[key]}</span>
  return <form className="contact-send" ref={formRef} onSubmit={submit} noValidate aria-labelledby="contact-form-title">
    <div className="contact-send-pair">
      {FIELDS.map(({ key, label, icon: Icon, required, ...input }) => <div key={key} className="contact-send-field">
        <label htmlFor={`contact-${key}`}>{label}{required && <b aria-hidden="true"> *</b>}</label>
        <div className="contact-send-input"><Icon size={17} aria-hidden="true" /><input id={`contact-${key}`} name={key} value={form[key]} onChange={change(key)} required={required} {...input} {...describe(key)} /></div>
        {errorText(key)}
      </div>)}
    </div>
    <div className="contact-send-field">
      <label htmlFor="contact-message-text">Message<b aria-hidden="true"> *</b></label>
      <textarea id="contact-message-text" name="message" rows={5} maxLength={5000} value={form.message} onChange={change('message')} required {...describe('message')} />
      {errorText('message')}
    </div>
    <div className="contact-trap" aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={change('website')} /></label></div>
    <div className="contact-send-field">
      <label htmlFor="contact-code">Enter the number shown below<b aria-hidden="true"> *</b></label>
      <input id="contact-code" name="code" inputMode="numeric" autoComplete="off" maxLength={8} value={form.code} onChange={change('code')} required {...describe('code')} />
      {errorText('code')}
      <div className="contact-number">
        <div className="contact-number-picture" aria-live="polite">
          {challenge.state === 'ready' ? <img src={challenge.image} width="240" height="80" alt="Distorted five-digit number" /> : <span>{challenge.state === 'failed' ? 'The number did not load.' : 'Loading number…'}</span>}
        </div>
        <button type="button" onClick={loadChallenge} disabled={sending || challenge.state === 'loading'}><RefreshCw size={16} aria-hidden="true" /> New number</button>
      </div>
      <p className="contact-send-hint">This helps us prevent spam. If you cannot read the picture, please email us instead.</p>
    </div>
    {problem && <p className="contact-problem" role="alert">{problem}</p>}
    <button className="contact-send-submit" type="submit" disabled={sending}>{sending ? <>Sending… <LoaderCircle className="contact-spin" size={18} aria-hidden="true" /></> : <>Submit <Send size={18} aria-hidden="true" /></>}</button>
  </form>
}
