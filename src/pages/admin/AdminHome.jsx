import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ArrowDown, ArrowRight, ArrowUp, BadgeCheck, CalendarDays, CheckCircle2, ClipboardList, Database, EyeOff, FileText, GripVertical, Link2, Mail, MessageSquare, Newspaper, Plus, RefreshCw, RotateCcw, ShieldCheck, Siren, SlidersHorizontal, Tags, UserCog, Users } from 'lucide-react'
import { Button, FormActions, IconButton } from '@getafe/ui'
import ModalDialog from '../../components/ModalDialog'
import ModalFrame from '../../components/ModalFrame'
import { roleLabels } from '../../components/roleLabels'
import { requestJson } from '../../services/apiTransport.js'
import { routeRequest } from '../../services/routeRequests'
import { availableWidgets, changeWidget, completeLayout, DASHBOARD_SIZES, MAX_SHORTCUTS, moveWidget, recommendedLayout, shortcutsFor, widgetSpans } from './dashboardLayout.js'
import './AdminHome.css'

const zone = { timeZone: 'Asia/Manila' }
const number = value => Number(value || 0).toLocaleString('en-PH')
const plural = (count, one, many) => Number(count) === 1 ? one : many
const time = value => new Date(value).toLocaleTimeString('en-PH', { ...zone, hour: 'numeric', minute: '2-digit' })
const shortDate = value => new Date(value).toLocaleDateString('en-PH', { ...zone, month: 'short', day: 'numeric' })
const dayKey = value => new Date(value).toLocaleDateString('en-CA', zone)
const sentence = value => { const text = String(value || 'Activity').toLowerCase().replaceAll('_', ' '); return text[0].toUpperCase() + text.slice(1) }
function ago(value) {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(value)) / 60000))
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 1440) return `${Math.round(minutes / 60)} hr ago`
  return shortDate(value)
}
function greeting() {
  const hour = Number(new Date().toLocaleString('en-US', { ...zone, hour: 'numeric', hourCycle: 'h23' }))
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
}

const localKey = userId => `getafe-dashboard:${userId}`
const readLocal = userId => { try { return JSON.parse(window.localStorage.getItem(localKey(userId))) } catch { return null } }
function writeLocal(userId, layout) {
  try {
    if (layout) window.localStorage.setItem(localKey(userId), JSON.stringify(layout))
    else window.localStorage.removeItem(localKey(userId))
    return true
  } catch { return false }
}
const putLayout = layout => requestJson('/api/admin/dashboard/layout', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ layout }) })

const STAFF_REQUESTS = '/app/staff/requests'

// --- Widgets ---------------------------------------------------------------

function Unavailable() { return <p className="dash-empty">This could not be loaded. Use Refresh to try again.</p> }
function Empty({ icon: Icon = CheckCircle2, children }) { return <p className="dash-empty"><Icon size={18} aria-hidden="true"/>{children}</p> }

function Overview({ data, paths, openNews }) {
  const { content, requests, people, newsletter, categories } = data
  const ready = part => part && !part.unavailable
  const tiles = [
    ready(content) && { label: 'Published', value: content.published, icon: Newspaper, to: paths.news, onClick: () => openNews('published') },
    ready(content) && { label: 'Drafts', value: content.drafts, icon: FileText, to: paths.news, onClick: () => openNews('draft') },
    ready(requests) && { label: 'Active requests', value: requests.pending + requests.inProgress + requests.awaitingResponse, icon: ClipboardList, to: STAFF_REQUESTS },
    ready(people) && { label: 'Residents', value: people.residents, icon: Users, to: paths.users, note: people.newResidents > 0 && `+${number(people.newResidents)} in 30 days` },
    ready(newsletter) && { label: 'Subscribers', value: newsletter.active, icon: Mail, to: paths.newsletter, note: newsletter.recent > 0 && `+${number(newsletter.recent)} in 30 days` },
    ready(people) && { label: 'Staff accounts', value: people.staff, icon: UserCog, to: paths.users },
    ready(categories) && { label: 'Categories', value: categories.total, icon: Tags, to: paths.categories },
  ].filter(tile => tile && tile.to).slice(0, 6)
  if (!tiles.length) return <Unavailable/>
  return <div className="dash-tiles">{tiles.map(({ label, value, icon: Icon, to, onClick, note }) => <Link key={label} to={to} onClick={onClick}>
    <span className="dash-icon"><Icon size={18} aria-hidden="true"/></span>
    <span className="dash-tile-label">{label}</span><strong>{number(value)}</strong>{note && <small>{note}</small>}
  </Link>)}</div>
}

function attentionItems(data, paths) {
  const item = (section, count, one, many, icon, to, tone = 'warning') => data[section] && !data[section].unavailable && Number(data[section][count]) > 0 && to
    ? { key: `${section}.${count}`, count: data[section][count], text: plural(data[section][count], one, many), icon, to, tone } : null
  return [
    item('emergency', 'banners', 'emergency banner is showing now', 'emergency banners are showing now', Siren, paths.emergency, 'danger'),
    item('requests', 'overdue', 'request is past its due date', 'requests are past their due date', ClipboardList, STAFF_REQUESTS, 'danger'),
    item('privacy', 'open', 'privacy request is open', 'privacy requests are open', ShieldCheck, paths.privacy, 'danger'),
    item('requests', 'pending', 'new request is waiting', 'new requests are waiting', ClipboardList, STAFF_REQUESTS),
    item('issues', 'open', 'issue is open in the Error Center', 'issues are open in the Error Center', AlertTriangle, paths.errors),
    item('emergency', 'unverified', 'emergency contact needs checking', 'emergency contacts need checking', BadgeCheck, paths.emergency),
    item('calendar', 'review', 'calendar entry needs review', 'calendar entries need review', CalendarDays, paths.calendar),
    item('municipalData', 'conflicts', 'data conflict to resolve', 'data conflicts to resolve', Database, paths['municipal-data']),
    item('municipalData', 'contributions', 'community contribution to review', 'community contributions to review', Database, paths['municipal-data']),
    item('newsletter', 'failed', 'newsletter email was not delivered', 'newsletter emails were not delivered', Mail, paths.newsletter),
    item('feedback', 'new', 'new QA or feedback report', 'new QA and feedback reports', MessageSquare, paths['developer-feedback']),
    item('content', 'oldDrafts', 'draft has not changed for two weeks', 'drafts have not changed for two weeks', FileText, paths.news),
  ].filter(Boolean)
}
function Attention({ data, paths }) {
  const items = attentionItems(data, paths)
  if (!items.length) return <Empty>You are all caught up.</Empty>
  return <ul className="dash-list dash-attention">{items.map(({ key, count, text, icon: Icon, to, tone }) => <li key={key}><Link to={to}>
    <span className={`dash-icon dash-icon--${tone}`}><Icon size={17} aria-hidden="true"/></span>
    <span><strong>{number(count)}</strong> {text}</span><ArrowRight size={16} aria-hidden="true"/>
  </Link></li>)}</ul>
}

function Requests({ data }) {
  const counts = data.requests
  if (counts.unavailable) return <Unavailable/>
  const rows = [['New', counts.pending], ['In progress', counts.inProgress], ['Waiting for resident', counts.awaitingResponse], ['Waiting for payment', counts.awaitingPayment], ['Overdue', counts.overdue]]
  const most = Math.max(...rows.map(([, value]) => value))
  if (!most) return <Empty>No open requests.</Empty>
  return <ul className="dash-meters">{rows.map(([label, value]) => <li key={label}><span>{label}</span><strong>{number(value)}</strong><span className="dash-meter" aria-hidden="true"><i style={{ width: `${value / most * 100}%` }}/></span></li>)}</ul>
}

const contentType = { news: 'News', event: 'Event', meeting: 'Meeting', resolution: 'SB Resolution' }
function Recent({ data, readOnly, editArticle, opening }) {
  if (data.content.unavailable) return <Unavailable/>
  if (!data.content.recent.length) return <Empty icon={Newspaper}>No content yet.</Empty>
  return <ul className="dash-list">{data.content.recent.map(item => {
    const body = <><span className="dash-copy"><strong>{item.title || 'Untitled draft'}</strong><small>{contentType[item.content_type] || 'News'} · {ago(item.updated_at)}</small></span>
      <span className={`dash-chip dash-chip--${item.status === 'published' ? 'success' : 'neutral'}`}>{opening === item.id ? 'Opening…' : sentence(item.status)}</span></>
    return <li key={item.id}>{readOnly ? <div className="dash-row">{body}</div>
      : <button type="button" className="dash-row" disabled={Boolean(opening)} onClick={() => editArticle(item)}><span className="sr-only">Edit </span>{body}</button>}</li>
  })}</ul>
}

const classification = { regular_holiday: 'Regular holiday', special_non_working: 'Special non-working day', special_working: 'Special working day', fiesta: 'Fiesta' }
function Upcoming({ data }) {
  const { content, calendar } = data
  if (![content, calendar].some(part => part && !part.unavailable)) return <Unavailable/>
  const today = dayKey(Date.now())
  const items = [
    ...(content?.events || []).map(item => ({ id: item.id, title: item.title, day: dayKey(item.event_start_at), last: dayKey(item.event_end_at || item.event_start_at), detail: [time(item.event_start_at), item.event_location].filter(Boolean).join(' · ') })),
    ...(calendar?.upcoming || []).map(item => ({ id: item.id, title: item.title, day: item.start, last: item.end || item.start, detail: [classification[item.classification] || sentence(item.classification), item.location].filter(Boolean).join(' · ') })),
  ].sort((one, other) => one.day.localeCompare(other.day)).slice(0, 6)
  if (!items.length) return <Empty icon={CalendarDays}>Nothing scheduled in the next 60 days.</Empty>
  return <ul className="dash-list">{items.map(item => {
    const date = new Date(`${item.day}T12:00:00+08:00`)
    return <li key={item.id}><div className="dash-row">
      <time className="dash-date" dateTime={item.day}><small>{date.toLocaleDateString('en-PH', { ...zone, month: 'short' })}</small>{date.toLocaleDateString('en-PH', { ...zone, day: 'numeric' })}</time>
      <span className="dash-copy"><strong>{item.title}</strong><small>{item.detail}</small></span>
      {item.day <= today && item.last >= today && <span className="dash-chip dash-chip--info">{item.day === today ? 'Today' : 'Ongoing'}</span>}
    </div></li>
  })}</ul>
}

// One measure over time. Each column is its own hover and keyboard target, and
// the same figures are in a table for screen readers.
function Bars({ label, unit, points, showValues }) {
  const most = Math.max(1, ...points.map(point => point.value))
  return <div className="dash-chart">
    <div className={`dash-bars${showValues ? ' dash-bars--values' : ''}`} aria-hidden="true">{points.map(point => <div key={point.key} className="dash-bar">
      <span className="dash-bar-tip">{point.name}<strong>{number(point.value)} {unit(point.value)}</strong></span>
      <span className="dash-bar-space">{showValues && <b>{number(point.value)}</b>}<i style={{ height: `${point.value / most * 100}%` }}/></span>
      <small>{point.short}</small>
    </div>)}</div>
    <table className="sr-only"><caption>{label}</caption><tbody>{points.map(point => <tr key={point.key}><th scope="row">{point.name}</th><td>{number(point.value)}</td></tr>)}</tbody></table>
  </div>
}
function Publishing({ data }) {
  if (data.content.unavailable) return <Unavailable/>
  const [year, month] = dayKey(Date.now()).split('-').map(Number)
  const points = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 6 + index, 1)), key = date.toISOString().slice(0, 7)
    const name = style => date.toLocaleDateString('en-PH', { timeZone: 'UTC', month: style, ...(style === 'long' ? { year: 'numeric' } : {}) })
    return { key, short: name('short'), name: name('long'), value: data.content.months.find(item => item.month === key)?.count || 0 }
  })
  return <Bars label="Content published each month" unit={value => plural(value, 'item', 'items')} points={points} showValues/>
}
function AiUsage({ data }) {
  const { ai } = data
  if (ai.unavailable) return <Unavailable/>
  const first = Date.parse(`${ai.from}T12:00:00+08:00`)
  const points = Array.from({ length: 14 }, (_, index) => {
    const date = first + index * 86400000, key = dayKey(date)
    return { key, name: shortDate(date), short: index === 0 || index === 13 ? shortDate(date) : '', value: ai.days.find(item => item.day === key)?.requests || 0 }
  })
  const total = name => ai.days.reduce((sum, item) => sum + Number(item[name] || 0), 0)
  return <><p className="dash-figure"><strong>{number(total('requests'))}</strong> {plural(total('requests'), 'request', 'requests')}<span>About ${total('cost').toFixed(2)}{total('failed') > 0 && ` · ${number(total('failed'))} failed`}</span></p>
    <Bars label="AI requests each day" unit={value => plural(value, 'request', 'requests')} points={points}/></>
}

function Shortcuts({ tools }) {
  if (!tools.length) return <Empty icon={Link2}>No links chosen. Use Customize to add some.</Empty>
  return <nav className="dash-links" aria-label="Quick links">{tools.map(({ module, label, path, Icon }) => <Link key={module} to={path}><span className="dash-icon"><Icon size={17} aria-hidden="true"/></span>{label}</Link>)}</nav>
}
function Issues({ data }) {
  const { issues } = data
  if (issues.unavailable) return <Unavailable/>
  if (!issues.recent.length) return <Empty>No open issues.</Empty>
  return <ul className="dash-list">{issues.recent.map(item => <li key={item.reference_id}><div className="dash-row">
    <span className="dash-copy"><strong>{item.service || 'Application'}{item.status ? ` · ${item.status}` : ''}</strong><small>{item.route || item.reference_id}</small></span>
    <span className="dash-side"><b>{number(item.occurrence_count)}×</b><small>{ago(item.last_seen)}</small></span>
  </div></li>)}</ul>
}
function Activity({ data }) {
  const { activity } = data
  if (activity.unavailable) return <Unavailable/>
  if (!activity.items.length) return <Empty icon={ShieldCheck}>No access changes yet.</Empty>
  return <ul className="dash-list">{activity.items.map(item => <li key={item.id}><div className="dash-row">
    <span className="dash-copy"><strong>{sentence(item.action)}</strong><small>{item.actor} · {sentence(item.target)}</small></span>
    <span className="dash-side"><small>{ago(item.created_at)}</small></span>
  </div></li>)}</ul>
}

const views = { overview: Overview, attention: Attention, requests: Requests, recent: Recent, upcoming: Upcoming, publishing: Publishing, shortcuts: Shortcuts, issues: Issues, activity: Activity, ai: AiUsage }
const moreLinks = paths => ({
  requests: [STAFF_REQUESTS, 'Open queue'], recent: [paths.news, 'View all'], upcoming: [paths.calendar, 'Calendar'],
  issues: [paths.errors, 'Error Center'], activity: [paths.audit, 'Audit log'], ai: [paths.ai, 'AI Management'],
})

// --- Customizing -----------------------------------------------------------

function ShortcutPicker({ tools, chosen, onClose, onSave }) {
  const [selected, setSelected] = useState(chosen)
  const full = selected.length >= MAX_SHORTCUTS
  return <ModalDialog size="small" labelledBy="dash-links-title" onClose={onClose} guardUnsavedChanges={false}>
    <ModalFrame className="dash-picker" header={<h2 id="dash-links-title">Choose quick links</h2>}
      footer={<FormActions secondary={<Button variant="outline" onClick={onClose}>Cancel</Button>} primary={<Button onClick={() => onSave(selected)}>Use these links</Button>}/>}>
      <p role="status">{selected.length} of {MAX_SHORTCUTS} chosen</p>
      <ul>{tools.map(({ module, label, Icon }) => { const on = selected.includes(module); return <li key={module}><label>
        <input type="checkbox" checked={on} disabled={!on && full} onChange={() => setSelected(on ? selected.filter(item => item !== module) : [...selected, module])}/>
        <Icon size={17} aria-hidden="true"/>{label}</label></li> })}</ul>
    </ModalFrame>
  </ModalDialog>
}

function WidgetControls({ widget, item, first, last, onMove, onSize, onHide, onDrag, onChooseLinks }) {
  return <div className="dash-controls" role="group" aria-label={`Arrange ${widget.title}`}>
    <span className="dash-grip" draggable onDragStart={onDrag.start} onDragEnd={onDrag.end} title="Drag to move" aria-hidden="true"><GripVertical size={17}/></span>
    <IconButton label={`Move ${widget.title} earlier`} disabled={first} onClick={() => onMove(-1)} data-move="earlier"><ArrowUp size={16}/></IconButton>
    <IconButton label={`Move ${widget.title} later`} disabled={last} onClick={() => onMove(1)} data-move="later"><ArrowDown size={16}/></IconButton>
    <div className="dash-sizes" role="group" aria-label={`Width of ${widget.title}`}>{DASHBOARD_SIZES.map(size => <button type="button" key={size.id} aria-pressed={item.size === size.id} onClick={() => onSize(size.id)}>{size.label}</button>)}</div>
    {onChooseLinks && <button type="button" onClick={onChooseLinks}><Link2 size={15} aria-hidden="true"/>Choose links</button>}
    <IconButton className="dash-control-hide" label={`Hide ${widget.title}`} onClick={onHide}><EyeOff size={16}/></IconButton>
  </div>
}

// tools: the admin pages this person may open, as { module, label, path, Icon }.
export default function AdminHome({ user, tools, readOnly, canAddContent, onAddContent, onEditArticle, onOpenNews, onNotice }) {
  const [state, setState] = useState({ loading: true, error: '', data: null, generatedAt: null })
  const [saved, setSaved] = useState(null)
  const [draft, setDraft] = useState(null)
  const [accountStorage, setAccountStorage] = useState(false)
  const [revision, setRevision] = useState(0)
  const [saving, setSaving] = useState(false)
  const [opening, setOpening] = useState('')
  const [picking, setPicking] = useState(false)
  const [dragging, setDragging] = useState('')
  const [announcement, setAnnouncement] = useState('')
  const gridRef = useRef(null), customizeRef = useRef(null), focusAfter = useRef(null)
  const editing = Boolean(draft)

  useEffect(() => {
    const controller = new AbortController()
    setState(current => ({ ...current, loading: true, error: '' }))
    routeRequest('/api/admin/dashboard', { scope: `cms:${user.id}:dashboard`, signal: controller.signal, startupSensitive: true }).then(body => {
      if (!body?.sections) throw new Error('The dashboard could not be loaded. Try again.')
      setState({ loading: false, error: '', data: body.sections, generatedAt: body.generatedAt })
      setAccountStorage(body.accountStorage)
      const local = readLocal(user.id)
      setSaved(body.layout || local)
      // An arrangement kept in this browser moves to the account once it can.
      if (body.accountStorage && local) {
        if (body.layout) writeLocal(user.id, null)
        else putLayout(completeLayout(local, user.role)).then(() => writeLocal(user.id, null)).catch(() => {})
      }
    }).catch(error => { if (error.name !== 'AbortError') setState(current => ({ ...current, loading: false, error: error.message })) })
    return () => controller.abort()
  }, [user.id, user.role, revision])

  // Moving or hiding a widget redraws its buttons, so focus is put back by hand.
  useLayoutEffect(() => {
    if (!focusAfter.current) return
    const { id, move } = focusAfter.current
    focusAfter.current = null
    const controls = gridRef.current?.querySelector(`[data-widget="${id}"]`)
    const target = controls?.querySelector(`[data-move="${move}"]:not(:disabled)`) || controls?.querySelector('[data-move]:not(:disabled)')
    target?.focus()
  })

  const paths = Object.fromEntries(tools.map(({ module, path }) => [module, path]))
  const layout = draft || completeLayout(saved, user.role)
  const available = new Map(availableWidgets(state.data).map(widget => [widget.id, widget]))
  const items = layout.widgets.filter(item => available.has(item.id))
  const visible = items.filter(item => item.visible), hidden = items.filter(item => !item.visible)
  const spans = widgetSpans(visible, !saved && !editing)
  const chosen = shortcutsFor(layout, user.role, module => paths[module])
  const quickLinks = chosen.map(module => tools.find(tool => tool.module === module))
  const links = moreLinks(paths)
  const waiting = state.data ? attentionItems(state.data, paths).length : 0

  const startEditing = () => setDraft(completeLayout(saved, user.role))
  const stopEditing = useCallback(() => { setDraft(null); setDragging(''); window.requestAnimationFrame(() => customizeRef.current?.focus()) }, [])
  const move = (id, by) => {
    const index = visible.findIndex(item => item.id === id), target = visible[index + by]
    if (!target) return
    focusAfter.current = { id, move: by < 0 ? 'earlier' : 'later' }
    setDraft(moveWidget(draft, id, target.id))
    setAnnouncement(`${available.get(id).title} moved to place ${index + by + 1} of ${visible.length}.`)
  }
  const hide = id => {
    const index = visible.findIndex(item => item.id === id), next = visible[index + 1] || visible[index - 1]
    if (next) focusAfter.current = { id: next.id, move: 'later' }
    setDraft(changeWidget(draft, id, { visible: false }))
    setAnnouncement(`${available.get(id).title} hidden.`)
  }
  const show = id => {
    focusAfter.current = { id, move: 'earlier' }
    const item = draft.widgets.find(widget => widget.id === id)
    setDraft({ ...draft, widgets: [...draft.widgets.filter(widget => widget.id !== id), { ...item, visible: true }] })
    setAnnouncement(`${available.get(id).title} added at the end.`)
  }
  const save = async () => {
    const standard = JSON.stringify(draft) === JSON.stringify(recommendedLayout(user.role))
    const next = standard ? null : draft
    setSaving(true)
    try {
      let onAccount = accountStorage && !readOnly
      if (onAccount) {
        try { await putLayout(next); writeLocal(user.id, null) }
        catch (error) { if (error.code !== 'DASHBOARD_STORAGE_NOT_READY') throw error; onAccount = false; setAccountStorage(false) }
      }
      if (!onAccount && !writeLocal(user.id, next)) throw new Error('This browser does not allow saving the dashboard.')
      setSaved(next)
      stopEditing()
      onNotice(onAccount ? 'Dashboard saved.' : 'Dashboard saved on this device.')
    } catch (error) { onNotice(error.message, 'error') }
    finally { setSaving(false) }
  }
  const editArticle = async item => {
    setOpening(item.id)
    try { await onEditArticle(item) }
    catch (error) { onNotice(error.message || 'This item could not be opened. Try again.', 'error') }
    finally { setOpening('') }
  }
  const dragOver = (event, id) => {
    if (!dragging) return
    event.preventDefault()
    if (dragging === id) return
    // Wait until the pointer is past the middle, so widgets of different sizes do not swap back and forth.
    const box = event.currentTarget.getBoundingClientRect()
    const forward = visible.findIndex(item => item.id === dragging) < visible.findIndex(item => item.id === id)
    const sameRow = Math.abs(box.top - gridRef.current.querySelector(`[data-widget="${dragging}"]`).getBoundingClientRect().top) < 8
    const progress = sameRow ? (event.clientX - box.left) / box.width : (event.clientY - box.top) / box.height
    if (forward ? progress > .5 : progress < .5) setDraft(moveWidget(draft, dragging, id))
  }

  const firstName = String(user.name || '').trim().split(/\s+/)[0]
  return <div className={`dash${editing ? ' dash--editing' : ''}`}>
    <header className="dash-head">
      <div>
        <p className="dash-meta">{new Date().toLocaleDateString('en-PH', { ...zone, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}<span className="dash-chip dash-chip--info">{roleLabels[user.role] || 'Staff'}</span></p>
        <h1>{greeting()}{firstName && `, ${firstName}`}</h1>
        {state.data && <p className="dash-summary">{waiting ? `${waiting} ${plural(waiting, 'thing needs', 'things need')} attention today.` : 'Nothing is waiting for you right now.'}</p>}
      </div>
      {!editing && <div className="dash-actions">
        {state.generatedAt && <IconButton label={`Refresh. Updated ${time(state.generatedAt)}`} disabled={state.loading} onClick={() => setRevision(value => value + 1)}><RefreshCw size={18} className={state.loading ? 'dash-spin' : ''}/></IconButton>}
        <Button ref={customizeRef} variant="outline" disabled={!state.data} onClick={startEditing}><SlidersHorizontal size={16} aria-hidden="true"/>Customize</Button>
        {canAddContent && <Button onClick={onAddContent}><Plus size={17} aria-hidden="true"/>Add content</Button>}
      </div>}
    </header>

    {editing && <div className="dash-editbar" role="region" aria-label="Customize dashboard">
      <div><strong>Customize your dashboard</strong><span>Only you see these changes.</span></div>
      <div><Button variant="ghost" disabled={saving} onClick={() => { setDraft(recommendedLayout(user.role)); setAnnouncement('The recommended dashboard is back. Save to keep it.') }}><RotateCcw size={15} aria-hidden="true"/>Use recommended</Button>
        <Button variant="outline" disabled={saving} onClick={stopEditing}>Cancel</Button><Button busy={saving} loadingLabel="Saving…" onClick={save}>Save</Button></div>
    </div>}
    <p className="sr-only" role="status">{announcement}</p>

    {state.error && <div className="dash-card dash-error" role="alert"><p>{state.error}</p><Button variant="outline" onClick={() => setRevision(value => value + 1)}>Try again</Button></div>}
    {state.loading && !state.data && <div className="dash-grid" role="status"><span className="sr-only">Loading your dashboard…</span>{[12, 6, 6, 6, 6].map((span, index) => <div key={index} className="dash-card dash-skeleton" style={{ '--span': span }} aria-hidden="true"><i/><i/><i/></div>)}</div>}

    {state.data && <div className="dash-grid" ref={gridRef}>{visible.map((item, index) => {
      const widget = available.get(item.id), View = views[item.id], [to, label] = links[item.id] || []
      return <section key={item.id} data-widget={item.id} className={`dash-card dash-${item.id}${dragging === item.id ? ' is-dragging' : ''}`} style={{ '--span': spans[index] }} aria-labelledby={`dash-${item.id}`}
        onDragOver={event => dragOver(event, item.id)} onDrop={event => event.preventDefault()}>
        {editing && <WidgetControls widget={widget} item={item} first={index === 0} last={index === visible.length - 1} onMove={by => move(item.id, by)} onSize={size => setDraft(changeWidget(draft, item.id, { size }))} onHide={() => hide(item.id)}
          onChooseLinks={item.id === 'shortcuts' ? () => setPicking(true) : null}
          onDrag={{ start: event => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', item.id); event.dataTransfer.setDragImage(event.currentTarget.closest('.dash-card'), 20, 20); setDragging(item.id) }, end: () => setDragging('') }}/>}
        <div className="dash-body" inert={editing || undefined}>
          <div className="dash-card-head"><h2 id={`dash-${item.id}`}>{widget.title}</h2>{to && <Link to={to}>{label}<ArrowRight size={14} aria-hidden="true"/></Link>}</div>
          <View data={state.data} paths={paths} openNews={onOpenNews} readOnly={readOnly} editArticle={editArticle} opening={opening} tools={quickLinks}/>
        </div>
      </section>
    })}</div>}
    {state.data && !visible.length && <div className="dash-card"><Empty icon={SlidersHorizontal}>{editing ? 'Add a widget below.' : 'Your dashboard is empty. Use Customize to add widgets.'}</Empty></div>}

    {editing && hidden.length > 0 && <section className="dash-tray" aria-labelledby="dash-tray-title"><h2 id="dash-tray-title">Add widgets</h2>
      <ul>{hidden.map(item => { const widget = available.get(item.id); return <li key={item.id}><div><strong>{widget.title}</strong><small>{widget.about}</small></div><Button variant="outline" size="small" aria-label={`Add ${widget.title}`} onClick={() => show(item.id)}><Plus size={15} aria-hidden="true"/>Add</Button></li> })}</ul></section>}
    {picking && <ShortcutPicker tools={tools} chosen={chosen} onClose={() => setPicking(false)} onSave={shortcuts => { setDraft({ ...draft, shortcuts }); setPicking(false) }}/>}
  </div>
}
