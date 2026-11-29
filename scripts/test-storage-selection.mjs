import assert from 'node:assert/strict';
import test from 'node:test';
import { ConfigService } from '../server/src/config/ConfigService.js';
import { definitions } from '../server/src/config/defaults.js';
import { selectedStorageProvider } from '../server/src/services/storageSelection.js';
const service = env => new ConfigService({ provider: {}, secrets: { open: async (_key, value) => value }, env });

test('Azure is the default cloud provider and local storage remains selectable', async () => {
  assert.deepEqual(definitions['storage.provider'].options, ['azure', 'local']);
  assert.equal((await service({}).resolve({})).values['storage.provider'], 'azure');
  assert.equal((await service({}).resolve({ 'storage.provider': 'local' })).values['storage.provider'], 'local');
  assert.equal((await service({ CMS_MEDIA_PROVIDER: 'azure' }).resolve({ 'storage.provider': 'local' })).values['storage.provider'], 'azure');
});

test('retired provider selections cannot reactivate the removed integration', async () => {
  assert.equal(selectedStorageProvider('backblaze'), 'azure');
  const snapshot = await service({ CMS_MEDIA_PROVIDER: 'backblaze' }).resolve({ 'storage.provider': 'backblaze', 'storage.configuredProvider': 'backblaze' });
  assert.equal(snapshot.values['storage.provider'], 'azure');
  assert.equal(snapshot.values['storage.configuredProvider'], 'azure');
  for (const key of ['bucket', 'endpoint', 'region', 'keyId', 'applicationKey', 'visibility', 'publicBaseUrl']) assert.equal(definitions['storage.' + key], undefined);
});
