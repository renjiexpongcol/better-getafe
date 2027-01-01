import { Component, lazy, Suspense, useEffect, useState } from 'react'
import { useMotionAllowed } from '../../hooks/useMotion'
import { useSeasonalCampaign } from '../../hooks/useSeasonalCampaign'
import { loadOptionalFile } from '../../services/optionalFiles'
import './SeasonalCampaign.css'

// One entry for each `animation` name in src/data/seasonalCampaigns.js. If a file
// cannot be loaded, the greeting stays and the page carries on.
const animations = {
  'new-year': lazy(() => loadOptionalFile(() => import('./NewYearAnimation'))),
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

function CampaignDisplay({ campaign }) {
  const [finished, setFinished] = useState(false)
  const motion = useMotionAllowed() && !navigator.connection?.saveData && document.documentElement.dataset.highContrast !== 'true'
  const Animation = animations[campaign.animation]
  const ready = usePageReady(Boolean(Animation) && motion)
  return <div className="seasonal-campaign">
    {Animation && motion && ready && !finished && <DecorationBoundary><Suspense fallback={null}><Animation onFinish={() => setFinished(true)} /></Suspense></DecorationBoundary>}
    {campaign.greeting && <p className="seasonal-greeting">{campaign.greeting}</p>}
  </div>
}

// Shows the campaign running now for a placement, or nothing at all.
export default function SeasonalCampaign({ placement }) {
  const campaign = useSeasonalCampaign(placement)
  return campaign ? <CampaignDisplay key={campaign.id} campaign={campaign} /> : null
}
