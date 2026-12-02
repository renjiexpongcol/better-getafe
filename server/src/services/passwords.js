import { createHmac } from 'node:crypto';
import { getCmsPool, getPortalPool } from './database.js';
import { hashPassword } from './passwordHashing.js';

export function passwordResetProof(account, kind, secret) {
  return createHmac('sha256', secret)
    .update(JSON.stringify(['password-reset', kind, account.id, account.email, account.role, account.password]))
    .digest('hex');
}

export async function replacePassword(id, kind, password, { touchUpdatedAt = true, expectedAccount } = {}) {
  const table = kind === 'cms' ? 'users' : 'portal_users';
  const pool = await (kind === 'cms' ? getCmsPool() : getPortalPool());
  const encoded = await hashPassword(password);
  const changes = touchUpdatedAt ? `${kind === 'cms' ? ', password_setup_required=FALSE' : ''}, updated_at=?` : '';
  const params = touchUpdatedAt ? [encoded, new Date(), id] : [encoded, id];
  if (expectedAccount) {
    const [rows] = await pool.execute(`UPDATE ${table} SET password=?${changes} WHERE id=? AND password=? AND email=? AND role=? RETURNING id`,
      [...params, expectedAccount.password, expectedAccount.email, expectedAccount.role]);
    return rows.length ? encoded : null;
  }
  await pool.execute(`UPDATE ${table} SET password=?${changes} WHERE id=?`, params);
  return encoded;
}
