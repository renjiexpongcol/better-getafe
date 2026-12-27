import { createContext, useContext, useEffect, useState } from 'react'
import { cachedRequest, readCached } from '../services/requestCache'
import { requestJson } from '../services/apiTransport.js'
import { degradedPublicConfig } from '../services/homepagePresentation.js'
const cacheKey = 'public-config'
const cacheOptions = { ttl: 300000, persist: true }
const publicCacheEnabled = () => document.cookie.split(';').some(item => item.trim() === 'getafe_cache=on')
const initialConfig = () => publicCacheEnabled() ? readCached(cacheKey, cacheOptions) : undefined
// index.html asks for the settings before this code has loaded. The answer is
// used once; without one, the settings are requested as usual.
const loadConfig = async () => {
 const early = window.earlyPublicConfig
 delete window.earlyPublicConfig
 const body = await early
 return body && typeof body === 'object' ? body : requestJson('/api/public/config', { cache: 'default', timeoutMs: 3000, signal: AbortSignal.timeout(5000) })
}
const PublicConfig = createContext({ values: {}, ready: false })
export function PublicConfigProvider({ children, enabled = true }) {
 const [values, setValues] = useState(() => initialConfig() || {})
 const [ready, setReady] = useState(false)
 const [unavailable, setUnavailable] = useState(false)
 useEffect(() => {
  if (!enabled) return undefined
  let active = true
  let latestRequest = 0
  const reload = (force = false) => {
   const requestId = ++latestRequest
   // Bound the entire initial load, including retries and response parsing.
   // A stalled request must reach the recovery screen rather than block routing.
   return cachedRequest(cacheKey, loadConfig, { ...cacheOptions, persist: publicCacheEnabled(), force: force || !publicCacheEnabled(), coalesce: true })
    .then(body => {
      if (!active || requestId !== latestRequest) return
      setUnavailable(false)
      setValues(current => JSON.stringify(current) === JSON.stringify(body) ? current : body)
    })
    .catch(() => { if (active && requestId === latestRequest) { setUnavailable(true); setValues(current => degradedPublicConfig(current)) } })
    .finally(() => { if (active && requestId === latestRequest) setReady(true) })
  }
  // Public settings can change in another tab or on another application
  // instance. Read them once when this page session starts; visitors see later
  // admin changes after a full page reload.
  reload(true)
  // Configuration remains stable for this page session. A full page reload
  // picks up changes saved from the admin portal.
  return () => { active = false }
 }, [enabled])
 useEffect(() => {
  if (values['homepage.animations'] === false) document.documentElement.dataset.motion = 'off'; else delete document.documentElement.dataset.motion
  if (values['general.language']) document.documentElement.lang = values['general.language']
  if (values['general.favicon']) { let icon = document.querySelector('link[rel="icon"]'); if (!icon) { icon = document.createElement('link'); icon.rel = 'icon'; document.head.appendChild(icon) } icon.href = values['general.favicon']; document.querySelectorAll('link[rel="icon"]').forEach(link => { if (link !== icon) link.remove() }) }
 }, [values])
 return <PublicConfig.Provider value={{ ...values, ready: !enabled || ready, unavailable: enabled && unavailable }}>{children}</PublicConfig.Provider>
}
export const usePublicConfig = () => useContext(PublicConfig)
