import { sqlText, tableRepository } from '../database/tableRepository.js';
import { getCmsPool } from '../services/database.js';
import { isGcp } from './postgresCompatibility.js';
import { MEDIA_TYPES } from '../services/supportedMedia.js';

const uniquePaths = (featuredImage, featuredVideo, galleryImages) => [...new Set([
  featuredImage,
  featuredVideo,
  ...(Array.isArray(galleryImages) ? galleryImages.map((image) => image?.storage_path) : []),
].filter((value) => typeof value === 'string' && value.trim()))];

const cleanText = (value) => typeof value === 'string' ? value.trim().slice(0, 5000) : '';

export async function getContentMedia(contentType, contentId) {
  if (!isGcp() || !contentType || !contentId) return [];
  const pool = await getCmsPool();
  const rows = await tableRepository(pool, 'content_media').find({ as: 'cm', select: [sqlText`cm.*`, sqlText`m.storage_path`, sqlText`m.storage_bucket`, sqlText`m.storage_provider`, sqlText`m.status AS media_status`, sqlText`m.original_filename`, sqlText`m.content_type`, sqlText`m.file_size`], join: [{ inner: 'media', as: 'm', on: sqlText`m.id = cm.media_id` }], where: [sqlText`cm.content_type = ${contentType}`, sqlText`cm.content_id = ${contentId}`], order: sqlText`cm.role, cm.position, cm.created_at` });
  return rows;
}

export async function getContentMediaBatch(contentType, contentIds) {
  if (!isGcp() || !contentIds.length) return new Map();
  const rows = await tableRepository(await getCmsPool(), 'content_media').find({ as: 'cm', select: [sqlText`cm.*`, sqlText`m.storage_path`, sqlText`m.storage_bucket`, sqlText`m.storage_provider`, sqlText`m.status AS media_status`, sqlText`m.original_filename`, sqlText`m.content_type`, sqlText`m.file_size`], join: [{ inner: 'media', as: 'm', on: sqlText`m.id=cm.media_id` }], where: [sqlText`cm.content_type=${contentType}`, sqlText`cm.content_id=ANY(${contentIds}::text[])`], order: sqlText`cm.role,cm.position,cm.created_at` });
  const grouped = new Map();
  for (const row of rows) { if (!grouped.has(row.content_id)) grouped.set(row.content_id, []); grouped.get(row.content_id).push(row); }
  return grouped;
}

export async function getMediaUsageCounts() {
  if (!isGcp()) return new Map();
  const pool = await getCmsPool();
  const rows = await tableRepository(pool, 'content_media').find({ select: ['media_id', sqlText`COUNT(DISTINCT content_type || ':' || content_id)::INTEGER AS usage_count`], group: sqlText`media_id` });
  return new Map(rows.map((row) => [row.media_id, Number(row.usage_count || 0)]));
}

export async function deleteContentMediaForContent(connection, contentType, contentId) {
  if (!isGcp() || !contentType || !contentId) return;
  await tableRepository(connection, 'content_media').delete({ content_type: contentType, content_id: contentId });
}

export async function syncContentMediaWithConnection(connection, contentType, contentId, { featuredImage = '', featuredVideo = '', galleryImages = [], inlineIds = [] } = {}) {
  if (!isGcp() || !contentType || !contentId) return;
  const paths = uniquePaths(featuredImage, featuredVideo, galleryImages);
  const mediaByPath = new Map();
  if (paths.length) {
    const media = await tableRepository(connection, 'media').find({ select: ['id', 'storage_path', 'content_type'], where: sqlText`storage_path = ANY(${paths})` });
    media.forEach((item) => mediaByPath.set(item.storage_path, item));
  }

  await deleteContentMediaForContent(connection, contentType, contentId);

  const now = new Date().toISOString();
  const rows = [];
  const featured = mediaByPath.get(featuredImage);
  if (featured) {
    if (!featured.content_type?.startsWith('image/')) throw new Error('An article cover must be an image.');
    rows.push([contentType, contentId, featured.id, 'featured', 0, '', '']);
  }
  const video = mediaByPath.get(featuredVideo);
  if (video) {
    if (contentType !== 'news' || !video.content_type?.startsWith('video/')) throw new Error('Article video must be a supported video.');
    rows.push([contentType, contentId, video.id, 'featured_video', 0, '', '']);
  }

  (Array.isArray(galleryImages) ? galleryImages : []).forEach((image, index) => {
    const media = mediaByPath.get(image?.storage_path);
    if (!media) return;
    rows.push([
      contentType,
      contentId,
      media.id,
      'gallery',
      Number.isInteger(image.position) ? image.position : index,
      cleanText(image.alt),
      cleanText(image.caption),
    ]);
  });

  if (inlineIds.length) {
    const inline = await tableRepository(connection, 'media').find({ select: ['id'], where: [sqlText`id = ANY(${inlineIds})`, { status: 'active' }, sqlText`content_type = ANY(${MEDIA_TYPES})`] });
    const available = new Set(inline.map(item => item.id));
    inlineIds.forEach((id, index) => {
      if (available.has(id)) rows.push([contentType, contentId, id, 'inline', index, '', '']);
    });
  }

  for (const row of rows) {
    await connection.execute(
      `INSERT INTO content_media
        (content_type, content_id, media_id, role, position, alt_text, caption, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (content_type, content_id, media_id, role) DO UPDATE SET
         position = EXCLUDED.position,
         alt_text = EXCLUDED.alt_text,
         caption = EXCLUDED.caption,
         updated_at = EXCLUDED.updated_at`,
      [...row, now, now],
    );
  }
}

export async function syncContentMedia(contentType, contentId, values) {
  if (!isGcp()) return;
  const pool = await getCmsPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await syncContentMediaWithConnection(connection, contentType, contentId, values);
    await connection.commit();
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}
