import { useEffect, useState } from 'react'
import { Button, FormActions } from '@getafe/ui'
import ModalDialog from './ModalDialog'
import ModalFrame from './ModalFrame'

export default function ConfirmationDialog({ open = true, title, description, details = [], confirmLabel = 'Confirm', cancelLabel = 'Cancel', onConfirm, onClose, busy: externalBusy = false, themeClass = '', backdropClass = 'portal-action-backdrop', tone = 'danger' }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (open) { setBusy(false); setError('') }
  }, [open, title])

  if (!open) return null
  const saving = busy || externalBusy
  const confirm = async () => {
    if (saving) return
    setBusy(true)
    setError('')
    try {
      const result = await onConfirm?.()
      if (!result?.keepOpen) onClose?.()
    } catch (failure) {
      setError(failure?.message || 'The action could not be completed. Review the information and try again.')
    } finally {
      setBusy(false)
    }
  }
  return <ModalDialog size="small" themeClass={themeClass} backdropClass={backdropClass} labelledBy="confirmation-dialog-title" describedBy="confirmation-dialog-description" busy={saving} onClose={onClose}>
    <ModalFrame className="shared-confirmation-dialog" header={<div><h2 id="confirmation-dialog-title">{title}</h2><p id="confirmation-dialog-description">{description}</p></div>} footer={<FormActions
      secondary={<Button variant="secondary" disabled={saving} onClick={onClose}>{cancelLabel}</Button>}
      {...(tone === 'danger'
        ? { destructive: <Button variant="danger" busy={saving} loadingLabel="Working…" onClick={confirm}>{confirmLabel}</Button> }
        : { primary: <Button variant="primary" busy={saving} loadingLabel="Working…" onClick={confirm}>{confirmLabel}</Button> })}
    />}>
      {details.length > 0 && <ul className="shared-confirmation-details">{details.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>}
      {error && <p className="shared-confirmation-error" role="alert">{error}</p>}
    </ModalFrame>
  </ModalDialog>
}
