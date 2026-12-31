import { sqlIncrement, sqlText, tableRepository } from '../database/tableRepository.js';
import { audit, choice, fail, fields, first, has, missing, requireSchool, rows, uuid, value } from './schoolAccess.js';

const classFields = 'c.id,c.term_id,c.section_id,c.subject_id,c.schedule,c.grading_policy,t.name AS term,t.academic_year,s.name AS section,s.grade_level,b.name AS subject';
const classJoins = ' FROM school_classes c JOIN school_terms t ON t.id=c.term_id JOIN school_sections s ON s.id=c.section_id JOIN school_subjects b ON b.id=c.subject_id';
const scope = '(?::uuid IS NULL OR s.department_id=?)';
const scoped = actor => [actor.departmentId,actor.departmentId];
const requestKinds = ['document','support','admission'];
const periods = ['Quarter 1','Quarter 2','Quarter 3','Quarter 4','Semester 1','Semester 2','Final'];
const attendanceStatuses = ['present','absent','late','excused'];

function date(input, label, required = true) {
  const result = value(input,label,10,required);
  if (result && (!/^\d{4}-\d{2}-\d{2}$/.test(result) || Number.isNaN(Date.parse(result)) || new Date(result).toISOString().slice(0,10) !== result)) throw fail(422,'Enter a valid date.');
  return result;
}

function namedNumbers(input, label, max = 100) {
  if (!input || Array.isArray(input) || typeof input !== 'object') throw fail(422,'Enter valid ' + label + '.');
  const entries = Object.entries(input);
  if (!entries.length || entries.length > 12 || entries.some(([key,number]) => !/^[a-z][a-z0-9 _-]{0,39}$/i.test(key)
    || !Number.isFinite(number) || number < 0 || number > max)) throw fail(422,'Enter valid ' + label + '.');
  return entries;
}

export function calculateGrade(policy, scores) {
  const components = namedNumbers(scores,'scores');
  if (components.length !== Object.keys(policy).length || components.some(([key]) => !Object.hasOwn(policy,key))) {
    throw fail(422,'Enter scores for each grading component in this class.');
  }
  return Math.round(components.reduce((grade,[key,score]) => grade + score * policy[key],0)) / 100;
}

async function classFor(db, actor, classId, teacher = false) {
  const extra = teacher ? ' AND EXISTS(SELECT 1 FROM school_teacher_assignments a WHERE a.class_id=c.id AND a.teacher_id=?)' : '';
  const row = await first(db,'SELECT ' + classFields + ',s.department_id' + classJoins + ' WHERE c.id=? AND ' + scope + extra,
    [uuid(classId),...scoped(actor),...(teacher ? [actor.id] : [])]);
  if (!row) throw missing();
  return row;
}

async function enrolled(db, schoolClass, learnerId) {
  const learner = await tableRepository(db, 'school_learner_enrollments').findOne({ select: ['id'], where: { term_id: schoolClass.term_id, section_id: schoolClass.section_id, learner_id: uuid(learnerId), status: 'enrolled' } });
  if (!learner) throw missing();
}

async function assignedClasses(db, actor) {
  requireSchool(actor,'classes.assigned');
  return rows(db,'SELECT ' + classFields + ',a.advisory' + classJoins + ' JOIN school_teacher_assignments a ON a.class_id=c.id WHERE a.teacher_id=? AND ' + scope + ' ORDER BY t.starts_on DESC,b.name LIMIT 200',[actor.id,...scoped(actor)]);
}

async function classRecord(db, actor, query) {
  fields(query,'classId');
  const teacher = has(actor,'classes.assigned');
  if (!teacher) requireSchool(actor,'records.read');
  const schoolClass = await classFor(db,actor,query.classId,teacher);
  await audit(db,actor,'class.records.read',schoolClass.id);
  const [learners, grades, attendance] = await Promise.all([
    tableRepository(db, 'school_learner_enrollments').find({ as: 'e', select: [sqlText`l.account_id AS id`, sqlText`a.full_name`, sqlText`l.student_id`], join: [{ inner: 'school_learner_profiles', as: 'l', on: sqlText`l.account_id=e.learner_id` }, { inner: 'school_accounts', as: 'a', on: sqlText`a.id=e.learner_id` }], where: [sqlText`e.term_id=${schoolClass.term_id}`, sqlText`e.section_id=${schoolClass.section_id}`, sqlText`e.status='enrolled'`], order: sqlText`a.full_name`, take: 200 }),
    tableRepository(db, 'school_grades').find({ select: ['id', 'learner_id', 'period', 'components', 'grade', 'status', 'remarks', 'version'], where: [{ class_id: schoolClass.id }, sqlText`(${teacher} OR status NOT IN ('draft','returned'))`], order: { period: 'ASC', learner_id: 'ASC' }, take: 1000 }),
    tableRepository(db, 'school_attendance').find({ select: ['learner_id', 'attended_on', 'status'], where: [{ class_id: schoolClass.id }, sqlText`${teacher || has(actor,'attendance.read')}`], order: { attended_on: 'DESC' }, take: 1000 }),
  ]);
  return { schoolClass, learners, grades, attendance };
}

async function catalog(db, actor) {
  if (!has(actor,'catalog.manage')) requireSchool(actor,'records.read');
  const [terms,sections,subjects,classes,teachers,assignments] = await Promise.all([
    tableRepository(db, 'school_terms').find({ select: '*', order: { starts_on: 'DESC' }, take: 100 }),
    rows(db,'SELECT s.* FROM school_sections s WHERE ' + scope + ' ORDER BY name LIMIT 200',scoped(actor)),
    tableRepository(db, 'school_subjects').find({ select: '*', order: { name: 'ASC' }, take: 200 }),
    rows(db,'SELECT ' + classFields + classJoins + ' WHERE ' + scope + ' ORDER BY t.starts_on DESC,b.name LIMIT 200',scoped(actor)),
    rows(db,"SELECT a.id,a.full_name FROM school_teacher_profiles p JOIN school_accounts a ON a.id=p.account_id WHERE a.status IN ('active','pending') AND (?::uuid IS NULL OR p.department_id=?) ORDER BY a.full_name LIMIT 200",scoped(actor)),
    rows(db,'SELECT ta.class_id,ta.teacher_id,ta.advisory,a.full_name FROM school_teacher_assignments ta JOIN school_accounts a ON a.id=ta.teacher_id JOIN school_classes c ON c.id=ta.class_id JOIN school_sections s ON s.id=c.section_id WHERE ' + scope + ' ORDER BY a.full_name LIMIT 500',scoped(actor)),
  ]);
  return { terms,sections,subjects,classes,teachers,assignments };
}

async function saveCatalog(db, actor, input) {
  requireSchool(actor,'catalog.manage');
  const type = choice(input?.type,['term','section','subject','class','assignment'],'catalog record');
  const id = uuid(input.id,false);
  let record;
  if (type === 'term') {
    if (actor.departmentId) throw fail(403,'Academic terms require school-wide catalog access.');
    fields(input,'id','type','academicYear','name','startsOn','endsOn');
    const starts = date(input.startsOn,'Start date'), ends = date(input.endsOn,'End date');
    if (starts > ends) throw fail(422,'The end date must follow the start date.');
    const params = [value(input.academicYear,'Academic year'),value(input.name,'Term'),starts,ends];
    record = id ? await first(db,'UPDATE school_terms SET academic_year=?,name=?,starts_on=?,ends_on=? WHERE id=? RETURNING id',[...params,id])
      : await first(db,'INSERT INTO school_terms(academic_year,name,starts_on,ends_on) VALUES (?,?,?,?) RETURNING id',params);
  } else if (type === 'section') {
    fields(input,'id','type','departmentId','gradeLevel','name');
    const department = uuid(input.departmentId);
    if (actor.departmentId && actor.departmentId !== department) throw missing();
    const params = [value(input.gradeLevel,'Grade level'),value(input.name,'Section')];
    record = id ? await first(db,'UPDATE school_sections SET grade_level=?,name=? WHERE id=? AND department_id=? RETURNING id',[...params,id,department])
      : await first(db,'INSERT INTO school_sections(department_id,grade_level,name) VALUES (?,?,?) RETURNING id',[department,...params]);
  } else if (type === 'subject') {
    if (actor.departmentId) throw fail(403,'Subjects require school-wide catalog access.');
    fields(input,'id','type','code','name');
    const params = [value(input.code,'Subject code'),value(input.name,'Subject')];
    record = id ? await first(db,'UPDATE school_subjects SET code=?,name=? WHERE id=? RETURNING id',[...params,id])
      : await first(db,'INSERT INTO school_subjects(code,name) VALUES (?,?) RETURNING id',params);
  } else if (type === 'class') {
    fields(input,'id','type','termId','sectionId','subjectId','schedule','gradingPolicy');
    const section = uuid(input.sectionId);
    if (!(await first(db,'SELECT s.id FROM school_sections s WHERE s.id=? AND ' + scope,[section,...scoped(actor)]))) throw missing();
    const weights = namedNumbers(input.gradingPolicy,'grading weights');
    if (weights.some(([,weight]) => Number(weight.toFixed(2)) !== weight) || Math.round(weights.reduce((sum,[,weight]) => sum + weight,0) * 100) !== 10000) {
      throw fail(422,'Grading weights must total 100% and use at most two decimal places.');
    }
    const params = [uuid(input.termId),section,uuid(input.subjectId),value(input.schedule,'Schedule',300),JSON.stringify(input.gradingPolicy)];
    if (id) {
      await classFor(db,actor,id);
      record = await first(db,'UPDATE school_classes SET schedule=?,grading_policy=?::jsonb WHERE id=? AND term_id=? AND section_id=? AND subject_id=? AND (grading_policy=?::jsonb OR NOT EXISTS (SELECT 1 FROM school_grades WHERE class_id=?)) RETURNING id',
        [params[3],params[4],id,...params.slice(0,3),params[4],id]);
      if (!record) throw fail(409,'The class identity and grading weights are locked once grades exist.');
    } else record = await first(db,'INSERT INTO school_classes(term_id,section_id,subject_id,schedule,grading_policy) VALUES (?,?,?,?,?::jsonb) RETURNING id',params);
  } else {
    fields(input,'type','classId','teacherId','advisory','remove');
    const schoolClass = await classFor(db,actor,input.classId);
    const teacher = uuid(input.teacherId);
    if (actor.departmentId && !(await tableRepository(db, 'school_teacher_profiles').findOne({ select: [sqlText`1`], where: { account_id: teacher, department_id: actor.departmentId } }))) throw missing();
    if (input.remove === true) {
      const removed = (await tableRepository(db, 'school_teacher_assignments').delete({ class_id: schoolClass.id, teacher_id: teacher }, { returning: ['teacher_id'] }))[0];
      if (removed) await tableRepository(db, 'school_accounts').update({ id: teacher }, { access_after: sqlText`floor(extract(epoch FROM clock_timestamp())*1000)` });
    }
    else await tableRepository(db, 'school_teacher_assignments').insert({ class_id: schoolClass.id, teacher_id: teacher, advisory: input.advisory === true }, { conflict: ['class_id', 'teacher_id'], overwrite: ['advisory'] });
    record = { id: schoolClass.id };
  }
  if (!record) throw missing();
  await audit(db,actor,'catalog.' + type + '.save',record.id);
  return record;
}

async function enrollment(db, actor, input) {
  requireSchool(actor,'enrollment.manage');
  fields(input,'learnerId','termId','sectionId','status','previousSectionId');
  const learner = uuid(input.learnerId), term = uuid(input.termId), section = uuid(input.sectionId);
  const status = choice(input.status,['enrolled','withdrawn','transferred','promoted','graduated'],'enrollment status');
  const previous = uuid(input.previousSectionId,false);
  if (!(await first(db,'SELECT s.id FROM school_sections s WHERE s.id=? AND ' + scope,[section,...scoped(actor)]))) throw missing();
  if (previous) {
    if (previous === section || status !== 'enrolled') throw fail(422,'Choose a different section for the transfer.');
    const transfer = await first(db,"UPDATE school_learner_enrollments e SET status='transferred' FROM school_sections s WHERE s.id=e.section_id AND e.learner_id=? AND e.term_id=? AND e.section_id=? AND e.status='enrolled' AND " + scope + ' RETURNING e.id',[learner,term,previous,...scoped(actor)]);
    if (!transfer) throw missing();
    await audit(db,actor,'enrollment.transfer',transfer.id);
  }
  const updated = status === 'enrolled'
    ? (await tableRepository(db, 'school_learner_enrollments').insert({ learner_id: learner, term_id: term, section_id: section, status }, { conflict: ['learner_id', 'term_id', 'section_id'], overwrite: ['status'], returning: ['id'] }))[0]
    : (await tableRepository(db, 'school_learner_enrollments').update({ learner_id: learner, term_id: term, section_id: section }, { status }, { returning: ['id'] }))[0];
  if (!updated) throw missing();
  await audit(db,actor,'enrollment.' + status,updated.id);
  return updated;
}

async function records(db, actor) {
  requireSchool(actor,'records.read');
  await audit(db,actor,'learner.records.read');
  const learners = await rows(db,'SELECT a.id,a.full_name,p.student_id,p.lrn,p.guardian,p.contact FROM school_learner_profiles p JOIN school_accounts a ON a.id=p.account_id WHERE (?::uuid IS NULL OR EXISTS(SELECT 1 FROM school_learner_enrollments e JOIN school_sections s ON s.id=e.section_id WHERE e.learner_id=a.id AND s.department_id=?)) ORDER BY a.full_name LIMIT 200',scoped(actor));
  const enrollments = await rows(db,'SELECT e.*,t.academic_year,t.name AS term,s.name AS section,s.grade_level,a.full_name FROM school_learner_enrollments e JOIN school_terms t ON t.id=e.term_id JOIN school_sections s ON s.id=e.section_id JOIN school_accounts a ON a.id=e.learner_id WHERE ' + scope + ' ORDER BY t.starts_on DESC,a.full_name LIMIT 500',scoped(actor));
  return { learners,enrollments };
}

async function updateLearner(db, actor, input) {
  requireSchool(actor,'records.manage');
  fields(input,'learnerId','name','studentId','lrn','guardian','contact');
  const id = uuid(input.learnerId);
  const lrn = value(input.lrn,'LRN',12,false);
  if (lrn && !/^[0-9]{12}$/.test(lrn)) throw fail(422,'Enter a 12-digit Learner Reference Number.');
  const updated = await first(db,'UPDATE school_learner_profiles p SET student_id=?,lrn=?,guardian=?,contact=? WHERE account_id=? AND (?::uuid IS NULL OR EXISTS(SELECT 1 FROM school_learner_enrollments e JOIN school_sections s ON s.id=e.section_id WHERE e.learner_id=p.account_id AND e.status=\'enrolled\' AND s.department_id=?)) RETURNING account_id',
    [value(input.studentId,'Student ID'),lrn,value(input.guardian,'Guardian',300,false),value(input.contact,'Contact',300,false),id,...scoped(actor)]);
  if (!updated) throw missing();
  await tableRepository(db, 'school_accounts').update({ id }, { full_name: value(input.name,'Full name') });
  await audit(db,actor,'learner.records.update',id);
  return { id };
}

async function gradeDraft(db, actor, input) {
  requireSchool(actor,'grades.encode');
  fields(input,'classId','learnerId','period','scores','version');
  const schoolClass = await classFor(db,actor,input.classId,true);
  await enrolled(db,schoolClass,input.learnerId);
  const learner = uuid(input.learnerId);
  const period = choice(input.period,periods,'grading period');
  const grade = calculateGrade(schoolClass.grading_policy,input.scores);
  const scores = JSON.stringify(input.scores);
  const version = input.version;
  if (version != null && (!Number.isSafeInteger(version) || version < 1)) throw fail(422,'The grade version is invalid.');
  const result = version
    ? (await tableRepository(db, 'school_grades').update([{ class_id: schoolClass.id, learner_id: learner, period, version }, sqlText`status IN ('draft','returned')`], { components: scores, grade, version: sqlIncrement(1) }, { returning: ['id', 'version', 'grade', 'status'] }))[0]
    : (await tableRepository(db, 'school_grades').insert({ class_id: schoolClass.id, learner_id: learner, period, components: scores, grade, status: 'draft' }, { conflict: true, returning: ['id', 'version', 'grade', 'status'] }))[0];
  if (!result) throw fail(409,'This grade changed or is locked. Reload the class record.');
  await audit(db,actor,'grade.draft.save',result.id);
  return result;
}

const transitions = {
  submit: { permission:'grades.submit', from:['draft','returned'], to:'submitted', teacher:true },
  return: { permission:'grades.review', from:['submitted'], to:'returned' },
  finalize: { permission:'grades.review', from:['submitted'], to:'finalized' },
  publish: { permission:'grades.publish', from:['finalized'], to:'published' },
};

async function gradeTransition(db, actor, input) {
  fields(input,'gradeId','action','remarks','version');
  const action = choice(input.action,Object.keys(transitions),'grade action');
  const step = transitions[action];
  requireSchool(actor,step.permission);
  const id = uuid(input.gradeId);
  const grade = await tableRepository(db, 'school_grades').findOne({ select: ['class_id', 'learner_id', 'submitted_by'], where: { id } });
  if (!grade) throw missing();
  const schoolClass = await classFor(db,actor,grade.class_id,step.teacher);
  if (step.teacher) await enrolled(db,schoolClass,grade.learner_id);
  else if (grade.submitted_by === actor.id) throw fail(403,'A different registrar must review or publish your submission.');
  if (!Number.isSafeInteger(input.version) || input.version < 1) throw fail(422,'The grade version is invalid.');
  const result = (await tableRepository(db, 'school_grades').update([{ id, version: input.version }, sqlText`status=ANY(${step.from}::text[])`], { status: step.to, remarks: value(input.remarks,'Correction remarks',1000,action === 'return'), submitted_by: sqlText`COALESCE(${step.teacher ? actor.id : null}::uuid,submitted_by)`, version: sqlIncrement(1) }, { returning: ['id', 'status', 'version'] }))[0];
  if (!result) throw fail(409,'This grade is no longer available for that action.');
  await audit(db,actor,'grade.' + action,id);
  return result;
}

async function gradeCorrection(db, actor, input) {
  fields(input,'gradeId','correctionId','scores','reason','decision','remarks');
  const review = Boolean(input.correctionId);
  requireSchool(actor,review ? 'grades.correct' : 'grades.request_correction');
  const correction = review ? await tableRepository(db, 'school_grade_corrections').findOne({ select: '*', where: { id: uuid(input.correctionId) }, lock: true }) : null;
  if (review && !correction) throw missing();
  const grade = await tableRepository(db, 'school_grades').findOne({ select: ['id', 'class_id', 'learner_id', 'status'], where: { id: correction?.grade_id ?? uuid(input.gradeId) }, lock: true });
  if (!grade) throw missing();
  const schoolClass = await classFor(db,actor,grade.class_id,!review);
  if (!['finalized','published'].includes(grade.status)) throw fail(409,'Only finalized or published grades can be corrected.');
  if (!review) {
    const result = (await tableRepository(db, 'school_grade_corrections').insert({ grade_id: grade.id, requested_by: actor.id, components: JSON.stringify(input.scores), grade: calculateGrade(schoolClass.grading_policy,input.scores), reason: value(input.reason,'Correction reason',1000) }, { returning: ['id'] }))[0];
    await audit(db,actor,'grade.correction.request',result.id);
    return result;
  }
  if (correction.requested_by === actor.id || correction.decision) throw fail(409,'Another registrar must review this pending correction.');
  const decision = choice(input.decision,['approved','rejected'],'decision');
  if (decision === 'approved') {
    await tableRepository(db, 'school_grades').update({ id: grade.id }, { components: JSON.stringify(correction.components), grade: correction.grade, version: sqlIncrement(1) });
  }
  await tableRepository(db, 'school_grade_corrections').update({ id: correction.id }, { decision, remarks: value(input.remarks,'Review remarks',1000,true) });
  await audit(db,actor,'grade.correction.' + decision,correction.id);
  return { id:correction.id };
}

async function gradingQueue(db, actor) {
  if (!has(actor,'grades.review') && !has(actor,'grades.publish') && !has(actor,'grades.correct')) throw fail(403,'School permission required.');
  await audit(db,actor,'grades.review.read');
  const join = ' JOIN school_classes c ON c.id=g.class_id JOIN school_sections s ON s.id=c.section_id JOIN school_subjects b ON b.id=c.subject_id JOIN school_accounts a ON a.id=g.learner_id';
  const [grades,corrections] = await Promise.all([
    rows(db,"SELECT g.id,g.period,g.grade,g.status,g.version,g.components,a.full_name,b.name AS subject FROM school_grades g" + join + " WHERE " + scope + " AND g.status IN ('submitted','finalized') ORDER BY g.status,a.full_name LIMIT 200",scoped(actor)),
    rows(db,'SELECT k.id,k.reason,k.grade,k.components,g.grade AS current_grade,g.period,a.full_name,b.name AS subject FROM school_grade_corrections k JOIN school_grades g ON g.id=k.grade_id' + join + ' WHERE ' + scope + ' AND k.decision IS NULL ORDER BY k.created_at LIMIT 200',scoped(actor)),
  ]);
  return { grades,corrections };
}

async function saveAttendance(db, actor, input) {
  requireSchool(actor,'attendance.record');
  fields(input,'classId','learnerId','attendedOn','status');
  const schoolClass = await classFor(db,actor,input.classId,true);
  await enrolled(db,schoolClass,input.learnerId);
  const learner = uuid(input.learnerId);
  await tableRepository(db, 'school_attendance').insert({ class_id: schoolClass.id, learner_id: learner, attended_on: date(input.attendedOn,'Attendance date'), status: choice(input.status,attendanceStatuses,'attendance status') }, { conflict: ['class_id', 'learner_id', 'attended_on'], overwrite: ['status'] });
  await audit(db,actor,'attendance.save',learner);
  return { id:schoolClass.id };
}

async function publishNotice(db, actor, input) {
  fields(input,'classId','kind','title','body','eventOn');
  const classId = uuid(input.classId,false);
  requireSchool(actor,classId ? 'class.publish' : 'school.publish');
  if (classId) await classFor(db,actor,classId,true);
  const kind = choice(input.kind,classId ? ['announcement','learning_material','calendar'] : ['announcement','calendar'],'notice type');
  const item = (await tableRepository(db, 'school_notices').insert({ class_id: classId, department_id: classId ? null : actor.departmentId, author_id: actor.id, kind, title: value(input.title,'Title',180), body: value(input.body,'Details',5000), event_on: date(input.eventOn,'Event date',kind === 'calendar') }, { returning: ['id'] }))[0];
  await audit(db,actor,'notice.publish',item.id);
  return item;
}

async function learnerHome(db, actor) {
  requireSchool(actor,'learner.own');
  await audit(db,actor,'learner.own.read',actor.id);
  const eligibleClass = " EXISTS (SELECT 1 FROM school_learner_enrollments e WHERE e.learner_id=? AND e.term_id=c.term_id AND e.section_id=c.section_id AND e.status='enrolled')";
  const [profile,enrollments,classes,grades,attendance,notices] = await Promise.all([
    tableRepository(db, 'school_learner_profiles').findOne({ as: 'l', select: [sqlText`a.full_name`, sqlText`a.email`, sqlText`l.student_id`, sqlText`l.lrn`, sqlText`l.guardian`, sqlText`l.contact`], join: [{ inner: 'school_accounts', as: 'a', on: sqlText`a.id=l.account_id` }], where: sqlText`l.account_id=${actor.id}` }),
    tableRepository(db, 'school_learner_enrollments').find({ as: 'e', select: [sqlText`e.status`, sqlText`t.name AS term`, sqlText`t.academic_year`, sqlText`s.name AS section`, sqlText`s.grade_level`], join: [{ inner: 'school_terms', as: 't', on: sqlText`t.id=e.term_id` }, { inner: 'school_sections', as: 's', on: sqlText`s.id=e.section_id` }], where: sqlText`e.learner_id=${actor.id}`, order: sqlText`t.starts_on DESC`, take: 200 }),
    rows(db,'SELECT ' + classFields + ',ARRAY(SELECT a.full_name FROM school_teacher_assignments ta JOIN school_accounts a ON a.id=ta.teacher_id WHERE ta.class_id=c.id ORDER BY a.full_name) AS teachers' + classJoins + ' WHERE' + eligibleClass + ' ORDER BY t.starts_on DESC,b.name LIMIT 200',[actor.id]),
    tableRepository(db, 'school_grades').find({ as: 'g', select: [sqlText`g.id`, sqlText`g.period`, sqlText`g.grade`, sqlText`b.name AS subject`, sqlText`t.name AS term`, sqlText`t.academic_year`], join: [{ inner: 'school_classes', as: 'c', on: sqlText`c.id=g.class_id` }, { inner: 'school_subjects', as: 'b', on: sqlText`b.id=c.subject_id` }, { inner: 'school_terms', as: 't', on: sqlText`t.id=c.term_id` }], where: [sqlText`g.learner_id=${actor.id}`, sqlText`g.status='published'`], order: sqlText`t.starts_on DESC,b.name,g.period`, take: 500 }),
    tableRepository(db, 'school_attendance').find({ as: 'a', select: [sqlText`a.attended_on`, sqlText`a.status`, sqlText`b.name AS subject`], join: [{ inner: 'school_classes', as: 'c', on: sqlText`c.id=a.class_id` }, { inner: 'school_subjects', as: 'b', on: sqlText`b.id=c.subject_id` }], where: sqlText`a.learner_id=${actor.id}`, order: sqlText`a.attended_on DESC`, take: 500 }),
    rows(db,"SELECT n.id,n.kind,n.title,n.body,n.event_on,n.created_at FROM school_notices n LEFT JOIN school_classes c ON c.id=n.class_id WHERE (n.class_id IS NULL AND (n.department_id IS NULL OR EXISTS(SELECT 1 FROM school_learner_enrollments e JOIN school_sections s ON s.id=e.section_id WHERE e.learner_id=? AND e.status='enrolled' AND s.department_id=n.department_id))) OR" + eligibleClass + ' ORDER BY n.created_at DESC LIMIT 200',[actor.id,actor.id]),
  ]);
  return { profile,enrollments,classes,grades,attendance,notices };
}

async function requests(db, actor) {
  if (has(actor,'requests.own')) return tableRepository(db, 'school_requests').find({ select: '*', where: { learner_id: actor.id }, order: { created_at: 'DESC' }, take: 200 });
  const kinds = requestKinds.filter(kind => has(actor,'requests.' + kind));
  if (!kinds.length) throw fail(403,'School permission required.');
  await audit(db,actor,'requests.read');
  return rows(db,'SELECT r.*,a.full_name FROM school_requests r JOIN school_accounts a ON a.id=r.learner_id WHERE r.kind=ANY(?::text[]) AND (?::uuid IS NULL OR r.department_id=?) ORDER BY r.created_at DESC LIMIT 200',[kinds,...scoped(actor)]);
}

async function requestWrite(db, actor, input) {
  if (!input?.id) {
    requireSchool(actor,'requests.own');
    fields(input,'kind','subject','details','departmentId');
    const kind = choice(input.kind,requestKinds,'request type');
    const record = (await tableRepository(db, 'school_requests').insert({ learner_id: actor.id, department_id: sqlText`COALESCE(${uuid(input.departmentId,false)}::uuid,(SELECT s.department_id FROM school_learner_enrollments e JOIN school_sections s ON s.id=e.section_id JOIN school_terms t ON t.id=e.term_id WHERE e.learner_id=${actor.id} AND e.status='enrolled' ORDER BY t.starts_on DESC LIMIT 1))`, kind, subject: value(input.subject,'Subject',180), details: value(input.details,'Details',2000) }, { returning: ['id'] }))[0];
    await audit(db,actor,'request.create',record.id);
    return record;
  }
  fields(input,'id','status','response');
  const id = uuid(input.id);
  const record = await first(db,'SELECT kind FROM school_requests WHERE id=? AND (?::uuid IS NULL OR department_id=?)',[id,...scoped(actor)]);
  if (!record) throw missing();
  requireSchool(actor,'requests.' + record.kind);
  const status = choice(input.status,['in_progress','completed','declined'],'request status');
  await tableRepository(db, 'school_requests').update({ id }, { status, response: value(input.response,'Response',2000,status !== 'in_progress') });
  await audit(db,actor,'request.' + status,id);
  return { id };
}

export const academicReads = {
  catalog, records, classes:assignedClasses, 'class-record':classRecord, grading:gradingQueue, learner:learnerHome, requests,
};
export const academicWrites = {
  catalog:saveCatalog, records:updateLearner,
  enrollment, grades:gradeDraft, 'grade-transition':gradeTransition, 'grade-correction':gradeCorrection,
  attendance:saveAttendance, notices:publishNotice, requests:requestWrite,
};
