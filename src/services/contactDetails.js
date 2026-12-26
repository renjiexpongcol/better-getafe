// Contact details shown on more than one page. Published settings win over these.
export const OFFICE_ADDRESS = 'Municipal Hall, Poblacion, Getafe, Bohol'
export const SUPPORT_EMAIL = 'support@better-getafe.raiseaticket.com'
export const SUPPORT_TICKET_URL = 'https://better-getafe.raiseaticket.com/support/#/newticket'

const EXTENSION = /\s*\b(?:extension|ext|local|loc)\b\.?\s*\d+/i

// Staff may type several numbers, or a local number, in one settings field.
// Each number gets its own link that dials only that number.
export function phoneNumbers(value) {
  const numbers = []
  for (const part of String(value || '').split(/\s*(?:[\n;,/|]|\bor\b)\s*/i)) {
    const label = part.trim()
    const digits = label.replace(EXTENSION, '').replace(/\D/g, '')
    if (!label) continue
    // "502-9088/89" is one number followed by its alternative ending.
    if (digits.length < 7 && digits.length !== 3 && numbers.length) { numbers.at(-1).label += ` / ${label}`; continue }
    numbers.push({ label, href: digits ? `tel:${/^\s*\+/.test(label) ? '+' : ''}${digits}` : null })
  }
  return numbers
}
