import { sqlNotNull, sqlNow, sqlNull, sqlText, tableRepository } from '../database/tableRepository.js'
import { noteCause } from './diagnostics.js'
import { googleOnboarding, completeGoogleOnboarding, validMobile, setGoogleInitialPassword, markGoogleIdentityVerified } from './googleOnboarding.js'
import express from 'express'
import { getPostgresRuntime } from '../repositories/postgresRuntime.js'
import { getPortalPool } from './database.js'
import { id, now } from './identifiers.js'
import { EserviceEngine } from './eserviceEngine.js'
import { config } from '../config/index.js'
import { writeCitizenFile, readCitizenFile, deleteCitizenFile, isStorageNotFoundError } from './storage.js'
import { getWeatherAt } from './getafeWeather.js'
import { getBarangays } from '../repositories/barangaysRepository.js'
import { actionThrottle, issueCode, issueSmsCode, verifyCode } from './authSecurity.js'
import { hashPassword, verifyPassword } from './passwordHashing.js'
import { smsConfigured } from './sms.js'
import { appointmentSlotLockValues, appointmentAvailability as scheduleAvailability, isExactAppointmentMinute } from './appointmentScheduling.js'
import { putState, stateKey } from './authState.js'
import { createInAppNotification, getNotificationPreferences, notificationEventKey, queueOptionalNotification, saveNotificationPreferences } from './notificationService.js'
import { getResidentPreferences, saveResidentPreferences } from './residentPreferences.js'
import { enqueueEmail } from './redisInfrastructure.js'
import { supportReplyAddress } from './emailSenders.js'
import { contactAcknowledgementTemplate } from '../email/templates/contactAcknowledgement.js'
import crypto from 'node:crypto'
import { optionalSubmissionNotification, persistDocument, submissionId } from './submissionPersistence.js'
import { normalizeMobile } from '../../../src/data/residentContact.js'

export function installCitizenRoutes(app, resident, safeUser, { rotateSession } = {}) {
  app.use('/api/citizen', (req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  const database = () => getPostgresRuntime('portal')
  const ownedApplication = async (db, req, applicationId) => await tableRepository(db, 'applications').findOne({ select: '*', where: { id: applicationId, user_id: req.resident.id } })
  const notify = async (db, userId, title, message, applicationId = null, documentId = null, options = {}) => createInAppNotification({
    db, userId, title, message, applicationId, documentId,
    type: options.type || (documentId ? 'document.received' : applicationId ? 'request.status_changed' : 'account.update'),
    eventKey: options.eventKey,
    userVisible: options.userVisible !== false,
  })
  const queueNotification = options => { void queueOptionalNotification(options).catch(error => console.error('Optional notification queue failed:', error.message)) }
  const dummyPasswordHash = hashPassword(crypto.randomBytes(32).toString('hex'))
  const passwordMatches = async (password, stored) => (await verifyPassword(password, stored, await dummyPasswordHash)).valid
  const confirmSensitivePassword = async (req, res) => {
    const throttle = await actionThrottle('privacy-password-confirm', req.resident.id, 5, 15 * 60 * 1000)
    if (!throttle.allowed) {
      res.setHeader('Retry-After', String(throttle.retryAfter))
      res.status(429).json({ error: 'Too many attempts. Please try again later.', retryAfter: throttle.retryAfter })
      return false
    }
    const password = String(req.body?.password || '')
    if (!password || password.length > 1024 || !await passwordMatches(password, req.resident.password)) {
      res.status(401).json({ error: 'Password confirmation failed. Please try again.' })
      return false
    }
    return true
  }
  // Profile reads only return avatar metadata. Reading the private object here
  // duplicated the later browser image request and coupled the dashboard API
  // to storage availability. The avatar endpoint owns missing/stale-object
  // cleanup and returns the correct image status.
  const usableProfile = async (_db, profile) => profile
  const profileView = profile => {
    if (!profile) return null
    const view = { ...profile, avatar_url: profile.avatar_storage_path ? `/api/citizen/profile/avatar?v=${encodeURIComponent(profile.updated_at || '')}` : null }
    delete view.avatar_storage_path
    return view
  }
  const dayKey = date => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
  const appointmentAvailability = (db, serviceId) => scheduleAvailability((sql, values = []) => db.prepare(sql).all(...values), serviceId)

  app.get('/api/citizen/dashboard', resident, async (req, res) => {
    const db = await database(), userId = req.resident.id
    const applications = await tableRepository(db, 'applications').find({ as: 'a', select: [sqlText`a.*`, sqlText`(SELECT note FROM application_status_history WHERE application_id = a.id AND COALESCE(visibility, 'public') = 'public' ORDER BY created_at DESC LIMIT 1) AS latest_note`], where: sqlText`user_id = ${userId}`, order: sqlText`last_updated DESC` })
    const documents = await tableRepository(db, 'application_documents').find({ select: ['id', 'application_id', 'name', 'verification_status', 'document_kind', 'created_at', sqlText`CASE WHEN storage_path IS NOT NULL AND storage_path != '' THEN 1 ELSE 0 END AS downloadable`], where: { user_id: userId }, order: { created_at: 'DESC' } })
    const payments = await tableRepository(db, 'payments').find({ as: 'p', select: [sqlText`p.*`, sqlText`a.service_name`], join: [{ left: 'applications', as: 'a', on: sqlText`a.id = p.application_id AND a.user_id = p.user_id` }], where: sqlText`p.user_id = ${userId}`, order: sqlText`p.created_at DESC` })
    const settlements = await tableRepository(db, 'settlement_requests').find({ select: '*', where: { user_id: userId }, order: { created_at: 'DESC' } })
    const privacyRequests = await tableRepository(db, 'privacy_requests').find({ select: ['id', 'request_type', 'scope', 'status', 'created_at', 'updated_at', 'review_note'], where: { user_id: userId }, order: { created_at: 'DESC' } })
    const appointments = await tableRepository(db, 'appointments').find({ select: '*', where: { user_id: userId }, order: { appointment_at: 'ASC' } })
    const notifications = await tableRepository(db, 'notifications').find({ select: '*', where: { user_id: userId, archived_at: sqlNull }, order: { created_at: 'DESC' } })
    const profile = await usableProfile(db, await tableRepository(db, 'resident_profiles').findOne({ select: '*', where: { user_id: userId } })) || { full_name: req.resident.name }
    const preferences = await getNotificationPreferences(userId)
    const profilePayload = profileView(profile)
    res.json({ user: safeUser(req.resident), profile: { ...profilePayload, email_notifications: preferences.emailEnabled, email_verified: preferences.emailVerified, avatar_url: profilePayload?.avatar_url || (await googleOnboarding(req.resident)).avatar_url || null }, applications, documents, payments, settlements, privacyRequests, appointments, notifications })
  })
  app.get('/api/citizen/profile', resident, async (req, res) => {
    const db = await database(), profile = await usableProfile(db, await tableRepository(db, 'resident_profiles').findOne({ select: '*', where: { user_id: req.resident.id } }))
    const onboarding = await googleOnboarding(req.resident)
    res.json({ ...profileView(profile || { user_id: req.resident.id, full_name: req.resident.name, verification_status: 'unverified' }), email: req.resident.email, ...onboarding })
  })
  app.put('/api/citizen/profile', resident, async (req, res) => {
    const db = await database(), timestamp = now(), body = req.body || {}
    const googleAccount = (await googleOnboarding(req.resident)).googleAccount
    const result = await db.transaction(async connection => {
      const [previous] = await tableRepository(connection, 'resident_profiles').find({ select: '*', where: { user_id: req.resident.id }, lock: true })
      const fields = { full_name: 160, mobile: 32, gender: 16, barangay: 160, house_lot: 160, street: 160, purok_sitio: 160, municipality: 100, province: 100, zip_code: 16 }
      const profile = { full_name: req.resident.name, municipality: 'Getafe', province: 'Bohol', ...previous }
      for (const [field, limit] of Object.entries(fields)) {
        if (Object.hasOwn(body, field)) {
          if (typeof body[field] !== 'string' || body[field].length > limit) return { error: `Provide a valid ${field.replaceAll('_', ' ')}.`, field }
          profile[field] = body[field].trim()
        }
      }
      profile.mobile = normalizeMobile(profile.mobile)
      if (!String(profile.full_name || '').trim()) return { error: 'Enter your full name.', field: 'full_name' }
      if ((googleAccount || profile.mobile) && !validMobile(profile.mobile)) return { error: 'Enter a valid mobile number with 10–15 digits, such as 0917 123 4567.', field: 'mobile' }
      // A resident's address is self-reported profile data. Publication of
      // barangay directory pages must not block contact or address updates.
      const verifiedAt = normalizeMobile(previous?.mobile) === profile.mobile ? previous?.mobile_verified_at || null : null
      const values = Object.keys(fields).map(field => profile[field] || '')
      await connection.execute(`INSERT INTO resident_profiles (user_id, ${Object.keys(fields).join(', ')}, mobile_verified_at, verification_status, updated_at)
        VALUES (?, ${values.map(() => '?').join(', ')}, ?, 'unverified', ?)
        ON CONFLICT(user_id) DO UPDATE SET ${Object.keys(fields).map(field => `${field}=excluded.${field}`).join(', ')}, mobile_verified_at=excluded.mobile_verified_at, updated_at=excluded.updated_at`, [req.resident.id, ...values, verifiedAt, timestamp])
      const [saved] = await tableRepository(connection, 'resident_profiles').find({ select: '*', where: { user_id: req.resident.id } })
      return { profile: saved }
    })
    if (result.error) return res.status(422).json(result)
    res.json({ ok: true, profile: profileView(result.profile) })
  })
  const mobileVerificationOptions = () => ({
    mobileVerificationEnabled: Boolean(config.get('authentication.mobileVerificationEnabled')),
    mobileVerificationRequired: Boolean(config.get('authentication.requireMobileVerification')),
    sms: Boolean(config.get('authentication.mobileVerificationEnabled') && smsConfigured()),
  })
  const markMobileVerified = async (userId, mobile) => {
    const result = await tableRepository(await database(), 'resident_profiles').update({ user_id: userId, mobile }, { mobile_verified_at: sqlNow })
    return result.changes === 1
  }
  app.post('/api/citizen/mobile-verification/request', resident, async (req, res) => {
    const options = mobileVerificationOptions()
    if (!options.mobileVerificationEnabled) return res.status(403).json({ error: 'Mobile verification is currently disabled.' })
    if (!options.sms) return res.status(503).json({ error: 'SMS verification is not configured. Contact the municipal support team.' })
    const profile = await tableRepository(await database(), 'resident_profiles').findOne({ select: ['mobile', 'mobile_verified_at'], where: { user_id: req.resident.id } })
    if (!validMobile(profile?.mobile)) return res.status(422).json({ error: 'Save a valid mobile number before requesting a code.', field: 'mobile' })
    if (profile.mobile_verified_at) return res.json({ verified: true })
    const throttle = await actionThrottle('mobile-verification-send', req.resident.id, 3, 15 * 60 * 1000)
    if (!throttle.allowed) { res.set('Retry-After', String(throttle.retryAfter)); return res.status(429).json({ error: 'Too many code requests. Try again later.', retryAfter: throttle.retryAfter }) }
    const cooldown = await actionThrottle('mobile-verification-cooldown', req.resident.id, 1, 30000)
    if (!cooldown.allowed) { res.set('Retry-After', String(cooldown.retryAfter)); return res.status(429).json({ error: 'Wait before requesting another code.', retryAfter: cooldown.retryAfter }) }
    try {
      const challengeId = await issueSmsCode(profile.mobile, 'mobile-verification', { userId: req.resident.id, mobile: profile.mobile })
      res.json({ challengeId, mobile: profile.mobile, expiresIn: 600, retryAfter: 30 })
    } catch (error) { noteCause(error); res.status(503).json({ error: 'We could not send the SMS code. Try again later.' }) }
  })
  app.post('/api/citizen/mobile-verification/confirm', resident, async (req, res) => {
    if (!mobileVerificationOptions().mobileVerificationEnabled) return res.status(403).json({ error: 'Mobile verification is currently disabled.' })
    const throttle = await actionThrottle('mobile-verification-confirm', req.resident.id, 10, 15 * 60 * 1000)
    if (!throttle.allowed) { res.set('Retry-After', String(throttle.retryAfter)); return res.status(429).json({ error: 'Too many verification attempts. Try again later.', retryAfter: throttle.retryAfter }) }
    const payload = await verifyCode(String(req.body?.challengeId || ''), String(req.body?.code || ''), 'mobile-verification')
    if (!payload || payload.userId !== req.resident.id) return res.status(422).json({ error: 'Invalid or expired code. Check the code or request a new one.' })
    if (!await markMobileVerified(req.resident.id, payload.mobile)) return res.status(409).json({ error: 'Your mobile number changed. Request a code for your current number.' })
    res.json({ ok: true, mobile: payload.mobile, mobileVerified: true })
  })
  const notificationPreferences = async (req, res) => {
    try { res.json(await getNotificationPreferences(req.resident.id)) }
    catch (error) { noteCause(error); console.error('Notification preferences lookup failed:', error.message); res.status(503).json({ error: 'Notification preferences are temporarily unavailable.' }) }
  }
  const updateNotificationPreferences = async (req, res) => {
    try {
      const body = req.body || {}
      const aliases = ['emailEnabled', 'requestUpdates', 'appointmentUpdates', 'documentUpdates', 'paymentUpdates', 'serviceUpdates', 'municipalAnnouncements', 'eventUpdates', 'accountUpdates']
      const supportedKeys = new Set([...aliases, 'smsNotifications', 'emailNotifications'])
      const unknownKeys = Object.keys(body).filter(key => !supportedKeys.has(key))
      if (unknownKeys.length) return res.status(422).json({ error: 'Unsupported notification preference.' })
      const input = {}
      for (const key of aliases) if (body[key] !== undefined) {
        if (typeof body[key] !== 'boolean') return res.status(422).json({ error: 'Notification preferences must be boolean values.' })
        input[key] = body[key]
      }
      if (body.emailNotifications !== undefined) {
        if (typeof body.emailNotifications !== 'boolean') return res.status(422).json({ error: 'Email notification preference must be a boolean.' })
        input.emailEnabled = body.emailNotifications
      }
      let smsNotifications
      if (body.smsNotifications !== undefined) {
        if (typeof body.smsNotifications !== 'boolean') return res.status(422).json({ error: 'SMS notification preference must be a boolean.' })
        const profile = await tableRepository(await database(), 'resident_profiles').findOne({ select: '*', where: { user_id: req.resident.id } })
        if (body.smsNotifications && (!smsConfigured() || !validMobile(profile?.mobile))) return res.status(422).json({ error: smsConfigured() ? 'Save a valid mobile number before enabling SMS notifications.' : 'SMS notifications are not configured yet.' })
        smsNotifications = body.smsNotifications
      }
      const preferences = await saveNotificationPreferences(req.resident.id, input)
      if (body.smsNotifications !== undefined) {
        const profile = await tableRepository(await database(), 'resident_profiles').findOne({ select: '*', where: { user_id: req.resident.id } })
        const db = await database()
        await tableRepository(db, 'resident_profiles').insert({ user_id: req.resident.id, full_name: profile?.full_name || req.resident.name, mobile: profile?.mobile || '', sms_notifications: smsNotifications ? 1 : 0, municipality: 'Getafe', province: 'Bohol', verification_status: 'unverified', updated_at: now() }, { conflict: ['user_id'], overwrite: ['sms_notifications', 'updated_at'] })
      }
      res.json({ ok: true, ...preferences, emailNotifications: preferences.emailEnabled, ...(smsNotifications === undefined ? {} : { smsNotifications }) })
    } catch (error) { noteCause(error); console.error('Notification preferences update failed:', error.message); res.status(503).json({ error: 'Notification preferences could not be saved.' }) }
  }
  // Keep notification preferences on the authenticated account resource so
  // the server derives the user from the session rather than a client ID.
  app.get('/api/users/me/notification-preferences', resident, notificationPreferences)
  app.patch('/api/users/me/notification-preferences', resident, updateNotificationPreferences)
  app.get('/api/users/me/preferences', resident, async (req, res) => {
    try { res.json({ preferences: await getResidentPreferences(req.resident.id) }) }
    catch (error) { noteCause(error); console.error('Resident preferences lookup failed:', error.message); res.status(503).json({ error: 'Resident preferences are temporarily unavailable.' }) }
  })
  app.patch('/api/users/me/preferences', resident, async (req, res) => {
    try { res.json({ ok: true, preferences: await saveResidentPreferences(req.resident.id, req.body || {}) }) }
    catch (error) {
      if ([400, 422].includes(Number(error.statusCode))) return res.status(Number(error.statusCode)).json({ error: error.message })
      console.error('Resident preferences update failed:', error.message)
      res.status(503).json({ error: 'Resident preferences could not be saved.' })
    }
  })
  app.post('/api/citizen/email-verification/request', resident, async (req, res) => {
    try {
      const throttle = await actionThrottle('notification-email-verification', req.resident.id, 3, 15 * 60 * 1000)
      if (!throttle.allowed) { res.set('Retry-After', String(throttle.retryAfter)); return res.status(429).json({ error: 'Too many verification requests. Try again later.', retryAfter: throttle.retryAfter }) }
      const challengeId = await issueCode(req.resident.email, 'email-verification', { userId: req.resident.id })
      res.json({ challengeId })
    } catch (error) { noteCause(error); console.error('Email verification request failed:', error.message); res.status(503).json({ error: 'We could not send a verification code right now.' }) }
  })
  app.post('/api/citizen/email-verification/confirm', resident, async (req, res) => {
    try {
      const payload = await verifyCode(String(req.body?.challengeId || ''), String(req.body?.code || ''), 'email-verification')
      if (!payload || payload.userId !== req.resident.id) return res.status(401).json({ error: 'Invalid or expired verification code.' })
      await putState(stateKey('verified', req.resident.id), true, 3153600000000)
      await tableRepository(await getPortalPool(), 'portal_users').update({ id: req.resident.id }, { email_verified_at: sqlText`COALESCE(email_verified_at, CURRENT_TIMESTAMP)` })
      res.json({ ok: true, ...(await getNotificationPreferences(req.resident.id)) })
    } catch (error) { noteCause(error); console.error('Email verification confirmation failed:', error.message); res.status(503).json({ error: 'Email verification is temporarily unavailable.' }) }
  })
  app.post('/api/citizen/onboarding/complete', resident, async (req, res) => {
    const onboarding = await googleOnboarding(req.resident)
    if (onboarding.mobileVerificationRequired && !onboarding.mobileVerified) return res.status(422).json({ error: 'Verify your mobile number before completing account setup.', field: 'mobile' })
    if (!await completeGoogleOnboarding(req.resident)) return res.status(422).json({ error: 'Complete your profile and create a password before continuing.' })
    res.json({ ok: true })
  })
  app.get('/api/citizen/onboarding/options', resident, async (req, res) => {
    res.json({ email: true, ...mobileVerificationOptions() })
  })
  app.post('/api/citizen/onboarding/password', resident, async (req, res) => {
    const onboarding = await googleOnboarding(req.resident)
    if (!onboarding.googleAccount || onboarding.passwordSet || !onboarding.setupRequired) return res.status(403).json({ error: 'Initial password setup is unavailable. Use Change password.' })
    const password = typeof req.body?.password === 'string' ? req.body.password : null
    try { await setGoogleInitialPassword(req.resident.id, password) }
    catch (error) {
      if (error.status === 409) return res.status(409).json({ error: 'Initial password setup is already complete. Use Change password.' })
      if (error.status === 422 || error.status === 503) return res.status(error.status).json({ error: error.message })
      throw error
    }
    if (rotateSession) await rotateSession(req, res)
    res.json({ ok: true })
  })
  app.post('/api/citizen/onboarding/verification/request', resident, async (req, res) => {
    if (!(await googleOnboarding(req.resident)).googleAccount) return res.status(403).json({ error: 'This setup is only available to Google accounts.' })
    const method = req.body?.method === 'sms' ? 'sms' : 'email'
    const db = await database(), profile = await tableRepository(db, 'resident_profiles').findOne({ select: ['mobile'], where: { user_id: req.resident.id } })
    if (method === 'sms' && (!smsConfigured() || !validMobile(profile?.mobile))) return res.status(422).json({ error: smsConfigured() ? 'Save a valid mobile number before requesting an SMS code.' : 'SMS verification is not configured. Choose email verification.' })
    const throttle = await actionThrottle('onboarding-code', req.resident.id, 5, 15 * 60 * 1000)
    if (!throttle.allowed) { res.set('Retry-After', String(throttle.retryAfter)); return res.status(429).json({ error: 'Too many verification requests. Try again later.', retryAfter: throttle.retryAfter }) }
    if (method === 'sms' && !mobileVerificationOptions().mobileVerificationEnabled) return res.status(403).json({ error: 'Mobile verification is currently disabled.' })
    const payload = { userId: req.resident.id, method, ...(method === 'sms' ? { mobile: profile.mobile } : {}) }
    const challengeId = method === 'sms' ? await issueSmsCode(profile.mobile, 'google-onboarding', payload) : await issueCode(req.resident.email, 'google-onboarding', payload)
    res.json({ challengeId, method })
  })
  app.post('/api/citizen/onboarding/verification/confirm', resident, async (req, res) => {
    const payload = await verifyCode(String(req.body?.challengeId || ''), String(req.body?.code || ''), 'google-onboarding')
    if (!payload || payload.userId !== req.resident.id) return res.status(401).json({ error: 'Invalid or expired verification code.' })
    if (payload.method === 'sms' && !mobileVerificationOptions().mobileVerificationEnabled) return res.status(403).json({ error: 'Mobile verification is currently disabled.' })
    if (payload.method === 'sms' && !await markMobileVerified(req.resident.id, payload.mobile)) return res.status(409).json({ error: 'Your mobile number changed. Request a code for your current number.' })
    await markGoogleIdentityVerified(req.resident.id, payload.method)
    res.json({ ok: true, method: payload.method })
  })
  app.post('/api/citizen/profile/avatar', resident, express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '5mb' }), async (req, res) => {
    if (!config.get('features.uploads')) return res.status(403).json({ error: 'Profile uploads are currently disabled.' })
    const bytes = req.body, type = req.get('content-type')?.split(';')[0].trim().toLowerCase()
    const signatures = { 'image/jpeg': value => value.toString('hex', 0, 3) === 'ffd8ff', 'image/png': value => value.toString('hex', 0, 8) === '89504e470d0a1a0a', 'image/webp': value => value.toString('ascii', 0, 4) === 'RIFF' && value.toString('ascii', 8, 12) === 'WEBP' }
    if (!Buffer.isBuffer(bytes) || !bytes.length || !signatures[type]?.(bytes)) return res.status(422).json({ error: 'Upload a valid JPEG, PNG or WebP profile photo, up to 5 MB.' })
    const db = await database(), previous = (await tableRepository(db, 'resident_profiles').findOne({ select: ['avatar_storage_path'], where: { user_id: req.resident.id } }))?.avatar_storage_path || null
    const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[type], uploadId = id(), key = `profiles/${req.resident.id}/${uploadId}.${extension}`
    await writeCitizenFile(key, bytes, type)
    try {
      const timestamp = now()
      await tableRepository(db, 'resident_profiles').insert({ user_id: req.resident.id, full_name: req.resident.name, avatar_storage_path: key, verification_status: 'unverified', updated_at: timestamp }, { conflict: ['user_id'], overwrite: ['avatar_storage_path', 'updated_at'] })
    } catch (error) {
      await deleteCitizenFile(key).catch(() => console.error(JSON.stringify({ event: 'avatar_cleanup_required', uploadId })))
      throw error
    }
    if (previous && previous !== key) await deleteCitizenFile(previous).catch(() => console.error(JSON.stringify({ event: 'previous_avatar_cleanup_required', uploadId })))
    res.status(201).json({ ok: true, avatar_url: `/api/citizen/profile/avatar?v=${encodeURIComponent(now())}` })
  })
  const citizenAvatarFailures = new Map()
  app.get('/api/citizen/profile/avatar', resident, async (req, res) => {
    const db = await database(), profile = await tableRepository(db, 'resident_profiles').findOne({ select: ['avatar_storage_path'], where: { user_id: req.resident.id } })
    if (!profile?.avatar_storage_path) {
      res.set('Cache-Control', 'private, max-age=60')
      return res.sendStatus(404)
    }
    const blockedUntil = citizenAvatarFailures.get(req.resident.id) || 0
    if (blockedUntil > Date.now()) {
      const retryAfter = Math.max(1, Math.ceil((blockedUntil - Date.now()) / 1000))
      res.set({ 'Retry-After': String(retryAfter), 'Cache-Control': 'private, max-age=0, must-revalidate' })
      return res.status(503).json({ error: 'Profile image storage is temporarily unavailable.', retryAfter })
    }
    try {
      const bytes = await readCitizenFile(profile.avatar_storage_path)
      const type = profile.avatar_storage_path.endsWith('.png') ? 'image/png' : profile.avatar_storage_path.endsWith('.webp') ? 'image/webp' : 'image/jpeg'
      citizenAvatarFailures.delete(req.resident.id)
      res.set({ 'Cache-Control': 'private, max-age=300', 'Content-Type': type }).send(bytes)
    } catch (error) {
      if (isStorageNotFoundError(error)) {
        // A database row can outlive a local upload after a storage reset or
        // manual cleanup. Clear the stale pointer so future profile metadata
        // resolves to initials instead of an invalid image URL.
        await tableRepository(db, 'resident_profiles').update({ user_id: req.resident.id, avatar_storage_path: profile.avatar_storage_path }, { avatar_storage_path: null }).catch(() => {})
        res.set('Cache-Control', 'private, max-age=60')
        return res.sendStatus(404)
      }
      const blockedUntil = Date.now() + 30_000
      citizenAvatarFailures.set(req.resident.id, blockedUntil)
      res.set({ 'Retry-After': '30', 'Cache-Control': 'private, max-age=0, must-revalidate' })
      return res.status(503).json({ error: 'Profile image storage is temporarily unavailable.', retryAfter: 30 })
    }
  })
  // A browser address-bar navigation cannot send this header. This is an
  // additional browser/API boundary; resident still performs the real auth.
  const citizenFetchOnly = (req, res, next) => {
    if (req.get('X-Requested-With') !== 'GetafeCitizenPortal') {
      if (req.accepts('html')) {
        return res.status(403).type('html').send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Access Restricted · Getafe Citizen Portal</title>
  <style>
    :root { color-scheme: light; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; background: #f8fafc; color: #172033; }
    .card { width: min(100%, 520px); padding: 42px 38px; border: 1px solid #e2e8f0; border-radius: 20px; background: #fff; box-shadow: 0 20px 55px rgba(15, 23, 42, .10); text-align: center; }
    .icon { width: 64px; height: 64px; display: grid; place-items: center; margin: 0 auto 24px; border-radius: 18px; background: #eff6ff; color: #2563eb; }
    .icon svg { width: 30px; height: 30px; fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.8; }
    h1 { margin: 0 0 13px; font-size: clamp(1.7rem, 4vw, 2.15rem); letter-spacing: -.04em; }
    p { margin: 0 auto 26px; max-width: 420px; color: #64748b; font-size: 1rem; line-height: 1.65; }
    .badge { display: inline-flex; align-items: center; padding: 8px 13px; border-radius: 999px; background: #fef2f2; color: #b91c1c; font-size: .78rem; font-weight: 800; letter-spacing: .04em; }
    @media (max-width: 480px) { .card { padding: 34px 24px; } }
  </style>
</head>
<body>
  <main class="card" role="main">
    <div class="icon" aria-hidden="true">
      <svg viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><path d="M12 14v2"/></svg>
    </div>
    <h1>Access Restricted</h1>
    <span class="badge">HTTP 403 Forbidden</span>
  </main>
</body>
</html>`)
      }

      return res.status(403).json({
        error: 'Forbidden',
        message: 'Direct API access restricted. Please use the Getafe Citizen Portal application.',
      })
    }
    next()
  }

  app.get('/api/citizen/weather', citizenFetchOnly, resident, async (req, res) => {
    const db = await database(), profile = await tableRepository(db, 'resident_profiles').findOne({ select: ['barangay'], where: { user_id: req.resident.id } })
    const barangays = await getBarangays()
    const selected = barangays.find(item => item.name.toLowerCase() === String(profile?.barangay || '').trim().toLowerCase())
    if (!selected?.coords) return res.status(404).json({ error: 'Add your barangay to your profile to see local weather.' })
    try { res.json({ barangay: selected.name, ...await getWeatherAt(selected.coords.lat, selected.coords.lng) }) }
    catch (error) { noteCause(error); res.status(502).json({ error: 'Weather is temporarily unavailable.' }) }
  })
  app.get('/api/citizen/applications/:id', resident, async (req, res) => {
    const db = await database(), application = await ownedApplication(db, req, req.params.id)
    if (!application) return res.status(404).json({ error: 'Application not found.' })
    res.json({ ...application, history: await tableRepository(db, 'application_status_history').find({ select: '*', where: [{ application_id: application.id }, sqlText`COALESCE(visibility, 'public') = 'public'`], order: { created_at: 'DESC' } }) })
  })
  app.post('/api/citizen/applications', resident, async (req, res) => {
    const service = (await new EserviceEngine().catalog()).find(item => item.name === req.body?.service_name)
    const concern = req.body?.service_name === 'Report a Concern'
    if (concern) {
      const throttle = await actionThrottle('citizen-concern', `${req.resident.id}:${req.ip || 'unknown'}`, 5, 60 * 60 * 1000)
      if (!throttle.allowed) { res.set('Retry-After', String(throttle.retryAfter)); return res.status(429).json({ error: 'You have reached the hourly concern-report limit. Please try again later.', retryAfter: throttle.retryAfter }) }
    }
    if (!service && !concern) return res.status(422).json({ error: 'Choose an available municipal service.' })
    const details = req.body?.details
    if (!details || typeof details.purpose !== 'string' || !details.purpose.trim() || details.purpose.length > 4000) return res.status(422).json({ error: 'Enter the purpose or details of your request (up to 4,000 characters).' })
    const db = await database(), applicationId = id(), created = now(), reference = `GETAFE-${new Date().getFullYear()}-${applicationId.slice(0, 8).toUpperCase()}`
    const attachment = concern && details.attachment?.data ? details.attachment : null
    let attachmentBytes = null
    if (attachment) {
      const data = String(attachment.data || '')
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length % 4 === 1) return res.status(422).json({ error: 'The supporting file is invalid.' })
      attachmentBytes = Buffer.from(data, 'base64')
      const type = String(attachment.type || '').toLowerCase()
      const signatures = type === 'image/jpeg' ? attachmentBytes.length >= 3 && attachmentBytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
        : type === 'image/png' ? attachmentBytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
          : type === 'application/pdf' ? attachmentBytes.subarray(0, 5).toString('ascii') === '%PDF-'
            : type === 'image/webp' ? (attachmentBytes.length >= 12 && attachmentBytes.toString('ascii', 0, 4) === 'RIFF' && attachmentBytes.toString('ascii', 8, 12) === 'WEBP')
              : type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ? attachmentBytes.subarray(0, 2).toString('ascii') === 'PK'
                : type === 'application/msword' ? attachmentBytes.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) : false
      if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword'].includes(type) || !signatures || attachmentBytes.length > 5 * 1024 * 1024) return res.status(422).json({ error: 'Attach a valid JPG, PNG, PDF, DOC, or DOCX file smaller than 5 MB.' })
    }
    const attachmentId = attachmentBytes ? id() : null
    const attachmentName = attachmentBytes ? String(attachment.name || 'supporting-file').replace(/[\\/\0\r\n]/g, '_').slice(0, 160) : null
    const attachmentPath = attachmentBytes ? `citizen-private/concerns/${req.resident.id}/${attachmentId}` : null
    // Persist required storage before committing a request. Otherwise a failed
    // upload reports failure after the application has already been created.
    const routing = await tableRepository(db, 'services').findOne({ select: ['department_id'], where: [sqlText`lower(name)=lower(${service?.name || 'Report a Concern'})`, { department_id: sqlNotNull }, sqlText`(SELECT count(*) FROM services WHERE lower(name)=lower(${service?.name || 'Report a Concern'}))=1`] })
    if (attachmentBytes) await writeCitizenFile(attachmentPath, attachmentBytes, attachment.type)
    await db.exec('BEGIN')
    try {
      await tableRepository(db, 'applications').insert({ id: applicationId, user_id: req.resident.id, reference_number: reference, service_name: service?.name || 'Report a Concern', status: 'submitted', payment_status: 'not_required', submitted_at: created, last_updated: created, details: JSON.stringify({ purpose: details.purpose.trim() }), department_id: routing?.department_id || null })
      if (attachmentBytes) await tableRepository(db, 'application_documents').insert({ id: attachmentId, application_id: applicationId, user_id: req.resident.id, name: attachmentName, storage_path: attachmentPath, verification_status: 'pending', document_kind: 'uploaded', created_at: created })
      await tableRepository(db, 'application_status_history').insert({ id: id(), application_id: applicationId, status: 'submitted', note: 'Application submitted by resident.', created_at: created })
      await notify(db, req.resident.id, 'Application submitted', `${service?.name || 'Your concern'} has been submitted. Reference: ${reference}.`, applicationId, null, { type: 'request.created', eventKey: notificationEventKey('request.created', { applicationId }) })
      await db.exec('COMMIT')
    } catch (error) { await db.exec('ROLLBACK'); if (attachmentPath) await deleteCitizenFile(attachmentPath).catch(() => {}); throw error }
    queueNotification({ userId: req.resident.id, type: 'request.created', eventId: applicationId, applicationId, data: { name: req.resident.name, serviceName: service?.name || 'Report a Concern', reference, status: 'submitted', applicationId } })
    if (concern && config.get('general.supportEmail')) {
      const subject = `Report a Concern · ${reference}`
      const text = `A resident submitted a report concern.\n\nReference: ${reference}\nResident: ${req.resident.name}\nEmail: ${req.resident.email}\n\nDetails:\n${details.purpose.trim()}`
      const attachments = attachmentBytes ? [{ filename: String(attachment.name || 'supporting-file').replace(/[\\/\r\n]/g, '_').slice(0, 160), content: attachmentBytes, contentType: attachment.type || 'application/octet-stream' }] : []
      try {
        const queuedAttachments = attachments.map(attachment => ({ ...attachment, content: Buffer.isBuffer(attachment.content) ? attachment.content.toString('base64') : attachment.content, encoding: Buffer.isBuffer(attachment.content) ? 'base64' : attachment.encoding }))
        await enqueueEmail({ to: config.get('general.supportEmail'), subject, text, attachments: queuedAttachments, submitter: req.resident.email })
      } catch (error) { console.error('Unable to queue report concern email:', error.message) }
    }
    let acknowledgementStatus = config.get('email.enabled') === true ? 'failed' : 'disabled'
    if (concern && config.get('email.enabled') === true && req.resident.email) {
      const portalName = config.get('general.name') || 'Municipality of Getafe'
      const submittedAt = new Date(created).toLocaleString(config.get('general.locale') || 'en-PH', { timeZone: config.get('general.timezone') || 'Asia/Manila', dateStyle: 'long', timeStyle: 'short' })
      const acknowledgement = contactAcknowledgementTemplate({ recipientName: req.resident.name, referenceNumber: reference, category: 'Report a Concern', subject: `Report a Concern · ${reference}`, submittedAt, portalName, logoUrl: config.get('general.logo') || undefined, supportEmail: supportReplyAddress(config.values) })
      try {
        await enqueueEmail({ to: req.resident.email, subject: `We received your message – ${portalName}`, text: acknowledgement.text, html: acknowledgement.html })
        acknowledgementStatus = 'queued'
      } catch (error) { noteCause(error); console.error(`[email] report concern acknowledgement failed ref=${reference}:`, error.message) }
    }
    res.status(201).json({ id: applicationId, reference_number: reference, ...(concern ? { acknowledgementStatus } : {}) })
  })
  app.post('/api/citizen/settlements', resident, async (req, res) => {
    const allowed = new Set(String(config.get('contact.settlementTypes') || '').split('\n').map(value => value.trim()).filter(Boolean))
    const category = String(req.body?.category || '').trim()
    const referenceNumber = String(req.body?.reference_number || '').trim().slice(0, 80)
    const amount = Number(req.body?.amount)
    const paymentMethod = String(req.body?.payment_method || '').trim()
    const notes = String(req.body?.notes || '').trim().slice(0, 1000)
    if (!allowed.has(category)) return res.status(422).json({ error: 'Choose a valid settlement type.' })
    if (!referenceNumber) return res.status(422).json({ error: 'Enter the notice, stall, fee, or franchise reference number.' })
    if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) return res.status(422).json({ error: 'Enter a valid amount between ₱0.01 and ₱10,000,000.' })
    if (!String(config.get('contact.paymentChannels') || '').split('\n').map(value => value.trim()).filter(Boolean).includes(paymentMethod)) return res.status(422).json({ error: 'Choose a payment channel.' })
    const requestKey = req.get('Idempotency-Key')
    if (requestKey && (requestKey.length > 200 || !/^[\x21-\x7e]+$/.test(requestKey))) return res.status(422).json({ error: 'Use a valid submission identifier.' })
    const values = [category, referenceNumber, amount.toFixed(2), paymentMethod, notes]
    const settlementId = submissionId('settlement', [req.resident.id, requestKey ? ['key', requestKey] : ['content', ...values]])
    const db = await database()
    let created = now(), inserted = false
    await db.exec('BEGIN')
    try {
      await db.prepare('SELECT pg_advisory_xact_lock(hashtext(?), hashtext(?))').get('settlement-submission', settlementId)
      const existing = await tableRepository(db, 'settlement_requests').findOne({ select: '*', where: { id: settlementId, user_id: req.resident.id } })
      if (existing) {
        const previous = [existing.category, existing.reference_number, Number(existing.amount).toFixed(2), existing.payment_method, existing.notes || '']
        if (JSON.stringify(previous) !== JSON.stringify(values)) {
          await db.exec('ROLLBACK')
          return res.status(409).json({ error: 'This submission identifier was already used for a different settlement.' })
        }
        created = existing.created_at
      } else {
        await tableRepository(db, 'settlement_requests').insert({ id: settlementId, user_id: req.resident.id, category, reference_number: referenceNumber, amount: amount.toFixed(2), payment_method: paymentMethod, status: 'for_verification', notes, created_at: created })
        inserted = true
      }
      await db.exec('COMMIT')
    } catch (error) { await db.exec('ROLLBACK').catch(() => {}); throw error }
    const tracking = `SET-${new Date(created).getFullYear()}-${settlementId.slice(0, 8).toUpperCase()}`
    if (inserted) await optionalSubmissionNotification(async () => {
      const notification = await notify(db, req.resident.id, 'Settlement request received', `${category} settlement ${tracking} was submitted for Treasurer verification.`, null, null, { type: 'payment.requires_attention', eventKey: notificationEventKey('payment.requires_attention', { eventId: settlementId }) })
      queueNotification({ userId: req.resident.id, type: 'payment.requires_attention', eventId: settlementId, notificationId: notification.id, data: { name: req.resident.name, serviceName: category, reference: tracking, status: 'Requires attention' } })
    }, settlementId)
    res.status(201).json({ id: settlementId, tracking_number: tracking })
  })
  app.post('/api/citizen/privacy-requests/verify-password', resident, async (req, res) => {
    if (!await confirmSensitivePassword(req, res)) return
    res.json({ ok: true })
  })
  app.post('/api/citizen/privacy-requests', resident, async (req, res) => {
    const allowed = new Set(['account_data', 'uploaded_files', 'close_account', 'all_eligible'])
    const scope = String(req.body?.scope || '')
    if (!allowed.has(scope)) return res.status(422).json({ error: 'Choose a valid privacy request scope.' })
    if (!await confirmSensitivePassword(req, res)) return
    const db = await database(), requestId = id(), created = now(), reference = `PRIV-${new Date().getFullYear()}-${requestId.slice(0, 8).toUpperCase()}`
    await db.exec('BEGIN')
    try {
      await tableRepository(db, 'privacy_requests').insert({ id: requestId, user_id: req.resident.id, request_type: 'Data deletion', scope, status: 'submitted', created_at: created, updated_at: created })
      await tableRepository(db, 'privacy_request_events').insert({ id: id(), request_id: requestId, actor_id: req.resident.id, actor_type: 'resident', event: 'submitted', note: 'Request received. Official records remain protected by applicable retention requirements.', created_at: created })
      await notify(db, req.resident.id, 'Privacy request submitted', `Your data privacy request ${reference} was received and is now Submitted.`, null, null, { type: 'account.update', eventKey: notificationEventKey('account.update', { eventId: requestId }) })
      await db.exec('COMMIT')
    } catch (error) { await db.exec('ROLLBACK'); throw error }
    queueNotification({ userId: req.resident.id, type: 'account.update', eventId: requestId, data: { name: req.resident.name, serviceName: 'Data privacy request', reference, status: 'Submitted' } })
    res.status(201).json({ id: requestId, reference_number: reference, status: 'submitted' })
  })
  app.patch('/api/citizen/notifications/:id/read', resident, async (req, res) => {
    const db = await database()
    const result = await tableRepository(db, 'notifications').update({ id: req.params.id, user_id: req.resident.id }, { read_at: sqlText`COALESCE(read_at, ${now()})` })
    if (!result.changes) return res.status(404).json({ error: 'Notification not found.' })
    res.json({ ok: true })
  })
  app.patch('/api/citizen/notifications/read-all', resident, async (req, res) => {
    const db = await database()
    const result = await tableRepository(db, 'notifications').update({ user_id: req.resident.id, read_at: sqlNull }, { read_at: sqlText`COALESCE(read_at, ${now()})` })
    res.json({ ok: true, updated: result.changes })
  })
  app.get('/api/citizen/appointments/availability', resident, async (req, res) => {
    const service = (await new EserviceEngine().catalog()).find(item => item.id === req.query.service_id)
    if (!service) return res.status(422).json({ error: 'Choose an available service.' })
    res.json(await appointmentAvailability(await database(), service.id))
  })
  app.post('/api/citizen/documents', resident, express.raw({ type: ['application/pdf', 'image/jpeg', 'image/png'], limit: '5mb' }), async (req, res) => {
    const applicationId = String(req.query.application_id || ''), name = String(req.query.name || 'uploaded-document').replace(/[\\/\0\r\n]/g, '_').trim().slice(0, 255)
    const type = req.get('content-type')?.split(';')[0].trim().toLowerCase(), bytes = req.body
    const validSignature = Buffer.isBuffer(bytes) && (type === 'application/pdf' ? bytes.subarray(0, 5).toString('ascii') === '%PDF-' : type === 'image/jpeg' ? bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) : type === 'image/png' ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) : false)
    if (!applicationId || !name || !Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 5 * 1024 * 1024 || !validSignature) return res.status(422).json({ error: 'Upload a valid PDF, JPEG, or PNG smaller than 5 MB.' })
    const db = await database(), application = await ownedApplication(db, req, applicationId)
    if (!application) return res.status(404).json({ error: 'Application not found.' })
    const { document, created } = await persistDocument(db, { applicationId, userId: req.resident.id, name, bytes, type, status: 'pending', kind: 'uploaded', createdAt: now() })
    const documentId = document.id
    if (created) await optionalSubmissionNotification(async () => {
      await notify(db, req.resident.id, 'Document uploaded', `${name} was uploaded to application ${application.reference_number}.`, applicationId, documentId, { type: 'document.received', eventKey: notificationEventKey('document.received', { documentId }) })
      queueNotification({ userId: req.resident.id, type: 'document.received', eventId: documentId, applicationId, documentId, data: { name: req.resident.name, serviceName: application.service_name, reference: application.reference_number, status: 'Received', applicationId, documentId } })
    }, documentId)
    res.status(201).json({ id: documentId, name, status: document.verification_status })
  })
  app.post('/api/citizen/appointments', resident, async (req, res) => {
    const barangays = await getBarangays()
    const service = (await new EserviceEngine().catalog()).find(item => item.id === req.body?.service_id), date = new Date(req.body?.appointment_at), contact = String(req.body?.contact_number || '').replace(/\s+/g, ''), barangay = barangays.find(item => item.id === req.body?.barangay_id)
    if (!service || !isExactAppointmentMinute(date)) return res.status(422).json({ error: 'Choose an available appointment slot.' })
    if (!barangay) return res.status(422).json({ error: 'Choose a barangay for this appointment.' })
    if (!/^09\d{9}$/.test(contact)) return res.status(422).json({ error: 'Enter a valid Philippine mobile number.' })
    if (!String(req.body?.reason || '').trim() || String(req.body.reason).length > 1000) return res.status(422).json({ error: 'Enter a reason of up to 1,000 characters.' })
    const db = await database(), appointmentId = id()
    await db.exec('BEGIN IMMEDIATE')
    let integration, reference
    try {
      // Serialize reservations for one instant across all app replicas before
      // checking remaining capacity. The availability query treats capacity
      // as shared across services, so the lock key must be shared as well.
      await db.prepare('SELECT pg_advisory_xact_lock(hashtext(?), hashtext(?))').get(...appointmentSlotLockValues(date))
      const availability = await appointmentAvailability(db, service.id), day = availability.dates.find(item => item.date === dayKey(date)), time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date)
      if (!day?.slots.some(slot => slot.time === time)) { await db.exec('ROLLBACK'); return res.status(409).json({ error: 'That slot is no longer available. Please select another time.' }) }
      integration = await tableRepository(db, 'barangay_appointment_integrations').findOne({ select: ['notification_email', 'portal_url'], where: { barangay_id: barangay.id } }) || {}
      reference = `GTF-APT-${appointmentId.slice(0, 8).toUpperCase()}`
      await tableRepository(db, 'appointments').insert({ id: appointmentId, user_id: req.resident.id, department: service.department_name || '', service: service.name, service_id: service.id, appointment_at: date.toISOString(), reason: String(req.body?.reason || '').slice(0, 1000), contact_number: contact, barangay: barangay.name, barangay_portal_url: integration.portal_url || null, status: 'requested', created_at: now() })
      await db.exec('COMMIT')
    } catch (error) { await db.exec('ROLLBACK'); throw error }
    try {
      const appointmentNotification = await notify(db, req.resident.id, 'Appointment request received', `Your ${service.name} appointment request for ${date.toLocaleString('en-PH', { timeZone: 'Asia/Manila' })} was received.`, null, null, { type: 'appointment.requested', eventKey: notificationEventKey('appointment.requested', { appointmentId }) })
      queueNotification({ userId: req.resident.id, type: 'appointment.requested', eventId: appointmentId, notificationId: appointmentNotification.id, data: { name: req.resident.name, serviceName: service.name, status: 'Requested', appointmentAt: date.toLocaleString('en-PH', { timeZone: 'Asia/Manila' }), appointmentId } })
    } catch (error) { console.error('Appointment notification creation failed:', error.message) }
    const recipient = integration.notification_email || config.get('general.supportEmail')
    if (recipient) try { await enqueueEmail({ to: recipient, subject: `Appointment request · ${reference}`, text: `A new appointment request was submitted.\n\nReference: ${reference}\nBarangay: ${barangay.name}\nService: ${service.name}\nTime: ${date.toLocaleString('en-PH', { timeZone: 'Asia/Manila' })}\nResident: ${req.resident.name}\nContact: ${contact}\nReason: ${String(req.body?.reason || '').slice(0, 1000)}`, submitter: req.resident.email }) } catch (error) { noteCause(error); console.error('Unable to queue barangay appointment email:', error.message) }
    res.status(201).json({ id: appointmentId, reference_number: reference, status: 'requested', barangay_portal_url: integration.portal_url || null })
  })
  app.get('/api/citizen/documents/:id/download', resident, async (req, res) => {
    const db = await database(), document = await tableRepository(db, 'application_documents').findOne({ select: '*', where: { id: req.params.id, user_id: req.resident.id } })
    if (!document?.storage_path) return res.status(404).json({ error: 'This document is not available for download.' })
    try {
      const bytes = await readCitizenFile(document.storage_path)
      res.set('Content-Type', 'application/octet-stream').set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(document.name)}`).send(bytes)
    } catch (error) {
      // Do not report a missing object as a server outage. This can happen
      // when a development storage directory is recreated independently of
      // the database, or when an administrator removes an old upload.
      if (error?.code === 'ENOENT' || error?.name === 'NoSuchKey' || error?.$metadata?.httpStatusCode === 404) return res.status(404).json({ error: 'This document is no longer available for download.' })
      throw error
    }
  })
  app.use('/api/citizen', (error, req, res, next) => {
    if (res.headersSent) return next(error)
    res.status(error.status === 413 ? 413 : 503).json({ error: error.status === 413 ? 'Files must be smaller than 5 MB.' : 'The citizen service is temporarily unavailable. Please try again.' })
  })
}
