import { tableRepository } from '../database/tableRepository.js';
import { noteCause } from './diagnostics.js';
import { listDestinations, findDestination, findDestinationById, findLegacyDestination, saveDestination, deleteDestination } from '../repositories/destinationsRepository.js';
import { getMediaByStoragePath } from '../repositories/mediaRepository.js';
import { createDownloadUrl } from './storage.js';
import { getCmsPool } from './database.js';
import { sanitizeDestinationDescription, validateDestination } from './destinationValidation.js';
import { inlineNewsMediaIds } from './sanitizeHtml.js';
import { getContentMedia, getContentMediaBatch, syncContentMedia } from '../repositories/contentMediaRepository.js';
import { indexNow, sectionPages } from './indexNow.js';
const publicPages = async () => (await listDestinations({ limit: 1000 })).items.filter(item => item.slug)
  .map(item => ({ path: `/discover/${encodeURIComponent(item.slug)}`, content: [item.title, item.shortDescription, item.fullDescription, item.location, item.featuredImage] }));
const decorate = async (item, { publicImage = false } = {}) => {
  const { galleryRelationships = [], ...destination } = item;
  const media = item.featuredImage ? await getMediaByStoragePath(item.featuredImage) : null;
  const galleryImages = await Promise.all(galleryRelationships.filter(image => image.role === 'gallery').map(async image => ({
    storage_path: image.storage_path,
    url: await createDownloadUrl(image.storage_path, image.storage_bucket, image.storage_provider, { publicImage }),
    alt: image.alt_text || '',
    caption: image.caption || '',
    position: Number(image.position || 0),
  })));
  const inlineMedia = await Promise.all(galleryRelationships.filter(image => image.role === 'inline').map(async image => ({
    id: image.media_id,
    url: await createDownloadUrl(image.storage_path, image.storage_bucket, image.storage_provider, { publicImage }),
  })));
  const inlineUrls = new Map(inlineMedia.map(image => [String(image.id), image.url]));
  const fullDescription = sanitizeDestinationDescription(destination.fullDescription).replace(/<img\b[^>]*>/gi, tag => {
    const mediaId = tag.match(/\bdata-news-media=["']([^"']+)["']/i)?.[1];
    const url = inlineUrls.get(String(mediaId || ''));
    if (!url) return tag;
    const safeUrl = url.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
    return /\bsrc=["'][^"']*["']/i.test(tag) ? tag.replace(/\bsrc=["'][^"']*["']/i, `src="${safeUrl}"`) : tag.replace(/>$/, ` src="${safeUrl}">`);
  });
  return { ...destination, fullDescription, galleryImages, featuredMediaId: media?.id || null, imageUrl: media ? await createDownloadUrl(media.storage_path, media.storage_bucket, media.storage_provider, { publicImage }) : '' };
};
const publicView = item => ({
  id: item.id,
  title: item.title,
  slug: item.slug,
  shortDescription: item.shortDescription,
  fullDescription: item.fullDescription,
  imageAlt: item.imageAlt,
  location: item.location,
  category: item.category,
  published: item.published,
  featured: item.featured,
  displayOrder: item.displayOrder,
  imageUrl: item.imageUrl,
  galleryImages: (item.galleryImages || []).map(({ url, alt, caption, position }) => ({ url, alt, caption, position })),
  latitude: item.latitude,
  longitude: item.longitude,
  elevationMeters: item.elevationMeters,
  coordinateSource: item.coordinateSource,
  sources: Array.isArray(item.sources) ? item.sources : [],
});
export function registerDestinationRoutes(app, { admin, permission }) {
  const guard = [admin, permission('content.news.manage')];
  const handle = work => async (req, res) => {
    try { await work(req, res); }
    catch (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'That destination slug is already in use.' });
      console.error('Discover Getafe request failed:', error.message);
      res.status(503).json({ error: 'Destination information is temporarily unavailable.' });
    }
  };
  app.get('/api/discover', handle(async (req, res) => {
    const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
    const result = await listDestinations({ featured: req.query.featured === 'true', limit: req.query.featured === 'true' ? 3 : 100, offset });
    res.json({ ...result, items: (await Promise.all(result.items.map(item => decorate(item, { publicImage: true })))).map(publicView) });
  }));
  app.get('/api/discover/legacy/:key', handle(async (req, res) => {
    const item = await findLegacyDestination(req.params.key);
    if (!item) return res.status(404).json({ error: 'Destination not found.' });
    const relationships = await getContentMedia('destination', item.id);
    res.json(publicView(await decorate({ ...item, galleryRelationships: relationships }, { publicImage: true })));
  }));
  app.get('/api/discover/:slug', handle(async (req, res) => {
    const item = await findDestination(req.params.slug);
    if (!item) return res.status(404).json({ error: 'Destination not found.' });
    const relationships = await getContentMedia('destination', item.id);
    res.json(publicView(await decorate({ ...item, galleryRelationships: relationships }, { publicImage: true })));
  }));
  app.get('/api/admin/destinations', ...guard, handle(async (req, res) => {
    const result = await listDestinations({ admin: true, limit: 100, offset: Math.max(0, Number.parseInt(req.query.offset, 10) || 0) });
    const relationships = await getContentMediaBatch('destination', result.items.map(item => item.id));
    res.json({ ...result, items: await Promise.all(result.items.map(item => decorate({ ...item, galleryRelationships: relationships.get(item.id) || [] }))) });
  }));
  app.get('/api/admin/destinations/:id', ...guard, handle(async (req, res) => {
    const item = await findDestinationById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Destination not found.' });
    const relationships = await getContentMedia('destination', item.id);
    res.json(await decorate({ ...item, galleryRelationships: relationships }));
  }));
  const save = handle(async (req, res) => {
    let data;
    try { data = validateDestination(req.body || {}); }
    catch (error) { noteCause(error); return res.status(422).json({ error: error.message }); }
    for (const storagePath of [data.featuredImage, ...data.galleryImages.map(image => image.storage_path)].filter(Boolean)) {
      const media = await getMediaByStoragePath(storagePath);
      if (!media || !['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(media.content_type)) return res.status(422).json({ error: 'Choose existing image files from the Media Library.' });
    }
    const before = await indexNow.snapshot(publicPages);
    const item = await saveDestination(data, req.params.id);
    if (!item) return res.status(404).json({ error: 'Destination not found.' });
    await syncContentMedia('destination', item.id, { featuredImage: item.featuredImage, galleryImages: data.galleryImages, inlineIds: inlineNewsMediaIds(data.fullDescription) });
    indexNow.announce(before, publicPages, sectionPages);
    res.status(req.params.id ? 200 : 201).json(item);
  });
  app.post('/api/admin/destinations', ...guard, save);
  app.put('/api/admin/destinations/:id', ...guard, save);
  app.delete('/api/admin/destinations/:id', ...guard, handle(async (req, res) => {
    const before = await indexNow.snapshot(publicPages);
    if (!(await deleteDestination(req.params.id))) return res.status(404).json({ error: 'Destination not found.' });
    const pool = await getCmsPool();
    await tableRepository(pool, 'content_media').delete({ content_type: 'destination', content_id: req.params.id });
    indexNow.announce(before, publicPages, sectionPages);
    res.status(204).end();
  }));
}
