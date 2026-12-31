import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Keyboard, LogOut, Rows3, UserRoundCog } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import ModalDialog from './ModalDialog'
import ModalFrame from './ModalFrame'
import './AccountMenu.css'

const COMPACT_LISTS_KEY = 'getafe-compact-lists'
const defaultLabels = {
  manage: 'Manage account', compactLists: 'Compact lists', on: 'On', off: 'Off', shortcuts: 'Keyboard shortcuts',
  signOut: 'Sign out', signingOut: 'Signing out…', shortcutsHelp: 'Use these keys anywhere in the portal.',
  searchKey: 'Go to search', shortcutsKey: 'Open this list', arrowKeys: 'Move through the account menu', escapeKey: 'Close a menu or window',
}

function readCompactLists() {
  try { return window.localStorage.getItem(COMPACT_LISTS_KEY) === 'true' } catch { return false }
}

// The account menu of every signed-in portal. `children` is the content of the
// button. `manage` and `back` are optional: { to } for a link or { onClick }.
export default function AccountMenu({ name, detail, label, manage, back, onSignOut, onOpen, searchId, labels, buttonRef, buttonClassName = 'citizen-profile-button', children }) {
  const text = { ...defaultLabels, ...labels }
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [compact, setCompact] = useState(readCompactLists)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const rootRef = useRef(null), panelRef = useRef(null), ownButtonRef = useRef(null)
  const triggerRef = buttonRef || ownButtonRef
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'

  useEffect(() => { setOpen(false) }, [location.pathname, location.search])
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute('data-compact-lists', compact)
    return () => document.documentElement.removeAttribute('data-compact-lists')
  }, [compact])
  useEffect(() => {
    if (!open) return undefined
    const outside = event => { if (!rootRef.current?.contains(event.target)) setOpen(false) }
    const escape = event => { if (event.key === 'Escape') { setOpen(false); triggerRef.current?.focus() } }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [open, triggerRef])
  useEffect(() => {
    const shortcut = event => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || document.querySelector('dialog[open]')) return
      if (event.key === '/') {
        event.preventDefault()
        setOpen(false)
        setShortcutsOpen(true)
      } else if (event.key.toLowerCase() === 'k' && searchId && !event.target.isContentEditable) {
        const search = document.getElementById(searchId)
        if (!search?.getClientRects().length) return
        event.preventDefault()
        search.focus()
      }
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [searchId])

  const show = () => { setError(''); setOpen(true); onOpen?.() }
  const toggleCompact = () => {
    const next = !compact
    setCompact(next)
    try { window.localStorage.setItem(COMPACT_LISTS_KEY, String(next)) } catch { /* The choice still applies to this page. */ }
  }
  const signOut = async () => {
    setPending(true)
    setError('')
    const result = await onSignOut()
    if (!result?.ok) setError(result?.error || 'Sign out could not be completed. Try again.')
    setPending(false)
  }
  const moveFocus = event => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    if (!open) {
      show()
      window.requestAnimationFrame(() => panelRef.current?.querySelector('a,button')?.focus())
      return
    }
    const items = [...panelRef.current.querySelectorAll('a,button:not(:disabled)')].filter(item => item.getClientRects().length)
    const index = items.indexOf(document.activeElement)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : event.key === 'ArrowUp' ? (Math.max(index, 0) - 1 + items.length) % items.length : (index + 1) % items.length
    items[next]?.focus()
  }
  const item = (action, Icon, content, className) => action.to
    ? <Link className={className} to={action.to} onClick={() => setOpen(false)}><Icon size={18} aria-hidden="true"/>{content}</Link>
    : <button type="button" className={className} onClick={() => { setOpen(false); action.onClick() }}><Icon size={18} aria-hidden="true"/>{content}</button>
  const keys = [
    ...(searchId ? [[[modifier, 'K'], text.searchKey]] : []),
    [[modifier, '/'], text.shortcutsKey],
    [['↑', '↓'], text.arrowKeys],
    [['Esc'], text.escapeKey],
  ]

  return <div className="account-menu" ref={rootRef} onKeyDown={moveFocus} onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}>
    <button type="button" ref={triggerRef} className={buttonClassName} data-icon-button="ghost" aria-label={label || 'Open account menu'} aria-expanded={open} onClick={() => open ? setOpen(false) : show()}>{children}</button>
    {open && <div className="account-menu-panel" ref={panelRef}>
      <div className="account-menu-identity"><strong>{name}</strong>{detail && <span>{detail}</span>}</div>
      {(manage || back) && <div className="account-menu-group">
        {back && item(back, ArrowLeft, back.label, 'account-menu-back')}
        {manage && item(manage, UserRoundCog, text.manage)}
      </div>}
      <div className="account-menu-group">
        <button type="button" aria-pressed={compact} onClick={toggleCompact}><Rows3 size={18} aria-hidden="true"/>{text.compactLists}<span className="account-menu-state" aria-hidden="true">{compact ? text.on : text.off}</span></button>
        {item({ onClick: () => setShortcutsOpen(true) }, Keyboard, text.shortcuts)}
      </div>
      <div className="account-menu-group">
        <button type="button" disabled={pending} onClick={signOut}><LogOut size={18} aria-hidden="true"/>{pending ? text.signingOut : text.signOut}</button>
        {error && <p role="alert">{error}</p>}
      </div>
    </div>}
    {shortcutsOpen && <ModalDialog size="small" labelledBy="keyboard-shortcuts-title" returnFocusRef={triggerRef} onClose={() => setShortcutsOpen(false)}>
      <ModalFrame className="account-shortcuts" header={<div><h2 id="keyboard-shortcuts-title">{text.shortcuts}</h2><p>{text.shortcutsHelp}</p></div>}>
        <dl>{keys.map(([combination, description]) => <div key={description}><dt>{description}</dt><dd>{combination.map(key => <kbd key={key}>{key}</kbd>)}</dd></div>)}</dl>
      </ModalFrame>
    </ModalDialog>}
  </div>
}
