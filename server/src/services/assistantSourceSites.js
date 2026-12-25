// Which websites the assistant's status line may name, and when the place
// records imported from an outside publisher belong in a search at all.
//
// Only a site whose records were really found for the question is listed, so
// the icons never claim a search that did not happen.
const PORTAL = Object.freeze({ key: 'portal', name: 'Better Getafe' });
const PSA = Object.freeze({ key: 'psa', name: 'Philippine Statistics Authority' });
const BETTERGOV = Object.freeze({ key: 'bettergov', name: 'BetterGov Open Data' });

const isPsaUrl = url => {
  try { const { hostname } = new URL(url); return hostname === 'psa.gov.ph' || hostname.endsWith('.psa.gov.ph'); } catch { return false; }
};

function siteFor(record) {
  const { sourceKey, url } = typeof record === 'string' ? { sourceKey: record } : record;
  if (sourceKey === 'public_open_data') return BETTERGOV;
  // Place records can also come from the municipality itself.
  if (sourceKey === 'geo_municipal_data' && (url === undefined || isPsaUrl(url))) return PSA;
  return PORTAL;
}

// One entry per site, in the order the records were ranked. Takes the found
// records, or only their source keys.
export function sitesForSources(records) {
  const sites = new Map();
  for (const record of records || []) {
    const site = siteFor(record);
    sites.set(site.key, site);
  }
  return [...sites.values()];
}

// Place records share so many everyday words with municipal questions that a
// loose search returns them for almost anything. They are kept only when the
// question is about places or population figures, or names the place itself.
const PLACE_TOPIC = /\b(population|populasyon|residents live|how many (?:people|residents)|ilang (?:tao|residente)|pila ka (?:tawo|residente)|census|senso|statistics?|estadistika|demographics?|households?|psgc|psa|geograph\w*|barangays|mga barangay|(?:how many|ilang|pila ka) barangay|landmarks?|facilit(?:y|ies)|pasilidad)\b/i;
const EVERYDAY_WORDS = new Set(['municipal', 'municipality', 'getafe', 'bohol', 'office', 'public', 'service', 'services', 'barangay']);
const words = value => (String(value || '').toLocaleLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || []).filter(word => !EVERYDAY_WORDS.has(word));

export function placeRecordRelevant(question, title) {
  if (PLACE_TOPIC.test(String(question || ''))) return true;
  const asked = new Set(words(question));
  return words(title).some(word => asked.has(word));
}
