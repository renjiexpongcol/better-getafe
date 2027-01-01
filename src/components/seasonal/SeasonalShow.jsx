import { lazy } from 'react'
import { createPortal } from 'react-dom'
import { useMotionAllowed } from '../../hooks/useMotion'
import { usePageReady } from '../../hooks/usePageReady'
import { useSeasonalCampaign } from '../../hooks/useSeasonalCampaign'
import { loadOptionalFile } from '../../services/optionalFiles'
import Decoration from './Decoration'

// One entry for each `animation` name in src/data/seasonalCampaigns.js.
const shows = {
  'new-year': lazy(() => loadOptionalFile(() => import('./NewYearShow'))),
}

// A show over the whole page while a campaign is running for the placement. It is
// all movement, so visitors who prefer less motion do not get it.
export default function SeasonalShow({ placement }) {
  const campaign = useSeasonalCampaign(placement)
  const motion = useMotionAllowed()
  const Show = motion && !navigator.connection?.saveData ? shows[campaign?.animation] : undefined
  const ready = usePageReady(Boolean(Show))
  if (!Show || !ready) return null
  return createPortal(<Decoration key={campaign.id}><Show campaign={campaign} /></Decoration>, document.body)
}
