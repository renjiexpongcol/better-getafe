import test from 'node:test'
import assert from 'node:assert/strict'
import { GETAFE_BARANGAY_DIRECTORY } from '../server/src/data/getafeBarangayDirectory.js'
import { getAdminBarangays, patchBarangay, saveBarangayBoundaryDrafts } from '../server/src/repositories/barangaysRepository.js'
import { toPublicBarangays } from '../server/src/services/publicApiDtos.js'

function memoryPool(seed) {
  const state = { content: structuredClone(seed), commits: 0, rollbacks: 0 }
  const connection = {
    async beginTransaction() {},
    async commit() { state.commits += 1 },
    async rollback() { state.rollbacks += 1 },
    release() {},
    async execute(sql, parameters = []) {
      if (/SELECT .*"content" FROM "site_pages"/i.test(sql)) return [state.content ? [{ content: state.content }] : [], []]
      if (/INSERT INTO "site_pages"/i.test(sql)) { state.content = JSON.parse(parameters[1]); return [[], []] }
      return [[], []]
    },
  }
  return { state, poolFactory: async () => ({ getConnection: async () => connection, execute: connection.execute.bind(connection) }) }
}

const polygon = { type: 'Polygon', coordinates: [[[0,0],[1,0],[1,1],[0,0]]] }

test('barangay edits update one record, preserve unrelated records, and reject stale versions', async () => {
  const [first, second] = GETAFE_BARANGAY_DIRECTORY
  const memory = memoryPool([
    { ...first, captain: 'Original captain', description: 'Keep this' },
    { ...second, captain: 'Unchanged captain', description: 'Unchanged' },
  ])
  const snapshot = await getAdminBarangays(memory.poolFactory)
  const target = snapshot.find(item => String(item.id) === String(first.id))
  const updated = await patchBarangay(first.id, { captain: 'Updated captain' }, target._version, memory.poolFactory)
  assert.equal(updated.captain, 'Updated captain')
  const savedSecond = memory.state.content.find(item => String(item.id) === String(second.id))
  assert.equal(savedSecond.captain, 'Unchanged captain')
  await assert.rejects(() => patchBarangay(first.id, { description: 'stale overwrite' }, target._version, memory.poolFactory), error => error.status === 409)
  assert.equal(memory.state.rollbacks, 1)
})

test('GeoJSON import persists a draft without replacing the published boundary or metadata', async () => {
  const [first] = GETAFE_BARANGAY_DIRECTORY
  const published = { type: 'Polygon', coordinates: [[[2,2],[3,2],[3,3],[2,2]]] }
  const memory = memoryPool([{ ...first, captain: 'Keep the captain', description: 'Keep the description', researchData: { geographic: { boundaryGeoJson: published, status: 'verified', source: 'Existing survey' } } }])
  const snapshot = await getAdminBarangays(memory.poolFactory)
  const target = snapshot.find(item => String(item.id) === String(first.id))
  const records = await saveBarangayBoundaryDrafts([{ id: String(first.id), geometry: polygon, source: 'Import file', sourceAttributes: { name: first.name }, importedAt: new Date().toISOString() }], { [first.id]: target._version }, memory.poolFactory)
  const saved = records.find(item => String(item.id) === String(first.id))
  assert.deepEqual(saved.researchData.geographic.boundaryGeoJson, published)
  assert.deepEqual(saved.researchData.geographic.draftBoundaryGeoJson, polygon)
  assert.equal(saved.researchData.geographic.status, 'verified')
  assert.equal('draftBoundaryGeoJson' in toPublicBarangays([saved])[0].researchData.geographic, false)
  assert.deepEqual(toPublicBarangays([saved])[0].researchData.geographic.boundaryGeoJson, published)
  assert.equal(saved.captain, 'Keep the captain')
  assert.equal(saved.description, 'Keep the description')
})

test('publishing a replacement boundary keeps the prior published version recoverable', async () => {
  const [first] = GETAFE_BARANGAY_DIRECTORY
  const oldBoundary = { type: 'Polygon', coordinates: [[[2,2],[3,2],[3,3],[2,2]]] }
  const replacement = { type: 'Polygon', coordinates: [[[0,0],[1,0],[1,1],[0,0]]] }
  const memory = memoryPool([{ ...first, researchData: { geographic: { boundaryGeoJson: oldBoundary, draftBoundaryGeoJson: replacement, status: 'verified', source: 'Old map', draftBoundarySource: 'New map' } } }])
  const target = (await getAdminBarangays(memory.poolFactory)).find(item => String(item.id) === String(first.id))
  const updatedResearchData = structuredClone(target.researchData)
  updatedResearchData.geographic.boundaryGeoJson = updatedResearchData.geographic.draftBoundaryGeoJson
  updatedResearchData.geographic.source = updatedResearchData.geographic.draftBoundarySource
  updatedResearchData.geographic.status = 'verified'
  delete updatedResearchData.geographic.draftBoundaryGeoJson
  delete updatedResearchData.geographic.draftBoundarySource
  const saved = await patchBarangay(first.id, { researchData: updatedResearchData }, target._version, memory.poolFactory)
  assert.deepEqual(saved.researchData.geographic.boundaryGeoJson, replacement)
  assert.deepEqual(saved.researchData.geographic.boundaryHistory[0].geometry, oldBoundary)
})
