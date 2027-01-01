import { lazy } from 'react'
import { useMotionAllowed } from '../../hooks/useMotion'
import { useSeasonalCampaign } from '../../hooks/useSeasonalCampaign'
import { loadOptionalFile } from '../../services/optionalFiles'
import Decoration from './Decoration'

// One entry for each `animation` name in src/data/seasonalCampaigns.js.
const themes = {
  'new-year': lazy(() => loadOptionalFile(() => import('./NewYearAssistant'))),
}

// Celebration artwork for one `part` of the AI assistant: 'launcher', 'header' or
// 'greeting'. Without a campaign it adds nothing, so the assistant keeps its
// everyday look and returns to it by itself when a campaign ends.
export default function SeasonalAssistant({ part, language }) {
  const campaign = useSeasonalCampaign('assistant')
  const motion = useMotionAllowed()
  const Theme = navigator.connection?.saveData ? undefined : themes[campaign?.animation]
  return Theme ? <Decoration key={campaign.id}><Theme part={part} language={language} moving={motion} /></Decoration> : null
}
