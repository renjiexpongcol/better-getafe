import { useId, useRef, useState } from 'react'
import { securityFetch } from '../services/securityFetch.js'
import ReportModal from './ReportModal'

const reasons = ['Outdated information', 'Incorrect information', 'Image or caption issue']

export default function DestinationReport({ title }) {
  const titleId = useId()
  const triggerRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [state, setState] = useState('idle')
  const [selectedReasons, setSelectedReasons] = useState([])
  const [feedback, setFeedback] = useState('')
  const [reporterName, setReporterName] = useState('')
  const [reporterEmail, setReporterEmail] = useState('')
  const [error, setError] = useState('')
  const sending = state === 'submitting'

  const close = () => {
    if (sending) return
    setOpen(false)
    setState('idle')
    setError('')
    setSelectedReasons([])
    setFeedback('')
    setReporterName('')
    setReporterEmail('')
  }

  const toggleReason = reason => setSelectedReasons(current => current.includes(reason)
    ? current.filter(item => item !== reason)
    : [...current, reason])

  const submit = async event => {
    event.preventDefault()
    if (!reporterName.trim() || !reporterEmail.trim() || (!selectedReasons.length && !feedback.trim())) return
    setState('submitting')
    setError('')
    try {
      const response = await securityFetch('/api/feedback/article', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ articleTitle: title, articleUrl: window.location.href, reasons: selectedReasons, feedback, reporterName: reporterName.trim(), reporterEmail: reporterEmail.trim(), userAgent: navigator.userAgent }),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.error || 'The report could not be sent right now. Please try again later.')
      setSelectedReasons([])
      setFeedback('')
      setReporterName('')
      setReporterEmail('')
      setState('success')
    } catch (failure) {
      setError(failure.message || 'The report could not be sent right now. Please try again later.')
      setState('error')
    }
  }

  return <>
    <div className="destination-wiki-report">
      <span>Found outdated or incorrect data?</span>
      <button ref={triggerRef} type="button" onClick={() => { setState('idle'); setError(''); setOpen(true) }}>Report it</button>
    </div>
    {open && <ReportModal
      state={state}
      onClose={close}
      returnFocusRef={triggerRef}
      labelledBy={titleId}
      themeClass="destination-report-confirmation-theme"
      successTitle="Thank you for your report"
      successMessage="The Municipality of Getafe has received your feedback about this destination." 
      successNote=""
    >
      <form className="app-modal destination-report-modal" onSubmit={submit}>
        <h2 id={titleId}>Report destination information</h2>
        <p>What should we review about {title}?</p>
        <div className="destination-report-contact">
          <label>Your name<input type="text" name="reporterName" autoComplete="name" maxLength={100} required disabled={sending} value={reporterName} onChange={event => setReporterName(event.target.value)} /></label>
          <label>Email address<input type="email" name="reporterEmail" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck="false" maxLength={254} required disabled={sending} value={reporterEmail} onChange={event => setReporterEmail(event.target.value)} /></label>
        </div>
        <div className="report-reasons">
          {reasons.map(reason => <label key={reason}>
            <input type="checkbox" disabled={sending} checked={selectedReasons.includes(reason)} onChange={() => toggleReason(reason)} />
            {reason}
          </label>)}
        </div>
        <label className="report-feedback">Additional details<textarea disabled={sending} maxLength={4000} value={feedback} onChange={event => setFeedback(event.target.value)} placeholder="Tell us what needs to be corrected." /></label>
        {error && <p className="login-error" role="alert">{error}</p>}
        <div className="app-modal-actions">
          <button type="button" disabled={sending} onClick={close}>Cancel</button>
          <button className="primary-button" disabled={sending || !reporterName.trim() || !reporterEmail.trim() || (!selectedReasons.length && !feedback.trim())}>{sending ? 'Sending...' : 'Send report'}</button>
        </div>
      </form>
    </ReportModal>}
  </>
}
