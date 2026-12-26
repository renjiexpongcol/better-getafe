import { useId, useRef, useState } from 'react'
import { Paperclip, X } from 'lucide-react'
import { securityFetch } from '../services/securityFetch.js'
import { MAX_EMBEDDED_UPLOAD_BYTES } from '../services/uploadLimits.js'
import ReportModal from './ReportModal'

const reasons = ['Outdated information', 'Incorrect information', 'Image or caption issue']
const attachmentTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])

export default function DestinationReport({ title }) {
  const titleId = useId()
  const triggerRef = useRef(null)
  const attachmentInputRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [state, setState] = useState('idle')
  const [selectedReasons, setSelectedReasons] = useState([])
  const [feedback, setFeedback] = useState('')
  const [reporterName, setReporterName] = useState('')
  const [reporterEmail, setReporterEmail] = useState('')
  const [attachment, setAttachment] = useState(null)
  const [attachmentError, setAttachmentError] = useState('')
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
    setAttachment(null)
    setAttachmentError('')
  }

  const toggleReason = reason => setSelectedReasons(current => current.includes(reason)
    ? current.filter(item => item !== reason)
    : [...current, reason])

  const submit = async event => {
    event.preventDefault()
    if (!reporterName.trim() || !reporterEmail.trim() || (!selectedReasons.length && !feedback.trim() && !attachment)) return
    setState('submitting')
    setError('')
    try {
      const response = await securityFetch('/api/feedback/article', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ articleTitle: title, articleUrl: window.location.href, reasons: selectedReasons, feedback, reporterName: reporterName.trim(), reporterEmail: reporterEmail.trim(), userAgent: navigator.userAgent, attachment: attachment ? { name: attachment.name, type: attachment.type, data: attachment.data } : undefined }),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.error || 'The report could not be sent right now. Please try again later.')
      setSelectedReasons([])
      setFeedback('')
      setReporterName('')
      setReporterEmail('')
      setAttachment(null)
      setAttachmentError('')
      setState('success')
    } catch (failure) {
      setError(failure.message || 'The report could not be sent right now. Please try again later.')
      setState('error')
    }
  }

  const selectAttachment = event => {
    const file = event.target.files?.[0]
    setAttachmentError('')
    setAttachment(null)
    if (!file) return
    if (!attachmentTypes.has(file.type) || file.size > MAX_EMBEDDED_UPLOAD_BYTES) {
      setAttachmentError('Choose a JPG, PNG, WEBP, or PDF file up to 3 MB.')
      event.target.value = ''
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const value = String(reader.result || '')
      const data = value.slice(value.indexOf(',') + 1)
      if (!data) {
        setAttachmentError('This file could not be read. Please choose it again.')
        return
      }
      setAttachment({ name: file.name, type: file.type, data, size: file.size })
    }
    reader.onerror = () => setAttachmentError('This file could not be read. Please choose it again.')
    reader.readAsDataURL(file)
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
      hideCloseButtonOnSuccess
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
        <div className="destination-report-attachment">
          <label htmlFor="destination-report-file"><Paperclip size={16} aria-hidden="true" /> Attach a file <span>(optional)</span></label>
          <input ref={attachmentInputRef} id="destination-report-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={sending} onChange={selectAttachment} />
          <small>JPG, PNG, WEBP, or PDF · up to 3 MB</small>
          {attachment && <div className="destination-report-selected-file"><span>{attachment.name} · {(attachment.size / 1024 / 1024).toFixed(1)} MB</span><button type="button" aria-label="Remove attachment" disabled={sending} onClick={() => { setAttachment(null); setAttachmentError(''); if (attachmentInputRef.current) attachmentInputRef.current.value = '' }}><X size={15} aria-hidden="true" /></button></div>}
          {attachmentError && <p className="destination-report-attachment-error" role="alert">{attachmentError}</p>}
        </div>
        {error && <p className="login-error" role="alert">{error}</p>}
        <div className="app-modal-actions">
          <button type="button" disabled={sending} onClick={close}>Cancel</button>
          <button className="primary-button" disabled={sending || !reporterName.trim() || !reporterEmail.trim() || (!selectedReasons.length && !feedback.trim() && !attachment) || Boolean(attachmentError)}>{sending ? 'Sending...' : 'Send report'}</button>
        </div>
      </form>
    </ReportModal>}
  </>
}
