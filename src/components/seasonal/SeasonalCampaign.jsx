import { Pause, Play } from 'lucide-react'
import { Component, lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useMotionAllowed } from '../../hooks/useMotion'
import { useSeasonalCampaign } from '../../hooks/useSeasonalCampaign'
import { loadOptionalFile } from '../../services/optionalFiles'
import './SeasonalCampaign.css'

// One entry for each `animation` name in src/data/seasonalCampaigns.js. If a file
// cannot be loaded, the greeting stays and the page carries on.
const animations = {
  'new-year': lazy(() => loadOptionalFile(() => import('./NewYearAnimation'))),
}

// The same for each `title` name: artwork drawn over the page title. The plain
// title stays if it cannot be loaded.
const titles = {
  'new-year': lazy(() => loadOptionalFile(() => import('./NewYearTitle'))),
}

class DecorationBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? null : this.props.children }
}

// Ready once the page has loaded, is on screen, and no window covers it.
function usePageReady(wanted) {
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

// Remembers the stop button until the website is reloaded.
let stoppedByVisitor = false

function CampaignDisplay({ campaign }) {
  const area = useRef(null)
  const onScreen = useOnScreen(area)
  const [stopped, setStopped] = useState(stoppedByVisitor)
  const motion = useMotionAllowed() && !navigator.connection?.saveData && document.documentElement.dataset.highContrast !== 'true'
  const Animation = animations[campaign.animation]
  const ready = usePageReady(Boolean(Animation) && motion)
  const canPlay = Boolean(Animation) && motion && ready
  const playing = canPlay && !stopped
  const toggle = () => { stoppedByVisitor = !stopped; setStopped(!stopped) }
  const label = stopped ? 'Play the celebration animation' : 'Stop the celebration animation'
  return <>
    <div ref={area} className={onScreen ? 'seasonal-campaign' : 'seasonal-campaign is-paused'}>
      {playing && <DecorationBoundary><Suspense fallback={null}><Animation /></Suspense></DecorationBoundary>}
    </div>
    {(campaign.greeting || canPlay) && <div className={`seasonal-greeting${playing ? ' is-playing' : ''}${onScreen ? '' : ' is-paused'}`}>
      {campaign.greeting && <p>{campaign.greeting}</p>}
      {canPlay && <button type="button" onClick={toggle} aria-label={label} title={label}>{stopped ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}</button>}
    </div>}
  </>
}

// The page title, drawn as artwork while a campaign with a `title` is running.
// Put it directly inside the h1.
export function SeasonalTitle({ placement, text }) {
  const source = useRef(null)
  const campaign = useSeasonalCampaign(placement)
  const Artwork = navigator.connection?.saveData ? undefined : titles[campaign?.title]
  const ready = usePageReady(Boolean(Artwork))
  return <>
    <span ref={source}>{text}</span>
    {Artwork && ready && <DecorationBoundary key={campaign.id}><Suspense fallback={null}><Artwork source={source} text={text} /></Suspense></DecorationBoundary>}
  </>
}

// Shows the campaign running now for a placement, or nothing at all.
export default function SeasonalCampaign({ placement }) {
  const campaign = useSeasonalCampaign(placement)
  return campaign ? <CampaignDisplay key={campaign.id} campaign={campaign} /> : null
}
