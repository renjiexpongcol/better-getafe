import { useEffect, useState } from 'react'
import { Analytics } from '@vercel/analytics/react'
import { countedVisit, mayCount, PREFERENCES_CHANGED } from '../services/visitorStatistics'

// Vercel Web Analytics counts the visits. It waits until the page has loaded
// and is not downloaded at all for someone who turned visitor statistics off.
export default function VisitorStatistics() {
  const [active, setActive] = useState(false)
  useEffect(() => {
    if (!import.meta.env.PROD) return undefined
    const start = () => { if (document.readyState === 'complete' && mayCount()) setActive(true) }
    start()
    window.addEventListener('load', start)
    window.addEventListener(PREFERENCES_CHANGED, start)
    return () => {
      window.removeEventListener('load', start)
      window.removeEventListener(PREFERENCES_CHANGED, start)
    }
  }, [])
  return active ? <Analytics beforeSend={countedVisit} /> : null
}
