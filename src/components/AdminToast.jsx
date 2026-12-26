import { useEffect, useRef } from 'react'
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'
import './AdminToast.css'

const ICONS = { success: CheckCircle2, error: AlertCircle, info: Info }
const POSITIONS = ['top-right', 'top-center', 'bottom-right', 'bottom-center']
// Problems need longer to read than confirmations.
const MINIMUM_ERROR_SECONDS = 12

// Shared Admin pop-up message. `notice` is { text, title?, tone?, id? }; a new
// id restarts the timer even when the text is the same as before.
export default function AdminToast({ notice, position, duration = 5, onDismiss }) {
  const timer = useRef(null)
  const dismiss = useRef(onDismiss)
  dismiss.current = onDismiss
  const tone = ICONS[notice?.tone] ? notice.tone : 'success'
  const seconds = Number(duration) > 0 ? Math.max(Number(duration), tone === 'error' ? MINIMUM_ERROR_SECONDS : 0) : 0
  const stop = () => clearTimeout(timer.current)
  const start = () => {
    stop()
    if (seconds) timer.current = setTimeout(() => dismiss.current(), seconds * 1000)
  }
  useEffect(() => {
    if (!notice?.text) return undefined
    start()
    return stop
  }, [notice?.id, notice?.text, seconds])

  const Icon = ICONS[tone]
  // The region stays in the page so screen readers announce what appears in it.
  return <div className={`admin-toast-region is-${POSITIONS.includes(position) ? position : 'top-right'}`} role="status">
    {notice?.text && <div key={notice.id} className={`admin-toast is-${tone}`} role={tone === 'error' ? 'alert' : undefined}
      onMouseEnter={stop} onMouseLeave={start} onFocus={stop} onBlur={start}>
      <Icon className="admin-toast-icon" size={20} aria-hidden="true"/>
      <div className="admin-toast-copy">{notice.title && <strong>{notice.title}</strong>}<span>{notice.text}</span></div>
      <button type="button" aria-label="Dismiss notification" onClick={onDismiss} data-icon-button="ghost"><X size={16} aria-hidden="true"/></button>
    </div>}
  </div>
}
