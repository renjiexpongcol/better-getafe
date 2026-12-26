import { useEffect, useState } from 'react'
import { AlertTriangle, ArrowRight, ArrowUpRight, Phone, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { routeRequest } from '../services/routeRequests.js'
import './EmergencyPublicBanner.css'

const DISMISSED_KEY = 'getafe:emergency-banner-dismissed'
const REFRESH_INTERVAL = 2 * 60 * 1000
const MIN_GAP = 30 * 1000
// A changed message is a new notice, so it is shown again.
const bannerKey = item => JSON.stringify([item.id, item.title, item.message, item.severity])
const readDismissed = () => {
  try { return window.sessionStorage.getItem(DISMISSED_KEY) || '' } catch { return '' }
}

export default function EmergencyPublicBanner() {
  const [item, setItem] = useState(null)
  const [dismissedKey, setDismissedKey] = useState(readDismissed)

  // An emergency can start or end while the page is already open.
  useEffect(() => {
    let active = true
    let lastLoad = 0
    const load = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastLoad < MIN_GAP) return
      lastLoad = Date.now()
      routeRequest('/api/public/emergency-banner', { scope: 'public' })
        .then(data => { if (active) setItem(data.item?.homepage_visible ? data.item : null) })
        .catch(() => {})
    }
    load()
    const timer = window.setInterval(load, REFRESH_INTERVAL)
    document.addEventListener('visibilitychange', load)
    return () => { active = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', load) }
  }, [])

  const dismissible = Boolean(item?.dismissible)
  if (!item || (dismissible && dismissedKey === bannerKey(item))) return null

  const dismiss = () => {
    const key = bannerKey(item)
    try { window.sessionStorage.setItem(DISMISSED_KEY, key) } catch { /* Storage is optional. */ }
    setDismissedKey(key)
  }
  const destination = String(item.action_destination || '')
  const call = [item.contact_tel, destination].find(value => String(value || '').startsWith('tel:'))

  return <aside className={`emergency-site-banner emergency-site-banner--${item.severity}`} aria-label="Emergency assistance notice">
    <div className="container emergency-site-banner-inner">
      <AlertTriangle size={20} aria-hidden="true" />
      <div className="emergency-site-banner-copy" role={item.severity === 'critical' ? 'alert' : undefined}><strong>{item.title}</strong><p>{item.message}</p>{item.agency_name && <small>{item.agency_name}</small>}</div>
      <div className="emergency-site-banner-actions">
        {item.contact_value && call && <a href={call}><Phone size={16} aria-hidden="true" />{item.contact_value}</a>}
        {destination && item.action_label && !destination.startsWith('tel:') && (destination.startsWith('/')
          ? <Link to={destination}>{item.action_label}<ArrowRight size={15} aria-hidden="true" /></Link>
          : <a href={destination}>{item.action_label}<ArrowUpRight size={15} aria-hidden="true" /></a>)}
      </div>
      {dismissible && <button type="button" className="emergency-banner-dismiss" aria-label="Dismiss emergency notice" onClick={dismiss}><X size={18} aria-hidden="true" /></button>}
    </div>
  </aside>
}
