// The portal serves Getafe, Bohol, where residents read English, Cebuano
// (Bisaya) and Filipino. "Getafe" is also a town in Spain, so a model asked
// for multilingual search expansions readily answers in Spanish. A prompt
// alone cannot guarantee that, so suggested terms are filtered here too.

// Function words that appear in Spanish but not in English, Cebuano or
// Filipino. Cebuano shares Spanish loanwords ("serbisyo", "permiso"), so the
// test is grammar, not vocabulary: these connectives carry the sentence.
const SPANISH_MARKERS = new Set([
  'para', 'por', 'con', 'sin', 'del', 'las', 'los', 'una', 'unos', 'unas',
  'desde', 'hasta', 'sobre', 'entre', 'como', 'donde', 'cuando', 'que',
  'nuestro', 'nuestra', 'nuestros', 'nuestras', 'su', 'sus', 'este', 'esta',
  'estos', 'estas', 'ese', 'esa', 'muy', 'mas', 'más', 'pero', 'porque',
  'ayuntamiento', 'ayuntamientos', 'municipios', 'municipio', 'ciudad',
  'gobierno', 'servicios', 'oficina', 'oficinas', 'tramites', 'trámites',
  'solicitud', 'vecinos', 'empadronamiento', 'optimización', 'optimizacion',
  'búsqueda', 'busqueda', 'página', 'pagina', 'sitio',
  // Spanish spellings that differ from the Cebuano/Filipino loanword, so they
  // indicate Spanish rather than local usage ("ahensya", "serbisyo").
  'agencia', 'agencias', 'empresa', 'empresas', 'consulta', 'consultas',
  'posicionamiento', 'publicidad', 'mejorar', 'buscadores', 'resultados',
  'precios', 'presupuesto', 'gratis', 'mejores', 'guía', 'guia',
])

// Words spelled the same in Spanish and in English or Cebuano. Seeing one is
// not evidence of Spanish, so they never trigger the filter on their own.
const AMBIGUOUS = new Set(['no', 'a', 'de', 'en', 'el', 'la', 'y', 'o', 'si', 'se', 'es', 'un', 'al', 'local', 'general', 'social', 'total', 'digital', 'municipal', 'natural', 'legal', 'personal', 'central', 'capital', 'animal', 'formal', 'federal', 'hospital', 'normal', 'oficial', 'editorial', 'material'])

// Characters Spanish uses that English, Cebuano and Filipino do not. "ñ" is
// excluded: it is ordinary in Filipino and Cebuano words and place names.
const SPANISH_DIACRITICS = /[áéíóúü¿¡]/i

const words = term => String(term).toLowerCase().normalize('NFC').split(/[^\p{L}\p{N}]+/u).filter(Boolean)

// A term is rejected when it carries Spanish-only spelling, or when Spanish
// function words make up a meaningful share of a multi-word phrase.
export function isLikelySpanish(term) {
  const text = String(term || '')
  if (!text.trim()) return false
  if (SPANISH_DIACRITICS.test(text)) return true
  const tokens = words(text)
  if (!tokens.length) return false
  const markers = tokens.filter(word => SPANISH_MARKERS.has(word) && !AMBIGUOUS.has(word))
  if (!markers.length) return false
  // One marker is enough in a short phrase; longer phrases need the markers to
  // carry real weight, so an English phrase quoting one Spanish word survives.
  return tokens.length <= 4 ? true : markers.length / tokens.length >= 0.25
}

// Keeps only terms a Getafe resident would plausibly search in English,
// Cebuano or Filipino.
export function keepSupportedLanguages(terms) {
  return (Array.isArray(terms) ? terms : []).filter(term => !isLikelySpanish(term))
}
