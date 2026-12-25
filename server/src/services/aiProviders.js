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
export const DEFAULT_OPENAI_MODEL = 'gpt-6-luna';

// OpenAI models with an announced shutdown. Requests to them fail after the
// date, so AI Management names every place that still uses one.
// https://developers.openai.com/api/docs/deprecations
const RETIRING_OPENAI = { pattern: /^(?:openai\/)?gpt-4\.1(?:-mini)?(?:-\d{4}-\d{2}-\d{2})?$/, date: '2027-01-14' };
export const retiringModel = model => RETIRING_OPENAI.pattern.test(String(model || '')) ? { model, date: RETIRING_OPENAI.date, replacement: DEFAULT_OPENAI_MODEL } : null;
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

// OpenAI's GPT-5 and later models think before they answer, and that counts
// against the same output limit. Without extra room a short limit can be used
// up before the answer is finished, or even started.
const THINKING_TOKENS = 2000;
export function openAiReasoning(model) {
  const name = String(model || '').replace(/^openai\//, '');
  const thinks = /^(?:o\d|gpt-(?:[5-9]|\d{2}))/.test(name) && !/chat/.test(name);
  // Low effort suits these short tasks. The "pro" models do not accept it.
  return { extraTokens: thinks ? THINKING_TOKENS : 0, effort: thinks && !/-pro\b/.test(name) ? 'low' : null };
}

function gatewayRequest(params, stream = false) {
  return {
    model: params.model,
    max_tokens: params.maxOutputTokens + openAiReasoning(params.model).extraTokens,
    messages: [...(params.instructions ? [{ role: 'system', content: params.instructions }] : []), ...cleanHistory(params.history), { role: 'user', content: String(params.input ?? '') }],
    ...(params.schema ? { response_format: { type: 'json_schema', json_schema: { name: params.schema.name, strict: true, schema: params.schema.schema } } } : {}),
    ...(stream ? { stream: true, stream_options: { include_usage: true } } : {}),
  };
}
const gatewayUsage = usage => ({ inputTokens: Number(usage?.prompt_tokens || 0), outputTokens: Number(usage?.completion_tokens || 0), cachedTokens: Number(usage?.prompt_tokens_details?.cached_tokens || 0) });

function openAiRequest(params) {
  const history = cleanHistory(params.history);
  const { extraTokens, effort } = openAiReasoning(params.model);
  return {
    model: params.model,
    max_output_tokens: params.maxOutputTokens + extraTokens,
    ...(effort ? { reasoning: { effort } } : {}),
    ...(params.instructions ? { instructions: params.instructions } : {}),
    input: history.length ? [...history, { role: 'user', content: String(params.input ?? '') }] : String(params.input ?? ''),
    ...(params.schema ? { text: { format: { type: 'json_schema', name: params.schema.name, strict: true, schema: params.schema.schema } } } : {}),
  };
}
const openAiUsage = usage => ({ inputTokens: Number(usage?.input_tokens || 0), outputTokens: Number(usage?.output_tokens || 0), cachedTokens: Number(usage?.input_tokens_details?.cached_tokens || usage?.cached_input_tokens || 0) });

export async function generate(providerKey, params) {
  if (!isProviderKey(providerKey)) throw fail('Unknown AI provider.', { status: 422 });
  const client = await clientFor(providerKey, { timeout: params.timeout || 30000, maxRetries: params.maxRetries ?? 1, reserve: params.reserve !== false });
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
    if (response.status === 'incomplete' && (params.schema || !response.output_text)) throw normalizeProviderError({ code: 'truncated' });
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
    let model = params.model, usage = null, stopReason = 'completed';
    for await (const event of events) {
      if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') yield { delta: event.delta };
      if (event.type === 'response.failed' || event.type === 'error') throw normalizeProviderError({ status: 502 });
      if (event.type === 'response.completed' || event.type === 'response.incomplete') { model = event.response?.model || model; usage = event.response?.usage; stopReason = event.response?.status || stopReason; }
    }
    yield { done: true, model, usage: openAiUsage(usage), stopReason };
  } catch (error) { throw normalizeProviderError(error); }
}

// ---------------------------------------------------------------------------
// Web search
//
// searchWeb(key, params) -> { text, citations: [{ url, title }], model, usage }
//   extra params: { domains (omit to search the whole web), blockedDomains (sent
//   to OpenAI beside domains, to Anthropic instead of them), maxSearches, signal, onResults(urls) }
//
// Each provider runs the search itself and reports its sources in its own
// shape. Both are returned as text with [n] markers, where n is the position
// in `citations`. The Vercel gateway's search tools work differently and are
// not supported here.
export const WEB_SEARCH_PROVIDERS = ['openai', 'anthropic'];
// OpenAI refuses the approved-site list on gpt-4.1-mini, so its whole GPT-4
// generation is left out of searches limited to an agency's website. A search of
// the wider web sends no list, so those models can still do that.
export const NO_SITE_LIST_MODEL_PREFIX = 'gpt-4';
export const supportsSiteSearch = (providerKey, model) => WEB_SEARCH_PROVIDERS.includes(providerKey)
  && !(providerKey === 'openai' && String(model || '').startsWith(NO_SITE_LIST_MODEL_PREFIX));

export const supportsWiderSearch = (providerKey, model) => WEB_SEARCH_PROVIDERS.includes(providerKey)
  && !(providerKey === 'openai' && String(model || '').startsWith('gpt-4.1-nano'));

// Collects citations and marks their place in the text. Placeholders keep a
// literal "[1]" written by the model from passing as one of ours.
function citationCollector() {
  const citations = [], numbers = new Map();
  return {
    mark({ url, title }) {
      if (!numbers.has(url)) { citations.push({ url, title: title || '' }); numbers.set(url, citations.length); }
      return `\u0001${numbers.get(url)}\u0002`;
    },
    finish: text => ({
      text: text.replace(/\[\d+(?:\s*,\s*\d+)*\]/g, '').replace(/\u0001(\d+)\u0002(?:\s*\u0001\1\u0002)+/g, '\u0001$1\u0002').replace(/\u0001(\d+)\u0002/g, '[$1]').trim(),
      citations,
    }),
  };
}

const INLINE_LINK = /(\()?\[([^\]\n]*)\]\((https?:\/\/[^\s)]+)\)(\))?/g;
// "([site](url))" is only a citation. A link inside a sentence keeps its words,
// which the sentence needs: "Apply through the [SSS website](url)". A bare site
// name is a citation only after a finished phrase or another citation.
const replaceLinks = (text, mark) => text.replace(INLINE_LINK, (_, open, label, url, close, offset) => {
  const citation = open || (/^[^\s]+\.[^\s]+$/.test(label) && /[.!?,;)\u0002][\s*_]*$/.test(text.slice(0, offset)));
  const marker = mark(url, label);
  return citation ? marker : `${label}${marker && ` ${marker}`}${close || ''}`;
});

export function openAiSearchAnswer(output) {
  const items = Array.isArray(output) ? output : [];
  const lastSearch = items.findLastIndex(item => item?.type === 'web_search_call');
  const collector = citationCollector();
  let text = '';
  for (const part of items.slice(lastSearch + 1).filter(item => item?.type === 'message').flatMap(item => item.content || [])) {
    if (part?.type === 'refusal') throw normalizeProviderError({ code: 'refused' });
    if (part?.type !== 'output_text') continue;
    let value = String(part.text || '');
    const annotations = (part.annotations || []).filter(item => item?.type === 'url_citation' && item.url).sort((a, b) => a.start_index - b.start_index);
    const titles = new Map(annotations.map(item => [item.url, item.title]));
    // A citation is normally a link written into the text, replaced below. One
    // that only covers a passage gets its marker after that passage.
    const spans = annotations.filter(item => !/\]\(https?:/.test(value.slice(item.start_index, item.end_index + 1)))
      .map(item => ({ at: item.end_index, marker: collector.mark(item) }));
    for (const { at, marker } of spans.reverse()) value = `${value.slice(0, at)}${marker}${value.slice(at)}`;
    text += replaceLinks(value, (url, label) => collector.mark({ url, title: titles.get(url) || label }));
  }
  return collector.finish(text);
}

export function anthropicSearchAnswer(content) {
  const blocks = Array.isArray(content) ? content : [];
  // Text before the last search is the model saying that it will search.
  const lastSearch = blocks.findLastIndex(block => block?.type === 'web_search_tool_result');
  const collector = citationCollector();
  const text = blocks.slice(lastSearch + 1).filter(block => block?.type === 'text').map(block => {
    const markers = [...new Set((block.citations || []).filter(item => item?.type === 'web_search_result_location' && item.url).map(collector.mark))];
    const body = replaceLinks(String(block.text || ''), () => '');
    return markers.length ? `${body.trimEnd()} ${markers.join('')}${body.match(/\s*$/)[0]}` : body;
  }).join('');
  return collector.finish(text);
}

export async function searchWeb(providerKey, params) {
  if (!WEB_SEARCH_PROVIDERS.includes(providerKey)) throw fail('This AI provider does not support web search here.', { normalized: true, kind: 'request', status: 422, code: 'web_search_unsupported', retryable: false });
  // Searches are billed one by one, so a failed request is not repeated.
  const client = await clientFor(providerKey, { timeout: params.timeout || 35000, maxRetries: 0, reserve: params.reserve !== false });
  const options = { signal: params.signal };
  const usage = { inputTokens: 0, outputTokens: 0, cachedTokens: 0, webSearches: 0 };
  const add = next => { for (const field of ['inputTokens', 'outputTokens', 'cachedTokens']) usage[field] += next[field]; };
  const report = urls => { if (urls.length) params.onResults?.(urls); };
  try {
    if (providerKey === 'anthropic') {
      const request = { ...anthropicRequest(params), tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: params.maxSearches, ...(params.domains ? { allowed_domains: params.domains } : params.blockedDomains?.length ? { blocked_domains: params.blockedDomains } : {}), user_location: { type: 'approximate', timezone: 'Asia/Manila' } }] };
      const content = [];
      let message;
      // A long search can pause; the paused turn is sent back to continue it.
      for (let turn = 0; turn < 3; turn++) {
        const messageStream = client.messages.stream(content.length ? { ...request, messages: [...request.messages, { role: 'assistant', content: [...content] }] } : request, options);
        for await (const event of messageStream) {
          const block = event.type === 'content_block_start' ? event.content_block : null;
          if (block?.type === 'web_search_tool_result' && Array.isArray(block.content)) report(block.content.map(item => item.url).filter(Boolean));
        }
        message = await messageStream.finalMessage();
        add(anthropicUsage(message.usage));
        usage.webSearches += Number(message.usage?.server_tool_use?.web_search_requests || 0);
        content.push(...message.content);
        if (message.stop_reason !== 'pause_turn') break;
      }
      checkAnthropicStop(message, true);
      if (message.stop_reason === 'pause_turn') throw normalizeProviderError({ code: 'truncated' });
      return { ...anthropicSearchAnswer(content), model: message.model || params.model, usage };
    }
    const events = await client.responses.create({
      ...openAiRequest(params), stream: true,
      tools: [{ type: 'web_search', ...(params.domains ? { filters: { allowed_domains: params.domains, ...(params.blockedDomains?.length ? { blocked_domains: params.blockedDomains } : {}) } } : {}), user_location: { type: 'approximate', country: 'PH', timezone: 'Asia/Manila' } }],
      tool_choice: 'required', max_tool_calls: params.maxSearches, include: ['web_search_call.action.sources'],
    }, options);
    let response = null;
    for await (const event of events) {
      if (event.type === 'response.output_item.done' && event.item?.type === 'web_search_call') {
        // Only a search is charged; opening a page it found is not.
        if (event.item.action?.type === 'search') usage.webSearches += 1;
        report((event.item.action?.sources || []).map(item => item.url).filter(Boolean));
      }
      if (['response.completed', 'response.incomplete', 'response.failed'].includes(event.type)) response = event.response;
    }
    if (response) add(openAiUsage(response.usage));
    if (response?.status === 'incomplete') throw normalizeProviderError({ code: 'truncated' });
    if (response?.status !== 'completed') throw normalizeProviderError({ status: 502 });
    return { ...openAiSearchAnswer(response.output), model: response.model || params.model, usage };
  } catch (error) {
    // Searches already made are charged even when the answer fails.
    throw Object.assign(normalizeProviderError(params.signal?.aborted ? { name: 'TimeoutError' } : error), { usage });
  }
}
