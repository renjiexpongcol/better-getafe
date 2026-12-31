import { sqlNow, tableRepository } from '../database/tableRepository.js';
import { getCmsPool } from '../services/database.js';
import { syncContentMedia } from './contentMediaRepository.js';
export async function getOfficials(poolFactory = getCmsPool) {
  const pool = await poolFactory();
  const rows = await tableRepository(pool, 'site_pages').find({ select: ['content'], where: { slug: 'officials' } });
  if (!rows[0]) return {};
  const saved = typeof rows[0].content === 'string' ? JSON.parse(rows[0].content) : rows[0].content;
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Invalid saved officials content.');
  return saved;
}

export async function saveOfficials(content) {
    const pool = await getCmsPool();
    await tableRepository(pool, 'site_pages').insert({ slug: 'officials', content: JSON.stringify(content), updated_at: sqlNow }, { conflict: ['slug'], overwrite: ['content', 'updated_at'] });
    const photos = [];
    const collectPhotos = (value) => {
      if (Array.isArray(value)) return value.forEach(collectPhotos);
      if (!value || typeof value !== 'object') return;
      if (typeof value.photo === 'string' && value.photo.trim()) photos.push({ storage_path: value.photo.trim(), position: photos.length });
      Object.entries(value).forEach(([key, child]) => { if (key !== 'photo') collectPhotos(child); });
    };
    collectPhotos(content);
    await syncContentMedia('site_page', 'officials', { galleryImages: photos });
    return content;
}
