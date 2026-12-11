import crypto from 'node:crypto'

export const MIN_PASSWORD_LENGTH = 12
export const MAX_PASSWORD_LENGTH = 128

const COMMON_PASSWORDS = new Set([
  'password', 'password1', 'password123', 'password123!', 'password1!',
  'qwerty', 'qwerty123', 'qwerty123!', 'letmein', 'letmein123', 'welcome',
  'welcome1', 'admin', 'admin123', 'administrator', 'iloveyou', 'monkey',
  'dragon', 'abc123', 'changeme', '12345678', '123456789', '1234567890',
  'trustno1', 'football', 'sunshine', 'princess', 'correcthorsebatterystaple',
])

const pwnedRangeEndpoint = 'https://api.pwnedpasswords.com/range/'
const pwnedRequestTimeoutMs = 3500

function normalizedPassword(password) {
  return password.normalize('NFKC').toLocaleLowerCase('en-US')
}

function wellFormedPassword(password) {
  for (const character of password) {
    const codePoint = character.codePointAt(0)
    if (codePoint >= 0xd800 && codePoint <= 0xdfff) return false
  }
  return !/\p{Cc}/u.test(password)
}

export function passwordMeetsPolicy(password, minimumLength = MIN_PASSWORD_LENGTH) {
  if (typeof password !== 'string' || !wellFormedPassword(password)) return false
  const configuredMinimum = Number(minimumLength)
  const minimum = Number.isSafeInteger(configuredMinimum)
    ? Math.max(MIN_PASSWORD_LENGTH, Math.min(MAX_PASSWORD_LENGTH, configuredMinimum))
    : MIN_PASSWORD_LENGTH
  const length = Array.from(password).length
  if (length < minimum || length > MAX_PASSWORD_LENGTH) return false
  if (!/\p{Lu}/u.test(password) || !/\p{Ll}/u.test(password) || !/\p{N}/u.test(password) || !/[\p{P}\p{S}]/u.test(password)) return false
  return !COMMON_PASSWORDS.has(normalizedPassword(password))
}

export async function isCompromisedPassword(password, fetchImpl = globalThis.fetch) {
  if (typeof password !== 'string' || typeof fetchImpl !== 'function') throw new TypeError('Password compromise screening is unavailable.')
  const digest = crypto.createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase()
  const prefix = digest.slice(0, 5)
  const suffix = digest.slice(5)
  const response = await fetchImpl(`${pwnedRangeEndpoint}${prefix}`, {
    method: 'GET',
    headers: { 'Add-Padding': 'true', 'User-Agent': 'BetterGetafe-PasswordSecurity/1.0' },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(pwnedRequestTimeoutMs),
  })
  if (!response?.ok) throw new Error('Password compromise screening failed.')
  const lines = (await response.text()).split(/\r?\n/).filter(Boolean)
  if (!lines.length) throw new Error('Password compromise screening returned an invalid response.')
  let matched = false
  for (const line of lines) {
    const entry = /^([a-f0-9]{35}):(\d+)$/i.exec(line.trim())
    if (!entry) throw new Error('Password compromise screening returned an invalid response.')
    if (entry[1].toUpperCase() === suffix && Number(entry[2]) > 0) matched = true
  }
  return matched
}

export async function validatePasswordForStorage(password, minimumLength = MIN_PASSWORD_LENGTH, fetchImpl) {
  if (!passwordMeetsPolicy(password, minimumLength)) {
    return { ok: false, status: 422, error: `Use a ${MIN_PASSWORD_LENGTH}–${MAX_PASSWORD_LENGTH} character password with uppercase and lowercase letters, a number, and a symbol. Avoid common passwords.` }
  }
  try {
    if (await isCompromisedPassword(password, fetchImpl)) return { ok: false, status: 422, error: 'Choose a password that has not appeared in known data breaches.' }
  } catch {
    return { ok: false, status: 503, error: 'Password safety checks are temporarily unavailable. Please try again.' }
  }
  return { ok: true }
}
