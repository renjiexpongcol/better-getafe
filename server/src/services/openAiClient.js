import { reserveAiRequest } from './aiBudget.js';

let sdk;
const clients = new Map();

// Public CMS requests can import AI routes without loading the provider SDK.
// `baseURL` lets the same OpenAI SDK reach OpenAI-compatible endpoints such as
// the Vercel AI Gateway; omit it for OpenAI itself.
export async function openAiClient(options) {
  const { reserve = true, ...clientOptions } = options;
  const key = JSON.stringify([clientOptions.apiKey, clientOptions.timeout, clientOptions.maxRetries, clientOptions.baseURL || '', reserve]);
  if (clients.has(key)) return clients.get(key);
  const { default: OpenAI } = await (sdk ||= import('openai').catch(error => { sdk = null; throw error; }));
  const client = new OpenAI({ ...clientOptions, fetch: async (input, init) => {
    // Generation requests count against the daily AI allowance; free
    // metadata calls (model discovery) pass reserve: false.
    if (reserve) await reserveAiRequest(init?.body);
    return globalThis.fetch(input, init);
  } });
  if (clients.size >= 8) clients.delete(clients.keys().next().value);
  clients.set(key, client);
  return client;
}
