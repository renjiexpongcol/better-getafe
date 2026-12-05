import { useState } from 'react'
import { Field, Load, Panel, Rows, SchoolForm } from './SchoolUI.jsx'
import { entities, label, names, option, options, shortDate, useSchoolData } from './schoolData.js'

const statuses = ['active','suspended','inactive','archived']
const formatStatus = status => status === 'pending' ? 'Pending activation' : label(status)
const roleOptions = roles => roles.filter(role => role.delegable).map(role => option(role.id,role.name))

export function Accounts({ role, revision, change, view, showInvitation }) {
  const accounts = useSchoolData('accounts',role.id,revision)
  const roleData = useSchoolData('roles',role.id,revision)
  const departments = useSchoolData('departments',role.id,revision)
  const [entity,setEntity] = useState('')
  const [accountId,setAccountId] = useState('')
  const mayManageRoles = role.permissions.includes('roles.manage')
  return <Load state={accounts}>{items => <Load state={roleData}>{({ roles,assignments }) => <Load state={departments}>{depts => {
    const visible = items.filter(item => view === 'archived' ? item.status === 'archived' : item.status !== 'archived' && (view === 'accounts' || item.entity === view))
    const selected = items.find(item => item.id === accountId)
    const assigned = roles.filter(item => assignments.some(grant => grant.account_id === accountId && grant.role_id === item.id))
    return <div className="school-stack">
      <Panel title={view === 'archived' ? 'Archived accounts' : view === 'accounts' ? 'All users' : label(view) + ' accounts'}>
        <Rows items={visible} columns={[
          ['Name','full_name'],['Email','email'],['Entity',row => label(row.entity)],['Status',row => formatStatus(row.status)],
          ['Action',row => <button type="button" className="school-text-button" onClick={() => setAccountId(row.id)}>Manage</button>],
        ]}/>
      </Panel>
      {selected && <Panel title={'Manage ' + selected.full_name}>
        <div className="school-stack">
          <SchoolForm key={selected.id + selected.status} button="Update status" submit={body => change('account-change',{ ...body,accountId,action:'status' })}>
            <Field name="status" choices={options(statuses)} initial={selected.status}/>
          </SchoolForm>
          {selected.status === 'pending' && <SchoolForm button="Issue new invitation" submit={() => change('account-change',{accountId,action:'invite'})} onSuccess={result => showInvitation(result.invitation)} />}
          {selected.entity !== 'learner' && <SchoolForm button="Change department" submit={body => change('account-change',{...body,accountId,action:'department'})}>
            <Field name="departmentId" title="Department" choices={names(depts)}/>
          </SchoolForm>}
          {selected.entity !== 'learner' && <EmployeeEditor accountId={accountId} roleId={role.id} revision={revision} change={change}/>}
          {mayManageRoles && <>
            <SchoolForm button="Assign role" submit={body => change('account-change',{ ...body,accountId,action:'grant' })}>
              <Field name="roleId" title="Additional role" choices={roleOptions(roles.filter(item => !assigned.includes(item) && (item.entity === selected.entity || (item.entity === 'staff' && selected.entity !== 'learner'))))}/>
            </SchoolForm>
            {assigned.length > 0 && <SchoolForm button="Remove role" submit={body => change('account-change',{ ...body,accountId,action:'remove' })}>
              <Field name="roleId" title="Assigned role" choices={roleOptions(assigned)}/>
            </SchoolForm>}
          </>}
        </div>
      </Panel>}
      {view !== 'archived' && <Panel title="Create school account">
        <label className="school-field"><span>User entity</span><select value={entity} onChange={event => setEntity(event.target.value)}>
          <option value="">Choose an entity</option>
          {options(entities).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        {entity && <SchoolForm key={entity} button="Create account and invitation" submit={body => change('accounts',{ ...body,entity })} reset onSuccess={result => showInvitation(result.invitation)}>
          <Field name="name" title="Full name"/>
          <Field name="email" type="email" title="Sign-in email"/>
          <Field name="roleId" title="Initial role" choices={roleOptions(roles.filter(role => role.entity === entity))}/>
          {entity === 'learner' ? <>
            <Field name="studentId" title="Student ID"/>
            <Field name="lrn" title="Learner Reference Number" optional/>
            <Field name="guardian" title="Parent or guardian" optional/>
          </> : <>
            <Field name="departmentId" title="Department" choices={names(depts)} optional={entity === 'administrator'}/>
            <Field name="employeeId" title="Employee ID" optional={entity !== 'teacher'}/>
            {entity === 'teacher' && <Field name="employmentStatus" title="Employment status"/>}
          </>}
          <Field name="contact" title="Contact information" optional/>
        </SchoolForm>}
      </Panel>}
    </div>
  }}</Load>}</Load>}</Load>
}

function EmployeeEditor({ accountId,roleId,revision,change }) {
  const data = useSchoolData('employee?accountId=' + encodeURIComponent(accountId),roleId,revision)
  return <Load state={data}>{item => <SchoolForm key={accountId} button="Save employee profile" submit={body => change('employee',{...body,accountId})}>
    <Field name="name" title="Full name" initial={item.full_name}/>
    <Field name="employeeId" title="Employee ID" initial={item.employee_id} optional={item.entity !== 'teacher'}/>
    <Field name="contact" title="Contact information" initial={item.contact} optional/>
    {item.entity === 'teacher' && <Field name="employmentStatus" title="Employment status" initial={item.employment_status}/>}
  </SchoolForm>}</Load>
}

export function Roles({ role, revision, change }) {
  const data = useSchoolData('roles',role.id,revision)
  const departments = useSchoolData('departments',role.id,revision)
  const [roleId,setRoleId] = useState('')
  const excluded = ['roles.manage','academic.delegate','accounts.manage','learner.own','requests.own']
  return <Load state={data}>{({ roles,permissions }) => <Load state={departments}>{depts => {
    const current = roles.find(item => item.id === roleId)
    return <div className="school-stack">
      <Panel title="Roles and permissions">
        <Rows items={roles} columns={[
          ['Role','name'],['Entity',row => label(row.entity)],['Permissions',row => row.permissions.join(', ') || 'None assigned'],
          ['Action',row => !row.key && row.delegable && <button className="school-text-button" type="button" onClick={() => setRoleId(row.id)}>Edit</button>],
        ]}/>
      </Panel>
      <Panel title={current ? 'Edit staff role' : 'Create staff role'}>
        {current && <button type="button" className="school-text-button" onClick={() => setRoleId('')}>Create another role</button>}
        <SchoolForm key={roleId} button="Save staff role" submit={(body,form) => change('roles',{
          id:current?.id,name:body.name,departmentId:current?.department_id ?? body.departmentId,
          permissions:new FormData(form).getAll('permission'),
        })}>
          <Field name="name" title="Role name" initial={current?.name}/>
          {!current && <Field name="departmentId" title="Department" choices={names(depts)}/>}
          <fieldset className="school-permissions"><legend>Permissions</legend>
            {permissions.filter(item => !excluded.includes(item) && (role.permissions.includes('academic.delegate') || role.permissions.includes(item))).map(item =>
              <label className="school-checkbox" key={item}><input type="checkbox" name="permission" value={item} defaultChecked={current?.permissions.includes(item)}/>{item}</label>)}
          </fieldset>
        </SchoolForm>
      </Panel>
    </div>
  }}</Load>}</Load>
}

export function Departments({ role,revision,change }) {
  const data = useSchoolData('departments',role.id,revision)
  const [department,setDepartment] = useState(null)
  return <Load state={data}>{items => <div className="school-stack">
    <Panel title="Departments"><Rows items={items} columns={[['Department','name'],['Action',row =>
      <button className="school-text-button" type="button" onClick={() => setDepartment(row)}>Edit</button>]]}/></Panel>
    <Panel title={department ? 'Rename department' : 'Create department'}>
      {department && <button type="button" className="school-text-button" onClick={() => setDepartment(null)}>Create another department</button>}
      <SchoolForm key={department?.id || 'new'} button="Save department" reset={!department} submit={body => change('departments',{ ...body,id:department?.id })}>
        <Field name="name" title="Department name" initial={department?.name}/>
      </SchoolForm>
    </Panel>
  </div>}</Load>
}

export function Activity({ role,revision,view }) {
  const data = useSchoolData(view,role.id,revision)
  return <Load state={data}>{items => view === 'audit'
    ? <Panel title="Account activity"><Rows items={items} columns={[['Date',item => shortDate(item.created_at)],['Account','full_name'],['Role','role'],['Action','action'],['Record','record_id']]}/></Panel>
    : <Panel title="Account invitations"><Rows items={items} columns={[['Email','email'],['Expires',item => shortDate(item.expires_at)],['Accepted',item => shortDate(item.accepted_at) || 'Pending']]}/></Panel>
  }</Load>
}

export function System({ role,revision,change }) {
  const data = useSchoolData('system',role.id,revision)
  return <Load state={data}>{item => <div className="school-stack">
    <Panel title="System health"><p>School database <strong>{item.database}</strong></p></Panel>
    <Panel title="School configuration">
      <Rows items={item.settings} columns={[['Setting',row => label(row.key)],['Value','value']]}/>
      {role.permissions.includes('system.manage') && <SchoolForm button="Save setting" submit={body => change('system',body)} reset>
        <Field name="key" title="Setting" choices={options(['school_name','school_contact','school_address'])}/>
        <Field name="value" title="Value"/>
      </SchoolForm>}
    </Panel>
  </div>}</Load>
}
