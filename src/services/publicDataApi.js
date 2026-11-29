import { securityFetch as fetch } from './securityFetch.js'
import { normalizePublicError } from './publicError.js';
import {routeRequest} from './routeRequests.js';
import { splitStatisticsSelection, mergeStatisticsResponses } from './statisticsBatches.js';
const headers = { 'X-Requested-With': 'GetafeCitizenPortal', Accept: 'application/json' };

export async function publicData(path, options = {}) {
  if (!options.method || options.method === 'GET') return routeRequest(`/api/public-data${path}`, {errorContext:'services',scope:'public',ttl:300000,...options})
  if (options.method === 'POST' && path.endsWith('/query') && typeof options.body === 'string') {
    const batches = splitStatisticsSelection(JSON.parse(options.body));
    const responses = [];
    for (const batch of batches) responses.push(await queryStatisticsBatch(path, options, batch));
    return mergeStatisticsResponses(responses);
  }
  return publicDataRequest(path, options);
}
async function queryStatisticsBatch(path, options, batch) {
  try { return await publicDataRequest(path, { ...options, body: JSON.stringify(batch) }); }
  catch (error) {
    if (error.status !== 413 && error.body?.error?.code !== 'FUNCTION_RESPONSE_PAYLOAD_TOO_LARGE') throw error;
    const selection = batch.selection || batch.dimensions || batch.filters || {};
    const points = Object.values(selection).reduce((count, values) => count * (Array.isArray(values) ? values.length : 1), 1);
    if (points <= 1) throw error;
    const halves = splitStatisticsSelection(batch, Math.max(1, Math.floor(points / 2)));
    const responses = [];
    for (const half of halves) responses.push(await queryStatisticsBatch(path, options, half));
    return mergeStatisticsResponses(responses);
  }
}
async function publicDataRequest(path, options) {
  let response;
  try {
    response = await fetch(`/api/public-data${path}`, { ...options, headers: { ...headers, ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers } });
  } catch (cause) {
    if (options.signal?.aborted) throw cause;
    const publicError = normalizePublicError(cause, 'services');
    const error = new Error(publicError.message);
    error.status = 0;
    throw error;
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const publicError = normalizePublicError({ status: response.status, body: payload }, 'services');
    const error = new Error(publicError.message);
    error.status = response.status;
    error.body = payload;
    error.referenceId = publicError.referenceId;
    throw error;
  }
  return payload;
}
export const apiData = value => value?.data ?? value ?? {};
export const collection = value => {
  const candidate = Array.isArray(value) ? value : value?.items || value?.topics || value?.datasets || value?.results || value?.data;
  return Array.isArray(candidate) ? candidate : [];
};
export const label = item => item?.label || item?.name || item?.title || item?.code || item?.id || 'Untitled';
