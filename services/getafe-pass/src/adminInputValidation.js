const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const codePattern = /^[a-z][a-z0-9-]{2,63}$/
const clientIdPattern = /^[A-Za-z0-9._:-]{1,200}$/
const cleanText = (value, max) => typeof value === 'string' && value.trim().length > 0
  && value.trim().length <= max && !/[\u0000-\u001f\u007f]/.test(value)

function validRedirectUri(value, local) {
  if (typeof value !== 'string' || value.length > 2048 || /\*|%2a/i.test(value)) return false
  try {
    const url = new URL(value)
    if (url.username || url.password || url.hash) return false
    if (url.protocol === 'https:') return true
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    return local && loopback && url.protocol === 'http:'
  } catch {
    return false
  }
}

function validateUriList(value, { required, local }) {
  if (!Array.isArray(value) || value.length > 20 || (required && value.length === 0)) return null
  if (value.some(uri => !validRedirectUri(uri, local)) || new Set(value).size !== value.length) return null
  return value
}

export function validateDepartmentInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).some(key => !['code', 'name'].includes(key))
    || typeof body.code !== 'string' || !codePattern.test(body.code)
    || !cleanText(body.name, 180)) return null
  return Object.freeze({ code: body.code, name: body.name.trim() })
}

export function validateApplicationInput(body, { local }) {
  const allowed = new Set(['clientId', 'name', 'description', 'departmentId', 'redirectUris', 'logoutUris'])
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !allowed.has(key))) return null
  if (typeof body.clientId !== 'string' || !clientIdPattern.test(body.clientId)
    || !cleanText(body.name, 180) || typeof body.departmentId !== 'string' || !uuidPattern.test(body.departmentId)) return null
  const description = body.description === undefined ? '' : body.description
  if (typeof description !== 'string' || description.length > 1000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(description)) return null
  const redirectUris = validateUriList(body.redirectUris, { required: true, local })
  const logoutUris = validateUriList(body.logoutUris ?? [], { required: false, local })
  if (!redirectUris || !logoutUris) return null
  return Object.freeze({
    clientId: body.clientId,
    name: body.name.trim(),
    description,
    departmentId: body.departmentId,
    redirectUris: Object.freeze([...redirectUris]),
    logoutUris: Object.freeze([...logoutUris]),
  })
}
