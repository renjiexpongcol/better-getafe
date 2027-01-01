import { lazy, useEffect, useRef, useState } from 'react'
import { useMotionAllowed } from '../../hooks/useMotion'
import { usePageReady } from '../../hooks/usePageReady'
import { useSeasonalCampaign } from '../../hooks/useSeasonalCampaign'
import { loadOptionalFile } from '../../services/optionalFiles'
import Decoration from './Decoration'

// One entry for each `animation` name in src/data/seasonalCampaigns.js: a doodle
// drawn over the page title. If a file cannot be loaded, the plain title stays.
const doodles = {
  'new-year': lazy(() => loadOptionalFile(() => import('./NewYearTitle'))),
}

// True while the element is on screen, so nothing moves where nobody can see it.
function useOnScreen(ref) {
  const [onScreen, setOnScreen] = useState(true)
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return undefined
    const observer = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [ref])
  return onScreen
}

// The page title, drawn as a doodle while a campaign is running for the placement.
// Put it directly inside the h1.
export default function SeasonalTitle({ placement, text }) {
  const source = useRef(null)
  const campaign = useSeasonalCampaign(placement)
  const Doodle = navigator.connection?.saveData ? undefined : doodles[campaign?.animation]
  const ready = usePageReady(Boolean(Doodle))
  const motion = useMotionAllowed()
  const onScreen = useOnScreen(source)
  return <>
    <span ref={source}>{text}</span>
    {Doodle && ready && <Decoration key={campaign.id}><Doodle source={source} text={text} moving={motion} paused={!onScreen} /></Decoration>}
  </>
}
