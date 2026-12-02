import { useCallback, useRef, useState } from 'react'
import ConfirmationDialog from './ConfirmationDialog'

export default function useConfirmationDialog({ busy = false } = {}) {
  const [request, setRequest] = useState(null)
  const resolveRef = useRef(null)
  const confirm = useCallback(options => new Promise(resolve => {
    resolveRef.current?.(false)
    resolveRef.current = resolve
    setRequest(options)
  }), [])
  const settle = useCallback(result => {
    const resolve = resolveRef.current
    resolveRef.current = null
    setRequest(null)
    resolve?.(result)
  }, [])
  const dialog = request && <ConfirmationDialog
    title={request.title}
    description={request.description}
    details={request.details}
    busy={busy}
    confirmLabel={request.confirmLabel || 'Confirm'}
    tone={request.tone || 'danger'}
    onClose={() => settle(false)}
    onConfirm={async () => {
      await request.onConfirm?.()
      settle(true)
    }}
  />
  return { confirm, confirmationDialog: dialog }
}
