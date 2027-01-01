import { logger } from './logger.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config/index.js';
import { BlobServiceClient, BlobSASPermissions } from '@azure/storage-blob';
import { azureCredential, testAzureStorage } from './azureStorageTest.js';
import { validateMediaUpload, newsInlineMediaLimit, MEDIA_SIGNATURE_BYTES } from './supportedMedia.js';

const maxDirectUploadSeconds = 900;
let activeStorage = { provider: null, client: null, bucket: null, root: null };
const errorCode = error => error?.code || error?.name || 'UnknownError';

function validObjectKey(key) {
  return typeof key === 'string' && key.length > 0 && key.length <= 1024 && !key.startsWith('/') && !key.includes('\\') && !/[\0-\x1f\x7f]/.test(key) && !key.split('/').some(part => !part || part === '.' || part === '..');
}

function localPath(key, root = activeStorage.root) {
  if (!validObjectKey(key)) throw new Error('Invalid storage object key.');
  const resolvedRoot = path.resolve(root);
  const target = path.resolve(resolvedRoot, key);
  if (!target.startsWith(`${resolvedRoot}${path.sep}`)) throw new Error('Invalid storage object key.');
  return target;
}

function localSettings(values) {
  return values['storage.localPath'] || 'data/uploads';
}

async function buildLocalStorage(values) {
  const root = path.resolve(localSettings(values));
  await fs.mkdir(root, { recursive: true });
  return { provider: 'local', root };
}

export async function buildStorage(values, { startupCheck = false } = {}) {
  const provider = values['storage.provider'];
  if (provider === 'local') {
    if (process.env.VERCEL === '1') throw new Error('Persistent local storage is unavailable in Vercel Functions.');
    return buildLocalStorage(values);
  }
  if (provider === 'azure') {
    if(process.env.VERCEL_ENV==='preview'&&values['storage.azureAccount']==='lgumedia'&&values['storage.azureContainer']==='portal-media')throw new Error('Preview must use a separate Azure container.');
    const freshInstallation=Boolean(process.env.DATABASE_INSTANCE_ID&&process.env.AZURE_STORAGE_INSTALLATION_ID===process.env.DATABASE_INSTANCE_ID);
    if (values['storage.azureAuthentication'] !== 'connection-string') throw new Error('Azure runtime storage requires Connection string authentication.');
    const account = values['storage.azureAccount'];
    if (!/^[a-z0-9]{3,24}$/.test(account || '')) throw new Error('Set a valid Azure storage account.');
    const credential = azureCredential(values, account);
    if (!credential) throw new Error('Use an HTTPS Azure account-key connection string for the configured account.');
    const service = new BlobServiceClient(`https://${account}.blob.core.windows.net`, credential, { retryOptions: { maxTries: 2, tryTimeoutInMs: 8000 } });
    const bucket = values['storage.azureContainer'];
    const client = service.getContainerClient(bucket);
    if(freshInstallation) {
      const properties=await client.getProperties({abortSignal:AbortSignal.timeout(8000)});
      if(properties.blobPublicAccess||properties.metadata?.getafeinstallation!==process.env.DATABASE_INSTANCE_ID)throw new Error('Fresh Azure storage must be private and owned by this database installation.');
    }
    if (startupCheck) {
      const properties = await client.getProperties({ abortSignal: AbortSignal.timeout(8000) });
      if (properties.blobPublicAccess) throw new Error('The Azure media container must be private.');
    } else {
      const check = await testAzureStorage(values);
      if (!check.ok) throw new Error(`Storage test failed. ${check.error || 'Azure must pass the write, read, and delete checks before activation.'}`);
    }
    return { provider, client, bucket, service };
  }
  throw new Error(`Unsupported storage provider: ${provider || '(empty)'}.`);
}

export function activateStorage(resource) {
  const previous = activeStorage;
  activeStorage = resource || { provider: null, client: null, bucket: null, root: null };
  if (previous.client && previous.client !== activeStorage.client) previous.client.destroy?.();
  activeStorage.checkedAt = Date.now();
}
export function storageIsLocal() { return activeStorage.provider === 'local'; }

function storageUnavailable() { return Object.assign(new Error('Media storage is temporarily unavailable.'), { code: 'STORAGE_UNAVAILABLE', status: 503 }); }
export function localObjectExists(objectKey) { return fs.stat(localPath(objectKey)).then(stat => stat.isFile()).catch(error => { if (error.code === 'ENOENT') return false; throw error; }); }
export function storageProvider() { return activeStorage.provider === 'degraded' ? activeStorage.configuredProvider : activeStorage.provider; }
export function storageLocation() { return { provider: storageProvider(), bucket: activeStorage.bucket }; }
export function storageHealth() {
  const provider = activeStorage.provider === 'degraded' ? activeStorage.configuredProvider : activeStorage.provider;
  return { status: activeStorage.provider && activeStorage.provider !== 'degraded' && !activeStorage.degraded ? 'healthy' : 'degraded', provider: provider || 'unknown' };
}
let healthCheck;
export function refreshStorageHealth(now = Date.now()) {
  if (healthCheck) return healthCheck;
  const resource = activeStorage;
  if (!resource.provider || resource.provider === 'degraded' || now - resource.checkedAt < 60000) return;
  healthCheck = (async () => {
    try {
      if (resource.provider === 'azure') {
        const properties = await resource.client.getProperties({ abortSignal: AbortSignal.timeout(8000) });
        if (properties.blobPublicAccess) throw new Error('Azure container must remain private.');

      } else if (resource.provider === 'local') await fs.access(resource.root);
      resource.degraded = false;
      resource.failureReason = undefined;
    } catch (error) {
      resource.degraded = true;
      resource.failureReason = `Storage check failed (${errorCode(error)})`;
    } finally { resource.checkedAt = now; }
  })().finally(() => { healthCheck = undefined; });
  return healthCheck;
}
export async function initializeStorage() {
  const resource = await buildStorage(config.values, { startupCheck: true });
  activateStorage(resource);
  if (resource?.service) ensureUploadCors(resource.service).catch(error => console.warn(JSON.stringify({ event: 'storage_cors_check_failed', code: error?.code || error?.statusCode || 'unknown' })));
  return resource;
}

// Browsers upload media straight to Azure with a create-only SAS link, which
// needs a Blob service CORS rule for the portal's own origins. Existing rules
// are kept; a rule is added only when an origin is missing.
const UPLOAD_CORS = { allowedMethods: 'PUT,OPTIONS', allowedHeaders: 'content-type,x-ms-blob-type,x-ms-blob-content-type,x-ms-version,x-ms-client-request-id', exposedHeaders: 'etag,x-ms-request-id', maxAgeInSeconds: 3600 };
export function portalOrigins(env = process.env) {
  const origins = new Set();
  for (const value of [env.APP_URL, env.PUBLIC_SITE_URL, env.CORS_ORIGIN, env.VERCEL_PROJECT_PRODUCTION_URL && `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`]) {
    for (const item of String(value || '').split(',')) {
      try {
        const url = new URL(item.trim());
        if (url.protocol !== 'https:') continue;
        origins.add(url.origin);
        // Cover both the apex and www host of the public site.
        const host = url.hostname.startsWith('www.') ? url.hostname.slice(4) : `www.${url.hostname}`;
        if (host.split('.').length >= 2 && !url.hostname.endsWith('.vercel.app')) origins.add(`https://${host}`);
      } catch { /* not a URL */ }
    }
  }
  return [...origins].sort();
}
let corsChecked = null;
export async function ensureUploadCors(service, origins = portalOrigins()) {
  if (!origins.length) return { changed: false, origins };
  const key = origins.join(',');
  if (corsChecked === key) return { changed: false, origins };
  const properties = await service.getProperties({ abortSignal: AbortSignal.timeout(8000) });
  const rules = properties.cors || [];
  const covered = origin => rules.some(rule => /\bPUT\b/i.test(rule.allowedMethods) && rule.allowedOrigins.split(',').map(value => value.trim()).some(value => value === '*' || value === origin) && /x-ms-blob-type|\*/i.test(rule.allowedHeaders));
  const missing = origins.filter(origin => !covered(origin));
  if (missing.length) {
    if (rules.length >= 5) throw Object.assign(new Error('The storage account already has the maximum number of CORS rules.'), { code: 'CORS_RULE_LIMIT' });
    await service.setProperties({ cors: [...rules, { ...UPLOAD_CORS, allowedOrigins: missing.join(',') }] }, { abortSignal: AbortSignal.timeout(8000) });
    logger.notice('storage_upload_cors_added', { origins: missing });
  }
  corsChecked = key;
  return { changed: Boolean(missing.length), origins, added: missing };
}
export function runMediaWrite(operation) {
  if (!activeStorage.provider || activeStorage.provider === 'degraded') throw storageUnavailable();
  return operation();
}

export function mediaWriteRoute(handler) {
  return async (req, res) => {
    try {
      return await runMediaWrite(() => handler(req, res));
    } catch (error) {
      if (error.code === 'MEDIA_WRITES_PAUSED') return res.status(503).json({ error: error.message, code: error.code });
      throw error;
    }
  };
}

export async function createUploadUrl(objectKey, contentType, fileSize) {
  return runMediaWrite(async () => {
    if (!validObjectKey(objectKey)) throw new Error('Invalid storage object key.');
    if (!contentType || !Number.isSafeInteger(Number(fileSize)) || Number(fileSize) < 1) throw new Error('Invalid upload metadata.');
    if (storageProvider() === 'azure') {
      if (!activeStorage.client) throw storageUnavailable();
      // Create permission permits a single new blob, with no read/list/delete or
      // overwrite permission. Finalization still verifies bytes and ownership.
      return activeStorage.client.getBlockBlobClient(objectKey).generateSasUrl({
        permissions: BlobSASPermissions.parse('c'), protocol: 'https',
        startsOn: new Date(Date.now() - 60000),
        expiresOn: new Date(Date.now() + Math.min(maxDirectUploadSeconds, Number(config.get('storage.signedUrlMinutes') || 15) * 60) * 1000),
      });
    }
    if (storageIsLocal()) {
      const target = localPath(objectKey);
      await fs.mkdir(path.dirname(target), { recursive: true });
      return `/api/storage/local-upload/${objectKey.split('/').map(encodeURIComponent).join('/')}`;
    }
    throw storageUnavailable();
  });
}
export function validateObjectKey(objectKey) { return validObjectKey(objectKey); }

export async function uploadObject(objectKey, body, contentType) {
  return runMediaWrite(async () => {
    if (!validObjectKey(objectKey)) throw new Error('Invalid storage object key.');
    if (!Buffer.isBuffer(body) || !body.length || !contentType) throw new Error('Invalid upload content.');
    if (storageProvider() === 'azure') {
      await azureBlob(objectKey).uploadData(body, { blobHTTPHeaders: { blobContentType: contentType } });
      return;
    }
    if (storageIsLocal()) {
      const target = localPath(objectKey);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, body, { flag: 'w' });
      return;
    }
    throw storageUnavailable();
  });
}

export function imageSignatureMatches(bytes, contentType) {
  if (!Buffer.isBuffer(bytes)) return false;
  if (contentType === 'image/jpeg') return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (contentType === 'image/png') return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (contentType === 'image/webp') return bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  return false;
}
export function validateImageUpload(bytes, contentType, maxBytes) {
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(contentType) || !Buffer.isBuffer(bytes) || !bytes.length || bytes.length > maxBytes || !imageSignatureMatches(bytes, contentType)) return false;
  return true;
}
export { validateMediaUpload, newsInlineMediaLimit };

function azureBlob(key, bucket = activeStorage.bucket) {
  if (!activeStorage.client) throw storageUnavailable();
  if (bucket !== activeStorage.bucket) throw new Error('Media record points outside the active Azure container.');
  return activeStorage.client.getBlockBlobClient(key);
}

export function activeAzureImageKey(value) {
  if (storageProvider() !== 'azure' || !value) return null;
  try {
    const url = new URL(value);
    const container = new URL(activeStorage.client.url);
    const prefix = container.pathname.replace(/\/$/, '') + '/';
    if (url.origin !== container.origin || !url.pathname.startsWith(prefix)) return null;
    const key = decodeURIComponent(url.pathname.slice(prefix.length));
    return validObjectKey(key) && !privateKey(key) ? key : null;
  } catch { return null; }
}

export function openAzureArticleImage(key, abortSignal) {
  if (storageProvider() !== 'azure' || !validObjectKey(key) || privateKey(key)) {
    throw new Error('Invalid public image key.');
  }
  return azureBlob(key).download(0, undefined, { abortSignal });
}

// Published article media is delivered straight from Azure with a read-only
// SAS link instead of streaming the bytes through the Vercel function (which is
// billed as Fast Origin Transfer and cannot serve byte ranges for video). The
// expiry is aligned to a fixed window so every visitor in that window gets the
// same URL, letting browsers and the CDN reuse the redirect and Azure reuse
// cached bytes. Each link is valid for at least one window and at most two.
export const PUBLIC_MEDIA_WINDOW_MS = 20 * 60000
// Published photos keep one address for a week, so browsers can reuse them on
// later visits. Every upload has its own key and its bytes never change, so the
// copy never goes out of date. The link itself stops working after 7 to 14
// days, and at once if the file is deleted.
const PUBLIC_IMAGE_WINDOW_MS = 7 * 24 * 60 * 60000
const IMAGE_CACHE_CONTROL = 'public, max-age=31536000, immutable'
const privateKey = key => /^(citizen-private|profiles|eservices)\//i.test(key)
const windowEnd = (now, length) => new Date((Math.floor(now / length) + 2) * length)
export async function createPublicMediaUrl(key, { contentType, contentDisposition, now = Date.now() } = {}) {
  if (storageProvider() !== 'azure' || !validObjectKey(key) || privateKey(key)) return null
  const properties = await azureBlob(key).getProperties()
  if (contentType && properties.contentType !== contentType) return null
  const image = String(properties.contentType).startsWith('image/')
  const expiresOn = windowEnd(now, image ? PUBLIC_IMAGE_WINDOW_MS : PUBLIC_MEDIA_WINDOW_MS)
  const url = await azureBlob(key).generateSasUrl({
    permissions: BlobSASPermissions.parse('r'), expiresOn, protocol: 'https',
    contentType: properties.contentType,
    ...(contentDisposition ? { contentDisposition } : {}),
    cacheControl: image ? IMAGE_CACHE_CONTROL : 'public, max-age=3600',
  })
  return { url, contentType: properties.contentType, contentLength: properties.contentLength }
}

// publicImage is only for photos on published pages. Admin previews, documents
// and private files keep the short link.
export async function createDownloadUrl(objectKey, targetBucket, targetProvider, { publicImage = false, now = Date.now() } = {}) {
  if (!objectKey) return null;
  if (/^https?:\/\//i.test(objectKey)) return objectKey;
  if (!validObjectKey(objectKey)) throw new Error('Invalid storage object key.');
  if (targetProvider && targetProvider !== storageProvider()) throw storageUnavailable();
  if (targetBucket && targetBucket !== activeStorage.bucket) throw storageUnavailable();
  if (!activeStorage.client && !storageIsLocal()) throw storageUnavailable();
  if (storageProvider() === 'azure') {
    if (targetBucket === undefined) {
      const { getMediaByStoragePath } = await import('../repositories/mediaRepository.js');
      const record = await getMediaByStoragePath(objectKey);
      if (record && record.storage_provider !== 'azure') throw storageUnavailable();
      if (record?.storage_bucket && record.storage_bucket !== activeStorage.bucket) throw storageUnavailable();
    }
    if (publicImage && !privateKey(objectKey)) {
      return azureBlob(objectKey, targetBucket).generateSasUrl({ permissions: BlobSASPermissions.parse('r'), expiresOn: windowEnd(now, PUBLIC_IMAGE_WINDOW_MS), protocol: 'https', cacheControl: IMAGE_CACHE_CONTROL });
    }
    const minutes = Math.min(15, Math.max(1, Number(config.get('storage.signedUrlMinutes') || 15)));
    return azureBlob(objectKey, targetBucket).generateSasUrl({ permissions: BlobSASPermissions.parse('r'), expiresOn: new Date(now + minutes * 60000), protocol: 'https' });
  }
  if (storageIsLocal()) return `/uploads/${objectKey.split('/').map(encodeURIComponent).join('/')}`;
  if (!activeStorage.client) throw storageUnavailable();
  throw storageUnavailable();
}

export async function readAzureMediaVersion(key, length, etag) {
  if (storageProvider() !== 'azure' || !validObjectKey(key) || !etag) throw storageUnavailable();
  return azureBlob(key).downloadToBuffer(0, Math.min(length, MEDIA_SIGNATURE_BYTES), { conditions: { ifMatch: etag } });
}

export async function getObjectMetadata(objectKey, targetBucket = activeStorage.bucket) {
  if (!validObjectKey(objectKey)) throw new Error('Invalid storage object key.');
  if (storageIsLocal()) return statLocalObject(objectKey);
  if (!activeStorage.client) {
    throw storageUnavailable();
  }
  try {
    if (storageProvider() === 'azure') {
      const p = await azureBlob(objectKey, targetBucket).getProperties();
      return { ContentLength: p.contentLength, ContentType: p.contentType, LastModified: p.lastModified, ETag: p.etag };
    }
    throw storageUnavailable();
  } catch (error) { if (isStorageNotFoundError(error)) return null; throw error; }
}
export async function listStorageObjectsPage({ prefix, continuationToken } = {}) {
  if (storageProvider() === 'azure') {
    const { value } = await activeStorage.client.listBlobsFlat({ prefix }).byPage({ continuationToken, maxPageSize: 1000 }).next();
    return {
      objects: (value?.segment.blobItems || []).map(({ name, properties }) => ({ key: name, size: properties.contentLength, lastModified: properties.lastModified, etag: properties.etag })),
      continuationToken: value?.continuationToken || null,
      isTruncated: Boolean(value?.continuationToken),
    };
  }
  throw storageUnavailable();
}

export async function listAzureMediaFolder(prefix, continuationToken) {
  if (storageProvider() !== 'azure' || !activeStorage.client) throw storageUnavailable();
  const { value } = await activeStorage.client.listBlobsByHierarchy('/', { prefix })
    .byPage({ continuationToken, maxPageSize: 40 }).next();
  return {
    folders: (value?.segment.blobPrefixes || []).map(folder => folder.name.slice(0, -1)),
    files: (value?.segment.blobItems || []).filter(blob => blob.name !== prefix + '.folder'),
    next: value?.continuationToken || null,
  };
}
// A private marker keeps an empty virtual directory visible in Azure listings.
export async function createAzureMediaFolder(key) {
  return runMediaWrite(async () => {
    if (storageProvider() !== 'azure' || !validObjectKey(key)) throw storageUnavailable();
    try {
      await azureBlob(key + '/.folder').uploadData(Buffer.alloc(0), {
        conditions: { ifNoneMatch: '*' },
        blobHTTPHeaders: { blobContentType: 'application/x-directory' },
      });
    } catch (error) {
      if (!['BlobAlreadyExists', 'ConditionNotMet'].includes(error.code)) throw error;
    }
  });
}
async function statLocalObject(objectKey) {
  try { const stat = await fs.stat(localPath(objectKey)); return { ContentLength: stat.size, LastModified: stat.mtime, ContentType: 'application/octet-stream' }; }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
export async function objectExists(objectKey) { return Boolean(await getObjectMetadata(objectKey)); }
export function isStorageNotFoundError(error) {
  // A HEAD request has no body, so Azure gives its code in the details only.
  if (error?.statusCode === 404 && [error.code, error.details?.errorCode].includes('BlobNotFound')) return true;
  const code = errorCode(error);
  return ['ENOENT', 'NoSuchKey', 'NotFound', 'ObjectNotFound', 'NoSuchObject'].includes(code) || (code === '404' && error?.$metadata?.httpStatusCode === 404);
}

export async function deleteObject(objectKey, targetBucket = activeStorage.bucket) {
  return runMediaWrite(async () => {
    if (!validObjectKey(objectKey)) throw new Error('Invalid storage object key.');
    if (storageProvider() === 'azure') { await azureBlob(objectKey, targetBucket).deleteIfExists(); return; }
    if (storageIsLocal()) return fs.rm(localPath(objectKey), { force: true });
    throw storageUnavailable();
  });
}
export async function readObject(objectKey, targetBucket = activeStorage.bucket) {
  if (!validObjectKey(objectKey)) throw new Error('Invalid storage object key.');
  if (storageProvider() === 'azure') return azureBlob(objectKey, targetBucket).downloadToBuffer();
  if (storageIsLocal()) return fs.readFile(localPath(objectKey));
  throw storageUnavailable();
}

function privateLocalPath(key, suffix) {
  if (!validObjectKey(key)) throw new Error('Invalid private storage key.');
  const root = `${path.resolve(activeStorage.root)}${suffix}`;
  return localPath(key, root);
}
export async function writeCitizenFile(key, bytes, contentType) {
  return runMediaWrite(async () => {
    if (!Buffer.isBuffer(bytes) || !bytes.length) throw new Error('Invalid file content.');
    if (storageIsLocal()) { const target = privateLocalPath(key, '-citizen-private'); await fs.mkdir(path.dirname(target), { recursive: true }); await fs.writeFile(target, bytes); return; }
    if (!activeStorage.client) throw storageUnavailable();
    // The legacy resident/staff upload routes also use this boundary. A private
    // object key does not protect a file when the bucket itself is public.
    await ensureCitizenStoragePrivate();
    if (storageProvider() === 'azure') return uploadObject(key, bytes, contentType);
    throw storageUnavailable();
  });
}
// Private uploads require a private container; object names alone provide no access control.
export async function ensureCitizenStoragePrivate() {
  if (storageIsLocal()) return;
  if (storageProvider() !== 'azure' || !activeStorage.client) throw storageUnavailable();
  if ((await activeStorage.client.getProperties()).blobPublicAccess) throw new Error('Private document storage is unavailable.');
}
export async function writeEserviceFile(key,bytes,contentType) {
  const resource = activeStorage;
  await ensureCitizenStoragePrivate();
  if (resource !== activeStorage) throw storageUnavailable();
  return writeCitizenFile(key,bytes,contentType);
}
export async function deleteCitizenFile(key) { if (storageIsLocal()) return fs.rm(privateLocalPath(key, '-citizen-private'), { force: true }); return deleteObject(key); }
export async function readCitizenFile(key) {
  if (storageIsLocal()) return fs.readFile(privateLocalPath(key, '-citizen-private'));
  if (storageProvider() === 'azure') return readObject(key);
  throw storageUnavailable();
}
export async function writePrivateFile(key, bytes, contentType) {
  return runMediaWrite(async () => {
    if (!Buffer.isBuffer(bytes) || !bytes.length) throw new Error('Invalid file content.');
    if (storageIsLocal()) { const target = privateLocalPath(key, '-private'); await fs.mkdir(path.dirname(target), { recursive: true }); await fs.writeFile(target, bytes); return; }
    if (!activeStorage.client) throw storageUnavailable();
    await ensureCitizenStoragePrivate();
    if (storageProvider() === 'azure') return uploadObject(key, bytes, contentType);
    throw storageUnavailable();
  });
}
export async function deletePrivateFile(key) { if (storageIsLocal()) return fs.rm(privateLocalPath(key, '-private'), { force: true }); return deleteObject(key); }
export async function readPrivateFile(key) {
  if (storageIsLocal()) return fs.readFile(privateLocalPath(key, '-private'));
  if (storageProvider() === 'azure') return readObject(key);
  throw storageUnavailable();
}
