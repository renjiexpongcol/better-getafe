import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
// Keep workstation credentials out of this serverless contract test process.
process.env.NODE_ENV = 'production';
process.env.PORTAL_SERVERLESS = 'true';
const { deploymentConfiguration } = await import('../server/src/config/deployment.js');

test('serverless metrics and traffic protection share response cleanup and release once', async () => {
  const { observeInvocation, resourceStatus } = await import('../server/src/services/resourceStatus.js');
  const { AdaptiveTrafficProtector, policies } = await import('../server/src/services/trafficProtection.js');
  const protect = new AdaptiveTrafficProtector();
  const baselineActive = resourceStatus().measurements.active;
  for (const firstEvent of ['finish', 'close']) {
    const response = new EventEmitter();
    // Reproduce a response whose platform and middleware already use nine slots.
    for (let listener = 0; listener < 9; listener++) response.on('close', () => {});
    observeInvocation(response);
    protect.enter({}, response, () => {}, { value: 'fixture' }, 'public', policies.public);
    assert.equal(response.listenerCount('close'), 10);
    assert.equal(protect.active, 1);
    response.emit(firstEvent);
    response.emit(firstEvent === 'finish' ? 'close' : 'finish');
    assert.equal(response.listenerCount('close'), 9);
    assert.equal(protect.active, 0);
    assert.equal(resourceStatus().measurements.active, baselineActive);
  }
});

test('Vercel uses production cookie semantics despite a legacy development variable',()=>{
  const result=spawnSync(process.execPath,['--input-type=module','-e',"await import('./api/index.js');if(process.env.NODE_ENV!=='production')process.exit(1);"],{encoding:'utf8',timeout:20000,windowsHide:true,env:{SystemRoot:process.env.SystemRoot,NODE_ENV:'development',VERCEL:'1',VERCEL_ENV:'preview'}});
  assert.ifError(result.error);assert.equal(result.status,0,result.stderr);
});

test('Express recognizes Vercel HTTPS while rejecting forwarded protocol spoofing outside Vercel', () => {
  const script = `
    import assert from 'node:assert/strict';
    const { default: app } = await import('./server/index.js');
    const trust = app.get('trust proxy fn');
    const request = Object.create(app.request);
    Object.defineProperties(request, {
      socket: { value: { remoteAddress: '10.12.0.8' } },
      headers: { value: { 'x-forwarded-proto': 'https', 'x-forwarded-for': '198.51.100.4, 203.0.113.9' } },
    });
    assert.equal(request.secure, true, 'Vercel TLS termination must be recognized');
    assert.equal(request.protocol, 'https');
    assert.equal(request.ip, '203.0.113.9', 'only the immediate forwarding hop is trusted');
    assert.equal(trust('10.12.0.8', 0), true);
    assert.equal(trust('203.0.113.9', 1), false);
    request.headers['x-forwarded-proto'] = 'http';
    assert.equal(request.secure, false, 'HTTP must still be rejected');
    request.headers['x-forwarded-proto'] = 'https';
    delete process.env.VERCEL;
    assert.equal(request.secure, false, 'a direct caller cannot spoof TLS with a header');
    assert.equal(trust('10.12.0.8', 0), false);
    assert.equal(trust('127.0.0.1', 0), true, 'configured proxy CIDRs remain supported');
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { SystemRoot: process.env.SystemRoot, NODE_ENV: 'production', VERCEL: '1', VERCEL_ENV: 'production',
      AUTH_SESSION_SECRET: 'production-runtime-fixture-secret-value-32-chars', RATE_LIMIT_TRUSTED_PROXY_CIDRS: '127.0.0.1/32' },
    timeout: 15000, encoding: 'utf8', windowsHide: true,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});

test('unconfigured function liveness returns 200 and other requests return controlled 503', async () => {
  const { default: handler } = await import('../api/index.js');
  const response = () => ({ headers: {}, setHeader(k,v) { this.headers[k]=v; }, end(body) { this.body=JSON.parse(body); } });
  const live = response();
  await handler({ url: '/api/health/live' }, live);
  assert.equal(live.statusCode, 200);
  const request = response();
  await handler({ url: '/api/news' }, request);
  assert.equal(request.statusCode, 503);
  assert.equal(request.body.code, 'SERVICE_UNAVAILABLE');
  assert.doesNotMatch(JSON.stringify(request.body), /postgres|password|redis:\/\//i);
});

test('serverless imports register the whole API without network, listeners, intervals or process hooks', () => {
  const script = `
    const before = process.listenerCount('uncaughtException') + process.listenerCount('unhandledRejection');
    globalThis.setInterval = () => { throw Error('unexpected permanent interval'); };
    const {default:app} = await import('./server/index.js');
    if (typeof app !== 'function') throw Error('missing application');
    if (process.listenerCount('uncaughtException') + process.listenerCount('unhandledRejection') !== before) throw Error('unexpected process hooks');
    console.log('serverless import passed');
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { SystemRoot: process.env.SystemRoot, NODE_ENV: 'production', PORTAL_SERVERLESS: 'true', AUTH_SESSION_SECRET: 'production-runtime-fixture-secret-value-32-chars', REDIS_URL: 'invalid-credential-fixture' },
    timeout: 15000, encoding: 'utf8', windowsHide: true,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /serverless import passed/);
  assert.doesNotMatch(result.stdout + result.stderr, /Listening on|invalid-credential-fixture/);
});

test('a missing auth secret keeps liveness available and fails authentication closed without blocking module import', () => {
  const script = `
    import { createServer } from 'node:http';
    const { default: app } = await import('./server/index.js');
    const server = createServer(app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const origin = 'http://127.0.0.1:' + server.address().port;
      const live = await fetch(origin + '/api/health/live');
      const auth = await fetch(origin + '/api/auth/csrf');
      if (live.status !== 200) throw Error('liveness failed: ' + live.status);
      const body = await auth.json();
      if (auth.status !== 503 || body.code !== 'AUTH_CONFIGURATION_REQUIRED') throw Error('auth did not fail closed');
    } finally { await new Promise(resolve => server.close(resolve)); }
  `;
  const result = spawnSync(process.execPath, ['--experimental-require-module', '--input-type=module', '-e', script], {
    env: { SystemRoot: process.env.SystemRoot, NODE_ENV: 'production', PORTAL_SERVERLESS: 'true' },
    timeout: 20000, encoding: 'utf8', windowsHide: true,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});

test('Preview refuses local persistent storage and a missing stable encryption key', () => {
  const value = deploymentConfiguration({ VERCEL: '1', VERCEL_ENV: 'preview', PREVIEW_DATA_ISOLATED: 'true', APP_URL: 'https://preview.example', CMS_MEDIA_PROVIDER: 'local' });
  assert.ok(value.errors.some(error => error.includes('local storage') || error.includes('Local persistent')));
  assert.ok(value.errors.some(error => error.includes('ENCRYPTION_KEY')));
});

test('production Vite configuration does not resolve local backend ports', () => {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', "const {default:config}=await import('./vite.config.js'); if(config.server.proxy['/api']) throw Error('unexpected local API proxy');"], {
    env: { SystemRoot: process.env.SystemRoot, NODE_ENV: 'production', PORT: 'invalid-build-only-port' }, encoding: 'utf8', timeout: 15000, windowsHide: true,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});

test('client address uses Vercel ingress identity only inside the platform runtime', async () => {
  const { resolveClientAddress, resolveClient } = await import('../server/src/services/trafficProtection.js');
  const previous = process.env.VERCEL;
  const request = { socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-vercel-forwarded-for': '203.0.113.12', 'x-forwarded-for': '198.51.100.1' } };
  try {
    delete process.env.VERCEL;
    assert.equal(resolveClientAddress(request), '127.0.0.1');
    const localBucket = resolveClient(request).value;
    process.env.VERCEL = '1';
    assert.equal(resolveClientAddress(request), '203.0.113.12');
    assert.notEqual(resolveClient(request).value, localBucket);
    request.headers['x-vercel-forwarded-for'] = '203.0.113.12, 198.51.100.1';
    assert.equal(resolveClientAddress(request), '127.0.0.1');
  } finally { if (previous === undefined) delete process.env.VERCEL; else process.env.VERCEL = previous; }
});
