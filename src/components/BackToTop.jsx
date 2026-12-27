import { skipToMainContent as focusMainContent } from '../services/focusManagement'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Accessibility, ArrowUp, Eye, FileText, X, ZoomIn, ZoomOut, Contrast, Lightbulb, Link as LinkIcon, Type, RotateCcw } from 'lucide-react'

const preferenceDefaults = { textScale: 1, highContrast: false, grayscale: false, negativeContrast: false, lightBackground: false, linksUnderlined: false, readableFont: false }

function scrollPageToTop() {
  const scrollingElement = document.scrollingElement || document.documentElement
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  scrollingElement.scrollTo({ top: 0, left: 0, behavior: reducedMotion ? 'instant' : 'smooth' })
}

// The three colour modes each repaint the whole page, so only one can be on.
// The script in index.html applies the same rules before the page is drawn.
function loadAccessibilityPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem('getafe-accessibility-preferences') || '{}')
    const scale = Number(saved?.textScale)
    const highContrast = localStorage.getItem('getafe-high-contrast') === 'true'
    const negativeContrast = !highContrast && saved?.negativeContrast === true
    return {
      textScale: scale > 0 && Number.isFinite(scale) ? Math.min(1.5, Math.max(0.8, Math.round(scale * 10) / 10)) : 1,
      highContrast,
      grayscale: saved?.grayscale === true,
      negativeContrast,
      lightBackground: !highContrast && !negativeContrast && saved?.lightBackground === true,
      linksUnderlined: saved?.linksUnderlined === true,
      readableFont: saved?.readableFont === true,
    }
  } catch { return preferenceDefaults }
}

// Global "Back to top" floating button shown on every page once the user
// scrolls down far enough. Smoothly scrolls back to the top on click.
// Preferences are applied on every page this renders on, including sign-in
// pages, so only the accessibility control is switched off there.
export default function BackToTop({ showAccessibilityTools = true }) {
  const [visible, setVisible] = useState(false)
  const [collapsed, setCollapsed] = useState(true)
  const triggerRef = useRef(null)
  const panelRef = useRef(null)
  const [preferences, setPreferences] = useState(loadAccessibilityPreferences)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 400)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    const root = document.documentElement
    const { highContrast, ...others } = preferences
    root.classList.toggle('high-contrast', highContrast)
    if (highContrast) root.setAttribute('data-high-contrast', 'true')
    else root.removeAttribute('data-high-contrast')
    root.style.setProperty('--accessibility-text-scale', String(preferences.textScale))
    root.classList.toggle('accessibility-large-text', preferences.textScale >= 1.2)
    for (const [key, className] of Object.entries({ grayscale: 'accessibility-grayscale', negativeContrast: 'accessibility-negative-contrast', lightBackground: 'accessibility-light-background', linksUnderlined: 'accessibility-links-underlined', readableFont: 'accessibility-readable-font' })) {
      root.classList.toggle(className, Boolean(preferences[key]))
    }
    try {
      localStorage.setItem('getafe-high-contrast', String(highContrast))
      localStorage.setItem('getafe-accessibility-preferences', JSON.stringify(others))
    } catch { /* storage may be unavailable */ }
  }, [preferences])

  // Follow changes made in another tab, so an older tab cannot undo them. One
  // change writes both keys; waiting a moment reads them together.
  useEffect(() => {
    let timer
    const onStorage = event => {
      if (event.key !== null && !['getafe-high-contrast', 'getafe-accessibility-preferences'].includes(event.key)) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setPreferences(loadAccessibilityPreferences()), 50)
    }
    window.addEventListener('storage', onStorage)
    return () => { window.clearTimeout(timer); window.removeEventListener('storage', onStorage) }
  }, [])

  const changePreferences = change => {
    setNotice('')
    setPreferences(current => ({ ...current, ...change(current) }))
  }
  const togglePreference = key => changePreferences(current => ({ [key]: !current[key] }))
  const toggleColourMode = key => changePreferences(current => ({ highContrast: false, negativeContrast: false, lightBackground: false, [key]: !current[key] }))
  const changeTextSize = step => changePreferences(current => ({ textScale: Math.min(1.5, Math.max(0.8, +(current.textScale + step).toFixed(1))) }))
  const resetAccessibility = () => {
    setPreferences(preferenceDefaults)
    setNotice('Accessibility settings reset')
  }
  const largestText = preferences.textScale >= 1.5
  const smallestText = preferences.textScale <= 0.8

  const closeAccessibilityMenu = (restoreFocus = true) => {
    setCollapsed(true)
    if (restoreFocus) {
      window.requestAnimationFrame(() => triggerRef.current?.focus())
    }
  }

  useEffect(() => {
    if (collapsed) return undefined
    const frame = window.requestAnimationFrame(() => {
      panelRef.current?.focus({ preventScroll: true })
    })
    const onKeyDown = event => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeAccessibilityMenu()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    function onPointerDown(event) {
      if (!event.target.closest?.('.accessibility-control')) closeAccessibilityMenu(false)
    }
    return () => {
      window.cancelAnimationFrame(frame)
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [collapsed])

  // Tabbing past the options would leave the panel covering the page.
  const closeWhenFocusLeaves = event => {
    if (!collapsed && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) closeAccessibilityMenu(false)
  }

  const skipToMainContent = () => {
    setCollapsed(true)
    focusMainContent()
  }

  return <div className={`floating-accessibility-tools${collapsed ? ' is-collapsed' : ''}${visible ? '' : ' is-at-top'}`} role="group" aria-label="Page accessibility tools">
    <span className={`back-to-top-slot${visible ? ' is-visible' : ''}`} aria-hidden={!visible}>
      <button type="button" className={`floating-action-button back-to-top${visible ? ' is-visible' : ''}`} tabIndex={visible ? 0 : -1} aria-label="Back to top" title="Back to top" onClick={scrollPageToTop}><ArrowUp size={21} aria-hidden="true" /></button>
    </span>
    {showAccessibilityTools && <div className="accessibility-control" onBlur={closeWhenFocusLeaves}>
      {!collapsed && <div ref={panelRef} id="accessibility-options" className="accessibility-options" role="group" aria-label="Accessibility options" tabIndex={-1}>
        <div className="accessibility-options-header">
          <div className="accessibility-options-heading">Accessibility Tools</div>
          <button type="button" className="accessibility-options-close" aria-label="Close accessibility panel" title="Close" data-icon-button="ghost" onClick={() => closeAccessibilityMenu()}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="accessibility-options-list">
          <p className="accessibility-text-size" role="status">Text size: {Math.round(preferences.textScale * 100)}%</p>
          <button type="button" className="accessibility-option" aria-label={`Increase text size${largestText ? ', maximum reached' : ''}`} title="Increase text size" aria-disabled={largestText} onClick={() => changeTextSize(0.1)}>
            <span className="accessibility-option-icon" aria-hidden="true"><ZoomIn size={17} /></span><span className="accessibility-option-label">Increase Text</span>
          </button>
          <button type="button" className="accessibility-option" aria-label={`Decrease text size${smallestText ? ', minimum reached' : ''}`} title="Decrease text size" aria-disabled={smallestText} onClick={() => changeTextSize(-0.1)}>
            <span className="accessibility-option-icon" aria-hidden="true"><ZoomOut size={17} /></span><span className="accessibility-option-label">Decrease Text</span>
          </button>
          <button type="button" className="accessibility-option" aria-pressed={preferences.grayscale} onClick={() => togglePreference('grayscale')}>
            <span className="accessibility-option-icon" aria-hidden="true"><span className="accessibility-grayscale-icon">▥</span></span><span className="accessibility-option-label">Grayscale</span>
          </button>
          <button type="button" className="accessibility-option" aria-pressed={preferences.highContrast} onClick={() => toggleColourMode('highContrast')}>
            <span className="accessibility-option-icon" aria-hidden="true"><Contrast size={17} /></span><span className="accessibility-option-label">High Contrast</span>
          </button>
          <button type="button" className="accessibility-option" aria-pressed={preferences.negativeContrast} onClick={() => toggleColourMode('negativeContrast')}>
            <span className="accessibility-option-icon" aria-hidden="true"><Eye size={17} /></span><span className="accessibility-option-label">Negative Contrast</span>
          </button>
          <button type="button" className="accessibility-option" aria-pressed={preferences.lightBackground} onClick={() => toggleColourMode('lightBackground')}>
            <span className="accessibility-option-icon" aria-hidden="true"><Lightbulb size={17} /></span><span className="accessibility-option-label">Light Background</span>
          </button>
          <button type="button" className="accessibility-option" aria-pressed={preferences.linksUnderlined} onClick={() => togglePreference('linksUnderlined')}>
            <span className="accessibility-option-icon" aria-hidden="true"><LinkIcon size={17} /></span><span className="accessibility-option-label">Links Underline</span>
          </button>
          <button type="button" className="accessibility-option" aria-pressed={preferences.readableFont} onClick={() => togglePreference('readableFont')}>
            <span className="accessibility-option-icon" aria-hidden="true"><Type size={17} /></span><span className="accessibility-option-label">Readable Font</span>
          </button>
          <button type="button" className="accessibility-option" onClick={resetAccessibility}>
            <span className="accessibility-option-icon" aria-hidden="true"><RotateCcw size={17} /></span><span className="accessibility-option-label">Reset</span>
          </button>
          <div className="accessibility-menu-divider" />
          <button type="button" className="accessibility-option" aria-label="Skip to main content" title="Skip to main content" onClick={skipToMainContent}>
            <span className="accessibility-option-icon" aria-hidden="true"><FileText size={19} /></span>
            <span className="accessibility-option-label">Skip to content</span>
          </button>
          <Link className="accessibility-option" to="/accessibility#accessibility" aria-label="Accessibility page" title="Accessibility page" onClick={() => setCollapsed(true)}>
            <span className="accessibility-option-icon" aria-hidden="true"><Accessibility size={19} /></span>
            <span className="accessibility-option-label">Accessibility page</span>
          </Link>
        </div>
        <span className="sr-only" role="status">{notice}</span>
      </div>}
      <button ref={triggerRef} type="button" className="floating-action-button accessibility-trigger" aria-label="Accessibility options" aria-expanded={!collapsed} aria-controls={collapsed ? undefined : 'accessibility-options'} title={collapsed ? 'Show accessibility options' : 'Close accessibility options'} onClick={() => collapsed ? setCollapsed(false) : closeAccessibilityMenu()}><Accessibility size={21} aria-hidden="true" /></button>
    </div>}
  </div>
}
