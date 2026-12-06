import { useEffect, useRef, useState } from 'react'
import StableAvatar from './StableAvatar'
import { securityFetch } from '../services/securityFetch.js'

// Admin avatars are private API responses. Fetch them through the signed API
// transport so the request includes the browser-held session proof; an <img>
// request cannot attach that proof header.
export default function SecureAdminAvatar({ src, onFailure, ...props }) {
  const [imageUrl, setImageUrl] = useState('')
  const failureHandler = useRef(onFailure)
  failureHandler.current = onFailure

  useEffect(() => {
    if (!src) {
      setImageUrl('')
      return undefined
    }
    let active = true
    let objectUrl = ''
    setImageUrl('')
    securityFetch(src, { credentials: 'include', cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw new Error('Avatar could not be loaded.')
        return URL.createObjectURL(await response.blob())
      })
      .then(url => {
        if (!active) URL.revokeObjectURL(url)
        else {
          objectUrl = url
          setImageUrl(url)
        }
      })
      .catch(() => { if (active) failureHandler.current?.() })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [src])

  return <StableAvatar {...props} src={imageUrl} onFailure={onFailure} />
}
