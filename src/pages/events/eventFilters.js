import { eventDates, municipalDayKey } from '../../services/homepagePresentation'

export const DATE_FILTERS = [
  { value: '', label: 'Any date' },
  { value: 'today', label: 'Today' },
  { value: 'weekend', label: 'This weekend' },
  { value: 'week', label: 'This week' },
  { value: 'nextweek', label: 'Next week' },
  { value: 'month', label: 'This month' },
]

const shiftDay = (key, offset) => {
  const date = new Date(`${key}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

// First and last municipal day of a filter. Weeks run Monday to Sunday.
export function filterRange(value, today = municipalDayKey()) {
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay()
  const sunday = shiftDay(today, weekday ? 7 - weekday : 0)
  if (value === 'today') return { from: today, to: today }
  if (value === 'weekend') return { from: shiftDay(sunday, -1), to: sunday }
  if (value === 'week') return { from: shiftDay(sunday, -6), to: sunday }
  if (value === 'nextweek') return { from: shiftDay(sunday, 1), to: shiftDay(sunday, 7) }
  if (value === 'month') {
    const [year, month] = today.split('-').map(Number)
    return { from: `${today.slice(0, 7)}-01`, to: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10) }
  }
  return null
}

const validDay = value => /^20\d{2}-\d{2}-\d{2}$/.test(value || '') && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) ? value : ''

// Dates a visitor picked. Either one may be left open.
export function customRange(from, to) {
  const start = validDay(from), end = validDay(to)
  return start || end ? { from: start || '0000-01-01', to: end || '9999-12-31' } : null
}

// An event that runs for several days matches when any of them is in the range.
export function eventInRange(event, range) {
  if (!range) return true
  const { start, end } = eventDates(event)
  return Boolean(start) && start <= range.to && end >= range.from
}

export function eventCategories(events) {
  const categories = new Map()
  events.forEach(({ category }) => { if (category?.slug && category.name) categories.set(category.slug, category.name) })
  return [...categories].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label))
}
