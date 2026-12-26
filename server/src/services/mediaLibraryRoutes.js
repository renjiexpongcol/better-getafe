import { noteCause } from './diagnostics.js';
import express from 'express';
import crypto from 'crypto';
import { config } from '../config/index.js';
import { createUploadUrl, uploadObject, createDownloadUrl, deleteObject, getObjectMetadata, readObject, validateMediaUpload, validateObjectKey, storageIsLocal, storageLocation, initializeStorage, newsInlineMediaLimit } from './storage.js';
import { MEDIA_EXTENSIONS, MEDIA_TYPES, IMAGE_MEDIA_TYPES, DOCUMENT_MEDIA_TYPES, mediaUploadLimit, mediaSignatureMatches } from './supportedMedia.js';
import { getMedia, getMediaPage, finalizePendingUpload, createPendingUpload, deletePendingUpload, getMediaByStorageIdentity, getMediaByChecksum, getPendingUpload, registerAzureMedia } from '../repositories/mediaRepository.js';
import { listAzureMediaFolder, createAzureMediaFolder, readAzureMediaVersion, mediaWriteRoute } from './storage.js';
import { deleteMediaAsset, mediaErrorPayload } from './mediaService.js';
import { isMediaUploadPath, isMediaFolderKey, newMediaFolderKey, isAzureMediaUploadPath } from './mediaUploadPath.js';

// Administrator media library: folders, uploads and deletion.
export function registerMediaLibraryRoutes(app, { admin, permission }) {
  // -- CMS Media --
  const mediaImageTypes = IMAGE_MEDIA_TYPES;
  app.post('/api/media/folders', admin, permission('content.media.manage'), mediaWriteRoute(async (req, res) => {
    const key = newMediaFolderKey(req.body?.parent, req.body?.name, config.get('storage.prefix'));
    if (!key) return res.status(422).json({ error: 'Enter a folder name of 1–100 characters without slashes, control characters, or a final dot. The name .folder is reserved.' });
    if (storageLocation().provider !== 'azure') return res.status(409).json({ error: 'Folder creation requires Azure storage.' });
    res.set('Cache-Control', 'private, no-store');
    try {
      await createAzureMediaFolder(key);
      res.status(201).json({ folder: key });
    } catch (error) { noteCause(error);
      res.status(503).json({ error: 'Could not create this folder. Try again.' });
    }
  }));
  app.get('/api/media/folders', admin, permission('content.media.manage'), async (req, res) => {
    const root = config.get('storage.prefix');
    const folder = req.query.folder ?? root;
    const cursor = req.query.cursor;
    const opened = req.query.folder !== undefined;
    const kind = req.query.kind || 'images';
    const location = storageLocation();
    if (!isMediaFolderKey(folder, root) || !['images', 'videos', 'documents', 'all', 'featured'].includes(kind)) return res.status(422).json({ error: 'Invalid media folder.' });
    res.set('Cache-Control', 'private, no-store');
    try {
      const prefix = folder + '/';
      const validFile = key => validateObjectKey(key) && key.startsWith(prefix) && !key.slice(prefix.length).includes('/');
      const accepts = type => kind === 'all' || (kind === 'videos' ? type.startsWith('video/') : kind === 'featured'
        ? mediaImageTypes.has(type) || type.startsWith('video/')
        : kind === 'images' ? mediaImageTypes.has(type) : DOCUMENT_MEDIA_TYPES.has(type));
      let folders, items, next, rootFiles;
      if (location.provider === 'azure') {
        const page = await listAzureMediaFolder(prefix, cursor || undefined);
        folders = page.folders.filter(key => isMediaFolderKey(key, root));
        const files = page.files.filter(blob => validFile(blob.name) && accepts(blob.properties.contentType));
        rootFiles = !opened && files.length > 0;
        next = page.next;
        items = opened ? await Promise.all(files.map(async blob => {
          const record = await getMediaByStorageIdentity('azure', location.bucket, blob.name);
          if (record ? record.status !== 'active' : !Object.hasOwn(MEDIA_EXTENSIONS, blob.properties.contentType)) return null;
          return {
            ...record, storage_path: blob.name, content_type: blob.properties.contentType,
            original_filename: record?.original_filename || blob.name.split('/').at(-1),
            preview_url: await createDownloadUrl(blob.name, location.bucket),
          };
        })) : [];
      } else {
        if (location.provider !== 'local') throw new Error('Media provider unavailable.');
        const offset = cursor === undefined ? 0 : Number(cursor);
        if (!Number.isSafeInteger(offset) || offset < 0) return res.status(422).json({ error: 'Invalid media page.' });
        const paths = new Map();
        for (const record of await getMedia()) {
          const key = record.storage_path;
          if (record.status !== 'active' || !validateObjectKey(key) || !key.startsWith(prefix)
              || record.storage_provider !== location.provider || record.storage_bucket !== (location.bucket || 'local')) continue;
          const rest = key.slice(prefix.length);
          const slash = rest.indexOf('/');
          if (slash >= 0) paths.set(prefix + rest.slice(0, slash), null);
          else if (accepts(record.content_type)) paths.set(key, record);
        }
        rootFiles = !opened && [...paths.values()].some(Boolean);
        const entries = [...paths].filter(([, record]) => opened || !record).sort(([a], [b]) => a.localeCompare(b));
        const page = entries.slice(offset, offset + 40);
        folders = page.filter(([, record]) => !record).map(([key]) => key);
        items = await Promise.all(page.filter(([, record]) => record).map(async ([key, record]) =>
          ({ ...record, preview_url: await createDownloadUrl(key) })));
        next = offset + 40 < entries.length ? String(offset + 40) : null;
      }
      res.json({ root, folder, provider: location.provider, folders, rootFiles, items: items.filter(Boolean), next });
    } catch (error) { noteCause(error);
      res.status(503).json({ error: 'Could not load this media folder. Try again.' });
    }
  });

  app.post('/api/media/register', admin, permission('content.media.manage'), async (req, res) => {
    const key = req.body?.key;
    const root = config.get('storage.prefix');
    const location = storageLocation();
    if (location.provider !== 'azure') return res.status(409).json({ error: 'Azure is not the active media provider.' });
    if (!validateObjectKey(key) || !key.startsWith(root + '/')) return res.status(422).json({ error: 'Invalid media key.' });
    res.set('Cache-Control', 'private, no-store');
    try {
      const metadata = await getObjectMetadata(key, location.bucket);
      if (!metadata) return res.status(404).json({ error: 'This image is no longer in the folder.' });
      const existing = await getMediaByStorageIdentity('azure', location.bucket, key);
      if (existing?.status === 'active') return res.json({ ...existing, preview_url: await createDownloadUrl(key, location.bucket) });
      const size = Number(metadata.ContentLength);
      const type = metadata.ContentType;
      const limit = mediaUploadLimit(type, config.get('storage.maxUploadMb') * 1024 * 1024, config.get('storage.maxVideoUploadMb') * 1024 * 1024);
      const signature = Object.hasOwn(MEDIA_EXTENSIONS, type) && Number.isSafeInteger(size) && size > 0
        && size <= limit ? await readAzureMediaVersion(key, size, metadata.ETag) : null;
      if (!signature || !mediaSignatureMatches(signature, type)) {
        return res.status(422).json({ error: 'This blob is not a supported media file within the size limit.' });
      }
      const item = await registerAzureMedia({ key, bucket: location.bucket, contentType: type, size, uploadedBy: req.admin.id });
      if (!item || item.status !== 'active') return res.status(409).json({ error: 'This key conflicts with another media record. Verify its migration before registering it.' });
      res.json({ ...item, preview_url: await createDownloadUrl(key, location.bucket) });
    } catch (error) { noteCause(error);
      res.status(503).json({ error: 'Could not register this media file. Try again.' });
    }
  });

  app.get("/api/media", admin, permission('content.media.manage'), async (req, res) => {
    try {
      const page = await getMediaPage({
        page: req.query.page,
        limit: req.query.limit,
        search: req.query.search,
        usage: req.query.usage,
        sort: req.query.sort,
      });
      const activeLocation = storageLocation();
      const activeBucket = activeLocation.bucket || 'local';
      const decoratedMedia = await Promise.all(page.items.map(async (m) => {
        const result = {
          ...m,
          storage_provider: m.storage_provider || (m.storage_bucket === activeBucket ? activeLocation.provider : 'legacy'),
          preview_url: null,
          preview_status: 'unknown',
          storage_status: 'unknown',
        };
        if (result.storage_provider !== activeLocation.provider || m.storage_bucket !== activeBucket) {
          result.preview_status = 'provider_mismatch';
          result.storage_status = 'provider_mismatch';
          return result;
        }
        try {
          const metadata = await getObjectMetadata(m.storage_path, m.storage_bucket);
          if (!metadata) {
            result.preview_status = 'missing';
            result.storage_status = 'missing';
            return result;
          }
          result.preview_url = await createDownloadUrl(m.storage_path, m.storage_bucket);
          result.preview_status = result.preview_url ? 'available' : 'missing';
          result.storage_status = result.preview_url ? 'available' : 'missing';
          result.storage_size = metadata.ContentLength ?? metadata.contentLength ?? null;
          result.storage_last_modified = metadata.LastModified ?? metadata.lastModified ?? null;
        } catch (error) {
          const message = String(error.message || '');
          const quotaExceeded = /cap exceeded|download bandwidth|class\s+b/i.test(message);
          result.preview_status = error.code === 'STORAGE_UNAVAILABLE' ? 'storage_unavailable' : error.message === 'Invalid storage object key.' ? 'invalid' : quotaExceeded ? 'quota_exceeded' : 'unknown';
          result.storage_status = result.preview_status;
          console.warn(`Media preview check failed for ${m.id}:`, message);
        }
        return result;
      }));
      res.json({ items: decoratedMedia, pagination: page.pagination });
    } catch (error) {
      noteCause(error);
      console.error('Media lookup failed:', error.message);
      res.status(503).json({ error: 'Media library is temporarily unavailable.' });
    }
  });

  app.post("/api/storage/upload-url", admin, permission('content.media.manage'), mediaWriteRoute(async (req, res) => {
    if (process.env.MEDIA_MIGRATION_FREEZE === 'true') return res.status(503).json({ error: 'Media writes are paused for Azure migration.' });
    if (!config.get('features.uploads')) return res.status(403).json({ error: 'File uploads are disabled.' });
    const filename = String(req.body.filename || '').trim();
    const contentType = String(req.body.contentType || '').trim().toLowerCase();
    const fileSize = Number(req.body.fileSize);
    const context = String(req.body.context || '');
    const checksumSha256 = String(req.body.checksumSha256 || '').trim().toLowerCase();

    if (!filename || !Number.isSafeInteger(fileSize) || fileSize <= 0) {
      return res.status(422).json({ error: "Filename, contentType, and fileSize are required." });
    }
    if (checksumSha256 && !/^[a-f0-9]{64}$/.test(checksumSha256)) {
      return res.status(422).json({ error: 'The file checksum is invalid.' });
    }
    const requestedStorage = storageLocation();
    const requestedStorageProvider = requestedStorage.provider;
    const requestedStorageBucket = requestedStorage.bucket || 'local';

    if (filename.length > 255 || /[\\/\0\r\n]/.test(filename)) {
      return res.status(422).json({ error: "Invalid filename." });
    }

    // Validate context and file
    if (context !== 'media' && context !== 'news' && context !== 'news-inline') {
      return res.status(422).json({ error: "Invalid upload context." });
    }

    const configuredAllowedTypes = config.get('storage.allowedTypes').split(',').map(type => type.trim()).filter(Boolean);
    const allowedTypes = context === 'news-inline'
      ? new Set(configuredAllowedTypes.filter(type => newsInlineMediaLimit(type) > 0))
      : new Set(configuredAllowedTypes.length === 3 && ['image/jpeg', 'image/png', 'image/webp'].every(type => configuredAllowedTypes.includes(type))
      ? MEDIA_TYPES : configuredAllowedTypes);
    if (!allowedTypes.has(contentType)) {
      return res.status(422).json({ error: 'This file type is not enabled for Media Library uploads.' });
    }
    const extension = filename.toLowerCase().split('.').pop();
    if (extension !== MEDIA_EXTENSIONS[contentType] && !(contentType === 'image/jpeg' && extension === 'jpeg')) {
      return res.status(422).json({ error: "The filename extension must match the content type." });
    }

    const defaultLimit = config.get('storage.maxUploadMb') * 1024 * 1024;
    const configuredLimit = requestedStorageProvider === 'azure'
      ? mediaUploadLimit(contentType, defaultLimit, config.get('storage.maxVideoUploadMb') * 1024 * 1024)
      : defaultLimit;
    const contextLimit = context === 'news-inline' ? newsInlineMediaLimit(contentType) : configuredLimit;
    if (context === 'news-inline' && !contextLimit) return res.status(415).json({ error: 'Choose JPEG, PNG, WebP, MP3, WAV, OGG, MP4, or WebM media.' });
    if (fileSize > Math.min(configuredLimit, contextLimit)) {
      return res.status(413).json({ error: 'File size exceeds the limit for this media type.' });
    }

    const folder = req.body.folder;
    if (folder !== undefined && (requestedStorageProvider !== 'azure' || !isMediaFolderKey(folder, config.get('storage.prefix')))) {
      return res.status(422).json({ error: 'Invalid Azure upload folder.' });
    }
    if (checksumSha256 && requestedStorageProvider !== 'azure') {
      const existing = await getMediaByChecksum(checksumSha256, requestedStorageProvider, requestedStorageBucket);
      if (existing) {
        return res.json({
          reused: true,
          media: {
            ...existing,
            preview_url: await createDownloadUrl(existing.storage_path, existing.storage_bucket),
          },
        });
      }
    }

    const ext = MEDIA_EXTENSIONS[contentType];
    const uuid = crypto.randomUUID();
    const date = new Date();
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');

    const storagePath = `${folder ?? `${config.get('storage.prefix')}/${yyyy}/${mm}`}/${uuid}.${ext}`;
    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + config.get('storage.signedUrlMinutes') * 60000);
    try {
      await createPendingUpload({
        id: uuid, storagePath, storageProvider: requestedStorageProvider, storageBucket: requestedStorageBucket, originalFilename: filename, contentType, fileSize,
        uploadedBy: req.admin.id, context, expiresAt, createdAt, checksumSha256,
      });
      const uploadUrl = await createUploadUrl(storagePath, contentType, fileSize);
      res.json({
        uploadUrl,
        storagePath,
        checksumSha256,
        expiresIn: config.get('storage.signedUrlMinutes') * 60
      });
    } catch (error) {
      await deletePendingUpload(storagePath).catch(() => {});
      console.error('Error generating upload URL:', error);
      res.status(500).json({ error: "Failed to generate upload URL." });
    }
  }));

  app.put('/api/media/upload-proxy', admin, permission('content.media.manage'), express.raw({ type: MEDIA_TYPES, limit: `${config.get('storage.maxUploadMb')}mb` }), mediaWriteRoute(async (req, res) => {
    const storagePath = String(req.query.storagePath || '');
    const contentType = String(req.query.contentType || '');
    const validPath = storageLocation().provider === 'azure' ? isAzureMediaUploadPath : isMediaUploadPath;
    if (!validateObjectKey(storagePath) || !validPath(storagePath, config.get('storage.prefix')) || !Object.hasOwn(MEDIA_EXTENSIONS, contentType) || !Buffer.isBuffer(req.body)) return res.status(400).json({ error: 'Invalid upload request.' });
    if (!validateMediaUpload(req.body, contentType, config.get('storage.maxUploadMb') * 1024 * 1024)) return res.status(422).json({ error: 'The uploaded file is not a valid supported media file.' });
    // Authorization is outside the storage retry: a failed lookup must never
    // enter a retry that writes bytes without a validated upload grant.
    const location = storageLocation();
    const pending = await getPendingUpload(storagePath, req.admin.id, location.provider, location.bucket || 'local');
    if (!pending || pending.content_type !== contentType || Number(pending.file_size) !== req.body.length) return res.status(403).json({ error: 'Upload was not issued to this administrator or has expired.' });
    if (pending.context === 'news-inline' && (!newsInlineMediaLimit(contentType) || req.body.length > newsInlineMediaLimit(contentType))) {
      return res.status(422).json({ error: 'The inline news media type or size is not allowed.' });
    }
    try {
      await uploadObject(storagePath, req.body, contentType);
      res.sendStatus(200);
    } catch (error) {
      // Refresh the remote client once so a rotated B2 key or a transient
      // connection failure does not turn the browser upload into a dead end.
      try {
        await initializeStorage();
        await uploadObject(storagePath, req.body, contentType);
        res.sendStatus(200);
      } catch (retryError) {
        noteCause(retryError);
        console.error('Proxy upload failed:', retryError.message);
        res.status(502).json({ error: 'Remote storage upload failed.' });
      }
    }
  }));

  app.post("/api/media/complete", admin, permission('content.media.manage'), mediaWriteRoute(async (req, res) => {
    if (process.env.MEDIA_MIGRATION_FREEZE === 'true') return res.status(503).json({ error: 'Media writes are paused for Azure migration.' });
    const storagePath = String(req.body.storagePath || '');
    const relatedRecordId = req.body.relatedRecordId || null;
    const requestedChecksum = String(req.body.checksumSha256 || '').trim().toLowerCase();

    const azureUpload = storageLocation().provider === 'azure';
    if (!storagePath || !validateObjectKey(storagePath) || (azureUpload
      ? !isAzureMediaUploadPath(storagePath, config.get('storage.prefix'))
      : !isMediaUploadPath(storagePath, config.get('storage.prefix')))) {
      return res.status(422).json({ error: "Invalid storage path." });
    }
    if (relatedRecordId && !/^[0-9a-f-]{36}$/i.test(String(relatedRecordId))) {
      return res.status(422).json({ error: "Invalid related record ID." });
    }
    if (requestedChecksum && !/^[a-f0-9]{64}$/.test(requestedChecksum)) {
      return res.status(422).json({ error: 'The file checksum is invalid.' });
    }

    const storageLocationInfo = storageLocation();
    const storageProviderName = storageLocationInfo.provider;
    const bucketName = storageLocationInfo.bucket || 'local';
    const isLocalStorage = storageIsLocal();

    // Guard against duplicate completion
    const existing = await getMediaByStorageIdentity(storageProviderName, bucketName, storagePath);
    if (existing) {
      if (existing.uploaded_by !== req.admin.id) return res.status(403).json({ error: "You do not own this upload." });
      await deletePendingUpload(storagePath).catch(() => {});
      return res.status(200).json({ ...existing, preview_url: await createDownloadUrl(storagePath) });
    }

    const pending = await getPendingUpload(storagePath, req.admin.id, storageProviderName, bucketName);
    if (!pending) return res.status(403).json({ error: "Upload was not issued to this administrator or has expired." });

    // Verify authoritative Azure metadata and only read a small signature prefix.
    // Large direct-to-Azure uploads must not be buffered in the function memory.
    const storageMetadata = isLocalStorage ? null : await getObjectMetadata(storagePath);
    let uploadedBytes;
    if (isLocalStorage) {
      try {
        uploadedBytes = await readObject(storagePath);
        if (uploadedBytes.length !== Number(pending.file_size) || uploadedBytes.length > config.get('storage.maxUploadMb') * 1024 * 1024) throw new Error('invalid size');
      } catch { return res.status(404).json({ error: "Uploaded file not found. Upload may have failed." }); }
    }
    if (!isLocalStorage && !storageMetadata) {
      return res.status(404).json({ error: "Uploaded object not found. Upload may have failed." });
    }

    const verifiedContentType = isLocalStorage ? pending.content_type : (storageMetadata.ContentType || 'application/octet-stream');
    const verifiedFileSize = isLocalStorage ? pending.file_size : (Number(storageMetadata.ContentLength) || 0);
    if (pending.context === 'news-inline' && (!newsInlineMediaLimit(verifiedContentType) || verifiedFileSize > newsInlineMediaLimit(verifiedContentType))) {
      await deleteObject(storagePath, bucketName).catch(() => {});
      await deletePendingUpload(storagePath).catch(() => {});
      return res.status(422).json({ error: 'The uploaded inline media type or size is not allowed.' });
    }
    if (!isLocalStorage && (verifiedContentType !== pending.content_type || verifiedFileSize !== Number(pending.file_size))) {
      return res.status(422).json({ error: "Uploaded object metadata does not match the issued upload." });
    }

    try {
      uploadedBytes ||= azureUpload
        ? await readAzureMediaVersion(storagePath, verifiedFileSize, storageMetadata.ETag)
        : await readObject(storagePath, bucketName);
    } catch {
      return res.status(404).json({ error: "Uploaded file could not be read. Upload may have failed." });
    }
    const isAzureMedia = storageProviderName === 'azure';
    const uploadLimit = isAzureMedia
      ? mediaUploadLimit(pending.content_type, config.get('storage.maxUploadMb') * 1024 * 1024, config.get('storage.maxVideoUploadMb') * 1024 * 1024)
      : config.get('storage.maxUploadMb') * 1024 * 1024;
    const validUploadedMedia = verifiedFileSize <= uploadLimit && (isAzureMedia
      ? mediaSignatureMatches(uploadedBytes, pending.content_type)
      : validateMediaUpload(uploadedBytes, pending.content_type, uploadLimit));
    if (!validUploadedMedia) {
      await deleteObject(storagePath, bucketName).catch(() => {});
      await deletePendingUpload(storagePath).catch(() => {});
      return res.status(422).json({ error: 'The uploaded file is not a valid supported media file.' });
    }
    const actualChecksum = crypto.createHash('sha256').update(uploadedBytes).digest('hex');
    if (requestedChecksum && !azureUpload && requestedChecksum !== actualChecksum) {
      await deleteObject(storagePath, bucketName).catch(() => {});
      await deletePendingUpload(storagePath).catch(() => {});
      return res.status(422).json({ error: 'The uploaded file checksum does not match the selected file.' });
    }

    const item = await finalizePendingUpload(pending, {
      id: crypto.randomUUID(),
      originalFilename: pending.original_filename,
      storageBucket: bucketName,
      storageProvider: storageProviderName,
      storagePath,
      contentType: verifiedContentType,
      fileSize: verifiedFileSize,
      uploadedBy: req.admin.id,
      relatedRecordId,
      checksumSha256: azureUpload ? null : actualChecksum,
      createdAt: new Date().toISOString().slice(0, 23).replace('T', ' '),
    });

    const canonicalStoragePath = item.storage_path || item.storagePath || storagePath;
    if (item.reused && canonicalStoragePath !== storagePath) {
      await deleteObject(storagePath, bucketName).catch((error) => {
        console.error('Duplicate media cleanup failed:', error.message);
      });
    }

    // Keep the completion response aligned with the database/media-list shape;
    // the repository insert object uses camelCase internally.
    res.status(201).json({
      ...item,
      storage_path: item.storage_path || item.storagePath,
      storage_bucket: item.storage_bucket || item.storageBucket,
      storage_provider: item.storage_provider || storageProviderName,
      original_filename: item.original_filename || item.originalFilename,
      content_type: item.content_type || item.contentType,
      file_size: item.file_size ?? item.fileSize,
      preview_url: await createDownloadUrl(canonicalStoragePath, item.storage_bucket || bucketName),
      reused: Boolean(item.reused),
    });
  }));

  app.delete('/api/media', admin, permission('content.media.manage'), async (req, res) => {
    const ids = req.body?.ids;
    const force = req.body?.force === undefined ? false : req.body.force;
    if (!Array.isArray(ids) || !ids.length || ids.length > 100 || ids.some((id) => typeof id !== 'string')) {
      return res.status(422).json({ error: 'Select between one and 100 media items.' });
    }
    if (typeof force !== 'boolean') return res.status(422).json({ error: 'The media deletion request is invalid.' });
    const uniqueIds = [...new Set(ids)];
    const results = [];
    for (const id of uniqueIds) {
      try {
        const deleted = await deleteMediaAsset({ mediaId: id, force, actorId: req.admin.id });
        results.push({ id, success: true, ...deleted });
      } catch (error) {
        if (!error.code) console.error('Bulk media deletion failed:', { mediaId: id, error: error.message });
        results.push(mediaErrorPayload(error, id));
      }
    }
    res.json({ results });
  });

  app.delete('/api/media/:id', admin, permission('content.media.manage'), async (req, res) => {
    try {
      const force = req.body?.force === undefined ? false : req.body.force;
      const deleted = await deleteMediaAsset({ mediaId: req.params.id, force, actorId: req.admin.id });
      res.json({ ok: true, ...deleted });
    } catch (error) {
      if (!error.code) console.error('Media deletion failed:', { mediaId: req.params.id, error: error.message });
      const payload = mediaErrorPayload(error, req.params.id);
      res.status(error.status || 500).json(payload);
    }
  });
}
