import { useState } from 'react'
import { Field, Load, Panel, Rows, SchoolForm } from './SchoolUI.jsx'
import { label, names, options, shortDate, useSchoolData } from './schoolData.js'

export const staffPermissions = ['staff.accounting','staff.guidance','staff.library','staff.health','staff.operations']

export function StaffRecords({ role,revision,change }) {
  const data = useSchoolData('staff-records',role.id,revision)
  const [kind,setKind] = useState('')
  return <Load state={data}>{item => <div className="school-stack">
    <Panel title="Department records">
      <Rows items={item.records} columns={[
        ['Learner','full_name'],['Type',row => label(row.kind)],['Title','title'],['Details','details'],
        ['Amount',row => row.amount == null ? '—' : new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'}).format(row.amount)],
        ['Date',row => shortDate(row.created_at)],['Status',row => label(row.status)],
        ['Action',row => <SchoolForm button={row.status === 'resolved' ? 'Reopen' : 'Resolve'}
          submit={() => change('staff-records',{id:row.id,status:row.status === 'resolved' ? 'open' : 'resolved'})}/>],
      ]}/>
    </Panel>
    <Panel title="Add department record">
      <label className="school-field"><span>Record type</span><select value={kind} onChange={event => setKind(event.target.value)}>
        <option value="">Choose a record type</option>
        {options(item.kinds).map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
      </select></label>
      {kind && <SchoolForm key={kind} button="Save record" reset submit={body => {
        const { amount,...fields } = body
        return change('staff-records',{ ...fields,kind,...(kind === 'accounting' ? {amount:Number(amount)} : {}) })
      }}>
        <Field name="learnerId" title="Learner" choices={names(item.learners)}/>
        <Field name="title" title={kind === 'accounting' ? 'Transaction description' : 'Title'}/>
        <Field name="details" title="Details" type="textarea"/>
        {kind === 'accounting' && <Field name="amount" title="Amount (PHP)" type="number" min={0} step="0.01"/>}
      </SchoolForm>}
    </Panel>
  </div>}</Load>
}

export function Documents({ role,revision }) {
  const records = useSchoolData('records',role.id,revision)
  const [learnerId,setLearnerId] = useState('')
  const document = useSchoolData(learnerId ? 'academic-document?learnerId=' + encodeURIComponent(learnerId) : null,role.id,revision)
  return <Load state={records}>{items => <Panel title="Academic documents" className="school-report">
    <label className="school-field school-print"><span>Learner</span><select value={learnerId} onChange={event => setLearnerId(event.target.value)}>
      <option value="">Choose a learner</option>{names(items.learners).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    {learnerId && <Load state={document}>{item => <>
      <h3>Report card · {item.learner.full_name}</h3><p>Student ID {item.learner.student_id}</p>
      <Rows items={item.grades} columns={[['Academic year','academic_year'],['Term','term'],['Subject','subject'],['Period','period'],['Grade','grade']]}/>
      {item.grades.length > 0 && <button type="button" className="ui-button ui-button--outline school-print" onClick={() => window.print()}>Print report card</button>}
    </>}</Load>}
  </Panel>}</Load>
}
