import { tableRepository } from '../database/tableRepository.js';
import crypto from 'node:crypto';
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
          // Getafe's municipality-wide postal code is 6334. Keep older saved
          // PhilAtlas snapshots from overriding the corrected municipal code.
          philAtlas: { ...philAtlas.philAtlas, ...(researchData.philAtlas || {}), postalCode: '6334' },
          sources: [...new Map(sources.filter(source => source?.url).map(source => [source.url, source])).values()],
        },
      };
    });
    const additionalRecords = records.filter(record => !matchedRecords.has(record));
    return [...officialRecords, ...additionalRecords];
};
export async function getBarangays(poolFactory = getCmsPool) {
    const pool = await poolFactory();
    const rows = await tableRepository(pool, 'site_pages').find({ select: ['content'], where: { slug: 'barangays' } });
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

const versionOf = record => crypto.createHash('sha256').update(JSON.stringify(record)).digest('hex');

async function readLockedRecords(connection) {
  await connection.execute('SELECT pg_advisory_xact_lock(hashtext(?))', ['site-page:barangays']);
  const rows = await tableRepository(connection, 'site_pages').find({ select: ['content'], where: { slug: 'barangays' }, lock: true });
  if (!rows[0]) return completeDirectory([]);
  const content = typeof rows[0].content === 'string' ? JSON.parse(rows[0].content) : rows[0].content;
  return completeDirectory(normalizeRecords(content));
}

async function writeRecords(connection, records) {
  await connection.execute(
    'INSERT INTO site_pages (slug,content,updated_at) VALUES (?,?,CURRENT_TIMESTAMP) ON CONFLICT (slug) DO UPDATE SET content=EXCLUDED.content,updated_at=EXCLUDED.updated_at',
    ['barangays', JSON.stringify(records)],
  );
}

export async function getAdminBarangays(poolFactory = getCmsPool) {
  const records = await getBarangays(poolFactory);
  return records.map(record => ({ ...record, _version: versionOf(record) }));
}

export async function patchBarangay(id, patch, expectedVersion, poolFactory = getCmsPool) {
  const pool = await poolFactory();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const records = await readLockedRecords(connection);
    const index = records.findIndex(record => String(record.id) === String(id));
    if (index < 0) throw Object.assign(new Error('Barangay not found.'), { status: 404 });
    const current = records[index];
    if (!expectedVersion || versionOf(current) !== expectedVersion) throw Object.assign(new Error('This barangay changed since you opened it. Reload it and try again.'), { status: 409 });
    const updated = { ...current, ...patch };
    const previousGeometry = current.researchData?.geographic;
    const nextGeometry = updated.researchData?.geographic;
    if (previousGeometry?.boundaryGeoJson && nextGeometry?.boundaryGeoJson && JSON.stringify(previousGeometry.boundaryGeoJson) !== JSON.stringify(nextGeometry.boundaryGeoJson)) {
      const history = Array.isArray(nextGeometry.boundaryHistory) ? nextGeometry.boundaryHistory : [];
      updated.researchData = { ...updated.researchData, geographic: { ...nextGeometry, boundaryHistory: [...history, { geometry: previousGeometry.boundaryGeoJson, source: previousGeometry.source || '', publishedAt: previousGeometry.publishedAt || null, archivedAt: new Date().toISOString() }].slice(-10) } };
    }
    records[index] = updated;
    await writeRecords(connection, records);
    await connection.commit();
    if (Object.hasOwn(patch, 'cover_image') || Object.hasOwn(patch, 'cover_image_alt')) {
      try {
        await syncContentMedia('site_page', 'barangays', {
          galleryImages: records.filter(item => item?.cover_image).map((item, position) => ({ storage_path: item.cover_image, position, alt: item.cover_image_alt || '' })),
        });
      } catch (error) { console.error('Barangay cover image references could not be synchronized:', error.message); }
    }
    return { ...updated, _version: versionOf(updated) };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
}

export async function saveBarangayBoundaryDrafts(boundaries, expectedVersions = {}, poolFactory = getCmsPool) {
  const pool = await poolFactory();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const records = await readLockedRecords(connection);
    const byId = new Map(records.map((record, index) => [String(record.id), index]));
    for (const boundary of boundaries) {
      const index = byId.get(String(boundary.id));
      if (index === undefined) throw Object.assign(new Error('A matched barangay no longer exists. Reload the directory and retry.'), { status: 409 });
      const current = records[index];
      const expected = expectedVersions[String(boundary.id)];
      if (!expected || versionOf(current) !== expected) throw Object.assign(new Error(`${current.name} changed since this import was prepared. Reload and retry.`), { status: 409 });
      const researchData = current.researchData && typeof current.researchData === 'object' ? current.researchData : {};
      const geographic = researchData.geographic && typeof researchData.geographic === 'object' ? researchData.geographic : {};
      records[index] = {
        ...current,
        researchData: { ...researchData, geographic: { ...geographic, draftBoundaryGeoJson: boundary.geometry, draftBoundarySource: boundary.source, draftBoundarySourceAttributes: boundary.sourceAttributes || {}, draftBoundaryImportedAt: boundary.importedAt, status: geographic.status === 'verified' && geographic.boundaryGeoJson ? 'verified' : 'draft' } },
      };
    }
    await writeRecords(connection, records);
    await connection.commit();
    return records.map(record => ({ ...record, _version: versionOf(record) }));
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
}

export async function publishBarangayBoundaryDrafts(selections, poolFactory = getCmsPool) {
  const pool = await poolFactory();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const records = await readLockedRecords(connection);
    const byId = new Map(records.map((record, index) => [String(record.id), index]));
    const publishedAt = new Date().toISOString();
    for (const selection of selections) {
      const id = String(selection.id);
      const index = byId.get(id);
      if (index === undefined) throw Object.assign(new Error('A selected barangay no longer exists. Reload the draft list and try again.'), { status: 409 });
      const current = records[index];
      if (!selection.version || versionOf(current) !== selection.version) throw Object.assign(new Error(`${current.name} changed since it was selected. Reload the draft list and review it again.`), { status: 409 });
      const researchData = current.researchData && typeof current.researchData === 'object' ? current.researchData : {};
      const geographic = researchData.geographic && typeof researchData.geographic === 'object' ? researchData.geographic : {};
      if (!geographic.draftBoundaryGeoJson || !String(geographic.draftBoundarySource || '').trim()) throw Object.assign(new Error(`${current.name} no longer has a publishable boundary draft.`), { status: 409 });
      let nextGeographic = {
        ...geographic,
        boundaryGeoJson: geographic.draftBoundaryGeoJson,
        source: geographic.draftBoundarySource,
        sourceAttributes: geographic.draftBoundarySourceAttributes || geographic.sourceAttributes || {},
        status: 'verified',
        mapVisible: true,
        lastVerifiedAt: publishedAt.slice(0, 10),
        publishedAt,
      };
      delete nextGeographic.draftBoundaryGeoJson;
      delete nextGeographic.draftBoundarySource;
      delete nextGeographic.draftBoundarySourceAttributes;
      delete nextGeographic.draftBoundaryImportedAt;
      const oldBoundary = geographic.boundaryGeoJson;
      if (oldBoundary && JSON.stringify(oldBoundary) !== JSON.stringify(nextGeographic.boundaryGeoJson)) {
        const history = Array.isArray(nextGeographic.boundaryHistory) ? nextGeographic.boundaryHistory : [];
        nextGeographic = {
          ...nextGeographic,
          boundaryHistory: [...history, {
            geometry: oldBoundary,
            source: geographic.source || '',
            publishedAt: geographic.publishedAt || null,
            archivedAt: publishedAt,
          }].slice(-10),
        };
      }
      records[index] = { ...current, researchData: { ...researchData, geographic: nextGeographic } };
    }
    await writeRecords(connection, records);
    await connection.commit();
    return records.map(record => ({ ...record, _version: versionOf(record) }));
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
}
