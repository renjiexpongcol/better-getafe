// Decides which seasonal campaign is running. It has no display code, so any
// page, and later the server, can use it.
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86400000

function clock(instant, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(instant)
  return Object.fromEntries(parts.map(({ type, value }) => [type, value]))
}

function dayKey(instant, timeZone) {
  const { year, month, day } = clock(instant, timeZone)
  return `${year}-${month}-${day}`
}

function offsetMs(instant, timeZone) {
  const { year, month, day, hour, minute, second } = clock(instant, timeZone)
  return Date.UTC(year, month - 1, day, hour, minute, second) - Math.floor(instant / 1000) * 1000
}

// The moment a calendar day begins in a time zone.
function startOfDay(key, timeZone) {
  const utc = Date.parse(`${key}T00:00:00Z`)
  return utc - offsetMs(utc - offsetMs(utc, timeZone), timeZone)
}

function isDay(value) {
  if (typeof value !== 'string' || !DAY_KEY.test(value)) return false
  const time = Date.parse(`${value}T00:00:00Z`)
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value)
}

function isTimeZone(value) {
  if (typeof value !== 'string' || !value) return false
  try { return Boolean(new Intl.DateTimeFormat('en-US', { timeZone: value })) } catch { return false }
}

// A campaign that is switched off or has a mistake in it never shows.
function canRun(campaign) {
  return campaign?.enabled === true && isTimeZone(campaign.timeZone)
    && isDay(campaign.startsOn) && isDay(campaign.endsOn) && campaign.startsOn <= campaign.endsOn
}

export function isCampaignActive(campaign, now = Date.now()) {
  if (!canRun(campaign)) return false
  const today = dayKey(Number(now), campaign.timeZone)
  return today >= campaign.startsOn && today <= campaign.endsOn
}

// When campaigns overlap, the first one in the list is shown.
export function activeCampaign(campaigns, placement, now = Date.now()) {
  return campaigns.find(campaign => Array.isArray(campaign?.placements) && campaign.placements.includes(placement) && isCampaignActive(campaign, now)) || null
}

// The next moment a campaign starts or stops, or null when nothing is planned.
export function nextCampaignChange(campaigns, now = Date.now()) {
  const moments = campaigns.filter(canRun).flatMap(({ startsOn, endsOn, timeZone }) => [
    startOfDay(startsOn, timeZone),
    startOfDay(new Date(Date.parse(`${endsOn}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10), timeZone),
  ]).filter(moment => moment > Number(now))
  return moments.length ? Math.min(...moments) : null
}
