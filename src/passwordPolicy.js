const COMMON_PASSWORDS = new Set([
  'password', 'password1', 'password123', 'password123!', 'password1!',
  'qwerty', 'qwerty123', 'qwerty123!', 'letmein', 'letmein123', 'welcome',
  'welcome1', 'admin', 'admin123', 'administrator', 'iloveyou', 'monkey',
  'dragon', 'abc123', 'changeme', '12345678', '123456789', '1234567890',
  'trustno1', 'football', 'sunshine', 'princess', 'correcthorsebatterystaple',
])

export function getPasswordPolicyChecks(password, minimumLength = 12) {
  const value = typeof password === 'string' ? password : ''
  const length = Array.from(value).length
  const configuredMinimum = Number(minimumLength)
  const minimum = Number.isSafeInteger(configuredMinimum) ? Math.max(12, Math.min(128, configuredMinimum)) : 12
  const validText = !/\p{Cc}/u.test(value) && ![...value].some(character => {
    const point = character.codePointAt(0)
    return point >= 0xd800 && point <= 0xdfff
  })
  const normalized = validText ? value.normalize('NFKC').toLocaleLowerCase('en-US') : ''
  const upperLower = /\p{Lu}/u.test(value) && /\p{Ll}/u.test(value)
  const number = /\p{N}/u.test(value)
  return {
    length: length >= minimum,
    upperLower,
    number,
    mixed: upperLower && number,
    symbol: /[\p{P}\p{S}]/u.test(value),
    common: validText && length > 0 && !COMMON_PASSWORDS.has(normalized),
    size: validText && length <= 128,
  }
}

export function passwordPassesPolicy(password, minimumLength = 12) {
  return Object.values(getPasswordPolicyChecks(password, minimumLength)).every(Boolean)
}
