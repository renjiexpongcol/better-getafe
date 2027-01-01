// Structured diagnostics controlled by two Vercel Feature Flags:
//   app_diagnostics_enabled   -> failed, aborted and slow requests, browser errors
//   auth_diagnostics_enabled  -> sign-in, session, permission and provider outcomes
// Each failed request becomes one line that says what failed, the underlying
// cause and what to check. Every line is redacted before it is written.
import { logger } from './logger.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { performance } from 'node:perf_hooks';
import { authRequestEvent } from './authDiagnostics.js';

export const DIAGNOSTIC_SETTINGS = Object.freeze({ application: 'diagnostics.application', authentication: 'diagnostics.authentication' });
export const applicationDiagnosticsOn = config => config.get(DIAGNOSTIC_SETTINGS.application) === true;
export const authDiagnosticsOn = config => config.get(DIAGNOSTIC_SETTINGS.authentication) === true;

const SENSITIVE_KEY = /password|passwd|passcode|secret|token|cookie|authorization|api[-_]?key|credential|proof|signature|private[-_]?key|\botp\b|session[-_]?id|\bsid\b/i;
const MAX_STRING = 2000;
const MAX_DEPTH = 5;
const MAX_CAUSES = 5;
const SLOW_REQUEST_MS = 3000;

const PATTERNS = [
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1[redacted]@'],
  [/eyJ[\w-]{4,}\.[\w-]{4,}(?:\.[\w-]*)?/g, '[redacted-token]'],
  [/\b(bearer|basic)\s+[\w.~+/=-]+/gi, '$1 [redacted]'],
  [/\b((?:set-)?cookie)["']?\s*[:=].*/gi, '$1=[redacted]'],
  // key=value, key: value and "key":"value", including prefixed names such as client_secret.
  [/([\w-]*(?:password|passwd|passcode|token|secret|api[_-]?key|authorization|code_verifier|session)[\w-]*)\\*["']?\s*[:=]\s*(?:\\+"[^"]*"?|"(?:[^"\\]|\\.)*"?|'[^']*'?|[^\s,;&}]+)/gi, '$1=[redacted]'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[redacted-email]'],
  [/(?<![\d.])(?:\+?63|0)[\s-]?9\d{2}[\s-]?\d{3}[\s-]?\d{4}(?!\d)/g, '[redacted-phone]'],
  // The port is kept because it identifies the service that was unreachable.
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[ip]'],
];

export function redactText(value) {
  // Cut first so a very long value cannot make the patterns expensive.
  let text = String(value ?? '');
  const cut = text.length > MAX_STRING * 2;
  if (cut) text = text.slice(0, MAX_STRING * 2);
  for (const [pattern, replacement] of PATTERNS) text = text.replace(pattern, replacement);
  return cut || text.length > MAX_STRING ? `${text.slice(0, MAX_STRING)}…` : text;
}

// Keys that name credentials lose their value. Booleans and numbers are kept
// because they carry only a fact, such as whether a session cookie was present.
export function redactValue(value, depth = 0) {
  if (typeof value === 'string') return redactText(value);
  if (typeof value === 'bigint') return String(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '[truncated]';
  if (Array.isArray(value)) return value.slice(0, 50).map(item => redactValue(item, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    key,
    SENSITIVE_KEY.test(key) && (typeof item === 'string' || (item && typeof item === 'object')) ? '[redacted]' : redactValue(item, depth + 1),
  ]));
}

// Links such as the newsletter confirmation carry a one-time token in the path.
export function safePath(value) {
  return redactText(String(value || '/').split(/[?#]/)[0].replace(/(\/newsletter\/(?:confirm|(?:un)?subscribe)\/)[^/]+/gi, '$1:token')).slice(0, 500);
}

const ROOT = new RegExp(`(?:file:/+)?${process.cwd().replaceAll('\\', '/').replace(/^\//, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`, 'gi');

export function errorDetails(error) {
  const cause = error?.cause;
  return {
    name: String(error?.name || 'Error'),
    message: String(error?.message || error || ''),
    code: error?.code ?? cause?.code ?? null,
    ...(cause?.message ? { caused_by: `${cause.name || 'Error'}: ${cause.message}` } : {}),
    // Only frames: the message line is already above. Library frames rarely help.
    stack: String(error?.stack || '').split('\n').filter(line => /^\s+at /.test(line) && !/node:internal|node_modules|services[\\/]diagnostics\.js/.test(line)).slice(0, 6).map(line => line.trim().replaceAll('\\', '/').replace(ROOT, '')),
  };
}

let writing = false;
export function diagnosticEvent(event, fields = {}, { sink = console } = {}) {
  const { severity = 'info', request_id: requestId = null, ...rest } = fields;
  // Diagnostics must never break the request they describe.
  try {
    const record = { timestamp: new Date().toISOString(), severity, event, request_id: requestId, ...redactValue(rest) };
    writing = true;
    sink[['error', 'warn'].includes(severity) ? severity : 'info'](JSON.stringify(record));
    return record;
  } catch { return null; } finally { writing = false; }
}

// Normal logging when the flag is off; a full diagnostic record when it is on.
export function authLog(enabled, event, fields = {}, severity = 'info', { sink = console, level = severity } = {}) {
  if (enabled()) return diagnosticEvent(event, { ...fields, severity }, { sink });
  logger[level](event, fields);
}

// --- Finding the cause ------------------------------------------------------
// Route handlers usually catch an error and answer with a safe message, so the
// response alone never says what went wrong. While a flag is on, each request
// carries a small collector that these functions add to.
const scope = new AsyncLocalStorage();

export function noteCause(error, source = 'handler', details = {}) {
  const store = scope.getStore();
  if (!store || !error || store.seen.has(error) || store.causes.length >= MAX_CAUSES) return;
  store.seen.add(error);
  store.causes.push({ source, ...details, ...(typeof error === 'string' ? { message: error } : errorDetails(error)) });
}

export async function observeQuery(database, sql, run) {
  const store = scope.getStore();
  if (!store) return run();
  const started = performance.now();
  try { return await run(); }
  catch (error) {
    // Statement text only. Parameters hold personal data and are never recorded.
    noteCause(error, 'database', { database, statement: String(sql?.text || sql || '').replace(/'(?:[^']|'')*'/g, "'?'").replace(/\s+/g, ' ').trim().slice(0, 200) });
    throw error;
  } finally { store.queries += 1; store.queryMs += performance.now() - started; }
}

// A log line adds nothing when it repeats an error that is already recorded.
function noteLog(text) {
  if (!scope.getStore()?.causes.some(cause => cause.source !== 'log')) noteCause(text, 'log');
}

// Many handlers log `console.error('X failed:', error.message)` and nothing
// that ties it to a request. Wrapped once, on the first request with a flag on.
let captured = false;
function captureConsoleErrors() {
  if (captured) return;
  captured = true;
  const original = console.error;
  console.error = (...args) => {
    if (!writing) noteLog(args.map(item => item instanceof Error ? item.message : typeof item === 'object' ? '[object]' : String(item)).join(' ').slice(0, 500));
    return original.apply(console, args);
  };
}

// --- What to check ----------------------------------------------------------
const HINTS = [
  [/^(ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ECONNRESET|EPIPE)$|PostgreSQL is not connected|fetch failed/i, 'A dependency could not be reached. Check that the database, Redis or external provider is running and its connection settings are right.'],
  [/^(ENOTFOUND|EAI_AGAIN)$/i, 'A host name could not be resolved. Check the configured host or URL for a typo.'],
  [/^(ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|57014|TimeoutError|AbortError)$|timed? ?out/i, 'A dependency was too slow to answer. Check its status page and load; for the database, look for a slow or blocked query.'],
  [/^53300$|max clients reached|too many (clients|connections)|remaining connection slots/i, 'The database has no free connections. Lower the pool size or use the transaction pooler.'],
  [/^(28P01|28000)$/i, 'The database rejected the sign-in. Check the user name and password in the connection string.'],
  [/^(42P01|42703|3F000|42883)$/i, 'A table, column or function is missing. A database migration has probably not been applied.'],
  [/^42501$/i, 'The database role lacks permission for this statement. Check grants and row-level security.'],
  [/^23505$/i, 'A record with the same unique value already exists.'],
  [/^(23502|23503|23514|22P02|22001)$/i, 'The database rejected the submitted data. Compare the request with the column rules named in the message.'],
  [/^(TypeError|ReferenceError|RangeError)$/, 'This is a code defect. Start at the first stack line.'],
];
const REASON_HINTS = {
  application_not_ready: 'The portal is not accepting requests yet or a required dependency is unhealthy. See `dependencies` for which one.',
  database_schema_incomplete: 'Apply the pending database migrations. See `missing_tables`.',
  redis_unavailable: 'Sign-in needs Redis. Check the Redis URL and that the service is running.',
  csrf_origin: 'The request came from another origin or had no valid CSRF token. Compare the portal URL setting with `origin` and `host`.',
  cors_origin: 'The origin is not allowed. Compare the portal URL setting with `origin`.',
};
export function hintFor({ reason, causes = [], status } = {}) {
  if (REASON_HINTS[reason]) return REASON_HINTS[reason];
  for (const cause of causes) {
    for (const [pattern, hint] of HINTS) if ([cause.code, cause.name, cause.message].some(value => value && pattern.test(String(value)))) return hint;
  }
  if (status === 429) return 'A rate limit was reached. Retry later, or review the rate-limit settings if real users are affected.';
  return null;
}

// --- Request middleware -----------------------------------------------------
const describeBody = body => {
  if (!body || typeof body !== 'object') return {};
  const error = body.error;
  return {
    response_message: (typeof error === 'object' ? error?.message : error) || body.message || null,
    response_code: body.code || (typeof error === 'object' ? error?.code || error?.type : null) || null,
    reference_id: (typeof error === 'object' && error?.referenceId) || null,
  };
};
const compact = record => Object.fromEntries(Object.entries(record).filter(([, value]) => value !== null && value !== undefined && !(Array.isArray(value) && !value.length)));

// `application` and `authentication` are read per request, so a flag change
// applies without a redeploy. With both off this only performs the two checks.
export function requestDiagnostics({ application, authentication, hasSessionCookie = () => false, sink = console, slowMs = SLOW_REQUEST_MS }) {
  let announced = 'false,false';
  return (req, res, next) => {
    const app = application(), auth = authentication();
    const state = `${app},${auth}`;
    if (state !== announced) {
      announced = state;
      // Confirms in the log that a flag change reached this server.
      diagnosticEvent('diagnostics_state', { application: app, authentication: auth, environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'development', region: process.env.VERCEL_REGION || null, release: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || null }, { sink });
    }
    if (!app && !auth) return next();
    if (sink === console) captureConsoleErrors();

    const store = { causes: [], seen: new Set(), queries: 0, queryMs: 0 };
    const started = performance.now();
    // Routers rewrite req.path while they run, so the address is taken now.
    const path = safePath(req.originalUrl || req.url);
    const api = /^\/api(\/|$)/i.test(path);
    if (auth) req.authDiagnostic = {};
    let body = {};
    const json = res.json;
    res.json = function captureBody(value) {
      if (res.statusCode >= 400 && !body.response_message) body = describeBody(value);
      return json.call(this, value);
    };

    const report = aborted => {
      const status = res.statusCode;
      const duration = Math.round(performance.now() - started);
      const failed = status >= 500 || (api && status >= 400);
      const note = req.diagnosticNote || {};
      const session = req.apiSession || req.trafficSession;
      const context = {
        request_id: req.requestId || null, method: req.method, path, status, duration_ms: duration,
        // The registered route groups requests that differ only by record ID.
        route: req.apiSecurity?.path && req.apiSecurity.path !== path ? req.apiSecurity.path : null,
        user_kind: session?.kind || null, user_role: session?.role || null, user_id: session?.id || null,
      };
      const outcome = { ...note, ...body, causes: store.causes };
      if (app && (failed || aborted || duration >= slowMs)) {
        const event = aborted ? 'request_aborted' : failed ? 'request_failed' : 'request_slow';
        diagnosticEvent(event, compact({
          severity: failed && status >= 500 ? 'error' : 'warn', ...context, ...outcome,
          hint: failed ? hintFor({ ...note, causes: store.causes, status }) : event === 'request_slow' ? 'Compare `database_ms` with `duration_ms`: if they are close the database is slow, otherwise an external service or the page itself is.' : null,
          database_queries: store.queries, database_ms: Math.round(store.queryMs),
          content_type: ['POST', 'PUT', 'PATCH'].includes(req.method) ? String(req.headers?.['content-type'] || 'none').split(';')[0] : null,
        }), { sink });
      }
      if (auth && !aborted) {
        const result = authRequestEvent({ req, res, path, status, note, body, sessionCookie: Boolean(hasSessionCookie(req)) });
        if (result) {
          const { event, severity, ...fields } = result;
          diagnosticEvent(event, compact({ severity, ...context, ...outcome, ...fields, hint: fields.hint || (status >= 400 ? hintFor({ reason: fields.reason, causes: store.causes, status }) : null) }), { sink });
        }
      }
    };
    let done = false;
    const once = aborted => { if (done) return; done = true; try { report(aborted); } catch { /* never affect the response */ } };
    res.once('finish', () => once(false));
    res.once('close', () => once(!res.writableFinished));
    scope.run(store, next);
  };
}

export function reportBrowserError({ enabled, req, message, stack, sink } = {}) {
  if (!enabled()) return;
  let page = null;
  try { page = safePath(new URL(req.get('referer')).pathname); } catch { /* no referrer */ }
  diagnosticEvent('browser_error', compact({ severity: 'error', request_id: req.requestId || null, page, message, stack: String(stack || '').split('\n').slice(0, 10).map(line => line.trim()).filter(Boolean), hint: 'A page failed in the visitor\'s browser. Open `page` and repeat the action with the browser console open.' }), { sink });
}
