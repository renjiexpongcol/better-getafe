import { sqlNow, sqlText, tableRepository } from '../database/tableRepository.js'
import { getCmsPool } from './database.js'

export async function saveCmsMfa(userId,{enabled,secret,recoveryCodes,verifiedAt,expectedUpdatedAt,expectedEnabled}) {
  const unchanged=expectedUpdatedAt?[sqlText`date_trunc('milliseconds',updated_at)=${expectedUpdatedAt}::timestamptz`,{ mfa_enabled: expectedEnabled ?? !enabled }]:[]
  const result=await tableRepository(await getCmsPool(), 'users').update([{ id: userId }, ...unchanged], { mfa_enabled: enabled, mfa_secret_encrypted: secret, mfa_recovery_codes: JSON.stringify(recoveryCodes), mfa_verified_at: verifiedAt, updated_at: sqlNow })
  if(result.rowCount!==1)throw Object.assign(new Error('Your account changed. Refresh security settings before trying again.'),{status:409})
}

export async function consumeCmsRecoveryCode(userId,code,matches) {
  const connection=await (await getCmsPool()).getConnection()
  try {
    await connection.beginTransaction()
    const [user]=await tableRepository(connection, 'users').find({ select: ['mfa_recovery_codes'], where: { id: userId, mfa_enabled: true }, lock: true })
    const codes=Array.isArray(user?.mfa_recovery_codes)?user.mfa_recovery_codes:[]
    const index=codes.findIndex(hash=>matches(code,hash))
    if(index<0){await connection.commit();return false}
    codes.splice(index,1)
    await tableRepository(connection, 'users').update({ id: userId }, { mfa_recovery_codes: JSON.stringify(codes) })
    await connection.commit();return true
  } catch(error){await connection.rollback();throw error} finally{connection.release()}
}
