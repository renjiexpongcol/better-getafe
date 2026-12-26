import { readPreferences } from './cookiePreferences.js'

export const PREFERENCES_CHANGED = 'cookie-preferences-changed'
// Account and admin pages are private, and newsletter links hold a personal code.
const NEVER_COUNTED = /^\/(?:admin|app|auth|errors|newsletter\/(?:confirm|subscribe|unsubscribe))(?:\/|$)/i

// Counting is on for new visitors. Someone who turned it off stays uncounted.
export const mayCount = () => readPreferences()?.analytics ?? true

// Only the page's address is counted. What follows it can hold search words.
export function countedVisit(event) {
  if (!mayCount()) return null
  const url = new URL(event.url)
  if (NEVER_COUNTED.test(url.pathname)) return null
  return { ...event, url: url.origin + url.pathname }
}
