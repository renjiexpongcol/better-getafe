import { useEffect, useState } from 'react'
import { securityFetch } from '../services/securityFetch.js'

const failedSources = new Map()
const FAILURE_COOLDOWN_MS = 30_000

// Account and profile photos are private API responses that need the
// browser-held session proof header, which a plain <img> request cannot send
// (the server answers 401). Those are fetched through the signed transport
// and shown from a blob URL; public and blob/data URLs load directly.
const isPrivateApiImage = source => /^\/api\//.test(source)

function usePrivateImage(source) {
  const [resolved, setResolved] = useState({ source: '', url: '', failed: false })
  useEffect(() => {
    if (!isPrivateApiImage(source) || (failedSources.get(source) || 0) > Date.now()) return undefined
    let active = true
    let objectUrl = ''
    securityFetch(source, { credentials: 'include' })
      .then(async response => {
        if (!response.ok) throw new Error('Avatar could not be loaded.')
        objectUrl = URL.createObjectURL(await response.blob())
        if (active) setResolved({ source, url: objectUrl, failed: false })
        else URL.revokeObjectURL(objectUrl)
      })
      .catch(() => { if (active) setResolved({ source, url: '', failed: true }) })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [source])
  if (!isPrivateApiImage(source)) return { url: source, failed: false }
  return resolved.source === source ? resolved : { url: '', failed: false }
}

export default function StableAvatar({ src, initials, alt = '', className = '', imageClassName = '', onFailure }) {
  const [failedSource, setFailedSource] = useState('')
  const source = typeof src === 'string' ? src : ''
  const image = usePrivateImage(source)
  const markFailed = () => { failedSources.set(source, Date.now() + FAILURE_COOLDOWN_MS); setFailedSource(source); onFailure?.() }
  const failed = Boolean(source && (image.failed || failedSource === source || (failedSources.get(source) || 0) > Date.now()))

  useEffect(() => {
    setFailedSource(current => current === source ? current : '')
  }, [source])

  useEffect(() => {
    if (image.failed && source) { failedSources.set(source, Date.now() + FAILURE_COOLDOWN_MS); onFailure?.() }
    // Report a failure once per failed source; onFailure is a callback prop.
  }, [image.failed, source])

  if (!source || failed || !image.url) return <span className={className} aria-label={alt || undefined}>{initials}</span>
  return <img className={imageClassName || className} src={image.url} alt={alt} width="48" height="48" decoding="async" onError={markFailed} />
}
