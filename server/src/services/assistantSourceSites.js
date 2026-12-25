import { getCmsPool } from './database.js';

// Which websites the assistant's status line may name.
//
// The assistant reads published portal records, some of which were imported
// from an outside publisher. Only a site whose records are really being read is
// listed, so the icons never claim a search that did not happen.
const PORTAL = Object.freeze({ key: 'portal', name: 'Better Getafe' });
const IMPORTED = Object.freeze({
  geo_municipal_data: Object.freeze({ key: 'psa', name: 'Philippine Statistics Authority' }),
  public_open_data: Object.freeze({ key: 'bettergov', name: 'BetterGov Open Data' }),
});

// One entry per site, in the order the records were ranked.
export function sitesForSources(sourceKeys) {
  const sites = new Map();
  for (const sourceKey of sourceKeys || []) {
    const site = IMPORTED[sourceKey] || PORTAL;
    sites.set(site.key, site);
  }
  return [...sites.values()];
}

// Sites with indexed records behind the current search. The icons are only a
// progress detail, so a failure falls back to the portal alone.
export async function searchedSites() {
  try {
    const pool = await getCmsPool();
    const [rows] = await pool.execute(`SELECT s.source_key AS "sourceKey" FROM ai_knowledge_sources s
      WHERE s.enabled=TRUE AND s.approved=TRUE AND s.visibility='public'
        AND EXISTS (SELECT 1 FROM ai_knowledge_documents d WHERE d.source_key=s.source_key AND d.approved=TRUE
          AND d.visibility='public' AND d.publication_status='published' AND d.indexing_status='indexed')
      ORDER BY s.source_key`, []);
    const sites = sitesForSources(rows.map(row => row.sourceKey));
    // Live portal services are always part of the search.
    return [PORTAL, ...sites.filter(site => site.key !== PORTAL.key)];
  } catch (error) {
    console.warn(JSON.stringify({ event: 'ai_assistant_sites_unavailable', code: error?.code || 'DATABASE_ERROR' }));
    return [PORTAL];
  }
}
