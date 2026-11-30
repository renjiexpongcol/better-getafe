import test from 'node:test'
import assert from 'node:assert/strict'
import { isMediaUploadPath, newMediaFolderKey } from '../server/src/services/mediaUploadPath.js'

const uuid = '3fb2c0f4-b937-4a02-8f52-d7ed9a37f417'

test('new folders remain within the media root and accept a single trimmed name', () => {
  assert.equal(newMediaFolderKey('media/2026', ' Events ', 'media'), 'media/2026/Events')
  assert.equal(newMediaFolderKey('public/news', 'Barangay photos', 'public/news'), 'public/news/Barangay photos')
  for (const name of ['', '  ', '.', '..', '.folder', 'events.', '../private', 'a/b', 'a\\b', 'a\u0000b', 'a'.repeat(101), null, {}]) {
    assert.equal(newMediaFolderKey('media', name, 'media'), null)
  }
  for (const parent of ['private', 'media-other', 'media/../private', 'media//events', null]) {
    assert.equal(newMediaFolderKey(parent, 'Events', 'media'), null)
  }
  assert.equal(newMediaFolderKey('media/' + 'a'.repeat(970), 'Events', 'media'), null)
})

test('media upload proxy accepts the configured storage prefix', () => {
  assert.equal(isMediaUploadPath(`media/2026/09/${uuid}.jpg`, 'media'), true)
  assert.equal(isMediaUploadPath(`public/news/2026/09/${uuid}.webp`, 'public/news'), true)
})

test('media upload proxy rejects mismatched prefixes and malformed keys', () => {
  assert.equal(isMediaUploadPath(`media/2026/09/${uuid}.jpg`, 'public/news'), false)
  assert.equal(isMediaUploadPath(`public/news/2026/13/${uuid}.jpg`, 'public/news'), false)
  assert.equal(isMediaUploadPath(`public/news/2026/09/not-a-uuid.jpg`, 'public/news'), false)
})
