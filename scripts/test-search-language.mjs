import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { isLikelySpanish, keepSupportedLanguages } from '../server/src/services/searchLanguageFilter.js'

test('Spanish search suggestions are rejected', () => {
  // The terms the portal actually returned for the query "seo": Getafe is a
  // town in Spain, so the model answered in Spanish.
  for (const term of ['Optimización SEO para municipios', 'SEO para ayuntamientos', 'Servicios SEO municipales', 'Agencia SEO']) {
    assert.equal(isLikelySpanish(term), true, `${term} must not be offered to residents`)
  }
})

test('English, Cebuano and Filipino suggestions are kept', () => {
  for (const term of [
    'SEO local', 'business permit', 'barangay clearance', 'emergency hotlines',
    'search engine optimization', 'local civil registry', 'tax declaration',
    'mga serbisyo sa barangay', 'unsaon pagkuha ug barangay clearance',
    'paano kumuha ng business permit', 'sertipiko sa pagkatawo',
    'Sangguniang Bayan resolutions', 'Municipality of Getafe', 'Pandanon Island',
  ]) {
    assert.equal(isLikelySpanish(term), false, `${term} is a supported language and must be kept`)
  }
})

test('Cebuano and Filipino keep their Spanish loanwords', () => {
  // Cebuano borrowed heavily from Spanish; rejecting these would silently
  // remove the local-language suggestions the filter exists to protect.
  for (const term of ['permiso sa negosyo', 'serbisyo publiko', 'ahensya sa gobyerno', 'sertipiko', 'eskwelahan', 'opisina sa munisipyo']) {
    assert.equal(isLikelySpanish(term), false, `${term} is Cebuano or Filipino, not Spanish`)
  }
})

test('Spanish-only spelling is enough on its own', () => {
  assert.equal(isLikelySpanish('trámites'), true)
  assert.equal(isLikelySpanish('¿Dónde está la oficina?'), true)
  // "ñ" is ordinary in Filipino and Cebuano, so it must not trigger the filter.
  assert.equal(isLikelySpanish('Parañaque'), false)
  assert.equal(isLikelySpanish('Santo Niño'), false)
})

test('words shared with English do not falsely flag a phrase', () => {
  for (const term of ['local government', 'municipal services', 'general information', 'digital services', 'hospital directory', 'social welfare']) {
    assert.equal(isLikelySpanish(term), false, `${term} is English`)
  }
})

test('the filter removes only unsupported terms from a list', () => {
  const kept = keepSupportedLanguages(['SEO local', 'Optimización SEO para municipios', 'barangay clearance', 'SEO para ayuntamientos'])
  assert.deepEqual(kept, ['SEO local', 'barangay clearance'])
})

test('malformed input never throws', () => {
  assert.deepEqual(keepSupportedLanguages(null), [])
  assert.deepEqual(keepSupportedLanguages(undefined), [])
  assert.deepEqual(keepSupportedLanguages('not an array'), [])
  assert.equal(isLikelySpanish(''), false)
  assert.equal(isLikelySpanish(null), false)
  assert.equal(isLikelySpanish(123), false)
})

test('search expansion asks the model for supported languages only', async () => {
  const source = await readFile(new URL('../server/src/services/aiSmartSearch.js', import.meta.url), 'utf8')
  assert.ok(!/multilingual equivalents/.test(source), 'asking for multilingual output is what produced Spanish suggestions')
  assert.match(source, /ONLY in English, Cebuano \(Bisaya\), or Filipino \(Tagalog\)/)
  // The prompt is guidance, not a guarantee, so the filter must also run.
  assert.match(source, /keepSupportedLanguages\(/)
})
