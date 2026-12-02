import { getCmsPool } from '../services/database.js';
import { syncContentMedia } from './contentMediaRepository.js';
import { GETAFE_BARANGAY_DIRECTORY } from '../data/getafeBarangayDirectory.js';
import { GETAFE_PHILATLAS_PROFILES } from '../data/getafePhilAtlasProfiles.js';
const normalizeRecords = items => {
  if (!Array.isArray(items)) throw new Error('Invalid saved barangay content.');
  return items.map(({ details, ...record }) => ({ ...record, more_information: record.more_information ?? details ?? '', cover_image: record.cover_image || record.heroImage || '', cover_image_alt: record.cover_image_alt || '' }));
};
const normalizeName = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('en').replace(/[^a-z0-9]+/g, ' ').trim();
const completeDirectory = records => {
    const matchedRecords = new Set();
    const officialRecords = GETAFE_BARANGAY_DIRECTORY.map(official => {
      // Names are editable in the admin portal, so they cannot identify a
      // saved record reliably. Match stable identifiers before falling back
      // to the original name for older records without IDs/codes.
      const configured = records.find(record => record.id && String(record.id) === String(official.id))
        || records.find(record => record.psgcCode && String(record.psgcCode) === String(official.psgcCode))
        || records.find(record => record.slug && String(record.slug) === String(official.slug || official.id))
        || records.find(record => normalizeName(record.name) === normalizeName(official.name));
      if (configured) matchedRecords.add(configured);
      const philAtlas = GETAFE_PHILATLAS_PROFILES[official.slug || official.id];
      const base = configured
        ? { ...official, ...configured, id: configured.id || official.id, slug: configured.slug || configured.id || official.slug, psgcCode: configured.psgcCode || official.psgcCode }
        : { ...official };
      if (!philAtlas) return base;
      const researchData = base.researchData && typeof base.researchData === 'object' ? base.researchData : {};
      const sources = [...(Array.isArray(researchData.sources) ? researchData.sources : []), ...(Array.isArray(philAtlas.sources) ? philAtlas.sources : [])];
      return {
        ...base,
        researchData: {
          ...philAtlas,
          ...researchData,
          philAtlas: { ...philAtlas.philAtlas, ...(researchData.philAtlas || {}) },
          sources: [...new Map(sources.filter(source => source?.url).map(source => [source.url, source])).values()],
        },
      };
    });
    const additionalRecords = records.filter(record => !matchedRecords.has(record));
    return [...officialRecords, ...additionalRecords];
};
export async function getBarangays(poolFactory = getCmsPool) {
    const pool = await poolFactory();
    const [rows] = await pool.execute('SELECT content FROM site_pages WHERE slug = ?', ['barangays']);
    if (!rows[0]) return completeDirectory([]);
    try {
      const saved = typeof rows[0].content === 'string' ? JSON.parse(rows[0].content) : rows[0].content;
      return completeDirectory(normalizeRecords(saved));
    } catch (error) {
      throw new Error('Saved barangay content is invalid.', { cause: error });
    }
}
export async function saveBarangays(content) {
    const pool = await getCmsPool();
    await pool.execute('INSERT INTO site_pages (slug, content, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP) ON CONFLICT (slug) DO UPDATE SET content=EXCLUDED.content, updated_at=EXCLUDED.updated_at', ['barangays', JSON.stringify(content)]);
    await syncContentMedia('site_page', 'barangays', {
      galleryImages: (Array.isArray(content) ? content : []).filter((item) => item?.cover_image).map((item, position) => ({ storage_path: item.cover_image, position, alt: item.cover_image_alt || '' })),
    });
    return content;
}
