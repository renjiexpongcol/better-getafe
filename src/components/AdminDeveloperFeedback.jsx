import { useCallback, useEffect, useMemo, useState } from 'react'
import { Bug, Check, ClipboardCheck, FlaskConical, Lightbulb, Plus, RefreshCw, Send } from 'lucide-react'
import { requestJson } from '../services/apiTransport.js'
import './AdminDeveloperFeedback.css'

const emptyForm = { category: 'bug', title: '', area: '', priority: 'normal', description: '', steps: '', expectedResult: '', actualResult: '', environment: '', testResult: 'not_applicable' }
const categories = [
  { id: 'bug', label: 'Bug report', detail: 'Something is broken or behaving incorrectly.', icon: Bug },
  { id: 'qa', label: 'QA test', detail: 'Record a test run, result, or regression.', icon: FlaskConical },
  { id: 'improvement', label: 'Improvement', detail: 'Suggest a useful product or workflow change.', icon: Lightbulb },
]
const statusLabels = { new: 'New', under_review: 'Under review', planned: 'Planned', in_progress: 'In progress', resolved: 'Resolved', declined: 'Declined' }
const dateLabel = value => value ? new Date(value).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }) : 'Just now'

export default function AdminDeveloperFeedback({ user, canManage }) {
  const [view, setView] = useState('new')
  const [form, setForm] = useState(emptyForm)
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await requestJson('/api/admin/developer-feedback', { timeoutMs: 15000 })
      setItems(Array.isArray(result.items) ? result.items : [])
    } catch (failure) { setError(failure.message || 'Feedback could not be loaded.') }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { void load() }, [load])

  const counts = useMemo(() => ({
    open: items.filter(item => !['resolved', 'declined'].includes(item.status)).length,
    bugs: items.filter(item => item.category === 'bug').length,
    qa: items.filter(item => item.category === 'qa').length,
  }), [items])

  const submit = async event => {
    event.preventDefault()
    setSending(true); setError(''); setNotice('')
    try {
      await requestJson('/api/admin/developer-feedback', { method: 'POST', body: JSON.stringify(form), timeoutMs: 20000 })
      setForm(emptyForm)
      setNotice('Your feedback was added to the development queue.')
      setView('mine')
      await load()
    } catch (failure) { setError(failure.message || 'Feedback could not be submitted.') }
    finally { setSending(false) }
  }

  const updateStatus = async (item, status, reviewerNote) => {
    setError('')
    try {
      await requestJson(`/api/admin/developer-feedback/${encodeURIComponent(item.id)}`, { method: 'PATCH', body: JSON.stringify({ status, reviewerNote }) })
      setNotice(`Feedback moved to ${statusLabels[status] || status}.`)
      await load()
    } catch (failure) { setError(failure.message || 'The triage update could not be saved.') }
  }

  const visibleItems = canManage || view === 'team' ? items : items.filter(item => item.submitter_id === user.id)

  return <section className="developer-feedback" aria-labelledby="developer-feedback-title">
    <header className="dev-feedback-heading">
      <div><p>Engineering workspace</p><h1 id="developer-feedback-title">QA &amp; improvements</h1><span>Capture defects, test findings, and ideas in one shared queue.</span></div>
      <button type="button" className="citizen-secondary" onClick={() => void load()} disabled={loading}><RefreshCw size={16} aria-hidden="true"/>Refresh</button>
    </header>

    <div className="dev-feedback-summary" aria-label="Feedback summary">
      <article><span>Open items</span><strong>{loading ? '—' : counts.open}</strong><small>Waiting for a decision or delivery</small></article>
      <article><span>Bug reports</span><strong>{loading ? '—' : counts.bugs}</strong><small>Defects captured by the team</small></article>
      <article><span>QA findings</span><strong>{loading ? '—' : counts.qa}</strong><small>Recorded test runs and regressions</small></article>
    </div>

    <nav className="dev-feedback-tabs" aria-label="Developer feedback views" role="tablist">
      <button type="button" role="tab" aria-selected={view === 'new'} onClick={() => setView('new')}><Plus size={16}/>New submission</button>
      <button type="button" role="tab" aria-selected={view === 'mine'} onClick={() => setView('mine')}><ClipboardCheck size={16}/>My submissions</button>
      {canManage && <button type="button" role="tab" aria-selected={view === 'team'} onClick={() => setView('team')}><FlaskConical size={16}/>Team inbox <span>{items.length}</span></button>}
    </nav>

    {error && <div className="dev-feedback-alert error" role="alert">{error}</div>}
    {notice && <div className="dev-feedback-alert success" role="status"><Check size={17}/>{notice}<button type="button" onClick={() => setNotice('')} aria-label="Dismiss message">×</button></div>}

    {view === 'new' ? <form className="dev-feedback-form" onSubmit={submit}>
      <div className="dev-feedback-form-intro"><div><h2>What would you like to share?</h2><p>Include enough detail for another team member to understand and reproduce the issue.</p></div><span><i/> Saved to the internal queue</span></div>
      <fieldset className="dev-category-picker"><legend>Submission type</legend><div>{categories.map(({ id, label, detail, icon: Icon }) => <label key={id} className={form.category === id ? 'selected' : ''}><input type="radio" name="category" value={id} checked={form.category === id} onChange={event => setForm(current => ({ ...current, category: event.target.value }))}/><Icon size={19}/><strong>{label}</strong><small>{detail}</small></label>)}</div></fieldset>
      <div className="dev-form-grid">
        <label className="wide">Short title <span>Required</span><input required minLength={4} maxLength={180} value={form.title} onChange={event => setForm(current => ({ ...current, title: event.target.value }))} placeholder="For example, the profile form loses saved changes"/></label>
        <label>Page or feature <span>Required</span><input required maxLength={120} value={form.area} onChange={event => setForm(current => ({ ...current, area: event.target.value }))} placeholder="Access management, education page…"/></label>
        <label>Priority<select value={form.priority} onChange={event => setForm(current => ({ ...current, priority: event.target.value }))}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="critical">Critical</option></select></label>
        <label className="wide">What happened? <span>Required</span><textarea required minLength={12} maxLength={8000} rows={5} value={form.description} onChange={event => setForm(current => ({ ...current, description: event.target.value }))} placeholder="Describe the issue, test scenario, or improvement. Avoid including passwords or resident personal information."/><small>{form.description.length}/8,000 characters</small></label>
        {form.category !== 'improvement' && <label className="wide">Steps to reproduce or test<textarea maxLength={6000} rows={4} value={form.steps} onChange={event => setForm(current => ({ ...current, steps: event.target.value }))} placeholder={'1. Open…\n2. Select…\n3. Observe…'}/></label>}
        {form.category !== 'bug' && <label>Test result<select value={form.testResult} onChange={event => setForm(current => ({ ...current, testResult: event.target.value }))}><option value="not_applicable">Not applicable</option><option value="pass">Pass</option><option value="fail">Fail</option><option value="blocked">Blocked</option></select></label>}
        {form.category !== 'bug' && <label>Environment<input maxLength={1000} value={form.environment} onChange={event => setForm(current => ({ ...current, environment: event.target.value }))} placeholder="Browser, device, build, or test environment"/></label>}
        {form.category !== 'improvement' && <label>Expected result<textarea maxLength={4000} rows={3} value={form.expectedResult} onChange={event => setForm(current => ({ ...current, expectedResult: event.target.value }))}/></label>}
        {form.category === 'bug' && <label>Actual result<textarea maxLength={4000} rows={3} value={form.actualResult} onChange={event => setForm(current => ({ ...current, actualResult: event.target.value }))}/></label>}
      </div>
      <footer className="dev-feedback-submit"><p>Submitted by <strong>{user.name}</strong> · {user.email}</p><button type="submit" className="citizen-primary" disabled={sending}>{sending ? 'Submitting…' : <><Send size={16}/>Send to development queue</>}</button></footer>
    </form> : <section className="dev-feedback-list" aria-labelledby="dev-feedback-list-title">
      <header><div><h2 id="dev-feedback-list-title">{view === 'team' ? 'Team inbox' : 'My submissions'}</h2><p>{view === 'team' ? 'Review incoming work and keep its status current.' : 'Track the status of feedback you have submitted.'}</p></div><span>{visibleItems.length} item{visibleItems.length === 1 ? '' : 's'}</span></header>
      {loading ? <p className="dev-feedback-empty" role="status">Loading feedback…</p> : visibleItems.length === 0 ? <div className="dev-feedback-empty"><ClipboardCheck size={25}/><strong>No submissions yet</strong><p>Send a QA finding or improvement idea to start the queue.</p><button type="button" onClick={() => setView('new')}>Create a submission</button></div> : <div className="dev-feedback-items">{visibleItems.map(item => <FeedbackCard key={item.id} item={item} canManage={canManage} onUpdate={updateStatus}/>)}</div>}
    </section>}
  </section>
}

function FeedbackCard({ item, canManage, onUpdate }) {
  const [status, setStatus] = useState(item.status)
  const [reviewerNote, setReviewerNote] = useState(item.reviewer_note || '')
  const category = categories.find(value => value.id === item.category)
  const Icon = category?.icon || Bug
  return <article className="dev-feedback-item">
    <div className="dev-feedback-item-mark"><Icon size={18}/></div>
    <div className="dev-feedback-item-content">
      <div className="dev-feedback-item-heading"><div><div className="dev-feedback-item-tags"><span className={`dev-feedback-tag ${item.category}`}>{category?.label || item.category}</span><span className={`dev-feedback-tag priority-${item.priority}`}>{item.priority} priority</span><span className={`dev-feedback-tag status-${item.status}`}>{statusLabels[item.status] || item.status}</span></div><h3>{item.title}</h3></div><time dateTime={item.created_at}>{dateLabel(item.created_at)}</time></div>
      <p>{item.description}</p>
      <div className="dev-feedback-item-meta"><span>{item.area}</span><span>{item.submitter_name}</span>{item.test_result !== 'not_applicable' && <span>Test: {item.test_result}</span>}{item.environment && <span>{item.environment}</span>}</div>
      {canManage && <div className="dev-feedback-triage"><label>Status<select value={status} onChange={event => setStatus(event.target.value)}>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>Team note<textarea rows={2} maxLength={2000} value={reviewerNote} onChange={event => setReviewerNote(event.target.value)} placeholder="Add a short decision or handoff note"/></label><button type="button" className="citizen-secondary" onClick={() => void onUpdate(item, status, reviewerNote)}>Save triage</button></div>}
      {!canManage && item.reviewer_note && <aside className="dev-feedback-review-note"><strong>Team update</strong><p>{item.reviewer_note}</p></aside>}
    </div>
  </article>
}
