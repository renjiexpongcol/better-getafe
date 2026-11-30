import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

const values = { 'storage.signedUrlMinutes': 15 };
let databaseBuilds = 0;
mock.module('../server/src/services/database.js', { namedExports: {
  buildDatabase: async () => { databaseBuilds++; return {}; }, activateDatabase: () => {}, discardDatabase: async () => {},
} });
mock.module('../server/src/services/email.js', { namedExports: { buildEmail: async () => null, activateEmail: () => {} } });
mock.module('../server/src/config/index.js', { namedExports: { config: { values, get: key => values[key] } } });
mock.module('../server/src/services/azureStorageTest.js', { namedExports: { azureCredential: () => ({}), testAzureStorage: async () => { throw Error('startup must not write test blobs'); } } });
let propertiesCalls = 0, azureFailure, azurePublic = false;
const operations = [];
let folderUploadError, folderUploadOptions, folderBlobs = [];
const container = {
  url: 'https://lgumedia.blob.core.windows.net/portal-media',
  async getProperties() { propertiesCalls++; if (azureFailure) throw azureFailure; return azurePublic ? { blobPublicAccess: 'blob' } : {}; },
  getBlockBlobClient(key) { return {
    async uploadData(bytes, options) {
      if (key.endsWith('/.folder')) {
        folderUploadOptions = options;
        if (folderUploadError) throw folderUploadError;
      }
      operations.push(['upload', key, bytes.toString()]);
    },
    async downloadToBuffer() { operations.push(['download', key]); return Buffer.from('fixture'); },
    async generateSasUrl(options) { operations.push(['url', key, options]); return 'https://fixture.invalid/signed'; },
    async getProperties() { return { contentLength: 7 }; },
  }; },
  listBlobsByHierarchy() { return { byPage: () => ({ next: async () => ({ value: { segment: { blobPrefixes: [{ name: 'news/' }], blobItems: folderBlobs } } }) }) }; },
};
mock.module('@azure/storage-blob', { namedExports: {
  BlobServiceClient: class { getContainerClient() { return container; } },
  BlobSASPermissions: { parse: value => value },
} });
const storage = await import('../server/src/services/storage.js');
const { prepareRuntime, systemStatus } = await import('../server/src/services/runtimeConfiguration.js');
const azureValues = { 'storage.provider': 'azure', 'storage.azureAccount': 'lgumedia', 'storage.azureContainer': 'portal-media', 'storage.azureAuthentication': 'connection-string' };
test('Azure activation verifies the container and all operations use that container without a legacy provider fallback', async () => {
  assert.equal(storage.storageHealth().status, 'degraded');
  const resource = await storage.buildStorage(azureValues, { startupCheck: true });
  assert.equal(propertiesCalls, 1);
  storage.activateStorage(resource);
  assert.deepEqual(storage.storageHealth(), { provider: 'azure', status: 'healthy' });
  await storage.uploadObject('news/test.png', Buffer.from('fixture'), 'image/png');
  assert.equal((await storage.readObject('news/test.png')).toString(), 'fixture');
  await storage.createDownloadUrl('news/test.png', 'portal-media', 'azure');
  assert.deepEqual((await storage.listAzureMediaFolder('')).folders, ['news']);
  assert.equal((await storage.getObjectMetadata('news/test.png')).ContentLength, 7);
  assert.deepEqual(operations.map(item => item[0]), ['upload', 'download', 'url']);
  await assert.rejects(storage.createDownloadUrl('news/test.png', 'old-bucket', 'backblaze'), error => error.status === 503);
  const upload = await storage.createUploadUrl('news/new.png', 'image/png', 7);
  assert.equal(upload, 'https://fixture.invalid/signed');
  const options = operations.at(-1)[2];
  assert.equal(options.permissions, 'c');
  assert.equal(options.protocol, 'https');
  assert.ok(options.expiresOn.getTime() - Date.now() <= 900000);
});
test('Azure empty folders use a hidden marker without overwriting existing blobs', async () => {
  await storage.createAzureMediaFolder('news/Events');
  assert.deepEqual(operations.at(-1), ['upload', 'news/Events/.folder', '']);
  assert.deepEqual(folderUploadOptions.conditions, { ifNoneMatch: '*' });
  assert.equal(folderUploadOptions.blobHTTPHeaders.blobContentType, 'application/x-directory');
  folderBlobs = [{ name: 'news/Events/.folder' }, { name: 'news/Events/photo.jpg' }];
  try {
    assert.deepEqual((await storage.listAzureMediaFolder('news/Events/')).files, [{ name: 'news/Events/photo.jpg' }]);
    folderUploadError = Object.assign(Error('exists'), { code: 'BlobAlreadyExists' });
    await storage.createAzureMediaFolder('news/Events');
    folderUploadError = Object.assign(Error('denied'), { code: 'AuthorizationFailure' });
    await assert.rejects(storage.createAzureMediaFolder('news/Events'), /denied/);
  } finally { folderUploadError = undefined; folderBlobs = []; }
});

test('storage health checks are cached, coalesced and report Azure unavailable without switching providers', async () => {
  const before = propertiesCalls;
  await storage.refreshStorageHealth();
  assert.equal(propertiesCalls, before);
  azureFailure = Object.assign(Error('private'), { statusCode: 403 });
  await Promise.all([storage.refreshStorageHealth(Date.now() + 61000), storage.refreshStorageHealth(Date.now() + 61000)]);
  assert.equal(propertiesCalls, before + 1);
  assert.deepEqual(storage.storageHealth(), { status: 'degraded', provider: 'azure' });
  await assert.rejects(storage.buildStorage(azureValues, { startupCheck: true }));
  azureFailure = undefined;
  await storage.refreshStorageHealth(Date.now() + 122000);
  assert.equal(storage.storageHealth().status, 'healthy');
});

test('retired cloud providers are rejected and Azure private uploads fail closed on a public container', async () => {
  const before = propertiesCalls;
  await assert.rejects(storage.buildStorage({ 'storage.provider': 'backblaze' }), /Unsupported storage provider/);
  assert.equal(propertiesCalls, before);
  azurePublic = true;
  try {
    await assert.rejects(storage.ensureCitizenStoragePrivate(), /Private document storage is unavailable/);
    await assert.rejects(storage.buildStorage(azureValues, { startupCheck: true }), /container must be private/);
  } finally { azurePublic = false; }
});
test('runtime preserves the selected Azure provider during failure and recovery while reusing database resources', async (t) => {
  azureFailure = Object.assign(Error('private'), { statusCode: 403 });
  const previous = { ...azureValues, 'storage.provider': 'local' };
  (await prepareRuntime(azureValues, previous, { initializing: true })).activate();
  assert.equal(databaseBuilds, 2);
  assert.equal(systemStatus.storage.provider, 'azure');
  assert.equal(systemStatus.storage.status, 'degraded');
  assert.equal(storage.storageLocation().provider, 'azure');
  await assert.rejects(storage.createUploadUrl('news/test.png', 'image/png', 7), error => error.status === 503);
  azureFailure = undefined;
  (await prepareRuntime(azureValues, azureValues)).activate();
  assert.equal(storage.storageHealth().status,'degraded','Automatic retries must respect the recovery cooldown.');
  const now=Date.now();t.mock.method(Date,'now',()=>now+61001);
  (await prepareRuntime(azureValues, azureValues)).activate();
  assert.equal(databaseBuilds, 2);
  assert.deepEqual(storage.storageHealth(), { provider: 'azure', status: 'healthy' });
});
