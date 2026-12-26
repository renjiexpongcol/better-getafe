import { useEffect, useMemo, useState } from 'react'
import { usePublicConfig } from '../context/PublicConfig'
import { useDestinations } from '../services/destinations'
import { homepagePhotos } from '../services/homepageLayout'
import { useMotionAllowed } from '../hooks/useMotion'
import HeroMotion, { HeroStill } from './HeroMotion'

const DEFAULT_PHOTO = '/assets/Getafe_Bohol_1.jpg'
const DEFAULT_PHOTOS = [DEFAULT_PHOTO]

function Slides({ photos, rotate }) {
  const motion = useMotionAllowed()
  const [index, setIndex] = useState(0)
  const [ready, setReady] = useState([])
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
    if (!moving) return undefined
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') setIndex(value => value + 1) }, 8000)
    return () => window.clearInterval(timer)
  }, [moving])
  const current = ready[index % (ready.length || 1)]
  return <div className="hero-photos" aria-hidden="true">{ready.map(src => <span key={src} className={src === current ? 'is-current' : ''} style={{ backgroundImage: `url(${JSON.stringify(src)})` }} />)}</div>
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
  const shoreline = settings['homepage.heroMotion'] !== false
  // The still picture does not wait for the settings, so it can show with the first words.
  if (!settings.ready) return shoreline ? <HeroStill /> : null
  if (shoreline) return <HeroMotion />
  if (photos.length) return <Slides photos={photos} rotate={rotate} />
  return rotate ? <DestinationSlides /> : <Slides photos={DEFAULT_PHOTOS} rotate={false} />
}
