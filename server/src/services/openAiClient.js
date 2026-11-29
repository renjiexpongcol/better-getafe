let sdk;
const clients = new Map();

// Public CMS requests can import AI routes without loading the provider SDK.
export async function openAiClient(options) {
  const key = JSON.stringify([options.apiKey, options.timeout, options.maxRetries]);
  if (clients.has(key)) return clients.get(key);
  const { default: OpenAI } = await (sdk ||= import('openai').catch(error => { sdk = null; throw error; }));
  const client = new OpenAI({ ...options, fetch: async (input, init) => {
    await reserveAiRequest(init?.body);
    return globalThis.fetch(input, init);
  } });
  if (clients.size >= 8) clients.delete(clients.keys().next().value);
  clients.set(key, client);
  return client;
}
import { reserveAiRequest } from './aiBudget.js';

