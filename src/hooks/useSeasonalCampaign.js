import { useEffect, useState } from 'react'
import { SEASONAL_CAMPAIGNS } from '../data/seasonalCampaigns'
import { activeCampaign, nextCampaignChange } from '../services/seasonalCampaigns'

// Longer timers are not reliable, so a far-off date is checked again.
const LONGEST_WAIT_MS = 6 * 3600000

// The campaign running now, or null. A page left open changes by itself at
// midnight, and nothing is scheduled once no campaign is planned.
export function useSeasonalCampaign(placement, campaigns = SEASONAL_CAMPAIGNS) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const next = nextCampaignChange(campaigns, now)
    if (next === null) return undefined
    const refresh = () => setNow(Date.now())
    const timer = window.setTimeout(refresh, Math.min(Math.max(next - Date.now(), 0), LONGEST_WAIT_MS))
    // Timers stop while a computer sleeps, so check again when the page is seen.
    document.addEventListener('visibilitychange', refresh)
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', refresh) }
  }, [campaigns, now])
  return activeCampaign(campaigns, placement, now)
}
