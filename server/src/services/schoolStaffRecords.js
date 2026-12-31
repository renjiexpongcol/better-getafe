import { sqlText, tableRepository } from '../database/tableRepository.js';
import { audit, choice, fail, fields, first, has, missing, requireSchool, rows, uuid, value } from './schoolAccess.js';

const types = ['accounting','guidance','library','health','operations'];
const kinds = actor => types.filter(kind => has(actor,'staff.' + kind));

export const staffReads = {
  'staff-records': async (db, actor) => {
    const allowed = kinds(actor);
    if (!allowed.length || !actor.departmentId) throw fail(403,'A department assignment is required.');
    await audit(db,actor,'department.records.read',actor.departmentId);
    const records = await tableRepository(db, 'school_staff_records').find({ as: 'r', select: [sqlText`r.id`, sqlText`r.kind`, sqlText`r.title`, sqlText`r.details`, sqlText`r.amount`, sqlText`r.status`, sqlText`r.created_at`, sqlText`a.full_name`], join: [{ inner: 'school_accounts', as: 'a', on: sqlText`a.id=r.learner_id` }], where: [sqlText`r.department_id=${actor.departmentId}`, sqlText`r.kind=ANY(${allowed}::text[])`], order: sqlText`r.created_at DESC`, take: 200 });
    const learners = await tableRepository(db, 'school_learner_enrollments').find({ as: 'e', select: [sqlText`a.id`, sqlText`a.full_name`, sqlText`p.student_id`], join: [{ inner: 'school_sections', as: 's', on: sqlText`s.id=e.section_id` }, { inner: 'school_accounts', as: 'a', on: sqlText`a.id=e.learner_id` }, { inner: 'school_learner_profiles', as: 'p', on: sqlText`p.account_id=a.id` }], distinct: true, where: [sqlText`s.department_id=${actor.departmentId}`, sqlText`e.status='enrolled'`], order: sqlText`a.full_name`, take: 200 });
    return { records,learners,kinds:allowed };
  },
  'academic-document': async (db, actor, input) => {
    requireSchool(actor,'documents.manage');
    fields(input,'learnerId');
    const id = uuid(input.learnerId);
    const learner = await tableRepository(db, 'school_accounts').findOne({ as: 'a', select: [sqlText`a.full_name`, sqlText`p.student_id`], join: [{ inner: 'school_learner_profiles', as: 'p', on: sqlText`p.account_id=a.id` }], where: [sqlText`a.id=${id}`, sqlText`(${actor.departmentId}::uuid IS NULL OR EXISTS(SELECT 1 FROM school_learner_enrollments e JOIN school_sections s ON s.id=e.section_id WHERE e.learner_id=a.id AND s.department_id=${actor.departmentId}))`] });
    if (!learner) throw missing();
    await audit(db,actor,'academic.document.generate',id);
    const grades = await tableRepository(db, 'school_grades').find({ as: 'g', select: [sqlText`g.id`, sqlText`g.period`, sqlText`g.grade`, sqlText`b.name AS subject`, sqlText`t.name AS term`, sqlText`t.academic_year`], join: [{ inner: 'school_classes', as: 'c', on: sqlText`c.id=g.class_id` }, { inner: 'school_sections', as: 's', on: sqlText`s.id=c.section_id` }, { inner: 'school_subjects', as: 'b', on: sqlText`b.id=c.subject_id` }, { inner: 'school_terms', as: 't', on: sqlText`t.id=c.term_id` }], where: [sqlText`g.learner_id=${id}`, sqlText`g.status='published'`, sqlText`(${actor.departmentId}::uuid IS NULL OR s.department_id=${actor.departmentId})`], order: sqlText`t.starts_on DESC,b.name,g.period`, take: 500 });
    return { learner,grades };
  },
};

export const staffWrites = {
  'staff-records': async (db, actor, input) => {
    const allowed = kinds(actor);
    if (!allowed.length || !actor.departmentId) throw fail(403,'A department assignment is required.');
    fields(input,'id','kind','learnerId','title','details','amount','status');
    const id = uuid(input.id,false);
    if (id) {
      const record = (await tableRepository(db, 'school_staff_records').update([{ id, department_id: actor.departmentId }, sqlText`kind=ANY(${allowed}::text[])`], { status: choice(input.status,['open','resolved'],'status') }, { returning: ['id'] }))[0];
      if (!record) throw missing();
      await audit(db,actor,'department.record.status',id);
      return record;
    }
    const kind = choice(input.kind,allowed,'record type');
    const learnerId = uuid(input.learnerId);
    const eligible = await tableRepository(db, 'school_learner_enrollments').findOne({ as: 'e', select: [sqlText`1`], join: [{ inner: 'school_sections', as: 's', on: sqlText`s.id=e.section_id` }], where: [sqlText`e.learner_id=${learnerId}`, sqlText`s.department_id=${actor.departmentId}`, sqlText`e.status='enrolled'`], take: 1 });
    if (!eligible) throw missing();
    const amount = input.amount ?? null;
    if (kind === 'accounting' && (!Number.isFinite(amount) || amount < 0 || amount > 9999999999.99 || Number(amount.toFixed(2)) !== amount)) throw fail(422,'Enter a valid amount with at most two decimal places.');
    if (kind !== 'accounting' && amount != null) throw fail(422,'Only accounting records accept an amount.');
    const result = (await tableRepository(db, 'school_staff_records').insert({ learner_id: learnerId, department_id: actor.departmentId, author_id: actor.id, kind, title: value(input.title,'Title',180), details: value(input.details,'Details',2000), amount }, { returning: ['id'] }))[0];
    await audit(db,actor,'department.record.create',result.id);
    return result;
  },
};
