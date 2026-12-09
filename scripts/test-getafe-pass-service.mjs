import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { PGlite } from '@electric-sql/pglite'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { createAuthenticateRequest } from '../services/getafe-pass/src/authenticateRequest.js'
import { createGetafePassApp } from '../services/getafe-pass/src/app.js'
import { discoverIdentityProvider, createOidcAccessTokenVerifier } from '../services/getafe-pass/src/identityProvider.js'
import { createSharedRateLimiter } from '../services/getafe-pass/src/rateLimit.js'
import { createResidentRepository } from '../services/getafe-pass/src/registryRepository.js'
import { validateApplicationInput, validateDepartmentInput } from '../services/getafe-pass/src/adminInputValidation.js'

async function providerFixture(t) {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const jwk = await exportJWK(publicKey)
  Object.assign(jwk, { kid: 'test-key-1', use: 'sig', alg: 'RS256' })
  const provider = createServer((req, res) => {
    if (req.url === '/realms/getafe/.well-known/openid-configuration') {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ issuer: issuerUrl, jwks_uri: `${issuerUrl}/protocol/openid-connect/certs`, response_types_supported: ['code'] }))
    }
    if (req.url === '/realms/getafe/protocol/openid-connect/certs') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'public, max-age=60' })
      return res.end(JSON.stringify({ keys: [jwk] }))
    }
    res.writeHead(404).end()
  })
  provider.listen(0, '127.0.0.1')
  await once(provider, 'listening')
  const issuerUrl = `http://127.0.0.1:${provider.address().port}/realms/getafe`
  t.after(() => new Promise(resolve => provider.close(resolve)))

  return {
    issuerUrl,
    privateKey,
    async token(claims = {}, header = { alg: 'RS256', kid: 'test-key-1' }, signingKey = privateKey) {
      const issuedAt = Math.floor(Date.now() / 1000)
      return new SignJWT({ scope: 'openid profile resident:basic', client_id: 'better-getafe-test', iss: issuerUrl, aud: 'getafe-pass-api', sub: 'synthetic-subject-1', iat: issuedAt, exp: issuedAt + 120, ...claims })
        .setProtectedHeader(header).sign(signingKey)
    },
  }
}

async function httpsProviderFixture() {
  const issuerUrl = 'https://idp.example.test/realms/getafe'
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const jwk = await exportJWK(publicKey)
  Object.assign(jwk, { kid: 'https-key-1', use: 'sig', alg: 'RS256' })
  const fetchImpl = async input => {
    const url = String(input)
    const payload = url === `${issuerUrl}/.well-known/openid-configuration`
      ? { issuer: issuerUrl, jwks_uri: `${issuerUrl}/protocol/openid-connect/certs`, response_types_supported: ['code'] }
      : url === `${issuerUrl}/protocol/openid-connect/certs` ? { keys: [jwk] } : null
    if (!payload) throw new Error('Unexpected external request in synthetic OIDC test.')
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  const issuedAt = Math.floor(Date.now() / 1000)
  const token = await new SignJWT({ scope: 'openid resident:basic resident:address email', client_id: 'better-getafe-test', iss: issuerUrl, aud: 'getafe-pass-api', sub: 'synthetic-subject-1', iat: issuedAt, exp: issuedAt + 120 })
    .setProtectedHeader({ alg: 'RS256', kid: 'https-key-1' }).sign(privateKey)
  const { jwksUrl } = await discoverIdentityProvider(issuerUrl, { fetchImpl })
  return { issuerUrl, token, verifyAccessToken: createOidcAccessTokenVerifier({ issuer: issuerUrl, audience: 'getafe-pass-api', jwksUrl, fetcher: fetchImpl }) }
}

test('OIDC discovery verifies issuer identity, HTTPS, and code-flow capability', async t => {
  const provider = await providerFixture(t)
  const result = await discoverIdentityProvider(provider.issuerUrl, { allowInsecureLocalhost: true })
  assert.equal(result.metadata.issuer, provider.issuerUrl)
  assert.equal(result.jwksUrl.pathname, '/realms/getafe/protocol/openid-connect/certs')
  await assert.rejects(discoverIdentityProvider('http://example.invalid/realms/getafe', { allowInsecureLocalhost: true }), /HTTPS/)
})

test('OIDC access token signature, issuer, audience, age, algorithm and client identity are verified', async t => {
  const provider = await providerFixture(t)
  const { jwksUrl } = await discoverIdentityProvider(provider.issuerUrl, { allowInsecureLocalhost: true })
  const verify = createOidcAccessTokenVerifier({ issuer: provider.issuerUrl, audience: 'getafe-pass-api', jwksUrl, maxTokenAgeSeconds: 600, allowInsecureLocalhost: true })
  const identity = await verify(await provider.token())
  assert.equal(identity.subject, 'synthetic-subject-1')
  assert.equal(identity.clientId, 'better-getafe-test')
  assert.deepEqual(identity.scopes, ['openid', 'profile', 'resident:basic'])
  const platformRole = await verify(await provider.token({ getafe_roles: ['getafe-pass-platform-admin', 'resident', 7, 'x'.repeat(129)] }))
  assert.deepEqual(platformRole.roles, ['getafe-pass-platform-admin', 'resident'])
  const verifiedContact = await verify(await provider.token({ email: 'resident@example.test', email_verified: true, phone_number: '+639123456789', phone_number_verified: true }))
  assert.equal(verifiedContact.verifiedEmail, 'resident@example.test')
  assert.equal(verifiedContact.verifiedMobile, '+639123456789')
  const unverifiedContact = await verify(await provider.token({ email: 'resident@example.test', email_verified: false, phone_number: '+639123456789', phone_number_verified: false }))
  assert.equal(Object.hasOwn(unverifiedContact, 'verifiedEmail'), false)
  assert.equal(Object.hasOwn(unverifiedContact, 'verifiedMobile'), false)
  const malformedVerifiedEmail = await verify(await provider.token({ email: 'not-an-email', email_verified: true }))
  assert.equal(Object.hasOwn(malformedVerifiedEmail, 'verifiedEmail'), false)
  await assert.rejects(verify(await provider.token({ iss: 'https://attacker.invalid' })))
  await assert.rejects(verify(await provider.token({ aud: 'another-api' })))
  await assert.rejects(verify(await provider.token({ sub: undefined })))
  const symmetricKey = new TextEncoder().encode('synthetic-test-secret-not-for-production')
  await assert.rejects(verify(await provider.token({}, { alg: 'HS256', kid: 'test-key-1' }, symmetricKey)))
})

test('request authentication rejects missing or malformed bearer credentials before calling a handler', async () => {
  let nextCalls = 0
  const middleware = createAuthenticateRequest({ verifyAccessToken: async () => ({ subject: 'synthetic' }) })
  const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this }, json(value) { this.body = value; return this } })
  const req = { get: () => '' }
  const res = response()
  await middleware(req, res, () => nextCalls++)
  assert.equal(res.statusCode, 401)
  assert.equal(nextCalls, 0)
  assert.equal(res.body.code, 'AUTHENTICATION_REQUIRED')
})

test('shared rate limiting is distributed and does not store raw client addresses in keys', async () => {
  let count = 0
  let storedKey = ''
  const middleware = createSharedRateLimiter({ redis: { eval: async (_script, options) => { storedKey = options.keys[0]; return ++count } }, maxRequests: 1, namespace: 'test' })
  const req = { ip: '203.0.113.27' }
  const response = () => ({ headers: {}, statusCode: 200, set(name, value) { this.headers[name] = value; return this }, status(code) { this.statusCode = code; return this }, json(body) { this.body = body; return this } })
  const first = response()
  await middleware(req, first, () => {})
  assert.equal(first.headers['RateLimit-Remaining'], '0')
  assert.match(storedKey, /^test:[a-f0-9]{64}$/)
  assert.equal(storedKey.includes(req.ip), false)
  const second = response()
  await middleware(req, second, () => {})
  assert.equal(second.statusCode, 429)
})

test('admin registration validation rejects wildcard redirects, unsafe HTTP callbacks, and unsupported fields', () => {
  assert.deepEqual(validateDepartmentInput({ code: 'municipal-health', name: 'Municipal Health Office' }), { code: 'municipal-health', name: 'Municipal Health Office' })
  assert.equal(validateDepartmentInput({ code: 'Health Office', name: 'Health' }), null)
  const valid = { clientId: 'health-app-dev', name: 'Health App', departmentId: '10000000-0000-4000-8000-000000000001', redirectUris: ['http://localhost:5173/callback'], logoutUris: [] }
  assert.equal(validateApplicationInput(valid, { local: true }).clientId, 'health-app-dev')
  assert.equal(validateApplicationInput({ ...valid, redirectUris: ['http://evil.example/callback'] }, { local: true }), null)
  assert.equal(validateApplicationInput({ ...valid, redirectUris: ['https://app.example/callback*'] }, { local: false }), null)
  assert.equal(validateApplicationInput({ ...valid, redirectUris: ['http://localhost:5173/callback'] }, { local: false }), null)
  assert.equal(validateApplicationInput({ ...valid, admin: true }, { local: true }), null)
  assert.equal(validateApplicationInput({ ...valid, redirectUris: [valid.redirectUris[0], valid.redirectUris[0]] }, { local: true }), null)
})

test('service exposes authenticated resident routes with CORS, no-store and request IDs', async t => {
  let profileCalls = 0
  let registrationInput
  let revokedGrantId
  let verificationCap
  let departmentDraftInput
  let applicationDraftInput
  let profileCorrection
  let contactSyncVersion
  const logs = []
  const app = createGetafePassApp({
    config: { local: true, origins: ['http://localhost:5173'], trustedProxyHops: 0 },
    pool: { query: async () => ({ rows: [{ ok: 1 }] }) },
    redis: { eval: async () => 1, ping: async () => 'PONG' },
    verifyAccessToken: async token => ['valid-token-value-1234567890', 'admin-token-value-1234567890', 'profile-edit-token-value-123456', 'contact-sync-token-value-123456'].includes(token) ? { issuer: 'https://idp.example.test', subject: 'synthetic-subject-1', clientId: 'better-getafe-test', scopes: token.startsWith('profile-') ? ['resident:profile:update'] : token.startsWith('contact-') ? ['resident:contact:sync'] : ['resident:basic'], roles: token.startsWith('admin-') ? ['getafe-pass-platform-admin'] : [], verifiedEmail: token.startsWith('contact-') ? 'new@example.test' : 'synthetic@example.test' } : Promise.reject(new Error('invalid')),
    residentRepository: {
      getSelf: async (_identity, purpose, options) => { profileCalls++; verificationCap = options?.routeFields; return options?.routeFields ? { status: 200, body: { identityVerificationLevel: 0 } } : purpose === 'directory-test' ? { status: 200, body: { getafePassId: 'GTP-2026-8K4M2X7P' }, profileVersion: 1 } : { status: 403, body: { code: 'DATA_ACCESS_DENIED' } } },
      updatePreferredName: async (_identity, preferredName, expectedVersion) => { profileCorrection = { preferredName, expectedVersion }; return { status: 200, body: { preferredName, profileVersion: 2 }, profileVersion: 2 } },
      syncVerifiedContacts: async (_identity, expectedVersion) => { contactSyncVersion = expectedVersion; return { status: 200, body: { updatedFields: ['email'], profileVersion: 2 }, profileVersion: 2 } },
      registerSelf: async (_identity, profile) => { registrationInput = profile; return { status: 201, body: { getafePassId: 'GTP-2026-8K4M2X7P', registrationStatus: 'registered' } } },
      listMyGrants: async () => ({ status: 200, body: { grants: [{ grantId: '10000000-0000-4000-8000-000000000006' }] } }),
      listMyApplications: async () => ({ status: 200, body: { applications: [{ id: '10000000-0000-4000-8000-000000000002' }] } }),
      revokeMyGrant: async (_identity, grantId) => { revokedGrantId = grantId; return { status: 204, body: null } },
      listDepartments: async identity => identity.roles.includes('getafe-pass-platform-admin') ? ({ status: 200, body: { departments: [] } }) : ({ status: 403, body: { code: 'ADMIN_ACCESS_REQUIRED' } }),
      createDepartment: async (identity, input) => { if (!identity.roles.includes('getafe-pass-platform-admin')) return { status: 403, body: { code: 'ADMIN_ACCESS_REQUIRED' } }; departmentDraftInput = input; return { status: 201, body: { department: { id: '10000000-0000-4000-8000-000000000010', ...input, enabled: false } } } },
      listApplications: async identity => identity.roles.includes('getafe-pass-platform-admin') ? ({ status: 200, body: { applications: [] } }) : ({ status: 403, body: { code: 'ADMIN_ACCESS_REQUIRED' } }),
      createApplication: async (identity, input) => { if (!identity.roles.includes('getafe-pass-platform-admin')) return { status: 403, body: { code: 'ADMIN_ACCESS_REQUIRED' } }; applicationDraftInput = input; return { status: 201, body: { application: { id: '10000000-0000-4000-8000-000000000011', ...input, enabled: false } } } },
    },
    logger: { info: value => logs.push(value), error: value => logs.push(value) },
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const origin = `http://127.0.0.1:${server.address().port}`

  const unauthenticated = await fetch(`${origin}/api/v1/residents/me`)
  assert.equal(unauthenticated.status, 401)
  assert.equal(profileCalls, 0)

  const deniedOrigin = await fetch(`${origin}/api/v1/residents/me`, { headers: { origin: 'https://unapproved.example' } })
  assert.equal(deniedOrigin.status, 403)

  const profile = await fetch(`${origin}/api/v1/residents/me`, { headers: { authorization: 'Bearer profile-edit-token-value-123456', 'x-processing-purpose': 'directory-test', origin: 'http://localhost:5173' } })
  assert.equal(profile.status, 200)
  assert.equal(profile.headers.get('cache-control'), 'no-store, private')
  assert.match(profile.headers.get('x-request-id'), /^[0-9a-f-]{36}$/)
  assert.equal(profile.headers.get('etag'), '"1"')
  assert.equal(profile.headers.get('access-control-allow-origin'), 'http://localhost:5173')
  assert.deepEqual(await profile.json(), { getafePassId: 'GTP-2026-8K4M2X7P', requestId: profile.headers.get('x-request-id') })
  assert.equal(profileCalls, 1)

  const missingProfileVersion = await fetch(`${origin}/api/v1/residents/me`, { method: 'PATCH', headers: { authorization: 'Bearer profile-edit-token-value-123456', 'content-type': 'application/json' }, body: JSON.stringify({ preferredName: 'Rodelio' }) })
  assert.equal(missingProfileVersion.status, 428)
  const invalidProfileChange = await fetch(`${origin}/api/v1/residents/me`, { method: 'PATCH', headers: { authorization: 'Bearer profile-edit-token-value-123456', 'content-type': 'application/json', 'if-match': '"1"' }, body: JSON.stringify({ email: 'new@example.test' }) })
  assert.equal(invalidProfileChange.status, 400)
  const profileChange = await fetch(`${origin}/api/v1/residents/me`, { method: 'PATCH', headers: { authorization: 'Bearer profile-edit-token-value-123456', 'content-type': 'application/json', 'if-match': '"1"' }, body: JSON.stringify({ preferredName: '  Rodelio  ' }) })
  assert.equal(profileChange.status, 200)
  assert.equal(profileChange.headers.get('etag'), '"2"')
  assert.deepEqual(profileCorrection, { preferredName: 'Rodelio', expectedVersion: 1 })
  const contactBodyRejected = await fetch(`${origin}/api/v1/residents/me/contact-verification`, { method: 'POST', headers: { authorization: 'Bearer contact-sync-token-value-123456', 'content-type': 'application/json', 'if-match': '"1"' }, body: JSON.stringify({ email: 'attacker@example.test' }) })
  assert.equal(contactBodyRejected.status, 400)
  const contactSync = await fetch(`${origin}/api/v1/residents/me/contact-verification`, { method: 'POST', headers: { authorization: 'Bearer contact-sync-token-value-123456', 'content-type': 'application/json', 'if-match': '"1"' }, body: '{}' })
  assert.equal(contactSync.status, 200)
  assert.equal(contactSync.headers.get('etag'), '"2"')
  assert.deepEqual(await contactSync.json(), { updatedFields: ['email'], profileVersion: 2, requestId: contactSync.headers.get('x-request-id') })
  assert.equal(contactSyncVersion, 1)

  const write = await fetch(`${origin}/api/v1/residents/me`, { method: 'POST', headers: { authorization: 'Bearer valid-token-value-1234567890', 'content-type': 'application/json' }, body: JSON.stringify({ role: 'admin' }) })
  assert.equal(write.status, 405)
  assert.equal(profileCalls, 1)

  const registration = await fetch(`${origin}/api/v1/residents/registration`, { method: 'POST', headers: { authorization: 'Bearer valid-token-value-1234567890', 'content-type': 'application/json' }, body: JSON.stringify({ firstName: '  Synthetic ', lastName: 'Resident', email: 'SYNTHETIC@EXAMPLE.TEST' }) })
  assert.equal(registration.status, 201)
  assert.deepEqual(registrationInput, { firstName: 'Synthetic', lastName: 'Resident', email: 'SYNTHETIC@EXAMPLE.TEST' })
  const escalation = await fetch(`${origin}/api/v1/residents/registration`, { method: 'POST', headers: { authorization: 'Bearer valid-token-value-1234567890', 'content-type': 'application/json' }, body: JSON.stringify({ firstName: 'Synthetic', lastName: 'Resident', status: 'admin' }) })
  assert.equal(escalation.status, 400)
  assert.deepEqual(registrationInput, { firstName: 'Synthetic', lastName: 'Resident', email: 'SYNTHETIC@EXAMPLE.TEST' })
  const contactMismatch = await fetch(`${origin}/api/v1/residents/registration`, { method: 'POST', headers: { authorization: 'Bearer valid-token-value-1234567890', 'content-type': 'application/json' }, body: JSON.stringify({ firstName: 'Synthetic', lastName: 'Resident', email: 'attacker@example.test' }) })
  assert.equal(contactMismatch.status, 400)
  assert.equal((await contactMismatch.json()).code, 'VERIFIED_CONTACT_MISMATCH')

  const consents = await fetch(`${origin}/api/v1/consents`, { headers: { authorization: 'Bearer valid-token-value-1234567890' } })
  assert.equal(consents.status, 200)
  assert.equal((await consents.json()).grants.length, 1)
  const applications = await fetch(`${origin}/api/v1/applications`, { headers: { authorization: 'Bearer valid-token-value-1234567890' } })
  assert.equal(applications.status, 200)
  assert.equal((await applications.json()).applications.length, 1)
  const revoked = await fetch(`${origin}/api/v1/consents/revoke`, { method: 'POST', headers: { authorization: 'Bearer valid-token-value-1234567890', 'content-type': 'application/json' }, body: JSON.stringify({ grantId: '10000000-0000-4000-8000-000000000006' }) })
  assert.equal(revoked.status, 204)
  assert.equal(revokedGrantId, '10000000-0000-4000-8000-000000000006')
  const malformedRevoke = await fetch(`${origin}/api/v1/consents/revoke`, { method: 'POST', headers: { authorization: 'Bearer valid-token-value-1234567890', 'content-type': 'application/json' }, body: JSON.stringify({ grantId: 'not-a-uuid', residentId: 'admin' }) })
  assert.equal(malformedRevoke.status, 400)
  assert.equal(revokedGrantId, '10000000-0000-4000-8000-000000000006')

  const verification = await fetch(`${origin}/api/v1/residents/me/verification`, { headers: { authorization: 'Bearer valid-token-value-1234567890', 'x-processing-purpose': 'directory-test' } })
  assert.equal(verification.status, 200)
  assert.deepEqual([...verificationCap].sort(), ['identityVerificationLevel', 'residencyVerificationStatus'])
  assert.deepEqual(await verification.json(), { identityVerificationLevel: 0, requestId: verification.headers.get('x-request-id') })

  const deniedAdminList = await fetch(`${origin}/api/v1/admin/departments`, { headers: { authorization: 'Bearer valid-token-value-1234567890' } })
  assert.equal(deniedAdminList.status, 403)
  const adminHeaders = { authorization: 'Bearer admin-token-value-1234567890', 'content-type': 'application/json' }
  const departmentDraft = await fetch(`${origin}/api/v1/admin/departments`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ code: 'education-office', name: 'Education Office' }) })
  assert.equal(departmentDraft.status, 201)
  assert.equal((await departmentDraft.json()).department.enabled, false)
  assert.deepEqual(departmentDraftInput, { code: 'education-office', name: 'Education Office' })
  const invalidDepartment = await fetch(`${origin}/api/v1/admin/departments`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ code: 'education-office', name: 'Education Office', enabled: true }) })
  assert.equal(invalidDepartment.status, 400)
  const applicationDraft = await fetch(`${origin}/api/v1/admin/applications`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ clientId: 'education-app', name: 'Education App', departmentId: '10000000-0000-4000-8000-000000000010', redirectUris: ['https://education.example.test/callback'] }) })
  assert.equal(applicationDraft.status, 201)
  assert.equal((await applicationDraft.json()).application.enabled, false)
  assert.deepEqual(applicationDraftInput.redirectUris, ['https://education.example.test/callback'])
})

async function residentFixture(t, issuer = 'https://idp.example.test/realms/getafe') {
  const db = new PGlite()
  t.after(() => db.close())
  const migration = await readFile(new URL('../services/getafe-pass/migrations/001_registry_foundation.sql', import.meta.url), 'utf8')
  const profileHistoryMigration = await readFile(new URL('../services/getafe-pass/migrations/002_profile_change_history.sql', import.meta.url), 'utf8')
  await db.exec(migration)
  await db.exec(profileHistoryMigration)
  const ids = {
    department: '10000000-0000-4000-8000-000000000001',
    application: '10000000-0000-4000-8000-000000000002',
    resident: '10000000-0000-4000-8000-000000000003',
    identity: '10000000-0000-4000-8000-000000000004',
    purpose: '10000000-0000-4000-8000-000000000005',
    grant: '10000000-0000-4000-8000-000000000006',
    address: '10000000-0000-4000-8000-000000000007',
  }
  await db.query("INSERT INTO getafe_pass.departments(id,code,name,enabled) VALUES($1,'test-office','Synthetic Test Office',TRUE)", [ids.department])
  await db.query("INSERT INTO getafe_pass.applications(id,department_id,oauth_client_id,name,environment,enabled) VALUES($1,$2,'better-getafe-test','Synthetic Test Client','development',TRUE)", [ids.application, ids.department])
  await db.query("INSERT INTO getafe_pass.applications(id,department_id,oauth_client_id,name,environment,enabled) VALUES($1,$2,'getafe-pass-admin-test','Synthetic Admin Client','development',TRUE)", ['10000000-0000-4000-8000-000000000009', ids.department])
  await db.query("INSERT INTO getafe_pass.residents(id,getafe_pass_id,account_kind,status,identity_verification_level) VALUES($1,'GTP-2026-8K4M2X7P','resident','active',1)", [ids.resident])
  await db.query("INSERT INTO getafe_pass.identity_links(id,resident_id,issuer,subject,verified_at) VALUES($1,$2,$3,'synthetic-subject-1',CURRENT_TIMESTAMP)", [ids.identity, ids.resident, issuer])
  await db.query("INSERT INTO getafe_pass.resident_profiles(resident_id,first_name,last_name,email,email_verified) VALUES($1,'Synthetic','Resident','unverified@example.test',FALSE)", [ids.resident])
  await db.query("INSERT INTO getafe_pass.resident_addresses(id,resident_id,barangay_code,residency_verification_status) VALUES($1,$2,'150703001','verified')", [ids.address, ids.resident])
  await db.query("INSERT INTO getafe_pass.application_scopes(application_id,scope,fields,enabled,approved_by,approved_at) VALUES($1,'resident:basic',ARRAY['getafePassId','name'],TRUE,'synthetic-approver',CURRENT_TIMESTAMP),($1,'resident:address',ARRAY['barangayCode'],TRUE,'synthetic-approver',CURRENT_TIMESTAMP),($1,'email',ARRAY['email'],TRUE,'synthetic-approver',CURRENT_TIMESTAMP),($1,'phone',ARRAY['mobile'],TRUE,'synthetic-approver',CURRENT_TIMESTAMP),($1,'resident:register',ARRAY['name'],TRUE,'synthetic-approver',CURRENT_TIMESTAMP),($1,'resident:consents',ARRAY['subject'],TRUE,'synthetic-approver',CURRENT_TIMESTAMP),($1,'resident:profile:update',ARRAY['preferredName'],TRUE,'synthetic-approver',CURRENT_TIMESTAMP),($1,'resident:contact:sync',ARRAY[]::text[],TRUE,'synthetic-approver',CURRENT_TIMESTAMP)", [ids.application])
  await db.query("INSERT INTO getafe_pass.application_scopes(application_id,scope,fields,enabled,approved_by,approved_at) VALUES($1,'getafe-pass:platform-admin',ARRAY[]::text[],TRUE,'synthetic-approver',CURRENT_TIMESTAMP)", ['10000000-0000-4000-8000-000000000009'])
  await db.query("INSERT INTO getafe_pass.processing_purposes(id,application_id,code,description,lawful_basis,lawful_basis_approved,approval_reference,fields,requires_resident_grant,active,approved_by,approved_at) VALUES($1,$2,'directory-test','Synthetic directory test','public_function',TRUE,'TEST-APPROVAL',ARRAY['getafePassId','name','barangayCode','email'],TRUE,TRUE,'synthetic-approver',CURRENT_TIMESTAMP)", [ids.purpose, ids.application])
  await db.query("INSERT INTO getafe_pass.processing_purposes(id,application_id,code,description,lawful_basis,lawful_basis_approved,approval_reference,fields,requires_resident_grant,active,approved_by,approved_at) VALUES($1,$2,'resident-registration','Synthetic registration test','public_function',TRUE,'TEST-REGISTRATION-APPROVAL',ARRAY['name','email','mobile'],FALSE,TRUE,'synthetic-approver',CURRENT_TIMESTAMP)", ['10000000-0000-4000-8000-000000000008', ids.application])
  await db.query("INSERT INTO getafe_pass.processing_purposes(id,application_id,code,description,lawful_basis,lawful_basis_approved,approval_reference,fields,requires_resident_grant,active,approved_by,approved_at) VALUES($1,$2,'resident-self-service','Synthetic profile correction test','public_function',TRUE,'TEST-PROFILE-APPROVAL',ARRAY['preferredName'],FALSE,TRUE,'synthetic-approver',CURRENT_TIMESTAMP)", ['10000000-0000-4000-8000-000000000010', ids.application])
  await db.query("INSERT INTO getafe_pass.processing_purposes(id,application_id,code,description,lawful_basis,lawful_basis_approved,approval_reference,fields,requires_resident_grant,active,approved_by,approved_at) VALUES($1,$2,'resident-contact-update','Synthetic verified contact synchronization test','public_function',TRUE,'TEST-CONTACT-APPROVAL',ARRAY['email','mobile'],FALSE,TRUE,'synthetic-approver',CURRENT_TIMESTAMP)", ['10000000-0000-4000-8000-000000000011', ids.application])
  await db.query("INSERT INTO getafe_pass.resident_grants(id,resident_id,application_id,purpose_id,fields,notice_version) VALUES($1,$2,$3,$4,ARRAY['getafePassId','name','email'],'synthetic-notice-v1')", [ids.grant, ids.resident, ids.application, ids.purpose])
  const pool = { connect: async () => ({ query: (sql, params) => db.query(sql, params), release() {} }) }
  return { db, ids, repository: createResidentRepository({ pool, environment: 'development' }) }
}

test('resident registration requires an approved client/purpose and atomically creates an opaque level-zero account', async t => {
  const { db, ids, repository } = await residentFixture(t)
  const identity = { issuer: 'https://idp.example.test/realms/getafe', subject: 'new-synthetic-subject', clientId: 'better-getafe-test', scopes: ['openid', 'resident:register', 'email', 'phone'], requestId: '25000000-0000-4000-8000-000000000001' }
  const profile = { firstName: 'New', middleName: 'Synthetic', lastName: 'Resident', email: 'NEW@EXAMPLE.TEST', mobile: '+639123456789' }
  const result = await repository.registerSelf(identity, profile)
  assert.equal(result.status, 201)
  assert.match(result.body.getafePassId, /^GTP-[0-9]{4}-[0-9A-HJKMNP-TV-Z]{8}$/)
  assert.equal(result.body.registrationStatus, 'registered')
  const saved = (await db.query(`SELECT r.status,r.identity_verification_level,p.email,p.email_verified,p.mobile,p.mobile_verified
    FROM getafe_pass.residents r JOIN getafe_pass.resident_profiles p ON p.resident_id=r.id
    JOIN getafe_pass.identity_links l ON l.resident_id=r.id WHERE l.subject='new-synthetic-subject'`)).rows[0]
  assert.deepEqual(saved, { status: 'active', identity_verification_level: 0, email: 'new@example.test', email_verified: false, mobile: '+639123456789', mobile_verified: false })
  assert.equal((await db.query('SELECT count(*)::int AS count FROM getafe_pass.resident_addresses WHERE resident_id <> $1', [ids.resident])).rows[0].count, 0)

  const repeat = await repository.registerSelf({ ...identity, requestId: '25000000-0000-4000-8000-000000000002' }, { firstName: 'Changed', lastName: 'Name' })
  assert.equal(repeat.status, 200)
  assert.equal(repeat.body.getafePassId, result.body.getafePassId)
  const unchanged = (await db.query(`SELECT p.first_name,p.last_name FROM getafe_pass.resident_profiles p
    JOIN getafe_pass.identity_links l ON l.resident_id=p.resident_id WHERE l.subject='new-synthetic-subject'`)).rows[0]
  assert.deepEqual(unchanged, { first_name: 'New', last_name: 'Resident' })
  const events = (await db.query("SELECT outcome,reason_code FROM getafe_pass.data_access_events WHERE resident_id <> $1 ORDER BY created_at,id", [ids.resident])).rows
  assert.deepEqual(events, [{ outcome: 'allowed', reason_code: 'resident_registered' }, { outcome: 'allowed', reason_code: 'registration_already_complete' }])
})

test('resident registration fails closed and audits when app or purpose approval is absent', async t => {
  const { db, ids, repository } = await residentFixture(t)
  await db.query("UPDATE getafe_pass.processing_purposes SET active=FALSE WHERE code='resident-registration'")
  const result = await repository.registerSelf({ issuer: 'https://idp.example.test/realms/getafe', subject: 'unapproved-subject', clientId: 'better-getafe-test', scopes: ['resident:register'], requestId: '26000000-0000-4000-8000-000000000001' }, { firstName: 'Blocked', lastName: 'Resident' })
  assert.equal(result.status, 403)
  assert.equal((await db.query("SELECT count(*)::int AS count FROM getafe_pass.identity_links WHERE subject='unapproved-subject'")).rows[0].count, 0)
  const event = (await db.query('SELECT outcome,reason_code,application_id,department_id,resident_id FROM getafe_pass.data_access_events')).rows[0]
  assert.deepEqual(event, { outcome: 'denied', reason_code: 'registration_not_approved', application_id: ids.application, department_id: ids.department, resident_id: null })
})

test('resident registration rejects optional contact fields without matching token, app, and purpose permissions', async t => {
  const { db, repository } = await residentFixture(t)
  const result = await repository.registerSelf({ issuer: 'https://idp.example.test/realms/getafe', subject: 'unapproved-contact-subject', clientId: 'better-getafe-test', scopes: ['resident:register'], requestId: '27000000-0000-4000-8000-000000000001' }, { firstName: 'Synthetic', lastName: 'Resident', email: 'contact@example.test' })
  assert.equal(result.status, 403)
  assert.equal((await db.query("SELECT count(*)::int AS count FROM getafe_pass.identity_links WHERE subject='unapproved-contact-subject'")).rows[0].count, 0)
  const event = (await db.query('SELECT outcome,reason_code FROM getafe_pass.data_access_events')).rows[0]
  assert.deepEqual(event, { outcome: 'denied', reason_code: 'registration_not_approved' })
})

test('registration marks an OIDC contact verified only when the signed token asserts verification', async t => {
  const { db, repository } = await residentFixture(t)
  const result = await repository.registerSelf({
    issuer: 'https://idp.example.test/realms/getafe', subject: 'verified-contact-subject', clientId: 'better-getafe-test',
    scopes: ['resident:register', 'email', 'phone'], verifiedEmail: 'verified@example.test', verifiedMobile: '+639123456789',
    requestId: '28000000-0000-4000-8000-000000000001',
  }, { firstName: 'Verified', lastName: 'Resident' })
  assert.equal(result.status, 201)
  const contact = (await db.query(`SELECT p.email,p.email_verified,p.mobile,p.mobile_verified
    FROM getafe_pass.resident_profiles p JOIN getafe_pass.identity_links l ON l.resident_id=p.resident_id
    WHERE l.subject='verified-contact-subject'`)).rows[0]
  assert.deepEqual(contact, { email: 'verified@example.test', email_verified: true, mobile: '+639123456789', mobile_verified: true })
})

test('residents can list only their grants and revoke their own revocable grant with an immutable audit record', async t => {
  const { db, ids, repository } = await residentFixture(t)
  const owner = { issuer: 'https://idp.example.test/realms/getafe', subject: 'synthetic-subject-1', clientId: 'better-getafe-test', scopes: ['openid', 'resident:consents'], requestId: '29000000-0000-4000-8000-000000000001' }
  const stranger = { ...owner, subject: 'another-subject', requestId: '29000000-0000-4000-8000-000000000002' }
  const listing = await repository.listMyGrants(owner)
  assert.equal(listing.status, 200)
  assert.equal(listing.body.grants.length, 1)
  assert.equal(listing.body.grants[0].grant_id, ids.grant)
  assert.equal(listing.body.grants[0].revocable, true)
  assert.equal(listing.body.grants[0].access_active, true)
  assert.equal((await repository.listMyGrants({ ...owner, scopes: ['openid'], requestId: '29000000-0000-4000-8000-000000000005' })).status, 403)
  assert.equal((await repository.revokeMyGrant({ ...owner, scopes: ['openid'], requestId: '29000000-0000-4000-8000-000000000006' }, ids.grant)).status, 403)
  const applications = await repository.listMyApplications(owner)
  assert.deepEqual(applications.body.applications.map(item => item.name), ['Synthetic Test Client'])

  assert.equal((await repository.revokeMyGrant(stranger, ids.grant)).status, 404)
  assert.equal((await repository.listMyGrants(stranger)).status, 404)
  assert.equal((await db.query('SELECT revoked_at FROM getafe_pass.resident_grants WHERE id=$1', [ids.grant])).rows[0].revoked_at, null)
  assert.equal((await repository.revokeMyGrant(owner, ids.grant)).status, 204)
  assert.notEqual((await db.query('SELECT revoked_at FROM getafe_pass.resident_grants WHERE id=$1', [ids.grant])).rows[0].revoked_at, null)
  assert.equal((await repository.revokeMyGrant({ ...owner, requestId: '29000000-0000-4000-8000-000000000003' }, ids.grant)).status, 204)
  const audit = (await db.query("SELECT actor_issuer,actor_subject,action,target_type,target_id FROM getafe_pass.audit_events WHERE action='resident_grant.revoked'")).rows[0]
  assert.deepEqual(audit, { actor_issuer: owner.issuer, actor_subject: owner.subject, action: 'resident_grant.revoked', target_type: 'resident_grant', target_id: ids.grant })
  assert.equal((await repository.getSelf({ ...owner, requestId: '29000000-0000-4000-8000-000000000004' }, 'directory-test')).status, 403)
  const listedAgain = await repository.listMyGrants(owner)
  assert.equal(listedAgain.body.grants[0].access_active, false)
  assert.notEqual(listedAgain.body.grants[0].revoked_at, null)
  assert.equal((await db.query("SELECT count(*)::int AS count FROM getafe_pass.audit_events WHERE action='resident_grant.revoked'")).rows[0].count, 1)
})

test('resident cannot revoke a grant that is not required by its processing purpose', async t => {
  const { db, ids, repository } = await residentFixture(t)
  await db.query('UPDATE getafe_pass.processing_purposes SET requires_resident_grant=FALSE WHERE id=$1', [ids.purpose])
  const result = await repository.revokeMyGrant({ issuer: 'https://idp.example.test/realms/getafe', subject: 'synthetic-subject-1', clientId: 'better-getafe-test', scopes: ['resident:consents'], requestId: '29500000-0000-4000-8000-000000000001' }, ids.grant)
  assert.equal(result.status, 404)
  assert.equal((await db.query('SELECT revoked_at FROM getafe_pass.resident_grants WHERE id=$1', [ids.grant])).rows[0].revoked_at, null)
})

test('platform admin can create audited disabled department and application drafts but resident clients cannot', async t => {
  const { db, repository } = await residentFixture(t)
  const operator = { issuer: 'https://idp.example.test/realms/getafe', subject: 'synthetic-platform-operator', clientId: 'getafe-pass-admin-test', scopes: [], roles: ['getafe-pass-platform-admin'], requestId: '29600000-0000-4000-8000-000000000001' }
  const residentClient = { ...operator, clientId: 'better-getafe-test', requestId: '29600000-0000-4000-8000-000000000002' }
  assert.equal((await repository.createDepartment(residentClient, { code: 'restricted-office', name: 'Restricted Office' })).status, 403)
  assert.equal((await repository.createDepartment({ ...operator, roles: [], requestId: '29600000-0000-4000-8000-000000000006' }, { code: 'no-role-office', name: 'No Role Office' })).status, 403)
  await db.query("DELETE FROM getafe_pass.application_scopes WHERE application_id=$1 AND scope='getafe-pass:platform-admin'", ['10000000-0000-4000-8000-000000000009'])
  assert.equal((await repository.createDepartment({ ...operator, requestId: '29600000-0000-4000-8000-000000000007' }, { code: 'no-scope-office', name: 'No Scope Office' })).status, 403)
  await db.query("INSERT INTO getafe_pass.application_scopes(application_id,scope,fields,enabled,approved_by,approved_at) VALUES($1,'getafe-pass:platform-admin',ARRAY[]::text[],TRUE,'synthetic-approver',CURRENT_TIMESTAMP)", ['10000000-0000-4000-8000-000000000009'])
  const department = await repository.createDepartment(operator, { code: 'local-health-office', name: 'Local Health Office' })
  assert.equal(department.status, 201)
  assert.equal(department.body.department.enabled, false)
  assert.equal((await db.query('SELECT enabled FROM getafe_pass.departments WHERE id=$1', [department.body.department.id])).rows[0].enabled, false)
  const draft = await repository.createApplication({ ...operator, requestId: '29600000-0000-4000-8000-000000000003' }, {
    clientId: 'local-health-system', name: 'Local Health System', description: 'Synthetic developer portal registration',
    departmentId: department.body.department.id, redirectUris: ['https://health.example.test/oidc/callback'], logoutUris: ['https://health.example.test/'],
  })
  assert.equal(draft.status, 201)
  assert.equal(draft.body.application.enabled, false)
  const stored = (await db.query('SELECT environment,enabled,redirect_uris,logout_uris FROM getafe_pass.applications WHERE id=$1', [draft.body.application.id])).rows[0]
  assert.deepEqual(stored, { environment: 'development', enabled: false, redirect_uris: ['https://health.example.test/oidc/callback'], logout_uris: ['https://health.example.test/'] })
  assert.equal((await db.query('SELECT count(*)::int AS count FROM getafe_pass.application_scopes WHERE application_id=$1', [draft.body.application.id])).rows[0].count, 0)
  assert.equal((await repository.createApplication({ ...operator, requestId: '29600000-0000-4000-8000-000000000004' }, {
    clientId: 'local-health-system', name: 'Duplicate', departmentId: department.body.department.id,
    redirectUris: ['https://health.example.test/oidc/callback'], logoutUris: [],
  })).status, 409)
  const appList = await repository.listApplications({ ...operator, requestId: '29600000-0000-4000-8000-000000000005' })
  assert.equal(appList.status, 200)
  assert.ok(appList.body.applications.some(item => item.client_id === 'local-health-system' && item.enabled === false))
  const audit = (await db.query("SELECT action,actor_subject,target_type,target_id FROM getafe_pass.audit_events WHERE action IN ('department.drafted','application.drafted') ORDER BY action")).rows
  assert.deepEqual(audit.map(row => row.action), ['application.drafted', 'department.drafted'])
  assert.ok(audit.every(row => row.actor_subject === operator.subject))
  assert.ok(audit.some(row => row.target_type === 'department' && row.target_id === department.body.department.id))
  assert.ok(audit.some(row => row.target_type === 'application' && row.target_id === draft.body.application.id))
})

test('resident can correct preferred name with optimistic versioning and append-only history', async t => {
  const { db, repository } = await residentFixture(t)
  const identity = { issuer: 'https://idp.example.test/realms/getafe', subject: 'synthetic-subject-1', clientId: 'better-getafe-test', scopes: ['resident:profile:update'], requestId: '29700000-0000-4000-8000-000000000001' }
  const denied = await repository.updatePreferredName({ ...identity, scopes: [], requestId: '29700000-0000-4000-8000-000000000002' }, 'Rodelio', 1)
  assert.equal(denied.status, 403)
  const result = await repository.updatePreferredName(identity, 'Rodelio', 1)
  assert.equal(result.status, 200)
  assert.deepEqual(result.body, { preferredName: 'Rodelio', profileVersion: 2 })
  const profile = (await db.query('SELECT preferred_name,version FROM getafe_pass.resident_profiles WHERE resident_id=$1', ['10000000-0000-4000-8000-000000000003'])).rows[0]
  assert.deepEqual(profile, { preferred_name: 'Rodelio', version: 2 })
  const history = (await db.query('SELECT profile_version_before,profile_version_after,changed_fields,previous_values,new_values FROM getafe_pass.resident_profile_history')).rows[0]
  assert.deepEqual(history, { profile_version_before: 1, profile_version_after: 2, changed_fields: ['preferredName'], previous_values: { preferredName: null }, new_values: { preferredName: 'Rodelio' } })
  const conflict = await repository.updatePreferredName({ ...identity, requestId: '29700000-0000-4000-8000-000000000003' }, 'New value', 1)
  assert.equal(conflict.status, 412)
  assert.equal(conflict.body.profileVersion, 2)
  const unchanged = await repository.updatePreferredName({ ...identity, requestId: '29700000-0000-4000-8000-000000000004' }, 'Rodelio', 2)
  assert.equal(unchanged.status, 200)
  assert.equal(unchanged.body.profileVersion, 2)
  assert.equal((await db.query('SELECT count(*)::int AS count FROM getafe_pass.resident_profile_history')).rows[0].count, 1)
  const audit = (await db.query("SELECT action,metadata FROM getafe_pass.audit_events WHERE action='resident_profile.preferred_name_updated'")).rows[0]
  assert.deepEqual(audit, { action: 'resident_profile.preferred_name_updated', metadata: { fields: ['preferredName'], fromVersion: 1, toVersion: 2 } })
  await assert.rejects(db.query("UPDATE getafe_pass.resident_profile_history SET request_id=$1", ['29700000-0000-4000-8000-000000000005']), /append-only/)
})

test('resident contact synchronization uses only verified OIDC claims and records value and verification history', async t => {
  const { db, repository } = await residentFixture(t)
  const identity = { issuer: 'https://idp.example.test/realms/getafe', subject: 'synthetic-subject-1', clientId: 'better-getafe-test', scopes: ['resident:contact:sync'], verifiedEmail: 'NEW@example.test', verifiedMobile: '+639123456789', requestId: '29800000-0000-4000-8000-000000000001' }
  const noClaim = await repository.syncVerifiedContacts({ ...identity, verifiedEmail: undefined, verifiedMobile: undefined, requestId: '29800000-0000-4000-8000-000000000002' }, 1)
  assert.equal(noClaim.status, 400)
  const denied = await repository.syncVerifiedContacts({ ...identity, scopes: [], requestId: '29800000-0000-4000-8000-000000000003' }, 1)
  assert.equal(denied.status, 403)
  const result = await repository.syncVerifiedContacts(identity, 1)
  assert.equal(result.status, 200)
  assert.deepEqual(result.body, { updatedFields: ['email', 'mobile'], profileVersion: 2 })
  const profile = (await db.query('SELECT email,email_verified,mobile,mobile_verified,version FROM getafe_pass.resident_profiles WHERE resident_id=$1', ['10000000-0000-4000-8000-000000000003'])).rows[0]
  assert.deepEqual(profile, { email: 'new@example.test', email_verified: true, mobile: '+639123456789', mobile_verified: true, version: 2 })
  const history = (await db.query('SELECT changed_fields,previous_values,new_values FROM getafe_pass.resident_profile_history')).rows[0]
  assert.deepEqual(history, {
    changed_fields: ['email', 'emailVerified', 'mobile', 'mobileVerified'],
    previous_values: { email: 'unverified@example.test', emailVerified: false, mobile: null, mobileVerified: false },
    new_values: { email: 'new@example.test', emailVerified: true, mobile: '+639123456789', mobileVerified: true },
  })
  const stale = await repository.syncVerifiedContacts({ ...identity, requestId: '29800000-0000-4000-8000-000000000004' }, 1)
  assert.equal(stale.status, 412)
  const unchanged = await repository.syncVerifiedContacts({ ...identity, requestId: '29800000-0000-4000-8000-000000000005' }, 2)
  assert.deepEqual(unchanged.body, { updatedFields: [], profileVersion: 2 })
  assert.equal((await db.query('SELECT count(*)::int AS count FROM getafe_pass.resident_profile_history')).rows[0].count, 1)
  const audit = (await db.query("SELECT action,metadata FROM getafe_pass.audit_events WHERE action='resident_profile.verified_contacts_synchronized'")).rows[0]
  assert.deepEqual(audit, { action: 'resident_profile.verified_contacts_synchronized', metadata: { fields: ['email', 'mobile'], fromVersion: 1, toVersion: 2 } })
})

test('registry API returns only the intersection of approved scope, purpose and resident grant fields', async t => {
  const { db, ids, repository } = await residentFixture(t)
  const identity = { issuer: 'https://idp.example.test/realms/getafe', subject: 'synthetic-subject-1', clientId: 'better-getafe-test', scopes: ['openid', 'resident:basic', 'resident:address', 'email'], requestId: '20000000-0000-4000-8000-000000000001' }
  const result = await repository.getSelf(identity, 'directory-test')
  assert.equal(result.status, 200)
  assert.equal(result.profileVersion, undefined, 'read-only consumers do not receive a profile-change version side channel')
  assert.deepEqual({ ...result.body }, { getafePassId: 'GTP-2026-8K4M2X7P', name: 'Synthetic Resident' })
  assert.equal(result.fields.includes('barangayCode'), false)
  assert.equal(Object.hasOwn(result.body, 'email'), false)
  const event = (await db.query('SELECT outcome,reason_code,fields,resident_id FROM getafe_pass.data_access_events')).rows[0]
  assert.equal(event.outcome, 'allowed')
  assert.equal(event.resident_id, ids.resident)
  assert.deepEqual(event.fields, ['getafePassId', 'name'])

  await db.query("UPDATE getafe_pass.resident_grants SET fields=ARRAY['getafePassId','name','barangayCode','email'] WHERE id=$1", [ids.grant])
  const expanded = await repository.getSelf({ ...identity, requestId: '20000000-0000-4000-8000-000000000002' }, 'directory-test')
  assert.equal(expanded.status, 200)
  assert.deepEqual({ ...expanded.body }, { getafePassId: 'GTP-2026-8K4M2X7P', name: 'Synthetic Resident', barangayCode: '150703001' })
  const editor = await repository.getSelf({ ...identity, scopes: ['resident:profile:update'], requestId: '20000000-0000-4000-8000-000000000003' }, 'resident-self-service')
  assert.equal(editor.status, 200)
  assert.equal(editor.profileVersion, 1)
})

test('registry denies unknown clients, unapproved purposes, and missing optional resident grants with audit entries', async t => {
  const { db, repository } = await residentFixture(t)
  const identity = { issuer: 'https://idp.example.test/realms/getafe', subject: 'synthetic-subject-1', clientId: 'unknown-client', scopes: ['resident:basic'], requestId: '30000000-0000-4000-8000-000000000001' }
  assert.equal((await repository.getSelf(identity, 'directory-test')).status, 403)
  assert.equal((await repository.getSelf({ ...identity, clientId: 'better-getafe-test', requestId: '30000000-0000-4000-8000-000000000002' }, 'unapproved-purpose')).status, 403)
  await db.query('UPDATE getafe_pass.resident_grants SET revoked_at=CURRENT_TIMESTAMP WHERE id=$1', ['10000000-0000-4000-8000-000000000006'])
  assert.equal((await repository.getSelf({ ...identity, clientId: 'better-getafe-test', requestId: '30000000-0000-4000-8000-000000000003' }, 'directory-test')).status, 403)
  const outcomes = (await db.query('SELECT outcome,reason_code FROM getafe_pass.data_access_events ORDER BY created_at,id')).rows
  assert.equal(outcomes.length, 3)
  assert.ok(outcomes.every(row => row.outcome === 'denied'))
})

test('registry audits missing or malformed purpose values without persisting the supplied value', async t => {
  const { db, repository } = await residentFixture(t)
  const identity = { issuer: 'https://idp.example.test/realms/getafe', subject: 'synthetic-subject-1', clientId: 'better-getafe-test', scopes: ['resident:basic'], requestId: '35000000-0000-4000-8000-000000000001' }
  const result = await repository.getSelf(identity, 'email=attacker@example.test')
  assert.equal(result.status, 400)
  const event = (await db.query('SELECT outcome,reason_code,purpose_code,application_id,resident_id FROM getafe_pass.data_access_events')).rows[0]
  assert.deepEqual(event, { outcome: 'denied', reason_code: 'purpose_invalid', purpose_code: null, application_id: null, resident_id: null })
})

test('registry access logs reject mutation and truncation', async t => {
  const { db, ids, repository } = await residentFixture(t)
  const result = await repository.getSelf({ issuer: 'https://idp.example.test/realms/getafe', subject: 'synthetic-subject-1', clientId: 'better-getafe-test', scopes: ['resident:basic'], requestId: '40000000-0000-4000-8000-000000000001' }, 'directory-test')
  assert.equal(result.status, 200)
  const eventId = (await db.query('SELECT id FROM getafe_pass.data_access_events LIMIT 1')).rows[0].id
  await assert.rejects(db.query('UPDATE getafe_pass.data_access_events SET reason_code=$1 WHERE id=$2', ['changed', eventId]), /append-only/)
  await assert.rejects(db.exec('TRUNCATE getafe_pass.data_access_events'), /append-only/)
  assert.equal(ids.resident, (await db.query('SELECT resident_id FROM getafe_pass.data_access_events LIMIT 1')).rows[0].resident_id)
})

test('OIDC bearer token reaches the synthetic registry only for scoped self-profile fields', async t => {
  const provider = await httpsProviderFixture()
  assert.equal((await provider.verifyAccessToken(provider.token)).subject, 'synthetic-subject-1')
  const { db, repository } = await residentFixture(t, provider.issuerUrl)
  const app = createGetafePassApp({
    config: { local: true, origins: [], trustedProxyHops: 0 },
    pool: { query: async () => ({ rows: [{ ok: 1 }] }) },
    redis: { eval: async () => 1, ping: async () => 'PONG' },
    verifyAccessToken: provider.verifyAccessToken,
    residentRepository: repository,
    logger: { info() {}, error() {} },
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/residents/me`, {
    headers: { authorization: `Bearer ${provider.token}`, 'x-processing-purpose': 'directory-test' },
  })
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.deepEqual({ getafePassId: body.getafePassId, name: body.name }, { getafePassId: 'GTP-2026-8K4M2X7P', name: 'Synthetic Resident' })
  assert.equal(Object.hasOwn(body, 'email'), false)
  assert.equal(Object.hasOwn(body, 'barangayCode'), false)
  assert.match(response.headers.get('x-request-id'), /^[0-9a-f-]{36}$/)
  const events = (await db.query('SELECT outcome,fields FROM getafe_pass.data_access_events')).rows
  assert.deepEqual(events, [{ outcome: 'allowed', fields: ['getafePassId', 'name'] }])
})
