import test from 'node:test'
import assert from 'node:assert/strict'
import { validateEmergencyAgency, validateEmergencyContact } from '../server/src/services/emergencyRoutes.js'
import { isEmergencyQuestion } from '../server/src/services/aiResidentAssistant.js'
import { readFile } from 'node:fs/promises'

test('agency input is allowlisted and slug constrained',()=>{
  assert.deepEqual(validateEmergencyAgency({slug:'bfp-getafe',name:'BFP Getafe',category_id:'fire-rescue',published:false,unexpected:'ignored'}),{slug:'bfp-getafe',name:'BFP Getafe',category_id:'fire-rescue',published:false})
  assert.throws(()=>validateEmergencyAgency({slug:'../admin',name:'Invalid'}),/slug/)
})

test('contact input validates emails and normalizes new contacts to pending review',()=>{
  assert.equal(validateEmergencyContact({contact_type:'phone',value:'0956 509 1959'}).verification_status,'pending')
  assert.equal(validateEmergencyContact({contact_type:'email',value:'office@getafe.gov.ph'}).verification_status,'pending')
  assert.throws(()=>validateEmergencyContact({contact_type:'phone',value:'call me'}),/telephone/)
  assert.throws(()=>validateEmergencyContact({contact_type:'email',value:'invalid'}),/email/)
  assert.throws(()=>validateEmergencyContact({contact_type:'phone',value:'0956 509 1959',international_number:'+63ABC'}),/E\.164/)
})

test('assistant recognizes emergency questions and retrieves only contacts marked verified',async()=>{
  assert.equal(isEmergencyQuestion('I need the police hotline'),true)
  assert.equal(isEmergencyQuestion('Asa ko mangayo og tabang?'),true)
  assert.equal(isEmergencyQuestion('What are the tourist attractions?'),false)
  const source=await readFile(new URL('../server/src/services/aiResidentAssistant.js',import.meta.url),'utf8')
  assert.match(source,/c\.verification_status='verified'/)
  assert.match(source,/s\.verification_status='verified'/)
})

test('seed migration contains all initial hotline values, keeps them pending and does not overwrite existing agency records',async()=>{
  const sql=await readFile(new URL('../database/migrations/postgresql/062_emergency_hotlines.sql',import.meta.url),'utf8')
  for(const value of ['0956 509 1959','0909 637 1405','0998 598 6420','0995 294 9201'])assert.ok(sql.includes(value))
  assert.match(sql,/SELECT a\.id,x\.label,x\.contact_type[\s\S]+?'pending'/)
  assert.match(sql,/ON CONFLICT\(slug\) DO NOTHING/)
})

test('public directory query only returns published agencies with active verified contacts',async()=>{
  const source=await readFile(new URL('../server/src/services/emergencyRoutes.js',import.meta.url),'utf8')
  assert.match(source,/WHERE c\.agency_id=a\.id AND c\.active AND c\.public_visible AND c\.verification_status='verified'/)
  assert.match(source,/where: \[sqlText`a\.published`, sqlText`a\.archived_at IS NULL`\]/)
  assert.match(source,/purgePublicCache\('emergency-hotlines-public'\)/)
})
