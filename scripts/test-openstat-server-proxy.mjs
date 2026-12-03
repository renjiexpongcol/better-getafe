import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { fetchCropProduction } from '../server/src/services/openStatCropProduction.js'

test('crop production uses the fixed PSA URL and returns normalized public rows only', async () => {
  let request
  mock.method(globalThis, 'fetch', async (url, options) => {
    request = { url: String(url), options }
    const dimension = (labels, codes = labels.map((_, index) => String(index))) => ({
      category: { index: Object.fromEntries(codes.map((code, index) => [code, index])), label: Object.fromEntries(codes.map((code, index) => [code, labels[index]])) },
    })
    const dataset = {
      dimension: {
        id: ['crop', 'location', 'year', 'period'], size: [2, 1, 2, 1],
        crop: dimension(['Palay', 'Corn'], ['2', '5']), location: dimension(['Bohol'], ['60']),
        year: dimension(['2024', '2025'], ['37', '38']), period: dimension(['Annual'], ['6']),
      },
      value: [100, 200, 110, 210], updated: '2025-01-01',
    }
    return new Response(JSON.stringify({ dataset }), { headers: { 'Content-Type': 'application/json' } })
  })

  const result = await fetchCropProduction()
  assert.equal(request.url, 'https://openstat.psa.gov.ph:443/PXWeb/api/v1/en/DB/2E/CS/0012E4EVCP0.px')
  assert.equal(request.options.method, 'POST')
  assert.equal(request.options.redirect, 'error')
  assert.deepEqual(result.rows, [
    { crop: 'Palay', year: '2024', value: 100 },
    { crop: 'Palay', year: '2025', value: 200 },
    { crop: 'Corn', year: '2024', value: 110 },
    { crop: 'Corn', year: '2025', value: 210 },
  ])
  assert.equal(result.source, 'PSA OpenSTAT')
  assert.equal(JSON.stringify(result).includes('openstat.psa.gov.ph'), false)
})
