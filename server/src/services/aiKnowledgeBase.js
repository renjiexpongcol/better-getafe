import { sqlIncrement, sqlNow, sqlText, tableRepository } from '../database/tableRepository.js';
import crypto from 'node:crypto';
import { openAiClient } from './openAiClient.js';
import { getCmsPool } from './database.js';
import { openAiApiKey, isAiOperationEnabled } from './aiManagement.js';
import { getNewsArticles } from '../repositories/newsRepository.js';
import { findDepartment, listDepartments } from '../repositories/departmentsRepository.js';
import { getBarangays } from '../repositories/barangaysRepository.js';
import { managedContentRepository } from '../repositories/managedContentRepository.js';
import { EserviceEngine } from './eserviceEngine.js';
import { publicService } from './eservicePresentation.js';
import { statisticsService } from './statisticsService.js';
import { toPublicBarangays } from './publicApiDtos.js';
import { dependencyReason } from './startupDiagnostics.js';
import {recoveryJobsAllowed} from '../database/workerRecovery.js';
import { expandKnowledgeRebuild } from './knowledgeRebuild.js';
import { placeRecordRelevant } from './assistantSourceSites.js';

const serviceEngine = new EserviceEngine();
const contentRepository = managedContentRepository();
let publicServiceCatalogCache = [];
let publicServiceCatalogCacheUntil = 0;
let publicServiceCatalogLoading;
const EMBEDDING_MODEL = 'text-embedding-3-small';
const CHUNK_SIZE = 2400;
const MAX_CHUNKS = 12;
const SOURCE_LABELS = Object.freeze({
  published_news_updates: 'Published News & Updates',
  published_events_meetings: 'Published Events & Meetings',
  municipal_services: 'Municipal Services',
  municipal_departments: 'Municipal Offices',
  barangay_profiles: 'Barangay Profiles',
  public_open_data: 'Public Open Data',
  geo_municipal_data: 'Published Municipal Geographic Data',
  official_faqs: 'Official FAQs',
  ordinances_resolutions: 'Ordinances & Resolutions',
  approved_municipal_documents: 'Approved Municipal Documents',
  official_forms: 'Official Downloadable Forms',
  approved_website_pages: 'Approved Website Pages',
});

const strip = value => String(value ?? '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/\s+/g, ' ').trim();
function flatten(value, depth = 0) {
  if (depth > 6 || value == null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return strip(value);
  if (Array.isArray(value)) return value.map(item => flatten(item, depth + 1)).filter(Boolean).join(' ');
  if (typeof value === 'object') return Object.entries(value).filter(([key]) => !/password|secret|token|private|internal|personal|resident|employee|auth/i.test(key)).map(([, item]) => flatten(item, depth + 1)).filter(Boolean).join(' ');
  return '';
}

function publicRecord(sourceKey, sourceRecordId, title, content, sourceUrl, sourceModule) {
  const safeTitle = strip(title).slice(0, 500);
  const safeContent = strip(content).slice(0, 24000);
  // A portal path, or the publisher's own https page for an imported record.
  const requestedUrl = String(sourceUrl || '').trim();
  const safeUrl = requestedUrl.length <= 1000 && (/^\/(?![/\\])/.test(requestedUrl) || /^https:\/\/[^\s]+$/i.test(requestedUrl)) ? requestedUrl : '/';
  if (!safeTitle || !safeContent) return null;
  return { sourceKey, sourceRecordId: String(sourceRecordId), title: safeTitle, content: safeContent, sourceUrl: safeUrl, sourceModule, visibility: 'public', publicationStatus: 'published', approved: true };
}

function listFrom(value, keys = ['items', 'datasets', 'topics', 'results']) {
  const data = value?.data ?? value ?? {};
  if (Array.isArray(data)) return data;
  for (const key of keys) if (Array.isArray(data[key])) return data[key];
  return [];
}

async function searchLivePublicServices(tokens) {
  if (!tokens.length) return [];
  const pool = await getCmsPool();
  const policies = await tableRepository(pool, 'ai_knowledge_sources').find({ select: ['enabled', 'approved', 'visibility'], where: { source_key: 'municipal_services' } });
  const policy = policies[0];
  if (!policy?.enabled || !policy.approved || policy.visibility !== 'public') return [];

  if (Date.now() >= publicServiceCatalogCacheUntil) {
    if (!publicServiceCatalogLoading) {
      publicServiceCatalogLoading = serviceEngine.catalog()
        .then(services => services.map(service => {
          const safe = publicService(service);
          return publicRecord('municipal_services', safe.id, safe.name, flatten(safe), `/services/e-services/${encodeURIComponent(safe.slug)}`, 'services');
        }).filter(Boolean))
        .then(records => {
          publicServiceCatalogCache = records;
          publicServiceCatalogCacheUntil = Date.now() + 30_000;
          return records;
        })
        .finally(() => { publicServiceCatalogLoading = null; });
    }
    await publicServiceCatalogLoading;
  }

  const variants = token => token === 'apply' || token === 'applied'
    ? ['apply','application','applying','file']
    : token === 'permit' ? ['permit','permits','permitting','licence','license']
      : token === 'business' ? ['business','businesses'] : [token];
  const terms = [...new Set(tokens.flatMap(variants))];
  return publicServiceCatalogCache.map(record => {
    const title = `${record.title} ${record.sourceUrl}`.toLocaleLowerCase();
    const content = record.content.toLocaleLowerCase();
    const titleHits = terms.filter(term => title.includes(term));
    const contentHits = terms.filter(term => content.includes(term));
    const matched = new Set([...titleHits, ...contentHits]);
    if (!matched.size || (!titleHits.length && contentHits.length < 2)) return null;
    return { record, score: titleHits.length * 4 + contentHits.length };
  }).filter(Boolean).sort((a,b) => b.score - a.score || a.record.title.localeCompare(b.record.title)).slice(0,5).map(item => item.record);
}

async function sourceRecords(sourceKey, recordId = null) {
  const records = [];
  if (['published_news_updates', 'published_events_meetings'].includes(sourceKey)) {
    let articles;
    if (recordId && recordId !== '*') {
      const pool = await getCmsPool();
      const rows = await tableRepository(pool, 'news').find({ select: ['id', 'title', 'slug', 'excerpt', 'content', 'content_type', 'status', 'published_at'], where: { id: recordId } });
      articles = rows;
    } else articles = await getNewsArticles();
    for (const item of articles) {
      const isEvent = ['event', 'meeting'].includes(item.content_type);
      if ((sourceKey === 'published_events_meetings') !== isEvent || item.status !== 'published' || (item.published_at && new Date(item.published_at) > new Date())) continue;
      records.push(publicRecord(sourceKey, item.id, item.title, [item.excerpt, item.content].join('\n'), isEvent ? '/events' : `/news/${encodeURIComponent(item.slug)}`, 'news'));
    }
  } else if (sourceKey === 'municipal_services') {
    const services = recordId && recordId !== '*' ? [await serviceEngine.configuration(recordId).catch(error => { if (error?.status === 404) return null; throw error; })].filter(Boolean) : await serviceEngine.catalog();
    for (const item of services) {
      const safeItem = publicService(item);
      records.push(publicRecord(sourceKey, safeItem.id, safeItem.name, flatten(safeItem), `/services/e-services/${encodeURIComponent(safeItem.slug)}`, 'services'));
    }
  } else if (sourceKey === 'municipal_departments') {
    const departments = recordId && recordId !== '*' ? [await findDepartment(recordId).catch(error => { if (error?.status === 404) return null; throw error; })].filter(Boolean) : await listDepartments();
    for (const item of departments) {
      const safeItem = { name:item.name, shortDescription:item.shortDescription, description:item.description, responsibilities:item.responsibilities, programs:item.programs, phone:item.phone, email:item.email, location:item.location, hours:item.hours };
      records.push(publicRecord(sourceKey, item.id, item.name, flatten(safeItem), `/departments/${encodeURIComponent(item.slug)}`, 'departments'));
    }
  } else if (sourceKey === 'barangay_profiles') {
    const barangays = toPublicBarangays(await getBarangays());
    records.push(publicRecord(sourceKey, 'barangays', 'Barangay Profiles of Getafe', flatten(barangays), '/barangays', 'barangays'));
  } else if (sourceKey === 'geo_municipal_data') {
    const pool = await getCmsPool();
    const [rows] = recordId && recordId !== '*'
      ? await pool.execute(`SELECT entity.id,entity.entity_type,entity.official_code,entity.correspondence_code,entity.name,parent.name AS parent_name,
          COALESCE(jsonb_agg(jsonb_build_object('field',observation.field_key,'value',observation.value,'period',observation.reference_period,'source',source.name,'sourceUrl',observation.source_url,'version',observation.source_version) ORDER BY observation.field_key,observation.reference_period) FILTER (WHERE observation.id IS NOT NULL),'[]'::jsonb) AS observations
        FROM geo_entities entity LEFT JOIN geo_entities parent ON parent.id=entity.parent_id
        LEFT JOIN geo_data_observations observation ON observation.entity_id=entity.id AND observation.status='published'
        LEFT JOIN geo_data_sources source ON source.source_key=observation.source_key
        WHERE entity.id=? AND entity.status='active' AND entity.entity_type IN ('municipality','barangay','facility','landmark')
        GROUP BY entity.id,parent.name`, [recordId])
      : await pool.execute(`SELECT entity.id,entity.entity_type,entity.official_code,entity.correspondence_code,entity.name,parent.name AS parent_name,
          COALESCE(jsonb_agg(jsonb_build_object('field',observation.field_key,'value',observation.value,'period',observation.reference_period,'source',source.name,'sourceUrl',observation.source_url,'version',observation.source_version) ORDER BY observation.field_key,observation.reference_period) FILTER (WHERE observation.id IS NOT NULL),'[]'::jsonb) AS observations
        FROM geo_entities entity LEFT JOIN geo_entities parent ON parent.id=entity.parent_id
        LEFT JOIN geo_data_observations observation ON observation.entity_id=entity.id AND observation.status='published'
        LEFT JOIN geo_data_sources source ON source.source_key=observation.source_key
        WHERE entity.status='active' AND entity.entity_type IN ('municipality','barangay','facility','landmark')
        GROUP BY entity.id,parent.name`, []);
    const safeFields = new Set(['population','description','historical_notes','facility_type','address','accessibility','service_information','landmark_type','name','coordinates','hours']);
    for (const item of rows) {
      const observations = (item.observations || []).filter(observation => safeFields.has(observation.field)).map(observation => `${observation.field.replaceAll('_',' ')}: ${JSON.stringify(observation.value)}. Source: ${observation.source || 'published municipal record'}${observation.period ? `; reference period: ${observation.period}` : ''}${observation.version ? `; release: ${observation.version}` : ''}${observation.sourceUrl ? `; original source: ${observation.sourceUrl}` : ''}.`).join('\n');
      const content = [`Administrative type: ${item.entity_type}.`, item.official_code ? `Official PSGC code: ${item.official_code}.` : '', item.correspondence_code ? `PSGC correspondence code: ${item.correspondence_code}.` : '', item.parent_name ? `Parent geographic area: ${item.parent_name}.` : '', observations, 'Use only the linked original source and the stated reference period. Unavailable measures and unverified locations are not inferred.'].filter(Boolean).join('\n');
      const citationUrl = (item.observations || []).find(observation => safeFields.has(observation.field) && /^https:\/\//i.test(observation.sourceUrl || ''))?.sourceUrl || '/data/municipal-data';
      records.push(publicRecord(sourceKey, item.id, item.name, content, citationUrl, 'municipal_data'));
    }
  } else if (sourceKey === 'public_open_data') {
    const datasetResult = recordId && recordId !== '*' && !recordId.startsWith('topic:') ? await statisticsService.dataset(recordId).catch(error => { if (error?.status === 404) return null; throw error; }) : recordId && recordId.startsWith('topic:') ? null : await statisticsService.datasets({ limit: 200, offset: 0 });
    const topicResult = !recordId || recordId === '*' || recordId.startsWith('topic:') ? await statisticsService.topics() : null;
    const datasets = datasetResult ? listFrom(datasetResult, ['items','datasets','results']).concat(Array.isArray(datasetResult.data) ? datasetResult.data : !Array.isArray(datasetResult.data) ? [datasetResult.data] : []) : [];
    for (const item of datasets) {
      const id = item.id || item.dataset_id || item.code;
      if (id) records.push(publicRecord(sourceKey, id, item.title || item.name || item.label || id, flatten(item), `/data/datasets/${encodeURIComponent(id)}`, 'open_data'));
    }
    for (const item of listFrom(topicResult)) {
      const topicId = `topic:${item.id || item.code || item.label || item.name}`;
      if (!recordId || recordId === '*' || recordId === topicId) records.push(publicRecord(sourceKey, topicId, item.label || item.name || item.title || 'Public data topic', flatten(item), '/data/datasets', 'open_data'));
    }
  } else if (sourceKey === 'official_faqs' || sourceKey === 'approved_website_pages') {
    const expectedKind = sourceKey === 'official_faqs' ? 'help' : 'page';
    const rows = recordId && recordId !== '*' ? [await contentRepository.find(recordId).catch(error => { if (error?.status === 404) return null; throw error; })].filter(Boolean) : await contentRepository.list();
    for (const row of rows) {
      if (row.kind !== expectedKind || !row.published) continue;
      const item = await contentRepository.find(row.key);
      if (!item?.published) continue;
      const slug = row.key.startsWith('page-') ? row.key.slice(5) : row.key;
      records.push(publicRecord(sourceKey, row.key, row.title, flatten(item.content), expectedKind === 'help' ? '/help' : `/${encodeURIComponent(slug)}`, 'managed_content'));
    }
  } else if (['ordinances_resolutions', 'approved_municipal_documents', 'official_forms'].includes(sourceKey)) {
    const pool = await getCmsPool();
    const [rows] = recordId && recordId !== '*'
      ? await pool.execute(`SELECT id, title, content, source_url, visibility, publication_status, approved FROM ai_knowledge_manual_documents WHERE source_key=? AND id=?`, [sourceKey, recordId])
      : await pool.execute(`SELECT id, title, content, source_url, visibility, publication_status, approved FROM ai_knowledge_manual_documents WHERE source_key=?`, [sourceKey]);
    for (const item of rows) {
      if (!item.approved || item.visibility !== 'public' || item.publication_status !== 'published') continue;
      records.push(publicRecord(sourceKey, item.id, item.title, item.content, item.source_url, 'manual_documents'));
    }
  }
  return records.filter(Boolean);
}

function chunkText(text) {
  const source = String(text || '').trim();
  if (!source) return [];
  const chunks = [];
  for (let start = 0; start < source.length && chunks.length < MAX_CHUNKS; start += CHUNK_SIZE) chunks.push(source.slice(start, start + CHUNK_SIZE));
  return chunks;
}

async function vectorAvailable() {
  const pool = await getCmsPool();
  const [rows] = await pool.execute(`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='ai_knowledge_documents' AND column_name='embedding') AS available`);
  return Boolean(rows[0]?.available);
}

async function makeEmbeddings(texts) {
  if (!texts.length || !openAiApiKey() || !(await isAiOperationEnabled()) || !(await isAiOperationEnabled('knowledge_base'))) return null;
  try {
    const client = await openAiClient({ apiKey: openAiApiKey(), timeout: 12000, maxRetries: 0 });
    const response = await client.embeddings.create({ model: EMBEDDING_MODEL, input: texts });
    return response.data.sort((a, b) => a.index - b.index).map(item => item.embedding);
  } catch (error) {
    console.warn(JSON.stringify({ event: 'ai_knowledge_embedding_failed', code: error?.code || 'embedding_unavailable' }));
    return null;
  }
}

async function indexRecords(sourceKey, records, { rebuild = false, syncRunId = crypto.randomUUID() } = {}) {
  const pool = await getCmsPool();
  const policyRows = await tableRepository(pool, 'ai_knowledge_sources').find({ select: ['enabled', 'approved', 'visibility'], where: { source_key: sourceKey } });
  const policy = policyRows[0];
  if (!policy?.enabled || !policy.approved || policy.visibility !== 'public') {
    await tableRepository(pool, 'ai_knowledge_documents').delete({ source_key: sourceKey });
    return { indexed: 0, removed: true };
  }
  let pieces = records.flatMap(record => chunkText(record.content).map((content, chunkIndex) => ({ ...record, content, chunkIndex, contentHash: crypto.createHash('sha256').update(record.content).digest('hex') })));
  let embeddings = null;
  let useVector = false;
  try { useVector = await vectorAvailable(); } catch { useVector = false; }
  if (!rebuild && records.length) {
    const existing = await tableRepository(pool, 'ai_knowledge_documents').find({ select: ['source_record_id', 'chunk_index', 'content_hash', 'title', 'source_url', 'indexing_status', 'embedding_model_version'], where: [{ source_key: sourceKey }, sqlText`source_record_id=ANY(${records.map(row => row.sourceRecordId)}::text[])`] });
    const unchanged = new Set(records.filter(record => {
      const prior = existing.filter(row => row.source_record_id === record.sourceRecordId);
      const next = pieces.filter(piece => piece.sourceRecordId === record.sourceRecordId);
      return prior.length === next.length && next.every(piece => prior.some(row => Number(row.chunk_index) === piece.chunkIndex
        && row.content_hash === piece.contentHash && row.title === piece.title && row.source_url === piece.sourceUrl
        && row.indexing_status === 'indexed' && (!useVector || row.embedding_model_version === `${EMBEDDING_MODEL}:1536`)));
    }).map(record => record.sourceRecordId));
    records = records.filter(record => !unchanged.has(record.sourceRecordId));
    pieces = pieces.filter(piece => !unchanged.has(piece.sourceRecordId));
    if (!records.length) return { indexed: 0, unchanged: unchanged.size };
  }
  if (useVector && pieces.length) embeddings = await makeEmbeddings(pieces.map(piece => `${piece.title}\n${piece.content}`));
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    if (rebuild) await tableRepository(connection, 'ai_knowledge_documents').delete({ source_key: sourceKey });
    for (const record of records) {
      const priorChunks = await tableRepository(connection, 'ai_knowledge_documents').find({ select: ['id', 'chunk_index'], where: { source_key: sourceKey, source_record_id: record.sourceRecordId } });
      const nextChunks = new Set(chunkText(record.content).map((_, index) => index));
      for (const old of priorChunks) if (!nextChunks.has(Number(old.chunk_index))) await tableRepository(connection, 'ai_knowledge_documents').delete({ id: old.id });
    }
    for (let index = 0; index < pieces.length; index++) {
      const piece = pieces[index];
      const values = [sourceKey, piece.sourceModule, piece.sourceRecordId, piece.chunkIndex, piece.title, piece.sourceUrl, piece.content, piece.visibility, piece.publicationStatus, piece.approved, piece.contentHash, embeddings ? `${EMBEDDING_MODEL}:1536` : null, syncRunId];
      if (embeddings) {
        await connection.execute(`INSERT INTO ai_knowledge_documents (source_key,source_module,source_record_id,chunk_index,title,source_url,content,visibility,publication_status,approved,content_hash,embedding_model_version,sync_run_id,indexing_status,indexed_at,embedding) VALUES (?,?,?,?,?,?,?,?,?,?,?, ?,?,'indexed',CURRENT_TIMESTAMP,?::vector) ON CONFLICT(source_key,source_record_id,chunk_index) DO UPDATE SET source_module=EXCLUDED.source_module,title=EXCLUDED.title,source_url=EXCLUDED.source_url,content=EXCLUDED.content,visibility=EXCLUDED.visibility,publication_status=EXCLUDED.publication_status,approved=EXCLUDED.approved,content_hash=EXCLUDED.content_hash,embedding_model_version=EXCLUDED.embedding_model_version,sync_run_id=EXCLUDED.sync_run_id,indexing_status='indexed',indexed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP,embedding=EXCLUDED.embedding`, [...values, `[${embeddings[index].join(',')}]`]);
      } else {
        await connection.execute(`INSERT INTO ai_knowledge_documents (source_key,source_module,source_record_id,chunk_index,title,source_url,content,visibility,publication_status,approved,content_hash,embedding_model_version,sync_run_id,indexing_status,indexed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?, ?,?,'indexed',CURRENT_TIMESTAMP) ON CONFLICT(source_key,source_record_id,chunk_index) DO UPDATE SET source_module=EXCLUDED.source_module,title=EXCLUDED.title,source_url=EXCLUDED.source_url,content=EXCLUDED.content,visibility=EXCLUDED.visibility,publication_status=EXCLUDED.publication_status,approved=EXCLUDED.approved,content_hash=EXCLUDED.content_hash,embedding_model_version=NULL,sync_run_id=EXCLUDED.sync_run_id,indexing_status='indexed',indexed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP`, values);
      }
    }
    await connection.commit();
    return { indexed: pieces.length, removed: false };
  } catch (error) { await connection.rollback().catch(() => {}); throw error; }
  finally { connection.release(); }
}

async function processJob(job) {
  if (job.source_record_id === '*' || job.source_record_id.startsWith('*:')) {
    return expandKnowledgeRebuild(await getCmsPool(), job, async () => (await sourceRecords(job.source_key)).map(row => row.sourceRecordId));
  }
  const current = await sourceRecords(job.source_key, job.source_record_id);
  if (!current.length) {
    await tableRepository(await getCmsPool(), 'ai_knowledge_documents').delete({ source_key: job.source_key, source_record_id: job.source_record_id });
    return { removed: true };
  }
  return indexRecords(job.source_key, current);
}

export async function processAiKnowledgeJobs(limit = 3) {
  if(!await recoveryJobsAllowed())return 0;
  const pool = await getCmsPool();
  await tableRepository(pool, 'ai_knowledge_jobs').update([{ status: 'processing' }, sqlText`started_at < CURRENT_TIMESTAMP - INTERVAL '10 minutes'`], { status: 'pending', last_error: 'Recovered an interrupted indexing job.', started_at: null });
  const connection = await pool.getConnection();
  let jobs = [];
  try {
    await connection.beginTransaction();
    const rows = await tableRepository(connection, 'ai_knowledge_jobs').find({ select: ['id', 'source_key', 'source_record_id', 'operation', 'attempts', 'requested_by'], where: { status: 'pending' }, order: { requested_at: 'ASC', id: 'ASC' }, take: Math.max(1, Math.min(10, Number(limit) || 3)), lock: 'skip' });
    jobs = rows;
    for (const job of jobs) await tableRepository(connection, 'ai_knowledge_jobs').update({ id: job.id }, { status: 'processing', attempts: sqlIncrement(1), started_at: sqlNow, last_error: null });
    await connection.commit();
  } catch (error) { await connection.rollback().catch(() => {}); throw error; }
  finally { connection.release(); }
  for (const job of jobs) {
    try {
      await processJob(job);
      await tableRepository(pool, 'ai_knowledge_jobs').update({ id: job.id }, { status: 'completed', completed_at: sqlNow, last_error: null });
    } catch (error) {
      const attempts = Number(job.attempts || 0) + 1;
      const reason = dependencyReason(error);
      await tableRepository(pool, 'ai_knowledge_jobs').update({ id: job.id }, { status: attempts >= 3 ? 'failed' : 'pending', last_error: reason.slice(0, 240), completed_at: sqlText`CASE WHEN ${attempts} >= 3 THEN CURRENT_TIMESTAMP ELSE NULL END` });
      console.error(JSON.stringify({ event: 'ai_knowledge_job_failed', pid: process.pid, job_id: job.id, source_key: job.source_key, attempts, code: workerFailureCode(error), reason }));
    }
  }
  return jobs.length;
}

let workerTimer;
let workerRun;
let workerReady = () => true;
let lastWorkerFailureLog = { fingerprint: '', at: 0 };
let workerStatus = { state: 'stopped', reason: null, updatedAt: new Date().toISOString(), lastRunAt: null };
function setWorkerStatus(patch) {
  const next = { ...workerStatus, ...patch, updatedAt: new Date().toISOString() };
  if (next.state !== workerStatus.state || next.reason !== workerStatus.reason) {
    console.info(JSON.stringify({ event: 'ai_knowledge_worker_status', pid: process.pid, state: next.state, reason: next.reason || null }));
  }
  workerStatus = next;
}
export function aiKnowledgeWorkerStatus() { return { ...workerStatus }; }
function logWorkerUnavailable(error, code) {
  const reason = dependencyReason(error);
  const fingerprint = `${code}:${reason}`;
  const now = Date.now();
  if (fingerprint !== lastWorkerFailureLog.fingerprint || now - lastWorkerFailureLog.at >= 60_000) {
    console.warn(JSON.stringify({ event: 'ai_knowledge_worker_unavailable', pid: process.pid, code, reason }));
    lastWorkerFailureLog = { fingerprint, at: now };
  }
}
function workerFailureCode(error) {
  const code = String(error?.code || '').toLowerCase();
  if (/^[a-z0-9_-]{1,48}$/.test(code)) return code;
  if (error?.cause?.code && /^[a-z0-9_-]{1,48}$/i.test(error.cause.code)) return String(error.cause.code).toLowerCase();
  if (/postgresql is not connected|database (?:is )?unavailable|connection timed out/i.test(String(error?.message || ''))) return 'database_unavailable';
  return 'unexpected_worker_failure';
}
async function runKnowledgeWorker() {
  if (workerRun) return workerRun;
  let readiness;
  try { readiness = await workerReady(); }
  catch (error) {
    const code = workerFailureCode(error);
    setWorkerStatus({ state: 'degraded', reason: code });
    logWorkerUnavailable(error, code);
    return;
  }
  if (readiness === false || readiness?.ready === false) {
    setWorkerStatus({ state: readiness?.state || 'waiting', reason: readiness?.reason || null });
    return;
  }
  let enabled;
  try { enabled = await isAiOperationEnabled('knowledge_base'); }
  catch (error) {
    const code = workerFailureCode(error);
    setWorkerStatus({ state: 'degraded', reason: code });
    logWorkerUnavailable(error, code);
    return;
  }
  if (!enabled) {
    setWorkerStatus({ state: 'disabled', reason: 'feature_disabled' });
    return;
  }
  setWorkerStatus({ state: 'running', reason: null });
  workerRun = processAiKnowledgeJobs().then(processed => {
    setWorkerStatus({ state: 'ready', reason: null, lastRunAt: new Date().toISOString(), lastProcessedJobs: processed });
  }).catch(error => {
    const code = workerFailureCode(error);
    setWorkerStatus({ state: 'degraded', reason: code, lastRunAt: new Date().toISOString() });
    logWorkerUnavailable(error, code);
  }).finally(() => { workerRun = null; });
  return workerRun;
}
export function startAiKnowledgeWorker({ isReady = () => true } = {}) {
  if (workerTimer) return;
  workerReady = isReady;
  setWorkerStatus({ state: 'starting', reason: null });
  workerTimer = setInterval(() => { void runKnowledgeWorker(); }, 5000);
  workerTimer.unref?.();
  void runKnowledgeWorker();
}
export async function stopAiKnowledgeWorker() {
  if (workerTimer) clearInterval(workerTimer);
  workerTimer = undefined;
  await workerRun;
  setWorkerStatus({ state: 'stopped', reason: null });
}

export async function queueKnowledgeSourceRebuild(sourceKeys, requestedBy = null) {
  const pool = await getCmsPool();
  const keys = [...new Set(sourceKeys)].filter(key => Object.hasOwn(SOURCE_LABELS, key));
  for (const sourceKey of keys) await tableRepository(pool, 'ai_knowledge_jobs').insert({ source_key: sourceKey, source_record_id: '*', operation: 'rebuild', status: 'pending', requested_by: requestedBy }, { conflict: ['source_key', 'source_record_id'], conflictWhere: sqlText`status IN ('pending','processing')` });
  if (keys.length && process.env.VERCEL === '1') {
    const { kickKnowledgeJobs } = await import('./serverlessJobs.js');
    kickKnowledgeJobs();
  }
  return keys.length;
}

export async function queueKnowledgeDocuments(documentIds, requestedBy = null) {
  const pool = await getCmsPool();
  const ids = [...new Set(documentIds)].slice(0, 100);
  let queued = 0;
  for (const id of ids) {
    const rows = await tableRepository(pool, 'ai_knowledge_documents').find({ select: ['source_key', 'source_record_id'], where: { id } });
    if (!rows[0]) continue;
    const inserted = await tableRepository(pool, 'ai_knowledge_jobs').insert({ source_key: rows[0].source_key, source_record_id: rows[0].source_record_id, operation: 'sync', status: 'pending', requested_by: requestedBy }, { conflict: ['source_key', 'source_record_id'], conflictWhere: sqlText`status IN ('pending','processing')`, returning: ['id'] });
    if (inserted.length) queued++;
  }
  if (queued && process.env.VERCEL === '1') {
    const { kickKnowledgeJobs } = await import('./serverlessJobs.js');
    kickKnowledgeJobs();
  }
  return queued;
}

export async function knowledgeDashboard({ serverless = process.env.VERCEL === '1' } = {}) {
  const pool = await getCmsPool();
  const sources = await tableRepository(pool, 'ai_knowledge_sources').find({ as: 's', select: [sqlText`s.source_key AS "sourceKey"`, sqlText`s.label`, sqlText`s.description`, sqlText`s.source_module AS "sourceModule"`, sqlText`s.enabled`, sqlText`s.approved`, sqlText`s.visibility`, sqlText`s.approved_by AS "approvedBy"`, sqlText`s.approved_at AS "approvedAt"`, sqlText`s.updated_at AS "updatedAt"`, sqlText`COUNT(DISTINCT d.source_record_id)::int AS "documentCount"`], join: [{ left: 'ai_knowledge_documents', as: 'd', on: sqlText`d.source_key=s.source_key AND d.indexing_status='indexed'` }], group: sqlText`s.source_key`, order: sqlText`s.label` });
  const counts = await tableRepository(pool, 'ai_knowledge_documents').find({ select: [sqlText`COUNT(DISTINCT (source_key,source_record_id)) FILTER (WHERE indexing_status='indexed' AND approved AND visibility='public' AND publication_status='published')::int AS "indexedDocuments"`, sqlText`COUNT(*) FILTER (WHERE indexing_status='pending')::int AS "pendingDocuments"`, sqlText`COUNT(*) FILTER (WHERE indexing_status='failed')::int AS "failedDocuments"`] });
  const jobCounts = await tableRepository(pool, 'ai_knowledge_jobs').find({ select: [sqlText`COUNT(*) FILTER (WHERE status='pending')::int AS "pendingJobs"`, sqlText`COUNT(*) FILTER (WHERE status='processing')::int AS "processingJobs"`, sqlText`COUNT(*) FILTER (WHERE status='failed')::int AS "failedJobs"`, sqlText`MAX(completed_at) FILTER (WHERE status='completed') AS "lastSuccessfulSync"`] });
  const failures = await tableRepository(pool, 'ai_knowledge_jobs').find({ select: ['id', sqlText`source_key AS "sourceKey"`, sqlText`source_record_id AS "sourceRecordId"`, 'attempts', sqlText`last_error AS "lastError"`, sqlText`requested_at AS "requestedAt"`], where: { status: 'failed' }, order: sqlText`completed_at DESC NULLS LAST`, take: 20 });
  const documents = await tableRepository(pool, 'ai_knowledge_documents').find({ as: 'd', select: [sqlText`d.id`, sqlText`d.source_key AS "sourceKey"`, sqlText`s.label AS "sourceLabel"`, sqlText`d.source_record_id AS "sourceRecordId"`, sqlText`d.title`, sqlText`d.source_url AS "sourceUrl"`, sqlText`d.visibility`, sqlText`d.publication_status AS "publicationStatus"`, sqlText`d.approved`, sqlText`d.indexing_status AS "indexingStatus"`, sqlText`d.updated_at AS "updatedAt"`], join: [{ inner: 'ai_knowledge_sources', as: 's', on: sqlText`d.source_key = s.source_key` }], order: sqlText`d.updated_at DESC`, take: 100 });
  const manualDocuments = await tableRepository(pool, 'ai_knowledge_manual_documents').find({ select: ['id', sqlText`source_key AS "sourceKey"`, 'title', sqlText`source_url AS "sourceUrl"`, 'visibility', sqlText`publication_status AS "publicationStatus"`, 'approved', sqlText`updated_at AS "updatedAt"`], order: { updated_at: 'DESC' }, take: 100 });
  const [vectorRows] = await pool.execute(`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='ai_knowledge_documents' AND column_name='embedding') AS available`);
  const worker = serverless
    ? { ...aiKnowledgeWorkerStatus(), state: 'scheduled', reason: null }
    : aiKnowledgeWorkerStatus();
  return { worker, sources, metrics: { ...(counts[0] || {}), ...(jobCounts[0] || {}), vectorAvailable: Boolean(vectorRows[0]?.available) }, failures, documents, manualDocuments };
}

export async function updateKnowledgeSourcePolicy(sourceKey, body, actor) {
  if (!Object.hasOwn(SOURCE_LABELS, sourceKey)) throw Object.assign(new Error('Unknown knowledge source.'), { status: 404 });
  if (typeof body?.enabled !== 'boolean' || typeof body?.approved !== 'boolean' || !['public','internal','private'].includes(body?.visibility)) throw Object.assign(new Error('Choose an approval state, enabled state, and visibility.'), { status: 422 });
  const enabled = body.enabled && body.approved && body.visibility === 'public';
  const pool = await getCmsPool();
  const rows = await tableRepository(pool, 'ai_knowledge_sources').update({ source_key: sourceKey }, { enabled, approved: body.approved, visibility: body.visibility, approved_by: sqlText`CASE WHEN ${body.approved} THEN ${actor.id} ELSE approved_by END`, approved_at: sqlText`CASE WHEN ${body.approved} THEN CURRENT_TIMESTAMP ELSE approved_at END`, updated_by: actor.id, updated_at: sqlNow }, { returning: ['source_key'] });
  if (!rows.length) throw Object.assign(new Error('Knowledge source was not found.'), { status: 404 });
  await tableRepository(pool, 'ai_audit_logs').insert({ id: crypto.randomUUID(), user_id: actor.id, action: 'ai.knowledge.source.update', module_key: 'knowledge_base', details: JSON.stringify({ sourceKey, enabled, approved: body.approved, visibility: body.visibility }), ip_address: actor.ip || '' });
  await queueKnowledgeSourceRebuild([sourceKey], actor.id);
}

export async function saveManualKnowledgeDocument(id, body, actor) {
  const allowedSources = new Set(['ordinances_resolutions','approved_municipal_documents','official_forms']);
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  const content = typeof body?.content === 'string' ? body.content.trim() : '';
  const sourceUrl = typeof body?.sourceUrl === 'string' ? body.sourceUrl.trim() : '';
  const sourceKey = body?.sourceKey;
  if (!allowedSources.has(sourceKey) || !title || title.length > 500 || !content || content.length > 24000 || !sourceUrl || sourceUrl.length > 1000 || !/^\/(?!\/)/.test(sourceUrl) && !/^https:\/\//i.test(sourceUrl)) throw Object.assign(new Error('Enter a supported source, title, public URL, and document text.'), { status: 422 });
  const visibility = ['public','internal','private'].includes(body.visibility) ? body.visibility : 'public';
  const publicationStatus = ['draft','published','unpublished'].includes(body.publicationStatus) ? body.publicationStatus : 'draft';
  const approved = body.approved === true && visibility === 'public' && publicationStatus === 'published';
  const pool = await getCmsPool();
  if (id) {
    const rows = await tableRepository(pool, 'ai_knowledge_manual_documents').update({ id }, { source_key: sourceKey, title, source_url: sourceUrl, content, visibility, publication_status: publicationStatus, approved, updated_by: actor.id, updated_at: sqlNow }, { returning: ['id'] });
    if (!rows.length) throw Object.assign(new Error('Knowledge document was not found.'), { status: 404 });
  } else {
    await tableRepository(pool, 'ai_knowledge_manual_documents').insert({ source_key: sourceKey, title, source_url: sourceUrl, content, visibility, publication_status: publicationStatus, approved, created_by: actor.id, updated_by: actor.id });
  }
  await tableRepository(pool, 'ai_audit_logs').insert({ id: crypto.randomUUID(), user_id: actor.id, action: 'ai.knowledge.document.save', module_key: 'knowledge_base', details: JSON.stringify({ sourceKey, title, approved, visibility, publicationStatus }), ip_address: actor.ip || '' });
}

export async function deleteManualKnowledgeDocument(id, actor) {
  const pool = await getCmsPool();
  const rows = await tableRepository(pool, 'ai_knowledge_manual_documents').delete({ id }, { returning: ['id', 'source_key', 'title'] });
  if (!rows.length) throw Object.assign(new Error('Knowledge document was not found.'), { status: 404 });
  await tableRepository(pool, 'ai_audit_logs').insert({ id: crypto.randomUUID(), user_id: actor.id, action: 'ai.knowledge.document.delete', module_key: 'knowledge_base', details: JSON.stringify({ sourceKey: rows[0].source_key, title: rows[0].title }), ip_address: actor.ip || '' });
}

// `relevantPlacesOnly` leaves out place records the question is not about.
export async function retrieveKnowledge(query, history = [], { relevantPlacesOnly = false } = {}) {
  const pool = await getCmsPool();
  const currentQuery = String(query || '').trim().slice(0, 1200);
  const stopWords = new Set(['the','and','for','how','what','where','when','who','can','could','would','with','from','about','please','this','that','are','you','getafe','municipality','unsa','ang','mga','paano','saan','gusto','ko','ba']);
  const queryTokens = value => [...new Set(String(value || '').toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [])].filter(word => !stopWords.has(word));
  const currentTokens = queryTokens(currentQuery);
  // Carry the immediately relevant topic into short follow-ups only. Older
  // chat turns can otherwise pollute search with an unrelated earlier topic.
  const previousQuestion = [...history].reverse().find(item => item?.role === 'user' && typeof item.content === 'string')?.content || '';
  const contextualQuery = currentTokens.length < 3 && previousQuestion
    ? `${previousQuestion.slice(0, 600)} ${currentQuery}`.slice(-1200)
    : currentQuery;
  const tokens = queryTokens(contextualQuery);
  const found = new Map();
  let semanticUsed = false;
  if (tokens.length) {
    try {
      const rows = await tableRepository(pool, 'ai_knowledge_documents').find({ as: 'd', select: [sqlText`d.id`, sqlText`d.title`, sqlText`d.content`, sqlText`d.source_url AS "sourceUrl"`, sqlText`s.label AS "sourceLabel"`, sqlText`s.source_key AS "sourceKey"`, sqlText`ts_rank_cd(d.search_vector,to_tsquery('simple',${tokens.map(word => word.replace(/[^\p{L}\p{N}_]/gu, '')).filter(Boolean).join(' | ')})) AS score`], join: [{ inner: 'ai_knowledge_sources', as: 's', on: sqlText`d.source_key = s.source_key` }], where: [sqlText`s.enabled=TRUE`, sqlText`s.approved=TRUE`, sqlText`s.visibility='public'`, sqlText`d.approved=TRUE`, sqlText`d.visibility='public'`, sqlText`d.publication_status='published'`, sqlText`d.indexing_status='indexed'`, sqlText`d.search_vector @@ to_tsquery('simple',${tokens.map(word => word.replace(/[^\p{L}\p{N}_]/gu, '')).filter(Boolean).join(' | ')})`], order: sqlText`score DESC,d.updated_at DESC`, take: 10 });
      rows.forEach((row, index) => found.set(row.id, { title: row.title, text: row.content, url: row.sourceUrl, type: row.sourceLabel, sourceKey: row.sourceKey, lexicalRank: index + 1, semanticRank: null }));
    } catch (error) { console.warn(JSON.stringify({ event: 'ai_knowledge_lexical_search_failed', code: error?.code || 'search_error' })); }
    try {
      const liveServices = await searchLivePublicServices(tokens);
      liveServices.forEach((record, index) => {
        const prior = [...found.entries()].find(([, item]) => item.url === record.sourceUrl);
        const item = { title: record.title, text: record.content, url: record.sourceUrl, type: SOURCE_LABELS.municipal_services, sourceKey: 'municipal_services', lexicalRank: prior?.[1].lexicalRank || null, semanticRank: prior?.[1].semanticRank || null, liveRank: index + 1 };
        if (prior) found.set(prior[0], item);
        else found.set(`live:${record.sourceRecordId}`, item);
      });
    } catch (error) { console.warn(JSON.stringify({ event: 'ai_knowledge_live_service_search_failed', code: error?.code || 'service_search_error' })); }
  }
  if (tokens.length && openAiApiKey() && await isAiOperationEnabled() && await isAiOperationEnabled('knowledge_base')) {
    try {
      const vectorReady = await vectorAvailable();
      if (vectorReady) {
        const embedding = await makeEmbeddings([contextualQuery]);
        if (embedding?.[0]) {
          const [rows] = await pool.execute(`SELECT d.id,d.title,d.content,d.source_url AS "sourceUrl",s.label AS "sourceLabel",s.source_key AS "sourceKey",1-(d.embedding <=> ?::vector) AS score FROM ai_knowledge_documents d JOIN ai_knowledge_sources s USING(source_key) WHERE d.embedding IS NOT NULL AND s.enabled=TRUE AND s.approved=TRUE AND s.visibility='public' AND d.approved=TRUE AND d.visibility='public' AND d.publication_status='published' AND d.indexing_status='indexed' ORDER BY d.embedding <=> ?::vector LIMIT 8`, [`[${embedding[0].join(',')}]`, `[${embedding[0].join(',')}]`]);
          for (const [index, row] of rows.entries()) {
            if ((Number(row.score) || 0) < 0.36) continue;
            const prior = found.get(row.id);
            found.set(row.id, { title: row.title, text: row.content, url: row.sourceUrl, type: row.sourceLabel, sourceKey: row.sourceKey, lexicalRank: prior?.lexicalRank || null, semanticRank: index + 1 });
          }
          semanticUsed = rows.some(row => (Number(row.score) || 0) >= 0.36);
        }
      }
    } catch (error) { console.warn(JSON.stringify({ event: 'ai_knowledge_vector_search_unavailable', code: error?.code || 'vector_error' })); }
  }
  const reciprocalRank = item => (item.lexicalRank ? 1 / (60 + item.lexicalRank) : 0) + (item.semanticRank ? 1 / (60 + item.semanticRank) : 0) + (item.liveRank ? 1 / (60 + item.liveRank) : 0);
  const ranked = [...found.values()].sort((a,b) => reciprocalRank(b) - reciprocalRank(a) || a.title.localeCompare(b.title));
  const seenUrls = new Set();
  const results = ranked.filter(item => {
    if (relevantPlacesOnly && item.sourceKey === 'geo_municipal_data' && !placeRecordRelevant(contextualQuery, item.title)) return false;
    if (seenUrls.has(item.url)) return false;
    seenUrls.add(item.url);
    return true;
  }).slice(0,5).map(({ title,text,url,type,sourceKey }) => ({ title, text: text.slice(0,2400), url, type, sourceKey }));
  return Object.assign(results, { semanticUsed });
}
