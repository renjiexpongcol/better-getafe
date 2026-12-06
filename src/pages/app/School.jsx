import { lazy, Suspense, useState } from 'react'
import {
  Activity as ActivityIcon, Archive, ArrowLeft, Bell, BookOpen, Building2, CalendarDays, ChevronDown, ClipboardCheck,
  ClipboardList, FileText, GraduationCap, LayoutDashboard, LogOut, Mail, Menu, Presentation, Settings, ShieldCheck,
  UserCog, UserRound, Users,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import ModalDialog from '../../components/ModalDialog.jsx'
import StableAvatar from '../../components/StableAvatar.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { Accounts, Activity, Departments, Roles, System } from '../../components/school/SchoolAdmin.jsx'
import { Catalog, Grading, Learner, Records, Requests, SchoolNotices, Teacher } from '../../components/school/SchoolAcademic.jsx'
import { Documents, StaffRecords, staffPermissions } from '../../components/school/SchoolStaff.jsx'
import { Load, Panel, SchoolForm } from '../../components/school/SchoolUI.jsx'
import { label, schoolApi, useSchoolData } from '../../components/school/schoolData.js'
import { loginDestination } from '../../authNavigation.js'
import './School.css'

const StaffAccount = lazy(() => import('../../components/StaffAccount.jsx'))

const navigationGroups = [
  ['Main', [
    ['overview','Dashboard',[],null,LayoutDashboard],
    ['my-profile','My profile and schedule',['learner.own'],Learner,UserRound],
    ['employee-profile','My school profile',[],EmployeeProfile,UserRound],
  ]],
  ['Academics', [
    ['catalog','Academic catalog',['catalog.manage'],Catalog,BookOpen],
    ['records','Learner records',['records.read'],Records,GraduationCap],
    ['grading','Grade approvals',['grades.review','grades.publish','grades.correct'],Grading,ClipboardCheck],
    ['documents','Academic documents',['records.read','documents.manage'],Documents,FileText],
    ['staff-records','Department records',staffPermissions,StaffRecords,FileText],
    ['classes','Assigned classes',['classes.assigned'],Teacher,Presentation],
    ['published','My grades',['learner.own'],Learner,ClipboardCheck],
    ['attendance','My attendance',['learner.own'],Learner,CalendarDays],
  ]],
  ['School services', [
    ['announcements','Announcements and materials',['learner.own'],Learner,Bell],
    ['notices','Publish school notices',['school.publish'],SchoolNotices,Bell],
    ['requests','School requests',['requests.own','requests.support','requests.document','requests.admission'],Requests,ClipboardList],
  ]],
  ['User management', [
    ['accounts','All users',['accounts.manage'],Accounts,Users],
    ['administrator','Administrators',['accounts.manage'],Accounts,ShieldCheck],
    ['staff','Staff',['accounts.manage'],Accounts,UserCog],
    ['teacher','Teachers',['accounts.manage'],Accounts,Presentation],
    ['learner','Learners',['accounts.manage'],Accounts,GraduationCap],
    ['invitations','Account invitations',['accounts.manage'],Activity,Mail],
    ['archived','Archived accounts',['accounts.manage'],Accounts,Archive],
  ]],
  ['Administration', [
    ['departments','Departments',['departments.manage'],Departments,Building2],
    ['roles','Roles and permissions',['roles.manage'],Roles,ShieldCheck],
    ['audit','Account activity',['audit.read'],Activity,ActivityIcon],
    ['system','System health',['system.health'],System,ActivityIcon],
  ]],
]

function EmployeeProfile({ role,revision }) {
  const profile = useSchoolData('profile',role.id,revision)
  return <Load state={profile}>{item => <Panel title="My school profile">
    <dl className="school-profile">{Object.entries(item).map(([key,value]) => <div key={key}>
      <dt>{key === 'employee_id' ? 'Employee ID' : label(key)}</dt><dd>{value || '—'}</dd>
    </div>)}</dl>
  </Panel>}</Load>
}

function canOpenSection([key, ,permissions],role) {
  if (key === 'overview') return true
  if (key === 'employee-profile') return role.entity !== 'learner'
  if (key === 'documents') return permissions.every(permission => role.permissions.includes(permission))
  return permissions.some(permission => role.permissions.includes(permission))
}

function SchoolNavigation({ groups,tab,onSelect }) {
  return <>
    <div className="school-sidebar-brand">
      <img src="/assets/getafe-seal.png" alt="" width="40" height="40" />
      <div>School Portal<small>Municipality of Getafe</small></div>
    </div>
    <nav className="school-nav" aria-label="School workspace">
      {groups.map(([group,items]) => <div key={group}>
        <p>{group}</p>
        <ul>{items.map(([key,title,,,Icon]) => <li key={key}>
          <button type="button" aria-current={tab === key ? 'page' : undefined} onClick={() => onSelect(key)}>
            <Icon size={17} aria-hidden="true" />{title}
          </button>
        </li>)}</ul>
      </div>)}
    </nav>
  </>
}

function WorkspaceAccount({ user,roleName,backPath,settingsPath,logout }) {
  const [pending,setPending] = useState(false)
  const [error,setError] = useState('')
  const name = user.name?.trim() || user.email || 'Account'
  const initials = name.split(/\s+/).slice(0,2).map(part => part[0]).join('').toUpperCase()

  async function signOut() {
    setPending(true)
    setError('')
    const result = await logout()
    if (!result.ok) {
      setError(result.error)
      setPending(false)
    }
  }

  return <>
    <button type="button" className="school-account-trigger" popoverTarget="school-account-actions" data-icon-button="ghost"
      aria-label={`Account options for ${name}`}>
      <span className="school-account-avatar" aria-hidden="true"><StableAvatar src={user.avatar_url} initials={initials} /></span>
      <span className="school-account-name">{name}</span>
      <ChevronDown size={15} aria-hidden="true" />
    </button>
    <div className="school-account-popover" id="school-account-actions" popover="auto">
      <div className="school-account-identity">
        <strong>{name}</strong>
        <span>{roleName}</span>
      </div>
      {backPath && <Link className="school-account-back" to={backPath}><ArrowLeft size={17} aria-hidden="true" />Better Getafe</Link>}
      {settingsPath && <Link to={settingsPath}><Settings size={17} aria-hidden="true" />Account settings</Link>}
      <button type="button" onClick={signOut} disabled={pending}>
        <LogOut size={17} aria-hidden="true" />{pending ? 'Signing out…' : 'Sign out'}
      </button>
      {error && <p role="alert" className="school-error">{error}</p>}
    </div>
  </>
}

function Workspace({ workspace,roleId,setRoleId,change,revision,backPath,accountControls }) {
  const [tab,setTab] = useState('overview')
  const [invitation,setInvitation] = useState(null)
  const [navigationOpen,setNavigationOpen] = useState(false)
  const role = workspace.role
  const groups = navigationGroups.map(([group,items]) => [group,items.filter(item => canOpenSection(item,role))])
    .filter(([,items]) => items.length)
  const nav = groups.flatMap(([,items]) => items)
  const [activeTab,title,,Section] = nav.find(([key]) => key === tab) || nav[0]
  const Dashboard = role.key === 'registrar' ? Grading : role.entity === 'learner' ? Learner : role.entity === 'teacher' ? Teacher
    : role.entity === 'administrator' ? System : nav.some(item => item[0] === 'requests') ? Requests
      : nav.some(item => item[0] === 'staff-records') ? StaffRecords : null
  function selectSection(key) {
    setTab(key)
    setInvitation(null)
    setNavigationOpen(false)
    if (key !== activeTab) window.scrollTo(0,0)
  }
  return <div className="school-workspace">
    <aside className="school-sidebar school-sidebar-desktop">
      <SchoolNavigation groups={groups} tab={activeTab} onSelect={selectSection} />
    </aside>
    <div className="school-workspace-main">
      <header className="school-workspace-header">
        <div className="school-toolbar-title">
          <button type="button" className="school-menu-toggle" aria-label="Open school navigation" aria-haspopup="dialog" aria-expanded={navigationOpen}
            onClick={() => setNavigationOpen(true)}><Menu size={21} aria-hidden="true" /></button>
          {backPath && <Link className="school-toolbar-back" to={backPath}><ArrowLeft size={16} aria-hidden="true" />Better Getafe</Link>}
          <div className="school-toolbar-heading">
            <span aria-hidden="true"><GraduationCap size={21} /></span>
            <h1>School Management</h1>
          </div>
        </div>
        {accountControls}
      </header>
      <div className="school-workspace-content">
        <div className="school-workspace-heading">
          <div><p className="school-muted">{role.name}</p><h2>{title}</h2></div>
          {workspace.roles.length > 1 && <label className="school-field"><span>Active role</span>
            <select value={roleId || role.id} onChange={event => setRoleId(event.target.value)}>
              {workspace.roles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>}
        </div>
        {invitation && <Panel title="Invitation code">
          <p>Share this code privately with the invitee. They must sign in using the invitation email before entering it. This code expires on {new Date(invitation.expires_at).toLocaleDateString('en-PH',{ timeZone:'Asia/Manila' })}.</p>
          <label className="school-field"><span>One-time code</span><input readOnly value={invitation.token} onFocus={event => event.target.select()}/></label>
          <button className="ui-button ui-button--outline" type="button" onClick={() => setInvitation(null)}>Close invitation</button>
        </Panel>}
        {Section ? <Section key={activeTab} role={role} revision={revision} change={change} view={activeTab} showInvitation={setInvitation}/>
          : Dashboard ? <Dashboard role={role} revision={revision} change={change} view="overview"/>
            : <Panel title={role.name}><p>Welcome, {workspace.name}. Choose an available workspace from the navigation.</p></Panel>}
      </div>
    </div>
    {navigationOpen && <ModalDialog label="School navigation" backdropClass="school-drawer-layer" surface={false}
      guardUnsavedChanges={false} onClose={() => setNavigationOpen(false)}>
      <div className="school-sidebar school-sidebar-drawer">
        <SchoolNavigation groups={groups} tab={activeTab} onSelect={selectSection} />
      </div>
    </ModalDialog>}
  </div>
}

function SchoolInvitation({ email, accept }) {
  const [error, setError] = useState(null)
  const [pending, setPending] = useState(false)

  async function submit(event) {
    event.preventDefault()
    if (pending) return
    const field = event.currentTarget.elements.namedItem('token')
    const token = field.value.trim().toLowerCase()
    if (!/^[a-f0-9]{64}$/.test(token)) {
      setError({ field: true, message: 'Paste the full 64-character invitation code.' })
      field.focus()
      return
    }
    setError(null)
    setPending(true)
    try {
      await accept(token)
    } catch (failure) {
      const rejectedCode = failure.status === 404 || failure.status === 422
      setError({ field: rejectedCode, message: failure.message })
      if (rejectedCode) field.focus()
      setPending(false)
    }
  }

  return <section className="school-panel school-invitation" aria-labelledby="school-invitation-title">
    <span className="school-invitation-icon"><Mail size={23} aria-hidden="true" /></span>
    <h2 id="school-invitation-title">Accept a school invitation</h2>
    <p className="school-muted">Use the code from your school administrator to link your Better Getafe account to the school portal.</p>
    <p className="school-invitation-account"><span>Signed in as</span><strong>{email}</strong></p>
    <form className="school-invitation-form" onSubmit={submit} noValidate>
      <label className="school-field" htmlFor="school-invitation-code">Invitation code
        <input id="school-invitation-code" name="token" type="text" required readOnly={pending}
          placeholder="Paste your invitation code" autoComplete="off" autoCapitalize="none" spellCheck={false}
          aria-invalid={error?.field || undefined} aria-describedby={error?.field ? 'school-invitation-error' : 'school-invitation-hint'}
          onChange={() => { if (error) setError(null) }} />
      </label>
      {!error?.field && <p id="school-invitation-hint" className="school-invitation-hint">Use the full 64-character code from your invitation.</p>}
      {error && <p id="school-invitation-error" role="alert" className="school-invitation-error">{error.message}</p>}
      <button type="submit" className="ui-button ui-button--primary" disabled={pending}>
        {pending ? 'Accepting invitation…' : 'Accept invitation'}
      </button>
    </form>
    <p className="school-invitation-help">Need a new code? Ask your school administrator.</p>
  </section>
}

export default function School() {
  const { user,logout } = useAuth()
  const [revision,setRevision] = useState(0)
  const [roleId,setRoleId] = useState('')
  const [showSecurity,setShowSecurity] = useState(false)
  const [signingOut,setSigningOut] = useState(false)
  const [signOutError,setSignOutError] = useState('')
  const state = useSchoolData('workspace',roleId,revision)
  const surface = import.meta.env.VITE_APP_SURFACE || 'all'
  const signedInPath = user.role === 'resident' ? '/app' : ['admin','super_admin'].includes(user.role) ? '/admin' : '/app/staff'
  const backPath = surface === 'all' || (surface === 'resident' && signedInPath === '/app') || (surface === 'admin' && signedInPath === '/admin') ? signedInPath : null
  const settingsPath = surface === 'all' || (surface === 'resident' && user.role === 'resident')
    ? user.role === 'resident' ? '/app/settings' : '/app/staff/security'
    : null
  async function change(resource, body, activeRole) {
    const result = await schoolApi(resource,activeRole,body)
    setRevision(current => current + 1)
    return result
  }
  async function signInAgain() {
    setSigningOut(true)
    setSignOutError('')
    const result = await logout()
    if (result.ok) window.location.replace(loginDestination('/app/school'))
    else {
      setSignOutError(result.error)
      setSigningOut(false)
    }
  }
  const workspace = state.data
  if (!showSecurity && workspace?.role) return <main className="school-page">
    <Workspace key={workspace.role.id} workspace={workspace} roleId={roleId} setRoleId={setRoleId} backPath={backPath}
      change={(resource,body) => change(resource,body,workspace.role.id)} revision={revision}
      accountControls={<WorkspaceAccount user={user} roleName={workspace.role.name} backPath={backPath} settingsPath={settingsPath} logout={logout} />}/>
  </main>
  return <main className="school-page">
    <header className="school-header">
      <div className="school-heading"><GraduationCap size={30} aria-hidden="true"/><h1>School Management</h1></div>
      <nav className="school-header-links" aria-label="Account navigation">
        {backPath && <Link to={backPath}><ArrowLeft size={17} aria-hidden="true" />Better Getafe</Link>}
        {settingsPath && <Link to={settingsPath}>Account settings</Link>}
        <button type="button" className="school-signout" onClick={() => void logout()}>Sign out</button>
      </nav>
    </header>
    <div className="school-main">
      {showSecurity ? <div className="school-entry school-stack">
        <button type="button" className="ui-button ui-button--outline" onClick={() => {
          setShowSecurity(false)
          setRevision(value => value + 1)
        }}>Back to School Management</button>
        <Suspense fallback={<p role="status">Loading account security…</p>}><StaffAccount module="security" /></Suspense>
      </div> : state.error ? <Panel title="School access">
        <p role="alert" className="school-error">{state.error}</p>
        {roleId && <button type="button" className="ui-button ui-button--outline" onClick={() => setRoleId('')}>Choose an available role</button>}
        <button type="button" className="ui-button ui-button--outline" onClick={() => setRevision(value => value + 1)}>Retry</button>
      </Panel> : <Load state={state}>{workspace => <div className="school-stack school-entry">
          {workspace.accessRequirement === 'enroll-authenticator' && <Panel title="Set up your authenticator">
            <p className="school-muted">School administrators need authenticator verification. Enable it in Account Security and save your recovery codes.</p>
            <div className="school-form-actions">
              {user.role === 'resident'
                ? <Link className="ui-button ui-button--primary" to="/app" state={{ openSettingsModal: true, settingsCategory: 'security' }}>Open account security</Link>
                : <button type="button" className="ui-button ui-button--primary" onClick={() => setShowSecurity(true)}>Open account security</button>}
            </div>
          </Panel>}
          {workspace.accessRequirement === 'verify-authenticator' && <Panel title="Verify your sign-in">
            <p className="school-muted">Sign in again and enter the code from your authenticator. You’ll return to School Management after verification.</p>
            <div className="school-form-actions">
              <button type="button" className="ui-button ui-button--primary" onClick={signInAgain} disabled={signingOut}>
                {signingOut ? 'Signing out…' : 'Sign in again'}
              </button>
              {signOutError && <p role="alert" className="school-error">{signOutError}</p>}
            </div>
          </Panel>}
          {workspace.bootstrap && <Panel title="Set up school administration">
            <p className="school-muted">Set up the first school administrator using your verified municipal account.</p>
            <SchoolForm button="Set up school administration" submit={() => change('bootstrap',{})}/>
          </Panel>}
          {workspace.activationAvailable && <SchoolInvitation email={user.email} accept={token => change('activate',{token})} />}
        </div>}</Load>}
    </div>
  </main>
}
