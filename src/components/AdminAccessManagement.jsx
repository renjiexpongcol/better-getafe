import PolicyWorkspace from './PolicyWorkspace'
import { securityFetch as fetch } from '../services/securityFetch.js'
import { useEffect, useMemo, useState } from 'react'
import { Archive, Check, ChevronLeft, ChevronRight, KeyRound, Plus, Search, ShieldCheck, X } from 'lucide-react';
import EmployeeProfile from './EmployeeProfile'
import EmployeeSelect, { useEmployeeOptions } from './EmployeeSelect'
import { normalizePublicError } from '../services/publicError'
import { routeRequest } from '../services/routeRequests'
import './AdminAccessManagement.css'
import ModalDialog from './ModalDialog'
import useConfirmationDialog from './useConfirmationDialog'
import ConfirmationDialog from './ConfirmationDialog'

const request = async (url, options = {}) => {
  if (!options.method || options.method === 'GET') return routeRequest(url, { scope: 'cms', ...options })
  const response = await fetch(url, { ...options, credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GetafeCitizenPortal', ...options.headers } })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(normalizePublicError({ status: response.status, body }, 'unknown').message)
  return body
}

const title = value => String(value || '').replace(/_/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase())
import { roleLabels } from './roleLabels'
const timestamp = value => value ? new Date(value).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }) : 'Not available'
const PAGE_SIZE = 10

function Pager({ page, pages, setPage }) {
  if (pages <= 1) return null
  return <div className="access-pager"><button type="button" disabled={page === 1} onClick={() => setPage(page - 1)} aria-label="Previous page" data-icon-button="ghost"><ChevronLeft size={16}/></button><span>Page {page} of {pages}</span><button type="button" disabled={page === pages} onClick={() => setPage(page + 1)} aria-label="Next page" data-icon-button="ghost"><ChevronRight size={16}/></button></div>
}

function Dialog({ title: heading, subtitle, onClose, wide = false, busy = false, children }) {
  return <ModalDialog themeClass="cms admin-portal" backdropClass="access-dialog-backdrop" size={wide ? 'large' : 'standard'} busy={busy} labelledBy="access-dialog-title" onClose={onClose}>
    <section className={`access-dialog${wide ? ' wide' : ''}`}>
      <header><div><h2 id="access-dialog-title">{heading}</h2>{subtitle && <p>{subtitle}</p>}</div></header>
      {children}
    </section>
  </ModalDialog>
}

function CheckboxList({ items, selected, onChange, labelKey = 'name', disabled }) {
  const values = new Set(selected)
  return <div className="access-check-list">{items.map(item => <label key={item.id}><input type="checkbox" checked={values.has(item.id)} disabled={disabled?.(item)} onChange={event => onChange(event.target.checked ? [...values, item.id] : [...values].filter(id => id !== item.id))}/><span><strong>{item[labelKey]}</strong>{item.description && <small>{item.description}</small>}</span></label>)}</div>
}

const hasQueueAccess = (data, groupIds) => data.groups.some(group => groupIds.includes(group.id) && group.permission_ids?.includes('requests.department.view'))
function ServicingDepartments({ data, groupIds, departmentIds, onChange, role, disabled = false }) {
  if (role !== 'staff' || !hasQueueAccess(data, groupIds)) return null
  return <fieldset className="access-office-selection" disabled={disabled}><legend>Servicing departments (required)</legend><p className="access-help">Choose the offices whose submitted requests this employee will handle. The department queue is limited to these offices.</p>{data.departments?.length ? <CheckboxList items={data.departments} selected={departmentIds} onChange={onChange}/> : <p role="status">No active servicing departments are available. Configure an office before granting queue access.</p>}</fieldset>
}

function UserMfaControl({ userId }) {
  const [profile, setProfile] = useState(null)
  const [target, setTarget] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    request(`/api/admin/users/${encodeURIComponent(userId)}/profile`, { force: true }).then(value => { if (active) setProfile(value) }).catch(failure => { if (active) setError(failure.message) })
    return () => { active = false }
  }, [userId])
  const confirm = async () => {
    if (typeof target !== 'boolean') return
    setBusy(true); setError('')
    try {
      await request(`/api/admin/users/${encodeURIComponent(userId)}/mfa`, { method: 'PATCH', body: JSON.stringify({ enabled: target }) })
      setProfile(await request(`/api/admin/users/${encodeURIComponent(userId)}/profile`, { force: true }))
      setTarget(null)
    } catch (failure) { setError(failure.message); throw failure }
    finally { setBusy(false) }
  }
  if (!profile) return <p role={error ? 'alert' : 'status'}>{error || 'Loading authenticator settings…'}</p>
  return <section className="access-form">
    <h3><ShieldCheck size={18} aria-hidden="true"/> Authenticator MFA</h3>
    <p>{profile.globalAuthenticatorMfaEnabled ? 'The global authenticator MFA switch is on.' : 'The global switch currently bypasses authenticator challenges for every account.'}</p>
    <p>Account state: <strong>{profile.mfa_status}</strong>.</p>
    {!profile.mfa_enrolled && <p>The account holder must enroll and verify an authenticator before you can enable it here.</p>}
    {error && <p role="alert">{error}</p>}
    <button type="button" disabled={busy || (!profile.mfa_enabled && !profile.mfa_enrolled)} onClick={() => setTarget(!profile.mfa_enabled)}>
      {profile.mfa_enabled ? 'Disable authenticator MFA' : profile.mfa_enrolled ? 'Enable authenticator MFA' : 'Authenticator not enrolled'}
    </button>
    <ConfirmationDialog open={target !== null} busy={busy} themeClass="cms" title={target ? 'Enable authenticator MFA for this account?' : 'Disable authenticator MFA for this account?'} description={target ? 'This account’s verified authenticator will be required at sign-in when the global MFA switch is on.' : 'The account will no longer be asked for its authenticator at sign-in. Its verified enrollment is preserved so a super administrator can re-enable it later.'} confirmLabel={target ? 'Enable MFA' : 'Disable MFA'} tone={target ? 'primary' : 'danger'} onClose={() => setTarget(null)} onConfirm={confirm}/>
  </section>
}

function UserDialog({ user, data, currentUser, onClose, reload, setNotice }) {
  const [tab, setTab] = useState('profile')
  const [groupIds, setGroupIds] = useState(user.groups.map(group => group.id))
  const [departmentIds, setDepartmentIds] = useState(user.department_ids || [])
  const [effective, setEffective] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (tab === 'effective' && !effective) request(`/api/admin/access/users/${encodeURIComponent(user.id)}/effective`).then(setEffective).catch(error => setError(error.message)) }, [tab, effective, user.id])
  const saveGroups = async () => {
    if (user.role === 'staff' && hasQueueAccess(data, groupIds) && !departmentIds.length) { setError('Select at least one servicing department.'); return; }
    setBusy(true); setError('')
    try { await request(`/api/admin/access/users/${encodeURIComponent(user.id)}/groups`, { method: 'PUT', body: JSON.stringify({ group_ids: groupIds, ...(currentUser.permissions?.includes('eservices.admin') ? { department_ids: departmentIds } : {}) }) }); await reload(); setNotice('Group membership saved. Effective access has been updated.'); onClose() } catch (error) { setError(error.message) } finally { setBusy(false) }
  }
  const activity = data.activity.filter(item => item.target_id === user.id || String(item.new_value || '').includes(user.id) || String(item.previous_value || '').includes(user.id))
  const tabs = ['profile', ...(currentUser.role === 'super_admin' ? ['mfa'] : []), 'groups', 'effective', 'activity']
  return <Dialog title={user.name} subtitle={`${user.email} · EID ${user.eid}`} onClose={onClose} wide busy={busy}><div className="access-detail-tabs" role="tablist">{tabs.map(item => <button type="button" role="tab" aria-selected={tab === item} className={tab === item ? 'active' : ''} onClick={() => setTab(item)} key={item}>{item === 'groups' ? 'Group Membership' : item === 'mfa' ? 'Authenticator MFA' : title(item)}</button>)}</div>{error && <div className="access-feedback error" role="alert">{error}</div>}<div className="access-dialog-body">
    {tab === 'profile' && <EmployeeProfile canGrantSuper={currentUser.role === 'super_admin'} userId={user.id} canEdit={user.id !== currentUser.id && currentUser.permissions?.includes('users.manage') && (user.role !== 'super_admin' || currentUser.role === 'super_admin')} />}
    {tab === 'mfa' && currentUser.role === 'super_admin' && <UserMfaControl userId={user.id}/>}
    {tab === 'groups' && <><p className="access-help">Membership is the source of this user’s permissions. Changes apply immediately.</p><CheckboxList items={data.groups.filter(group => !group.archived_at)} selected={groupIds} onChange={setGroupIds} disabled={() => user.id === currentUser.id}/><ServicingDepartments data={data} groupIds={groupIds} departmentIds={departmentIds} onChange={setDepartmentIds} role={user.role} disabled={user.id === currentUser.id || !currentUser.permissions?.includes('eservices.admin')}/><div className="access-actions"><button type="button" className="secondary" onClick={onClose}>Cancel</button><button type="button" disabled={busy || user.id === currentUser.id} onClick={saveGroups}>{busy ? 'Saving…' : 'Save membership'}</button></div></>}
    {tab === 'effective' && (!effective ? <p>Calculating effective access…</p> : <div className="effective-list">{data.permissions.map(permission => { const entry = effective.permissions.find(item => item.id === permission.id); return <article key={permission.id}><div><strong>{permission.label}</strong></div><span className={entry?.allowed ? 'allowed' : 'denied'}>{entry?.allowed ? 'Allowed' : 'Not allowed'}</span>{entry?.sources?.length ? <small>Source: {entry.sources.map(source => `${source.group} → ${permission.id}${source.policies.length ? ` (${source.policies.map(policy => policy.name).join(', ')})` : ''}`).join('; ')}</small> : <small>No group grants this permission.</small>}</article> })}</div>)}
    {tab === 'activity' && <AuditTable items={activity}/>} 
  </div></Dialog>
}

function GroupDialog({ group, data, onClose, reload, setNotice }) {
  const [detail, setDetail] = useState(null)
  const [tab, setTab] = useState('overview')
  const [form, setForm] = useState({ name: group.name, description: group.description || '', enabled: Boolean(group.enabled) })
  const [memberIds, setMemberIds] = useState([])
  const [permissionIds, setPermissionIds] = useState([])
  const [policyIds, setPolicyIds] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { confirm, confirmationDialog } = useConfirmationDialog({ busy })
  useEffect(() => { request(`/api/admin/access/groups/${encodeURIComponent(group.id)}`).then(result => { setDetail(result); setMemberIds(result.members.map(item => item.user_id)); setPermissionIds(result.permissions.map(item => item.id)); setPolicyIds(result.policies.map(item => item.id)) }).catch(error => setError(error.message)) }, [group.id])
  const save = async (path, body, message) => { setBusy(true); setError(''); try { await request(path, { method: path.endsWith(group.id) ? 'PATCH' : 'PUT', body: JSON.stringify(body) }); await reload(); setNotice(message); onClose() } catch (error) { setError(error.message) } finally { setBusy(false) } }
  const archive = async () => {
    await confirm({
      title: 'Archive this group?',
      description: `${group.name} can be archived only when it has no members.`,
      confirmLabel: 'Archive group',
      onConfirm: async () => {
        setBusy(true)
        try { await request(`/api/admin/access/groups/${group.id}`, { method: 'DELETE' }); await reload(); setNotice('Group archived.'); onClose() }
        finally { setBusy(false) }
      },
    })
  }
  return <Dialog title={group.name} subtitle={`${group.member_count} member${group.member_count === 1 ? '' : 's'} · ${group.permission_count} permissions`} onClose={onClose} wide busy={busy}><div className="access-detail-tabs" role="tablist">{['overview', 'members', 'permissions', 'policies', 'activity'].map(item => <button type="button" role="tab" aria-selected={tab === item} className={tab === item ? 'active' : ''} onClick={() => setTab(item)} key={item}>{title(item)}</button>)}</div>{error && <div className="access-feedback error" role="alert">{error}</div>}<div className="access-dialog-body">
    {!detail ? <p>Loading group details…</p> : <>
      {tab === 'overview' && <div className="access-form"><label>Group name<input value={form.name} disabled={Boolean(group.system_group)} onChange={event => setForm({ ...form, name: event.target.value })}/></label><label>Description<textarea rows="4" value={form.description} onChange={event => setForm({ ...form, description: event.target.value })}/></label><label className="access-switch"><input type="checkbox" checked={form.enabled} disabled={Boolean(group.system_group)} onChange={event => setForm({ ...form, enabled: event.target.checked })}/><span>Group enabled</span></label><div className="access-actions split">{!group.system_group && <button type="button" className="danger" onClick={archive} disabled={busy}><Archive size={16}/>Archive group</button>}<button type="button" onClick={() => save(`/api/admin/access/groups/${group.id}`, form, 'Group details saved.')} disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button></div></div>}
      {tab === 'members' && <><p className="access-help">Selected users inherit this group’s permissions and policies.</p><CheckboxList items={data.users} selected={memberIds} onChange={setMemberIds} labelKey="name"/><div className="access-actions"><button type="button" onClick={() => save(`/api/admin/access/groups/${group.id}/members`, { user_ids: memberIds }, 'Group members saved.')} disabled={busy}>Save members</button></div></>}
      {tab === 'permissions' && <><p className="access-help">Permissions define what members can do. Sensitive grants require equivalent authority.</p>{Object.entries(data.permissions.reduce((result, permission) => ({ ...result, [permission.category]: [...(result[permission.category] || []), permission] }), {})).map(([category, permissions]) => <section className="permission-category" key={category}><h3>{category}</h3><CheckboxList items={permissions} selected={permissionIds} onChange={setPermissionIds} labelKey="label"/></section>)}<div className="access-actions"><button type="button" onClick={() => save(`/api/admin/access/groups/${group.id}/permissions`, { permission_ids: permissionIds }, 'Group permissions saved.')} disabled={busy}>Save permissions</button></div></>}
      {tab === 'policies' && <><p className="access-help">Policies restrict when an inherited permission may be used.</p><CheckboxList items={data.policies} selected={policyIds} onChange={setPolicyIds}/><div className="access-actions"><button type="button" onClick={() => save(`/api/admin/access/groups/${group.id}/policies`, { policy_ids: policyIds }, 'Group policies saved.')} disabled={busy}>Save policies</button></div></>}
      {tab === 'activity' && <AuditTable items={detail.activity}/>} 
    </>}
  </div>{confirmationDialog}</Dialog>
}

function AuditTable({ items }) {
  if (!items.length) return <p className="access-empty">No recorded changes.</p>
  return <div className="access-table-wrap"><table className="access-table"><thead><tr><th>Action</th><th>Actor</th><th>Target</th><th>Changed at</th></tr></thead><tbody>{items.map(item => <tr key={item.id}><td><strong>{title(item.action)}</strong></td><td><span>{item.actor_label || 'System'}</span></td><td>{title(item.target_type)} · <span>{item.target_label || title(item.target_type)}</span></td><td>{timestamp(item.created_at)}</td></tr>)}</tbody></table></div>
}

const policyOperators = [
  ['exists', 'Is present'],
  ['not_exists', 'Is missing'],
  ['equals', 'Equals'],
  ['not_equals', 'Does not equal'],
  ['contains', 'Contains'],
  ['starts_with', 'Starts with'],
  ['ends_with', 'Ends with'],
  ['greater_than', 'Greater than'],
  ['greater_or_equal', 'Greater than or equal to'],
  ['less_than', 'Less than'],
  ['less_or_equal', 'Less than or equal to'],
]

function conditionLabel(condition) {
  if (!condition || !Object.keys(condition).length) return 'No conditions'
  for (const mode of ['all', 'any']) {
    const rules = condition[mode]
    if (!Array.isArray(rules)) continue
    if (!rules.length) return mode === 'all' ? 'No conditions' : 'Never matches'
    const labels = rules.map(conditionLabel)
    if (labels.length === 1) return labels[0]
    return '(' + labels.join(mode === 'all' ? ' and ' : ' or ') + ')'
  }
  const field = path => String(path).replace(/[._]/g, ' ').replace(/\bid\b/gi, 'ID')
  const left = condition.resource_field || condition.resourceField
  const right = condition.user_field || condition.userField
  if (left && (condition.operator || right)) {
    const operator = policyOperators.find(([key]) => key === condition.operator)?.[1] || (condition.operator ? field(condition.operator) : 'equals')
    if (['exists', 'not_exists'].includes(condition.operator)) return field(left) + ' ' + operator.toLowerCase()
    const expected = condition.value_source === 'literal' ? JSON.stringify(condition.value) : 'the user’s ' + field(right)
    return field(left) + ' ' + operator.toLowerCase() + ' ' + expected
  }
  return Object.entries(condition).map(([key, value]) => {
    const expected = typeof value === 'string' && value.startsWith('user.') ? 'the user’s ' + field(value.slice(5)) : JSON.stringify(value)
    return field(key.replace(/^resource\./, '')) + ' equals ' + expected
  }).join(' and ')
}

function PolicyRule({ rule, index, onChange, onRemove, canRemove }) {
  const update = changes => onChange(index, { ...rule, ...changes })
  const needsValue = rule.operator !== 'exists' && rule.operator !== 'not_exists'
  return <div className="policy-rule">
    <div className="policy-rule-heading"><strong>Rule {index + 1}</strong>{canRemove && <button type="button" className="link" onClick={() => onRemove(index)}>Remove</button>}</div>
    <div className="access-form-row">
      <label>Request/resource field<input required value={rule.resource_field} onChange={event => update({ resource_field: event.target.value })} placeholder="department_id"/></label>
      <label>Operator<select value={rule.operator} onChange={event => update({ operator: event.target.value })}>{policyOperators.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    </div>
    {needsValue && <>
    <label>Compare against<select value={rule.value_source} onChange={event => update({ value_source: event.target.value })}><option value="user_field">Signed-in user field</option><option value="literal">A fixed value</option></select></label>
    {rule.value_source === 'user_field' ? <label>User field<input required={needsValue} value={rule.user_field} onChange={event => update({ user_field: event.target.value })} placeholder="department_id"/></label> : <label>Value<input required={needsValue} value={rule.value} onChange={event => update({ value: event.target.value })} placeholder="records"/></label>}
    </>}
  </div>
}

function PolicyConditionBuilder({ form, setForm }) {
  const updateRule = (index, rule) => setForm({ ...form, rules: form.rules.map((item, itemIndex) => itemIndex === index ? rule : item) })
  const removeRule = index => setForm({ ...form, rules: form.rules.filter((_, itemIndex) => itemIndex !== index) })
  const addRule = () => setForm({ ...form, rules: [...form.rules, { resource_field: '', operator: 'equals', value_source: 'user_field', user_field: '', value: '' }] })
  return <fieldset className="policy-condition-builder"><legend>Access conditions</legend><p className="access-help">The policy applies only when these rules match. Use “all” for a narrow combination or “any” for alternatives.</p><label>Match<select value={form.match} onChange={event => setForm({ ...form, match: event.target.value })}><option value="all">All rules</option><option value="any">Any rule</option></select></label>{form.rules.map((rule, index) => <PolicyRule key={index} rule={rule} index={index} onChange={updateRule} onRemove={removeRule} canRemove={form.rules.length > 1}/>)}<button type="button" className="secondary policy-add-rule" onClick={addRule} disabled={form.rules.length >= 10}>Add another rule</button>
    {form.rules.length === 10 && <small>Maximum of 10 rules reached.</small>}
    {form.rules.every(rule => rule.resource_field.trim() && (
      ['exists', 'not_exists'].includes(rule.operator) ||
      (rule.value_source === 'literal' ? rule.value : rule.user_field).trim()
    )) && <p className="access-help"><strong>Condition preview</strong><br/>{conditionLabel({ [form.match]: form.rules })}</p>}
  </fieldset>
}

function EditPolicy({ policy, onClose, onSaved }) {
  const [name, setName] = useState(policy.name)
  const [description, setDescription] = useState(policy.description || '')
  const [enabled, setEnabled] = useState(Boolean(policy.enabled))
  const [effect, setEffect] = useState(policy.effect)
  const [reason,setReason] = useState('')
  const [replaceRules, setReplaceRules] = useState(false)
  const [form, setForm] = useState({ match: 'all', rules: [{ resource_field: '', operator: 'equals', value_source: 'user_field', user_field: '', value: '' }] })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      await request('/api/admin/policy-workspace/' + encodeURIComponent(policy.id) + '/proposals', {
        method: 'POST',
        body: JSON.stringify({ name, description, enabled, effect, reason, condition: policy.condition, expected_updated_at: policy.updated_at,
          ...(replaceRules ? { condition: { [form.match]: form.rules } } : {}) })
      })
      await onSaved()
    } catch (failure) { setError(failure.message) } finally { setBusy(false) }
  }
  return <Dialog title="Edit policy" onClose={onClose}><form className="policy-editor" onSubmit={save}>
    <div className="access-dialog-body access-form policy-editor-fields">
    <label>Policy name<input required maxLength={120} value={name} onChange={e => setName(e.target.value)}/></label>
    <label>Description<textarea maxLength={1000} value={description} onChange={e => setDescription(e.target.value)}/></label>
    <div className="policy-editor-settings">
      <label>Effect<select value={effect} onChange={e => setEffect(e.target.value)}><option value="allow">Allow</option><option value="deny">Deny</option></select></label>
      <label className="access-switch"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)}/>Policy enabled</label>
    </div>
    <section className="policy-editor-conditions">
      <h3>Current conditions</h3>
      <p>{conditionLabel(policy.condition)}</p>
      <label className="access-switch"><input type="checkbox" checked={replaceRules} onChange={e => setReplaceRules(e.target.checked)}/>Replace conditions</label>
    </section>
    {replaceRules && <PolicyConditionBuilder form={form} setForm={setForm}/>}
    <label>Reason for change<textarea required rows={2} value={reason} onChange={e=>setReason(e.target.value)} maxLength={1000}/></label>
    {error && <p role="alert">{error}</p>}
    </div>
    <div className="access-actions"><button type="button" className="secondary" onClick={onClose}>Cancel</button><button disabled={busy}>Submit for approval</button></div>
  </form></Dialog>
}

export default function AdminAccessManagement(props) {
  if (props.initialTab === 'policies' && !props.currentUser.permissions?.includes('users.view')) {
    return <PolicyWorkspace currentUser={props.currentUser} Editor={EditPolicy} describe={conditionLabel}/>
  }
  return <AccessDirectory {...props}/>
}

function AccessDirectory({ currentUser, initialTab = 'users' }) {
  const [tab, setTab] = useState(initialTab)
  const [data, setData] = useState(null)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [accountType, setAccountType] = useState('all')
  const [page, setPage] = useState(1)
  const [selectedUser, setSelectedUser] = useState(null)
  const [selectedGroup, setSelectedGroup] = useState(null)
  const [createType, setCreateType] = useState(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [groupForm, setGroupForm] = useState({ name: '', description: '', permission_ids: [] })
  const [userForm, setUserForm] = useState({ name: '', email: '', department: '', position: '', role: 'staff', group_ids: [], department_ids: [] })
  const employeeChoices = useEmployeeOptions(createType === 'user')
  const [provisionError, setProvisionError] = useState('')
  const [policyForm, setPolicyForm] = useState({ name: '', description: '', effect: 'allow', permission_id: '', match: 'all', rules: [{ resource_field: 'department_id', operator: 'equals', value_source: 'user_field', user_field: 'department_id', value: '' }] })
  const load = async (signal) => { setError(''); try { const result=await request('/api/admin/access', {signal}); if (!signal?.aborted) setData(result) } catch (error) { if (!signal?.aborted) setError(error.message) } }
  useEffect(() => { const controller=new AbortController(); load(controller.signal); return ()=>controller.abort() }, [loadAttempt])
  useEffect(() => { setPage(1) }, [query, status, accountType, tab])
  const tabPermissions = { users: 'users.view', groups: 'groups.manage', permissions: 'permissions.manage', policies: 'policies.manage', audit: 'audit.view' }
  const tabs = ['users', 'groups', 'permissions', 'policies', 'audit'].filter(item => currentUser.permissions?.includes(tabPermissions[item]))
  const filtered = useMemo(() => {
    const list = tab === 'groups' ? data?.groups || [] : data?.users || []
    return list.filter(item => `${item.name} ${item.email || ''} ${item.eid || ''} ${item.department || ''} ${item.position || ''}`.toLowerCase().includes(query.toLowerCase()) && (status === 'all' || (tab === 'groups' ? status === (item.enabled ? 'enabled' : 'disabled') : status === (item.role === 'disabled' ? 'disabled' : 'active'))) && (tab !== 'users' || accountType === 'all' || (accountType === 'employee' ? item.account_type === 'employee' : item.account_type === 'portal')))
  }, [data, query, status, accountType, tab])
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)), visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const createGroup = async event => { event.preventDefault(); setBusy(true); setError(''); try { await request('/api/admin/access/groups', { method: 'POST', body: JSON.stringify(groupForm) }); setCreateType(null); setGroupForm({ name: '', description: '', permission_ids: [] }); await load(); setNotice('Group created and permissions assigned.') } catch (error) { setError(error.message) } finally { setBusy(false) } }
  const createUser = async event => { event.preventDefault(); if (busy) return; setProvisionError(''); if (!userForm.group_ids.length) { setProvisionError('Select at least one permission group.'); return; } if (userForm.role === 'staff' && hasQueueAccess(data, userForm.group_ids) && !userForm.department_ids.length) { setProvisionError('Select at least one servicing department.'); return; } setBusy(true); setError(''); try { const result = await request('/api/admin/users', { method: 'POST', body: JSON.stringify(userForm) }); setCreateType(null); setUserForm({ name: '', email: '', department: '', position: '', role: 'staff', group_ids: [], department_ids: [] }); await load(); setNotice(result.warning || 'Account created and group access assigned.') } catch (error) { setProvisionError(error.message) } finally { setBusy(false) } }
  const createPolicy = async event => { event.preventDefault(); setBusy(true); setError(''); try { await request('/api/admin/access/policies', { method: 'POST', body: JSON.stringify({ name: policyForm.name, description: policyForm.description, effect: policyForm.effect, permission_id: policyForm.permission_id || null, condition: { [policyForm.match]: policyForm.rules } }) }); setCreateType(null); setPolicyForm({ name: '', description: '', effect: 'allow', permission_id: '', match: 'all', rules: [{ resource_field: 'department_id', operator: 'equals', value_source: 'user_field', user_field: 'department_id', value: '' }] }); await load(); setNotice('Policy created. Assign it from a group’s Policies tab.') } catch (error) { setError(error.message) } finally { setBusy(false) } }
  return <div className="access-management"><div className="access-title"><div><span>Administration</span><h1>Access Management</h1><p>Manage users centrally through groups, permissions, and conditional policies.</p></div>{['users', 'groups', 'policies'].includes(tab) && (tab !== 'policies' || currentUser.permissions?.includes('policies.manage')) && <button type="button" onClick={() => setCreateType(tab === 'users' ? 'user' : tab === 'groups' ? 'group' : 'policy')}><Plus size={17}/>{tab === 'users' ? 'Create employee' : tab === 'groups' ? 'Create group' : 'Create policy'}</button>}</div>
    <nav className="access-tabs" aria-label="Access management sections" role="tablist">{tabs.map(item => <button type="button" role="tab" aria-selected={tab === item} className={tab === item ? 'active' : ''} onClick={() => setTab(item)} key={item}>{item === 'audit' ? 'Audit Log' : title(item)}</button>)}</nav>
    {notice && <div className="access-feedback"><Check size={17}/>{notice}<button type="button" onClick={() => setNotice('')} aria-label="Dismiss" data-icon-button="ghost"><X size={15}/></button></div>}{error && <div className="access-feedback error" role="alert">{error}<button type="button" className="link" onClick={() => setLoadAttempt(value => value + 1)}>Try again</button></div>}
    {!data ? !error && <p>Loading access controls…</p> : <>
      {['users', 'groups'].includes(tab) && <><div className="access-toolbar"><label><Search size={17}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder={`Search ${tab}…`} aria-label={`Search ${tab}`}/></label>{tab === 'users' && <select value={accountType} onChange={event => setAccountType(event.target.value)} aria-label="Account type"><option value="all">All account types</option><option value="employee">Employees</option><option value="portal">Resident users</option></select>}<select value={status} onChange={event => setStatus(event.target.value)}><option value="all">All statuses</option><option value={tab === 'groups' ? 'enabled' : 'active'}>{tab === 'groups' ? 'Enabled' : 'Active'}</option><option value="disabled">Disabled</option></select></div><div className="access-table-wrap"><table className="access-table"><thead><tr>{tab === 'users' ? <><th>User</th><th>Account type</th><th>Role</th><th>Groups</th><th>Status</th><th>Action</th></> : <><th>Group</th><th>Members</th><th>Permissions</th><th>Status</th><th>Action</th></>}</tr></thead><tbody>{visible.map(item => tab === 'users' ? <tr key={item.id}><td><div className="access-person"><span>{item.name.slice(0, 1).toUpperCase()}</span><div><strong>{item.name}{item.id === currentUser.id ? ' (you)' : ''}</strong><small>{item.email} · EID {item.eid}</small></div></div></td><td>{item.account_type === 'portal' ? 'Resident' : 'Employee'}</td><td>{roleLabels[item.role] || title(item.role)}</td><td><div className="access-chips">{item.groups.length ? item.groups.map(group => <span key={group.id}>{group.name}</span>) : <em>{item.account_type === 'portal' ? 'Resident access' : 'No groups'}</em>}</div></td><td><b className={`access-status ${item.role === 'disabled' ? 'disabled' : 'enabled'}`}>{item.role === 'disabled' ? 'Disabled' : 'Active'}</b></td><td>{item.account_type === 'portal' ? <span>Resident account</span> : <button type="button" className="link" onClick={() => setSelectedUser(item)}>View access</button>}</td></tr> : <tr key={item.id}><td><div><strong>{item.name}</strong><small className="table-description">{item.description || 'No description'}</small></div></td><td>{item.member_count}</td><td>{item.permission_count}</td><td><b className={`access-status ${item.enabled ? 'enabled' : 'disabled'}`}>{item.enabled ? 'Enabled' : 'Disabled'}</b></td><td><button type="button" className="link" onClick={() => setSelectedGroup(item)}>Manage</button></td></tr>)}</tbody></table>{!visible.length && <p className="access-empty">No {tab} match the current filters.</p>}</div><Pager page={page} pages={pages} setPage={setPage}/></>}
      {tab === 'permissions' && <div className="permission-directory">{Object.entries(data.permissions.reduce((result, permission) => ({ ...result, [permission.category]: [...(result[permission.category] || []), permission] }), {})).map(([category, permissions]) => <section key={category}><h2>{category}</h2><div>{permissions.map(permission => <article key={permission.id}><span className="permission-icon"><KeyRound size={17}/></span><div><strong>{permission.label}{permission.sensitive ? <b>Sensitive</b> : null}</strong><p>{permission.description}</p></div></article>)}</div></section>)}</div>}
      {tab === 'policies' && <PolicyWorkspace directory={data} currentUser={currentUser} Editor={EditPolicy} describe={conditionLabel}/>}
      {tab === 'audit' && <AuditTable items={data.activity}/>} 
    </>}
    {selectedUser && <UserDialog user={selectedUser} data={data} currentUser={currentUser} onClose={() => setSelectedUser(null)} reload={load} setNotice={setNotice}/>} {selectedGroup && <GroupDialog group={selectedGroup} data={data} onClose={() => setSelectedGroup(null)} reload={load} setNotice={setNotice}/>} 
    {createType === 'group' && <Dialog title="Create group" subtitle="Users inherit every permission and policy assigned to this group." onClose={() => setCreateType(null)} wide><form className="access-dialog-body access-form" onSubmit={createGroup}><label>Group name<input required pattern="[A-Za-z][A-Za-z0-9_-]{2,79}" value={groupForm.name} onChange={event => setGroupForm({ ...groupForm, name: event.target.value })} placeholder="Staff_Support"/></label><label>Description<textarea rows="3" required value={groupForm.description} onChange={event => setGroupForm({ ...groupForm, description: event.target.value })}/></label><h3>Permissions</h3>{Object.entries(data.permissions.reduce((result, permission) => ({ ...result, [permission.category]: [...(result[permission.category] || []), permission] }), {})).map(([category, permissions]) => <section className="permission-category" key={category}><h4>{category}</h4><CheckboxList items={permissions} selected={groupForm.permission_ids} onChange={permission_ids => setGroupForm({ ...groupForm, permission_ids })} labelKey="label"/></section>)}<div className="access-actions"><button type="button" className="secondary" onClick={() => setCreateType(null)}>Cancel</button><button disabled={busy}>{busy ? 'Creating…' : 'Create group'}</button></div></form></Dialog>}
    {createType === 'user' && <Dialog title="Create employee" subtitle="Grant delegated access through one or more groups." onClose={() => setCreateType(null)}><form className="access-dialog-body access-form" onSubmit={createUser}><label>Full name<input required maxLength="160" value={userForm.name} onChange={event => setUserForm({ ...userForm, name: event.target.value })}/></label><label>Email address<input required type="email" value={userForm.email} onChange={event => setUserForm({ ...userForm, email: event.target.value })}/></label><EmployeeSelect label="Department" required placeholder="Select a department" value={userForm.department} options={employeeChoices.options?.departments} onChange={department => setUserForm({ ...userForm,department })} disabled={!employeeChoices.options}/><label>Position<input required maxLength="160" value={userForm.position} onChange={event => setUserForm({ ...userForm,position:event.target.value })}/></label>{employeeChoices.error && <p role="alert">{employeeChoices.error} <button type="button" onClick={employeeChoices.retry}>Reload employee choices</button></p>}<label>Account type<select value={userForm.role} onChange={event => setUserForm({ ...userForm, role: event.target.value })}><option value="staff">Municipal staff</option><option value="content_manager">Content manager</option><option value="it_support">IT support</option><option value="admin">Administrator</option></select></label><div><h3>Permission groups (required)</h3><p className="access-help">Select at least one group. Choose Department_Service_Staff to handle the department incoming queue.</p><CheckboxList items={data.groups.filter(group => group.enabled && !group.archived_at)} selected={userForm.group_ids} onChange={group_ids => { setProvisionError(''); setUserForm({ ...userForm, group_ids }); }}/></div><ServicingDepartments data={data} groupIds={userForm.group_ids} departmentIds={userForm.department_ids} onChange={department_ids => { setProvisionError(''); setUserForm({ ...userForm, department_ids }); }} role={userForm.role} disabled={busy}/>{provisionError && <p className="access-feedback error" role="alert">{provisionError}</p>}<div className="access-actions"><button type="button" className="secondary" onClick={() => setCreateType(null)}>Cancel</button><button disabled={busy || !employeeChoices.options}>{busy ? 'Creating…' : 'Create Employee'}</button></div></form></Dialog>}
    {createType === 'policy' && <Dialog title="Create policy" subtitle="Set exactly when a group permission is allowed or denied." onClose={() => setCreateType(null)} wide><form className="access-dialog-body access-form" onSubmit={createPolicy}><label>Policy name<input required maxLength="120" value={policyForm.name} onChange={event => setPolicyForm({ ...policyForm, name: event.target.value })}/></label><label>Description<textarea rows="3" value={policyForm.description} onChange={event => setPolicyForm({ ...policyForm, description: event.target.value })}/></label><div className="access-form-row"><label>Permission<select required value={policyForm.permission_id} onChange={event => setPolicyForm({ ...policyForm, permission_id: event.target.value })}><option value="">Select permission</option>{data.permissions.map(permission => <option key={permission.id} value={permission.id}>{permission.id}</option>)}</select></label><label>Effect<select value={policyForm.effect} onChange={event => setPolicyForm({ ...policyForm, effect: event.target.value })}><option value="allow">Allow when conditions match</option><option value="deny">Deny when conditions match</option></select></label></div><PolicyConditionBuilder form={policyForm} setForm={setPolicyForm}/><div className="access-actions"><button type="button" className="secondary" onClick={() => setCreateType(null)}>Cancel</button><button disabled={busy}>{busy ? 'Creating…' : 'Create policy'}</button></div></form></Dialog>}
  </div>
}
