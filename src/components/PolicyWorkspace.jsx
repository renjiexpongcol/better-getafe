import './PolicyWorkspace.css'
import { useEffect, useState } from 'react'
import { securityFetch } from '../services/securityFetch'

export default function PolicyWorkspace({ currentUser, Editor, describe, directory }) {
  const [data,setData] = useState(null)
  const [error,setError] = useState('')
  const [simulation,setSimulation] = useState(null)
  const [notice,setNotice] = useState('')
  const [edit,setEdit] = useState(null)
  const [grant,setGrant] = useState(null)
  const [busy,setBusy] = useState(false)
  const [attempt,setAttempt] = useState(0)
  const base = '/api/admin/policy-workspace'
  async function load(signal) {
    const response = await securityFetch(base,{signal,credentials:'include',cache:'no-store'})
    const result = await response.json().catch(() => null)
    if (signal?.aborted) return
    if (!response.ok) {
      if (response.status === 404 && result?.error === 'API endpoint not found.') {
        // Older API deployments do not yet classify /policy-workspace. The
        // existing access directory is a safe read-only compatibility source
        // for users who already have users.view; never broaden policy access.
        const permissions = new Set(currentUser.permissions || [])
        const mayViewPolicies = permissions.has('policies.manage') || permissions.has('policies.edit')
        if (mayViewPolicies && permissions.has('users.view')) {
          let legacy = directory
          if (!Array.isArray(legacy?.policies)) {
            const fallback = await securityFetch('/api/admin/access', {
              signal, credentials: 'include', cache: 'no-store',
            })
            legacy = await fallback.json().catch(() => null)
            if (!fallback.ok) legacy = null
          }
          if (signal?.aborted) return
          if (Array.isArray(legacy?.policies)) {
            const permissions = Array.isArray(legacy.permissions) ? legacy.permissions : []
            setData({
              readOnly: true,
              readOnlyReason: 'The running API has not been updated with the policy workspace endpoint. You can view policies here; editing requires the API update.',
              policies: legacy.policies.map(policy => ({
                ...policy,
                permission_label: permissions.find(permission => permission.id === policy.permission_id)?.label,
              })),
              revisions: [],
              groups: [],
            })
            return
          }
        }
        throw new Error('The running API needs an update before you can open the policy workspace.')
      }
      throw new Error(result?.error || 'Unable to load policies. Please try again.')
    }
    if (!Array.isArray(result?.policies) || !Array.isArray(result?.revisions)) throw new Error('The server returned an incomplete policy workspace.')
    setData(result)
  }
  useEffect(() => {
    const controller = new AbortController()
    setData(null)
    setError('')
    load(controller.signal).catch(e => { if (!controller.signal.aborted) setError(e.message) })
    return () => controller.abort()
  },[attempt,directory,currentUser])
  async function change(path,method,body,message) {
    setBusy(true); setError('')
    try {
      const response = await securityFetch(base + path,{method,credentials:'include',headers:{'Content-Type':'application/json','X-Requested-With':'GetafeCitizenPortal'},body:JSON.stringify(body)})
      if (!response.ok) throw new Error((await response.json()).error || 'Change failed.')
      setGrant(null); setNotice(message); await load()
    } catch(e) { setError(e.message) } finally { setBusy(false) }
  }
  return <section className="access-management policy-workspace" aria-label="Policy workspace">
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    {data?.readOnly && <p role="status">{data.readOnlyReason || 'Policies are available to view. Editing, delegation, and revision history will be enabled after the policy workflow tables are applied in Supabase.'}</p>}
    {((error && !data) || data?.readOnly) && <button type="button" style={{ justifySelf: 'start', alignSelf: 'flex-start' }} onClick={() => setAttempt(value => value + 1)}>Retry connection</button>}
    {!data && !error && <p>Loading policies…</p>}
    {data && <><div className="access-table-wrap"><table className="access-table"><thead><tr><th>Policy</th><th>Effect</th><th>Condition</th><th>Status</th><th>Actions</th></tr></thead><tbody>
    {data.policies.map(p => <tr key={p.id}><td><strong>{p.name}</strong><small className="table-description">{p.description}</small><small>{p.permission_label || 'All group permissions'}</small></td><td>{p.effect === 'allow' ? 'Allow' : 'Deny'}</td><td>{describe(p.condition_json)}</td><td><span className={p.enabled ? "access-status enabled" : "access-status disabled"}>{p.enabled?'Enabled':'Disabled'}</span></td><td><div className="policy-row-actions">
      {data.readOnly ? 'View only' : <button onClick={() => setEdit({...p,condition:p.condition_json})}>Propose change</button>}
      {data.manager && !data.readOnly && <button onClick={() => setGrant(p)}>Manage delegation</button>}
    </div></td></tr>)}</tbody></table></div>
    {!data.policies.length && <p>No policies are available within your scope.</p>}
    {grant && <form key={grant.id} className="access-form" onSubmit={e => {e.preventDefault(); const fields=Object.fromEntries(new FormData(e.currentTarget)); change('/'+encodeURIComponent(grant.id)+'/delegation','PUT',{...fields,expires_at:fields.expires_at ? new Date(fields.expires_at).toISOString() : null},'Delegation saved.')}}>
      <h3>Delegation for {grant.name}</h3>{grant.expires_at && <p>Current expiry: {new Date(grant.expires_at).toLocaleString()}</p>}
      <label>Editor group<select name="group_id" defaultValue={grant.editor_group || ''}><option value="">No delegated group</option>{data.groups.map(g=><option key={g.id} value={g.id}>{g.name.replaceAll('_',' ')}</option>)}</select></label>
      <label>Expires at (local time)<input type="datetime-local" name="expires_at"/></label>
      <label>Reason<input required name="reason" maxLength={1000}/></label>
      <div className="access-actions"><button type="button" onClick={()=>setGrant(null)}>Cancel</button><button disabled={busy}>Save delegation</button></div>
    </form>}
    {data.manager && !data.readOnly && directory && <details className="policy-test"><summary>Test access</summary><form className="access-form" onSubmit={async e=>{
      e.preventDefault()
      const fields=Object.fromEntries(new FormData(e.currentTarget))
      setSimulation(null); setError(''); setBusy(true)
      try {
        const response=await securityFetch(base+'/simulate',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({user_id:fields.user,permission:fields.permission,resource:{id:fields.resource,department_id:fields.department}})})
        const result=await response.json()
        if(!response.ok) throw new Error(result.error || 'Simulation failed.')
        setSimulation(result)
      } catch(e){setError(e.message)} finally {setBusy(false)}
    }}>
      <label>Employee<select required name="user">{directory.users.filter(u=>u.account_type==='employee').map(u=><option key={u.id} value={u.id}>{u.name} ({u.email})</option>)}</select></label>
      <label>Action<select required name="permission">{directory.permissions.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
      <label>Resource ID (optional)<input name="resource"/></label><label>Department ID (optional)<input name="department"/></label>
      <button disabled={busy}>Evaluate access</button></form>
      {simulation && <section role="status"><strong>{simulation.allowed?'Allowed':'Denied'}</strong><p>{simulation.reason}</p>{simulation.sources.map(source=><p key={source.groupId}>{source.group.replaceAll('_',' ')} · {source.policies.map(p=>p.name+' ('+(p.matched?'matched':'did not match')+')').join(', ') || 'Group grant'}</p>)}</section>}
    </details>}
    {!data.readOnly && <section className="policy-history"><h3>Revision history</h3>{!data.revisions.length && <p>No revisions submitted.</p>}
    {data.revisions.map(r=><details key={r.id}><summary>{r.proposed_value.name} · {r.status} · {new Date(r.created_at).toLocaleString()}</summary>
      <p>{r.reason}</p><table className="access-table"><thead><tr><th>Field</th><th>Previous</th><th>Proposed</th></tr></thead><tbody>
      {['name','description','effect','enabled','condition'].map(k=><tr key={k}><th>{k}</th><td>{k==='condition'?describe(r.before_value.condition_json):String(r.before_value[k])}</td><td>{k==='condition'?describe(r.proposed_value.condition):String(r.proposed_value[k])}</td></tr>)}
      </tbody></table>
      {r.status==='pending' && data.manager && r.author_id!==currentUser.id && ['publish','reject'].map(d=><button disabled={busy} key={d} onClick={()=>change('/'+encodeURIComponent(r.id)+'/review','POST',{decision:d},'Review saved.')}>{d==='publish'?'Approve and publish':'Reject'}</button>)}
      {r.status==='published' && <button onClick={()=>{const p=data.policies.find(x=>x.id===r.policy_id); if(p)setEdit({...p,...r.before_value,updated_at:p.updated_at,condition:r.before_value.condition_json})}}>Propose restoring previous version</button>}
    </details>)}</section>}</>}
    {edit && <Editor policy={edit} onClose={()=>setEdit(null)} onSaved={async()=>{setEdit(null);setNotice('Revision submitted for independent approval.');await load()}}/>}
  </section>
}
