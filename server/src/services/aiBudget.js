import redis, { isRedisReady } from '../infrastructure/redis/redisClient.js';
import { redisKeys } from '../infrastructure/redis/redisKeys.js';

const positive = (value, fallback) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : fallback;
export async function reserveAiRequest(body, now = new Date()) {
  if (!isRedisReady()) throw Object.assign(new Error('AI quota verification is temporarily unavailable.'), { status: 503, code: 'AI_BUDGET_UNAVAILABLE' });
  const payload = typeof body === 'string' ? body : '{}';
  let parsed;
  try { parsed = JSON.parse(payload); } catch { parsed = {}; }
  // Reserve conservatively using input bytes plus protocol overhead, rather
  // than presenting a token estimate as provider-reported billable usage.
  // A web search adds the pages it finds, about 8,000 tokens each time.
  const searchTool = Array.isArray(parsed.tools) ? parsed.tools.find(tool => String(tool?.type || '').startsWith('web_search')) : null;
  const searchTokens = searchTool ? 8000 * Math.max(1, Number(searchTool.max_uses || parsed.max_tool_calls || 1)) : 0;
  const reservation = Buffer.byteLength(payload) + 1024 + searchTokens + Math.max(0, Number(parsed.max_output_tokens || parsed.max_tokens || 0));
  const day = now.toISOString().slice(0, 10);
  const accepted = await redis.eval(`
    local requests=tonumber(redis.call('GET',KEYS[1]) or '0')
    local tokens=tonumber(redis.call('GET',KEYS[2]) or '0')
    if requests>=tonumber(ARGV[1]) or tokens+tonumber(ARGV[3])>tonumber(ARGV[2]) then return 0 end
    redis.call('INCR',KEYS[1]); redis.call('INCRBY',KEYS[2],ARGV[3])
    redis.call('EXPIRE',KEYS[1],172800); redis.call('EXPIRE',KEYS[2],172800)
    return 1`, { keys: [redisKeys.counter('ai-daily-requests', day), redisKeys.counter('ai-daily-reservations', day)],
    arguments: [String(positive(process.env.AI_DAILY_REQUEST_LIMIT, 500)), String(positive(process.env.AI_DAILY_TOKEN_RESERVATION_LIMIT, 2000000)), String(Math.ceil(reservation))] });
  if (Number(accepted) !== 1) throw Object.assign(new Error('The daily AI allowance has been reached. Please try again tomorrow.'), { status: 429, code: 'AI_DAILY_BUDGET_EXCEEDED' });
}
