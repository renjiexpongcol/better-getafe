import { useState } from 'react'
import { ArrowLeft, GraduationCap } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import { Accounts, Activity, Departments, Roles, System } from '../../components/school/SchoolAdmin.jsx'
import { Catalog, Grading, Learner, Records, Requests, SchoolNotices, Teacher } from '../../components/school/SchoolAcademic.jsx'
import { Documents, StaffRecords, staffPermissions } from '../../components/school/SchoolStaff.jsx'
import { Field, Load, Panel, SchoolForm } from '../../components/school/SchoolUI.jsx'
import { label, schoolApi, useSchoolData } from '../../components/school/schoolData.js'
import './School.css'

const tabs = [
  ['accounts','All users',['accounts.manage'],Accounts],
  ['administrator','Administrators',['accounts.manage'],Accounts],
  ['staff','Staff',['accounts.manage'],Accounts],
  ['teacher','Teachers',['accounts.manage'],Accounts],
  ['learner','Learners',['accounts.manage'],Accounts],
  ['departments','Departments',['departments.manage'],Departments],
  ['roles','Roles and permissions',['roles.manage'],Roles],
  ['invitations','Account invitations',['accounts.manage'],Activity],
  ['audit','Account activity',['audit.read'],Activity],
  ['archived','Archived accounts',['accounts.manage'],Accounts],
  ['system','System health',['system.health'],System],
  ['catalog','Academic catalog',['catalog.manage'],Catalog],
  ['records','Learner records',['records.read'],Records],
  ['grading','Grade approvals',['grades.review','grades.publish','grades.correct'],Grading],
  ['documents','Academic documents',['records.read'],Documents],
  ['staff-records','Department records',staffPermissions,StaffRecords],
  ['classes','Assigned classes',['classes.assigned'],Teacher],
  ['my-profile','My profile and schedule',['learner.own'],Learner],
  ['employee-profile','My school profile',[],EmployeeProfile],
  ['published','My grades',['learner.own'],Learner],
  ['attendance','My attendance',['learner.own'],Learner],
  ['announcements','Announcements and materials',['learner.own'],Learner],
  ['notices','Publish school notices',['school.publish'],SchoolNotices],
  ['requests','School requests',['requests.own','requests.support','requests.document','requests.admission'],Requests],
]

function EmployeeProfile({ role,revision }) {
  const profile = useSchoolData('profile',role.id,revision)
  return <Load state={profile}>{item => <Panel title="My school profile">
    <dl className="school-profile">{Object.entries(item).map(([key,value]) => <div key={key}>
      <dt>{key === 'employee_id' ? 'Employee ID' : label(key)}</dt><dd>{value || '—'}</dd>
    </div>)}</dl>
  </Panel>}</Load>
}

function Workspace({ workspace,roleId,setRoleId,change,revision }) {
  const [tab,setTab] = useState('overview')
  const [invitation,setInvitation] = useState(null)
  const role = workspace.role
  const nav = tabs.filter(([key, ,permissions]) => key === 'employee-profile'
    ? role.entity !== 'learner'
    : permissions.some(permission => role.permissions.includes(permission)) && (key !== 'documents' || role.permissions.includes('documents.manage')))
  const selected = nav.find(([key]) => key === tab)
  const Section = selected?.[3]
  const Dashboard = role.key === 'registrar' ? Grading : role.entity === 'learner' ? Learner : role.entity === 'teacher' ? Teacher
    : role.entity === 'administrator' ? System : nav.some(item => item[0] === 'requests') ? Requests
      : nav.some(item => item[0] === 'staff-records') ? StaffRecords : null
  return <>
    <nav className="school-nav" aria-label="School workspace">
      <button type="button" aria-current={tab === 'overview' ? 'page' : undefined} onClick={() => { setTab('overview'); setInvitation(null) }}>Dashboard</button>
      {nav.map(([key,title]) => <button key={key} type="button" aria-current={tab === key ? 'page' : undefined}
        onClick={() => { setTab(key); setInvitation(null) }}>{title}</button>)}
    </nav>
    <div className="school-workspace-content">
      <div className="school-workspace-heading">
        <div><p className="school-muted">{role.name}</p><h2>{tab === 'overview' ? 'Dashboard' : selected?.[1]}</h2></div>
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
      {Section ? <Section key={tab} role={role} revision={revision} change={change} view={tab} showInvitation={setInvitation}/>
        : Dashboard ? <Dashboard role={role} revision={revision} change={change} view="overview"/>
          : <Panel title={role.name}><p>Welcome, {workspace.name}. Choose an available workspace from the navigation.</p></Panel>}
    </div>
  </>
}

export default function School() {
  const { user,logout } = useAuth()
  const [revision,setRevision] = useState(0)
  const [roleId,setRoleId] = useState('')
  const state = useSchoolData('workspace',roleId,revision)
  const surface = import.meta.env.VITE_APP_SURFACE || 'all'
  const signedInPath = user.role === 'resident' ? '/app' : ['admin','super_admin'].includes(user.role) ? '/admin' : '/app/staff'
  const accountSettings = user.role === 'resident' ? '/app/settings' : '/app/staff/security'
  const canNavigateToAccount = surface === 'all' || (surface === 'resident' && user.role === 'resident')
  async function change(resource, body, activeRole) {
    const result = await schoolApi(resource,activeRole,body)
    setRevision(current => current + 1)
    return result
  }
  return <main className="school-page">
    <header className="school-header">
      {(surface === 'all' || (surface === 'resident' && signedInPath === '/app') || (surface === 'admin' && signedInPath === '/admin')) &&
        <Link to={signedInPath}><ArrowLeft size={17} aria-hidden="true"/> Better Getafe</Link>}
      <div><GraduationCap size={36} aria-hidden="true"/><h1>School Management</h1></div>
      {canNavigateToAccount && <Link to={accountSettings}>Account settings</Link>}
      <button type="button" className="school-signout" onClick={() => void logout()}>Sign out</button>
    </header>
    <div className="school-main">
      {state.error ? <Panel title="School access">
        <p role="alert" className="school-error">{state.error}</p>
        {roleId && <button type="button" className="ui-button ui-button--outline" onClick={() => setRoleId('')}>Choose an available role</button>}
        <button type="button" className="ui-button ui-button--outline" onClick={() => setRevision(value => value + 1)}>Retry</button>
      </Panel> : <Load state={state}>{workspace => workspace.role
        ? <div className="school-workspace"><Workspace key={workspace.role.id} workspace={workspace} roleId={roleId} setRoleId={setRoleId}
          change={(resource,body) => change(resource,body,workspace.role.id)} revision={revision}/></div>
        : <div className="school-stack">
          {workspace.bootstrap && <Panel title="Set up school administration">
            <p>Use a municipal super administrator account with authenticator MFA to create the first school administrator.</p>
            <SchoolForm button="Set up school administration" submit={() => change('bootstrap',{})}/>
          </Panel>}
          {workspace.activationAvailable && <Panel title="Accept a school invitation">
            <p>Sign in with the email on your invitation, then enter the one-time code issued by your school administrator.</p>
            <SchoolForm button="Accept invitation" submit={body => change('activate',body)}>
              <Field name="token" title="Invitation code"/>
            </SchoolForm>
          </Panel>}
        </div>}</Load>}
    </div>
  </main>
}
