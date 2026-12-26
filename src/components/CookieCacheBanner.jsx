import { useEffect, useRef, useState } from 'react'
import { Cookie, Settings, X } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import ModalDialog from './ModalDialog'
import { COOKIE_KEY as PREFERENCES_KEY, CONSENT_VERSION, defaultPreferences, readPreferences } from '../services/cookiePreferences'
import { analyticsConsentChanged } from '../services/websiteAnalytics'

export default function CookieCacheBanner() {
  const [preferences, setPreferences] = useState(() => ({ ...defaultPreferences, ...(readPreferences() || {}) }))
  const [open, setOpen] = useState(() => !readPreferences()?.acknowledged), [customize, setCustomize] = useState(false)
  const [requested, setRequested] = useState(false)
  // Let people read the policies before they choose; the notice returns on other pages.
  const readingPolicy = /^\/legal(\/|$)/.test(useLocation().pathname)
  const saveRef = useRef(null)
  saveRef.current = next => { try { window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ essential: true, publicCache: next.publicCache === true, analytics: next.analytics === true, acknowledged: true, consentVersion: CONSENT_VERSION })); document.cookie = `getafe_cache=${next.publicCache ? 'on' : 'off'}; Max-Age=31536000; Path=/; SameSite=Lax` } catch { /* Preferences remain active for this visit if storage is unavailable. */ } setPreferences(next); analyticsConsentChanged(); setOpen(false); setRequested(false) }
  useEffect(() => {
    const reopen = () => { setPreferences({ ...defaultPreferences, ...(readPreferences() || {}) }); setCustomize(true); setRequested(true); setOpen(true) }
    window.addEventListener('open-cookie-preferences', reopen)
    return () => window.removeEventListener('open-cookie-preferences', reopen)
  }, [])
  if (!open || (readingPolicy && !requested)) return null
  const save = next => saveRef.current?.(next)
  // Closing keeps the choices already in force and drops unsaved changes.
  const close = () => save({ ...defaultPreferences, ...(readPreferences() || {}) })
  return <ModalDialog labelledBy="cookie-cache-title" onClose={close} backdropClass="cookie-cache-backdrop">
    <section className={`cookie-cache-dialog ${customize ? 'cookie-cache-customize' : 'cookie-cache-default'}`} aria-labelledby="cookie-cache-title" tabIndex="-1">
      <button type="button" className="cookie-cache-dialog-close" aria-label="Close cookie settings" onClick={close} data-icon-button="ghost"><X size={18}/></button>
      {!customize ? <>
        <span className="cookie-cache-banner-icon" aria-hidden="true"><Cookie size={20}/></span>
        <h2 id="cookie-cache-title">Cookies on this website</h2>
          <p>We use cookies that the website needs to work. We also count visits and the features people use, without identifying you. This is on unless you turn it off. You can change your choice at any time on the <Link to="/legal/cookies" target="_blank">Cookie Policy</Link> page. Our <Link to="/legal/privacy" target="_blank">Privacy Policy</Link> has more details.</p>
        <div className="cookie-cache-dialog-actions"><button type="button" className="cookie-cache-secondary" onClick={() => setCustomize(true)}><Settings size={15}/> Customize choices</button><button type="button" className="cookie-cache-primary" onClick={() => save(preferences)}>Continue</button></div>
      </> : <>
        <h2 id="cookie-cache-title">Choose your preferences</h2>
        <p>Turn optional items on or off, then save. Read our <Link to="/legal/cookies" target="_blank">Cookie Policy</Link> and <Link to="/legal/privacy" target="_blank">Privacy Policy</Link> for details.</p>
        <div className="cookie-cache-options">
          <PreferenceToggle title="Needed for the website" description="Keeps you signed in and remembers your settings. Always on." checked disabled/>
          <PreferenceToggle title="Faster loading" description="Lets your browser keep public files from this website so that pages open faster." checked={preferences.publicCache} onChange={value => setPreferences(current => ({ ...current, publicCache: value }))}/>
          <PreferenceToggle title="Visitor statistics" description="Counts visits to pages and use of services, search results and downloads. It does not identify you." checked={preferences.analytics} onChange={value => setPreferences(current => ({ ...current, analytics: value }))}/>
        </div>
        <div className="cookie-cache-dialog-actions"><button type="button" className="cookie-cache-secondary" onClick={() => setCustomize(false)}>Back</button><button type="button" className="cookie-cache-primary" onClick={() => save(preferences)}>Save choices</button></div>
      </>}
    </section>
  </ModalDialog>
}

function PreferenceToggle({ title, description, checked, disabled, onChange }) { return <label className={`cookie-cache-option${disabled ? ' required' : ''}`}><span><strong>{title}</strong><small>{description}</small></span><input type="checkbox" aria-label={title} checked={checked} disabled={disabled} onChange={event => onChange?.(event.target.checked)}/></label> }
