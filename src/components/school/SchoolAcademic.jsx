import { useState } from 'react'
import { Field, Load, Panel, Rows, SchoolForm } from './SchoolUI.jsx'
import { label, names, option, options, shortDate, useSchoolData } from './schoolData.js'

const periodOptions = ['Quarter 1','Quarter 2','Quarter 3','Quarter 4','Semester 1','Semester 2','Final'].map(name => option(name,name))
const classOptions = classes => classes.map(item => option(item.id,[item.subject,item.section,item.term,item.academic_year].join(' · ')))
const termOptions = terms => terms.map(item => option(item.id,item.academic_year + ' · ' + item.name))
const may = (role,permission) => role.permissions.includes(permission)
const columns = [['Subject','subject'],['Section','section'],['Term','term'],['Schedule','schedule']]
const kinds = ['announcement','learning_material','calendar']

function materialLink(notice) {
  if (notice.kind !== 'learning_material') return null
  try {
    const url = new URL(notice.body.trim())
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null
  } catch {
    return null
  }
}

function NoticeForm({ change, classId }) {
  return <SchoolForm button="Publish" reset submit={body => change('notices',{ ...body,classId })}>
    <Field name="kind" title="Type" choices={options(classId ? kinds : kinds.filter(item => item !== 'learning_material'))}/>
    <Field name="title" title="Title"/>
    <Field name="body" title="Details or material link" type="textarea"/>
    <Field name="eventOn" title="Event date" type="date" optional/>
  </SchoolForm>
}

export function SchoolNotices(props) {
  return <Panel title="Publish a school announcement or calendar event"><NoticeForm change={props.change}/></Panel>
}

export function Catalog({ role,revision,change }) {
  const data = useSchoolData('catalog',role.id,revision)
  const departments = useSchoolData('departments',role.id,revision)
  const [type,setType] = useState(role.department_id ? 'section' : 'term')
  const [editing,setEditing] = useState(null)
  const [classId,setClassId] = useState('')
  const record = useSchoolData(classId ? 'class-record?classId=' + encodeURIComponent(classId) : null,role.id,revision)
  const edit = recordType => ['Edit',row => may(role,'catalog.manage') && <button className="school-text-button" type="button" onClick={() => { setType(recordType); setEditing(row) }}>Edit</button>]
  const weights = Object.entries(editing?.grading_policy || {Assessments:50,Classwork:50})
  return <Load state={data}>{item => <Load state={departments}>{depts => <div className="school-stack">
    <Panel title="Academic catalog">
      <Rows items={item.terms} caption="Academic terms" columns={[['Academic year','academic_year'],['Term','name'],['Starts',row => shortDate(row.starts_on)],['Ends',row => shortDate(row.ends_on)],...(!role.department_id ? [edit('term')] : [])]}/>
      <Rows items={item.sections} caption="Sections" columns={[['Section','name'],['Grade level','grade_level'],edit('section')]}/>
      <Rows items={item.subjects} caption="Subjects" columns={[['Code','code'],['Subject','name'],...(!role.department_id ? [edit('subject')] : [])]}/>
      <Rows items={item.classes} caption="Classes" columns={[...columns,edit('class'),...(may(role,'records.read') ? [
        ['Class records',row => <button className="school-text-button" type="button" onClick={() => setClassId(row.id)}>View records</button>],
      ] : [])]}/>
      <Rows items={item.assignments} caption="Teacher assignments" columns={[
        ['Teacher','full_name'],['Class',row => classOptions(item.classes).find(entry => entry.id === row.class_id)?.name],
        ['Advisory',row => row.advisory ? 'Yes' : 'No'],
        ['Action',row => <SchoolForm button="Remove" submit={() => change('catalog',{type:'assignment',classId:row.class_id,teacherId:row.teacher_id,remove:true})}/>],
      ]}/>
    </Panel>
    {classId && <Load state={record}>{({ schoolClass,learners,grades,attendance }) => <Panel title={schoolClass.subject + ' · ' + schoolClass.section}>
      <Rows items={learners} caption="Enrolled learners" columns={[["Learner",'full_name'],['Student ID','student_id']]}/>
      <Rows items={grades} caption="Submitted grades" columns={[
        ['Learner',row => learners.find(learner => learner.id === row.learner_id)?.full_name || 'Former enrollee'],['Period','period'],['Grade','grade'],['Status',row => label(row.status)],
      ]}/>
      {may(role,'attendance.read') && <Rows items={attendance} caption="Attendance" columns={[
        ['Learner',row => learners.find(learner => learner.id === row.learner_id)?.full_name || 'Former enrollee'],['Date',row => shortDate(row.attended_on)],['Status',row => label(row.status)],
      ]}/>}
    </Panel>}</Load>}
    {may(role,'catalog.manage') && <Panel title={editing ? 'Edit ' + type : 'Add catalog record'}>
      {editing && <button type="button" className="school-text-button" onClick={() => setEditing(null)}>Create a new record</button>}
      <label className="school-field"><span>Record type</span><select value={type} onChange={event => { setType(event.target.value); setEditing(null) }}>
        {options(role.department_id ? ['section','class','assignment'] : ['term','section','subject','class','assignment']).map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
      </select></label>
      <SchoolForm key={editing?.id || type} button="Save catalog record" reset={!editing} submit={body => {
        if (type === 'class') {
          const gradingPolicy = Object.fromEntries([1,2,3].filter(index => body['component' + index]).map(index =>
            [body['component' + index].trim(),Number(body['weight' + index])]))
          const { termId,sectionId,subjectId,schedule } = body
          return change('catalog',{type,termId,sectionId,subjectId,schedule,gradingPolicy,id:editing?.id})
        }
        return change('catalog',{ ...body,type,id:editing?.id,...(type === 'assignment' ? { advisory:body.advisory === 'on' } : {}) })
      }}>
        {type === 'term' && <>
          <Field name="academicYear" title="Academic year" initial={editing?.academic_year}/>
          <Field name="name" title="Term name" initial={editing?.name}/>
          <Field name="startsOn" title="Start date" type="date" initial={shortDate(editing?.starts_on)}/>
          <Field name="endsOn" title="End date" type="date" initial={shortDate(editing?.ends_on)}/>
        </>}
        {type === 'section' && <>
          <Field name="departmentId" title="Department" choices={names(depts)} initial={editing?.department_id}/>
          <Field name="gradeLevel" title="Grade level" initial={editing?.grade_level}/>
          <Field name="name" title="Section name" initial={editing?.name}/>
        </>}
        {type === 'subject' && <><Field name="code" title="Subject code" initial={editing?.code}/><Field name="name" title="Subject name" initial={editing?.name}/></>}
        {type === 'class' && <>
          <Field name="termId" title="Term" choices={termOptions(item.terms)} initial={editing?.term_id}/>
          <Field name="sectionId" title="Section" choices={names(item.sections)} initial={editing?.section_id}/>
          <Field name="subjectId" title="Subject" choices={names(item.subjects)} initial={editing?.subject_id}/>
          <Field name="schedule" title="Class schedule" initial={editing?.schedule}/>
          {[1,2,3].map((index) => <div className="school-weight" key={index}>
            <Field name={'component' + index} title={'Grading component ' + index} initial={weights[index - 1]?.[0]} optional={index === 3}/>
            <Field name={'weight' + index} title="Weight (%)" type="number" min={0} max={100} step="0.01" initial={weights[index - 1]?.[1]} optional={index === 3}/>
          </div>)}
        </>}
        {type === 'assignment' && <>
          <Field name="classId" title="Class" choices={classOptions(item.classes)}/>
          <Field name="teacherId" title="Teacher" choices={names(item.teachers)}/>
          <Field name="advisory" title="Advisory class" type="checkbox"/>
        </>}
      </SchoolForm>
    </Panel>}
  </div>}</Load>}</Load>
}

export function Records({ role,revision,change }) {
  const data = useSchoolData('records',role.id,revision)
  const catalog = useSchoolData('catalog',role.id,revision)
  const [learnerId,setLearnerId] = useState('')
  return <Load state={data}>{item => {
    const learner = item.learners.find(row => row.id === learnerId)
    return <div className="school-stack">
      <Panel title="Learner records"><Rows items={item.learners} columns={[
        ['Learner','full_name'],['Student ID','student_id'],['LRN','lrn'],['Guardian','guardian'],['Contact','contact'],
        ...(may(role,'records.manage') ? [['Action',row => <button className="school-text-button" type="button" onClick={() => setLearnerId(row.id)}>Edit</button>]] : []),
      ]}/></Panel>
      {learner && <Panel title={'Edit ' + learner.full_name}>
        <SchoolForm key={learner.id} button="Save learner record" submit={body => change('records',{ ...body,learnerId })}>
          <Field name="name" title="Full name" initial={learner.full_name}/>
          <Field name="studentId" title="Student ID" initial={learner.student_id}/>
          <Field name="lrn" title="Learner Reference Number" initial={learner.lrn} optional/>
          <Field name="guardian" title="Parent or guardian" initial={learner.guardian} optional/>
          <Field name="contact" title="Contact information" initial={learner.contact} optional/>
        </SchoolForm>
      </Panel>}
      <Panel title="Enrollment history"><Rows items={item.enrollments} columns={[
        ['Learner','full_name'],['Academic year','academic_year'],['Term','term'],['Grade level','grade_level'],['Section','section'],['Status',row => label(row.status)],
      ]}/></Panel>
      {may(role,'enrollment.manage') && <Load state={catalog}>{course => <Panel title="Manage enrollment">
        <SchoolForm button="Save enrollment" submit={body => change('enrollment',body)}>
          <Field name="learnerId" title="Learner" choices={names(item.learners)}/>
          <Field name="termId" title="Term" choices={termOptions(course.terms)}/>
          <Field name="sectionId" title="Section" choices={names(course.sections)}/>
          <Field name="status" choices={options(['enrolled','withdrawn','transferred','promoted','graduated'])}/>
          <Field name="previousSectionId" title="Previous section for a transfer" choices={names(course.sections)} optional/>
        </SchoolForm>
      </Panel>}</Load>}
    </div>
  }}</Load>
}

function GradeEditor({ record,change,selected,isCorrection }) {
  const { schoolClass,learners } = record
  const components = Object.keys(schoolClass.grading_policy)
  return <SchoolForm key={selected?.id || 'new'} button={isCorrection ? 'Request correction' : 'Save grade'} submit={body => {
    const scores = Object.fromEntries(components.map((name,index) => [name,Number(body['score' + index])]))
    if (isCorrection) return change('grade-correction',{gradeId:selected.id,scores,reason:body.reason})
    return change('grades',{classId:schoolClass.id,learnerId:selected?.learner_id || body.learnerId,period:selected?.period || body.period,scores,version:selected?.version})
  }}>
    {selected ? <p>{learners.find(item => item.id === selected.learner_id)?.full_name || 'Learner'} · {selected.period}</p> : <>
      <Field name="learnerId" title="Learner" choices={names(learners)}/>
      <Field name="period" title="Grading period" choices={periodOptions}/>
    </>}
    {components.map((name,index) => <Field key={name} name={'score' + index} title={name + ' score (%)'} type="number" min={0} max={100} step="0.01" initial={selected?.components[name]}/>)}
    {isCorrection && <Field name="reason" title="Reason for correction" type="textarea"/>}
  </SchoolForm>
}

export function Teacher({ role,revision,change }) {
  const data = useSchoolData('classes',role.id,revision)
  const [classId,setClassId] = useState('')
  const [gradeId,setGradeId] = useState('')
  const record = useSchoolData(classId ? 'class-record?classId=' + encodeURIComponent(classId) : null,role.id,revision)
  return <Load state={data}>{items => <div className="school-stack">
    <Panel title="Assigned classes"><Rows items={items} columns={[...columns,
      ['Advisory',row => row.advisory ? 'Yes' : 'No'],
      ['Action',row => <button type="button" className="school-text-button" onClick={() => { setGradeId(''); setClassId(row.id) }}>Open class</button>],
    ]}/></Panel>
    {classId && <Load state={record}>{item => {
      const selected = item.grades.find(grade => grade.id === gradeId)
      const correction = selected && ['finalized','published'].includes(selected.status)
      const editable = !selected || ['draft','returned'].includes(selected.status)
      const scoreName = id => item.learners.find(learner => learner.id === id)?.full_name || 'Former enrollee'
      return <>
        <Panel title={item.schoolClass.subject + ' · ' + item.schoolClass.section}><Rows items={item.learners} columns={[['Learner','full_name'],['Student ID','student_id']]}/></Panel>
        <Panel title="Class grades and performance">
          <Rows items={item.grades} columns={[
            ['Learner',row => scoreName(row.learner_id)],['Period','period'],['Grade','grade'],['Status',row => label(row.status)],['Remarks','remarks'],
            ['Action',row => <>
              {(['draft','returned'].includes(row.status) || ['finalized','published'].includes(row.status)) && <button type="button" className="school-text-button" onClick={() => setGradeId(row.id)}>{['draft','returned'].includes(row.status) ? 'Edit' : 'Request correction'}</button>}
              {['draft','returned'].includes(row.status) && may(role,'grades.submit') && <SchoolForm button="Submit for validation" submit={() => change('grade-transition',{gradeId:row.id,version:row.version,action:'submit'})}/>}
            </>],
          ]}/>
          {selected && <button type="button" onClick={() => setGradeId('')} className="school-text-button">Enter another grade</button>}
          {((editable && may(role,'grades.encode')) || (correction && may(role,'grades.request_correction'))) &&
            <GradeEditor record={item} change={change} selected={selected} isCorrection={correction}/>}
        </Panel>
        <Panel title="Attendance">
          <Rows items={item.attendance} columns={[['Learner',row => scoreName(row.learner_id)],['Date',row => shortDate(row.attended_on)],['Status',row => label(row.status)]]}/>
          {may(role,'attendance.record') && <SchoolForm button="Save attendance" submit={body => change('attendance',{ ...body,classId })}>
            <Field name="learnerId" title="Learner" choices={names(item.learners)}/>
            <Field name="attendedOn" title="Date" type="date"/>
            <Field name="status" choices={options(['present','absent','late','excused'])}/>
          </SchoolForm>}
        </Panel>
        {may(role,'class.publish') && <Panel title="Classroom announcements and materials"><NoticeForm classId={classId} change={change}/></Panel>}
      </>
    }}</Load>}
  </div>}</Load>
}

export function Grading({ role,revision,change }) {
  const data = useSchoolData('grading',role.id,revision)
  return <Load state={data}>{item => <div className="school-stack">
    <Panel title="Grade submissions"><Rows items={item.grades} columns={[
      ['Learner','full_name'],['Subject','subject'],['Period','period'],['Grade','grade'],['Status',row => label(row.status)],
      ['Action',row => row.status === 'submitted' && may(role,'grades.review') ? <>
        <SchoolForm button="Finalize" submit={() => change('grade-transition',{gradeId:row.id,version:row.version,action:'finalize'})}/>
        <SchoolForm button="Return to teacher" submit={body => change('grade-transition',{...body,gradeId:row.id,version:row.version,action:'return'})}>
          <Field name="remarks" title="Correction remarks"/>
        </SchoolForm>
      </> : row.status === 'finalized' && may(role,'grades.publish') && <SchoolForm button="Publish to learner" submit={() => change('grade-transition',{gradeId:row.id,version:row.version,action:'publish'})}/>],
    ]}/></Panel>
    <Panel title="Grade correction requests"><Rows items={item.corrections} columns={[
      ['Learner','full_name'],['Subject','subject'],['Reason','reason'],['Current grade','current_grade'],['Proposed grade','grade'],
      ['Review',row => may(role,'grades.correct') && <SchoolForm button="Save decision" submit={body => change('grade-correction',{ ...body,correctionId:row.id })}>
        <Field name="decision" choices={options(['approved','rejected'])}/>
        <Field name="remarks" title="Review remarks"/>
      </SchoolForm>],
    ]}/></Panel>
  </div>}</Load>
}

export function Learner({ role,revision,view }) {
  const data = useSchoolData('learner',role.id,revision)
  return <Load state={data}>{item => {
    if (view === 'published') return <Panel title="Published grades and report card" className="school-report">
      <button type="button" className="ui-button ui-button--outline school-print" onClick={() => window.print()}>Print report card</button>
      <p>{item.profile?.full_name} · {item.profile?.student_id}</p>
      <Rows items={item.grades} columns={[['Academic year','academic_year'],['Term','term'],['Subject','subject'],['Period','period'],['Grade','grade']]}/>
    </Panel>
    if (view === 'attendance') return <Panel title="My attendance"><Rows items={item.attendance} columns={[
      ['Date',row => shortDate(row.attended_on)],['Subject','subject'],['Status',row => label(row.status)],
    ]}/></Panel>
    if (view === 'announcements') return <Panel title="Announcements, calendar and learning materials">
      {item.notices.length ? item.notices.map(notice => {
        const link = materialLink(notice)
        return <article className="school-notice" key={notice.id}>
          <p className="school-muted">{label(notice.kind)} · {shortDate(notice.event_on || notice.created_at)}</p>
          <h3>{notice.title}</h3>{link ? <a href={link} target="_blank" rel="noopener noreferrer">Open learning material</a> : <p>{notice.body}</p>}
        </article>
      }) : <p className="school-muted">No announcements or materials have been published.</p>}
    </Panel>
    return <div className="school-stack">
      <Panel title="My profile">
        <dl className="school-profile">{Object.entries(item.profile || {}).map(([key,profileValue]) => <div key={key}>
          <dt>{key === 'lrn' ? 'Learner Reference Number' : label(key)}</dt><dd>{profileValue || '—'}</dd>
        </div>)}</dl>
      </Panel>
      <Panel title="Enrollment history"><Rows items={item.enrollments} columns={[
        ['Academic year','academic_year'],['Term','term'],['Grade level','grade_level'],['Section','section'],['Status',row => label(row.status)],
      ]}/></Panel>
      <Panel title="Class schedule"><Rows items={item.classes} columns={[...columns,['Teachers',row => row.teachers.join(', ')]]}/></Panel>
    </div>
  }}</Load>
}

export function Requests({ role,revision,change }) {
  const data = useSchoolData('requests',role.id,revision)
  const own = may(role,'requests.own')
  const departments = useSchoolData(own ? 'departments' : null,role.id,revision)
  return <Load state={data}>{items => <div className="school-stack">
    {own && <Panel title="Submit a school request"><SchoolForm button="Send request" reset submit={body => change('requests',body)}>
      <Field name="kind" title="Request type" choices={options(['document','support','admission'])}/>
      <Field name="departmentId" title="Department" choices={names(departments.data)} optional prompt="Use my enrollment department"/>
      <Field name="subject" title="Subject"/>
      <Field name="details" title="Details" type="textarea"/>
    </SchoolForm></Panel>}
    <Panel title={own ? 'My requests' : 'Department requests'}><Rows items={items} columns={[
      ...(!own ? [['Learner','full_name']] : []),['Type',row => label(row.kind)],['Subject','subject'],['Details','details'],
      ['Status',row => label(row.status)],['Response','response'],
      ...(!own ? [['Action',row => <SchoolForm button="Update request" submit={body => change('requests',{...body,id:row.id})}>
        <Field name="status" choices={options(['in_progress','completed','declined'])}/>
        <Field name="response" title="Response" type="textarea" optional/>
      </SchoolForm>]] : []),
    ]}/></Panel>
  </div>}</Load>
}
