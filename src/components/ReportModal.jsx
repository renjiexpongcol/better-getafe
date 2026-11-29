import { useEffect, useRef } from 'react'
import { CheckCircle2 } from 'lucide-react'
import ModalDialog from './ModalDialog'
import './ReportModal.css'

export default function ReportModal({
  state = 'idle',
  referenceNumber,
  onClose,
  labelledBy,
  backdropClass,
  themeClass,
  returnFocusRef,
  children,
  successTitle = 'Report submitted successfully',
  successMessage = 'Thank you for bringing this to our attention. Your report has been received and will be reviewed by the appropriate team.',
  successNote = 'Your feedback helps us improve Better Getafe and provide better digital services to our community.',
}) {
  const headingRef = useRef(null)
  const busy = state === 'submitting'
  const success = state === 'success'
  const titleId = labelledBy || 'report-modal-title'

  useEffect(() => {
    if (success) headingRef.current?.focus({ preventScroll: true })
  }, [success])

  return (
    <ModalDialog
      labelledBy={titleId}
      backdropClass={backdropClass || 'report-modal-backdrop'}
      themeClass={themeClass}
      busy={busy}
      onClose={onClose}
      returnFocusRef={returnFocusRef}
    >
      {success ? (
        <section className="report-confirmation" aria-live="polite">
          <CheckCircle2 className="report-confirmation-icon" size={34} aria-hidden="true" />
          <h2 id={titleId} ref={headingRef} tabIndex={-1}>{successTitle}</h2>
          <p>{successMessage}</p>
          {referenceNumber && <div className="report-confirmation-reference"><span>Report reference number</span><strong>{referenceNumber}</strong></div>}
          {successNote && <p className="report-confirmation-note">{successNote}</p>}
          <button type="button" className="citizen-primary" onClick={onClose}>Done</button>
        </section>
      ) : children}
    </ModalDialog>
  )
}
