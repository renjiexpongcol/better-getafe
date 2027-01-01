import { useEffect, useState } from 'react'

// True once the page has loaded, is on screen, and no window covers it. Decorations
// wait for this, so they never slow the page down or play behind a window.
export function usePageReady(wanted) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!wanted || ready) return undefined
    const timer = window.setInterval(() => {
      if (document.readyState === 'complete' && document.visibilityState === 'visible' && !document.querySelector('dialog[open]')) setReady(true)
    }, 500)
    return () => window.clearInterval(timer)
  }, [wanted, ready])
  return ready
}
