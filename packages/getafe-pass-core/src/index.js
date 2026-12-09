import { randomBytes } from 'node:crypto'
import { Buffer } from 'node:buffer'

// Crockford Base32 avoids visually ambiguous characters. The 40 random bits
// carry no date, location, gender, or other resident attribute.
const ID_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const FIELD_SCOPES = Object.freeze({
  openid: Object.freeze(['subject']),
  profile: Object.freeze(['name', 'preferredName', 'profilePhotoRef']),
  email: Object.freeze(['email']),
  phone: Object.freeze(['mobile']),
  'resident:basic': Object.freeze(['getafePassId', 'name']),
  'resident:address': Object.freeze(['regionCode', 'provinceCode', 'municipalityCode', 'barangayCode', 'street', 'purokSitio']),
  'resident:residency': Object.freeze(['residencyClassification', 'residencyVerificationStatus']),
  'resident:verification': Object.freeze(['identityVerificationLevel', 'residencyVerificationStatus']),
  'resident:register': Object.freeze(['name']),
  'resident:consents': Object.freeze(['subject']),
  'resident:profile:update': Object.freeze(['preferredName']),
  'resident:contact:sync': Object.freeze([]),
})
const ALLOWED_RESIDENT_FIELDS = new Set(Object.values(FIELD_SCOPES).flat())

const asSet = value => value instanceof Set ? value : new Set(Array.isArray(value) ? value : [])

export function generateGetafePassId(year = new Date().getUTCFullYear(), bytes = randomBytes(5)) {
  if (!Number.isInteger(year) || year < 2000 || year > 9999) throw new TypeError('Year must be a four-digit calendar year.')
  if (!Buffer.isBuffer(bytes) || bytes.length !== 5) throw new TypeError('The identifier source must contain exactly 40 random bits.')
  let value = BigInt(`0x${bytes.toString('hex')}`)
  let suffix = ''
  for (let index = 0; index < 8; index++) {
    suffix = ID_ALPHABET[Number(value & 31n)] + suffix
    value >>= 5n
  }
  return `GTP-${year}-${suffix}`
}

export function fieldsForScopes(scopes) {
  const fields = new Set()
  for (const scope of asSet(scopes)) {
    for (const field of FIELD_SCOPES[scope] || []) fields.add(field)
  }
  return fields
}

/**
 * Every authorization dimension must be positively established. `fieldSets`
 * contains the exact fields allowed by app, department, staff, purpose, record,
 * and (when applicable) resident grant. Missing dimensions deny all access.
 */
export function decideResidentFieldAccess({
  appEnabled = false,
  departmentEnabled = false,
  staffActive = false,
  staffAssignedToDepartment = false,
  purpose,
  approvedPurposes = [],
  lawfulBasisApproved = false,
  recordAllowed = false,
  requiresResidentGrant = true,
  residentGrantActive = false,
  requestedFields = [],
  fieldSets = {},
} = {}) {
  const deny = reason => Object.freeze({ allowed: false, fields: Object.freeze([]), reason })
  if (!appEnabled) return deny('application_inactive')
  if (!departmentEnabled) return deny('department_inactive')
  if (!staffActive || !staffAssignedToDepartment) return deny('staff_not_authorized')
  if (typeof purpose !== 'string' || !asSet(approvedPurposes).has(purpose)) return deny('purpose_not_approved')
  if (!lawfulBasisApproved) return deny('lawful_basis_not_approved')
  if (!recordAllowed) return deny('record_not_authorized')
  if (requiresResidentGrant && !residentGrantActive) return deny('resident_grant_missing')

  const dimensions = ['application', 'department', 'staff', 'purpose', 'record']
  if (requiresResidentGrant) dimensions.push('residentGrant')
  const allowedByEveryDimension = dimensions.map(name => asSet(fieldSets[name]))
  const fields = [...asSet(requestedFields)].filter(field => typeof field === 'string' && ALLOWED_RESIDENT_FIELDS.has(field) &&
    allowedByEveryDimension.every(allowedFields => allowedFields.has(field)),
  ).sort()
  if (!fields.length) return deny('no_common_authorized_fields')
  return Object.freeze({ allowed: true, fields: Object.freeze(fields), reason: 'authorized' })
}

/** Self-service requests are authorized as the resident, not as department staff. */
export function decideResidentSelfFieldAccess({
  appEnabled = false,
  departmentEnabled = false,
  residentActive = false,
  purpose,
  approvedPurposes = [],
  lawfulBasisApproved = false,
  requiresResidentGrant = true,
  residentGrantActive = false,
  requestedFields = [],
  fieldSets = {},
} = {}) {
  const deny = reason => Object.freeze({ allowed: false, fields: Object.freeze([]), reason })
  if (!appEnabled) return deny('application_inactive')
  if (!departmentEnabled) return deny('department_inactive')
  if (!residentActive) return deny('resident_inactive')
  if (typeof purpose !== 'string' || !asSet(approvedPurposes).has(purpose)) return deny('purpose_not_approved')
  if (!lawfulBasisApproved) return deny('lawful_basis_not_approved')
  if (requiresResidentGrant && !residentGrantActive) return deny('resident_grant_missing')
  const dimensions = ['application', 'purpose']
  if (requiresResidentGrant) dimensions.push('residentGrant')
  const allowedByEveryDimension = dimensions.map(name => asSet(fieldSets[name]))
  const fields = [...asSet(requestedFields)].filter(field => typeof field === 'string' && ALLOWED_RESIDENT_FIELDS.has(field)
    && allowedByEveryDimension.every(allowedFields => allowedFields.has(field))).sort()
  if (!fields.length) return deny('no_common_authorized_fields')
  return Object.freeze({ allowed: true, fields: Object.freeze(fields), reason: 'authorized' })
}

export function projectAuthorizedFields(record, decision) {
  if (!decision?.allowed || !Array.isArray(decision.fields) || !record || typeof record !== 'object' || Array.isArray(record)) return Object.freeze({})
  const projected = Object.create(null)
  for (const field of decision.fields) {
    if (Object.hasOwn(record, field)) projected[field] = record[field]
  }
  return Object.freeze(projected)
}

export const residentFieldScopes = FIELD_SCOPES
