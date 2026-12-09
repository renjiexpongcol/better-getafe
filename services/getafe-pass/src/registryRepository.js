import { randomUUID } from 'node:crypto'
import { decideResidentSelfFieldAccess, fieldsForScopes, generateGetafePassId, projectAuthorizedFields } from '@getafe/pass-core'

const purposeCodePattern = /^[a-z0-9][a-z0-9._:-]{2,99}$/i
const toStringSet = values => new Set((values || []).filter(value => typeof value === 'string'))

function currentPurpose(policy, purpose) {
  if (!policy?.purpose_id || policy.purpose_code !== purpose || !policy.purpose_active) return false
  const now = Date.now()
  return (!policy.effective_from || new Date(policy.effective_from).getTime() <= now)
    && (!policy.expires_at || new Date(policy.expires_at).getTime() > now)
}

export function createResidentRepository({ pool, environment }) {
  const platformAdminScope = 'getafe-pass:platform-admin'

  async function authorizePlatformAdmin(client, identity, requestId) {
    const app = (await client.query(`SELECT a.id AS application_id,a.department_id,a.enabled AS application_enabled,d.enabled AS department_enabled,
        EXISTS(SELECT 1 FROM getafe_pass.application_scopes s WHERE s.application_id=a.id AND s.scope=$3
          AND s.enabled=TRUE) AS admin_scope_approved
      FROM getafe_pass.applications a JOIN getafe_pass.departments d ON d.id=a.department_id
      WHERE a.oauth_client_id=$1 AND a.environment=$2 LIMIT 1`, [identity.clientId, environment, platformAdminScope])).rows[0] || null
    const allowed = Boolean((identity.roles || []).includes('getafe-pass-platform-admin')
      && app?.application_enabled && app?.department_enabled && app.admin_scope_approved)
    return { app, allowed }
  }

  async function recordAdminAccess(client, identity, requestId, app, allowed, reasonCode) {
    await client.query(`INSERT INTO getafe_pass.data_access_events
      (id,request_id,application_id,department_id,scopes,fields,outcome,reason_code)
      VALUES($1,$2,$3,$4,$5,'{}',$6,$7)`, [randomUUID(), requestId, app?.application_id || null,
      app?.department_id || null, identity.scopes, allowed ? 'allowed' : 'denied', reasonCode])
  }

  async function listDepartments(identity) {
    const requestId = identity.requestId || randomUUID()
    const client = await pool.connect()
    let transaction = false
    try {
      await client.query('BEGIN')
      transaction = true
      const { app, allowed } = await authorizePlatformAdmin(client, identity, requestId)
      if (!allowed) {
        await recordAdminAccess(client, identity, requestId, app, false, 'platform_admin_required')
        await client.query('COMMIT'); transaction = false
        return { status: 403, body: { error: 'Platform administrator access is required.', code: 'ADMIN_ACCESS_REQUIRED' } }
      }
      const departments = (await client.query(`SELECT id,code,name,enabled,created_at,updated_at
        FROM getafe_pass.departments ORDER BY code,id`)).rows
      await recordAdminAccess(client, identity, requestId, app, true, 'departments_listed')
      await client.query('COMMIT'); transaction = false
      return { status: 200, body: { departments } }
    } catch (error) {
      if (transaction) await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally { client.release() }
  }

  async function createDepartment(identity, input) {
    const requestId = identity.requestId || randomUUID()
    const client = await pool.connect()
    let transaction = false
    try {
      await client.query('BEGIN'); transaction = true
      const { app, allowed } = await authorizePlatformAdmin(client, identity, requestId)
      if (!allowed) {
        await recordAdminAccess(client, identity, requestId, app, false, 'platform_admin_required')
        await client.query('COMMIT'); transaction = false
        return { status: 403, body: { error: 'Platform administrator access is required.', code: 'ADMIN_ACCESS_REQUIRED' } }
      }
      const id = randomUUID()
      await client.query('INSERT INTO getafe_pass.departments(id,code,name,enabled) VALUES($1,$2,$3,FALSE)', [id, input.code, input.name])
      await client.query(`INSERT INTO getafe_pass.audit_events
        (id,actor_issuer,actor_subject,action,target_type,target_id,reason,metadata,request_id)
        VALUES($1,$2,$3,'department.drafted','department',$4,'Platform administrator registered a disabled department',jsonb_build_object('code',$5::text),$6)`,
      [randomUUID(), identity.issuer, identity.subject, id, input.code, requestId])
      await recordAdminAccess(client, identity, requestId, app, true, 'department_drafted')
      await client.query('COMMIT'); transaction = false
      return { status: 201, body: { department: { id, code: input.code, name: input.name, enabled: false } } }
    } catch (error) {
      if (transaction) await client.query('ROLLBACK').catch(() => {})
      if (error?.code === '23505') return { status: 409, body: { error: 'A department with that code already exists.', code: 'DEPARTMENT_EXISTS' } }
      throw error
    } finally { client.release() }
  }

  async function listApplications(identity) {
    const requestId = identity.requestId || randomUUID()
    const client = await pool.connect()
    let transaction = false
    try {
      await client.query('BEGIN'); transaction = true
      const { app, allowed } = await authorizePlatformAdmin(client, identity, requestId)
      if (!allowed) {
        await recordAdminAccess(client, identity, requestId, app, false, 'platform_admin_required')
        await client.query('COMMIT'); transaction = false
        return { status: 403, body: { error: 'Platform administrator access is required.', code: 'ADMIN_ACCESS_REQUIRED' } }
      }
      const applications = (await client.query(`SELECT a.id,a.department_id,a.oauth_client_id AS client_id,a.name,a.description,
        a.environment,a.redirect_uris,a.logout_uris,a.enabled,a.created_at,a.updated_at
        FROM getafe_pass.applications a WHERE a.environment=$1 ORDER BY a.name,a.id`, [environment])).rows
      await recordAdminAccess(client, identity, requestId, app, true, 'applications_listed')
      await client.query('COMMIT'); transaction = false
      return { status: 200, body: { applications } }
    } catch (error) {
      if (transaction) await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally { client.release() }
  }

  async function createApplication(identity, input) {
    const requestId = identity.requestId || randomUUID()
    const client = await pool.connect()
    let transaction = false
    try {
      await client.query('BEGIN'); transaction = true
      const { app, allowed } = await authorizePlatformAdmin(client, identity, requestId)
      if (!allowed) {
        await recordAdminAccess(client, identity, requestId, app, false, 'platform_admin_required')
        await client.query('COMMIT'); transaction = false
        return { status: 403, body: { error: 'Platform administrator access is required.', code: 'ADMIN_ACCESS_REQUIRED' } }
      }
      const department = (await client.query('SELECT id FROM getafe_pass.departments WHERE id=$1', [input.departmentId])).rows[0]
      if (!department) {
        await recordAdminAccess(client, identity, requestId, app, false, 'department_not_found')
        await client.query('COMMIT'); transaction = false
        return { status: 404, body: { error: 'Department not found.', code: 'DEPARTMENT_NOT_FOUND' } }
      }
      const id = randomUUID()
      await client.query(`INSERT INTO getafe_pass.applications
        (id,department_id,oauth_client_id,name,description,environment,redirect_uris,logout_uris,enabled)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,FALSE)`, [id, input.departmentId, input.clientId, input.name,
        input.description || '', environment, input.redirectUris, input.logoutUris])
      await client.query(`INSERT INTO getafe_pass.audit_events
        (id,actor_issuer,actor_subject,action,target_type,target_id,reason,metadata,request_id)
        VALUES($1,$2,$3,'application.drafted','application',$4,'Platform administrator registered a disabled application',
          jsonb_build_object('clientId',$5::text,'environment',$6::text),$7)`,
      [randomUUID(), identity.issuer, identity.subject, id, input.clientId, environment, requestId])
      await recordAdminAccess(client, identity, requestId, app, true, 'application_drafted')
      await client.query('COMMIT'); transaction = false
      return { status: 201, body: { application: { id, departmentId: input.departmentId, clientId: input.clientId, name: input.name, environment, enabled: false } } }
    } catch (error) {
      if (transaction) await client.query('ROLLBACK').catch(() => {})
      if (error?.code === '23505') return { status: 409, body: { error: 'That client identifier is already registered.', code: 'APPLICATION_EXISTS' } }
      throw error
    } finally { client.release() }
  }

  async function listMyGrants(identity) {
    const requestId = identity.requestId || randomUUID()
    const client = await pool.connect()
    let transaction = false
    try {
      await client.query('BEGIN')
      transaction = true
      const app = (await client.query(`SELECT a.id AS application_id,a.department_id,a.enabled AS application_enabled,d.enabled AS department_enabled,
          EXISTS(SELECT 1 FROM getafe_pass.application_scopes s WHERE s.application_id=a.id AND s.scope='resident:consents'
            AND s.enabled=TRUE AND s.scope=ANY($3::text[])) AS can_manage_consents
        FROM getafe_pass.applications a JOIN getafe_pass.departments d ON d.id=a.department_id
        WHERE a.oauth_client_id=$1 AND a.environment=$2 LIMIT 1`, [identity.clientId, environment, identity.scopes])).rows[0] || null
      const resident = (await client.query(`SELECT r.id AS resident_id,r.status
        FROM getafe_pass.identity_links l JOIN getafe_pass.residents r ON r.id=l.resident_id
        WHERE l.issuer=$1 AND l.subject=$2 AND l.link_status='active' AND l.verified_at<=CURRENT_TIMESTAMP
        LIMIT 1`, [identity.issuer, identity.subject])).rows[0] || null
      const allowed = Boolean(app?.application_enabled && app?.department_enabled && app?.can_manage_consents && resident && resident.status !== 'deleted')
      const grants = allowed ? (await client.query(`SELECT g.id AS grant_id,a.id AS application_id,a.name AS application_name,
        p.code AS purpose_code,p.description AS purpose_description,p.requires_resident_grant AS revocable,
        g.fields,g.notice_version,g.granted_at,g.expires_at,g.revoked_at,
        (g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at>CURRENT_TIMESTAMP)
          AND a.enabled AND d.enabled AND p.active
          AND (p.effective_from IS NULL OR p.effective_from<=CURRENT_TIMESTAMP)
          AND (p.expires_at IS NULL OR p.expires_at>CURRENT_TIMESTAMP)) AS access_active
        FROM getafe_pass.resident_grants g
        JOIN getafe_pass.applications a ON a.id=g.application_id
        JOIN getafe_pass.departments d ON d.id=a.department_id
        JOIN getafe_pass.processing_purposes p ON p.id=g.purpose_id
        WHERE g.resident_id=$1 ORDER BY g.granted_at DESC,g.id`, [resident.resident_id])).rows : []
      await client.query(`INSERT INTO getafe_pass.data_access_events
        (id,request_id,application_id,department_id,resident_id,scopes,fields,outcome,reason_code)
        VALUES($1,$2,$3,$4,$5,$6,'{}',$7,$8)`, [randomUUID(), requestId, app?.application_id || null, app?.department_id || null,
        resident?.resident_id || null, identity.scopes, allowed ? 'allowed' : 'denied', allowed ? 'resident_grants_listed' : 'resident_grants_list_denied'])
      await client.query('COMMIT')
      transaction = false
      if (!resident || resident.status === 'deleted') return { status: 404, body: { error: 'Resident record is unavailable.', code: 'RESIDENT_NOT_FOUND' } }
      if (!allowed) return { status: 403, body: { error: 'This application cannot access resident grant management.', code: 'APPLICATION_NOT_APPROVED' } }
      return { status: 200, body: { grants } }
    } catch (error) {
      if (transaction) await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally {
      client.release()
    }
  }

  async function listMyApplications(identity) {
    const result = await listMyGrants(identity)
    if (result.status !== 200) return result
    const applications = new Map()
    for (const grant of result.body.grants) {
      if (!grant.access_active) continue
      let application = applications.get(grant.application_id)
      if (!application) {
        application = { id: grant.application_id, name: grant.application_name, purposes: [] }
        applications.set(grant.application_id, application)
      }
      application.purposes.push({ code: grant.purpose_code, description: grant.purpose_description, fields: grant.fields, grantedAt: grant.granted_at, expiresAt: grant.expires_at })
    }
    return { status: 200, body: { applications: [...applications.values()] } }
  }

  async function revokeMyGrant(identity, grantId) {
    const requestId = identity.requestId || randomUUID()
    const client = await pool.connect()
    let transaction = false
    try {
      await client.query('BEGIN')
      transaction = true
      const app = (await client.query(`SELECT a.id AS application_id,a.department_id,a.enabled AS application_enabled,d.enabled AS department_enabled,
          EXISTS(SELECT 1 FROM getafe_pass.application_scopes s WHERE s.application_id=a.id AND s.scope='resident:consents'
            AND s.enabled=TRUE AND s.scope=ANY($3::text[])) AS can_manage_consents
        FROM getafe_pass.applications a JOIN getafe_pass.departments d ON d.id=a.department_id
        WHERE a.oauth_client_id=$1 AND a.environment=$2 LIMIT 1`, [identity.clientId, environment, identity.scopes])).rows[0] || null
      const resident = (await client.query(`SELECT r.id AS resident_id,r.status
        FROM getafe_pass.identity_links l JOIN getafe_pass.residents r ON r.id=l.resident_id
        WHERE l.issuer=$1 AND l.subject=$2 AND l.link_status='active' AND l.verified_at<=CURRENT_TIMESTAMP
        LIMIT 1 FOR UPDATE OF r`, [identity.issuer, identity.subject])).rows[0] || null
      const appAllowed = Boolean(app?.application_enabled && app?.department_enabled && app?.can_manage_consents)
      if (!resident || resident.status === 'deleted') {
        await client.query(`INSERT INTO getafe_pass.data_access_events
          (id,request_id,application_id,department_id,scopes,fields,outcome,reason_code)
          VALUES($1,$2,$3,$4,$5,'{}','denied','resident_grant_revoke_denied')`, [randomUUID(), requestId, app?.application_id || null, app?.department_id || null, identity.scopes])
        await client.query('COMMIT')
        transaction = false
        return { status: 404, body: { error: 'Resident grant is unavailable.', code: 'GRANT_NOT_FOUND' } }
      }
      if (!appAllowed) {
        await client.query(`INSERT INTO getafe_pass.data_access_events
          (id,request_id,application_id,department_id,resident_id,scopes,fields,outcome,reason_code)
          VALUES($1,$2,$3,$4,$5,$6,'{}','denied','resident_grant_revoke_denied')`, [randomUUID(), requestId, app?.application_id || null, app?.department_id || null, resident.resident_id, identity.scopes])
        await client.query('COMMIT')
        transaction = false
        return { status: 403, body: { error: 'This application cannot manage resident grants.', code: 'APPLICATION_NOT_APPROVED' } }
      }

      const grant = (await client.query(`SELECT g.id,g.application_id,g.purpose_id,g.revoked_at,p.code AS purpose_code,p.requires_resident_grant
        FROM getafe_pass.resident_grants g JOIN getafe_pass.processing_purposes p ON p.id=g.purpose_id
        WHERE g.id=$1 AND g.resident_id=$2 LIMIT 1 FOR UPDATE OF g`, [grantId, resident.resident_id])).rows[0] || null
      if (!grant || !grant.requires_resident_grant) {
        await client.query(`INSERT INTO getafe_pass.data_access_events
          (id,request_id,application_id,department_id,resident_id,scopes,fields,outcome,reason_code)
          VALUES($1,$2,$3,$4,$5,$6,'{}','denied','resident_grant_not_revocable')`, [randomUUID(), requestId, app.application_id, app.department_id, resident.resident_id, identity.scopes])
        await client.query('COMMIT')
        transaction = false
        return { status: 404, body: { error: 'Resident grant is unavailable.', code: 'GRANT_NOT_FOUND' } }
      }
      if (!grant.revoked_at) {
        await client.query('UPDATE getafe_pass.resident_grants SET revoked_at=CURRENT_TIMESTAMP WHERE id=$1', [grant.id])
        await client.query(`INSERT INTO getafe_pass.audit_events
          (id,actor_issuer,actor_subject,action,target_type,target_id,reason,metadata,request_id)
          VALUES($1,$2,$3,'resident_grant.revoked','resident_grant',$4,'Resident revoked optional data access',jsonb_build_object('purposeCode',$5::text),$6)`,
        [randomUUID(), identity.issuer, identity.subject, grant.id, grant.purpose_code, requestId])
        await client.query(`INSERT INTO getafe_pass.data_access_events
          (id,request_id,application_id,department_id,resident_id,purpose_code,scopes,fields,outcome,reason_code)
          VALUES($1,$2,$3,$4,$5,$6,$7,'{}','allowed','resident_grant_revoked')`, [randomUUID(), requestId,
          app.application_id, app.department_id, resident.resident_id, grant.purpose_code, identity.scopes])
      } else {
        await client.query(`INSERT INTO getafe_pass.data_access_events
          (id,request_id,application_id,department_id,resident_id,purpose_code,scopes,fields,outcome,reason_code)
          VALUES($1,$2,$3,$4,$5,$6,$7,'{}','allowed','resident_grant_already_revoked')`, [randomUUID(), requestId,
          app.application_id, app.department_id, resident.resident_id, grant.purpose_code, identity.scopes])
      }
      await client.query('COMMIT')
      transaction = false
      return { status: 204, body: null }
    } catch (error) {
      if (transaction) await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally {
      client.release()
    }
  }

  async function registerSelf(identity, profile) {
    const requestId = identity.requestId || randomUUID()
    const client = await pool.connect()
    let transaction = false
    try {
      await client.query('BEGIN')
      transaction = true
      const applicationResult = await client.query(`
        SELECT a.id AS application_id,a.department_id,a.enabled AS application_enabled,d.enabled AS department_enabled
        FROM getafe_pass.applications a JOIN getafe_pass.departments d ON d.id=a.department_id
        WHERE a.oauth_client_id=$1 AND a.environment=$2 LIMIT 1`, [identity.clientId, environment])
      const application = applicationResult.rows[0] || null
      let policy = null
      let registeredScopes = []
      if (application) {
        policy = (await client.query(`
          SELECT id AS purpose_id,code AS purpose_code,active AS purpose_active,lawful_basis_approved,effective_from,expires_at,fields
          FROM getafe_pass.processing_purposes
          WHERE application_id=$1 AND code='resident-registration' LIMIT 1`, [application.application_id])).rows[0] || null
        registeredScopes = (await client.query(`
          SELECT scope,fields FROM getafe_pass.application_scopes
          WHERE application_id=$1 AND enabled=TRUE AND scope=ANY($2::text[])`, [application.application_id, identity.scopes])).rows
      }
      const registrationAllowed = Boolean(application?.application_enabled && application?.department_enabled
        && policy?.purpose_active && policy?.lawful_basis_approved && currentPurpose(policy, 'resident-registration')
        && (policy.fields || []).includes('name')
        && registeredScopes.some(row => row.scope === 'resident:register' && (row.fields || []).includes('name')))
      const approvedAppFields = new Set(registeredScopes.flatMap(row => row.fields || []))
      const email = identity.verifiedEmail || profile.email || null
      const mobile = identity.verifiedMobile || profile.mobile || null
      const requestedWriteFields = ['name', ...(profile.preferredName ? ['preferredName'] : []), ...(email ? ['email'] : []), ...(mobile ? ['mobile'] : [])]
      const writeFieldsAllowed = registrationAllowed && requestedWriteFields.every(field =>
        approvedAppFields.has(field) && (policy.fields || []).includes(field) && fieldsForScopes(identity.scopes).has(field))
      if (!writeFieldsAllowed) {
        await client.query(`INSERT INTO getafe_pass.data_access_events
          (id,request_id,application_id,department_id,scopes,fields,outcome,reason_code)
          VALUES($1,$2,$3,$4,$5,'{}','denied','registration_not_approved')`, [randomUUID(), requestId, application?.application_id || null, application?.department_id || null, identity.scopes])
        await client.query('COMMIT')
        transaction = false
        return { status: 403, body: { error: 'Registration is not enabled for this application.', code: 'REGISTRATION_NOT_APPROVED' } }
      }

      const existing = await client.query(`
        SELECT l.link_status,r.id AS resident_id,r.getafe_pass_id,r.status
        FROM getafe_pass.identity_links l JOIN getafe_pass.residents r ON r.id=l.resident_id
        WHERE l.issuer=$1 AND l.subject=$2 LIMIT 1 FOR UPDATE OF l,r`, [identity.issuer, identity.subject])
      if (existing.rows[0]) {
        const record = existing.rows[0]
        const active = record.link_status === 'active' && record.status !== 'deleted'
        await client.query(`INSERT INTO getafe_pass.data_access_events
          (id,request_id,application_id,department_id,resident_id,scopes,fields,outcome,reason_code)
          VALUES($1,$2,$3,$4,$5,$6,'{}',$7,$8)`, [randomUUID(), requestId, application.application_id, application.department_id, record.resident_id, identity.scopes, active ? 'allowed' : 'denied', active ? 'registration_already_complete' : 'identity_link_inactive'])
        await client.query('COMMIT')
        transaction = false
        return active
          ? { status: 200, body: { getafePassId: record.getafe_pass_id, registrationStatus: 'already_registered' } }
          : { status: 409, body: { error: 'This identity link requires administrator review.', code: 'IDENTITY_LINK_REVIEW_REQUIRED' } }
      }

      let residentId
      let getafePassId
      for (let attempt = 0; attempt < 8; attempt++) {
        residentId = randomUUID()
        getafePassId = generateGetafePassId()
        const inserted = await client.query(`INSERT INTO getafe_pass.residents(id,getafe_pass_id,account_kind,status,identity_verification_level)
          VALUES($1,$2,'resident','active',0) ON CONFLICT(getafe_pass_id) DO NOTHING RETURNING id`, [residentId, getafePassId])
        if (inserted.rowCount === 1) break
        residentId = undefined
      }
      if (!residentId) throw new Error('Unable to allocate a unique Getafe Pass ID.')
      const linked = await client.query(`INSERT INTO getafe_pass.identity_links(id,resident_id,issuer,subject,verified_at)
        VALUES($1,$2,$3,$4,CURRENT_TIMESTAMP) ON CONFLICT(issuer,subject) DO NOTHING RETURNING resident_id`, [randomUUID(), residentId, identity.issuer, identity.subject])
      if (linked.rowCount === 0) {
        await client.query('DELETE FROM getafe_pass.residents WHERE id=$1', [residentId])
        const concurrent = await client.query(`SELECT l.link_status,r.id AS resident_id,r.getafe_pass_id,r.status
          FROM getafe_pass.identity_links l JOIN getafe_pass.residents r ON r.id=l.resident_id
          WHERE l.issuer=$1 AND l.subject=$2 LIMIT 1`, [identity.issuer, identity.subject])
        const record = concurrent.rows[0]
        if (!record) throw new Error('Identity link conflict could not be resolved.')
        const active = record.link_status === 'active' && record.status !== 'deleted'
        await client.query(`INSERT INTO getafe_pass.data_access_events
          (id,request_id,application_id,department_id,resident_id,scopes,fields,outcome,reason_code)
          VALUES($1,$2,$3,$4,$5,$6,'{}',$7,$8)`, [randomUUID(), requestId, application.application_id, application.department_id, record.resident_id, identity.scopes, active ? 'allowed' : 'denied', active ? 'registration_already_complete' : 'identity_link_inactive'])
        await client.query('COMMIT')
        transaction = false
        return active
          ? { status: 200, body: { getafePassId: record.getafe_pass_id, registrationStatus: 'already_registered' } }
          : { status: 409, body: { error: 'This identity link requires administrator review.', code: 'IDENTITY_LINK_REVIEW_REQUIRED' } }
      }

      await client.query(`INSERT INTO getafe_pass.resident_profiles
        (resident_id,first_name,middle_name,last_name,suffix,preferred_name,email,email_verified,mobile,mobile_verified)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [residentId, profile.firstName, profile.middleName || null,
        profile.lastName, profile.suffix || null, profile.preferredName || null, email?.toLowerCase() || null, Boolean(identity.verifiedEmail), mobile, Boolean(identity.verifiedMobile)])
      await client.query(`INSERT INTO getafe_pass.data_access_events
        (id,request_id,application_id,department_id,resident_id,purpose_code,scopes,fields,outcome,reason_code)
        VALUES($1,$2,$3,$4,$5,'resident-registration',$6,$7,'allowed','resident_registered')`, [randomUUID(), requestId, application.application_id, application.department_id, residentId, identity.scopes, requestedWriteFields])
      await client.query('COMMIT')
      transaction = false
      return { status: 201, body: { getafePassId, registrationStatus: 'registered' } }
    } catch (error) {
      if (transaction) await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally {
      client.release()
    }
  }

  async function getSelf(identity, purpose, { routeFields } = {}) {
    const requestId = identity.requestId || randomUUID()
    const client = await pool.connect()
    let transaction = false
    try {
      await client.query('BEGIN')
      transaction = true

      if (!purposeCodePattern.test(purpose || '')) {
        await client.query(`
          INSERT INTO getafe_pass.data_access_events
            (id,request_id,scopes,fields,outcome,reason_code)
          VALUES($1,$2,$3,'{}','denied','purpose_invalid')`, [randomUUID(), requestId, identity.scopes])
        await client.query('COMMIT')
        transaction = false
        return { status: 400, body: { error: 'Provide an approved processing purpose.', code: 'PURPOSE_REQUIRED' } }
      }

      const applicationResult = await client.query(`
        SELECT a.id AS application_id,a.department_id,a.enabled AS application_enabled,
          d.enabled AS department_enabled
        FROM getafe_pass.applications a
        JOIN getafe_pass.departments d ON d.id=a.department_id
        WHERE a.oauth_client_id=$1 AND a.environment=$2
        LIMIT 1`, [identity.clientId, environment])
      const application = applicationResult.rows[0] || null
      let purposePolicy = null
      if (application) {
        purposePolicy = (await client.query(`
          SELECT id AS purpose_id,code AS purpose_code,active AS purpose_active,
            lawful_basis_approved,effective_from,expires_at,requires_resident_grant,fields
          FROM getafe_pass.processing_purposes
          WHERE application_id=$1 AND code=$2 LIMIT 1`, [application.application_id, purpose])).rows[0] || null
      }

      const identityResult = await client.query(`
        SELECT r.id AS resident_id,r.getafe_pass_id,r.status AS resident_status,
          r.identity_verification_level,p.first_name,p.middle_name,p.last_name,p.suffix,
          p.preferred_name,p.email,p.email_verified,p.mobile,p.mobile_verified,p.profile_photo_ref,p.version AS profile_version,
          addr.region_code,addr.province_code,addr.municipality_code,addr.barangay_code,
          addr.street,addr.purok_sitio,addr.residency_classification,addr.residency_verification_status
        FROM getafe_pass.identity_links l
        JOIN getafe_pass.residents r ON r.id=l.resident_id
        JOIN getafe_pass.resident_profiles p ON p.resident_id=r.id
        LEFT JOIN LATERAL (
          SELECT * FROM getafe_pass.resident_addresses x
          WHERE x.resident_id=r.id AND x.effective_until IS NULL
          ORDER BY x.effective_from DESC LIMIT 1
        ) addr ON TRUE
        WHERE l.issuer=$1 AND l.subject=$2 AND l.link_status='active'
          AND l.verified_at <= CURRENT_TIMESTAMP
        LIMIT 1`, [identity.issuer, identity.subject])
      const resident = identityResult.rows[0] || null

      let decision
      let applicationScopes = []
      let grants = []
      if (application && purposePolicy && resident) {
        applicationScopes = (await client.query(`
          SELECT scope,fields FROM getafe_pass.application_scopes
          WHERE application_id=$1 AND enabled=TRUE AND scope=ANY($2::text[])`, [application.application_id, identity.scopes])).rows
        if (purposePolicy.requires_resident_grant) {
          grants = (await client.query(`
            SELECT fields FROM getafe_pass.resident_grants
            WHERE resident_id=$1 AND application_id=$2 AND purpose_id=$3
              AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP)`,
          [resident.resident_id, application.application_id, purposePolicy.purpose_id])).rows
        }
        const scopeFields = fieldsForScopes(applicationScopes.map(row => row.scope))
        const requestedFields = [...fieldsForScopes(identity.scopes)].filter(field => scopeFields.has(field)
          && (!routeFields || routeFields.has(field))
          && (field !== 'email' || resident.email_verified)
          && (field !== 'mobile' || resident.mobile_verified))
        const unionFields = rows => [...new Set(rows.flatMap(row => row.fields || []))]
        const policyIsCurrent = currentPurpose(purposePolicy, purpose)
        decision = decideResidentSelfFieldAccess({
          appEnabled: application.application_enabled,
          departmentEnabled: application.department_enabled,
          residentActive: resident.resident_status === 'active',
          purpose,
          approvedPurposes: policyIsCurrent ? [purpose] : [],
          lawfulBasisApproved: purposePolicy.lawful_basis_approved === true,
          requiresResidentGrant: purposePolicy.requires_resident_grant,
          residentGrantActive: grants.length > 0,
          requestedFields,
          fieldSets: {
            application: unionFields(applicationScopes).filter(field => scopeFields.has(field)),
            purpose: purposePolicy.fields || [],
            residentGrant: unionFields(grants),
          },
        })
      } else {
        decision = Object.freeze({ allowed: false, fields: Object.freeze([]), reason: !resident ? 'resident_identity_unlinked' : 'application_or_purpose_not_approved' })
      }

      const outcome = decision.allowed ? 'allowed' : 'denied'
      await client.query(`
        INSERT INTO getafe_pass.data_access_events
          (id,request_id,application_id,department_id,resident_id,purpose_code,scopes,fields,outcome,reason_code)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [
        randomUUID(), requestId, application?.application_id || null, application?.department_id || null,
        resident?.resident_id || null, purpose, identity.scopes, decision.fields, outcome, decision.reason,
      ])
      await client.query('COMMIT')
      transaction = false

      if (!resident || resident.resident_status !== 'active') return { status: 404, body: { error: 'Resident record is unavailable.', code: 'RESIDENT_NOT_FOUND' } }
      if (!decision.allowed) return { status: 403, body: { error: 'This resident information is not available to this application for the stated purpose.', code: 'DATA_ACCESS_DENIED' } }
      const fullName = [resident.first_name, resident.middle_name, resident.last_name, resident.suffix].filter(Boolean).join(' ')
      const valueByField = {
        subject: identity.subject,
        getafePassId: resident.getafe_pass_id,
        name: fullName,
        preferredName: resident.preferred_name,
        profilePhotoRef: resident.profile_photo_ref,
        email: resident.email_verified ? resident.email : undefined,
        mobile: resident.mobile_verified ? resident.mobile : undefined,
        regionCode: resident.region_code,
        provinceCode: resident.province_code,
        municipalityCode: resident.municipality_code,
        barangayCode: resident.barangay_code,
        street: resident.street,
        purokSitio: resident.purok_sitio,
        residencyClassification: resident.residency_classification,
        residencyVerificationStatus: resident.residency_verification_status,
        identityVerificationLevel: resident.identity_verification_level,
      }
      const record = Object.fromEntries(Object.entries(valueByField).filter(([, value]) => value !== undefined))
      const canUseProfileVersion = applicationScopes.some(row =>
        (row.scope === 'resident:profile:update' && (row.fields || []).includes('preferredName'))
        || row.scope === 'resident:contact:sync')
      return { status: 200, body: projectAuthorizedFields(record, decision), fields: decision.fields,
        ...(canUseProfileVersion ? { profileVersion: Number(resident.profile_version) } : {}) }
    } catch (error) {
      if (transaction) await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally {
      client.release()
    }
  }

  async function updatePreferredName(identity, preferredName, expectedVersion) {
    const requestId = identity.requestId || randomUUID()
    const client = await pool.connect()
    let transaction = false
    try {
      await client.query('BEGIN'); transaction = true
      const app = (await client.query(`SELECT a.id AS application_id,a.department_id,a.enabled AS application_enabled,d.enabled AS department_enabled,
          EXISTS(SELECT 1 FROM getafe_pass.application_scopes s WHERE s.application_id=a.id
            AND s.scope='resident:profile:update' AND s.enabled=TRUE AND s.scope=ANY($3::text[])
            AND 'preferredName'=ANY(s.fields)) AS profile_update_approved
        FROM getafe_pass.applications a JOIN getafe_pass.departments d ON d.id=a.department_id
        WHERE a.oauth_client_id=$1 AND a.environment=$2 LIMIT 1`, [identity.clientId, environment, identity.scopes])).rows[0] || null
      const policy = app ? (await client.query(`SELECT id AS purpose_id,code AS purpose_code,active AS purpose_active,
          lawful_basis_approved,requires_resident_grant,effective_from,expires_at,fields
        FROM getafe_pass.processing_purposes WHERE application_id=$1 AND code='resident-self-service' LIMIT 1`, [app.application_id])).rows[0] || null : null
      const resident = (await client.query(`SELECT r.id AS resident_id,r.status AS resident_status,p.preferred_name,p.version
        FROM getafe_pass.identity_links l JOIN getafe_pass.residents r ON r.id=l.resident_id
        JOIN getafe_pass.resident_profiles p ON p.resident_id=r.id
        WHERE l.issuer=$1 AND l.subject=$2 AND l.link_status='active' AND l.verified_at<=CURRENT_TIMESTAMP
        LIMIT 1 FOR UPDATE OF r,p`, [identity.issuer, identity.subject])).rows[0] || null
      const allowed = Boolean(app?.application_enabled && app?.department_enabled && app.profile_update_approved
        && currentPurpose(policy, 'resident-self-service') && policy.lawful_basis_approved === true
        && policy.requires_resident_grant === false && (policy.fields || []).includes('preferredName')
        && fieldsForScopes(identity.scopes).has('preferredName') && resident?.resident_status === 'active')
      const recordAccess = async (outcome, reasonCode) => client.query(`INSERT INTO getafe_pass.data_access_events
        (id,request_id,application_id,department_id,resident_id,purpose_code,scopes,fields,outcome,reason_code)
        VALUES($1,$2,$3,$4,$5,'resident-self-service',$6,$7,$8,$9)`, [randomUUID(), requestId,
        app?.application_id || null, app?.department_id || null, resident?.resident_id || null, identity.scopes,
        outcome === 'allowed' ? ['preferredName'] : [], outcome, reasonCode])

      if (!resident || resident.resident_status !== 'active') {
        await recordAccess('denied', 'resident_profile_update_denied')
        await client.query('COMMIT'); transaction = false
        return { status: 404, body: { error: 'Resident record is unavailable.', code: 'RESIDENT_NOT_FOUND' } }
      }
      if (!allowed) {
        await recordAccess('denied', 'resident_profile_update_denied')
        await client.query('COMMIT'); transaction = false
        return { status: 403, body: { error: 'Profile correction is not approved for this application.', code: 'PROFILE_UPDATE_NOT_APPROVED' } }
      }
      const currentVersion = Number(resident.version)
      if (currentVersion !== expectedVersion) {
        await recordAccess('denied', 'resident_profile_version_conflict')
        await client.query('COMMIT'); transaction = false
        return { status: 412, body: { error: 'The profile changed since it was loaded. Reload it before retrying.', code: 'PROFILE_VERSION_CONFLICT', profileVersion: currentVersion } }
      }
      if ((resident.preferred_name ?? null) === preferredName) {
        await recordAccess('allowed', 'resident_profile_unchanged')
        await client.query('COMMIT'); transaction = false
        return { status: 200, body: { preferredName: resident.preferred_name, profileVersion: currentVersion }, profileVersion: currentVersion }
      }

      const updated = (await client.query(`UPDATE getafe_pass.resident_profiles SET preferred_name=$1,version=version+1,updated_at=CURRENT_TIMESTAMP
        WHERE resident_id=$2 AND version=$3 RETURNING version`, [preferredName, resident.resident_id, expectedVersion])).rows[0]
      if (!updated) throw new Error('Locked profile version changed unexpectedly.')
      const nextVersion = Number(updated.version)
      const previousValues = { preferredName: resident.preferred_name }
      const newValues = { preferredName }
      await client.query(`INSERT INTO getafe_pass.resident_profile_history
        (id,resident_id,actor_issuer,actor_subject,profile_version_before,profile_version_after,changed_fields,previous_values,new_values,request_id)
        VALUES($1,$2,$3,$4,$5,$6,ARRAY['preferredName']::text[],$7::jsonb,$8::jsonb,$9)`,
      [randomUUID(), resident.resident_id, identity.issuer, identity.subject, currentVersion, nextVersion,
        JSON.stringify(previousValues), JSON.stringify(newValues), requestId])
      await client.query(`INSERT INTO getafe_pass.audit_events
        (id,actor_issuer,actor_subject,action,target_type,target_id,reason,metadata,request_id)
        VALUES($1,$2,$3,'resident_profile.preferred_name_updated','resident_profile',$4,
          'Resident corrected preferred name',jsonb_build_object('fields',ARRAY['preferredName']::text[],'fromVersion',$5::bigint,'toVersion',$6::bigint),$7)`,
      [randomUUID(), identity.issuer, identity.subject, resident.resident_id, currentVersion, nextVersion, requestId])
      await recordAccess('allowed', 'resident_profile_preferred_name_updated')
      await client.query('COMMIT'); transaction = false
      return { status: 200, body: { preferredName, profileVersion: nextVersion }, profileVersion: nextVersion }
    } catch (error) {
      if (transaction) await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally { client.release() }
  }

  async function syncVerifiedContacts(identity, expectedVersion) {
    const requestId = identity.requestId || randomUUID()
    const client = await pool.connect()
    let transaction = false
    try {
      await client.query('BEGIN'); transaction = true
      const emailClaim = typeof identity.verifiedEmail === 'string' ? identity.verifiedEmail.toLowerCase() : null
      const mobileClaim = typeof identity.verifiedMobile === 'string' ? identity.verifiedMobile : null
      const app = (await client.query(`SELECT a.id AS application_id,a.department_id,a.enabled AS application_enabled,d.enabled AS department_enabled,
          EXISTS(SELECT 1 FROM getafe_pass.application_scopes s WHERE s.application_id=a.id
            AND s.scope='resident:contact:sync' AND s.enabled=TRUE AND s.scope=ANY($3::text[])) AS contact_sync_approved
        FROM getafe_pass.applications a JOIN getafe_pass.departments d ON d.id=a.department_id
        WHERE a.oauth_client_id=$1 AND a.environment=$2 LIMIT 1`, [identity.clientId, environment, identity.scopes])).rows[0] || null
      const policy = app ? (await client.query(`SELECT id AS purpose_id,code AS purpose_code,active AS purpose_active,
          lawful_basis_approved,requires_resident_grant,effective_from,expires_at,fields
        FROM getafe_pass.processing_purposes WHERE application_id=$1 AND code='resident-contact-update' LIMIT 1`, [app.application_id])).rows[0] || null : null
      const resident = (await client.query(`SELECT r.id AS resident_id,r.status AS resident_status,p.email,p.email_verified,
          p.mobile,p.mobile_verified,p.version
        FROM getafe_pass.identity_links l JOIN getafe_pass.residents r ON r.id=l.resident_id
        JOIN getafe_pass.resident_profiles p ON p.resident_id=r.id
        WHERE l.issuer=$1 AND l.subject=$2 AND l.link_status='active' AND l.verified_at<=CURRENT_TIMESTAMP
        LIMIT 1 FOR UPDATE OF r,p`, [identity.issuer, identity.subject])).rows[0] || null
      const hasVerifiedClaim = Boolean(emailClaim || mobileClaim)
      const claimsAllowedByPurpose = Boolean(policy
        && (!emailClaim || (policy.fields || []).includes('email'))
        && (!mobileClaim || (policy.fields || []).includes('mobile')))
      const allowed = Boolean(hasVerifiedClaim && app?.application_enabled && app?.department_enabled
        && app.contact_sync_approved && currentPurpose(policy, 'resident-contact-update')
        && policy.lawful_basis_approved === true && policy.requires_resident_grant === false
        && claimsAllowedByPurpose && resident?.resident_status === 'active')
      const recordAccess = (outcome, reasonCode, fields = []) => client.query(`INSERT INTO getafe_pass.data_access_events
        (id,request_id,application_id,department_id,resident_id,purpose_code,scopes,fields,outcome,reason_code)
        VALUES($1,$2,$3,$4,$5,'resident-contact-update',$6,$7,$8,$9)`, [randomUUID(), requestId,
        app?.application_id || null, app?.department_id || null, resident?.resident_id || null, identity.scopes,
        fields, outcome, reasonCode])

      if (!resident || resident.resident_status !== 'active') {
        await recordAccess('denied', 'resident_contact_sync_denied')
        await client.query('COMMIT'); transaction = false
        return { status: 404, body: { error: 'Resident record is unavailable.', code: 'RESIDENT_NOT_FOUND' } }
      }
      if (!hasVerifiedClaim) {
        await recordAccess('denied', 'verified_contact_claim_missing')
        await client.query('COMMIT'); transaction = false
        return { status: 400, body: { error: 'Sign in through the identity provider after verifying a contact method.', code: 'VERIFIED_CONTACT_REQUIRED' } }
      }
      if (!allowed) {
        await recordAccess('denied', 'resident_contact_sync_denied')
        await client.query('COMMIT'); transaction = false
        return { status: 403, body: { error: 'Verified contact synchronization is not approved for this application.', code: 'CONTACT_SYNC_NOT_APPROVED' } }
      }
      const currentVersion = Number(resident.version)
      if (currentVersion !== expectedVersion) {
        await recordAccess('denied', 'resident_profile_version_conflict')
        await client.query('COMMIT'); transaction = false
        return { status: 412, body: { error: 'The profile changed since it was loaded. Reload it before retrying.', code: 'PROFILE_VERSION_CONFLICT', profileVersion: currentVersion } }
      }

      const previousValues = {}
      const newValues = {}
      const changedFields = []
      const accessFields = []
      const emailChanged = Boolean(emailClaim && (resident.email !== emailClaim || resident.email_verified !== true))
      const mobileChanged = Boolean(mobileClaim && (resident.mobile !== mobileClaim || resident.mobile_verified !== true))
      if (emailChanged) {
        previousValues.email = resident.email
        previousValues.emailVerified = resident.email_verified
        newValues.email = emailClaim
        newValues.emailVerified = true
        changedFields.push('email', 'emailVerified'); accessFields.push('email')
      }
      if (mobileChanged) {
        previousValues.mobile = resident.mobile
        previousValues.mobileVerified = resident.mobile_verified
        newValues.mobile = mobileClaim
        newValues.mobileVerified = true
        changedFields.push('mobile', 'mobileVerified'); accessFields.push('mobile')
      }
      if (!changedFields.length) {
        await recordAccess('allowed', 'resident_contacts_already_synchronized')
        await client.query('COMMIT'); transaction = false
        return { status: 200, body: { updatedFields: [], profileVersion: currentVersion }, profileVersion: currentVersion }
      }
      changedFields.sort()
      const updated = (await client.query(`UPDATE getafe_pass.resident_profiles
        SET email=CASE WHEN $1 THEN $2 ELSE email END,
            email_verified=CASE WHEN $1 THEN TRUE ELSE email_verified END,
            mobile=CASE WHEN $3 THEN $4 ELSE mobile END,
            mobile_verified=CASE WHEN $3 THEN TRUE ELSE mobile_verified END,
            version=version+1,updated_at=CURRENT_TIMESTAMP
        WHERE resident_id=$5 AND version=$6 RETURNING version`,
      [emailChanged, emailClaim, mobileChanged, mobileClaim, resident.resident_id, expectedVersion])).rows[0]
      if (!updated) throw new Error('Locked profile version changed unexpectedly.')
      const nextVersion = Number(updated.version)
      await client.query(`INSERT INTO getafe_pass.resident_profile_history
        (id,resident_id,actor_issuer,actor_subject,profile_version_before,profile_version_after,changed_fields,previous_values,new_values,request_id)
        VALUES($1,$2,$3,$4,$5,$6,$7::text[],$8::jsonb,$9::jsonb,$10)`,
      [randomUUID(), resident.resident_id, identity.issuer, identity.subject, currentVersion, nextVersion,
        changedFields, JSON.stringify(previousValues), JSON.stringify(newValues), requestId])
      await client.query(`INSERT INTO getafe_pass.audit_events
        (id,actor_issuer,actor_subject,action,target_type,target_id,reason,metadata,request_id)
        VALUES($1,$2,$3,'resident_profile.verified_contacts_synchronized','resident_profile',$4,
          'Resident synchronized identity-provider verified contacts',jsonb_build_object('fields',$5::text[],'fromVersion',$6::bigint,'toVersion',$7::bigint),$8)`,
      [randomUUID(), identity.issuer, identity.subject, resident.resident_id, accessFields, currentVersion, nextVersion, requestId])
      await recordAccess('allowed', 'resident_verified_contacts_synchronized', accessFields)
      await client.query('COMMIT'); transaction = false
      return { status: 200, body: { updatedFields: accessFields, profileVersion: nextVersion }, profileVersion: nextVersion }
    } catch (error) {
      if (transaction) await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally { client.release() }
  }

  return Object.freeze({ getSelf, updatePreferredName, syncVerifiedContacts, registerSelf, listMyGrants, listMyApplications, revokeMyGrant, listDepartments, createDepartment, listApplications, createApplication })
}
