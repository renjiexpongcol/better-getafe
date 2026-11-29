// A rebuild expands into ordinary per-record jobs, fifty at a time. Source
// IDs also include indexed records so deleted/unpublished sources are removed.
const sources = {
  published_news_updates: 'SELECT id::text AS id FROM news',
  published_events_meetings: 'SELECT id::text AS id FROM news',
  municipal_services: 'SELECT id::text AS id FROM services',
  municipal_departments: 'SELECT id::text AS id FROM departments',
  barangay_profiles: "SELECT 'barangays'::text AS id",
  geo_municipal_data: "SELECT id::text AS id FROM geo_entities WHERE status='active' AND entity_type IN ('municipality','barangay','facility','landmark')",
  official_faqs: "SELECT key AS id FROM managed_public_content WHERE kind='help'",
  approved_website_pages: "SELECT key AS id FROM managed_public_content WHERE kind='page'",
};
export async function expandKnowledgeRebuild(pool, job, externalIds) {
  const cursor = job.source_record_id === '*' ? '' : job.source_record_id.slice(2);
  let query = sources[job.source_key];
  let parameters = [];
  if (!query && job.source_key !== 'public_open_data') {
    query = 'SELECT id::text AS id FROM ai_knowledge_manual_documents WHERE source_key=?';
    parameters.push(job.source_key);
  }
  if (!query) {
    query = 'SELECT value AS id FROM jsonb_array_elements_text(?::jsonb)';
    parameters.push(JSON.stringify(await externalIds()));
  }
  const [records] = await pool.execute(`SELECT id FROM (${query}
    UNION SELECT source_record_id AS id FROM ai_knowledge_documents WHERE source_key=?) records
    WHERE id COLLATE "C" > ? COLLATE "C" ORDER BY id COLLATE "C" LIMIT 51`, [...parameters, job.source_key, cursor]);
  const batch = records.slice(0, 50).map(row => ({ id: row.id, operation: 'sync' }));
  if (records.length > 50) batch.push({ id: `*:${batch.at(-1).id}`, operation: 'rebuild' });
  if (batch.length) await pool.execute(`INSERT INTO ai_knowledge_jobs(source_key,source_record_id,operation,status,requested_by)
    SELECT ?,record.id,record.operation,'pending',? FROM jsonb_to_recordset(?::jsonb) AS record(id text,operation text)
    ON CONFLICT (source_key,source_record_id) WHERE status IN ('pending','processing') DO NOTHING`,
  [job.source_key, job.requested_by || null, JSON.stringify(batch)]);
  return { queued: batch.length, continuation: records.length > 50 };
}
