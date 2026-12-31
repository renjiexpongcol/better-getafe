import { sqlText, tableRepository } from '../database/tableRepository.js';
import { getPortalPool } from '../services/database.js';
import { getLocalDb, saveLocalDb, isPortalGcp, id, now } from './postgresCompatibility.js';
import { hashPassword } from '../services/passwordHashing.js';
import { validatePasswordForStorage } from '../services/passwordPolicy.js';

export async function getPortalUserByEmail(email) {
  const normalizedEmail = String(email).trim().toLowerCase();
  if (isPortalGcp()) {
    try { const pool = await getPortalPool(); const rows = await tableRepository(pool, 'portal_users').find({ select: ['id', 'name', 'email', 'password', 'role', 'mfa_enabled', 'mfa_secret_encrypted', 'mfa_recovery_codes', 'mfa_verified_at', 'email_verified_at', 'created_at', 'updated_at'], where: sqlText`lower(email) = ${normalizedEmail}`, take: 2 });
    if (rows.length > 1) throw new Error('Multiple resident accounts share this email address.');
    return rows[0] || null;
    } catch (error) { if (process.env.NODE_ENV === 'production' || process.env.AUTH_LOCAL_FALLBACK !== 'true') throw error; }
  }
  
  const db = await getLocalDb();
  if (!db.portal_users) db.portal_users = [];
  const matches = db.portal_users.filter(user => String(user.email || '').trim().toLowerCase() === normalizedEmail);
  if (matches.length > 1) throw new Error('Multiple resident accounts share this email address.');
  return matches[0] || null;
}

export async function getPortalUserById(userId) {
  if (isPortalGcp()) {
    const pool = await getPortalPool();
    const rows = await tableRepository(pool, 'portal_users').find({ select: ['id', 'name', 'email', 'password', 'role', 'mfa_enabled', 'mfa_secret_encrypted', 'mfa_recovery_codes', 'mfa_verified_at', 'email_verified_at', 'created_at', 'updated_at'], where: { id: userId } });
    return rows[0] || null;
  }
  const db = await getLocalDb();
  return (db.portal_users || []).find(user => user.id === userId) || null;
}

export async function savePortalUserMfa(userId, values) {
  const updatedAt = now();
  if (isPortalGcp()) {
    const pool = await getPortalPool();
    await tableRepository(pool, 'portal_users').update({ id: userId }, { mfa_enabled: values.enabled ? 1 : 0, mfa_secret_encrypted: values.secret || null, mfa_recovery_codes: JSON.stringify(values.recoveryCodes || []), mfa_verified_at: values.verifiedAt || null, updated_at: updatedAt });
    return;
  }
  const db = await getLocalDb();
  const user = (db.portal_users || []).find(item => item.id === userId);
  if (!user) throw new Error('Portal user not found.');
  Object.assign(user, { mfa_enabled: Boolean(values.enabled), mfa_secret_encrypted: values.secret || null, mfa_recovery_codes: values.recoveryCodes || [], mfa_verified_at: values.verifiedAt || null, updated_at: updatedAt });
  await saveLocalDb(db);
}

export async function consumePortalRecoveryCode(userId, code, matches) {
  if (isPortalGcp()) {
    const pool = await getPortalPool();
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [user] = await tableRepository(connection, 'portal_users').find({ select: ['mfa_recovery_codes'], where: { id: userId }, lock: true });
      const hashes = Array.isArray(user?.mfa_recovery_codes) ? [...user.mfa_recovery_codes] : JSON.parse(user?.mfa_recovery_codes || '[]');
      const index = hashes.findIndex(hashValue => matches(code, hashValue));
      if (index < 0) { await connection.rollback(); return false; }
      hashes.splice(index, 1);
      await tableRepository(connection, 'portal_users').update({ id: userId }, { mfa_recovery_codes: JSON.stringify(hashes), updated_at: now() });
      await connection.commit();
      return true;
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  }
  const db = await getLocalDb();
  const user = (db.portal_users || []).find(item => item.id === userId);
  const hashes = Array.isArray(user?.mfa_recovery_codes) ? user.mfa_recovery_codes : JSON.parse(user?.mfa_recovery_codes || '[]');
  const index = hashes.findIndex(hashValue => matches(code, hashValue));
  if (index < 0) return false;
  hashes.splice(index, 1);
  user.mfa_recovery_codes = hashes;
  user.updated_at = now();
  await saveLocalDb(db);
  return true;
}

export async function createPortalUser(name, email, password, { passwordValidated = false, generatedPassword = false } = {}) {
  if (!passwordValidated && !generatedPassword) {
    const validation = await validatePasswordForStorage(password);
    if (!validation.ok) throw Object.assign(new Error(validation.error), { status: validation.status, code: 'PASSWORD_POLICY_REJECTED' });
  }
  const created = now();
  const user = { 
    id: id(),
    name,
    email: String(email).toLowerCase(),
    password: await hashPassword(password),
    role: "resident",
    created_at: created,
    updated_at: created 
  };

  if (isPortalGcp()) {
    const pool = await getPortalPool();
    await tableRepository(pool, 'portal_users').insert({ id: user.id, name: user.name, email: user.email, password: user.password, role: user.role, created_at: user.created_at, updated_at: user.updated_at });
    return user;
  }
  
  const db = await getLocalDb();
  if (!db.portal_users) db.portal_users = [];
  if (db.portal_users.find(u => u.email === user.email)) {
    const error = new Error("Duplicate entry");
    error.code = "ER_DUP_ENTRY";
    throw error;
  }
  db.portal_users.push(user);
  await saveLocalDb(db);
  return user;
}
