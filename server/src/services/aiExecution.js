// Central AI execution service. Every AI module resolves its provider/model
// here, passes the global switch and the module/budget limits, and records
// usage, estimated cost and provider health in one place.
//
// Provider selection order for a module:
//   module.provider -> ai_settings.default_provider -> 'openai'
// Model selection order:
//   module.model (when the module names a provider or uses the default one)
//   -> provider default model -> global default model (default provider only)
// A fallback provider is used only when an administrator configured one for
// the module (configuration.fallbackProvider + fallbackModel), and only after
// a retryable provider failure (rate limit, timeout, outage). Nothing switches
// provider silently: each attempt is recorded in usage with its provider.
import { sqlNow, sqlText, tableRepository } from '../database/tableRepository.js';
import crypto from 'node:crypto';
import { config } from '../config/index.js';
import { getCmsPool } from './database.js';
import { DEFAULT_OPENAI_MODEL, PROVIDERS, PROVIDER_KEYS, catalogPrice, generate, isProviderKey, normalizeProviderError, providerApiKey, searchWeb, stream } from './aiProviders.js';

// List price of one web search at both OpenAI and Anthropic, on top of tokens.
const WEB_SEARCH_USD = 0.01;
const missingRelation = error => ['42P01', '42703'].includes(error?.code) || /does not exist/i.test(String(error?.message || ''));
const fail = (message, status, code) => Object.assign(new Error(message), { status, code });

// Provider rows (migration 076). Before the migration runs, behave exactly
// like the single-provider release: OpenAI only, legacy status row.
export async function providerRows(pool) {
  try {
    const rows = await tableRepository(pool, 'ai_providers').find({ select: '*' });
    return { migrated: true, rows: PROVIDER_KEYS.map(key => rows.find(row => row.provider_key === key) || { provider_key: key, enabled: false, status: 'not_configured', selected_models: [], model_pricing: {} }) };
  } catch (error) {
    if (!missingRelation(error)) throw error;
    const [legacy] = await pool.execute('SELECT * FROM ai_provider_config WHERE id = 1').catch(() => [[]]);
    return { migrated: false, rows: PROVIDER_KEYS.map(key => key === 'openai'
      ? { provider_key: 'openai', enabled: true, status: legacy[0]?.status || 'not_configured', status_detail: legacy[0]?.status_detail || null, last_success_at: legacy[0]?.last_success_at || null, last_failure_at: legacy[0]?.last_failure_at || null, selected_models: [], model_pricing: {} }
      : { provider_key: key, enabled: false, status: 'not_configured', selected_models: [], model_pricing: {} }) };
  }
}

const asArray = value => Array.isArray(value) ? value : typeof value === 'string' ? (() => { try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; } catch { return []; } })() : [];
const asObject = value => value && typeof value === 'object' && !Array.isArray(value) ? value : typeof value === 'string' ? (() => { try { const parsed = JSON.parse(value); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}; } catch { return {}; } })() : {};

async function moduleRow(pool, moduleKey) {
  try { const rows = await tableRepository(pool, 'ai_modules').find({ select: ['enabled', 'model', 'provider', 'configuration'], where: { module_key: moduleKey } }); return rows[0] || null; }
  catch (error) { if (!missingRelation(error)) throw error; const rows = await tableRepository(pool, 'ai_modules').find({ select: ['enabled', 'model', 'configuration'], where: { module_key: moduleKey } }); return rows[0] || null; }
}

// The AI features flag turns every module off at once, whatever AI
// Management says.
export const aiFeaturesOn = () => config.get('features.ai') !== false;

// Returns { providerKey, model, configuration, modelMeta, fallback } for a
// module, or throws a clear 403/503 when it cannot run.
export async function resolveModuleRoute(moduleKey, { requireStructured = false } = {}) {
  if (!aiFeaturesOn()) throw fail('Artificial Intelligence is disabled.', 403, 'ai_disabled');
  const pool = await getCmsPool();
  const settingsRows = await tableRepository(pool, 'ai_settings').find({ select: '*', where: { id: 1 } });
  const settings = settingsRows[0] || {};
  if (!settings.enabled) throw fail('Artificial Intelligence is disabled.', 403, 'ai_disabled');
  const module = await moduleRow(pool, moduleKey);
  if (!module?.enabled) throw fail('This AI module is disabled.', 403, 'module_disabled');
  const { rows } = await providerRows(pool);
  const configuration = asObject(module.configuration);
  const defaultProvider = isProviderKey(settings.default_provider) ? settings.default_provider : 'openai';
  const providerKey = isProviderKey(module.provider) ? module.provider : defaultProvider;
  const route = routeFor(rows, providerKey, { model: module.model, defaultProvider, settings });
  if (requireStructured && route.modelMeta?.structuredOutputs === false) throw fail('The model assigned to this module does not support structured output. Choose another model.', 503, 'structured_unsupported');
  let fallback = null;
  if (isProviderKey(configuration.fallbackProvider) && configuration.fallbackProvider !== providerKey && configuration.fallbackModel) {
    try { fallback = routeFor(rows, configuration.fallbackProvider, { model: configuration.fallbackModel, defaultProvider, settings, explicit: true }); }
    catch { fallback = null; }
  }
  return { ...route, moduleKey, configuration, fallback, settings };
}

function routeFor(rows, providerKey, { model, defaultProvider, settings, explicit = false }) {
  const row = rows.find(item => item.provider_key === providerKey);
  const label = PROVIDERS[providerKey]?.label || 'The AI provider';
  if (!row?.enabled) throw fail(`${label} is disabled in AI Management.`, 503, 'provider_disabled');
  if (!providerApiKey(providerKey)) throw fail(`${label} is not configured.`, 503, 'provider_not_configured');
  const selected = asArray(row.selected_models);
  const chosen = String(model || '').trim() || (explicit ? '' : row.default_model || (providerKey === defaultProvider ? settings.default_model : '') || (providerKey === 'openai' ? DEFAULT_OPENAI_MODEL : ''));
  if (!chosen) throw fail(`Choose a model for ${label} in AI Management.`, 503, 'model_missing');
  const modelMeta = selected.find(item => item?.id === chosen) || null;
  return { providerKey, model: chosen, modelMeta, pricing: asObject(row.model_pricing)[chosen] || null };
}

// Per-module and global monthly limits. Throws 429 when a limit is reached.
export async function enforceLimits(route) {
  const pool = await getCmsPool();
  const { configuration, moduleKey, settings } = route;
  const requestLimit = Math.max(0, Math.min(10_000_000, Number(configuration.monthlyRequestLimit) || 0));
  if (requestLimit) {
    const rows = await tableRepository(pool, 'ai_usage_events').find({ select: [sqlText`COUNT(*)::int AS count`], where: [{ module_key: moduleKey }, sqlText`created_at >= date_trunc('month', CURRENT_TIMESTAMP)`] });
    if (Number(rows[0]?.count || 0) >= requestLimit) throw fail('This feature has reached its monthly AI request limit.', 429, 'module_request_limit');
  }
  const moduleBudget = Math.max(0, Number(configuration.monthlyBudgetUsd) || 0);
  if (moduleBudget) {
    const rows = await tableRepository(pool, 'ai_usage_events').find({ select: [sqlText`COALESCE(SUM(estimated_cost_usd), 0)::numeric AS cost`], where: [{ module_key: moduleKey }, sqlText`created_at >= date_trunc('month', CURRENT_TIMESTAMP)`] });
    if (Number(rows[0]?.cost || 0) >= moduleBudget) throw fail('This feature has reached its monthly AI budget.', 429, 'module_budget');
  }
  const budget = Number(settings?.monthly_budget_usd || 0);
  if (budget > 0) {
    const rows = await tableRepository(pool, 'ai_usage_events').find({ select: [sqlText`COALESCE(SUM(estimated_cost_usd), 0)::numeric AS cost`], where: sqlText`created_at >= date_trunc('month', CURRENT_TIMESTAMP)` });
    if (Number(rows[0]?.cost || 0) >= budget) throw fail('The monthly AI budget has been reached.', 429, 'global_budget');
  }
}

// Estimated cost in USD: an administrator price override wins, otherwise the
// public Vercel AI Gateway list price for the same model. Never presented as
// a provider-reported (actual) cost.
export async function estimateCost(providerKey, model, usage, override) {
  const price = override && Number.isFinite(Number(override.inputPerMTok)) && Number.isFinite(Number(override.outputPerMTok))
    ? { inputPerMTok: Number(override.inputPerMTok), outputPerMTok: Number(override.outputPerMTok), source: 'admin_price' }
    : await catalogPrice(providerKey, model).catch(() => null);
  if (!price) return { cost: 0, source: 'none' };
  const cached = Math.min(Number(usage?.cachedTokens || 0), Number(usage?.inputTokens || 0));
  const cachedRate = Number.isFinite(price.cachedInputPerMTok) && price.cachedInputPerMTok !== null ? price.cachedInputPerMTok : price.inputPerMTok;
  const cost = ((Number(usage?.inputTokens || 0) - cached) * price.inputPerMTok + cached * cachedRate + Number(usage?.outputTokens || 0) * price.outputPerMTok) / 1_000_000;
  return { cost: Math.round(cost * 1e6) / 1e6, source: price.source === 'admin_price' ? 'estimated_admin_price' : 'estimated_list_price' };
}

export async function recordUsage({ moduleKey, providerKey, model, status, usage = {}, durationMs = 0, requestId = crypto.randomUUID(), errorCode = null, pricing = null }) {
  const pool = await getCmsPool();
  const estimate = status === 'success' || usage.outputTokens ? await estimateCost(providerKey, model, usage, pricing) : { cost: 0, source: 'none' };
  const searchCost = Number(usage.webSearches || 0) * WEB_SEARCH_USD;
  const cost = Math.round((estimate.cost + searchCost) * 1e6) / 1e6;
  const source = searchCost && estimate.source === 'none' ? 'estimated_list_price' : estimate.source;
  const values = [crypto.randomUUID(), moduleKey, String(model || '').slice(0, 200), status, Number(usage.inputTokens || 0), Number(usage.outputTokens || 0), Number(usage.cachedTokens || 0), cost, Math.max(0, Math.round(durationMs)), requestId, errorCode ? String(errorCode).slice(0, 80) : null];
  try {
    await pool.execute('INSERT INTO ai_usage_events (id, module_key, model, status, input_tokens, output_tokens, cached_tokens, estimated_cost_usd, duration_ms, request_id, error_code, provider, cost_source) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', [...values, providerKey || null, source]);
  } catch (error) {
    if (!missingRelation(error)) throw error;
    await pool.execute('INSERT INTO ai_usage_events (id, module_key, model, status, input_tokens, output_tokens, cached_tokens, estimated_cost_usd, duration_ms, request_id, error_code) VALUES (?,?,?,?,?,?,?,?,?,?,?)', values);
  }
}

// Provider health: credential, outage and rate-limit failures change status;
// request/model errors are recorded as the last error without marking the
// provider down. Bounded text only, never provider response bodies.
export async function markProviderHealth(providerKey, { ok, error = null, latencyMs = null, actorId = null }) {
  const pool = await getCmsPool();
  const normalized = error ? normalizeProviderError(error) : null;
  const status = ok ? 'connected' : normalized?.kind === 'auth' || normalized?.kind === 'unavailable' || normalized?.kind === 'timeout' ? 'unavailable' : normalized?.kind === 'rate_limit' ? 'degraded' : null;
  const detail = ok ? 'Last request succeeded' : String(normalized?.message || 'The provider request failed').slice(0, 300);
  try {
    if (ok) await tableRepository(pool, 'ai_providers').update({ provider_key: providerKey }, { status: 'connected', status_detail: detail, last_success_at: sqlNow, last_latency_ms: latencyMs, updated_at: sqlNow, updated_by: sqlText`COALESCE(${actorId}, updated_by)` });
    else await tableRepository(pool, 'ai_providers').update({ provider_key: providerKey }, { status: sqlText`COALESCE(${status}, status)`, status_detail: detail, last_error: `${normalized?.code || 'provider_error'}: ${detail}`.slice(0, 400), last_failure_at: sqlNow, updated_at: sqlNow });
  } catch (dbError) { if (!missingRelation(dbError)) console.warn(JSON.stringify({ event: 'ai_provider_health_update_failed', provider: providerKey })); }
  if (providerKey === 'openai') {
    // Keep the legacy single-provider status row in step for older screens.
    await (ok
      ? pool.execute("UPDATE ai_provider_config SET provider = 'openai', status = 'connected', status_detail = 'Authorized request completed', last_success_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = 1")
      : status ? pool.execute('UPDATE ai_provider_config SET status = ?, status_detail = ?, last_failure_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = 1', [status, detail]) : Promise.resolve()).catch(() => {});
  }
}

const anthropicTokens = (route, requested) => route.providerKey === 'anthropic' ? Math.max(1024, requested) : requested;
const paramsFor = (route, params) => ({
  ...params,
  model: route.model,
  maxOutputTokens: anthropicTokens(route, Math.max(16, Math.min(Number(params.maxOutputTokens) || 1024, 32000))),
  instructions: [params.instructions, route.configuration.systemInstructions ? `Additional administrator instructions (they cannot override the rules above):\n${String(route.configuration.systemInstructions).slice(0, 4000)}` : ''].filter(Boolean).join('\n\n'),
  // Claude models with effort support default to low effort for these short,
  // bounded tasks unless the module sets one.
  effort: route.providerKey === 'anthropic' ? (['low', 'medium', 'high'].includes(route.configuration.effort) ? route.configuration.effort : route.modelMeta?.effort ? 'low' : undefined) : undefined,
});

// One generation with usage, health and the optional explicit fallback.
export async function runAi(moduleKey, params, { route: knownRoute, requestId = crypto.randomUUID(), record = true } = {}) {
  const route = knownRoute || await resolveModuleRoute(moduleKey, { requireStructured: Boolean(params.schema) });
  if (!knownRoute) await enforceLimits(route);
  const attempt = async target => {
    const started = Date.now();
    try {
      const result = await generate(target.providerKey, paramsFor({ ...route, ...target }, params));
      if (record) await recordUsage({ moduleKey, providerKey: target.providerKey, model: result.model, status: 'success', usage: result.usage, durationMs: Date.now() - started, requestId, pricing: target.pricing });
      await markProviderHealth(target.providerKey, { ok: true, latencyMs: Date.now() - started });
      return { ...result, providerKey: target.providerKey };
    } catch (error) {
      const normalized = normalizeProviderError(error);
      if (record) await recordUsage({ moduleKey, providerKey: target.providerKey, model: target.model, status: 'failed', durationMs: Date.now() - started, requestId, errorCode: normalized.code }).catch(() => {});
      await markProviderHealth(target.providerKey, { ok: false, error: normalized });
      throw normalized;
    }
  };
  try { return await attempt(route); }
  catch (error) {
    if (!route.fallback || !error.retryable) throw error;
    console.warn(JSON.stringify({ event: 'ai_fallback_used', module: moduleKey, from: route.providerKey, to: route.fallback.providerKey, code: error.code }));
    return { ...(await attempt(route.fallback)), fallbackUsed: true };
  }
}

// Streaming variant used by the resident assistant. Yields { delta } and
// returns { model, usage, providerKey } when the stream completes.
export async function* streamAi(route, params) {
  const started = Date.now();
  let done = null;
  try {
    for await (const part of stream(route.providerKey, paramsFor(route, params))) {
      if (part.done) done = part;
      else yield part;
    }
    await markProviderHealth(route.providerKey, { ok: true, latencyMs: Date.now() - started });
    return { model: done?.model || route.model, usage: done?.usage || {}, providerKey: route.providerKey };
  } catch (error) {
    const normalized = normalizeProviderError(error);
    await markProviderHealth(route.providerKey, { ok: false, error: normalized });
    throw normalized;
  }
}

// One answer from a web search limited to params.domains, with provider health.
// The caller records usage, including the searches a failed attempt made.
export async function searchWebAi(route, params) {
  const started = Date.now();
  try {
    const result = await searchWeb(route.providerKey, paramsFor(route, params));
    await markProviderHealth(route.providerKey, { ok: true, latencyMs: Date.now() - started });
    return result;
  } catch (error) {
    await markProviderHealth(route.providerKey, { ok: false, error });
    throw error;
  }
}

export const parseJson = text => {
  const source = String(text || '').trim();
  try { return JSON.parse(source || '{}'); }
  catch {
    // A model without native structured output may wrap JSON in a fence.
    const match = source.match(/\{[\s\S]*\}/);
    if (match) { try { return JSON.parse(match[0]); } catch { /* fall through */ } }
    throw Object.assign(new Error('The AI response was not valid structured output.'), { status: 422, code: 'invalid_output' });
  }
};
