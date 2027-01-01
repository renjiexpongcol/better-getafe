import { sqlNull, sqlText, tableRepository } from '../database/tableRepository.js';
import crypto from 'node:crypto';
import { getCmsPool } from './database.js';
import { hashPassword } from './passwordHashing.js';
import { validatePasswordForStorage } from './passwordPolicy.js';
import { config } from '../config/index.js';

export async function getEmployeeFieldOptions() {
  const pool = await getCmsPool();
  const departments = await tableRepository(pool, 'departments').find({ select: ['name'], where: { published: true }, order: { name: 'ASC' } });
  const saved = await tableRepository(pool, 'employee_profiles').find({ select: ['department', 'office_assignment', 'employment_type', 'employment_status'], distinct: true });
  const unique = values => [...new Set(values.filter(value => typeof value === 'string' && value.trim()))].sort((a, b) => a.localeCompare(b));
  return {
    departments: unique([...departments.map(item => item.name), ...saved.map(item => item.department)]),
    offices: unique([...departments.map(item => item.name), ...saved.map(item => item.office_assignment)]),
    employmentTypes: unique(['Permanent', 'Temporary', 'Casual', 'Contractual', 'Job Order', 'Contract of Service', 'Coterminous', ...saved.map(item => item.employment_type)]),
    employmentStatuses: unique(['Active', 'On Leave', 'Suspended', 'Separated', 'Retired', 'Resigned', 'Terminated', ...saved.map(item => item.employment_status)]),
  };
}

export async function employeeDepartmentAccess(db, groupIds, departmentIds, role) {
  if (!Array.isArray(departmentIds) || departmentIds.length > 30 || departmentIds.some(value => typeof value !== 'string' || !value)) throw Object.assign(new Error('Select valid servicing departments.'), { status: 422 });
  const departments = [...new Set(departmentIds)];
  const grants = await tableRepository(db, 'auth_group_permissions').find({ select: ['permission_id'], where: sqlText`group_id=ANY(${groupIds}::text[])` });
  if (role === 'staff' && grants.some(grant => grant.permission_id === 'requests.department.view') && !departments.length) throw Object.assign(new Error('Select at least one servicing department for department queue access.'), { status: 422 });
  for (const departmentId of departments) {
    if (!await tableRepository(db, 'departments').findOne({ select: ['id'], where: { id: departmentId, published: true }, lock: 'share' })) throw Object.assign(new Error('Choose an active servicing department.'), { status: 422 });
  }
  return departments;
}

export async function provisionEmployee(values, userId, actor, pool = null) {
  if (!userId && (!Array.isArray(values.group_ids) || !values.group_ids.length)) throw Object.assign(new Error('Select at least one permission group before creating an employee.'), { status: 422 });
  if (!userId && values.password !== undefined) {
    const validation = await validatePasswordForStorage(values.password, config.get('authentication.passwordMinLength'));
    if (!validation.ok) throw Object.assign(new Error(validation.error), { status: validation.status, code: 'PASSWORD_POLICY_REJECTED' });
  }
  const connection = await (pool || await getCmsPool()).getConnection();
  const timestamp = new Date();
  const creating = !userId;
  let previous = null;
  userId ||= crypto.randomUUID();
  try {
    await connection.beginTransaction();
    await connection.execute("SELECT set_config('app.employee_creator',?,true)", [actor.id]);
    if (creating) {
      await tableRepository(connection, 'users').insert({ id: userId, name: values.name, email: values.email, password: await hashPassword(values.password || crypto.randomBytes(48).toString('base64url')), role: values.role, created_at: timestamp, updated_at: timestamp, password_setup_required: true });
      await tableRepository(connection, 'auth_user_bootstrap').insert({ user_id: userId, created_at: timestamp });
      for (const groupId of new Set(values.group_ids || [])) {
        const groups = await tableRepository(connection, 'auth_groups').find({ select: ['id'], where: { id: groupId, enabled: true, archived_at: sqlNull }, lock: 'share' });
        if (!groups.length) throw Object.assign(new Error('Selected permission group is unavailable.'), { status:422 });
        if (values.grantablePermissions) {
          const grants = await tableRepository(connection, 'auth_group_permissions').find({ select: ['permission_id'], where: { group_id: groupId }, lock: 'share' });
          if (grants.some(grant => !values.grantablePermissions.includes(grant.permission_id))) throw Object.assign(new Error('You cannot grant permissions you do not hold.'), { status:403 });
        }
        await tableRepository(connection, 'auth_user_groups').insert({ user_id: userId, group_id: groupId, created_at: timestamp, created_by: actor.id });
      }
      const departmentIds = await employeeDepartmentAccess(connection, values.group_ids, values.department_ids || [], values.role);
      for (const departmentId of departmentIds) await tableRepository(connection, 'eservice_department_members').insert({ user_id: userId, department_id: departmentId });
    } else {
      const records = await tableRepository(connection, 'users').find({ as: 'u', select: [sqlText`u.name`, sqlText`u.email`, sqlText`u.role`, sqlText`p.department`, sqlText`p.position`], join: [{ inner: 'employee_profiles', as: 'p', on: sqlText`p.user_id=u.id` }], where: sqlText`u.id=${userId}`, lock: true });
      if (!records.length) throw Object.assign(new Error('Employee not found.'), { status:404 });
      previous = records[0];
      await tableRepository(connection, 'users').update({ id: userId }, { name: values.name, email: values.email, role: values.role, updated_at: timestamp });
    }
    await tableRepository(connection, 'employee_profiles').update({ user_id: userId }, { department: values.department, position: values.position });
    const profiles = await tableRepository(connection, 'employee_profiles').find({ select: ['eid'], where: { user_id: userId } });
    if (!profiles.length) throw new Error('Employee profile provisioning failed.');
    await tableRepository(connection, 'auth_audit_logs').insert({ id: crypto.randomUUID(), actor_id: actor.id, action: creating ? 'EMPLOYEE_CREATED' : 'EMPLOYEE_UPDATED', target_type: 'user', target_id: userId, previous_value: previous ? JSON.stringify(previous) : null, new_value: JSON.stringify({ eid:profiles[0].eid,name:values.name,email:values.email,role:values.role,department:values.department,position:values.position,group_ids:values.group_ids,department_ids:values.department_ids }), correlation_id: crypto.randomUUID(), created_at: timestamp });
    await connection.commit();
    return { id:userId,eid:profiles[0].eid };
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}

export async function getEmployeeProfile(userId) {
  const pool = await getCmsPool();
  const rows = await tableRepository(pool, 'employee_profiles').find({ as: 'p', select: [sqlText`p.*`, sqlText`p.hire_date::text AS hire_date`, sqlText`u.name`, sqlText`u.email`, sqlText`u.role`, sqlText`u.created_at AS account_created_at`, sqlText`u.updated_at AS account_updated_at`, sqlText`u.mfa_enabled`, sqlText`(u.mfa_secret_encrypted IS NOT NULL AND u.mfa_verified_at IS NOT NULL) AS mfa_enrolled`, sqlText`u.mfa_verified_at`, sqlText`u.last_login_at`, sqlText`u.password_setup_required`, sqlText`u.avatar_storage_path`, sqlText`c.name AS creator_name`, sqlText`cp.eid AS creator_eid`], join: [{ inner: 'users', as: 'u', on: sqlText`u.id=p.user_id` }, { left: 'users', as: 'c', on: sqlText`c.id=p.created_by` }, { left: 'employee_profiles', as: 'cp', on: sqlText`cp.user_id=c.id` }], where: sqlText`p.user_id=${userId}` });
  if (!rows.length) return null;
  const groups = await tableRepository(pool, 'auth_groups').find({ as: 'g', select: [sqlText`g.id`, sqlText`g.name`], join: [{ inner: 'auth_user_groups', as: 'ug', on: sqlText`ug.group_id=g.id` }], where: [sqlText`ug.user_id=${userId}`, sqlText`g.archived_at IS NULL`], order: sqlText`g.name` });
  const profile = rows[0];
  return { ...profile,groups,account_status:profile.role === 'disabled' ? 'Disabled' : 'Active',password_status:profile.password_setup_required ? 'Password Setup Required' : 'Password Set',mfa_status:profile.mfa_enabled ? 'Enabled' : profile.mfa_enrolled ? 'Disabled (enrolled)' : 'Not enrolled' };
}

export async function updateEmployeePersonnel(userId, values, actor) {
  const fields = ['phone','hire_date','employment_type','office_assignment','supervisor_id','employment_status'];
  if (!values || Object.keys(values).some(field => !fields.includes(field))) throw Object.assign(new Error('Only personnel fields can be edited here.'), { status:422 });
  for (const [field,value] of Object.entries(values)) {
    const max = field === 'phone' ? 32 : ['employment_type','employment_status'].includes(field) ? 64 : 160;
    if (value !== null && (typeof value !== 'string' || value.length > max)) throw Object.assign(new Error('Personnel details are invalid.'), { status:422 });
    if (field === 'hire_date' && value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value)) || new Date(value).toISOString().slice(0,10) !== value)) throw Object.assign(new Error('Enter a valid hire date.'), { status:422 });
    if (field === 'employment_status' && !value?.trim()) throw Object.assign(new Error('Employment status is required.'), { status:422 });
  }
  const connection = await (await getCmsPool()).getConnection();
  try {
    await connection.beginTransaction();
    const previous = await tableRepository(connection, 'employee_profiles').find({ select: '*', where: { user_id: userId }, lock: true });
    if (!previous.length) throw Object.assign(new Error('Employee not found.'), { status:404 });
    for (const [field,value] of Object.entries(values)) await tableRepository(connection, 'employee_profiles').update({ user_id: userId }, { [field]: value || null });
    await tableRepository(connection, 'auth_audit_logs').insert({ id: crypto.randomUUID(), actor_id: actor.id, action: 'EMPLOYEE_PERSONNEL_UPDATED', target_type: 'user', target_id: userId, previous_value: JSON.stringify(Object.fromEntries(Object.keys(values).map(field => [field,previous[0][field]]))), new_value: JSON.stringify(values), correlation_id: crypto.randomUUID(), created_at: new Date() });
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}
