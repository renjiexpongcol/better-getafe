import { sqlText, tableRepository } from '../database/tableRepository.js';
import { createHash, randomBytes } from 'node:crypto';
import { config } from '../config/index.js';

const entities = ['administrator', 'staff', 'teacher', 'learner'];
const profileTables = { administrator: 'school_admin_profiles', staff: 'school_staff_profiles', teacher: 'school_teacher_profiles', learner: 'school_learner_profiles' };
export const fail = (status, message) => Object.assign(new Error(message), { status });
export const missing = () => fail(404, 'School record not found.');

export function fields(input, ...allowed) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowed.includes(key))) throw fail(422, 'The request contains unsupported fields.');
}

export function value(input, label, max = 160, required = true) {
  if (!required && (input == null || input === '')) return null;
  if (typeof input !== 'string' || !input.trim() || input.trim().length > max || input.includes('\0')) throw fail(422, 'Enter a valid ' + label.toLowerCase() + '.');
  return input.trim();
}

export function choice(input, choices, label) {
  if (!choices.includes(input)) throw fail(422, 'Choose a valid ' + label + '.');
  return input;
}

export function uuid(input, required = true) {
  if (!required && !input) return null;
  if (typeof input !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input)) throw fail(422, 'Choose a valid record.');
  return input.toLowerCase();
}

export const has = (actor, permission) => actor.role?.permissions.includes(permission) === true;
export function requireSchool(actor, permission) {
  if (!has(actor, permission)) throw fail(403, 'School permission required.');
}

export const rows = async (db, sql, params = []) => (await db.execute(sql, params))[0];
export const first = async (db, sql, params = []) => (await rows(db, sql, params))[0];
export const audit = (db, actor, action, recordId = null) => db.execute(
  'INSERT INTO school_audit (actor_id,role_id,action,record_id) VALUES (?,?,?,?)', [actor.id, actor.role?.id ?? null, action, recordId]);

function authenticatorRequirement(session, account) {
  if (config.get('authentication.authenticatorMfaEnabled') === false) return null;
  if (!(account.mfa_enabled === true || account.mfa_enabled === 1)) return 'enroll-authenticator';
  return session.authenticatorVerified === true ? null : 'verify-authenticator';
}
const hash = token => createHash('sha256').update(token).digest('hex');
const email = input => {
  const result = value(input, 'Email', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) throw fail(422, 'Enter a valid email address.');
  return result;
};
const bootstrapEligible = (session, account) => session.kind === 'cms' && account.role === 'super_admin';
const builtinExists = db => tableRepository(db, 'school_user_roles').findOne({ as: 'u', select: [sqlText`1`], join: [{ inner: 'school_roles', as: 'r', on: sqlText`r.id=u.role_id` }], where: sqlText`r.key='super-administrator'`, take: 1 });
const roleSelect = 'SELECT r.id,r.key,r.name,r.entity,r.department_id,coalesce(array_agg(p.permission_id ORDER BY p.permission_id) FILTER (WHERE p.permission_id IS NOT NULL),ARRAY[]::text[]) AS permissions FROM school_roles r LEFT JOIN school_role_permissions p ON p.role_id=r.id';
const rolesFor = (db, id) => rows(db, roleSelect + ' JOIN school_user_roles u ON u.role_id=r.id WHERE u.account_id=? GROUP BY r.id ORDER BY r.name', [id]);
const accountSelect = 'SELECT id,entity,full_name,email,status,created_at FROM school_accounts';
const invalidate = 'UPDATE school_accounts SET access_after=floor(extract(epoch FROM clock_timestamp())*1000)';

export async function actorFor(db, session, account, selectedRole, workspace = false) {
  const actor = await tableRepository(db, 'school_accounts').findOne({ select: ['id', 'entity', 'full_name', 'status', 'access_after'], where: { identity_kind: session.kind, identity_id: session.id } });
  if (!actor) {
    if (workspace) {
      if (!bootstrapEligible(session, account) || await builtinExists(db)) return { roles: [], activationAvailable: true };
      const accessRequirement = authenticatorRequirement(session, account);
      return { roles: [], bootstrap: !accessRequirement, accessRequirement };
    }
    throw fail(403, 'Your account has no school access.');
  }
  if (actor.status !== 'active') throw fail(403, 'Your school account is ' + actor.status + '.');
  if (session.iat <= Number(actor.access_after)) throw fail(401, 'Your school access changed. Sign out and sign in again.');
  const roles = await rolesFor(db, actor.id);
  if (roles.some(role => role.entity === 'administrator')) {
    const accessRequirement = authenticatorRequirement(session, account);
    if (accessRequirement) {
      if (workspace) return { roles: [], accessRequirement };
      throw fail(403, 'Sign in with your authenticator to use your school administrator account.');
    }
  }
  const role = selectedRole ? roles.find(item => item.id === uuid(selectedRole)) : workspace ? roles[0] : null;
  if (!role) throw fail(403, 'Select an assigned school role.');
  const profile = actor.entity === 'learner' ? null : await first(db, 'SELECT department_id FROM ' + profileTables[actor.entity] + ' WHERE account_id=?', [actor.id]);
  const departmentId = role.department_id ?? (role.entity === 'staff' && role.key !== 'registrar' ? profile?.department_id ?? null : null);
  return { ...actor, roles, role, departmentId };
}

export async function entry(db, action, session, account, input) {
  if (action === 'bootstrap') {
    fields(input);
    if (!bootstrapEligible(session, account)) throw fail(403, 'Only a municipal super administrator can set up school administration.');
    if (authenticatorRequirement(session, account)) throw fail(403, 'Use an authenticator-verified sign-in to set up school administration.');
    if (await builtinExists(db)) throw fail(409, 'School administration is already configured.');
    const { id } = (await tableRepository(db, 'school_accounts').insert({ identity_kind: session.kind, identity_id: session.id, entity: 'administrator', email: email(account.email), full_name: value(account.name, 'Name'), status: 'active' }, { returning: ['id'] }))[0];
    await tableRepository(db, 'school_admin_profiles').insert({ account_id: id });
    await db.execute("INSERT INTO school_user_roles(account_id,role_id) SELECT ?,id FROM school_roles WHERE key='super-administrator'", [id]);
    await audit(db, { id }, 'administrator.bootstrap', id);
    return { id };
  }
  fields(input, 'token');
  const token = typeof input.token === 'string' ? input.token.trim().toLowerCase() : '';
  if (!/^[a-f0-9]{64}$/.test(token)) throw fail(422, 'Paste the full 64-character invitation code.');
  const invite = await tableRepository(db, 'school_invitations').findOne({ as: 'i', select: [sqlText`i.id`, sqlText`i.account_id`, sqlText`a.email`], join: [{ inner: 'school_accounts', as: 'a', on: sqlText`a.id=i.account_id` }], where: [sqlText`i.token_hash=${hash(token)}`, sqlText`i.accepted_at IS NULL`, sqlText`i.expires_at>clock_timestamp()`, sqlText`a.status='pending'`, sqlText`a.identity_id IS NULL`] });
  if (!invite || email(account.email) !== invite.email) {
    throw fail(404, 'This invitation could not be accepted. Check the code and sign-in email, or ask your school administrator for a new invitation.');
  }
  if ((await rolesFor(db, invite.account_id)).some(role => role.entity === 'administrator') && authenticatorRequirement(session, account)) throw fail(403, 'Use an authenticator-verified sign-in to accept this invitation.');
  await tableRepository(db, 'school_accounts').update({ id: invite.account_id }, { identity_kind: session.kind, identity_id: session.id, status: 'active' });
  await tableRepository(db, 'school_invitations').update({ id: invite.id }, { accepted_at: sqlText`clock_timestamp()` });
  await audit(db, { id: invite.account_id }, 'invitation.accept', invite.id);
  return { id: invite.account_id };
}

function canDelegate(actor, permissions) {
  return permissions.every(permission => has(actor, permission)
    || ['learner.own','requests.own'].includes(permission)
    || (has(actor, 'academic.delegate') && !['accounts.manage','roles.manage','academic.delegate'].includes(permission)));
}

async function grantableRole(db, actor, roleId) {
  const role = await first(db, roleSelect + ' WHERE r.id=? GROUP BY r.id', [uuid(roleId)]);
  if (!role) throw missing();
  if (!canDelegate(actor, role.permissions) || (actor.departmentId && actor.departmentId !== role.department_id)) throw fail(403, 'You cannot delegate this role.');
  return role;
}

async function issueInvitation(db, actor, accountId) {
  const token = randomBytes(32).toString('hex');
  const invitation = await first(db, "INSERT INTO school_invitations(account_id,token_hash,expires_at) VALUES (?,?,clock_timestamp()+interval '3 days') ON CONFLICT(account_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at,accepted_at=NULL RETURNING id,expires_at", [accountId,hash(token)]);
  await audit(db, actor, 'invitation.issue', invitation.id);
  return { ...invitation, token };
}

async function saveProfile(db, id, entity, input) {
  const contact = value(input.contact, 'Contact', 300, false);
  if (entity === 'learner') {
    const lrn = value(input.lrn, 'LRN', 12, false);
    if (lrn && !/^[0-9]{12}$/.test(lrn)) throw fail(422, 'Enter a 12-digit Learner Reference Number.');
    await tableRepository(db, 'school_learner_profiles').insert({ account_id: id, student_id: value(input.studentId,'Student ID'), lrn, guardian: value(input.guardian,'Guardian',300,false), contact }, { conflict: ['account_id'], overwrite: ['student_id', 'lrn', 'guardian', 'contact'] });
  } else {
    const departmentId = uuid(input.departmentId, entity === 'staff' || entity === 'teacher');
    const employeeId = value(input.employeeId, 'Employee ID', 160, entity === 'teacher');
    await db.execute('INSERT INTO ' + profileTables[entity] + '(account_id,employee_id,department_id,contact) VALUES (?,?,?,?) ON CONFLICT(account_id) DO UPDATE SET employee_id=excluded.employee_id,department_id=excluded.department_id,contact=excluded.contact',
      [id,employeeId,departmentId,contact]);
    if (entity === 'teacher') await tableRepository(db, 'school_teacher_profiles').update({ account_id: id }, { employment_status: value(input.employmentStatus,'Employment status',100) });
  }
}

const profileFields = ['departmentId','employeeId','studentId','lrn','guardian','contact','employmentStatus'];

async function managedEmployee(db,actor,accountId) {
  requireSchool(actor,'accounts.manage');
  const target = await first(db,accountSelect + " WHERE id=? AND entity<>'learner'",[uuid(accountId)]);
  if (!target) throw missing();
  const roles = await rolesFor(db,target.id);
  if (roles.some(role => !canDelegate(actor,role.permissions))) throw fail(403,'You cannot manage this account.');
  return target;
}

async function createAccount(db, actor, input) {
  requireSchool(actor, 'accounts.manage');
  fields(input, 'entity','name','email','roleId', ...profileFields);
  const entity = choice(input.entity, entities, 'entity');
  const role = await grantableRole(db, actor, input.roleId);
  if (role.entity !== entity) throw fail(422, 'Choose a role for the selected entity.');
  if (role.department_id && role.department_id !== uuid(input.departmentId)) throw fail(422, 'Choose the department assigned to this role.');
  const { id } = (await tableRepository(db, 'school_accounts').insert({ entity, email: email(input.email), full_name: value(input.name,'Full name') }, { returning: ['id'] }))[0];
  await saveProfile(db, id, entity, input);
  await tableRepository(db, 'school_user_roles').insert({ account_id: id, role_id: role.id });
  await audit(db, actor, 'account.create', id);
  await audit(db, actor, 'role.assign:' + role.id, id);
  return { id, invitation: await issueInvitation(db, actor, id) };
}

async function protectLastAdministrator(db, roles, losingAccess) {
  if (!losingAccess || !roles.some(role => role.key === 'super-administrator')) return;
  const { total } = await tableRepository(db, 'school_roles').findOne({ as: 'r', select: [sqlText`count(*)::int AS total`], join: [{ inner: 'school_user_roles', as: 'u', on: sqlText`u.role_id=r.id` }, { inner: 'school_accounts', as: 'a', on: sqlText`a.id=u.account_id` }], where: [sqlText`r.key='super-administrator'`, sqlText`a.status='active'`] });
  if (total <= 1) throw fail(409, 'Keep at least one active school super administrator.');
}

async function accountChange(db, actor, input) {
  requireSchool(actor, 'accounts.manage');
  fields(input, 'accountId','action','status','roleId','departmentId');
  const id = uuid(input.accountId);
  const target = await tableRepository(db, 'school_accounts').findOne({ select: ['id', 'status', 'entity', 'identity_id'], where: { id } });
  if (!target) throw missing();
  if (id === actor.id) throw fail(403, 'Another administrator must manage your account.');
  const targetRoles = await rolesFor(db, id);
  if (targetRoles.some(role => !canDelegate(actor, role.permissions))) throw fail(403, 'You cannot manage this account.');
  const action = choice(input.action, ['status','grant','remove','invite','department'], 'action');
  if (action === 'invite') {
    if (target.status !== 'pending') throw fail(409, 'Invitations require a pending account.');
    return { invitation: await issueInvitation(db, actor, id) };
  }
  if (action === 'status') {
    const status = choice(input.status, ['active','suspended','inactive','archived'], 'status');
    if (status === 'active' && !target.identity_id) throw fail(409, 'The account must accept its invitation first.');
    await protectLastAdministrator(db, targetRoles, target.status === 'active' && status !== 'active');
    await tableRepository(db, 'school_accounts').update({ id }, { status });
  } else if (action === 'department') {
    if (target.entity === 'learner') throw fail(422, 'Use enrollment to change a learner’s department.');
    const department = uuid(input.departmentId);
    if (targetRoles.some(role => role.department_id && role.department_id !== department)) throw fail(409, 'Remove roles from the previous department first.');
    await db.execute('UPDATE ' + profileTables[target.entity] + ' SET department_id=? WHERE account_id=?', [department,id]);
  } else {
    requireSchool(actor, 'roles.manage');
    const role = await grantableRole(db, actor, input.roleId);
    if (action === 'remove') {
      await protectLastAdministrator(db, [role], target.status === 'active' && targetRoles.some(item => item.id === role.id));
      await tableRepository(db, 'school_user_roles').delete({ account_id: id, role_id: role.id });
    } else {
      if (role.entity !== target.entity && (role.entity !== 'staff' || target.entity === 'learner')) throw fail(422, 'This role is unavailable for the selected entity.');
      if (role.department_id) {
        const profile = await first(db, 'SELECT department_id FROM ' + profileTables[target.entity] + ' WHERE account_id=?', [id]);
        if (profile?.department_id !== role.department_id) throw fail(422, 'The role belongs to a different department.');
      }
      await tableRepository(db, 'school_user_roles').insert({ account_id: id, role_id: role.id }, { conflict: true });
    }
    await audit(db, actor, 'role.' + action + ':' + role.id, id);
  }
  await db.execute(invalidate + ' WHERE id=?', [id]);
  if (!['grant','remove'].includes(action)) await audit(db, actor, 'account.' + action, id);
  return { id };
}

async function saveRole(db, actor, input) {
  requireSchool(actor, 'roles.manage');
  fields(input, 'id','name','departmentId','permissions');
  const id = uuid(input.id,false);
  const department = uuid(input.departmentId);
  const allowed = (await tableRepository(db, 'school_permissions').find({ select: ['id'] })).map(item => item.id);
  const permissions = input.permissions;
  const excluded = ['roles.manage','academic.delegate','accounts.manage','learner.own','requests.own'];
  if (!Array.isArray(permissions) || permissions.length > allowed.length || new Set(permissions).size !== permissions.length
      || !permissions.every(item => allowed.includes(item) && !excluded.includes(item))) throw fail(422, 'Choose valid permissions for a staff role.');
  if (!canDelegate(actor, permissions)) throw fail(403, 'You cannot delegate these permissions.');
  const name = value(input.name,'Role name');
  const role = id
    ? await first(db, roleSelect + " WHERE r.id=? AND r.key IS NULL AND r.entity='staff' GROUP BY r.id", [id])
    : (await tableRepository(db, 'school_roles').insert({ name, entity: 'staff', department_id: department }, { returning: ['id'] }))[0];
  if (!role) throw missing();
  if (id) {
    const own = await tableRepository(db, 'school_user_roles').findOne({ select: [sqlText`1`], where: { account_id: actor.id, role_id: id } });
    if (own || role.department_id !== department || !canDelegate(actor,role.permissions)) throw fail(403, 'You cannot change this role.');
    await tableRepository(db, 'school_roles').update({ id }, { name });
    await tableRepository(db, 'school_role_permissions').delete({ role_id: id });
    await db.execute(invalidate + ' WHERE id IN (SELECT account_id FROM school_user_roles WHERE role_id=?)',[id]);
  }
  for (const permission of permissions) await tableRepository(db, 'school_role_permissions').insert({ role_id: role.id, permission_id: permission });
  await audit(db,actor,'role.permissions.save',role.id);
  return { id:role.id };
}

export const accessReads = {
  employee: async (db,actor,input) => {
    fields(input,'accountId');
    const account = await managedEmployee(db,actor,input.accountId);
    const profile = await first(db,'SELECT * FROM ' + profileTables[account.entity] + ' WHERE account_id=?',[account.id]);
    await audit(db,actor,'employee.profile.read',account.id);
    return { ...account,...profile };
  },
  profile: async (db, actor) => {
    const profile = await first(db,'SELECT * FROM ' + profileTables[actor.entity] + ' WHERE account_id=?',[actor.id]);
    if (profile?.department_id) {
      profile.department = (await tableRepository(db, 'school_departments').findOne({ select: ['name'], where: { id: profile.department_id } }))?.name;
      delete profile.department_id;
    }
    if (profile) delete profile.account_id;
    await audit(db,actor,'account.profile.read',actor.id);
    return { full_name:actor.full_name,...profile };
  },
  accounts: async (db, actor) => {
    requireSchool(actor,'accounts.manage');
    await audit(db,actor,'accounts.read');
    return rows(db,accountSelect + ' ORDER BY created_at DESC LIMIT 200');
  },
  roles: async (db, actor) => {
    requireSchool(actor,'accounts.manage');
    const roles = await rows(db,roleSelect + ' GROUP BY r.id ORDER BY r.entity,r.name');
    return { roles: roles.map(role => ({...role, delegable: canDelegate(actor,role.permissions)})),
      permissions: (await tableRepository(db, 'school_permissions').find({ select: ['id'], order: { id: 'ASC' } })).map(item => item.id),
      assignments: await tableRepository(db, 'school_user_roles').find({ select: ['account_id', 'role_id'], order: { account_id: 'ASC' }, take: 1000 }) };
  },
  invitations: async (db, actor) => {
    requireSchool(actor,'accounts.manage');
    await audit(db,actor,'invitations.read');
    return tableRepository(db, 'school_invitations').find({ as: 'i', select: [sqlText`i.account_id`, sqlText`a.email`, sqlText`i.expires_at`, sqlText`i.accepted_at`], join: [{ inner: 'school_accounts', as: 'a', on: sqlText`a.id=i.account_id` }], order: sqlText`i.expires_at DESC`, take: 200 });
  },
  audit: async (db, actor) => {
    requireSchool(actor,'audit.read');
    await audit(db,actor,'audit.read');
    return tableRepository(db, 'school_audit').find({ as: 'l', select: [sqlText`l.id`, sqlText`a.full_name`, sqlText`r.name AS role`, sqlText`l.action`, sqlText`l.record_id`, sqlText`l.created_at`], join: [{ inner: 'school_accounts', as: 'a', on: sqlText`a.id=l.actor_id` }, { left: 'school_roles', as: 'r', on: sqlText`r.id=l.role_id` }], order: sqlText`l.created_at DESC`, take: 200 });
  },
  departments: (db, actor) => tableRepository(db, 'school_departments').find({ select: ['id', 'name'], where: sqlText`(${actor.departmentId}::uuid IS NULL OR id=${actor.departmentId})`, order: { name: 'ASC' }, take: 200 }),
  system: async (db, actor) => {
    requireSchool(actor,'system.health');
    return { database:'Connected',settings:await tableRepository(db, 'school_settings').find({ select: ['key', 'value'], order: { key: 'ASC' } }) };
  },
};

export const accessWrites = {
  accounts:createAccount,
  employee: async (db,actor,input) => {
    fields(input,'accountId','name','employeeId','contact','employmentStatus');
    const target = await managedEmployee(db,actor,input.accountId);
    if (target.id === actor.id) throw fail(403,'Another administrator must manage your account.');
    const profile = await first(db,'SELECT department_id FROM ' + profileTables[target.entity] + ' WHERE account_id=?',[target.id]);
    await saveProfile(db,target.id,target.entity,{...input,departmentId:profile?.department_id});
    await tableRepository(db, 'school_accounts').update({ id: target.id }, { full_name: value(input.name,'Full name') });
    await audit(db,actor,'employee.profile.update',target.id);
    return { id:target.id };
  },
  'account-change':accountChange,
  roles:saveRole,
  departments: async (db, actor, input) => {
    requireSchool(actor,'departments.manage');
    fields(input,'id','name');
    const id = uuid(input.id,false);
    const name = value(input.name,'Department name');
    const result = id ? (await tableRepository(db, 'school_departments').update({ id }, { name }, { returning: ['id'] }))[0]
      : (await tableRepository(db, 'school_departments').insert({ name }, { returning: ['id'] }))[0];
    if (!result) throw missing();
    await audit(db,actor,'department.save',result.id);
    return result;
  },
  system: async (db, actor, input) => {
    requireSchool(actor,'system.manage');
    fields(input,'key','value');
    const key = choice(input.key,['school_name','school_contact','school_address'],'setting');
    await tableRepository(db, 'school_settings').insert({ key, value: value(input.value,'Setting',400) }, { conflict: ['key'], overwrite: ['value'] });
    await audit(db,actor,'settings.save',key);
    return { key };
  },
};
