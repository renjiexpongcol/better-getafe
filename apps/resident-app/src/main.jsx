import React from 'react'
import { createRoot } from 'react-dom/client'
import '@getafe/design-system/tokens.css'
import { ApiError, apiRequest } from './api.js'
import { getUsableUser, missingAuthConfig, userManager } from './auth.js'
import './resident-app.css'

const purposes = {
  profile: 'resident-self-service',
  applications: 'resident-self-service',
  consents: 'resident-self-service',
}

const normalizeGrant = (grant) => ({
  grantId: grant.grantId || grant.grant_id,
  applicationId: grant.applicationId || grant.application_id,
  applicationName: grant.applicationName || grant.application_name,
  purposeCode: grant.purposeCode || grant.purpose_code,
  purposeDescription: grant.purposeDescription || grant.purpose_description,
  revocable: grant.revocable,
  active: grant.access_active ?? grant.active ?? false,
  fields: grant.fields || [],
})

function App() {
  const [user, setUser] = React.useState(null)
  const [profile, setProfile] = React.useState(null)
  const [applications, setApplications] = React.useState([])
  const [grants, setGrants] = React.useState([])
  const [etag, setEtag] = React.useState(null)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState('')
  const [notice, setNotice] = React.useState('')
  const [preferredName, setPreferredName] = React.useState('')
  const [editing, setEditing] = React.useState(false)

  const loadData = React.useCallback(async (activeUser) => {
    setLoading(true)
    setError('')
    try {
      const [me, apps, permissions] = await Promise.all([
        apiRequest(activeUser, '/residents/me', { purpose: purposes.profile }),
        apiRequest(activeUser, '/applications', { purpose: purposes.applications }),
        apiRequest(activeUser, '/consents', { purpose: purposes.consents }),
      ])
      setProfile(me.data)
      setPreferredName(me.data.preferredName || '')
      setEtag(me.etag)
      setApplications(apps.data.applications || [])
      setGrants((permissions.data.grants || []).map(normalizeGrant))
    } catch (cause) {
      const detail = cause instanceof ApiError && cause.status === 403
        ? 'This client is not yet approved for one or more resident self-service permissions. Ask the Getafe Pass administrator to review its scopes and processing purpose.'
        : cause.message || 'Could not load your Getafe Pass information.'
      setError(detail)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    if (missingAuthConfig.length) return
    let active = true
    const initialize = async () => {
      try {
        if (window.location.search.includes('code=') || window.location.search.includes('error=')) {
          await userManager.signinRedirectCallback()
          window.history.replaceState({}, document.title, window.location.pathname)
        }
        const current = await getUsableUser()
        if (!active) return
        setUser(current)
        if (current) await loadData(current)
      } catch {
        if (active) setError('Sign in could not be completed. Please try again.')
      }
    }
    initialize()
    return () => { active = false }
  }, [loadData])

  const signIn = () => userManager?.signinRedirect()
  const signOut = async () => {
    setUser(null); setProfile(null); setApplications([]); setGrants([])
    await userManager?.signoutRedirect()
  }

  const savePreferredName = async (event) => {
    event.preventDefault()
    if (!user || !etag) return
    setLoading(true); setError(''); setNotice('')
    try {
      const result = await apiRequest(user, '/residents/me', {
        method: 'PATCH',
        headers: { 'If-Match': etag },
        purpose: purposes.profile,
        body: JSON.stringify({ preferredName: preferredName.trim() || null }),
      })
      setProfile((current) => ({ ...current, ...result.data }))
      setEtag(result.etag || etag)
      setEditing(false); setNotice('Your preferred name was saved.')
    } catch (cause) {
      if (cause.status === 412) {
        setError('Your profile changed in another session. Reload your profile before saving again.')
      } else setError(cause.message || 'Your preferred name could not be saved.')
    } finally { setLoading(false) }
  }

  const revokeGrant = async (grantId) => {
    if (!user) return
    setError(''); setNotice('')
    try {
      await apiRequest(user, '/consents/revoke', { method: 'POST', body: JSON.stringify({ grantId }) })
      setGrants((items) => items.map((grant) => grant.grantId === grantId ? { ...grant, active: false } : grant))
      setNotice('Permission revoked.')
    } catch (cause) { setError(cause.message || 'That permission could not be revoked.') }
  }

  if (missingAuthConfig.length) return <SetupNotice missing={missingAuthConfig} />

  return <main className="resident-shell">
    <header className="topbar">
      <a className="brand" href="#overview" aria-label="Getafe Pass home"><span className="brand-mark">G</span><span><strong>Getafe Pass</strong><small>Resident services</small></span></a>
      {user && <button className="button button-quiet" onClick={signOut}>Sign out</button>}
    </header>

    {!user ? <section className="welcome" id="overview">
      <div className="welcome-copy"><p className="eyebrow">ONE RESIDENT. MANY SERVICES.</p><h1>Your services,<br /><em>all in one place.</em></h1><p>Use your Getafe Pass to access municipal services and manage the information you choose to share.</p>
        <button className="button button-primary" onClick={signIn}>Sign in with Getafe Pass <span aria-hidden="true">&rarr;</span></button>
        <p className="small-note">Your sign-in is handled securely by the municipal identity provider.</p>
      </div><div className="welcome-art" aria-hidden="true"><div className="sun"></div><div className="hill hill-back"></div><div className="hill hill-front"></div><div className="art-card"><span className="brand-mark">G</span><span><b>GETAFE PASS</b><small>Municipality of Getafe</small></span><span className="art-check">✓</span></div></div>
    </section> : <>
      <section className="dashboard-heading" id="overview"><div><p className="eyebrow">RESIDENT DASHBOARD</p><h1>Welcome{profile?.preferredName ? `, ${profile.preferredName}` : ''}</h1><p>Your Getafe Pass information and connected municipal services.</p></div><span className="status-pill"><i></i> Signed in</span></section>
      {error && <div className="alert alert-error" role="alert"><strong>We couldn’t complete that.</strong><span>{error}</span>{error.includes('changed in another session') && <button className="text-button" onClick={() => loadData(user)}>Reload profile</button>}</div>}
      {notice && <div className="alert alert-success" role="status">{notice}</div>}
      {loading && <div className="loading" role="status"><span className="spinner"></span> Loading your information…</div>}
      <div className="dashboard-grid">
        <section className="panel pass-panel"><div className="panel-heading"><div><p className="eyebrow">YOUR DIGITAL IDENTITY</p><h2>Getafe Pass</h2></div><span className="verified-badge">Account</span></div>
          {profile ? <><p className="resident-name">{profile.preferredName || profile.name || 'Resident'}</p><p className="muted">{profile.name && profile.preferredName ? profile.name : 'Your verified profile details are protected.'}</p><div className="pass-number"><span>GETAFE PASS ID</span><strong>{profile.getafePassId || 'Not assigned'}</strong></div>{etag ? <button className="text-button" onClick={() => setEditing(!editing)} aria-expanded={editing}>{editing ? 'Cancel edit' : 'Update preferred name'}</button> : <p className="small-note">Profile changes are not enabled for this application.</p>}
            {editing && <form className="edit-form" onSubmit={savePreferredName}><label htmlFor="preferred-name">Preferred name</label><div className="form-row"><input id="preferred-name" value={preferredName} maxLength={100} onChange={(event) => setPreferredName(event.target.value)} /><button className="button button-primary" disabled={loading}>Save</button></div><small>Only your preferred name can be changed here. Other identity changes require review.</small></form>}
          </> : <p className="muted">Your profile is not available yet.</p>}
        </section>
        <section className="panel"><div className="panel-heading"><div><p className="eyebrow">ACCESS</p><h2>Connected services</h2></div><span className="count-badge">{applications.length}</span></div><p className="section-help">Municipal applications approved to use Getafe Pass.</p>
          {applications.length ? <ul className="service-list">{applications.map((app) => <li key={app.applicationId || app.id}><span className="service-icon">{(app.applicationName || app.name || 'S').slice(0, 1)}</span><span><strong>{app.applicationName || app.name}</strong><small>{app.departmentName || 'Municipal service'}</small></span><span className="row-arrow" aria-hidden="true">↗</span></li>)}</ul> : <EmptyState text="No connected services are available for this account yet." />}
        </section>
        <section className="panel permissions-panel"><div className="panel-heading"><div><p className="eyebrow">YOUR CHOICE</p><h2>Data permissions</h2></div><span className="count-badge">{grants.filter((grant) => grant.active).length}</span></div><p className="section-help">Review and revoke optional permissions you have granted.</p>
          {grants.length ? <ul className="grant-list">{grants.map((grant) => <li key={grant.grantId}><div><strong>{grant.applicationName}</strong><small>{grant.purposeDescription || grant.purposeCode}</small><span className={grant.active ? 'grant-state active' : 'grant-state'}>{grant.active ? 'Active' : 'Revoked'}</span></div>{grant.active && grant.revocable && <button className="button button-outline" onClick={() => revokeGrant(grant.grantId)}>Revoke</button>}</li>)}</ul> : <EmptyState text="There are no optional data permissions to manage." />}
        </section>
      </div>
      <footer className="privacy-note"><span aria-hidden="true">◈</span><p><strong>Your information stays protected.</strong> Services receive only approved information for their stated purpose. Getafe Pass does not replace the Philippine National ID.</p><a href="mailto:support@getafe.gov.ph">Get help</a></footer>
    </>}
  </main>
}

function EmptyState({ text }) { return <div className="empty-state"><span aria-hidden="true">○</span><p>{text}</p></div> }
function SetupNotice({ missing }) { const names = { authority: 'VITE_GETAFE_PASS_ISSUER', clientId: 'VITE_GETAFE_PASS_CLIENT_ID', redirectUri: 'VITE_GETAFE_PASS_REDIRECT_URI', postLogoutRedirectUri: 'VITE_GETAFE_PASS_POST_LOGOUT_URI', apiUrl: 'VITE_GETAFE_PASS_API_URL' }; return <main className="setup-screen"><div className="setup-card"><span className="brand-mark">G</span><p className="eyebrow">GETAFE PASS</p><h1>Portal setup required</h1><p>This resident portal needs its approved identity-provider and API settings before sign-in can be enabled.</p><details><summary>Required public environment settings</summary><ul>{missing.map((key) => <li key={key}><code>{names[key]}</code></li>)}</ul></details><p className="small-note">Do not put client secrets or service credentials in browser settings.</p></div></main> }

createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>)
