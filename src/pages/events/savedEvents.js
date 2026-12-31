import { useCallback, useState } from 'react'

const KEY = 'getafe-saved-events'

function readSaved() {
  try {
    const value = JSON.parse(window.localStorage.getItem(KEY) || '[]')
    return Array.isArray(value) ? value.filter(slug => typeof slug === 'string') : []
  } catch { return [] }
}

// Saved events stay in this browser only; nothing is sent to the server.
export function useSavedEvents() {
  const [saved, setSaved] = useState(readSaved)
  const toggle = useCallback(slug => {
    // Read again, so a save made in another tab is kept.
    const current = readSaved()
    const next = current.includes(slug) ? current.filter(value => value !== slug) : [...current, slug]
    try { window.localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* saved until the page closes */ }
    setSaved(next)
  }, [])
  return [saved, toggle]
}
