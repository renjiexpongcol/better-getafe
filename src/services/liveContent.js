// Tells open pages that new public content was published, so they can refresh in place.
import { useEffect, useState } from 'react'
import { publicApi } from './apiClient'

const CHECK_INTERVAL = 3 * 60 * 1000
const MIN_GAP = 60 * 1000
const listeners = new Set()
let revision = 0

export function useLiveRevision() {
  const [value, setValue] = useState(revision)
  useEffect(() => { listeners.add(setValue); setValue(revision); return () => { listeners.delete(setValue) } }, [])
  return value
}

const signature = data => JSON.stringify([data?.total, (data?.items || []).map(item => [item.id, item.title, item.published_at, item.is_important, item.event_start_at, item.event_end_at])])

// Checks only while the page is being looked at. Returns a function that stops it.
export function watchLiveContent(onNew) {
  let stopped = false
  let checking = false
  let baseline = null
  let knownIds = new Set()
  let lastCheck = 0
  const check = async () => {
    if (stopped || checking || document.visibilityState !== 'visible' || Date.now() - lastCheck < MIN_GAP) return
    checking = true
    lastCheck = Date.now()
    try {
      const data = await publicApi('/news?limit=3&public=true', { force: true, persist: false })
      if (stopped) return
      const next = signature(data)
      const items = data.items || []
      if (baseline !== null && next !== baseline) {
        revision += 1
        listeners.forEach(listener => listener(revision))
        const added = items.find(item => !knownIds.has(item.id))
        // Removing a story can bring an older one into the list; only announce recent ones.
        if (added && Date.now() - Date.parse(added.published_at) < 24 * 60 * 60 * 1000) onNew(added)
      }
      baseline = next
      knownIds = new Set([...knownIds, ...items.map(item => item.id)])
    } catch { /* The next check tries again. */ } finally { checking = false }
  }
  check()
  const timer = window.setInterval(check, CHECK_INTERVAL)
  document.addEventListener('visibilitychange', check)
  return () => { stopped = true; window.clearInterval(timer); document.removeEventListener('visibilitychange', check) }
}
