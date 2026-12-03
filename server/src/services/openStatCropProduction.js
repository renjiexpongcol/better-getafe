const OPENSTAT_URL = 'https://openstat.psa.gov.ph:443/PXWeb/api/v1/en/DB/2E/CS/0012E4EVCP0.px'
const OPENSTAT_QUERY = Object.freeze({
  query: [
    { code: 'Ecosystem/Croptype', selection: { filter: 'item', values: ['2', '5'] } },
    { code: 'Geolocation', selection: { filter: 'item', values: ['60'] } },
    { code: 'Year', selection: { filter: 'item', values: ['37', '38'] } },
    { code: 'Period', selection: { filter: 'item', values: ['6'] } },
  ],
  response: { format: 'json-stat' },
})

function labelsFor(dataset, id) {
  const categories = dataset?.dimension?.[id]?.category
  const index = categories?.index
  const labels = categories?.label
  if (!index || typeof index !== 'object' || !labels || typeof labels !== 'object') return []
  return Object.entries(index).sort((a, b) => a[1] - b[1]).map(([code]) => String(labels[code] || code))
}

export async function fetchCropProduction() {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 10000)
  try {
    const response = await fetch(OPENSTAT_URL, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'text/plain' },
      body: JSON.stringify(OPENSTAT_QUERY),
      redirect: 'error',
      signal: controller.signal,
    })
    const declaredLength = Number(response.headers.get('content-length'))
    if (!response.ok || (Number.isFinite(declaredLength) && declaredLength > 2_000_000)) {
      throw Object.assign(new Error('Statistics provider request failed.'), { code: 'UPSTREAM_ERROR' })
    }
    const text = await response.text()
    if (text.length > 2_000_000) throw Object.assign(new Error('Statistics provider response is too large.'), { code: 'UPSTREAM_ERROR' })
    let body
    try { body = JSON.parse(text) } catch { throw Object.assign(new Error('Statistics provider returned invalid data.'), { code: 'UPSTREAM_ERROR' }) }

    const dataset = body?.dataset
    const ids = dataset?.dimension?.id
    const sizes = dataset?.dimension?.size
    const values = dataset?.value
    if (!Array.isArray(ids) || !Array.isArray(sizes) || ids.length !== 4 || sizes.length !== 4 ||
      !Array.isArray(values) || values.length > 20000 || sizes.some(size => !Number.isSafeInteger(size) || size < 1)) {
      throw Object.assign(new Error('Statistics provider returned an unexpected dataset.'), { code: 'UPSTREAM_ERROR' })
    }
    const crops = labelsFor(dataset, ids[0])
    const years = labelsFor(dataset, ids[2])
    if (!crops.length || !years.length || sizes.reduce((total, size) => total * size, 1) !== values.length) {
      throw Object.assign(new Error('Statistics provider returned an incomplete dataset.'), { code: 'UPSTREAM_ERROR' })
    }

    const rows = values.flatMap((value, flatIndex) => {
      if (value === null || value === undefined || value === '..' || value === '') return []
      const number = Number(value)
      if (!Number.isFinite(number) || number < 0) return []
      let remainder = flatIndex
      const coordinates = Array(sizes.length)
      for (let i = sizes.length - 1; i >= 0; i -= 1) {
        coordinates[i] = remainder % sizes[i]
        remainder = Math.floor(remainder / sizes[i])
      }
      const crop = crops[coordinates[0]]
      const year = years[coordinates[2]]
      if (!['Palay', 'Corn'].includes(crop) || !/^20\d{2}$/.test(year)) return []
      return [{ crop, year, value: number }]
    })
    return { rows, source: 'PSA OpenSTAT', updated: typeof dataset.updated === 'string' ? dataset.updated.slice(0, 40) : null }
  } catch (error) {
    if (error?.name === 'AbortError') throw Object.assign(new Error('Statistics provider timed out.'), { code: 'UPSTREAM_TIMEOUT' })
    if (error?.code) throw error
    throw Object.assign(new Error('Statistics provider is unavailable.'), { code: 'UPSTREAM_ERROR' })
  } finally {
    clearTimeout(timeout)
  }
}
