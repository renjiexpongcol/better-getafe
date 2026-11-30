import { INLINE_MEDIA_TYPES, MEDIA_TYPES } from './supportedMedia.js'

// Local public storage only serves completed media-library records. Private
// prefixes and pending uploads never become public merely by existing on disk.
export function publicMediaAccess({ getMediaByStoragePath, validateObjectKey }) {
  return async (req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method)) return res.sendStatus(405);
    let key;
    try { key = decodeURIComponent(req.path).replace(/^\/+/, ''); }
    catch { return res.sendStatus(400); }
    if (!validateObjectKey(key) || /^(citizen-private|profiles|eservices)\//i.test(key)) return res.sendStatus(404);
    try {
      const media = await getMediaByStoragePath(key);
      if (!media || media.status !== 'active' || !MEDIA_TYPES.includes(media.content_type)) return res.sendStatus(404);
      const filename = String(media.original_filename || key.split('/').at(-1));
      const fallbackFilename = filename.replace(/[^\x20-\x7E]|[\r\n"\\]/g, '_');
      const encodedFilename = encodeURIComponent(filename).replace(/['()*]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Content-Type', media.content_type);
      res.set('Content-Disposition', `${INLINE_MEDIA_TYPES.has(media.content_type) ? 'inline' : 'attachment'}; filename="${fallbackFilename}"; filename*=UTF-8''${encodedFilename}`);
      res.set('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
      next();
    } catch { return res.status(503).json({ error: 'Media is temporarily unavailable.' }); }
  };
}


