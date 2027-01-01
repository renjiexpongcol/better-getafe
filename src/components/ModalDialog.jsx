import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { Button, FormActions } from '@getafe/ui'
import ModalFrame from './ModalFrame'
import './ModalDialog.css'

let openDialogs = 0
let previousOverflow = ''
const dialogStack = []
const actionGroupPattern = /actions|footer/i
const actionControlSelector = 'button,a[href],[role="button"]'

function actionLabel(button) {
  return (button.getAttribute('aria-label') || button.innerText || button.textContent || '').replace(/\s+/g, ' ').trim()
}

function actionKind(button) {
  const label = actionLabel(button)
  const className = typeof button.className === 'string' ? button.className : ''
  if (/danger|destructive|modal-delete|revoke/i.test(className) || /^(delete|remove|revoke)\b/i.test(label)) return 'destructive'
  if (/^(cancel|close|back|continue editing)\b/i.test(label)) return 'secondary'
  // Respect the component's own styling intent: a button classed as
  // secondary/ghost/outline must not be repainted as the primary action.
  if (/(^|[-_\s])(secondary|ghost|outline|subtle|tertiary)([-_\s]|$)/i.test(className)) return 'secondary'
  return 'primary'
}

function markActionGroups(dialog) {
  for (const group of dialog.querySelectorAll('[class*="actions"],[class*="footer"]')) {
    const parentClass = typeof group.parentElement?.className === 'string' ? group.parentElement.className : ''
    if (!actionGroupPattern.test(`${group.className} ${parentClass}`)) continue
    if ([...group.children].some(child => child.matches(actionControlSelector))) group.dataset.modalActionGroup = 'true'
  }
  for (const group of dialog.querySelectorAll('[data-modal-action-group]')) {
    for (const control of [...group.children].filter(child => child.matches(actionControlSelector))) {
      if (control.hasAttribute('data-modal-dismiss-icon')) continue
      if (!control.dataset.modalAction) control.dataset.modalAction = actionKind(control)
      if (actionLabel(control).toLowerCase() === 'close') control.dataset.modalRedundantClose = 'true'
    }
  }
}

function markFormChanged(event, dirtyRef) {
  const control = event.target
  if (!control?.matches?.('input,select,textarea,[contenteditable="true"]') || ['button', 'submit', 'reset', 'hidden', 'search'].includes(String(control.type || '').toLowerCase())) return
  dirtyRef.current = true
}

// Native modal dialogs provide background isolation and a focus trap, including
// when a confirmation dialog is opened above another modal.
export default function ModalDialog({ children, onClose, busy = false, dismissible = true, hideCloseButton = false, guardUnsavedChanges = true, isDirty = false, surface = true, labelledBy, describedBy, label, returnFocusRef, size, portal = true, themeClass = '', backdropClass = 'portal-action-backdrop' }) {
  const dialogRef = useRef(null)
  const closeHostRef = useRef(null)
  const current = useRef({ onClose, busy, dismissible, guardUnsavedChanges, isDirty, surface })
  const dirtyRef = useRef(false)
  const wasBusyRef = useRef(false)
  const [closeHost, setCloseHost] = useState(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  current.current = { onClose, busy, dismissible, guardUnsavedChanges, isDirty, surface }

  useEffect(() => {
    const dialog = dialogRef.current
    const trigger = returnFocusRef?.current || document.activeElement
    if (openDialogs++ === 0) {
      previousOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
      document.body.classList.add('has-open-modal')
    }
    dialog.showModal()
    dialogStack.push(dialog)
    document.addEventListener('keydown', containFocus, true)

    const markDirty = event => { if (current.current.guardUnsavedChanges) markFormChanged(event, dirtyRef) }
    const resetDirty = () => { dirtyRef.current = false }
    const guardDismissAction = event => {
      const button = event.target?.closest?.('button')
      if (!button || !dialog.contains(button)) return
      const labelText = actionLabel(button).toLowerCase()
      const dismissButton = button.classList.contains('modal-dialog-close')
        || button.hasAttribute('data-modal-dismiss-icon')
        || button.dataset.modalAction === 'secondary' && /^(cancel|close)\b/.test(labelText)
      if (!dismissButton || !(dirtyRef.current || current.current.isDirty) || !current.current.guardUnsavedChanges || !current.current.dismissible || current.current.busy) return
      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation?.()
      setConfirmDiscard(true)
    }

    dialog.addEventListener('input', markDirty, true)
    dialog.addEventListener('change', markDirty, true)
    dialog.addEventListener('reset', resetDirty, true)
    dialog.addEventListener('click', guardDismissAction, true)

    const updateModalControls = () => {
      const host = [...dialog.children].find(node => node instanceof HTMLElement && !node.classList.contains('modal-dialog-close')) || null
      if (closeHostRef.current !== host) {
        if (closeHostRef.current) {
          delete closeHostRef.current.dataset.modalCloseHost
          delete closeHostRef.current.dataset.modalSurface
        }
        closeHostRef.current = host
        if (host) {
          host.dataset.modalCloseHost = 'true'
          if (current.current.surface) host.dataset.modalSurface = 'true'
          else delete host.dataset.modalSurface
          setCloseHost(host)
        } else setCloseHost(null)
      }

      for (const button of dialog.querySelectorAll('button')) {
        if (button.classList.contains('modal-dialog-close')) continue
        const accessibleName = button.getAttribute('aria-label') || ''
        const text = (button.innerText || button.textContent || '').replace(/\s+/g, ' ').trim()
        const iconOnlyClose = /^close(?:\b|$)/i.test(accessibleName) && (!text || /^[×✕✖x]$/i.test(text))
        if (iconOnlyClose) button.dataset.modalDismissIcon = 'true'
        else delete button.dataset.modalDismissIcon
      }
      markActionGroups(dialog)

      const isBusy = dialog.getAttribute('aria-busy') === 'true'
      if (wasBusyRef.current && !isBusy && !dialog.querySelector('[role="alert"]')) dirtyRef.current = false
      wasBusyRef.current = isBusy
      dialog.dataset.modalCloseMode = current.current.dismissible ? 'managed' : 'locked'
      dialog.dataset.modalHasManagedClose = current.current.dismissible && Boolean(closeHostRef.current) ? 'true' : 'false'
      // Keep the shared close control as the sole X affordance. A text Close
      // action in a footer performs the same operation and is redundant.
      if (current.current.dismissible) {
        for (const button of dialog.querySelectorAll('button')) {
          if (button.classList.contains('modal-dialog-close')) continue
          if (button.dataset.modalDismissIcon || actionLabel(button).toLowerCase() === 'close') button.dataset.modalRedundantClose = 'true'
          else delete button.dataset.modalRedundantClose
        }
      }
    }

    updateModalControls()
    const modalObserver = new MutationObserver(updateModalControls)
    modalObserver.observe(dialog, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-label', 'aria-hidden', 'aria-busy', 'class', 'hidden', 'inert', 'style', 'data-dialog-close-action', 'data-modal-action'] })
    return () => {
      modalObserver.disconnect()
      if (closeHostRef.current) {
        delete closeHostRef.current.dataset.modalCloseHost
        delete closeHostRef.current.dataset.modalSurface
        closeHostRef.current = null
      }
      document.removeEventListener('keydown', containFocus, true)
      dialog.removeEventListener('input', markDirty, true)
      dialog.removeEventListener('change', markDirty, true)
      dialog.removeEventListener('reset', resetDirty, true)
      dialog.removeEventListener('click', guardDismissAction, true)
      dialogStack.splice(dialogStack.indexOf(dialog), 1)
      dialog.close()
      if (--openDialogs === 0) {
        document.body.style.overflow = previousOverflow
        document.body.classList.remove('has-open-modal')
      }
      window.requestAnimationFrame(() => {
        if (trigger?.isConnected) trigger.focus({ preventScroll: true })
      })
    }
  }, [])

  const close = () => {
    if (!current.current.dismissible || current.current.busy) return
    if (current.current.guardUnsavedChanges && (dirtyRef.current || current.current.isDirty)) { setConfirmDiscard(true); return }
    current.current.onClose?.()
  }
  const containFocus = event => {
    if (event.key !== 'Tab' || dialogStack.at(-1) !== dialogRef.current) return
    const controls = [...dialogRef.current.querySelectorAll('a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])')]
      .filter(node => node.getClientRects().length && !node.closest('[inert]') && node.tabIndex >= 0)
    const first = controls[0], last = controls.at(-1)
    // Disabling the focused submit control can move focus to the body. Recover
    // within the top dialog before Tab can reach browser chrome or the page.
    if (!first || !dialogRef.current.contains(document.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); if (!first) dialogRef.current.focus() }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
  }
  const discardChanges = () => {
    setConfirmDiscard(false)
    dirtyRef.current = false
    window.requestAnimationFrame(() => current.current.onClose?.())
  }
  const content = <div className={`modal-theme citizen-portal portal-v2 ${themeClass}`}><dialog ref={dialogRef} className={`modal-layer ${backdropClass}`} data-dialog-size={size} aria-labelledby={labelledBy} aria-describedby={describedBy} aria-label={!labelledBy ? label : undefined} aria-busy={busy || undefined}
    onCancel={event => {
      // A dialog opened from here, or a closed file picker, sends its own cancel.
      if (event.target !== event.currentTarget) return
      event.preventDefault(); close()
    }}
    onMouseDown={event => { if (event.target === event.currentTarget) close() }}>
    {children}
    {dismissible && !hideCloseButton && closeHost && createPortal(<button type="button" className="modal-dialog-close" aria-label="Close dialog" disabled={busy} onClick={close} data-icon-button="ghost"><X size={20} aria-hidden="true" /></button>, closeHost)}
  </dialog></div>
  return <>
    {portal ? createPortal(content, document.body) : content}
    {confirmDiscard && <ModalDialog size="small" label="Unsaved changes" backdropClass="modal-discard-backdrop" onClose={() => setConfirmDiscard(false)}>
      <ModalFrame className="modal-discard-confirmation" header={<div><h2>Discard unsaved changes?</h2><p>Your edits have not been saved.</p></div>} footer={<FormActions
        secondary={<Button variant="secondary" onClick={() => setConfirmDiscard(false)}>Continue editing</Button>}
        destructive={<Button variant="danger" onClick={discardChanges}>Discard changes</Button>}
      />}>
        <p>Continue editing to keep your changes, or discard them and close this dialog.</p>
      </ModalFrame>
    </ModalDialog>}
  </>
}
