import { sqlNow, sqlText, tableRepository } from '../database/tableRepository.js';
import { noteCause } from './diagnostics.js';
import { getCmsPool } from './database.js';
import crypto from 'crypto';
import { audit } from './authorizationService.js';
import { enrichWithPsgc, getLocalGetafePsgc, normalizeName as normalizePsgcName, syncGetafePsgc } from './psgcSyncService.js';
import { cacheService } from './cacheService.js';
import { publicCacheHeaders } from './publicCache.js';
import { createDownloadUrl } from './storage.js';
import { getOfficials, saveOfficials } from '../repositories/officialsRepository.js';
import { getAdminBarangays, getBarangays, patchBarangay, publishBarangayBoundaryDrafts, saveBarangayBoundaryDrafts, saveBarangays } from '../repositories/barangaysRepository.js';
import { decorateLegacyOfficials, getOfficialDirectory, syncLegacyOfficials, syncBarangayTerms, findElectionMatches, connectElectionRecord, disconnectElectionRecord, rejectElectionRecord, refreshElectionRecord, officialsDataQuality, getOfficeholder, createHistoricalOfficeAssignment } from '../repositories/governmentOfficialsRepository.js';
import { getPostgresRuntime } from '../repositories/postgresRuntime.js';
import { sanitizeOfficials, sanitizeBarangays } from './sanitizeHtml.js';
import { toPublicBarangays, toPublicOfficials, toPublicOfficialsDirectory } from './publicApiDtos.js';
import { safeClientError } from './routeHelpers.js';
import { indexNow, sectionPages } from './indexNow.js';

const barangayPages = async () => (await getBarangays()).map(item => ({
  path: `/barangays/${encodeURIComponent(item.id)}`,
  content: [item.name, item.description, item.more_information, item.captain, item.population, item.cover_image, item.coords, item.researchData],
}));
// Barangay officials are listed under their barangay, not in the sitemap.
export const municipalOfficials = directory => (directory?.items || []).filter(item => item.slug && item.jurisdiction?.type !== 'barangay');
const officialPages = async () => {
  const officials = municipalOfficials(await getPublicOfficials());
  return [{ path: '/officials', content: officials.map(item => [item.slug, item.name, item.role]) },
    ...officials.map(item => ({ path: `/officials/${encodeURIComponent(item.slug)}`, content: [item.name, item.role, item.biography] }))];
};

// The same published list the officials pages read.
export const getPublicOfficials = async (status = 'all', barangayId = null) => cacheService.getOrSetStale('officials-directory-public', JSON.stringify({ status, barangayId }), async () => toPublicOfficialsDirectory(await getOfficialDirectory(sanitizeOfficials(await getOfficials()) || {}, { status, barangayId })), { ttlSeconds: 300, staleSeconds: 900 });

// Municipal officials and barangays, including boundaries.
export function registerDirectoryRoutes(app, { admin, permission }) {
  const auditDirectoryAction = async (req, action, targetId, previousValue, nextValue) => {
    const db = await getPostgresRuntime('database');
    await audit(db, req.admin.id, action, 'government_official_assignment', targetId, previousValue, nextValue);
  };

  // Structured assignments use UUID-like IDs. Older CMS payloads can still
  // contain a stable legacy key such as `legacy:mayor:0`; those keys are
  // resolved to the structured assignment by the repository before use.
  const safeOfficialId = value => typeof value === 'string' && /^(?:[a-zA-Z0-9-]{1,128}|legacy:[a-zA-Z][a-zA-Z0-9]*:[0-9]{1,6})$/.test(value) ? value : null;

  app.get('/api/officials/directory', async (req, res) => {
    try {
      const status = ['all', 'current', 'previous', 'future', 'unknown'].includes(req.query.status) ? req.query.status : 'all';
      const barangayId = typeof req.query.barangay === 'string' && /^[a-z0-9-]{1,120}$/i.test(req.query.barangay) ? req.query.barangay : null;
      const directory = await getPublicOfficials(status, barangayId);
      publicCacheHeaders(res, 'officials-directory-public', 300);
      res.json(directory);
    } catch (error) { noteCause(error); console.error('Official directory lookup failed:', error.message); res.status(503).json({ error: 'Officials are temporarily unavailable.' }); }
  });

  app.get('/api/officials', async (req, res) => {
    try {
      const content = await cacheService.getOrSetStale('officials-public', 'public', async () => {
      const content = await decorateLegacyOfficials(sanitizeOfficials(await getOfficials()) || {});
      const groups = ['mayor', 'viceMayor', 'abcPresident', 'sbMembers', 'punongBarangays', 'deptHeads'];
      const refreshPhoto = async (person) => {
        if (!person?.photo || !/^https?:\/\//i.test(person.photo)) return person;
        try {
          const url = new URL(person.photo);
          const marker = '/media/';
          const index = url.pathname.indexOf(marker);
          if (index < 0) return person;
          return { ...person, photo: await createDownloadUrl(url.pathname.slice(index + 1), undefined, undefined, { publicImage: true }) };
        } catch { return person; }
      };
      const refreshStoredPhoto = async (person) => {
        if (!person?.photo || !/^media\/[a-zA-Z0-9_\/-]+\.(?:jpg|png|webp)$/i.test(person.photo)) return refreshPhoto(person);
        try { return { ...person, photo: await createDownloadUrl(person.photo, undefined, undefined, { publicImage: true }) }; }
        catch { return { ...person, photo: '' }; }
      };
      for (const group of groups) {
        if (Array.isArray(content[group])) content[group] = await Promise.all(content[group].map(refreshStoredPhoto));
        else if (content[group]) content[group] = await refreshStoredPhoto(content[group]);
      }
      if (Array.isArray(content.directory?.items)) content.directory.items = await Promise.all(content.directory.items.map(refreshStoredPhoto));
      return toPublicOfficials(content);
      }, { ttlSeconds: 300, staleSeconds: 900 });
      publicCacheHeaders(res, 'officials-public', 300);
      res.json(content);
    } catch (error) { noteCause(error); console.error('Officials lookup failed:', error.message); res.status(503).json({ error: 'Officials are temporarily unavailable.' }); }
  });
  app.put('/api/officials', admin, permission('directory.manage'), async (req, res) => {
    try {
      if (!req.body || typeof req.body !== 'object') return res.status(422).json({ error: 'Invalid officials content.' });
      // `directory` is a read model added to GET responses.  It is never stored
      // back into the legacy CMS document or treated as editor input.
      const { directory: _directory, ...submitted } = req.body;
      const previous = sanitizeOfficials(await getOfficials()) || {};
      const pagesBefore = await indexNow.snapshot(officialPages);
      const saved = await saveOfficials(sanitizeOfficials(submitted));
      await syncLegacyOfficials(saved, req.admin.id);
      await auditDirectoryAction(req, 'OFFICIAL_DIRECTORY_UPDATED', 'officials', previous, saved);
      await cacheService.invalidate('officials-public');
      await cacheService.invalidate('officials-directory-public');
      indexNow.announce(pagesBefore, officialPages);
      res.json(await decorateLegacyOfficials(saved));
    }
    catch (error) { noteCause(error); console.error('Officials update failed:', error.message); res.status(500).json({ error: 'Officials could not be updated.' }); }
  });

  app.get('/api/admin/officials/data-quality', admin, permission('directory.manage'), async (req, res) => {
    try { res.json(await officialsDataQuality()); }
    catch (error) { noteCause(error); console.error('Officials data-quality lookup failed:', error.message); res.status(503).json({ error: 'Officials data quality is temporarily unavailable.' }); }
  });
  app.post('/api/admin/official-assignments', admin, permission('directory.manage'), async (req, res) => {
    try {
      const official = await createHistoricalOfficeAssignment(req.body || {}, req.admin.id);
      await auditDirectoryAction(req, 'HISTORICAL_OFFICIAL_ASSIGNMENT_CREATED', official.id, null, official);
      res.status(201).json(official);
    } catch (error) { noteCause(error); console.error('Historical official assignment creation failed:', error.message); res.status(422).json({ error: safeClientError(error, 'The historical assignment could not be created.') }); }
  });
  app.get('/api/admin/official-assignments/:id/matches', admin, permission('directory.manage'), async (req, res) => {
    try {
      const assignmentId = safeOfficialId(req.params.id); if (!assignmentId) return res.status(422).json({ error: 'Invalid official assignment.' });
      const year = Number(req.query.year); if (!Number.isInteger(year)) return res.status(422).json({ error: 'Enter a valid election year before searching.' });
      res.json(await findElectionMatches(assignmentId, { year }));
    } catch (error) { noteCause(error); console.error('BetterGov match search failed:', error.message); const status = [400, 404, 409, 422].includes(Number(error?.status)) ? error.status : 502; res.status(status).json({ error: safeClientError(error, 'Election records are temporarily unavailable.') }); }
  });
  app.post('/api/admin/official-assignments/:id/connect', admin, permission('directory.manage'), async (req, res) => {
    try {
      const assignmentId = safeOfficialId(req.params.id);
      const { person_id: personId, contest_id: contestId, year } = req.body || {};
      if (!assignmentId || typeof personId !== 'string' || personId.length > 128 || typeof contestId !== 'string' || contestId.length > 255 || !Number.isInteger(Number(year))) return res.status(422).json({ error: 'Choose a valid BetterGov election record.' });
      const previous = await getOfficeholder(assignmentId);
      const official = await connectElectionRecord(assignmentId, { personId, contestId, year: Number(year) }, req.admin.id);
      await auditDirectoryAction(req, 'BETTERGOV_RECORD_CONNECTED', assignmentId, previous, official);
      res.json(official);
    } catch (error) { noteCause(error); console.error('BetterGov record connect failed:', error.message); const status = [400, 404, 409, 422].includes(Number(error?.status)) ? error.status : 422; res.status(status).json({ error: safeClientError(error, 'The election record could not be connected.') }); }
  });
  app.post('/api/admin/official-assignments/:id/refresh', admin, permission('directory.manage'), async (req, res) => {
    try {
      const assignmentId = safeOfficialId(req.params.id); if (!assignmentId) return res.status(422).json({ error: 'Invalid official assignment.' });
      const previous = await getOfficeholder(assignmentId);
      const refreshed = await refreshElectionRecord(assignmentId);
      await auditDirectoryAction(req, refreshed.review_required ? 'BETTERGOV_UPDATE_REVIEW_REQUIRED' : 'BETTERGOV_RECORD_REFRESHED', assignmentId, previous, refreshed.official);
      res.json(refreshed);
    } catch (error) { noteCause(error); console.error('BetterGov refresh failed:', error.message); const status = [400, 404, 409, 422].includes(Number(error?.status)) ? error.status : 502; res.status(status).json({ error: safeClientError(error, 'Election data could not be refreshed.') }); }
  });
  app.post('/api/admin/official-assignments/:id/disconnect', admin, permission('directory.manage'), async (req, res) => {
    try {
      const assignmentId = safeOfficialId(req.params.id); if (!assignmentId) return res.status(422).json({ error: 'Invalid official assignment.' });
      const previous = await getOfficeholder(assignmentId);
      const official = await disconnectElectionRecord(assignmentId);
      await auditDirectoryAction(req, 'BETTERGOV_RECORD_DISCONNECTED', assignmentId, previous, official);
      res.json(official);
    } catch (error) { noteCause(error); console.error('BetterGov disconnect failed:', error.message); const status = [400, 404, 409, 422].includes(Number(error?.status)) ? error.status : 422; res.status(status).json({ error: safeClientError(error, 'The election record could not be disconnected.') }); }
  });
  app.post('/api/admin/official-assignments/:id/reject', admin, permission('directory.manage'), async (req, res) => {
    try {
      const assignmentId = safeOfficialId(req.params.id);
      const { person_id: personId, contest_id: contestId, year } = req.body || {};
      if (!assignmentId || typeof personId !== 'string' || personId.length > 128 || typeof contestId !== 'string' || contestId.length > 255 || !Number.isInteger(Number(year))) return res.status(422).json({ error: 'Choose a valid BetterGov election record.' });
      const previous = await getOfficeholder(assignmentId);
      const official = await rejectElectionRecord(assignmentId, { personId, contestId, year: Number(year) }, req.admin.id);
      await auditDirectoryAction(req, 'BETTERGOV_MATCH_REJECTED', assignmentId, previous, official);
      res.json(official);
    } catch (error) { noteCause(error); console.error('BetterGov match rejection failed:', error.message); const status = [400, 404, 409, 422].includes(Number(error?.status)) ? error.status : 422; res.status(status).json({ error: safeClientError(error, 'The match could not be rejected.') }); }
  });
  app.get('/api/barangays', async (req, res) => {
    try {
      const decorated = await cacheService.getOrSetStale('barangays-public-v3', 'public', async () => {
      const records = sanitizeBarangays(await getBarangays());
      const psgcReferences = await getLocalGetafePsgc();
      const psgcByName = new Map(psgcReferences.map(item => [normalizePsgcName(item.name), item]));
      const psgcByCode = new Map(psgcReferences.filter(item => item.psgcCode).map(item => [String(item.psgcCode), item]));
      const publicRecords = await Promise.all(records.map(async (rawItem) => {
        const psgcReference = (rawItem.psgcCode && psgcByCode.get(String(rawItem.psgcCode))) || psgcByName.get(normalizePsgcName(rawItem.name));
        const item = enrichWithPsgc(rawItem, psgcReference);
        return ({
        ...item,
        slug: item.slug || item.id,
        more_information: item.more_information || '',
        latitude: item.coords?.lat ?? null,
        longitude: item.coords?.lng ?? null,
        punong_barangay: item.captain || '',
        cover_image: /^media\/[a-zA-Z0-9_\/-]+\.(?:jpg|png|webp)$/i.test(item.cover_image || '')
          ? await createDownloadUrl(item.cover_image, undefined, undefined, { publicImage: true })
          : item.cover_image || '',
        captainPhoto: /^media\/[a-zA-Z0-9_\/-]+\.(?:jpg|png|webp)$/i.test(item.captainPhoto || '')
          ? await createDownloadUrl(item.captainPhoto, undefined, undefined, { publicImage: true })
          : item.captainPhoto || '',
      })}));
      return toPublicBarangays(publicRecords);
      }, { ttlSeconds: 300, staleSeconds: 900 });
      publicCacheHeaders(res, 'barangays-public-v3', 60);
      res.json(decorated);
    } catch (error) { noteCause(error); console.error('Barangays lookup failed:', error.message); res.status(503).json({ error: 'Barangays are temporarily unavailable.' }); }
  });
  app.post('/api/admin/psgc/sync', admin, permission('directory.manage'), async (req, res) => {
    const result = await syncGetafePsgc({ force: true });
    if (!result.synced) return res.status(502).json({ error: result.error, requestedVersion: result.requestedVersion, activeVersion: result.activeVersion });
    return res.json({ synced: true, source: 'PSA official release workbook', version: result.version, requestedVersion: result.requestedVersion, activeVersion: result.activeVersion, recordCount: result.recordCount });
  });
  app.put('/api/barangays', admin, permission('directory.manage'), async (req, res) => {
    try {
      if (!Array.isArray(req.body)) return res.status(422).json({ error: 'Invalid barangays content.' });
      const aiGenerations = new Map(req.body.filter(item => item && item.ai_generation_id).map(item => [String(item.id), String(item.ai_generation_id)]));
      const saved = sanitizeBarangays(req.body);
      const pagesBefore = await indexNow.snapshot(barangayPages);
      await saveBarangays(saved);
      const aiPool = await getCmsPool();
      for (const item of saved) {
        const generationId = aiGenerations.get(String(item.id));
        let linked = [];
        if (generationId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(generationId)) {
          linked = await tableRepository(aiPool, 'ai_content_generations').update({ id: generationId, user_id: req.admin.id }, { published_article_id: `barangay:${item.id}`, publication_status: 'published', reviewed_at: sqlText`COALESCE(reviewed_at,CURRENT_TIMESTAMP)`, published_at: sqlNow }, { returning: ['id'] });
        } else {
          linked = await tableRepository(aiPool, 'ai_content_generations').update([{ published_article_id: `barangay:${item.id}` }, sqlText`publication_status<>'published'`], { publication_status: 'published', reviewed_at: sqlText`COALESCE(reviewed_at,CURRENT_TIMESTAMP)`, published_at: sqlNow }, { returning: ['id'] });
        }
        if (linked.length) await tableRepository(aiPool, 'ai_audit_logs').insert({ id: crypto.randomUUID(), user_id: req.admin.id, action: 'ai.content.published', module_key: null, details: JSON.stringify({ source: 'barangay_profile', barangayId: String(item.id), generationId: generationId || linked[0].id }), ip_address: req.ip || '' });
      }
      await syncBarangayTerms(saved, req.admin.id);
      await auditDirectoryAction(req, 'BARANGAY_OFFICIAL_TERMS_UPDATED', 'barangays', null, saved.map(item => ({ id: item.id, captain: item.captain, termStart: item.termStart || null, termEnd: item.termEnd || null })));
      await cacheService.invalidate('barangays-public-v3');
      await cacheService.invalidate('officials-public');
      await cacheService.invalidate('officials-directory-public');
      indexNow.announce(pagesBefore, barangayPages, sectionPages);
      res.set('Cache-Control', 'no-store, max-age=0');
      const decorated = await Promise.all(saved.map(async (item) => ({
        ...item,
        slug: item.slug || item.id,
        more_information: item.more_information || '',
        latitude: item.coords?.lat ?? null,
        longitude: item.coords?.lng ?? null,
        punong_barangay: item.captain || '',
        cover_image_path: item.cover_image || '',
        cover_image: /^media\/[a-zA-Z0-9_\/-]+\.(?:jpg|png|webp)$/i.test(item.cover_image || '')
          ? await createDownloadUrl(item.cover_image)
          : item.cover_image || '',
      })));
      res.json(decorated);
    }
    catch (error) { noteCause(error); console.error('Barangays update failed:', error.message); res.status(500).json({ error: 'Barangays could not be updated.' }); }
  });

  app.get('/api/admin/barangays', admin, permission('directory.manage'), async (_req, res) => {
    try {
      const records = await getAdminBarangays();
      const decorated = await Promise.all(records.map(decorateAdminBarangay));
      res.set('Cache-Control', 'no-store, max-age=0').json(decorated);
    }
    catch (error) { noteCause(error); console.error('Admin barangays lookup failed:', error.message); res.status(503).json({ error: 'Barangay records are temporarily unavailable.' }); }
  });

  async function decorateAdminBarangay(item) {
    const coverPath = item.cover_image || '';
    let coverImage = coverPath;
    if (/^media\/[a-zA-Z0-9_\/-]+\.(?:jpg|png|webp)$/i.test(coverPath)) {
      try { coverImage = await createDownloadUrl(coverPath); }
      catch (error) { console.error('Barangay image preview URL could not be created:', error.message); }
    }
    const captainPhotoPath = item.captainPhoto || '';
    let captainPhotoPreview = captainPhotoPath;
    if (/^media\/[a-zA-Z0-9_\/-]+\.(?:jpg|png|webp)$/i.test(captainPhotoPath)) {
      try { captainPhotoPreview = await createDownloadUrl(captainPhotoPath); }
      catch (error) { noteCause(error); console.error('Barangay official photo preview URL could not be created:', error.message); }
    }
    return { ...item, cover_image_path: coverPath, cover_image: coverImage, captainPhoto_path: captainPhotoPath, captainPhoto_preview: captainPhotoPreview };
  }

  app.patch('/api/barangays/:id', admin, permission('directory.manage'), async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const { patch, version } = req.body || {};
      if (!id || id.length > 128 || !patch || typeof patch !== 'object' || Array.isArray(patch) || typeof version !== 'string' || !/^[a-f0-9]{64}$/i.test(version)) return res.status(422).json({ error: 'A barangay update and current record version are required.' });
      const allowed = new Set(['name','captain','captainPhoto','captainDetails','termStart','termEnd','population','description','more_information','coords','cover_image','cover_image_alt','researchData','ai_generation_id']);
      const keys = Object.keys(patch);
      if (!keys.length || keys.some(key => !allowed.has(key))) return res.status(422).json({ error: 'The barangay update contains unsupported fields.' });
      if (Object.hasOwn(patch, 'name') && (typeof patch.name !== 'string' || !patch.name.trim() || patch.name.trim().length > 120)) return res.status(422).json({ error: 'Enter a barangay name of 1 to 120 characters.' });
      if (Object.hasOwn(patch, 'captain') && (typeof patch.captain !== 'string' || patch.captain.trim().length > 160)) return res.status(422).json({ error: 'Enter a Punong Barangay name of up to 160 characters.' });
      if (Object.hasOwn(patch, 'captainPhoto') && (typeof patch.captainPhoto !== 'string' || patch.captainPhoto.length > 2048 || (patch.captainPhoto && !/^(?:https?:\/\/[^"'<>\s]+|\/(?!\/)[^"'<>\s]*|media\/[a-zA-Z0-9_\/-]+\.(?:jpg|png|webp))$/i.test(patch.captainPhoto)))) return res.status(422).json({ error: 'Choose a valid official photo.' });
      if (Object.hasOwn(patch, 'population') && patch.population !== '' && (!Number.isSafeInteger(Number(patch.population)) || Number(patch.population) < 0)) return res.status(422).json({ error: 'Population must be a non-negative whole number.' });
      const validDateOnly = value => { if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const date = new Date(`${value}T00:00:00Z`); return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value; };
      for (const field of ['termStart','termEnd']) if (Object.hasOwn(patch, field) && patch[field] && !validDateOnly(patch[field])) return res.status(422).json({ error: 'Barangay term dates must use valid calendar dates.' });
      if (Object.hasOwn(patch, 'coords') && patch.coords !== null && (!patch.coords || typeof patch.coords !== 'object' || Array.isArray(patch.coords) || !Number.isFinite(Number(patch.coords.lat)) || Number(patch.coords.lat) < -90 || Number(patch.coords.lat) > 90 || !Number.isFinite(Number(patch.coords.lng)) || Number(patch.coords.lng) < -180 || Number(patch.coords.lng) > 180)) return res.status(422).json({ error: 'Barangay coordinates must use valid WGS84 latitude and longitude.' });
      const safePatch = sanitizeBarangays([{ ...patch }])[0];
      if (Object.hasOwn(patch, 'name')) safePatch.name = patch.name.trim();
      if (Object.hasOwn(patch, 'captain')) safePatch.captain = patch.captain.trim();
      for (const key of ['more_information','captainDetails','cover_image','cover_image_alt','captainPhoto']) if (!Object.hasOwn(patch, key)) delete safePatch[key];
      delete safePatch.captainPhoto_path;
      delete safePatch.captainPhoto_preview;
      for (const [key, limit] of [['description', 5000],['more_information', 50000],['captainDetails', 10000],['cover_image_alt', 255]]) if (Object.hasOwn(patch, key) && (typeof patch[key] !== 'string' || patch[key].length > limit)) return res.status(422).json({ error: `The ${key.replaceAll('_',' ')} field is invalid or too long.` });
      if (Object.hasOwn(patch, 'researchData') && (!patch.researchData || typeof patch.researchData !== 'object' || Array.isArray(patch.researchData) || JSON.stringify(patch.researchData).length > 1_000_000)) return res.status(422).json({ error: 'Sourced profile data must be an object smaller than 1 MB.' });
      const geographic = patch.researchData?.geographic;
      if (geographic?.status === 'verified' && geographic.boundaryGeoJson && !validBarangayBoundary(geographic.boundaryGeoJson)) return res.status(422).json({ error: 'Publish a valid Polygon or MultiPolygon boundary in WGS84 coordinates.' });
      if (geographic?.coordinates && (!Number.isFinite(Number(geographic.coordinates.lat)) || Number(geographic.coordinates.lat) < -90 || Number(geographic.coordinates.lat) > 90 || !Number.isFinite(Number(geographic.coordinates.lng)) || Number(geographic.coordinates.lng) < -180 || Number(geographic.coordinates.lng) > 180)) return res.status(422).json({ error: 'Boundary coordinates must be valid WGS84 latitude and longitude.' });
      const pagesBefore = await indexNow.snapshot(barangayPages);
      const updated = await patchBarangay(id, safePatch, version);
      indexNow.announce(pagesBefore, barangayPages);
      if (typeof patch.ai_generation_id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(patch.ai_generation_id)) try {
        const aiPool = await getCmsPool();
        const linked = await tableRepository(aiPool, 'ai_content_generations').update({ id: patch.ai_generation_id, user_id: req.admin.id }, { published_article_id: `barangay:${updated.id}`, publication_status: 'published', reviewed_at: sqlText`COALESCE(reviewed_at,CURRENT_TIMESTAMP)`, published_at: sqlNow }, { returning: ['id'] });
        if (linked.length) await tableRepository(aiPool, 'ai_audit_logs').insert({ id: crypto.randomUUID(), user_id: req.admin.id, action: 'ai.content.published', module_key: null, details: JSON.stringify({ source: 'barangay_profile', barangayId: String(updated.id), generationId: patch.ai_generation_id }), ip_address: req.ip || '' });
      } catch (error) { console.error('Barangay AI publication link failed:', error.message); }
      try { await syncBarangayTerms([updated], req.admin.id); } catch (error) { console.error('Barangay official term sync failed:', error.message); }
      try { await auditDirectoryAction(req, 'BARANGAY_UPDATED', id, null, { fields: keys }); } catch (error) { noteCause(error); console.error('Barangay update audit failed:', error.message); }
      await cacheService.invalidate('barangays-public-v3');
      await cacheService.invalidate('officials-public');
      await cacheService.invalidate('officials-directory-public');
      const decorated = { ...(await decorateAdminBarangay(updated)), slug: updated.slug || updated.id, more_information: updated.more_information || '', latitude: updated.coords?.lat ?? null, longitude: updated.coords?.lng ?? null, punong_barangay: updated.captain || '' };
      res.set('Cache-Control', 'no-store, max-age=0').json(decorated);
    } catch (error) { noteCause(error); console.error('Barangay update failed:', error.message); res.status(error.status || 500).json({ error: error.status ? error.message : 'Barangay changes could not be saved.' }); }
  });

  function validBarangayBoundary(value) {
    if (!value || typeof value !== 'object') return false;
    if (value.type === 'Feature') return validBarangayBoundary(value.geometry);
    if (value.type === 'FeatureCollection') return Array.isArray(value.features) && value.features.length > 0 && value.features.length <= 100 && value.features.every(feature => feature?.type === 'Feature' && validBarangayBoundary(feature.geometry));
    if (!['Polygon','MultiPolygon'].includes(value.type) || !Array.isArray(value.coordinates)) return false;
    const polygons = value.type === 'Polygon' ? [value.coordinates] : value.coordinates;
    let positions = 0;
    for (const polygon of polygons) {
      if (!Array.isArray(polygon) || !polygon.length) return false;
      for (const ring of polygon) {
        if (!Array.isArray(ring) || ring.length < 4) return false;
        for (const position of ring) {
          if (!Array.isArray(position) || position.length < 2 || position.length > 3 || !position.every(Number.isFinite) || position[0] < -180 || position[0] > 180 || position[1] < -90 || position[1] > 90) return false;
          positions += 1;
        }
        const first = ring[0], last = ring.at(-1);
        if (first[0] !== last[0] || first[1] !== last[1]) return false;
      }
    }
    return positions <= 250_000;
  }

  app.post('/api/admin/barangays/boundary-drafts', admin, permission('directory.manage'), async (req, res) => {
    try {
      const { boundaries, versions } = req.body || {};
      if (!Array.isArray(boundaries) || !boundaries.length || boundaries.length > 200 || !versions || typeof versions !== 'object' || Array.isArray(versions)) return res.status(422).json({ error: 'Choose matched barangay boundaries to save as drafts.' });
      if (new Set(boundaries.map(item => String(item?.id || ''))).size !== boundaries.length) return res.status(422).json({ error: 'A barangay appears more than once in this boundary import.' });
      for (const boundary of boundaries) {
        if (!boundary || typeof boundary.id !== 'string' || boundary.id.length > 128 || typeof boundary.source !== 'string' || boundary.source.length > 255 || !Number.isFinite(Date.parse(boundary.importedAt)) || !validBarangayBoundary(boundary.geometry) || JSON.stringify(boundary.geometry).length > 20_000_000 || !/^[a-f0-9]{64}$/i.test(String(versions[boundary.id] || ''))) return res.status(422).json({ error: 'A boundary, geometry, or version is invalid.' });
      }
      const records = await saveBarangayBoundaryDrafts(boundaries, versions);
      await cacheService.invalidate('barangays-public-v3');
      try { await auditDirectoryAction(req, 'BARANGAY_BOUNDARIES_SAVED_AS_DRAFT', 'barangays', null, { count: boundaries.length, ids: boundaries.map(item => item.id) }); } catch (error) { noteCause(error); console.error('Barangay boundary draft audit failed:', error.message); }
      res.set('Cache-Control', 'no-store, max-age=0').json(records);
    } catch (error) { noteCause(error); console.error('Barangay boundary drafts save failed:', error.message); res.status(error.status || 500).json({ error: error.status ? error.message : 'Boundary drafts could not be saved.' }); }
  });

  app.post('/api/admin/barangays/boundaries/publish', admin, permission('directory.manage'), async (req, res) => {
    try {
      const { items } = req.body || {};
      if (!Array.isArray(items) || !items.length || items.length > 200) return res.status(422).json({ error: 'Select between 1 and 200 barangay boundary drafts to publish.' });
      if (new Set(items.map(item => String(item?.id || ''))).size !== items.length) return res.status(422).json({ error: 'A barangay appears more than once in this review.' });
      if (items.some(item => !item || typeof item.id !== 'string' || item.id.length > 128 || !/^[a-f0-9]{64}$/i.test(String(item.version || '')))) return res.status(422).json({ error: 'A selected barangay or review version is invalid. Reload the draft list and try again.' });

      const currentRecords = await getAdminBarangays();
      for (const item of items) {
        const current = currentRecords.find(record => String(record.id) === item.id);
        const geographic = current?.researchData?.geographic;
        if (!current || current._version !== item.version) return res.status(409).json({ error: `${current?.name || 'A selected barangay'} changed since this review was opened. Reload and review the latest draft.` });
        if (!geographic?.draftBoundaryGeoJson || !validBarangayBoundary(geographic.draftBoundaryGeoJson) || !String(geographic.draftBoundarySource || '').trim()) return res.status(422).json({ error: `${current.name} does not have a valid boundary draft and source ready to publish.` });
      }

      const updated = await publishBarangayBoundaryDrafts(items);
      await cacheService.invalidate('barangays-public-v3');
      for (const item of items) {
        try { await auditDirectoryAction(req, 'BARANGAY_BOUNDARY_PUBLISHED', item.id, null, { status: 'verified', bulk: true }); }
        catch (error) { noteCause(error); console.error('Bulk barangay boundary publish audit failed:', error.message); }
      }
      const decorated = await Promise.all(updated.map(async record => ({ ...(await decorateAdminBarangay(record)), slug: record.slug || record.id })));
      res.set('Cache-Control', 'no-store, max-age=0').json(decorated);
    } catch (error) { noteCause(error); console.error('Bulk barangay boundary publish failed:', error.message); res.status(error.status || 500).json({ error: error.status ? error.message : 'The selected boundaries could not be published.' }); }
  });

  app.post('/api/admin/barangays/:id/boundary/publish', admin, permission('directory.manage'), async (req, res) => {
    try {
      const records = await getAdminBarangays();
      const current = records.find(item => String(item.id) === String(req.params.id));
      const geographic = current?.researchData?.geographic;
      if (!current) return res.status(404).json({ error: 'Barangay not found.' });
      if (req.body?.version !== current._version) return res.status(409).json({ error: 'This boundary changed since you reviewed it. Reload the barangay and review the latest draft.' });
      if (!geographic?.draftBoundaryGeoJson || !validBarangayBoundary(geographic.draftBoundaryGeoJson)) return res.status(422).json({ error: 'Review and save a valid boundary draft before publishing.' });
      if (!String(geographic.draftBoundarySource || '').trim()) return res.status(422).json({ error: 'Add the boundary source before publishing this draft.' });
      const publishedAt = new Date().toISOString();
      const nextGeographic = { ...geographic, boundaryGeoJson: geographic.draftBoundaryGeoJson, source: geographic.draftBoundarySource || geographic.source || '', sourceAttributes: geographic.draftBoundarySourceAttributes || geographic.sourceAttributes || {}, status: 'verified', mapVisible: true, lastVerifiedAt: publishedAt.slice(0, 10), publishedAt };
      delete nextGeographic.draftBoundaryGeoJson; delete nextGeographic.draftBoundarySource; delete nextGeographic.draftBoundarySourceAttributes; delete nextGeographic.draftBoundaryImportedAt;
      const updated = await patchBarangay(current.id, { researchData: { ...current.researchData, geographic: nextGeographic } }, current._version);
      try { await auditDirectoryAction(req, 'BARANGAY_BOUNDARY_PUBLISHED', current.id, { status: geographic.status, source: geographic.source || '' }, { status: 'verified', source: nextGeographic.source }); } catch (error) { noteCause(error); console.error('Barangay boundary publish audit failed:', error.message); }
      await cacheService.invalidate('barangays-public-v3');
      res.set('Cache-Control', 'no-store, max-age=0').json({ ...(await decorateAdminBarangay(updated)), slug: updated.slug || updated.id });
    } catch (error) { noteCause(error); console.error('Barangay boundary publish failed:', error.message); res.status(error.status || 500).json({ error: error.status ? error.message : 'Boundary could not be published.' }); }
  });

  app.post('/api/admin/barangays/:id/boundary-draft/discard', admin, permission('directory.manage'), async (req, res) => {
    try {
      const records = await getAdminBarangays();
      const current = records.find(item => String(item.id) === String(req.params.id));
      const geographic = current?.researchData?.geographic;
      if (!current) return res.status(404).json({ error: 'Barangay not found.' });
      if (req.body?.version !== current._version) return res.status(409).json({ error: 'This boundary changed since you reviewed it. Reload the barangay and review the latest draft.' });
      if (!geographic?.draftBoundaryGeoJson) return res.status(409).json({ error: 'This barangay has no boundary draft to discard.' });
      const nextGeographic = { ...geographic };
      delete nextGeographic.draftBoundaryGeoJson; delete nextGeographic.draftBoundarySource; delete nextGeographic.draftBoundarySourceAttributes; delete nextGeographic.draftBoundaryImportedAt;
      nextGeographic.status = geographic.boundaryGeoJson ? 'verified' : 'draft';
      const updated = await patchBarangay(current.id, { researchData: { ...current.researchData, geographic: nextGeographic } }, current._version);
      try { await auditDirectoryAction(req, 'BARANGAY_BOUNDARY_DRAFT_DISCARDED', current.id, { status: geographic.status }, { status: nextGeographic.status }); } catch (error) { noteCause(error); console.error('Barangay boundary discard audit failed:', error.message); }
      await cacheService.invalidate('barangays-public-v3');
      res.set('Cache-Control', 'no-store, max-age=0').json({ ...(await decorateAdminBarangay(updated)), slug: updated.slug || updated.id });
    } catch (error) { noteCause(error); console.error('Barangay boundary draft discard failed:', error.message); res.status(error.status || 500).json({ error: error.status ? error.message : 'Boundary draft could not be discarded.' }); }
  });
}
