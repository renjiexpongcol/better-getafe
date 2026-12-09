import assert from 'node:assert/strict'
import test from 'node:test'
import { decideResidentFieldAccess, fieldsForScopes, generateGetafePassId, projectAuthorizedFields } from '../packages/getafe-pass-core/src/index.js'

const allowed = overrides => decideResidentFieldAccess({
  appEnabled: true,
  departmentEnabled: true,
  staffActive: true,
  staffAssignedToDepartment: true,
  purpose: 'benefit-eligibility',
  approvedPurposes: ['benefit-eligibility'],
  lawfulBasisApproved: true,
  recordAllowed: true,
  requiresResidentGrant: true,
  residentGrantActive: true,
  requestedFields: ['name', 'barangayCode', 'birthDate'],
  fieldSets: Object.fromEntries(['application', 'department', 'staff', 'purpose', 'record', 'residentGrant'].map(key => [key, ['name', 'barangayCode']])),
  ...overrides,
})

test('Getafe Pass IDs are opaque, stable-format identifiers with no demographic fields', () => {
  assert.equal(generateGetafePassId(2026, Buffer.from('0000000000', 'hex')), 'GTP-2026-00000000')
  const id = generateGetafePassId(2026, Buffer.from('ffffffffff', 'hex'))
  assert.match(id, /^GTP-2026-[0-9A-HJKMNP-TV-Z]{8}$/)
  assert.notEqual(generateGetafePassId(2027, Buffer.from('0000000000', 'hex')), generateGetafePassId(2026, Buffer.from('0000000000', 'hex')))
  assert.throws(() => generateGetafePassId(1999), /four-digit/)
  assert.throws(() => generateGetafePassId(2026, Buffer.alloc(4)), /40 random bits/)
})

test('OIDC scopes expand only to explicitly listed fields', () => {
  assert.deepEqual([...fieldsForScopes(['openid', 'resident:basic', 'unknown'])].sort(), ['getafePassId', 'name', 'subject'])
  assert.deepEqual([...fieldsForScopes(['resident:contact:sync'])], [])
})

test('resident access denies by default and requires every authority dimension', () => {
  assert.equal(decideResidentFieldAccess().reason, 'application_inactive')
  for (const [key, expected] of [
    ['appEnabled', 'application_inactive'],
    ['departmentEnabled', 'department_inactive'],
    ['staffActive', 'staff_not_authorized'],
    ['staffAssignedToDepartment', 'staff_not_authorized'],
    ['approvedPurposes', 'purpose_not_approved'],
    ['lawfulBasisApproved', 'lawful_basis_not_approved'],
    ['recordAllowed', 'record_not_authorized'],
    ['residentGrantActive', 'resident_grant_missing'],
  ]) {
    const overrides = key === 'approvedPurposes' ? { [key]: [] } : { [key]: false }
    assert.equal(allowed(overrides).reason, expected, key)
  }
})

test('fields are the intersection of app, department, staff, purpose, record, grant and request', () => {
  const decision = allowed({ fieldSets: {
    application: ['name', 'barangayCode'], department: ['name', 'barangayCode'], staff: ['name'],
    purpose: ['name', 'barangayCode'], record: ['name', 'barangayCode'], residentGrant: ['name', 'barangayCode'],
  } })
  assert.equal(decision.allowed, true)
  assert.deepEqual(decision.fields, ['name'])
  assert.deepEqual({ ...projectAuthorizedFields({ name: 'Synthetic Resident', barangayCode: 'Test', birthDate: '2000-01-01' }, decision) }, { name: 'Synthetic Resident' })
})

test('missing field policy and wildcard requests never grant universal access', () => {
  const decision = allowed({ requestedFields: ['*'], fieldSets: Object.fromEntries(['application', 'department', 'staff', 'purpose', 'record', 'residentGrant'].map(key => [key, ['*']])) })
  assert.deepEqual(decision, { allowed: false, fields: [], reason: 'no_common_authorized_fields' })
  assert.deepEqual({ ...projectAuthorizedFields({ secret: 'x' }, { allowed: false, fields: ['secret'] }) }, {})
  assert.equal(allowed({ requestedFields: ['password'], fieldSets: Object.fromEntries(['application', 'department', 'staff', 'purpose', 'record', 'residentGrant'].map(key => [key, ['password']])) }).reason, 'no_common_authorized_fields')
})
