import { securityFetch as fetch } from '../services/securityFetch.js'
import { useEffect, useState } from 'react'

/**
 * Fetch annual Palay & Corn production (metric tons) for Bohol from PSA OpenSTAT.
 * Returns { data, loading, error } where data is an array of
 * { crop, year, value } records.
 */
export default function useOpenStats() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()

    async function load() {
      setLoading(true)
      setError(null)
      try {
        const response = await fetch('/api/public-data/crop-production', { signal: controller.signal, headers: { Accept: 'application/json' } })
        if (!response.ok) throw new Error('Crop production statistics are temporarily unavailable.')
        const json = await response.json()
        if (!Array.isArray(json.rows)) throw new Error('Unexpected statistics response.')
        if (cancelled) return
        setData({ rows: json.rows, source: json.source, updated: json.updated })
      } catch (e) {
        if (!cancelled && e.name !== 'AbortError') setError(e.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    load()
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [])

  return { data, loading, error }
}
