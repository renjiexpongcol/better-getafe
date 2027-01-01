// What can be on the admin dashboard, who sees it, and how it is arranged.

// needs: the widget shows when the server sent at least one of these parts. The
// server only sends parts that the account has permission for.
export const DASHBOARD_WIDGETS = [
  { id: 'overview', title: 'Key numbers', about: 'Content, residents, subscribers and requests at a glance', needs: ['content', 'requests', 'people', 'newsletter', 'categories'], size: 'large' },
  { id: 'attention', title: 'Needs attention', about: 'Everything waiting for someone to act', needs: ['requests', 'privacy', 'issues', 'emergency', 'calendar', 'municipalData', 'feedback', 'newsletter', 'content'], size: 'medium' },
  { id: 'requests', title: 'Service requests', about: 'Resident requests by stage', needs: ['requests'], size: 'medium' },
  { id: 'types', title: 'Content by type', about: 'How much of each type is published', needs: ['content'], size: 'small' },
  { id: 'recent', title: 'Recent content', about: 'The latest news, events and resolutions', needs: ['content'], size: 'medium' },
  { id: 'upcoming', title: 'Coming up', about: 'Published events, holidays and fiestas', needs: ['content', 'calendar'], size: 'medium' },
  { id: 'publishing', title: 'Published each month', about: 'Content published in the last six months', needs: ['content'], size: 'small' },
  { id: 'shortcuts', title: 'Quick links', about: 'The pages you open most, chosen by you', needs: null, size: 'medium' },
  { id: 'issues', title: 'Open issues', about: 'Latest problems from the Error Center', needs: ['issues'], size: 'medium' },
  { id: 'activity', title: 'Access activity', about: 'Recent account and permission changes', needs: ['activity'], size: 'medium' },
  { id: 'ai', title: 'AI usage', about: 'AI requests and cost in the last 14 days', needs: ['ai'], size: 'small' },
]
export const DASHBOARD_SIZES = [{ id: 'small', label: 'Narrow', span: 4 }, { id: 'medium', label: 'Half', span: 6 }, { id: 'large', label: 'Full', span: 12 }]
export const MAX_SHORTCUTS = 8

const byId = new Map(DASHBOARD_WIDGETS.map(widget => [widget.id, widget]))
const spanOf = size => DASHBOARD_SIZES.find(item => item.id === size).span

// The recommended arrangement of each role. Widgets left out start hidden.
const recommended = {
  super_admin: ['overview', 'requests', 'attention', 'types', 'publishing', 'ai', 'recent', 'upcoming', 'issues', 'activity', 'shortcuts:large'],
  admin: ['overview', 'requests', 'attention', 'types:medium', 'publishing:medium', 'recent', 'upcoming', 'shortcuts:large'],
  content_manager: ['overview', 'types:medium', 'publishing:medium', 'recent', 'upcoming', 'attention', 'shortcuts'],
  it_support: ['attention', 'issues', 'overview', 'activity', 'shortcuts', 'ai'],
  staff: ['overview', 'requests', 'attention', 'upcoming', 'shortcuts'],
  qa_tester: ['overview', 'types:medium', 'publishing:medium', 'recent', 'upcoming', 'shortcuts:large'],
}
const recommendedShortcuts = {
  super_admin: ['users', 'settings', 'news', 'media', 'officials', 'barangays', 'privacy', 'errors'],
  it_support: ['errors', 'settings', 'integrations', 'users', 'audit'],
  default: ['news', 'media', 'officials', 'barangays', 'service-catalog', 'calendar', 'emergency', 'privacy'],
}

export const availableWidgets = sections => DASHBOARD_WIDGETS.filter(({ needs }) => !needs || needs.some(name => sections?.[name]))

export function recommendedLayout(role) {
  const shown = (recommended[role] || recommended.admin).map(entry => {
    const [id, size] = entry.split(':')
    return { id, size: size || byId.get(id).size, visible: true }
  })
  const rest = DASHBOARD_WIDGETS.filter(({ id }) => !shown.some(item => item.id === id)).map(({ id, size }) => ({ id, size, visible: false }))
  return { widgets: [...shown, ...rest], shortcuts: null }
}

// A saved arrangement, with widgets from a newer release added hidden and
// removed ones dropped.
export function completeLayout(saved, role) {
  const standard = recommendedLayout(role)
  if (!Array.isArray(saved?.widgets)) return standard
  const known = saved.widgets.filter(item => byId.has(item?.id) && DASHBOARD_SIZES.some(({ id }) => id === item.size))
  const added = standard.widgets.filter(({ id }) => !known.some(item => item.id === id)).map(item => ({ ...item, visible: false }))
  return { widgets: [...known, ...added], shortcuts: Array.isArray(saved.shortcuts) ? saved.shortcuts : null }
}

export const shortcutsFor = (layout, role, allowed) => (layout.shortcuts || recommendedShortcuts[role] || recommendedShortcuts.default)
  .filter(allowed).slice(0, MAX_SHORTCUTS)

// Width of each widget in twelfths. With fill, the last one of a row takes the
// space that is left, so missing permissions leave no holes.
export function widgetSpans(widgets, fill) {
  const spans = widgets.map(({ size }) => spanOf(size))
  if (!fill) return spans
  let used = 0
  spans.forEach((span, index) => {
    if (used + span > 12) used = 0
    used += span
    const next = spans[index + 1]
    if (used < 12 && (next === undefined || used + next > 12)) { spans[index] += 12 - used; used = 12 }
  })
  return spans
}

// Moves a widget next to another one. Hidden widgets keep their place.
export function moveWidget(layout, id, targetId) {
  const widgets = [...layout.widgets]
  const from = widgets.findIndex(item => item.id === id), to = widgets.findIndex(item => item.id === targetId)
  if (from < 0 || to < 0 || from === to) return layout
  widgets.splice(to, 0, ...widgets.splice(from, 1))
  return { ...layout, widgets }
}
export const changeWidget = (layout, id, change) => ({ ...layout, widgets: layout.widgets.map(item => item.id === id ? { ...item, ...change } : item) })
