// Homepage sections staff can reorder or hide from Admin → System Settings → Homepage.
// Saved as a comma-separated list; a leading "-" hides the section.
export const HOMEPAGE_SECTIONS = Object.freeze([
  { id: 'actions', label: 'What can we help you with?' },
  { id: 'updates', label: 'News & updates' },
  { id: 'events', label: 'Upcoming events & meetings' },
  { id: 'discover', label: 'Discover Getafe' },
  { id: 'mayor', label: 'Mayor’s message' },
  { id: 'help', label: 'Help and About Getafe' },
])

export function homepageSections(value) {
  const known = new Map(HOMEPAGE_SECTIONS.map(section => [section.id, section]))
  const sections = []
  for (const entry of String(value || '').split(',')) {
    const name = entry.trim()
    const id = name.replace(/^-/, '')
    if (!known.has(id)) continue
    sections.push({ ...known.get(id), hidden: name.startsWith('-') })
    known.delete(id)
  }
  // Sections added to the site later stay visible until staff decide otherwise.
  return [...sections, ...[...known.values()].map(section => ({ ...section, hidden: false }))]
}

export const serializeHomepageSections = sections => sections.map(section => `${section.hidden ? '-' : ''}${section.id}`).join(',')

export const homepagePhotos = value => [...new Set(String(value || '').split(/\r?\n/).map(line => line.trim()))]
  .filter(line => /^https:\/\/[^\s]+$/i.test(line) || /^\/(?!\/)[^\s\\]+$/.test(line)).slice(0, 6)
