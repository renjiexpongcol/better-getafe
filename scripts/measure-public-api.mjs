import fs from 'node:fs/promises';
import { performance } from 'node:perf_hooks';

const origin = new URL(process.argv[2] || 'https://better-getafe.vercel.app');
if (!['https:', 'http:'].includes(origin.protocol)) throw new Error('Pass an HTTP origin.');
const label = process.argv[3] || 'public-sample';
if (!/^[a-z0-9-]+$/.test(label)) throw new Error('Use a simple measurement label.');
const paths = ['/api/public/content/home', '/api/news?display=events&limit=100&public=true&media=portal', '/api/auth/me', '/api/public/weather/current'];
const samples = [];
for (const pathname of paths) for (let attempt = 1; attempt <= 2; attempt++) {
  const started = performance.now();
  try {
    const response = await fetch(new URL(pathname, origin), { signal: AbortSignal.timeout(20000) });
    const body = await response.arrayBuffer();
    samples.push({ path: pathname, attempt, status: response.status, elapsedMs: Math.round(performance.now() - started), bytes: body.byteLength,
      cache: response.headers.get('x-vercel-cache'), cacheControl: response.headers.get('cache-control'), age: response.headers.get('age') });
  } catch (error) { samples.push({ path: pathname, attempt, error: error.name }); }
}
const result = { capturedAt: new Date().toISOString(), source: 'Eight sequential read-only requests; elapsed includes network time; not a CPU/load benchmark', samples };
await fs.mkdir('artifacts/resource-audit', { recursive: true });
await fs.writeFile(`artifacts/resource-audit/${label}.json`, JSON.stringify(result, null, 2));
console.log(JSON.stringify(samples));
