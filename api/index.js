import { deployment } from '../server/src/config/deployment.js';
import { isPublicWeatherPath, publicWeatherHandler } from '../server/src/services/publicWeather.js';
import { observeInvocation } from '../server/src/services/resourceStatus.js';

// Imported project variables can contain a legacy development NODE_ENV. Vercel
// always needs production auth/cookie semantics before loading the application.
if(process.env.VERCEL==='1')process.env.NODE_ENV='production';

let application;
let loading;
let retryAt = 0;
let diagnosticAt=0;
let lastBootstrapFailure = null;

function safeBootstrapCode(error) {
  if (/max clients reached in session mode/i.test(String(error?.message || error?.cause?.message || ''))) return 'DATABASE_SESSION_CAPACITY_EXCEEDED';
  const code = error?.code || error?.cause?.code;
  if (/^[A-Z0-9_]{2,48}$/.test(String(code || ''))) return String(code);
  const message = String(error?.message || '');
  if (/authorized database initialization workflow/i.test(message)) return 'DATABASE_SCHEMA_NOT_READY';
  if (/release schema manifest is missing/i.test(message)) return 'SCHEMA_MANIFEST_MISSING';
  if (/does not match the intended project|identity changed/i.test(message)) return 'DATABASE_PROJECT_MISMATCH';
  if (/connection string|database.*(?:unavailable|not configured)/i.test(message)) return 'DATABASE_CONFIGURATION_INVALID';
  if (/random AUTH_SESSION_SECRET of at least 32 characters|bootstrap session signing secret/i.test(message)) return 'AUTH_SECRET_INVALID';
  return 'APPLICATION_INITIALIZATION_UNAVAILABLE';
}

// Importing this entry point does not connect to services or start listeners.
// Failed configuration still permits a dependency-free liveness response.
export default async function handler(req, res) {
  observeInvocation(res);
  const pathname = String(req.url || '/').split('?')[0];
  res.setHeader('Cache-Control', 'no-store');
  if (['/health', '/healthz', '/health/live', '/api/health', '/api/health/live'].includes(pathname)) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ status: 'ok', service: 'better-getafe' }));
  }
  // Weather is a public data service. Dispatch it before loading route policy,
  // database inspection, Redis, configuration stores, or the CMS application.
  if (isPublicWeatherPath(pathname)) return publicWeatherHandler(req, res);
  if (pathname.startsWith('/api/public-data/')) {
    const { publicDataHandler } = await import('../server/src/services/publicDataHandler.js');
    return publicDataHandler(req, res);
  }
  try {
    const {resolveApiRoutePolicy}=await import('../server/src/services/apiRoutePolicy.js');
    const policy=resolveApiRoutePolicy(req.method,pathname);
    const publicRead=['GET','HEAD'].includes(req.method)&&policy?.access==='PUBLIC'&&policy.methodAllowed;
    const blockingErrors=publicRead?deployment.errors.filter(error=>error.includes('APP_URL')):deployment.errors;
    if (blockingErrors.length) throw new Error('Deployment configuration is incomplete.');
    if (!application) {
      if (Date.now() < retryAt) throw new Error('Application initialization is cooling down.');
      loading ||= (async () => {
        let stage = 'database_inspection';
        try {
          const {runtimeDatabaseInspection} = await import('../server/src/database/runtime.js');
          const inspection = await runtimeDatabaseInspection();
          if (['empty','partially_initialized','inconsistent_migrations'].includes(inspection.state)) {
            throw Object.assign(new Error('Run the authorized database initialization workflow.'), { code: `DATABASE_${inspection.state.toUpperCase()}` });
          }
          stage = 'application_import';
          application = await import('../server/index.js');
        } catch (error) {
          lastBootstrapFailure = { stage, code: safeBootstrapCode(error) };
          retryAt = Date.now() + 15000;
          throw error;
        } finally { loading = null; }
      })();
      await loading;
    }
    await application.ensureApplicationReady();
    return application.default(req, res);
  } catch(error) {
    if(Date.now()-diagnosticAt>15000){
      diagnosticAt=Date.now();
      const failure = application ? { stage: 'runtime', code: safeBootstrapCode(error) } : lastBootstrapFailure || { stage: 'database_inspection', code: safeBootstrapCode(error) };
      const diagnosticName = value => /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(String(value || '')) ? String(value) : 'Error';
      const diagnosticCode = value => /^[A-Z0-9_]{2,48}$/.test(String(value || '')) ? String(value) : undefined;
      console.warn(JSON.stringify({
        event: 'application_bootstrap_unavailable', ...failure,
        error_name: diagnosticName(error?.name), cause_name: diagnosticName(error?.cause?.name),
        cause_code: diagnosticCode(error?.code || error?.cause?.code),
      }));
    }
    // Never serialize initialization exceptions: driver errors can contain secrets.
    res.statusCode = 503;
    res.setHeader('Retry-After', '15');
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ code: 'SERVICE_UNAVAILABLE', error: 'The service is temporarily unavailable.' }));
  }
}
