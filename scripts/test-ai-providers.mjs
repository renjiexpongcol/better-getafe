// Multi-provider AI management: provider routing, limits, cost estimates,
// error normalization and secret masking. No network, database or provider
// calls: the database, settings, budget and provider clients are replaced.
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

const settings = new Map();
const db = {
  migrated: true,
  aiSettings: { enabled: true, default_provider: 'openai', default_model: 'gpt-test', monthly_budget_usd: 0 },
  modules: { smart_search: { enabled: true, model: null, provider: null, configuration: {} } },
  providers: [],
  usage: [],
  monthCount: 0,
  monthCost: 0,
};
const relationMissing = () => Object.assign(new Error('relation "ai_providers" does not exist'), { code: '42P01' });
const pool = {
  async execute(sql, params = []) {
    if (/FROM ai_providers/.test(sql)) { if (!db.migrated) throw relationMissing(); return [db.providers]; }
    if (/FROM ai_provider_config/.test(sql)) return [[{ status: 'connected' }]];
    if (/SELECT \* FROM ai_settings/.test(sql)) return [[db.aiSettings]];
    if (/FROM ai_modules WHERE module_key = \?/.test(sql)) {
      if (!db.migrated && /provider/.test(sql)) throw Object.assign(new Error('column "provider" does not exist'), { code: '42703' });
      return [[db.modules[params[0]]].filter(Boolean)];
    }
    if (/COUNT\(\*\)::int AS count FROM ai_usage_events/.test(sql)) return [[{ count: db.monthCount }]];
    if (/SUM\(estimated_cost_usd\)/.test(sql)) return [[{ cost: db.monthCost }]];
    if (/INSERT INTO ai_usage_events/.test(sql)) { if (!db.migrated && /provider/.test(sql)) throw relationMissing(); db.usage.push({ sql, params }); return [{}]; }
    if (/UPDATE ai_provider/.test(sql)) return [{}];
    throw new Error(`Unexpected SQL in test: ${sql}`);
  },
};
mock.module('../server/src/services/database.js', { namedExports: { getCmsPool: async () => pool } });
mock.module('../server/src/config/index.js', { namedExports: { config: { get: key => settings.get(key) || '', snapshot: () => ({ metadata: {} }), update: async () => {} } } });
mock.module('../server/src/services/aiBudget.js', { namedExports: { reserveAiRequest: async () => {} } });

// Fake provider clients: each call pops the next scripted outcome.
const requests = [];
const outcomes = { openai: [], anthropic: [] };
const fakeClient = key => ({
  responses: { create: async request => { requests.push(request); const next = outcomes[key].shift(); if (next instanceof Error) throw next; return next; } },
  chat: { completions: { create: async () => { throw new Error('unused'); } } },
  models: { list: async () => ({ data: [] }) },
});
mock.module('../server/src/services/openAiClient.js', { namedExports: { openAiClient: async () => fakeClient('openai') } });

// Public Gateway catalog (no key): used for list-price estimates.
globalThis.fetch = async url => {
  if (String(url).endsWith('/v1/models')) return new Response(JSON.stringify({ data: [
    { id: 'openai/gpt-test', type: 'language', pricing: { input: '0.000002', output: '0.000008', input_cache_read: '0.0000005' } },
  ] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  throw new Error(`Unexpected fetch in test: ${url}`);
};

const providers = await import('../server/src/services/aiProviders.js');
const execution = await import('../server/src/services/aiExecution.js');

const providerRow = (key, extra = {}) => ({ provider_key: key, enabled: true, status: 'connected', default_model: null, selected_models: [], model_pricing: {}, ...extra });
const reset = () => {
  settings.clear();
  settings.set('ai.openaiApiKey', 'sk-test-openai-000000000000abcd');
  db.migrated = true;
  db.aiSettings = { enabled: true, default_provider: 'openai', default_model: 'gpt-test', monthly_budget_usd: 0 };
  db.modules = { smart_search: { enabled: true, model: null, provider: null, configuration: {} } };
  db.providers = [providerRow('openai'), providerRow('anthropic', { enabled: false, status: 'not_configured' }), providerRow('vercel_gateway', { enabled: false, status: 'not_configured' })];
  db.usage = []; db.monthCount = 0; db.monthCost = 0;
  outcomes.openai = []; outcomes.anthropic = [];
};

test('masked keys show at most the last four characters', () => {
  reset();
  const masked = providers.maskedKey('openai');
  assert.equal(masked, '••••abcd');
  assert.ok(!masked.includes('sk-test'));
  assert.equal(providers.maskedKey('anthropic'), '');
});

test('provider errors are normalized without provider bodies or keys', () => {
  const auth = providers.normalizeProviderError(Object.assign(new Error('Incorrect API key provided: sk-secret-value'), { status: 401 }));
  assert.equal(auth.kind, 'auth');
  assert.equal(auth.status, 422);
  assert.equal(auth.retryable, false);
  assert.ok(!auth.message.includes('sk-secret'));
  assert.equal(providers.normalizeProviderError({ status: 429 }).retryable, true);
  assert.equal(providers.normalizeProviderError({ status: 404 }).kind, 'model');
  assert.equal(providers.normalizeProviderError({ status: 502 }).kind, 'unavailable');
  assert.equal(providers.normalizeProviderError({ code: 'refused' }).kind, 'refused');
  const once = providers.normalizeProviderError({ status: 500 });
  assert.equal(providers.normalizeProviderError(once), once, 'normalizing twice keeps the first result');
});

test('the global switch and module switch block every request', async () => {
  reset();
  db.aiSettings.enabled = false;
  await assert.rejects(execution.resolveModuleRoute('smart_search'), { status: 403, code: 'ai_disabled' });
  db.aiSettings.enabled = true;
  db.modules.smart_search.enabled = false;
  await assert.rejects(execution.resolveModuleRoute('smart_search'), { status: 403, code: 'module_disabled' });
});

test('modules use the default provider and global default model when unassigned', async () => {
  reset();
  const route = await execution.resolveModuleRoute('smart_search');
  assert.equal(route.providerKey, 'openai');
  assert.equal(route.model, 'gpt-test');
  assert.equal(route.fallback, null);
});

test('a module assigned to a disabled or unconfigured provider fails clearly instead of switching', async () => {
  reset();
  db.modules.smart_search.provider = 'anthropic';
  await assert.rejects(execution.resolveModuleRoute('smart_search'), { status: 503, code: 'provider_disabled' });
  db.providers[1].enabled = true;
  await assert.rejects(execution.resolveModuleRoute('smart_search'), { status: 503, code: 'provider_not_configured' });
  settings.set('ai.anthropicApiKey', 'sk-ant-test-0000000000000000wxyz');
  await assert.rejects(execution.resolveModuleRoute('smart_search'), { status: 503, code: 'model_missing' });
  db.providers[1].default_model = 'claude-test';
  const route = await execution.resolveModuleRoute('smart_search');
  assert.equal(route.providerKey, 'anthropic');
  assert.equal(route.model, 'claude-test');
});

test('before migration 076 the legacy OpenAI-only behaviour is kept', async () => {
  reset();
  db.migrated = false;
  const { migrated, rows } = await execution.providerRows(pool);
  assert.equal(migrated, false);
  assert.equal(rows.find(row => row.provider_key === 'openai').enabled, true);
  assert.equal(rows.find(row => row.provider_key === 'anthropic').enabled, false);
  const route = await execution.resolveModuleRoute('smart_search');
  assert.equal(route.providerKey, 'openai');
  await execution.recordUsage({ moduleKey: 'smart_search', providerKey: 'openai', model: 'gpt-test', status: 'success', usage: { inputTokens: 10, outputTokens: 5 } });
  assert.equal(db.usage.length, 1);
  assert.ok(!/provider/.test(db.usage[0].sql), 'falls back to the legacy usage insert');
});

test('module request limits, module budgets and the global budget return 429', async () => {
  reset();
  db.modules.smart_search.configuration = { monthlyRequestLimit: 5 };
  db.monthCount = 5;
  await assert.rejects(execution.enforceLimits(await execution.resolveModuleRoute('smart_search')), { status: 429, code: 'module_request_limit' });
  db.modules.smart_search.configuration = { monthlyBudgetUsd: 1 };
  db.monthCost = 1.5;
  await assert.rejects(execution.enforceLimits(await execution.resolveModuleRoute('smart_search')), { status: 429, code: 'module_budget' });
  db.modules.smart_search.configuration = {};
  db.aiSettings.monthly_budget_usd = 1;
  await assert.rejects(execution.enforceLimits(await execution.resolveModuleRoute('smart_search')), { status: 429, code: 'global_budget' });
});

test('cost estimates use admin prices first, then list prices, and are labelled estimates', async () => {
  const usage = { inputTokens: 1_000_000, outputTokens: 500_000, cachedTokens: 0 };
  assert.deepEqual(await execution.estimateCost('openai', 'gpt-test', usage, { inputPerMTok: 1, outputPerMTok: 2 }), { cost: 2, source: 'estimated_admin_price' });
  assert.deepEqual(await execution.estimateCost('openai', 'gpt-test', usage, null), { cost: 6, source: 'estimated_list_price' });
  const cached = await execution.estimateCost('openai', 'gpt-test', { inputTokens: 1_000_000, outputTokens: 0, cachedTokens: 1_000_000 }, null);
  assert.equal(cached.cost, 0.5);
  assert.deepEqual(await execution.estimateCost('openai', 'unknown-model', usage, null), { cost: 0, source: 'none' });
});

test('runAi records provider usage, and never falls back unless an administrator configured it', async () => {
  reset();
  outcomes.openai.push({ output_text: '{"ok":true}', model: 'gpt-test', usage: { input_tokens: 100, output_tokens: 20 } });
  const result = await execution.runAi('smart_search', { input: 'hello', schema: { name: 's', schema: { type: 'object' } } });
  assert.equal(result.providerKey, 'openai');
  assert.deepEqual(execution.parseJson(result.text), { ok: true });
  const row = db.usage.at(-1).params;
  assert.equal(row[3], 'success');
  assert.equal(row[11], 'openai');
  assert.equal(row[12], 'estimated_list_price');

  outcomes.openai.push(Object.assign(new Error('overloaded'), { status: 503 }));
  await assert.rejects(execution.runAi('smart_search', { input: 'hello' }), { kind: 'unavailable', retryable: true });
  assert.equal(db.usage.at(-1).params[3], 'failed');
});

test('an explicit fallback is resolved for the module but a non-retryable failure never moves to it', async () => {
  reset();
  db.providers[2] = providerRow('vercel_gateway', { default_model: 'openai/gpt-test' });
  settings.set('ai.vercelAiGatewayApiKey', 'vck-test-000000000000000000efgh');
  db.modules.smart_search.configuration = { fallbackProvider: 'vercel_gateway', fallbackModel: 'openai/gpt-test' };
  const route = await execution.resolveModuleRoute('smart_search');
  assert.equal(route.fallback.providerKey, 'vercel_gateway');

  // A non-retryable failure (bad key) never moves to the fallback.
  outcomes.openai.push(Object.assign(new Error('bad key'), { status: 401 }));
  await assert.rejects(execution.runAi('smart_search', { input: 'x' }), { kind: 'auth' });
  assert.equal(db.usage.filter(item => item.params[11] === 'vercel_gateway').length, 0);
});

test('a module assigned to a connected Claude provider resolves its own model', async () => {
  reset();
  db.modules.smart_search = { enabled: true, provider: 'anthropic', model: 'claude-test', configuration: { systemInstructions: 'Prefer short answers.' } };
  db.providers[1] = providerRow('anthropic');
  settings.set('ai.anthropicApiKey', 'sk-ant-test-0000000000000000wxyz');
  const route = await execution.resolveModuleRoute('smart_search');
  assert.equal(route.providerKey, 'anthropic');
  assert.equal(route.model, 'claude-test');
});

test('models that think get room for it, so the answer keeps its full limit', async () => {
  reset(); requests.length = 0;
  const reply = { status: 'completed', output_text: 'ok', usage: {} };
  outcomes.openai = [reply, reply, reply];
  for (const model of ['gpt-6-luna', 'gpt-4.1-mini', 'gpt-5.4-pro']) await providers.generate('openai', { model, input: 'Hi', maxOutputTokens: 700 });
  assert.deepEqual(requests.map(request => [request.max_output_tokens, request.reasoning?.effort]), [[2700, 'low'], [700, undefined], [2700, undefined]]);
});

test('a reply cut off before any text, or inside structured output, is an error', async () => {
  reset();
  outcomes.openai = [{ status: 'incomplete', output_text: '' }, { status: 'incomplete', output_text: '{"a":' }, { status: 'incomplete', output_text: 'Most of it', usage: {} }];
  await assert.rejects(providers.generate('openai', { model: 'gpt-6-luna', input: 'Hi', maxOutputTokens: 100 }), error => error.kind === 'truncated');
  await assert.rejects(providers.generate('openai', { model: 'gpt-6-luna', input: 'Hi', maxOutputTokens: 100, schema: { name: 'a', schema: {} } }), error => error.kind === 'truncated');
  assert.equal((await providers.generate('openai', { model: 'gpt-6-luna', input: 'Hi', maxOutputTokens: 100 })).text, 'Most of it');
});

test('a cut-off or failed stream is reported, with its usage', async () => {
  reset();
  const read = async () => { const parts = []; for await (const part of providers.stream('openai', { model: 'gpt-6-luna', input: 'Hi', maxOutputTokens: 100 })) parts.push(part); return parts; };
  outcomes.openai = [(async function* () { yield { type: 'response.output_text.delta', delta: 'Part' }; yield { type: 'response.incomplete', response: { status: 'incomplete', usage: { input_tokens: 5, output_tokens: 9 } } }; })(), (async function* () { yield { type: 'response.failed', response: {} }; })()];
  const done = (await read()).at(-1);
  assert.deepEqual([done.stopReason, done.usage.outputTokens], ['incomplete', 9]);
  await assert.rejects(read(), error => error.kind === 'unavailable');
});

test('only models OpenAI is shutting down are flagged', () => {
  for (const model of ['gpt-4.1-mini', 'gpt-4.1-mini-2025-04-14', 'openai/gpt-4.1']) assert.equal(providers.retiringModel(model)?.date, '2027-01-14', model);
  for (const model of ['gpt-6-luna', 'claude-haiku-5-5', '', null]) assert.equal(providers.retiringModel(model), null);
});
