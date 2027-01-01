import { sqlText, tableRepository } from '../database/tableRepository.js'
import { getPortalPool } from './database.js'
import { hashPassword } from './passwordHashing.js'
import { validMobile } from '../../../src/data/residentContact.js'
import { config } from '../config/index.js'
import { validatePasswordForStorage } from './passwordPolicy.js'

export { validMobile } from '../../../src/data/residentContact.js'

export async function rememberGoogleProfile(user, profile) {
  const picture = typeof profile.picture === 'string' && profile.picture.startsWith('https://') ? profile.picture : null
  const pool = await getPortalPool()
  // Without a new picture, the saved one stays.
  await tableRepository(pool, 'google_profiles').insert({ user_id: user.id, picture }, { conflict: ['user_id'], overwrite: picture ? ['picture'] : [] })
  await tableRepository(pool, 'portal_users').update({ id: user.id }, { email_verified_at: sqlText`COALESCE(email_verified_at, CURRENT_TIMESTAMP)` })
}

export async function googleOnboarding(user) {
  const pool = await getPortalPool()
  const [google] = await tableRepository(pool, 'google_profiles').find({ select: '*', where: { user_id: user.id } })
  if (!google) return { setupRequired: false }
  const [profile] = await tableRepository(pool, 'resident_profiles').find({ select: '*', where: { user_id: user.id } })
  const avatar = profile?.avatar_storage_path ? '/api/citizen/profile/avatar' : google.picture
  const mobileVerificationRequired = Boolean(config.get('authentication.requireMobileVerification'))
  const complete = Boolean(profile?.full_name?.trim() && validMobile(profile?.mobile) && user.email && (!mobileVerificationRequired || profile.mobile_verified_at))
  return { setupRequired: !google.completed || !google.password_set || !complete, googleAccount: true, passwordSet: Boolean(google.password_set), avatar_url: avatar, mobile: profile?.mobile || '', profileName: profile?.full_name || user.name, mobileVerified: Boolean(profile?.mobile_verified_at), mobileVerificationRequired }
}

export async function markGooglePasswordSet(userId) { await tableRepository(await getPortalPool(), 'google_profiles').update({ user_id: userId }, { password_set: true, completed: false }) }
export async function setGoogleInitialPassword(userId, password) {
  const validation = await validatePasswordForStorage(password, config.get('authentication.passwordMinLength'))
  if (!validation.ok) throw Object.assign(new Error(validation.error), { status: validation.status, code: 'PASSWORD_POLICY_REJECTED' })
  const encoded = await hashPassword(password)
  const connection = await (await getPortalPool()).getConnection()
  try {
    await connection.beginTransaction()
    const [profile] = await tableRepository(connection, 'google_profiles').find({ select: ['password_set'], where: { user_id: userId }, lock: true })
    if (!profile || profile.password_set) throw Object.assign(new Error('Initial password setup is already complete. Use Change password.'), { status:409 })
    await tableRepository(connection, 'portal_users').update({ id: userId }, { password: encoded, updated_at: new Date() })
    await tableRepository(connection, 'google_profiles').update({ user_id: userId }, { password_set: true, completed: false })
    await connection.commit()
  } catch (error) { await connection.rollback(); throw error }
  finally { connection.release() }
}
export async function markGoogleIdentityVerified(userId, method) { await tableRepository(await getPortalPool(), 'google_profiles').update({ user_id: userId }, { identity_verified: true, verification_method: method, completed: false }) }
export async function completeGoogleOnboarding(user) {
  const pool = await getPortalPool()
  await tableRepository(pool, 'google_profiles').update({ user_id: user.id }, { completed: true })
  if ((await googleOnboarding(user)).setupRequired) { await tableRepository(pool, 'google_profiles').update({ user_id: user.id }, { completed: false }); return false }
  return true
}
