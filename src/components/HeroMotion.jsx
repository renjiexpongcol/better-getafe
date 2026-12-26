import { useEffect, useRef, useState } from 'react'
import { useMotionAllowed } from '../hooks/useMotion'

const FILES = {
  wide: '/assets/hero/getafe-shoreline-wide-v1.mp4',
  tall: '/assets/hero/getafe-shoreline-tall-v1.mp4',
}
const PHONE = '(max-width: 760px)'

// The video is added once the page has finished loading, over the still picture.
function LoopingVideo() {
  const video = useRef(null)
  const [size, setSize] = useState('')
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    const media = window.matchMedia(PHONE)
    const choose = () => { setPlaying(false); setSize(media.matches ? 'tall' : 'wide') }
    let timer
    const start = () => { timer = window.setTimeout(choose, 400); media.addEventListener('change', choose) }
    if (document.readyState === 'complete') start()
    else window.addEventListener('load', start, { once: true })
    return () => { window.clearTimeout(timer); window.removeEventListener('load', start); media.removeEventListener('change', choose) }
  }, [])

  // Plays only while the welcome area is on screen.
  useEffect(() => {
    const element = video.current
    if (!element) return undefined
    const play = () => { element.play().catch(() => {}) }
    if (typeof IntersectionObserver === 'undefined') { play(); return undefined }
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) play(); else element.pause() })
    observer.observe(element)
    return () => observer.disconnect()
  }, [size])

  if (!size) return null
  return <div className="hero-motion" aria-hidden="true">
    <video key={size} className={playing ? 'is-playing' : ''} ref={video} src={FILES[size]} muted loop playsInline disablePictureInPicture disableRemotePlayback preload="auto" tabIndex={-1} onPlaying={() => setPlaying(true)} onError={() => setPlaying(false)} />
  </div>
}

export function HeroStill() {
  return <div className="hero-motion hero-motion-still" aria-hidden="true" />
}

// Everyone sees the shoreline. It only moves for visitors who allow motion and have data to spare.
export default function HeroMotion() {
  const motion = useMotionAllowed()
  const highContrast = document.documentElement.dataset.highContrast === 'true'
  return <>
    <HeroStill />
    {motion && !highContrast && !navigator.connection?.saveData && <LoopingVideo />}
  </>
}
