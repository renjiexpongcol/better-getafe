import { useCallback, useEffect, useRef, useState } from 'react'
import { Plus, RefreshCw, X } from 'lucide-react'
import { requestJson } from '../services/apiTransport.js'
import { routeRequest } from '../services/routeRequests.js'
import './SearchManagement.css'

const emptyForm = { label: '', canonicalQuery: '', aliases: '', publicVisible: true, pinOrder: '' }

export default function SearchManagement() {
  const [topics, setTopics] = useState([])
  const [form, setForm] = useState(emptyForm)
  const [editingId, setEditingId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [refresh, setRefresh] = useState(0)
  const labelRef = useRef(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await routeRequest('/api/admin/search/topics', { scope: 'cms' })
      setTopics(result.items || [])
    } catch (loadError) {
      setError(loadError.message || 'Search management could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load, refresh])

  const resetForm = () => { setForm(emptyForm); setEditingId(null) }
  const editTopic = topic => {
    setEditingId(topic.id)
    setForm({ label: topic.label, canonicalQuery: topic.canonicalQuery, aliases: (topic.aliases || []).join('\n'), publicVisible: topic.publicVisible, pinOrder: topic.pinOrder ?? '' })
    setNotice('')
    // The form is above the list, so bring it into view.
    labelRef.current?.focus()
  }
  const save = async event => {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    const payload = {
      label: form.label,
      canonicalQuery: form.canonicalQuery,
      aliases: form.aliases.split(/\r?\n|,/).map(value => value.trim()).filter(Boolean),
      publicVisible: form.publicVisible,
      pinOrder: form.pinOrder === '' ? null : Number(form.pinOrder),
    }
    try {
      await requestJson(editingId ? `/api/admin/search/topics/${encodeURIComponent(editingId)}` : '/api/admin/search/topics', {
        method: editingId ? 'PUT' : 'POST',
        credentials: 'include',
        body: JSON.stringify(payload),
      })
      setNotice(editingId ? 'Search topic updated.' : 'Search topic created.')
      resetForm()
      setRefresh(value => value + 1)
    } catch (saveError) {
      setError(saveError.message || 'Search topic could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  return <div className="search-management">
    <header className="search-management-heading"><div><p className="service-directory-kicker">Portal discovery</p><h1>Search Management</h1><p>Choose the quick links on the homepage and the words that lead to the same search.</p></div><button type="button" className="citizen-secondary" onClick={() => setRefresh(value => value + 1)} disabled={loading}><RefreshCw size={16} aria-hidden="true"/> Refresh</button></header>
    {error && <div className="portal-error" role="alert">{error}</div>}
    {notice && <div className="search-management-notice" role="status">{notice}<button type="button" aria-label="Dismiss message" onClick={() => setNotice('')}><X size={16}/></button></div>}
    <section className="search-topic-editor citizen-panel" aria-labelledby="search-topic-editor-title">
      <header><div><h2 id="search-topic-editor-title">{editingId ? 'Edit search topic' : 'Add a search topic'}</h2><p>Someone who types an alias sees the results for the canonical query.</p></div>{editingId && <button type="button" className="citizen-secondary" onClick={resetForm}>Cancel edit</button>}</header>
      <form onSubmit={save}>
        <label>Public label<input ref={labelRef} required maxLength="120" value={form.label} onChange={event => setForm(current => ({ ...current, label: event.target.value }))} placeholder="Business Permit"/></label>
        <label>Canonical query<input required maxLength="160" value={form.canonicalQuery} onChange={event => setForm(current => ({ ...current, canonicalQuery: event.target.value }))} placeholder="Business Permit"/><small>Visitors searching this topic will see results for this query.</small></label>
        <label className="search-topic-aliases">Aliases<textarea rows="4" value={form.aliases} onChange={event => setForm(current => ({ ...current, aliases: event.target.value }))} placeholder={'business permits\nBPLO\npermit application'}/><small>Enter one synonym per line. Case and repeated spaces are normalized.</small></label>
        <label>Pin order<input type="number" min="1" max="1000" value={form.pinOrder} onChange={event => setForm(current => ({ ...current, pinOrder: event.target.value }))} placeholder="Optional"/><small>Pinned topics appear in Quick links.</small></label>
        <label className="search-topic-visibility"><input type="checkbox" checked={form.publicVisible} onChange={event => setForm(current => ({ ...current, publicVisible: event.target.checked }))}/>Show in public suggestions</label>
        <div className="search-topic-form-actions"><button type="submit" className="citizen-primary" disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save topic' : <><Plus size={16}/> Add topic</>}</button></div>
      </form>
    </section>

    <section className="search-topics-panel citizen-panel" aria-labelledby="search-topics-title">
      <header><div><h2 id="search-topics-title">Topics and aliases</h2><p>Hidden topics do not appear in public suggestions.</p></div></header>
      {loading ? <p role="status">Loading search topics…</p> : topics.length ? <div className="search-topic-table-wrap"><table className="search-topic-table"><thead><tr><th>Label</th><th>Canonical query</th><th>Aliases</th><th>Visibility</th><th>Pin order</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{topics.map(topic => <tr key={topic.id}><th scope="row">{topic.label}</th><td>{topic.canonicalQuery}</td><td>{topic.aliases?.length ? topic.aliases.join(', ') : '—'}</td><td>{topic.publicVisible ? 'Public' : 'Hidden'}</td><td>{topic.pinOrder ?? '—'}</td><td><button type="button" className="citizen-secondary" onClick={() => editTopic(topic)}>Edit</button></td></tr>)}</tbody></table></div> : <p>No topics yet. Add a canonical query and its aliases.</p>}
    </section>
  </div>
}
