import { useEffect, useMemo, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { usePublicConfig } from '../context/PublicConfig'
import { useDestinations } from '../services/destinations'
import { homepagePhotos } from '../services/homepageLayout'
import { useMotionAllowed } from '../hooks/useMotion'
import HeroMotion from './HeroMotion'

const DEFAULT_PHOTO = '/assets/Getafe_Bohol_1.jpg'
const DEFAULT_PHOTOS = [DEFAULT_PHOTO]

function Slides({ photos, rotate }) {
  const motion = useMotionAllowed()
  const [index, setIndex] = useState(0)
  const [ready, setReady] = useState([])
  const [paused, setPaused] = useState(false)
  // A photo joins the rotation once it has loaded, so a broken link is never shown.
  useEffect(() => {
    let active = true
    setReady([])
    const shown = rotate && motion ? photos : photos.slice(0, 1)
    shown.forEach(src => {
      const image = new Image()
      image.onload = () => { if (active) setReady(current => shown.filter(item => item === src || current.includes(item))) }
      image.src = src
    })
    return () => { active = false }
  }, [photos, rotate, motion])
  const moving = ready.length > 1 && motion
  useEffect(() => {
    if (!moving || paused) return undefined
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') setIndex(value => value + 1) }, 8000)
    return () => window.clearInterval(timer)
  }, [moving, paused])
  const current = ready[index % (ready.length || 1)]
  return <>
    <div className="hero-photos" aria-hidden="true">{ready.map(src => <span key={src} className={src === current ? 'is-current' : ''} style={{ backgroundImage: `url(${JSON.stringify(src)})` }} />)}</div>
    {moving && <button type="button" className="hero-photos-toggle" onClick={() => setPaused(value => !value)} aria-label={paused ? 'Play background photos' : 'Pause background photos'}>{paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}</button>}
  </>
}

function DestinationSlides() {
  const { data } = useDestinations('/api/discover?featured=true')
  const key = (data?.items || []).map(item => item.imageUrl).filter(Boolean).slice(0, 3).join('\n')
  const photos = useMemo(() => [DEFAULT_PHOTO, ...key.split('\n').filter(Boolean)], [key])
  return <Slides photos={photos} rotate />
}

// The page's own still picture stays underneath, so the welcome area is never blank.
export default function HeroPhotos() {
  const settings = usePublicConfig()
  const chosen = settings['homepage.heroPhotos']
  const photos = useMemo(() => homepagePhotos(chosen), [chosen])
  const rotate = settings['homepage.rotatePhotos'] !== false
  if (!settings.ready) return null
  if (settings['homepage.heroMotion'] !== false) return <HeroMotion />
  if (photos.length) return <Slides photos={photos} rotate={rotate} />
  return rotate ? <DestinationSlides /> : <Slides photos={DEFAULT_PHOTOS} rotate={false} />
}
