// Provider registry for AI Management. Every AI module calls a provider
// through this file (via aiExecution.js), so adding a provider means adding
// one adapter here: listModels, generate and stream with the same shapes.
//
//   generate(key, params) -> { text, model, usage: { inputTokens, outputTokens, cachedTokens }, stopReason }
//   stream(key, params)   -> async iterator of { delta } then one { done, model, usage, stopReason }
//   params: { model, instructions, input, history, maxOutputTokens, schema: { name, schema }, effort, timeout, maxRetries }
//
// API keys never leave the server: they are read from the encrypted settings
// (or deployment environment) at call time and are not logged or returned.
import { config } from '../config/index.js';
import { openAiClient } from './openAiClient.js';
import { reserveAiRequest } from './aiBudget.js';

export const GATEWAY_BASE_URL = 'https://ai-gateway.vercel.sh/v1';

export const PROVIDERS = {
  openai: {
    key: 'openai', label: 'OpenAI', setting: 'ai.openaiApiKey', env: 'OPENAI_API_KEY',
    keyHint: 'sk-…', docsUrl: 'https://platform.openai.com/api-keys', embeddings: true,
  },
  anthropic: {
    key: 'anthropic', label: 'Anthropic (Claude)', setting: 'ai.anthropicApiKey', env: 'ANTHROPIC_API_KEY',
    keyHint: 'sk-ant-…', docsUrl: 'https://platform.claude.com/settings/keys', embeddings: false,
  },
  vercel_gateway: {
    key: 'vercel_gateway', label: 'Vercel AI Gateway', setting: 'ai.vercelAiGatewayApiKey', env: 'AI_GATEWAY_API_KEY',
    keyHint: 'AI Gateway API key', docsUrl: 'https://vercel.com/docs/ai-gateway', embeddings: true,
  },
};
export const PROVIDER_KEYS = Object.keys(PROVIDERS);
export const isProviderKey = value => Object.hasOwn(PROVIDERS, value);

export function providerApiKey(providerKey) {
  const provider = PROVIDERS[providerKey];
  if (!provider) return '';
  let configured = '';
  try { configured = String(config.get(provider.setting) || '').trim(); } catch { configured = ''; }
  return configured || String(process.env[provider.env] || '').trim();
}

// Masked display only: never more than the last four characters.
export function maskedKey(providerKey) {
  const value = providerApiKey(providerKey);
  return value ? `••••${value.slice(-4)}` : '';
}

const fail = (message, extra = {}) => Object.assign(new Error(message), extra);

// Turn SDK and HTTP failures into one shape without exposing provider bodies,
// which can echo request content. `kind` drives provider health and fallback.
export function normalizeProviderError(error) {
  if (error?.normalized) return error;
  const status = Number(error?.status) || 0;
  const timeout = /timeout/i.test(String(error?.name || '')) || error?.code === 'ETIMEDOUT';
  let kind = 'provider_error', message = 'The AI provider request failed.', httpStatus = 503;
  if (error?.code === 'AI_DAILY_BUDGET_EXCEEDED' || error?.code === 'AI_BUDGET_UNAVAILABLE') { kind = 'quota'; message = error.message; httpStatus = error.status || 429; }
  else if (status === 401 || status === 403) { kind = 'auth'; message = 'The provider rejected the API key or its permissions.'; httpStatus = 422; }
  else if (status === 404) { kind = 'model'; message = 'The provider does not offer the selected model to this key.'; httpStatus = 422; }
  else if (status === 400 || status === 422) { kind = 'request'; message = 'The provider rejected the request settings for this model.'; httpStatus = 422; }
  else if (status === 429) { kind = 'rate_limit'; message = 'The provider rate limit or credit balance was reached. Try again later.'; httpStatus = 429; }
  else if (status >= 500 || timeout || !status) { kind = timeout ? 'timeout' : 'unavailable'; message = timeout ? 'The AI provider did not respond in time.' : 'The AI provider is temporarily unavailable.'; httpStatus = 503; }
  if (error?.code === 'refused') { kind = 'refused'; message = 'The model declined this request.'; httpStatus = 422; }
  if (error?.code === 'truncated') { kind = 'truncated'; message = 'The model reached its output limit before finishing. Raise the module token limit.'; httpStatus = 422; }
  return fail(message, { normalized: true, kind, status: httpStatus, providerStatus: status || null, code: `${kind}${status ? `_${status}` : ''}`.slice(0, 80), retryable: ['rate_limit', 'timeout', 'unavailable'].includes(kind) });
}

// ---------------------------------------------------------------------------
// Public Vercel AI Gateway catalog: model metadata and list prices (per token).
// It needs no key and is used to estimate costs for every provider's models.
let catalog = { at: 0, models: null, pending: null };
export async function gatewayCatalog() {
  if (catalog.models && Date.now() - catalog.at < 6 * 3600_000) return catalog.models;
  catalog.pending ||= fetch(`${GATEWAY_BASE_URL}/models`, { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' } })
    .then(async response => {
      if (!response.ok) throw new Error(`catalog ${response.status}`);
      const body = await response.json();
      catalog = { at: Date.now(), models: Array.isArray(body?.data) ? body.data : [], pending: null };
      return catalog.models;
    })
    .catch(() => { catalog.pending = null; return catalog.models || []; });
  return catalog.pending;
}
const perMillion = value => Number.isFinite(Number(value)) && value !== null && value !== '' ? Number(value) * 1_000_000 : null;
const catalogIds = (providerKey, model) => {
  if (providerKey === 'vercel_gateway') return [model];
  const prefix = providerKey === 'anthropic' ? 'anthropic' : 'openai';
  // Gateway slugs sometimes write a minor version with a dot (claude-x-5.5).
  return [`${prefix}/${model}`, `${prefix}/${model.replace(/-(\d+)-(\d+)$/, '-$1.$2')}`];
};
export async function catalogPrice(providerKey, model) {
  const models = await gatewayCatalog();
  const entry = models.find(item => catalogIds(providerKey, model).includes(item.id));
  const input = perMillion(entry?.pricing?.input), output = perMillion(entry?.pricing?.output);
  return input === null || output === null ? null : { inputPerMTok: input, outputPerMTok: output, cachedInputPerMTok: perMillion(entry.pricing.input_cache_read), source: 'gateway_catalog' };
}

// ---------------------------------------------------------------------------
// Clients
let anthropicSdk;
const anthropicClients = new Map();
async function anthropicClient({ apiKey, timeout, maxRetries, reserve = true }) {
  const cacheKey = JSON.stringify([apiKey, timeout, maxRetries, reserve]);
  if (anthropicClients.has(cacheKey)) return anthropicClients.get(cacheKey);
  const { default: Anthropic } = await (anthropicSdk ||= import('@anthropic-ai/sdk').catch(error => { anthropicSdk = null; throw error; }));
  const client = new Anthropic({ apiKey, timeout, maxRetries, fetch: async (input, init) => {
    if (reserve) await reserveAiRequest(init?.body);
    return globalThis.fetch(input, init);
  } });
  if (anthropicClients.size >= 8) anthropicClients.delete(anthropicClients.keys().next().value);
  anthropicClients.set(cacheKey, client);
  return client;
}
const requireKey = providerKey => {
  const apiKey = providerApiKey(providerKey);
  if (!apiKey) throw fail(`${PROVIDERS[providerKey]?.label || 'The AI provider'} is not configured.`, { normalized: true, kind: 'not_configured', status: 503, code: 'not_configured', retryable: false });
  return apiKey;
};
const clientFor = async (providerKey, { timeout = 30000, maxRetries = 1, reserve = true } = {}) => {
  const apiKey = requireKey(providerKey);
  if (providerKey === 'anthropic') return anthropicClient({ apiKey, timeout, maxRetries, reserve });
  if (providerKey === 'vercel_gateway') return openAiClient({ apiKey, timeout, maxRetries, baseURL: GATEWAY_BASE_URL, reserve });
  return openAiClient({ apiKey, timeout, maxRetries, reserve });
};

// Conversation history must start with a user turn and alternate for
// Anthropic; the other providers accept the same cleaned list.
const cleanHistory = history => {
  const turns = (Array.isArray(history) ? history : [])
    .filter(turn => ['user', 'assistant'].includes(turn?.role) && typeof turn.content === 'string' && turn.content.trim())
    .map(turn => ({ role: turn.role, content: turn.content }));
  while (turns.length && turns[0].role !== 'user') turns.shift();
  const merged = [];
  for (const turn of turns) {
    if (merged.at(-1)?.role === turn.role) merged.at(-1).content += `\n\n${turn.content}`;
    else merged.push({ ...turn });
  }
  while (merged.at(-1)?.role === 'user') merged.pop();
  return merged;
};

// ---------------------------------------------------------------------------
// Model discovery (free metadata calls; not counted against the AI allowance)
const OPENAI_TEXT_MODEL = /^(gpt-|o\d|chatgpt-)/i;
const OPENAI_EXCLUDED = /(embedding|tts|whisper|dall-e|image|audio|realtime|transcribe|moderation|search|computer-use)/i;
export async function listModels(providerKey) {
  try {
    if (providerKey === 'vercel_gateway') {
      const models = await gatewayCatalog();
      return models.filter(item => item.type === 'language').map(item => ({ id: item.id, name: item.name || item.id, owner: item.owned_by || '', contextWindow: item.context_window || null, maxOutputTokens: item.max_tokens || null, structuredOutputs: true }));
    }
    const client = await clientFor(providerKey, { timeout: 15000, maxRetries: 1, reserve: false });
    const found = [];
    for await (const model of client.models.list()) {
      if (providerKey === 'anthropic') {
        found.push({ id: model.id, name: model.display_name || model.id, contextWindow: model.max_input_tokens || null, maxOutputTokens: model.max_tokens || null,
          structuredOutputs: model.capabilities?.structured_outputs?.supported !== false, effort: model.capabilities?.effort?.low?.supported === true });
      } else if (OPENAI_TEXT_MODEL.test(model.id) && !OPENAI_EXCLUDED.test(model.id)) {
        found.push({ id: model.id, name: model.id, structuredOutputs: true });
      }
      if (found.length >= 300) break;
    }
    return found.sort((a, b) => a.id.localeCompare(b.id));
  } catch (error) { throw normalizeProviderError(error); }
}

// Free credential check: lists models (OpenAI, Anthropic) or reads the
// Gateway credit balance, which needs a valid key but runs no inference.
export async function verifyCredential(providerKey) {
  const apiKey = requireKey(providerKey);
  try {
    if (providerKey === 'vercel_gateway') {
      const response = await fetch(`${GATEWAY_BASE_URL}/credits`, { headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw Object.assign(new Error('gateway'), { status: response.status });
      const body = await response.json();
      return { credits: { balanceUsd: body?.balance ?? null, totalUsedUsd: body?.total_used ?? null, tokenPass: body?.token_pass ? { remainingUsd: body.token_pass.remaining ?? null, resetsAt: body.token_pass.resets_at || null } : null } };
    }
    const client = await clientFor(providerKey, { timeout: 15000, maxRetries: 1, reserve: false });
    const page = await client.models.list();
    return { modelCount: Array.isArray(page?.data) ? page.data.length : null };
  } catch (error) { throw normalizeProviderError(error); }
}

export async function modelAvailable(providerKey, model) {
  if (!model) return false;
  if (providerKey === 'vercel_gateway') return (await gatewayCatalog()).some(item => item.id === model && item.type === 'language');
  try {
    const client = await clientFor(providerKey, { timeout: 15000, maxRetries: 1, reserve: false });
    await client.models.retrieve(model);
    return true;
  } catch (error) {
    if (Number(error?.status) === 404) return false;
    throw normalizeProviderError(error);
  }
}

// ---------------------------------------------------------------------------
// Generation
function anthropicRequest(params) {
  const outputConfig = {};
  if (params.schema) outputConfig.format = { type: 'json_schema', schema: params.schema.schema };
  if (params.effort) outputConfig.effort = params.effort;
  return {
    model: params.model,
    max_tokens: params.maxOutputTokens,
    ...(params.instructions ? { system: params.instructions } : {}),
    messages: [...cleanHistory(params.history), { role: 'user', content: String(params.input ?? '') }],
    ...(Object.keys(outputConfig).length ? { output_config: outputConfig } : {}),
  };
}
const anthropicText = message => (message?.content || []).filter(block => block.type === 'text').map(block => block.text).join('');
const anthropicUsage = usage => ({ inputTokens: Number(usage?.input_tokens || 0) + Number(usage?.cache_read_input_tokens || 0) + Number(usage?.cache_creation_input_tokens || 0), outputTokens: Number(usage?.output_tokens || 0), cachedTokens: Number(usage?.cache_read_input_tokens || 0) });
const checkAnthropicStop = (message, structured) => {
  if (message?.stop_reason === 'refusal') throw normalizeProviderError({ code: 'refused' });
  if (structured && message?.stop_reason === 'max_tokens') throw normalizeProviderError({ code: 'truncated' });
};

function gatewayRequest(params, stream = false) {
  return {
    model: params.model,
    max_tokens: params.maxOutputTokens,
    messages: [...(params.instructions ? [{ role: 'system', content: params.instructions }] : []), ...cleanHistory(params.history), { role: 'user', content: String(params.input ?? '') }],
    ...(params.schema ? { response_format: { type: 'json_schema', json_schema: { name: params.schema.name, strict: true, schema: params.schema.schema } } } : {}),
    ...(stream ? { stream: true, stream_options: { include_usage: true } } : {}),
  };
}
const gatewayUsage = usage => ({ inputTokens: Number(usage?.prompt_tokens || 0), outputTokens: Number(usage?.completion_tokens || 0), cachedTokens: Number(usage?.prompt_tokens_details?.cached_tokens || 0) });

function openAiRequest(params) {
  const history = cleanHistory(params.history);
  return {
    model: params.model,
    max_output_tokens: params.maxOutputTokens,
    ...(params.instructions ? { instructions: params.instructions } : {}),
    input: history.length ? [...history, { role: 'user', content: String(params.input ?? '') }] : String(params.input ?? ''),
    ...(params.schema ? { text: { format: { type: 'json_schema', name: params.schema.name, strict: true, schema: params.schema.schema } } } : {}),
  };
}
const openAiUsage = usage => ({ inputTokens: Number(usage?.input_tokens || 0), outputTokens: Number(usage?.output_tokens || 0), cachedTokens: Number(usage?.input_tokens_details?.cached_tokens || usage?.cached_input_tokens || 0) });

export async function generate(providerKey, params) {
  if (!isProviderKey(providerKey)) throw fail('Unknown AI provider.', { status: 422 });
  const client = await clientFor(providerKey, { timeout: params.timeout || 30000, maxRetries: params.maxRetries ?? 1 });
  try {
    if (providerKey === 'anthropic') {
      const message = await client.messages.create(anthropicRequest(params));
      checkAnthropicStop(message, Boolean(params.schema));
      return { text: anthropicText(message), model: message.model || params.model, usage: anthropicUsage(message.usage), stopReason: message.stop_reason || null };
    }
    if (providerKey === 'vercel_gateway') {
      const completion = await client.chat.completions.create(gatewayRequest(params));
      const choice = completion.choices?.[0];
      if (params.schema && choice?.finish_reason === 'length') throw normalizeProviderError({ code: 'truncated' });
      return { text: String(choice?.message?.content || ''), model: completion.model || params.model, usage: gatewayUsage(completion.usage), stopReason: choice?.finish_reason || null };
    }
    const response = await client.responses.create(openAiRequest(params));
    return { text: String(response.output_text || ''), model: response.model || params.model, usage: openAiUsage(response.usage), stopReason: response.status || null };
  } catch (error) { throw normalizeProviderError(error); }
}

export async function* stream(providerKey, params) {
  if (!isProviderKey(providerKey)) throw fail('Unknown AI provider.', { status: 422 });
  const client = await clientFor(providerKey, { timeout: params.timeout || 30000, maxRetries: params.maxRetries ?? 1 });
  try {
    if (providerKey === 'anthropic') {
      const messageStream = client.messages.stream(anthropicRequest(params));
      for await (const event of messageStream) {
        if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') yield { delta: event.delta.text };
      }
      const message = await messageStream.finalMessage();
      if (message?.stop_reason === 'refusal') throw normalizeProviderError({ code: 'refused' });
      yield { done: true, model: message.model || params.model, usage: anthropicUsage(message.usage), stopReason: message.stop_reason || null };
      return;
    }
    if (providerKey === 'vercel_gateway') {
      const chunks = await client.chat.completions.create(gatewayRequest(params, true));
      let model = params.model, usage = null, stopReason = null;
      for await (const chunk of chunks) {
        model = chunk.model || model;
        const choice = chunk.choices?.[0];
        if (typeof choice?.delta?.content === 'string' && choice.delta.content) yield { delta: choice.delta.content };
        if (choice?.finish_reason) stopReason = choice.finish_reason;
        if (chunk.usage) usage = chunk.usage;
      }
      yield { done: true, model, usage: gatewayUsage(usage), stopReason };
      return;
    }
    const events = await client.responses.create({ ...openAiRequest(params), stream: true });
    let model = params.model, usage = null;
    for await (const event of events) {
      if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') yield { delta: event.delta };
      if (event.type === 'response.completed') { model = event.response?.model || model; usage = event.response?.usage; }
    }
    yield { done: true, model, usage: openAiUsage(usage), stopReason: 'completed' };
  } catch (error) { throw normalizeProviderError(error); }
}
