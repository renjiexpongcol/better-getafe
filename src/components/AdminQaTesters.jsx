import { useCallback, useEffect, useState } from 'react'
import { Check, Eye, KeyRound, Plus, RefreshCw, ShieldCheck, Trash2, X } from 'lucide-react'
import { securityFetch } from '../services/securityFetch.js'
import { normalizePublicError } from '../services/publicError'
import './AdminQaTesters.css'

const send = async (url, options = {}) => {
  const response = await securityFetch(url, { credentials: 'include', ...options, ...(options.body ? { headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GetafeCitizenPortal', ...options.headers } } : {}) })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(normalizePublicError({ status: response.status, body }, 'unknown').message)
  return body
}
const localDate = value => value ? new Date(value).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }) : 'Never'
const emptyForm = { name: '', email: '', password: '', modules: ['dashboard'], expiresAt: '' }

export default function AdminQaTesters() {
  const [data, setData] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [editing, setEditing] = useState(null)
  const [editorOpen, setEditorOpen] = useState(false)
  const [passwordTarget, setPasswordTarget] = useState(null)
  const [password, setPassword] = useState('')
  const [activityTarget, setActivityTarget] = useState(null)
  const [activity, setActivity] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    setError('')
    try { setData(await send('/api/admin/qa-testers', { cache: 'no-store' })) }
    catch (failure) { setError(failure.message) }
  }, [])
  useEffect(() => { void reload() }, [reload])

  const save = async event => {
    event.preventDefault()
    setBusy(true); setError(''); setNotice('')
    try {
      const payload = { name: form.name, email: form.email, modules: form.modules, expiresAt: form.expiresAt || null, ...(!editing ? { password: form.password } : {}) }
      await send(editing ? `/api/admin/qa-testers/${encodeURIComponent(editing.id)}` : '/api/admin/qa-testers', { method: editing ? 'PATCH' : 'POST', body: JSON.stringify(payload) })
      setForm(emptyForm); setEditing(null); setEditorOpen(false); setNotice(editing ? 'Tester access updated.' : 'Tester account created.'); await reload()
    } catch (failure) { setError(failure.message) }
    finally { setBusy(false) }
  }
  const patchTester = async (tester, changes, success) => {
    setBusy(true); setError(''); setNotice('')
    try { await send(`/api/admin/qa-testers/${encodeURIComponent(tester.id)}`, { method: 'PATCH', body: JSON.stringify(changes) }); setNotice(success); await reload() }
    catch (failure) { setError(failure.message) }
    finally { setBusy(false) }
  }
  const resetPassword = async event => {
    event.preventDefault(); if (!passwordTarget) return
    setBusy(true); setError('')
    try { await send(`/api/admin/qa-testers/${encodeURIComponent(passwordTarget.id)}/password`, { method: 'POST', body: JSON.stringify({ password }) }); setNotice(`Password reset for ${passwordTarget.email}. All of their existing sessions were revoked.`); setPasswordTarget(null); setPassword('') }
    catch (failure) { setError(failure.message) }
    finally { setBusy(false) }
  }
  const showActivity = async tester => {
    setActivityTarget(tester); setActivity(null); setError('')
    try { setActivity((await send(`/api/admin/qa-testers/${encodeURIComponent(tester.id)}/activity`, { cache: 'no-store' })).activity || []) }
    catch (failure) { setError(failure.message) }
  }
  const remove = async tester => {
    if (!window.confirm(`Delete QA tester ${tester.email}? This permanently removes the account and ends its sessions.`)) return
    setBusy(true); setError(''); setNotice('')
    try { await send(`/api/admin/qa-testers/${encodeURIComponent(tester.id)}`, { method: 'DELETE' }); setNotice('Tester account deleted and sessions revoked.'); await reload() }
    catch (failure) { setError(failure.message) }
    finally { setBusy(false) }
  }
  const startEdit = tester => {
    setEditing(tester); setEditorOpen(true); setForm({ name: tester.name, email: tester.email, password: '', modules: tester.modules || [], expiresAt: tester.expiresAt ? new Date(tester.expiresAt).toISOString().slice(0, 10) : '' })
  }
  const setModule = (module, checked) => setForm(current => ({ ...current, modules: checked ? [...new Set([...current.modules, module])] : current.modules.filter(value => value !== module) }))

  return <section className="qa-testers">
    <header className="qa-testers-heading"><div><span>Access Management</span><h1>Tester Accounts</h1><p>Provision read-only accounts and choose which reviewed views each tester can access.</p></div><button type="button" onClick={() => { setEditing(null); setForm(emptyForm); setEditorOpen(true) }}><Plus size={17}/>Create tester</button></header>
    {notice && <p className="qa-feedback" role="status"><Check size={17}/>{notice}<button type="button" onClick={() => setNotice('')} aria-label="Dismiss"><X size={15}/></button></p>}
    {error && <p className="qa-feedback error" role="alert">{error}<button type="button" onClick={() => activityTarget ? void showActivity(activityTarget) : (setPasswordTarget(null), void reload())}><RefreshCw size={15}/>Retry</button></p>}
    <div className="qa-mode-note"><ShieldCheck size={19}/><p><strong>QA Testing Mode</strong><br/>You are signed in with a read-only tester account. You can explore and inspect authorized features, but changes to production data and system configurations are not permitted.</p></div>
    {!data ? <p role="status">Loading tester accounts…</p> : <div className="qa-table-wrap"><table><thead><tr><th>Tester</th><th>Read-only modules</th><th>Account status</th><th>Last sign-in</th><th>Authenticator MFA</th><th>Actions</th></tr></thead><tbody>{data.testers.map(tester => {
      const expired = tester.expiresAt && Date.parse(tester.expiresAt) <= Date.now()
      const active = tester.active && !expired
      return <tr key={tester.id}><td><strong>{tester.name}</strong><small>{tester.email}</small></td><td>{tester.modules.length ? tester.modules.map(module => <span className="qa-chip" key={module}>{module.replaceAll('_', ' ')}</span>) : <span className="qa-muted">No modules assigned</span>}{tester.expiresAt && <small>Expires {localDate(tester.expiresAt)}</small>}</td><td><span className={`qa-status ${active ? 'active' : 'inactive'}`}>{expired ? 'Expired' : tester.active ? 'Active' : 'Disabled'}</span></td><td>{localDate(tester.lastLoginAt)}</td><td>{tester.mfaEnabled ? tester.mfaEnrolled ? 'Enabled' : 'Enrollment required' : 'Disabled'}</td><td><div className="qa-row-actions"><button type="button" onClick={() => startEdit(tester)} disabled={busy}>Edit access</button><button type="button" onClick={() => setPasswordTarget(tester)} disabled={busy}><KeyRound size={15}/>Reset password</button><button type="button" onClick={() => void showActivity(tester)}><Eye size={15}/>Activity</button><button type="button" className="qa-danger" onClick={() => void patchTester(tester, { active: !tester.active }, tester.active ? 'Tester account disabled and existing sessions revoked.' : 'Tester account activated.')} disabled={busy}>{tester.active ? 'Disable' : 'Activate'}</button><button type="button" className="qa-danger" aria-label={`Delete ${tester.email}`} onClick={() => void remove(tester)} disabled={busy}><Trash2 size={15}/></button></div></td></tr>
    })}</tbody></table>{!data.testers.length && <p className="qa-empty">No tester accounts have been provisioned.</p>}</div>}

    {editorOpen && <div className="qa-dialog-backdrop"><form className="qa-dialog" onSubmit={save}><header><div><span>{editing ? 'Update tester' : 'Secure provisioning'}</span><h2>{editing ? 'Tester access' : 'Create tester account'}</h2></div><button type="button" aria-label="Close" onClick={() => { setEditorOpen(false); setEditing(null); setForm(emptyForm) }}><X/></button></header><label>Display name<input maxLength="160" required value={form.name} onChange={event => setForm({ ...form, name: event.target.value })}/></label><label>Email address<input type="email" maxLength="254" required value={form.email} onChange={event => setForm({ ...form, email: event.target.value })}/></label>{!editing && <label>Initial password<input type="password" autoComplete="new-password" required minLength="12" value={form.password} onChange={event => setForm({ ...form, password: event.target.value })}/><small>Entered securely by an administrator and stored only as a password hash.</small></label>}<fieldset><legend>Permitted read-only modules</legend>{(data?.modules || []).map(module => <label className="qa-check" key={module}><input type="checkbox" checked={form.modules.includes(module)} onChange={event => setModule(module, event.target.checked)}/><span>{module.replaceAll('_', ' ')}</span></label>)}</fieldset><label>Account expiration (optional)<input type="date" value={form.expiresAt} onChange={event => setForm({ ...form, expiresAt: event.target.value })}/></label><footer><button type="button" className="qa-secondary" onClick={() => { setEditorOpen(false); setEditing(null); setForm(emptyForm) }}>Cancel</button><button type="submit" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save access' : 'Create tester'}</button></footer></form></div>}
    {passwordTarget && <div className="qa-dialog-backdrop"><form className="qa-dialog" onSubmit={resetPassword}><header><div><span>Administrative recovery</span><h2>Reset tester password</h2></div><button type="button" aria-label="Close" onClick={() => setPasswordTarget(null)}><X/></button></header><p>Set a new password for {passwordTarget.email}. This immediately revokes all their sessions.</p><label>New password<input type="password" autoComplete="new-password" required minLength="12" value={password} onChange={event => setPassword(event.target.value)}/></label><footer><button type="button" className="qa-secondary" onClick={() => setPasswordTarget(null)}>Cancel</button><button type="submit" disabled={busy}>{busy ? 'Resetting…' : 'Reset password'}</button></footer></form></div>}
    {activityTarget && <div className="qa-dialog-backdrop"><section className="qa-dialog"><header><div><span>Security audit</span><h2>{activityTarget.name} · activity</h2></div><button type="button" aria-label="Close" onClick={() => setActivityTarget(null)}><X/></button></header>{activity === null ? <p role="status">Loading activity…</p> : activity.length ? <ol className="qa-activity">{activity.map((item, index) => <li key={`${item.action}-${item.created_at}-${index}`}><strong>{item.action.replaceAll('_', ' ')}</strong><time>{localDate(item.created_at)}</time></li>)}</ol> : <p>No recorded account activity.</p>}<footer><button type="button" onClick={() => setActivityTarget(null)}>Close</button></footer></section></div>}
  </section>
}
