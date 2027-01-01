import { logger } from './logger.js';
import { noteCause } from './diagnostics.js';
import { endpointPolicies } from './apiEndpointPolicies.js';
import { validateApiInput } from './apiInputValidation.js';
import { checkRequestOrigin } from './requestOrigin.js';
import { MEDIA_TYPES } from './supportedMedia.js';
const CMS_ROLES = new Set(['admin', 'super_admin', 'staff', 'it_support', 'content_manager', 'qa_tester']);
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// Each method/path is audited explicitly; only the storage-key tail is variable.
const escapePattern = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const compiled = endpointPolicies.map(definition => ({
  ...definition,
  id: `${definition.method} ${definition.path}`,
  methods: [definition.method],
  matcher: new RegExp('^' + definition.path.split('/').map(segment => segment === '*' ? '.+' : segment.startsWith(':') ? '[^/]+' : escapePattern(segment)).join('/') + '/?$', 'i'),
}));
export const apiRouteInventory = Object.freeze(compiled.map(({ matcher, ...definition }) => Object.freeze(definition)));

export function resolveApiRoutePolicy(method, pathname) {
  const normalizedPath = String(pathname || '').split('?')[0];
  const normalizedMethod = String(method || '').toUpperCase();
  const matches = compiled.filter(candidate => candidate.matcher.test(normalizedPath));
  const definition = matches.find(candidate => candidate.method === normalizedMethod || (normalizedMethod === 'HEAD' && candidate.method === 'GET')) || matches[0];
  if (!definition) return null;
  return { ...definition, methods: [...new Set(matches.filter(candidate => candidate.path === definition.path).map(candidate => candidate.method))], methodAllowed: definition.method === normalizedMethod || (normalizedMethod === 'HEAD' && definition.method === 'GET') };
}

// Enforce classification at registration, including aliases and generated routes.
// Checking the template (not a sample URL) prevents a broad parameter route
// from silently classifying a newly added, literal endpoint.
export function installApiRegistrationGuard(app) {
  const middlewareMounts = new Set(['/api', '/api/auth', '/api/portal-auth', '/api/contact', '/api/citizen', '/api/admin/news', '/api/admin/settings', '/api/admin/ai', '/api/admin/access', '/api/admin/users', '/api/admin/qa-testers', '/api/admin/developer-feedback', '/api/admin/system/errors', '/api/public-data/datasets', '/api/eservices/payment-webhooks', '/api/integrations/webhooks']);
  const originalUse = app.use;
  app.use = function (...args) {
    const prefixes = typeof args[0] === 'string' || Array.isArray(args[0]) ? args[0] : '';
    const handlers = prefixes === '' ? args : args.slice(1);
    for (const prefix of Array.isArray(prefixes) ? prefixes : [prefixes]) {
      if (typeof prefix !== 'string') throw new Error('Unclassified middleware mount expression.');
      if (/^\/api(?:\/|$)/i.test(prefix) && !middlewareMounts.has(prefix) && handlers.flat(Infinity).some(handler => !Array.isArray(handler?.stack))) {
        throw new Error(`Unclassified API middleware mount: ${prefix}`);
      }
    }
    for (const handler of handlers.flat(Infinity)) {
      if (!Array.isArray(handler?.stack)) continue;
      for (const prefix of Array.isArray(prefixes) ? prefixes : [prefixes]) {
        for (const layer of handler.stack) {
          if (!layer.route) throw new Error('Mounted router middleware must be registered on the classified application boundary.');
          for (const routePath of Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path]) {
            if (typeof routePath !== 'string') throw new Error('Unclassified mounted router expression.');
            const fullPath = `${prefix}/${routePath}`.replace(/\/{2,}/g, '/');
            for (const method of Object.keys(layer.route.methods)) assertDeclaration(method, fullPath);
          }
        }
      }
      // Freeze the mounted route surface so later router registration cannot
      // silently introduce a handler under an existing parameter policy.
      for (const method of ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'all', 'route', 'use']) {
        handler[method] = () => { throw new Error('Register router endpoints before mounting and declaring their policies.'); };
      }
    }
    return originalUse.apply(this, args);
  };
  const originalRoute = app.route;
  app.route = function (paths) {
    const registered = originalRoute.call(this, paths);
    for (const method of ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'all']) {
      const original = registered[method];
      registered[method] = function (...handlers) {
        assertDeclaration(method, paths);
        return original.apply(this, handlers);
      };
    }
    return registered;
  };
  function assertDeclaration(method, paths) {
    for (const routePath of Array.isArray(paths) ? paths : [paths]) {
      const declared = routePath instanceof RegExp ? '/api/storage/local-upload/*' : routePath;
      if (routePath instanceof RegExp && routePath.source !== '^\\/api\\/storage\\/local-upload\\/(.+)$') throw new Error('Unclassified regular expression route.');
      if (!endpointPolicies.some(policy => policy.method === method.toUpperCase() && policy.path === declared)) throw new Error(`Unclassified endpoint: ${method.toUpperCase()} ${declared}`);
    }
  }
  for (const method of ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'all']) {
    const original = app[method];
    app[method] = function (paths, ...handlers) {
      if (!handlers.length) return original.call(this, paths);
      assertDeclaration(method, paths);
      return original.call(this, paths, ...handlers);
    };
  }
}

export const cmsRoles = Object.freeze([...CMS_ROLES]);
export const mutatingMethods = Object.freeze([...MUTATING_METHODS]);

const requestPath = req => String(req.apiRoutePath || req.originalUrl || req.url || '').split('?')[0];

export function createApiCorsMiddleware({ configuredOrigin, isTrustedProxy }) {
  return (req, res, next) => {
    const origin = req.get('origin');
    if (!origin) return next();
    const decision = checkRequestOrigin(req, configuredOrigin, { isTrustedProxy });
    const requestOrigin = decision.source;
    if (req.authDiagnostic) { req.authDiagnostic.cors = decision.allowed ? 'accepted' : 'rejected'; if (!decision.allowed) req.authDiagnostic.rejection_reason = 'cors_origin'; }
    if (!decision.allowed) return res.status(403).json({ error: 'Origin not allowed.' });

    const policy = resolveApiRoutePolicy(req.method === 'OPTIONS' ? req.get('access-control-request-method') || 'GET' : req.method, requestPath(req));
    if (!policy) return res.status(404).json({ error: 'API endpoint not found.' });
    if (req.method === 'OPTIONS') {
      if (!policy.methodAllowed) {
        res.set('Allow', policy.methods.join(', '));
        return res.status(405).json({ error: 'Method not allowed.' });
      }
    }

    res.set('Access-Control-Allow-Origin', requestOrigin);
    if (policy.access !== 'PUBLIC') res.set('Access-Control-Allow-Credentials', 'true');
    res.set('Vary', 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers');
    if (req.method === 'OPTIONS') {
      res.set('Access-Control-Allow-Methods', policy.methods.join(', '));
      res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-CSRF-Token, X-Requested-With, Idempotency-Key, X-Filename, X-Requirement-Id, X-Replaces-Id, X-Request-Version, X-School-Role');
      return res.status(204).end();
    }
    next();
  };
}

const privateAccess = new Set(['SESSION', 'RESIDENT', 'STAFF', 'CMS']);
const privateError = (res, status, error) => res.status(status).json({ error, request_id: res.getHeader('X-Request-Id') || null });

export function createApiSecurityMiddleware({ authenticate, authenticateReadOnly, isRevoked, validateAccount, validateReadOnlyAccount, authorize, auditReadOnlyRequest }) {
  return async (req, res, next) => {
    const pathname = requestPath(req);
    const policy = resolveApiRoutePolicy(req.method, pathname);
    if (!policy) return privateError(res, 404, 'API endpoint not found.');
    if (!policy.methodAllowed) {
      res.set('Allow', policy.methods.join(', '));
      return privateError(res, 405, 'Method not allowed.');
    }

    req.apiSecurity = policy;
    let readOnlySession = null;
    if (authenticateReadOnly && (req.headers.authorization || /(?:^|;)\s*getafe_session=/.test(req.headers.cookie || ''))) {
      readOnlySession = authenticateReadOnly(req);
      if (readOnlySession?.kind === 'cms' && readOnlySession.role === 'qa_tester') req.qaReadOnlySession = readOnlySession;
    }
    const isQaTester = req.qaReadOnlySession?.role === 'qa_tester';
    const shouldAudit = policy.access !== 'PUBLIC' || mutatingMethods.includes(req.method) || isQaTester;
    const writeAudit = () => {
      if (!shouldAudit && res.statusCode < 400) return;
      const session = req.apiSession || req.qaReadOnlySession || (req.authProofFailure ? null : authenticate(req));
      const event = {
        request_id: req.requestId || null,
        route: policy.id,
        method: req.method,
        path: policy.path,
        access: policy.access,
        status: res.statusCode,
        user_id: session?.id || null,
        user_kind: session?.kind || null,
        ...(isQaTester ? { qa_tester: true, read_only_module: policy.qaModule || null } : {}),
      };
      // Refusals and failures are always written. Routine successes are detail.
      logger[res.statusCode >= 400 ? 'warn' : mutatingMethods.includes(req.method) ? 'debug' : 'trace']('api_security_decision', event);
      if (isQaTester && auditReadOnlyRequest && (res.statusCode >= 400 || MUTATING_METHODS.has(req.method) && !policy.qaReadOnly || pathname === '/api/auth/logout')) {
        const action = pathname === '/api/auth/logout' ? 'QA_TESTER_SESSION_TERMINATED'
          : res.statusCode === 403 && MUTATING_METHODS.has(req.method) && !policy.qaReadOnly ? 'QA_TESTER_WRITE_BLOCKED'
            : res.statusCode === 403 ? 'QA_TESTER_ACCESS_DENIED' : 'QA_TESTER_API_ACCESS'
        Promise.resolve(auditReadOnlyRequest({ targetId: req.qaReadOnlySession.id, action, details: { route: policy.id, method: req.method, status: res.statusCode } })).catch(() => {})
      }
    };
    res.once('finish', writeAudit);

    if (isQaTester) {
      const authenticationFlow = policy.qaAuthFlow === true;
      if (!authenticationFlow && MUTATING_METHODS.has(req.method) && !policy.qaReadOnly) {
        return res.status(403).json({ code: 'READ_ONLY_ACCESS', error: 'QA Tester accounts have read-only access. This operation is not permitted.' });
      }
      if (!authenticationFlow && !policy.qaModule) {
        return res.status(403).json({ code: 'READ_ONLY_ACCESS', error: 'This operation is not available to QA Tester accounts.' });
      }
      try {
        const account = await validateReadOnlyAccount?.(req, req.qaReadOnlySession);
        const revokedSessionCleanup = !account && ['/api/auth/me', '/api/auth/logout'].includes(policy.path)
        if (!account && !revokedSessionCleanup) return privateError(res, 401, 'Authentication required.');
        if (!authenticationFlow && !(account.qa_modules || []).includes(policy.qaModule)) {
          return res.status(403).json({ code: 'READ_ONLY_ACCESS', error: 'This read-only module is not enabled for your tester account.' });
        }
      } catch {
        return privateError(res, 503, 'Authentication service is temporarily unavailable.');
      }
    }

    if (privateAccess.has(policy.access)) {
      res.set('Cache-Control', 'no-store, private');
      const session = authenticate(req);
      req.apiSession = session;
      if (!session) {
        if (policy.path === '/api/auth/renew') logger.info('session_renewal_failed', { request_id: req.requestId || null, reason: 'invalid_or_expired_session' });
        return privateError(res, 401, 'Authentication required.');
      }
      try {
        if (await isRevoked(session, { touch: policy.path === '/api/auth/renew', requestId: req.requestId, proofJti: req.sessionProof?.jti })) return privateError(res, 401, 'Authentication required.');
      } catch (error) {
        noteCause(error);
        console.error('API session registry lookup failed:', error.message);
        return privateError(res, 503, 'Authentication service is temporarily unavailable.');
      }
      const isPortalResident = session.kind === 'portal' && session.role === 'resident';
      const isCmsUser = session.kind === 'cms' && CMS_ROLES.has(session.role);
      if (policy.access === 'RESIDENT' && !isPortalResident) return privateError(res, 403, 'Resident access required.');
      if (['STAFF', 'CMS'].includes(policy.access) && !isCmsUser) return privateError(res, 403, 'Staff access required.');
      if (policy.access === 'SESSION' && !isPortalResident && !isCmsUser) return privateError(res, 403, 'Authenticated account access required.');
      try {
        if (!validateAccount) return privateError(res, 503, 'Authentication service is temporarily unavailable.');
        if (!await validateAccount(req, session)) return privateError(res, 401, 'Authentication required.');
        if (session.idleExpiresAt) res.set('X-Session-Expires-At', String(session.idleExpiresAt));
        if (session.exp) res.set('X-Session-Absolute-Expires-At', String(session.exp));
        if (policy.permissions.length && !authorize) return privateError(res, 503, 'Authorization service is temporarily unavailable.');
        if (policy.permissionMode === 'any') {
          let allowed = false;
          for (const permission of policy.permissions) {
            try {
              await authorize(req, permission, policy.authorization);
              allowed = true;
              break;
            } catch (error) {
              if (Number(error?.status) !== 403) throw error;
            }
          }
          if (!allowed) throw Object.assign(new Error('Access denied.'), { status: 403 });
        } else {
          for (const permission of policy.permissions) await authorize(req, permission, policy.authorization);
        }
      } catch (error) {
        return privateError(res, Number(error?.status) === 403 ? 403 : 503, Number(error?.status) === 403 ? 'Access denied.' : 'Authorization service is temporarily unavailable.');
      }
    }

    const hasBody = Number(req.get('content-length') || 0) > 0 || Boolean(req.get('transfer-encoding'));
    const contentType = String(req.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (MUTATING_METHODS.has(req.method) && hasBody && policy.body === 'json' && contentType !== 'application/json') {
      return privateError(res, 415, 'Use application/json for this request.');
    }
    if (MUTATING_METHODS.has(req.method) && hasBody && policy.body === 'raw-image' && !['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
      return privateError(res, 415, 'Use a supported image content type.');
    }
    if (MUTATING_METHODS.has(req.method) && hasBody && policy.body === 'mixed' && contentType !== 'application/json' && !MEDIA_TYPES.includes(contentType)) {
      return privateError(res, 415, 'Unsupported request content type.');
    }
    const inputError = validateApiInput(req, policy);
    if (inputError) return privateError(res, 400, inputError);
    next();
  };
}
