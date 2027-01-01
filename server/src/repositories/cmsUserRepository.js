import { sqlNow, sqlText, tableRepository } from '../database/tableRepository.js';
import { provisionEmployee } from '../services/employeeProvisioning.js';
import { getCmsPool } from '../services/database.js';
import { getLocalDb, saveLocalDb, isGcp } from './postgresCompatibility.js';

export async function getCmsUsers() {
  if (isGcp()) {
    try {
      const pool = await getCmsPool();
      const rows = await tableRepository(pool, 'users').find({ as: 'u', select: [sqlText`u.*`, sqlText`p.eid`, sqlText`p.department`, sqlText`p.position`], join: [{ left: 'employee_profiles', as: 'p', on: sqlText`p.user_id=u.id` }] });
      return rows;
    } catch (error) {
      if (process.env.NODE_ENV === 'production' || process.env.AUTH_LOCAL_FALLBACK !== 'true') throw error;
      console.warn('PostgreSQL unavailable; using local development accounts.');
      return (await getLocalDb()).users;
    }
  } else {
    const db = await getLocalDb();
    return db.users;
  }
}

export async function saveCmsAccount(values,userId,actor = { id:'system' }) {
  return (await provisionEmployee(values,userId,actor)).id;
}

export async function saveCmsAvatar(userId, avatarStoragePath) {
  if (isGcp()) {
    const pool = await getCmsPool();
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await tableRepository(connection, 'users').update({ id: userId }, { avatar_storage_path: avatarStoragePath });
      await tableRepository(connection, 'employee_profiles').update({ user_id: userId }, { updated_at: sqlNow });
      await connection.commit();
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    } finally { connection.release(); }
  } else {
    const db = await getLocalDb();
    const user = db.users.find(item => item.id === userId);
    if (!user) throw new Error('Account unavailable.');
    user.avatar_storage_path = avatarStoragePath;
    await saveLocalDb(db);
  }
}

export async function getCmsUserById(userId) {
  if (isGcp()) {
    const rows = await tableRepository(await getCmsPool(), 'users').find({ as: 'u', select: [sqlText`u.*`, sqlText`p.eid`, sqlText`p.department`, sqlText`p.position`], join: [{ left: 'employee_profiles', as: 'p', on: sqlText`p.user_id=u.id` }], where: sqlText`u.id=${userId}` });
    return rows[0] || null;
  }
  const users = await getCmsUsers();
  return users.find(u => u.id === userId) || null;
}

// Disabled accounts use the existing disabled role. There is no separate username
// column: email is the account login identifier.
export async function searchDepartmentStaff(query, limit = 10, offset = 0) {
  const rows = await tableRepository(await getCmsPool(), 'users').find({ as: 'u', select: [sqlText`u.id`, sqlText`u.name`, sqlText`u.email`, sqlText`p.eid`, sqlText`p.department`, sqlText`p.position`], join: [{ inner: 'employee_profiles', as: 'p', on: sqlText`p.user_id=u.id` }], where: [sqlText`u.role IN ('staff','admin','super_admin','it_support','content_manager')`, sqlText`(strpos(lower(u.name),lower(${query}))>0 OR strpos(lower(u.email),lower(${query}))>0 OR strpos(p.eid,${query.replace(/^EID\s*/i,'')})>0 OR strpos(lower(p.department),lower(${query}))>0 OR strpos(lower(p.position),lower(${query}))>0)`], order: sqlText`lower(u.name),u.id`, take: limit+1, skip: offset });
  return { items:rows.slice(0,limit),has_more:rows.length > limit };
}

export async function getCmsUserByEmail(email) {
  const normalizedEmail = String(email).trim().toLowerCase();
  const users = await getCmsUsers();
  const matches = users.filter(user => String(user.email || '').trim().toLowerCase() === normalizedEmail);
  if (matches.length > 1) throw new Error('Multiple administrator accounts share this email address.');
  return matches[0] || null;
}
