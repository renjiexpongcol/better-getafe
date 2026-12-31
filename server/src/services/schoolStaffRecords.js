import { sqlText, tableRepository } from '../database/tableRepository.js';
import { audit, choice, fail, fields, first, has, missing, requireSchool, rows, uuid, value } from './schoolAccess.js';

const types = ['accounting','guidance','library','health','operations'];
const kinds = actor => types.filter(kind => has(actor,'staff.' + kind));

export const staffReads = {
  'staff-records': async (db, actor) => {
    const allowed = kinds(actor);
    if (!allowed.length || !actor.departmentId) throw fail(403,'A department assignment is required.');
    await audit(db,actor,'department.records.read',actor.departmentId);
    const records = await rows(db,'SELECT r.id,r.kind,r.title,r.details,r.amount,r.status,r.created_at,a.full_name FROM school_staff_records r JOIN school_accounts a ON a.id=r.learner_id WHERE r.department_id=? AND r.kind=ANY(?::text[]) ORDER BY r.created_at DESC LIMIT 200',[actor.departmentId,allowed]);
    const learners = await rows(db,"SELECT DISTINCT a.id,a.full_name,p.student_id FROM school_learner_enrollments e JOIN school_sections s ON s.id=e.section_id JOIN school_accounts a ON a.id=e.learner_id JOIN school_learner_profiles p ON p.account_id=a.id WHERE s.department_id=? AND e.status='enrolled' ORDER BY a.full_name LIMIT 200",[actor.departmentId]);
    return { records,learners,kinds:allowed };
  },
  'academic-document': async (db, actor, input) => {
    requireSchool(actor,'documents.manage');
    fields(input,'learnerId');
    const id = uuid(input.learnerId);
    const learner = await first(db,'SELECT a.full_name,p.student_id FROM school_accounts a JOIN school_learner_profiles p ON p.account_id=a.id WHERE a.id=? AND (?::uuid IS NULL OR EXISTS(SELECT 1 FROM school_learner_enrollments e JOIN school_sections s ON s.id=e.section_id WHERE e.learner_id=a.id AND s.department_id=?))',
      [id,actor.departmentId,actor.departmentId]);
    if (!learner) throw missing();
    await audit(db,actor,'academic.document.generate',id);
    const grades = await rows(db,"SELECT g.id,g.period,g.grade,b.name AS subject,t.name AS term,t.academic_year FROM school_grades g JOIN school_classes c ON c.id=g.class_id JOIN school_sections s ON s.id=c.section_id JOIN school_subjects b ON b.id=c.subject_id JOIN school_terms t ON t.id=c.term_id WHERE g.learner_id=? AND g.status='published' AND (?::uuid IS NULL OR s.department_id=?) ORDER BY t.starts_on DESC,b.name,g.period LIMIT 500",
      [id,actor.departmentId,actor.departmentId]);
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
    const eligible = await first(db,"SELECT 1 FROM school_learner_enrollments e JOIN school_sections s ON s.id=e.section_id WHERE e.learner_id=? AND s.department_id=? AND e.status='enrolled' LIMIT 1",[learnerId,actor.departmentId]);
    if (!eligible) throw missing();
    const amount = input.amount ?? null;
    if (kind === 'accounting' && (!Number.isFinite(amount) || amount < 0 || amount > 9999999999.99 || Number(amount.toFixed(2)) !== amount)) throw fail(422,'Enter a valid amount with at most two decimal places.');
    if (kind !== 'accounting' && amount != null) throw fail(422,'Only accounting records accept an amount.');
    const result = (await tableRepository(db, 'school_staff_records').insert({ learner_id: learnerId, department_id: actor.departmentId, author_id: actor.id, kind, title: value(input.title,'Title',180), details: value(input.details,'Details',2000), amount }, { returning: ['id'] }))[0];
    await audit(db,actor,'department.record.create',result.id);
    return result;
  },
};
