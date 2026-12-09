import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import test from 'node:test'

const migration = await readFile(new URL('../services/getafe-pass/migrations/001_registry_foundation.sql', import.meta.url), 'utf8')
const profileHistoryMigration = await readFile(new URL('../services/getafe-pass/migrations/002_profile_change_history.sql', import.meta.url), 'utf8')

test('Getafe Pass registry schema is isolated and enforces opaque IDs and verified identity links', async () => {
  const db = new PGlite()
  try {
    await db.exec('CREATE ROLE anon; CREATE ROLE authenticated;')
    await db.exec(migration)
    await db.exec(profileHistoryMigration)
    const tables = (await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema='getafe_pass' AND table_type='BASE TABLE' ORDER BY table_name")).rows.map(row => row.table_name)
    assert.deepEqual(tables, ['application_scopes', 'applications', 'audit_events', 'data_access_events', 'departments', 'identity_links', 'processing_purposes', 'resident_addresses', 'resident_grants', 'resident_profile_history', 'resident_profiles', 'residents'])
    assert.equal((await db.query("SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='residents'")).rowCount, 0)
    assert.equal((await db.query("SELECT has_schema_privilege('anon','getafe_pass','USAGE') AS usage")).rows[0].usage, false)
    assert.equal((await db.query("SELECT has_schema_privilege('authenticated','getafe_pass','USAGE') AS usage")).rows[0].usage, false)

    await db.query("INSERT INTO getafe_pass.departments(id,code,name) VALUES($1,'schema-test','Schema Test')", ['00000000-0000-4000-8000-000000000011'])
    await db.query("INSERT INTO getafe_pass.applications(id,department_id,oauth_client_id,name,environment) VALUES($1,$2,'schema-test-client','Schema Test Client','development')", ['00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000011'])
    await assert.rejects(db.query("INSERT INTO getafe_pass.application_scopes(application_id,scope,fields,enabled) VALUES($1,'resident:basic',ARRAY['name'],TRUE)", ['00000000-0000-4000-8000-000000000012']), /application_scopes_check/)
    await db.query("INSERT INTO getafe_pass.application_scopes(application_id,scope,fields,enabled,approved_by,approved_at) VALUES($1,'resident:basic',ARRAY['name'],TRUE,'schema-approver',CURRENT_TIMESTAMP)", ['00000000-0000-4000-8000-000000000012'])

    await db.query("INSERT INTO getafe_pass.residents(id,getafe_pass_id,account_kind,status) VALUES($1,$2,'resident','active')", ['00000000-0000-4000-8000-000000000001','GTP-2026-8K4M2X7P'])
    await db.query("INSERT INTO getafe_pass.identity_links(id,resident_id,issuer,subject,verified_at) VALUES($1,$2,$3,$4,CURRENT_TIMESTAMP)", ['00000000-0000-4000-8000-000000000013','00000000-0000-4000-8000-000000000001','http://localhost:8080/realms/getafe-development','local-subject'])
    await db.query("INSERT INTO getafe_pass.identity_links(id,resident_id,issuer,subject,verified_at) VALUES($1,$2,$3,$4,CURRENT_TIMESTAMP)", ['00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','https://idp.example.test/realms/getafe','subject-a'])
    await assert.rejects(db.query("INSERT INTO getafe_pass.residents(id,getafe_pass_id,account_kind) VALUES($1,$2,'resident')", ['00000000-0000-4000-8000-000000000003','GTP-2026-ABCDEFGI']), /residents_getafe_pass_id_check/)
    await assert.rejects(db.query("INSERT INTO getafe_pass.identity_links(id,resident_id,issuer,subject,verified_at) VALUES($1,$2,$3,$4,CURRENT_TIMESTAMP)", ['00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000001','http://idp.example.test','subject-b']), /identity_links_issuer_check/)
    await assert.rejects(db.query("INSERT INTO getafe_pass.identity_links(id,resident_id,issuer,subject,verified_at) VALUES($1,$2,$3,$4,CURRENT_TIMESTAMP)", ['00000000-0000-4000-8000-000000000005','00000000-0000-4000-8000-000000000001','https://idp.example.test/realms/getafe','subject-a']), /identity_links_issuer_subject_key/)
    const indexes = (await db.query("SELECT indexname FROM pg_indexes WHERE schemaname='getafe_pass'")).rows.map(row => row.indexname)
    assert.ok(indexes.includes('identity_links_resident_active_idx'))
    assert.ok(indexes.includes('data_access_events_resident_time_idx'))
    assert.ok(indexes.includes('resident_profile_history_resident_time_idx'))
    await assert.rejects(db.query("INSERT INTO getafe_pass.resident_profile_history(id,resident_id,actor_issuer,actor_subject,profile_version_before,profile_version_after,changed_fields,previous_values,new_values,request_id) VALUES($1,$2,$3,$4,1,2,ARRAY['email']::text[],'{}'::jsonb,jsonb_build_object('email','test@example.test'),$5)", ['00000000-0000-4000-8000-000000000014','00000000-0000-4000-8000-000000000001','https://idp.example.test','subject-a','00000000-0000-4000-8000-000000000015']), /resident_profile_history_previous_values_check/)
  } finally {
    await db.close()
  }
})
