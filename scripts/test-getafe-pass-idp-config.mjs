import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import test from 'node:test'

const realm = JSON.parse(await readFile(new URL('../services/getafe-pass/identity-provider/realm/getafe-development-realm.json', import.meta.url), 'utf8'))
const compose = await readFile(new URL('../services/getafe-pass/identity-provider/compose.yaml', import.meta.url), 'utf8')
const migration = await readFile(new URL('../services/getafe-pass/migrations/001_registry_foundation.sql', import.meta.url), 'utf8')
const profileHistoryMigration = await readFile(new URL('../services/getafe-pass/migrations/002_profile_change_history.sql', import.meta.url), 'utf8')
const seed = await readFile(new URL('../services/getafe-pass/migrations/dev/001_synthetic_local_access.sql', import.meta.url), 'utf8')

test('local Keycloak evaluation uses PKCE, verified-email registration and API audience without preloaded users', () => {
  assert.equal(realm.realm, 'getafe-development')
  assert.equal(realm.registrationAllowed, true)
  assert.equal(realm.verifyEmail, true)
  assert.deepEqual(realm.users, [])
  const client = realm.clients.find(item => item.clientId === 'better-getafe-local')
  assert.ok(client)
  assert.equal(client.publicClient, true)
  assert.equal(client.standardFlowEnabled, true)
  assert.equal(client.implicitFlowEnabled, false)
  assert.equal(client.directAccessGrantsEnabled, false)
  assert.equal(client.attributes['pkce.code.challenge.method'], 'S256')
  assert.deepEqual(client.redirectUris, ['http://localhost:5173/auth/callback'])
  assert.ok(client.defaultClientScopes.includes('resident:register'))
  assert.ok(client.defaultClientScopes.includes('resident:consents'))
  assert.ok(client.defaultClientScopes.includes('resident:profile:update'))
  assert.ok(client.defaultClientScopes.includes('resident:contact:sync'))
  assert.ok(realm.clientScopes.some(scope => scope.name === 'resident:profile:update' && scope.attributes['include.in.token.scope'] === 'true'))
  assert.ok(realm.clientScopes.some(scope => scope.name === 'resident:contact:sync' && scope.attributes['include.in.token.scope'] === 'true'))
  assert.ok(client.optionalClientScopes.includes('phone'))
  assert.equal(client.defaultClientScopes.includes('phone'), false)
  const audience = realm.clientScopes.find(scope => scope.name === 'getafe-pass-api')
  assert.equal(audience.protocolMappers[0].config['included.custom.audience'], 'getafe-pass-api')
  assert.equal(audience.protocolMappers[0].config['id.token.claim'], 'false')
  assert.ok(realm.roles.realm.some(role => role.name === 'getafe-pass-platform-admin'))
  assert.ok(client.defaultClientScopes.includes('getafe-pass-admin-claims'))
  assert.deepEqual(realm.users, [])
})

test('local provider containers bind only to loopback and require caller-supplied bootstrap credentials', () => {
  assert.match(compose, /quay\.io\/keycloak\/keycloak:26\.8\.2/)
  assert.match(compose, /axllent\/mailpit:v1\.34\.1/)
  assert.match(compose, /127\.0\.0\.1:8080:8080/)
  assert.match(compose, /127\.0\.0\.1:8025:8025/)
  assert.match(compose, /GETAFE_PASS_LOCAL_ADMIN_PASSWORD:\?Set a unique local-only Keycloak administrator password/)
  assert.match(compose, /start-dev.*--import-realm/)
})

test('synthetic local registry seed applies only development client and explicitly marked test purposes', async () => {
  const db = new PGlite()
  try {
    await db.exec(migration)
    await db.exec(profileHistoryMigration)
    await db.exec(seed)
    const client = (await db.query('SELECT oauth_client_id,environment,enabled FROM getafe_pass.applications')).rows[0]
    assert.deepEqual(client, { oauth_client_id: 'better-getafe-local', environment: 'development', enabled: true })
    const purposes = (await db.query('SELECT code,approval_reference,active FROM getafe_pass.processing_purposes ORDER BY code')).rows
    assert.deepEqual(purposes, [
      { code: 'resident-contact-update', approval_reference: 'SYNTHETIC-ONLY-NOT-LEGAL-APPROVAL', active: true },
      { code: 'resident-registration', approval_reference: 'SYNTHETIC-ONLY-NOT-LEGAL-APPROVAL', active: true },
      { code: 'resident-self-service', approval_reference: 'SYNTHETIC-ONLY-NOT-LEGAL-APPROVAL', active: true },
    ])
    assert.equal((await db.query('SELECT count(*)::int AS count FROM getafe_pass.residents')).rows[0].count, 0)
  } finally {
    await db.close()
  }
})
