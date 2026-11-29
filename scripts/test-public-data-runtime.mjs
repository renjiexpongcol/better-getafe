import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.NODE_ENV = 'production';
process.env.PORTAL_SERVERLESS = 'true';
mock.module('../server/src/services/websiteAnalyticsRoutes.js', { namedExports: { recordServerOperation: async () => {} } });
let upstream = 0;
mock.method(globalThis, 'fetch', async () => {
  upstream++;
  return new Response(JSON.stringify({ rows: [{ value: 12 }] }), { headers: { 'Content-Type': 'application/json' } });
});
const { default: handler } = await import('../api/index.js');

test('public statistics work without CMS/auth/database configuration and retain public/private cache boundaries', async () => {
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const request = (path, method = 'GET', body) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.address().port, path, method, headers: {
      'Content-Type': 'application/json', 'X-Analytics-Synthetic': 'true', ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}),
    } }, response => {
      let raw = ''; response.setEncoding('utf8'); response.on('data', chunk => { raw += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: raw ? JSON.parse(raw) : null }));
    });
    req.on('error', reject); req.end(body);
  });
  try {
    const metadata = await request('/api/public-data/coverage');
    assert.equal(metadata.status, 200);
    assert.match(metadata.headers['vercel-cdn-cache-control'], /s-maxage=300/);
    assert.match(metadata.headers['cache-control'], /max-age=0/);
    assert.equal((await request('/api/public-data/coverage')).status, 200);
    assert.equal(upstream, 1, 'identical reads reuse upstream results');
    const query = await request('/api/public-data/datasets/synthetic/query', 'POST', JSON.stringify({ selection: { year: ['2026'] } }));
    assert.equal(query.status, 200);
    assert.equal(query.headers['cache-control'], 'no-store');
    assert.deepEqual(query.body.data.rows, [{ value: 12 }]);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
