import { createSessionEndpoint } from './src/services/sessionEndpoint.js';
import { deployment } from './src/config/deployment.js';
import { runtimeDatabaseInspection,missingEndpointTables } from './src/database/runtime.js';
import { persistentMfaSession, signSessionToken, verifySessionToken } from './src/services/sessionToken.js';
import { normalizeProofPublicKey, proofKeyThumbprint, verifySessionProof } from './src/services/sessionProof.js';
import { saveCmsMfa, consumeCmsRecoveryCode } from './src/services/cmsMfa.js';
import { pipeline } from 'node:stream/promises';
import { activeAzureImageKey, openAzureArticleImage, activateStorage, createPublicMediaUrl, PUBLIC_MEDIA_WINDOW_MS } from './src/services/storage.js';
import { validatePasswordLogin } from '../src/services/loginValidation.js';
import { sendStartupPage } from './src/services/startupPage.js';
import { drainStaffNotifications, markStaffEmailDelivery, validateStaffEmailDelivery } from './src/services/staffNotifications.js';
import { clearAnonymousCsrfCookie, createCsrfProtection, createCsrfTokenEndpoint } from './src/services/csrf.js';
import { requirePermission as requireSettingsPermission } from './src/config/permissions.js';
import { checkRequestOrigin } from './src/services/requestOrigin.js';
import { authDiagnostics } from './src/services/authDiagnostics.js';
import { httpsRejection } from './src/services/httpsEnforcement.js';
import { registerManagedContentRoutes } from './src/services/managedContentRoutes.js';
import { registerEmergencyRoutes } from './src/services/emergencyRoutes.js';
import { registerDepartmentRoutes } from './src/services/departmentRoutes.js';
import { installEserviceRoutes, drainEserviceOutbox } from './src/services/eserviceRoutes.js';
import { registerDestinationRoutes } from './src/services/destinationRoutes.js';
import { rememberGoogleProfile, googleOnboarding } from './src/services/googleOnboarding.js';
import { installCitizenRoutes } from './src/services/citizenRoutes.js';
import { homepageMetadata, isKnownRoute } from './src/services/homepageMetadata.js';
import { applyPageContent, createPageContent } from './src/services/pageContent.js';
import { articlePath } from '../src/seo/siteMetadata.js';
import { safeReturnPath, loginDestination, resolvePostAuthDestination } from '../src/authNavigation.js';
// Continuing to serve requests after an uncaught exception or unhandled
// rejection can leave shared state partially updated. Log the fatal error and
// terminate so the process supervisor can start a clean worker.
if (!deployment.serverless) process.on('uncaughtException', (error) => {
  console.error(JSON.stringify({ event: 'uncaught_exception', message: redactDiagnostic(error?.message), stack: redactDiagnostic(error?.stack) }));
  process.exit(1);
});

if (!deployment.serverless) process.on('unhandledRejection', (error) => {
  console.error(JSON.stringify({ event: 'unhandled_rejection', message: redactDiagnostic(error?.message || error), stack: redactDiagnostic(error?.stack) }));
  process.exit(1);
});

import express from "express";
import { createServer } from 'node:http';
import { getHeaderExchangeRates } from './src/services/headerExchangeRates.js';
import { isPublicWeatherPath, publicWeatherHandler } from './src/services/publicWeather.js';
import { closeDatabaseConnection, databaseHealth, getPortalPool, getCmsPool, getActiveDatabaseConnectionOptions, getDatabaseRuntimeStatus } from './src/services/database.js';
import { getDataApiCategories } from './src/services/supabaseDataApi.js';
import path from "path";

import crypto from "crypto";
import QRCode from 'qrcode';
import { config } from './src/config/index.js';
import { closeConfigStore } from './src/config/DatabaseSettingsProvider.js';
import { installSettingsRoutes } from './src/services/settingsRoutes.js';
import { installAiRoutes } from './src/services/aiRoutes.js';
import { startAiKnowledgeWorker, stopAiKnowledgeWorker } from './src/services/aiKnowledgeBase.js';
import { installPublicDataRoutes } from './src/services/publicDataRoutes.js';
import { installPublicMapTileRoutes } from './src/services/publicMapTileRoutes.js';
import { isHtmlDocumentNavigation, renderAudioAttachmentPage } from './src/services/audioAttachmentPage.js';
import { installMunicipalDataRoutes } from './src/services/municipalDataRoutes.js';
import { installAdminUsersRoutes } from './src/services/adminUsersRoutes.js';
import { installQaTesterRoutes } from './src/services/qaTesterRoutes.js';
import { recordQaTesterAudit } from './src/services/qaTesterAudit.js';
import { installStaffRoutes } from './src/services/staffRoutes.js';
import { installAccessManagementRoutes } from './src/services/accessManagementRoutes.js';
import { installStreamingRoutes } from './src/services/streamingRoutes.js';
import { installDeveloperFeedbackRoutes } from './src/services/developerFeedbackRoutes.js';
import { installSchoolRoutes } from './src/services/schoolRoutes.js';
import { effectiveAccessFor, hasAccess, requireAccess, audit } from './src/services/authorizationService.js';
import { loginThrottle, passwordResetEmailThrottle, issueCode, resendCode, verifyCode, actionThrottle, verificationCodeDigest } from './src/services/authSecurity.js';
import { enrichWithPsgc, getLocalGetafePsgc, normalizeName as normalizePsgcName, syncGetafePsgc } from './src/services/psgcSyncService.js';
import { stateKey, stateTransaction, putState, consumeState, readState } from './src/services/authState.js';
import { passwordResetProof, replacePassword } from './src/services/passwords.js';
import { integrationRequest } from './src/services/integrations.js';
import { registerIntegrationHubRoutes } from './src/integrationHub/routes.js';
import { installExternalApiRoutes } from './src/services/externalApiRoutes.js';
import { sendEmail } from './src/services/email.js';
import { createNewsletterHandlers, newsletterPublicOrigin } from './src/services/newsletterRoutes.js';
import { createNewsletterDelivery } from './src/services/newsletterDelivery.js';
import { registerNewsletterAdminRoutes } from './src/services/newsletterAdminRoutes.js';
import { kickNewsletterJobs } from './src/services/serverlessJobs.js';
import { AdaptiveTrafficProtector, isTrustedProxyAddress, resolveClient, resolveClientAddress } from './src/services/trafficProtection.js';
import { installContactRoutes } from './src/services/contactRoutes.js';
import { cacheService } from './src/services/cacheService.js';
import { publicCacheHeaders } from './src/services/publicCache.js';
import { withRequestScope } from './src/services/requestScope.js';
import { onResponseComplete } from './src/services/responseCompletion.js';
import { retainBackgroundTask } from './src/services/backgroundTask.js';
import redis, { isRedisReady } from './src/infrastructure/redis/redisClient.js';
import { redisKeys } from './src/infrastructure/redis/redisKeys.js';
import { enqueueEmail, recoverEmailJobs, startEmailWorker, stopEmailWorker } from './src/services/redisInfrastructure.js';
import { markNotificationDeliveryFailed, markNotificationDeliverySent, validateQueuedNotification } from './src/services/notificationService.js';
import { createSessionRegistry } from './src/services/sessionRegistry.js';
import { passwordMeetsPolicy, validatePasswordForStorage } from './src/services/passwordPolicy.js';
import { safeUser } from './src/services/authPayload.js';
import { hashPassword, verifyPassword } from './src/services/passwordHashing.js';
import { selectLoginAccount } from './src/services/loginAccount.js';

import { fileURLToPath } from "url";
import { initializeServices, serviceStatus } from "./src/services/initialization.js";
import { systemStatus } from './src/services/runtimeConfiguration.js';
import { emailHealth, activateEmail, retryEmailVerification } from './src/services/email.js';
import { evaluateDependencies, reportStartup, dependencyReason } from './src/services/startupDiagnostics.js';
import { createUploadUrl, uploadObject, createDownloadUrl, deleteObject, getObjectMetadata, readObject, imageSignatureMatches, validateImageUpload, validateMediaUpload, validateObjectKey, storageIsLocal, storageLocation, storageHealth, refreshStorageHealth, initializeStorage, writePrivateFile, readPrivateFile, deletePrivateFile, isStorageNotFoundError, newsInlineMediaLimit } from "./src/services/storage.js";
import { MEDIA_EXTENSIONS, MEDIA_TYPES, IMAGE_MEDIA_TYPES, DOCUMENT_MEDIA_TYPES, INLINE_MEDIA_TYPES, mediaUploadLimit, mediaSignatureMatches } from './src/services/supportedMedia.js';

import { getCategories, createCategory, updateCategory, deleteCategory } from "./src/repositories/categoryRepository.js";
import { getPopularServices } from "./src/repositories/popularServicesRepository.js";
import { getNewsArticles, getNewsArticleBySlug, createNewsArticle, updateNewsArticle, deleteNewsArticle, bulkUpdateNewsArticles } from "./src/repositories/newsRepository.js";
import { getMedia, getMediaPage, finalizePendingUpload, createPendingUpload, deletePendingUpload, getMediaByStoragePath, getMediaByStorageIdentity, getMediaByChecksum, getPendingUpload, registerAzureMedia } from "./src/repositories/mediaRepository.js";
import { listAzureMediaFolder, createAzureMediaFolder, readAzureMediaVersion, mediaWriteRoute } from './src/services/storage.js';
import { publicMediaAccess } from './src/services/publicMediaAccess.js';
import { getContentMedia, getContentMediaBatch } from './src/repositories/contentMediaRepository.js';
import { getNewsPage } from './src/repositories/newsPage.js';
import { publicationMonth, resolutionArchives } from './src/services/resolutionArchives.js';
import { cleanupExpiredPendingUploads, deleteMediaAsset, mediaErrorPayload } from './src/services/mediaService.js';
import { getCmsUsers, getCmsUserById, getCmsUserByEmail, saveCmsAvatar } from "./src/repositories/cmsUserRepository.js";
import { getPortalUserByEmail, getPortalUserById, createPortalUser, savePortalUserMfa, consumePortalRecoveryCode } from "./src/repositories/portalUserRepository.js";
import { generateTotpSecret, verifyTotp, encryptMfaSecret, decryptMfaSecret, generateRecoveryCodes, hashRecoveryCode, recoveryCodeMatches } from './src/services/mfa.js';
import { createTrustedMfaBrowser, trustedBrowserCookie, trustedBrowserCookieName } from './src/services/trustedMfaBrowser.js';
import { getOfficials, saveOfficials } from "./src/repositories/officialsRepository.js";
import { listDepartments } from "./src/repositories/departmentsRepository.js";
import { findLegacyDestination, listDestinations } from "./src/repositories/destinationsRepository.js";
import { getAdminBarangays, getBarangays, patchBarangay, publishBarangayBoundaryDrafts, saveBarangayBoundaryDrafts, saveBarangays } from "./src/repositories/barangaysRepository.js";
import { decorateLegacyOfficials, getOfficialDirectory, syncLegacyOfficials, syncBarangayTerms, findElectionMatches, connectElectionRecord, disconnectElectionRecord, rejectElectionRecord, refreshElectionRecord, officialsDataQuality, getOfficeholder, createHistoricalOfficeAssignment } from './src/repositories/governmentOfficialsRepository.js';
import { getPostgresRuntime } from './src/repositories/postgresRuntime.js';
import { renderNewsMedia, hydrateNewsMediaForEditor, sanitizeRichText, sanitizeOfficials, sanitizeBarangays } from './src/services/sanitizeHtml.js';
import { id as createId, now as dbNow } from './src/services/identifiers.js';
import { createPkcePair, getGoogleRedirectUri, googleAccountAction, googleRedirectFromState, publicRegistrationAllowed, mailboxSignInAllowed } from './src/services/googleOAuth.js';
import { verifyRecaptchaToken } from './src/services/recaptchaVerification.js';
import { isMediaUploadPath, isMediaFolderKey, newMediaFolderKey, isAzureMediaUploadPath } from './src/services/mediaUploadPath.js';
import { createApiCorsMiddleware, createApiSecurityMiddleware, installApiRegistrationGuard, resolveApiRoutePolicy } from './src/services/apiRoutePolicy.js';
import { publicConfigKeys, toPublicBarangays, toPublicCategory, toPublicNews, toPublicOfficials, toPublicOfficialsDirectory, toPublicPopularService } from './src/services/publicApiDtos.js';
import { installResponseSanitizer, sendPublicError, recordDiagnosticError, redactDiagnostic } from './src/services/errorHandling.js';
import { installErrorCenterRoutes } from './src/services/errorCenterRoutes.js';
import { installApiVersionAliases } from './src/services/apiVersioning.js';
import { registerSearchRoutes } from './src/services/searchRoutes.js';
import { registerWebsiteAnalyticsRoutes, recordPublicNotFound, recordServerOperation, isAnalyticsCollectionEnabled, rejectDisabledAnalytics } from './src/services/websiteAnalyticsRoutes.js';
import { registerCivicTechRoutes } from './src/services/civictechRoutes.js';
import { registerCalendarRoutes } from './src/services/calendarRoutes.js';

const invalidatePublicNewsCaches = async () => {
  await Promise.all([
    cacheService.invalidate('news-public'),
    cacheService.invalidate('news-article-public'),
    cacheService.invalidate('notifications'),
  ]);
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
let viteDevServer;
installApiRegistrationGuard(app);
installApiVersionAliases(app);
let lifecycle = 'STARTING', initialized = false, coreReady = false;
let databaseInspection={state:'not_checked',missingObjects:[]};
let lifecycleTimer, lifecycleCheck, lastCheckedAt = 0;
const publicAvailable = () => coreReady && config.available && lifecycle !== 'SHUTTING_DOWN' && Date.now() - lastCheckedAt < 20000;
const available = () => publicAvailable() && (databaseInspection.state==='healthy' || databaseInspection.runtimeCompatible === true);
let dependencySnapshot = [];
app.disable('x-powered-by');
app.use((req, res, next) => {
  const started = Date.now()
  res.once('finish', () => {
    if (res.statusCode !== 404) return
    const pathname = String(req.path || '').split('?')[0]
    if (/^\/(?:admin|app|auth|portal-auth)(?:\/|$)/i.test(pathname)) return
    const first = pathname.split('/').filter(Boolean)[0] || ''
    const sections = { services: 'services', data: 'data', news: 'news', events: 'events', barangays: 'barangays' }
    const referringSections = { services: 'services', data: 'data', news: 'news', events: 'events', barangays: 'barangays' }
    const root = sections[first] || 'other'
    const routeFamily = /^\/api(?:\/|$)/i.test(pathname) ? 'api' : /\.[A-Za-z0-9]{1,12}$/.test(pathname) ? 'asset' : root
    let referringSection = 'unknown'
    try {
      const referer = req.get('referer')
      if (referer) {
        const refRoot = new URL(referer).pathname.split('/').filter(Boolean)[0] || 'home'
        referringSection = refRoot === 'home' || refRoot === '' ? 'home' : referringSections[refRoot] || 'other'
      }
    } catch { /* Store only the allowlisted section bucket. */ }
    const synthetic = req.get?.('x-analytics-synthetic') === 'true'
    void recordPublicNotFound(routeFamily, referringSection, synthetic)
    void recordServerOperation({ operation: 'public_404', datasetId: 'none', outcome: 'failure', category: 'not_found', cacheStatus: 'none', durationMs: Date.now() - started, synthetic })
  })
  next()
})
const adminAvatarFailures = new Map();
// Vercel terminates TLS before forwarding to the function. Trust that one
// platform hop; other deployments retain their configured proxy CIDRs.
app.set('trust proxy', (address, hop) => process.env.VERCEL === '1' ? hop === 0 : isTrustedProxyAddress(address));

// Every request gets a server-generated correlation identifier. It is safe to
// expose to callers and lets operators connect a rejected API response with a
// security audit event without logging credentials or request bodies.
app.use((req, res, next) => {
  req.requestId = crypto.randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
});
installResponseSanitizer(app);
app.use(withRequestScope);
app.use((req, res, next) => {
  // Process committed outbox work after a successful interactive write. The
  // durable queues survive termination; this is an opportunistic wake-up.
  if (deployment.serverless && ['POST','PUT','PATCH','DELETE'].includes(req.method)
    && /^\/api\/(?:citizen|staff|admin|eservices|requests|billing|payments|appointments)(?:\/|$)/.test(req.path)
    && !/\/(?:renew|csrf)$/.test(req.path)) {
    const finished = new Promise(resolve => onResponseComplete(res, resolve));
    retainBackgroundTask(finished.then(async () => {
      if (res.writableFinished && res.statusCode < 400 && (req.admin?.id || req.resident?.id)) {
        await (await import('./src/services/serverlessJobs.js')).kickNotificationJobs();
      }
    }));
  }
  next();
});
app.use((req, res, next) => {
  const pathname = String(req.originalUrl || req.url || '').split('?')[0];
  const policy = /^\/api\//i.test(pathname) ? resolveApiRoutePolicy(req.method, pathname) : null;
  req.publicSurface = !/^\/api\//i.test(pathname) || policy?.access === 'PUBLIC';
  if (policy && policy.access !== 'PUBLIC') {
    res.set('Cache-Control', 'no-store, private');
    res.vary('Cookie'); res.vary('Authorization');
  }
  next();
});
// Liveness must not wait on configuration, rate limiting, or a dependency.
app.get(['/health', '/healthz', '/health/live', '/api/health/live'], (_req, res) => {
  res.set('Cache-Control', 'no-store').status(200).json({ status: 'ok', service: 'better-getafe' });
});
const checkLifecycle = () => {
  if (lifecycleCheck) return lifecycleCheck;
  lifecycleCheck = (async () => {
  if (!initialized || lifecycle === 'SHUTTING_DOWN') return;
  await config.load();
  try { databaseInspection=await runtimeDatabaseInspection(); }
  catch {databaseInspection={state:'unreachable',missingObjects:[]};}
  await refreshStorageHealth();
  const databases = await Promise.all([databaseHealth('database'), databaseHealth('portalDatabase')]);
  for (const [index, category] of ['database', 'portalDatabase'].entries()) systemStatus[category] = { ...systemStatus[category], status: databases[index].status === 'healthy' ? 'connected' : 'degraded', reason: databases[index].reason };
  systemStatus.redis = { status: trafficProtector.health() };
  systemStatus.storage = { ...systemStatus.storage, provider: storageHealth().provider, status: storageHealth().status === 'healthy' ? 'connected' : 'degraded' };
  const email = emailHealth();
  if (email.status === 'disabled' && systemStatus.email?.status === 'degraded') { email.status = 'degraded'; email.reason = systemStatus.email.reason; }
  dependencySnapshot = [
    { name: 'CMS_DB', required: true, ...databases[0] },
    { name: 'USER_DB', required: true, ...databases[1] },
    { name: 'RUNTIME_CONFIG', required: true, status: config.available ? 'healthy' : 'unhealthy', reason: config.failureReason },
    { name: 'REDIS', required: false, status: systemStatus.redis.status, reason: isRedisReady() ? undefined : 'Authentication is unavailable until Redis recovers' },
    { name: 'MEDIA_STORAGE', provider: storageHealth().provider, required: false, status: storageHealth().status, reason: storageHealth().status === 'healthy' ? undefined : systemStatus.storage?.reason || 'Media storage is unavailable' },
    { name: 'EMAIL', required: false, ...email },
  ];
  const result = evaluateDependencies(dependencySnapshot);
  coreReady = result.ready;
  if (lifecycle !== 'SHUTTING_DOWN') lifecycle = result.status === 'healthy' && databaseInspection.state === 'healthy' ? 'READY' : result.ready ? 'DEGRADED' : 'FAILED';
  })().catch(error => { coreReady = false; if (lifecycle !== 'SHUTTING_DOWN') lifecycle = 'FAILED'; dependencySnapshot = [{ name: error.subsystem || 'RUNTIME_CONFIG', required: true, status: 'unhealthy', reason: dependencyReason(error) }]; console.error(JSON.stringify({ event: 'readiness_failed', subsystem: error.subsystem || 'RUNTIME_CONFIG', reason: dependencyReason(error) })); }).finally(() => { lastCheckedAt = Date.now(); lifecycleCheck = null; });
  return lifecycleCheck;
};
const readiness = (_req, res) => {
  const ready = available();
  if (!ready) res.set('Retry-After', '2');
  res.set('Cache-Control', 'no-store').status(ready ? 200 : 503).json({
    status: !initialized ? 'initializing' : !ready ? 'unavailable' : lifecycle === 'DEGRADED' ? 'degraded' : 'healthy',
    ready,
  });
};
app.get(['/ready', '/health/ready', '/api/ready'], readiness);
// Public weather requests use an independent provider path and can respond
// even while application database readiness is degraded or unavailable.
app.use((req, res, next) => {
  const pathname = String(req.originalUrl || req.url || '').split('?')[0];
  if (!isPublicWeatherPath(pathname)) return next();
  return publicWeatherHandler(req, res);
});
// A bad signing secret must disable authentication without taking public
// content offline. Keep all sign-in flows and every non-public API policy
// fail-closed until Vercel has a valid stable secret configured.
app.use((req, res, next) => {
  if (authSecretConfigured || !/^\/api\//i.test(req.path)) return next();
  const policy = resolveApiRoutePolicy(req.method, req.path);
  const authenticationRoute = /^\/api\/(?:auth|portal-auth)(?:\/|$)/i.test(req.path);
  if (!authenticationRoute && (!policy || policy.access === 'PUBLIC')) return next();
  return res.set('Cache-Control', 'no-store, private').status(503).json({
    code: 'AUTH_CONFIGURATION_REQUIRED',
    error: 'Authentication is temporarily unavailable.',
  });
});
// No application handler can run until the initial security/configuration
// snapshot has been activated. Liveness and readiness bypass this gate.
app.use(async (req, res, next) => {
  const policy=resolveApiRoutePolicy(req.method,req.path);
  const publicRead=['GET','HEAD'].includes(req.method)&&req.publicSurface;
  const publicAnalyticsIngest=req.method==='POST'&&/^\/api\/analytics\/events\/?$/i.test(req.path);
  // Open Data is served by the external statistics provider. It must not be
  // coupled to CMS/user database readiness or require database-backed tables.
  const externalPublicData=policy?.access==='PUBLIC'&&policy.path.startsWith('/api/public-data/');
  // Diagnostics and signed requests remain reachable when unrelated schema
  // objects need repair; all downstream authentication/MFA/CSRF checks apply.
  const recoveryRequest=/^\/api\/(?:v1\/)?admin\/settings\/database-management\/?$/.test(req.path);
  const ready=externalPublicData||publicAnalyticsIngest
    ? initialized&&lifecycle!=='SHUTTING_DOWN'&&Date.now()-lastCheckedAt<20000
    : publicRead||recoveryRequest?publicAvailable():available();
  if (initialized && ready) {
    if((publicRead||publicAnalyticsIngest)&&!externalPublicData&&(await missingEndpointTables(policy,databaseInspection)).length)return res.status(503).json({code:'DATABASE_SCHEMA_INCOMPLETE',error:'This service requires database maintenance.'});
    return next();
  }
  if (req.method === 'POST' && /^\/api\/analytics\/events\/?$/i.test(req.path)) {
    console.warn(JSON.stringify({ event: 'website_analytics_ingest_failed', request_id: req.requestId, reason: 'application_not_ready' }));
  }
  const starting = lifecycle === 'STARTING';
  res.set({ 'Retry-After': '2', 'Cache-Control': 'no-store' }).status(503);
  res.vary('Accept');
  res.vary('Sec-Fetch-Mode');
  if (sendStartupPage(req, res, { starting })) return;
  res.json({ code: starting ? 'APPLICATION_STARTING' : 'SERVICE_UNAVAILABLE', error: 'The service is temporarily unavailable. Please try again shortly.' });
});

const secret = process.env.AUTH_SESSION_SECRET || process.env.CMS_SESSION_SECRET || process.env.SESSION_SECRET || (
  process.env.NODE_ENV === "production" ? null : "change-this-local-development-session-secret"
);
const authSecretConfigured = Boolean(secret && secret.length >= 32 && !/^(replace-with|change-this|example|test-secret)/i.test(secret));

const csrf = createCsrfProtection(secret);

const trafficProtector = new AdaptiveTrafficProtector({
  // The callback is evaluated at request time, after authenticated() below is
  // initialized. API keys take precedence; authenticated users share a stable
  // identity across IP changes.
  getAuthenticatedSession: req => {
    const session = authenticated(req);
    if (session) req.trafficSession = session;
    return session;
  },
  getAuthenticatedId: req => req.trafficSession?.id || authenticated(req)?.id,
});
// Require TLS before serving any application route in production. Vercel
// upgrades HTTP at the edge; direct deployments must terminate TLS first.
app.use((req, res, next) => {
  const rejection = httpsRejection(req);
  if (rejection) return res.status(rejection.status).json(rejection.body);
  next();
});
app.use(authDiagnostics({ hasSessionCookie: req => Boolean(readCookies(req.headers.cookie)[SESSION_COOKIE]) }));
app.use((req, res, next) => {
  // Crawlers may load public API data to render a page, but the raw responses
  // are not pages. Article images stay eligible for image search.
  if (/^\/api\//i.test(req.path) && !Object.hasOwn(req.query, 'image')) res.set('X-Robots-Tag', 'noindex');
  next();
});
app.use(trafficProtector.middleware());
// Rate limits run before parsing bodies so large JSON payloads cannot consume
// parsing capacity after a client has already been rejected.
app.use(async (req, res, next) => {
  try { await config.load(); } catch { /* Keep the last known working snapshot; status reports degraded. */ }
  if (config.get('security.frameProtection')) res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  if (config.get('security.contentTypeProtection')) res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  if (process.env.NODE_ENV === 'production') {
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    // The document carries a small inline bootstrap script. A per-request
    // nonce authorizes exactly that script without weakening the policy for
    // anything else, and survives whitespace changes that break a hash.
    res.locals.cspNonce = crypto.randomBytes(16).toString('base64');
    res.setHeader('Content-Security-Policy', `default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; child-src 'self' https://*.cloudflarestream.com https://www.facebook.com https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/; frame-src 'self' https://*.cloudflarestream.com https://www.facebook.com https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/; img-src 'self' data: blob: https:; media-src 'self' https://*.blob.core.windows.net; style-src 'self' 'unsafe-inline' https:; script-src 'self' 'nonce-${res.locals.cspNonce}' https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/; connect-src 'self' https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/ https://recaptcha.google.com/recaptcha/ https://www.recaptcha.net/recaptcha/; font-src 'self' data: https:; form-action 'self'`);
  }
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && /^\/api\//i.test(req.path)) {
    const cookies = readCookies(req.headers.cookie);
    const hasCookieSession = csrf.requiresToken(req, resolveApiRoutePolicy(req.method, req.originalUrl) || { access: 'PROTECTED' });

    const decision = checkRequestOrigin(req, () => config.get('general.url'), { isTrustedProxy: isTrustedProxyAddress });
    const blocked = hasCookieSession && (!decision.allowed || !csrf.verify(req));
    if (req.authDiagnostic) { req.authDiagnostic.csrf = blocked ? 'rejected' : hasCookieSession ? 'accepted' : 'not_required'; if (blocked) req.authDiagnostic.rejection_reason = 'csrf_origin'; }
    if (blocked) return res.status(403).json({ error: 'Cross-site request blocked.' });
  }
  if (config.get('maintenance.enabled') && !req.path.startsWith('/admin') && !req.path.startsWith('/api/auth/') && !req.path.startsWith('/api/portal-auth/') && req.path !== '/api/public/config' && !['/health', '/healthz', '/ready', '/api/health', '/api/health/storage'].includes(req.path)) {
    if (req.method === 'POST' && /^\/api\/(?:analytics\/events|search\/complete)\/?$/i.test(req.path)) {
      return rejectDisabledAnalytics(req, res, 'maintenance');
    }
    const session = authenticated(req);
    if (session?.kind === 'cms') {
      try {
        const user = await getCmsUserById(session.id);
        const ips = config.get('maintenance.allowedAdminIps').split(',').map(ip => ip.trim()).filter(Boolean);
        if (['admin', 'super_admin', 'staff', 'it_support', 'content_manager'].includes(user?.role) && (!ips.length || ips.includes(resolveClientAddress(req)))) return next();
      } catch { /* Fail closed for regular requests. */ }
    }
    res.setHeader('Retry-After', '60');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    // A document navigation and the frontend assets it needs are the only
    // public requests that continue during maintenance. The React app then
    // renders the shared 503 page. All application endpoints remain closed.
    const frontendAsset = req.path.startsWith('/assets/') || req.path.startsWith('/packages/') || (process.env.NODE_ENV !== 'production' && (/^\/(?:src|@vite|@react-refresh|node_modules)\//.test(req.path) || ['/favicon.ico', '/vite.svg'].includes(req.path)));
    const frontendNavigation = !/^\/api\//i.test(req.path) && ['GET', 'HEAD'].includes(req.method) && !req.path.includes('.') && req.accepts(['html']) === 'html';
    if (frontendAsset || frontendNavigation) return next();
    return res.status(503).json({ error: config.get('maintenance.message'), expectedCompletion: config.get('maintenance.expectedCompletion') });
  }
  next();
});
// CORS is an explicit allowlist. No API response uses a wildcard origin, and
// preflight requests are accepted only for routes in the API policy registry.
// Keep it after the rate limiter and common security headers so rejected
// cross-origin traffic is still rate-limited and receives the normal headers.
app.use('/api', createApiCorsMiddleware({ configuredOrigin: () => config.get('general.url'), isTrustedProxy: isTrustedProxyAddress }));
app.use('/api/contact', (req, res, next) => {
  const length = Number(req.get('content-length') || 0);
  if (length > 16 * 1024) return res.status(413).json({ error: 'Message payload is too large.' });
  next();
});
app.use('/api/contact', express.json({ limit: '16kb' }));
app.use('/api/analytics/events', express.json({ limit: '8kb' }));
app.use('/api/search/complete', express.json({ limit: '8kb' }));
app.use(['/api/auth', '/api/portal-auth'], express.json({ limit: '32kb' }));
app.use('/api/eservices/payment-webhooks', express.json({ limit: '64kb', verify: (req, _res, bytes) => { req.rawBody = Buffer.from(bytes); } }));
app.use('/api/integrations/webhooks', express.json({ limit: '64kb', verify: (req, _res, bytes) => { req.rawBody = Buffer.from(bytes); } }));
// Large open-data selections are split into provider-sized batches after parsing.
app.use('/api/public-data/datasets', express.json({ limit: '64mb' }));
app.use(express.json({ limit: '8mb', verify: (req, _res, bytes) => { if (req.originalUrl?.split('?')[0] === '/api/streaming/webhooks/cloudflare') req.rawBody = Buffer.from(bytes); } }));
app.use((req, res, next) => { if (req.body === undefined || req.body === null) req.body = {}; next(); });
app.use((error, req, res, next) => {
  if (error?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON request.', request_id: req.requestId });
  if (error?.type === 'entity.too.large') return res.status(413).json({ error: 'Request payload is too large.', request_id: req.requestId });
  next(error);
});

// This is the default-deny API boundary. Route modules remain responsible for
// their existing permission and ownership checks; this layer makes sure a
// newly exposed or accidentally unguarded API path cannot bypass them.
app.use('/api', createApiSecurityMiddleware({
  authenticate: authenticated,
  authenticateReadOnly: req => {
    const publicSurface = req.publicSurface;
    req.publicSurface = false;
    try { return authenticated(req); } finally { req.publicSurface = publicSurface; }
  },
  isRevoked: (...args) => tokenIsRevoked(...args),
  validateAccount: async (req, session) => {
    const user = await (session.kind === 'cms' ? getCmsUserById : getPortalUserById)(session.id);
    if (!user || user.role === 'disabled' || user.role !== session.role || !session.updatedAt || session.updatedAt !== sessionUpdatedAt(user)
      || (user.role === 'qa_tester' && (user.qa_active === false || user.qa_active === 0 || (user.qa_expires_at && Date.parse(user.qa_expires_at) <= Date.now())))) return false;
    req.apiAccount = user;
    return true;
  },
  validateReadOnlyAccount: async (req, session) => {
    if (await tokenIsRevoked(session, { proofJti: req.sessionProof?.jti, requestId: req.requestId })) return null;
    const user = session.kind === 'cms' ? await getCmsUserById(session.id) : null;
    if (!user || user.role !== 'qa_tester' || user.qa_active === false || user.qa_active === 0
      || session.role !== user.role || session.updatedAt !== sessionUpdatedAt(user)
      || (user.qa_expires_at && Date.parse(user.qa_expires_at) <= Date.now())) return null;
    req.apiAccount = user;
    return user;
  },
  auditReadOnlyRequest: recordQaTesterAudit,
  authorize: async (req, name, type) => {
    if (type === 'rbac' && ['admin', 'super_admin'].includes(req.apiAccount?.role)) return;
    await requireAccess(req.apiAccount, name);
    if (type === 'settings') {
      try { requireSettingsPermission(req.apiAccount, name); } catch { throw Object.assign(new Error('Access denied.'), { status: 403 }); }
    }
  },
}));

app.get('/api/auth/csrf', createCsrfTokenEndpoint({
  csrf,
  configuredOrigin: () => config.get('general.url'),
  isTrustedProxy: isTrustedProxyAddress,
  secretAvailable: () => authSecretConfigured,
  secure: () => process.env.NODE_ENV === 'production',
}));

app.post('/api/client-errors', async (req, res) => {
  const message = String(req.body?.message || '').slice(0, 2000);
  const stack = String(req.body?.stack || '').slice(0, 12000);
  const componentStack = String(req.body?.componentStack || '').slice(0, 12000);
  if (!message && !stack) return res.status(400).json({ error: 'A client error is required.' });
  const error = new Error(message || 'Client rendering error');
  error.code = 'CLIENT_RENDER_ERROR';
  error.stack = [stack, componentStack].filter(Boolean).join('\n\n');
  await recordDiagnosticError({ req, error, status: 500, context: 'unknown', service: 'Frontend' });
  res.status(202).json({ ok: true });
});

app.get('/api/public/exchange-rates', async (req, res) => {
  try {
    const rates = await getHeaderExchangeRates();
    res.set('Cache-Control', rates.stale ? 'public, max-age=300' : 'public, max-age=3600').json(rates);
  } catch {
    res.set('Cache-Control', 'no-store').status(503).json({ error: 'Exchange rates are temporarily unavailable.' });
  }
});

app.use(['/api/auth', '/api/portal-auth'], (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vary', 'Cookie');
  next();
});

// Keep missing-account sign-ins on the same Argon2id work path.
const DUMMY_LOGIN_PASSWORD_HASH = hashPassword(crypto.randomBytes(32).toString('hex'));

const SESSION_COOKIE = 'getafe_session';

// PostgreSQL returns TIMESTAMPTZ columns as Date instances, while a signed
// session payload is JSON and therefore stores an ISO string. Normalize both
// sides before comparison so a valid new sign-in is not mistaken for a stale
// account session.
const sessionUpdatedAt = user => {
  const value = user?.updated_at ?? user?.updatedAt ?? null;
  return value instanceof Date ? value.toISOString() : value;
};

const makeToken = (user, kind, remember = false, sessionId = crypto.randomUUID(), authenticatorVerified = false, proofKey) => {
  const publicKey = normalizeProofPublicKey(proofKey);
  if (!publicKey) throw new Error('A browser proof-of-possession key is required.');
  const issuedAt = Date.now();
  return signSessionToken({ id: user.id, role: user.role, kind, sid: sessionId, updatedAt: sessionUpdatedAt(user), iat: issuedAt, remember, authenticatorVerified, proofKey: publicKey, proofJkt: proofKeyThumbprint(publicKey), exp: issuedAt + (remember ? config.get('authentication.rememberDays') * 86400000 : config.get('authentication.sessionMinutes') * 60000) }, secret);
};

const verifyBrowserProof = (req, publicKey, target = req.originalUrl || req.url || '', proof = req.headers['x-getafe-proof']) => {
  const normalized = normalizeProofPublicKey(publicKey);
  if (!normalized) return null;
  return verifySessionProof({ proofKey: normalized, proofJkt: proofKeyThumbprint(normalized) }, proof, req.method, target);
};

const readCookies = (header = '') => Object.fromEntries(header.split(';').map(part => {
  const index = part.indexOf('=');
  if (index < 0) return [];
  const value = part.slice(index + 1).trim();
  try { return [part.slice(0, index).trim(), decodeURIComponent(value)]; }
  catch { return [part.slice(0, index).trim(), value]; }
}).filter(pair => pair.length));

function authenticated(req) {
  // Public documents and public APIs never consume an account credential,
  // even when a legacy root cookie or an Authorization header is supplied.
  if (req.publicSurface) return null;
  try {
    if (req.headers.authorization && !/^Bearer \S+$/i.test(req.headers.authorization)) return null;
    const authorization = req.headers.authorization ? req.headers.authorization.slice(7) : '';
    const token = authorization || readCookies(req.headers.cookie)[SESSION_COOKIE] || '';
    const session = verifySessionToken(token, secret, {
      sessionMinutes: config.get('authentication.sessionMinutes'),
      rememberDays: config.get('authentication.rememberDays'),
    });
    if (!session) return null;
    const proof = verifySessionProof(session, req.headers['x-getafe-proof'], req.method, req.originalUrl || req.url || '');
    if (!proof) {
      req.authProofFailure = 'missing_or_invalid';
      const accountRef = crypto.createHmac('sha256', secret).update(`${session.kind}:${session.id}`).digest('hex').slice(0, 16);
      console.warn(JSON.stringify({ event: 'session_proof_rejected', request_id: req.requestId || null, session_kind: session.kind, account_ref: accountRef, reason: 'missing_or_invalid_proof' }));
      return null;
    }
    req.sessionProof = proof;
    return session;
  } catch {
    return null;
  }
}

// Development remains usable without Redis, with server-side idle enforcement.
// Production still requires the shared Redis registry.
const developmentSessions = new Map();
const { tokenIsRevoked, registerSession, persistSession, presenceForAccounts } = createSessionRegistry({
  redis, redisKeys, isRedisReady, config, readState, putState, stateKey, developmentSessions,
});

const admin = async (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, private');
  req.admin = req.apiSession || authenticated(req);
  try {
    if ((!req.apiSession && await tokenIsRevoked(req.admin, { proofJti: req.sessionProof?.jti, requestId: req.requestId })) || req.admin?.kind !== 'cms' || !['admin', 'super_admin', 'staff', 'it_support', 'content_manager', 'qa_tester'].includes(req.admin.role)) return res.status(401).json({ error: "Administrator authentication required." });
    if (req.admin.idleExpiresAt) res.setHeader('X-Session-Expires-At', String(req.admin.idleExpiresAt));
    const user = await getCmsUserById(req.admin.id);
    if (!user || !['admin', 'super_admin', 'staff', 'it_support', 'content_manager', 'qa_tester'].includes(user.role) || req.admin.role !== user.role || (req.admin.updatedAt && req.admin.updatedAt !== sessionUpdatedAt(user)) || (user.role === 'qa_tester' && (user.qa_active === false || user.qa_active === 0 || (user.qa_expires_at && Date.parse(user.qa_expires_at) <= Date.now())))) return res.status(401).json({ error: "Administrator authentication required." });
    req.admin = safeUser(user);
    next();
  } catch (error) {
    console.error('Administrator authorization lookup failed:', error.message);
    res.status(503).json({ error: "Authentication service is temporarily unavailable." });
  }
};

const permission = permissionId => async (req, res, next) => {
  try { await requireAccess(req.admin, permissionId); next(); }
  catch (error) {
    const status = [400, 401, 403, 404, 409, 422].includes(Number(error?.status)) ? error.status : 503;
    res.status(status).json({ error: safeClientError(error, status === 503 ? 'Authorization service is temporarily unavailable.' : 'Access denied.') });
  }
};

const safeClientError = (error, fallback) => [400, 401, 403, 404, 409, 422].includes(Number(error?.status))
  ? String(error.message || fallback)
  : fallback;

const permissionAny = permissionIds => async (req, res, next) => {
  for (const permissionId of permissionIds) {
    try {
      await requireAccess(req.admin, permissionId);
      return next();
    } catch (error) {
      if (Number(error?.status) === 403) continue;
      const status = [400, 401, 404, 409, 422].includes(Number(error?.status)) ? error.status : 503;
      return res.status(status).json({ error: safeClientError(error, status === 503 ? 'Authorization service is temporarily unavailable.' : 'Access denied.') });
    }
  }
  return res.status(403).json({ error: 'Access denied.' });
};

const dependencyUnavailable = error => {
  const code = String(error?.code || '').toUpperCase();
  return ['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ETIMEDOUT', '57P01', '53300', '3D000'].includes(code)
    || /PostgreSQL is not connected|database unavailable|connection timed out|database connection failed/i.test(String(error?.message || ''));
};

const logApiFailure = (req, operation, error, status) => {
  console.error(JSON.stringify({
    event: 'api_error',
    request_id: req.requestId || null,
    route: req.path,
    method: req.method,
    operation,
    user_id: req.admin?.id || null,
    status,
    error: redactDiagnostic(error?.message || 'unknown error'),
    database_code: error?.code || null,
  }));
};

const resident = async (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, private');
  const session = req.apiSession || authenticated(req);
  try {
    if (!session || (!req.apiSession && await tokenIsRevoked(session, { proofJti: req.sessionProof?.jti, requestId: req.requestId })) || session.kind !== 'portal' || session.role !== 'resident') return res.status(401).json({ error: 'Resident authentication required.' });
    if (session.idleExpiresAt) res.setHeader('X-Session-Expires-At', String(session.idleExpiresAt));
    if (session.exp) res.setHeader('X-Session-Absolute-Expires-At', String(session.exp));
    req.resident = await getPortalUserById(session.id);
    if (!req.resident || req.resident.role !== 'resident' || session.role !== req.resident.role || (session.updatedAt && session.updatedAt !== sessionUpdatedAt(req.resident))) return res.status(401).json({ error: 'Resident account unavailable.' });
    const onboarding = await googleOnboarding(req.resident);
    const onboardingAllowedPaths = [
      '/api/citizen/profile',
      '/api/citizen/profile/avatar',
      '/api/users/me/preferences',
    ];
    if (onboarding.setupRequired && !req.path.startsWith('/api/citizen/onboarding/') && !req.path.startsWith('/api/citizen/mobile-verification/') && !onboardingAllowedPaths.includes(req.path)) return res.status(403).json({ error: 'Complete your account information before using the app.', setupRequired: true });
    next();
  } catch (error) {
    console.error('Resident authentication lookup failed:', error.message);
    res.status(503).json({ error: 'Authentication service is temporarily unavailable.' });
  }
};

const setSessionCookie = async (res, token, remember, recordLogin = false) => {
  const [encodedPayload] = token.split('.');
  const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString());
  if (!payload.sid) throw new Error('Session registry is unavailable.');
  const metadata = { userId: payload.id, kind: payload.kind, role: payload.role, updatedAt: payload.updatedAt, createdAt: payload.iat, lastActivityAt: payload.iat, expiresAt: payload.exp, idleTimeoutEnabled: config.get('authentication.sessionIdleEnabled') !== false };
  await registerSession(payload, metadata, res.getHeader('X-Request-Id'));
  if (recordLogin && payload.kind === 'cms') await (await getCmsPool()).execute('UPDATE users SET last_login_at=CURRENT_TIMESTAMP WHERE id=?', [payload.id]);
  writeSessionCookie(res, token, remember ? config.get('authentication.rememberDays') * 86400 : undefined);
  console.info(JSON.stringify({ event: 'session_created', request_id: res.getHeader('X-Request-Id') || null, session_kind: payload.kind }));
};

function writeSessionCookie(res, token, maxAge) {
  const attributes = ['HttpOnly', 'Path=/api', 'SameSite=Lax'];
  if (process.env.NODE_ENV === 'production') attributes.push('Secure');
  if (maxAge !== undefined) attributes.push(`Max-Age=${maxAge}`);
  // Migrate the previous root cookie without destroying a valid session on a
  // public visit. New login/renewal replaces it with the API-scoped cookie.
  res.append('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
  res.append('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(token)}; ${attributes.join('; ')}`);
  res.append('Set-Cookie', clearAnonymousCsrfCookie({ secure: process.env.NODE_ENV === 'production' }));
}

const clearSessionCookie = (res) => {
  for (const cookiePath of ['/', '/api']) res.append('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; Path=${cookiePath}; SameSite=Lax; Max-Age=0${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
  res.append('Set-Cookie', clearAnonymousCsrfCookie({ secure: process.env.NODE_ENV === 'production' }));
};

const setGoogleOAuthStateCookie = (res, value, secure) => {
  res.append('Set-Cookie', `google_oauth_state=${encodeURIComponent(value)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=600${secure ? '; Secure' : ''}`);
};
const setPasswordResetCookie = (res, token, maxAge = 600) => {
  res.append('Set-Cookie', `getafe_password_reset=; HttpOnly; Path=/api/auth/renew-password; SameSite=Strict; Max-Age=0${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
  res.append('Set-Cookie', `getafe_password_reset=${encodeURIComponent(token)}; HttpOnly; Path=/api/auth; SameSite=Strict; Max-Age=${maxAge}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
};

const clearGoogleOAuthStateCookie = (res, secure) => {
  res.append('Set-Cookie', `google_oauth_state=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`);
};

function validateNewsPayload(body, res, { allowEmpty = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    res.status(422).json({ error: 'Provide a valid news object.' });
    return false;
  }
  for (const field of ['title', 'excerpt', 'content']) {
    if (body[field] !== undefined && typeof body[field] !== 'string') {
      res.status(422).json({ error: `${field} must be text.` });
      return false;
    }
    body[field] = String(body[field] || '').trim();
  }
  if (body.slug !== undefined && (typeof body.slug !== 'string' || body.slug.length > 200)) {
    res.status(422).json({ error: 'Slug must be text and no longer than 200 characters.' });
    return false;
  }
  if (body.featured_image !== undefined && (typeof body.featured_image !== 'string' || body.featured_image.length > 2048)) {
    res.status(422).json({ error: 'Featured image reference is invalid.' });
    return false;
  }
  if (body.featured_video !== undefined && (typeof body.featured_video !== 'string' || body.featured_video.length > 2048)) {
    res.status(422).json({ error: 'Featured video reference is invalid.' });
    return false;
  }
  if (body.category_id !== undefined && body.category_id !== null && (typeof body.category_id !== 'string' || body.category_id.length > 160)) {
    res.status(422).json({ error: 'Category reference is invalid.' });
    return false;
  }
  if (body.gallery_images !== undefined && (!Array.isArray(body.gallery_images) || body.gallery_images.length > 50 || body.gallery_images.some(image => !image || typeof image !== 'object' || Array.isArray(image) || JSON.stringify(image).length > 16384))) {
    res.status(422).json({ error: 'Gallery images must contain no more than 50 valid image records.' });
    return false;
  }
  for (const field of ['published_at', 'event_start_at', 'event_end_at']) {
    if (body[field] !== undefined && body[field] !== null && body[field] !== '' && (typeof body[field] !== 'string' || Number.isNaN(new Date(body[field]).getTime()))) {
      res.status(422).json({ error: `${field} must be a valid date.` });
      return false;
    }
  }
  if (body.event_start_at && body.event_end_at && new Date(body.event_end_at) < new Date(body.event_start_at)) {
    res.status(422).json({ error: 'Event end date cannot be earlier than its start date.' });
    return false;
  }
  if (body.status !== undefined && !['draft', 'published'].includes(body.status)) {
    res.status(422).json({ error: 'Status must be draft or published.' });
    return false;
  }
  body.content = sanitizeRichText(body.content);
  if (!allowEmpty && (!body.title || !body.excerpt || !body.content || body.title.length > 300 || body.excerpt.length > 1000 || body.content.length > 50000)) {
    res.status(422).json({ error: 'Title, excerpt, and content are required and must fit the allowed lengths.' });
    return false;
  }
  if (allowEmpty && (body.title.length > 300 || body.excerpt.length > 1000 || body.content.length > 50000)) {
    res.status(422).json({ error: 'Draft content exceeds the allowed length.' });
    return false;
  }
  return true;
}

function validateArticle(body, res) {
  if (!validateNewsPayload(body, res)) return false;
  if (body.content_origin !== undefined && !['human', 'ai_assisted', 'ai_generated'].includes(body.content_origin)) {
    res.status(422).json({ error: "Choose a valid content origin." });
    return false;
  }
  if (body.content_type !== undefined && !['news', 'event', 'meeting', 'resolution'].includes(body.content_type)) {
    res.status(422).json({ error: "Content type must be News, Event, Meeting, or SB Resolution." });
    return false;
  }
  for (const field of ['show_in_news', 'show_in_upcoming', 'show_in_events', 'show_on_homepage']) {
    if (body[field] !== undefined && typeof body[field] !== 'boolean') {
      res.status(422).json({ error: `${field} must be true or false.` });
      return false;
    }
  }
  if (body.send_to_newsletter !== undefined && typeof body.send_to_newsletter !== 'boolean') {
    res.status(422).json({ error: 'Newsletter distribution must be true or false.' });
    return false;
  }
  if (body.is_important !== undefined && typeof body.is_important !== 'boolean') {
    res.status(422).json({ error: "Important announcement must be true or false." });
    return false;
  }
  if (!body.content.trim()) { res.status(422).json({ error: "Article content contains no permitted markup." }); return false; }
  if (body.published_at && Number.isNaN(new Date(body.published_at).getTime())) {
    res.status(422).json({ error: "Publication date must be valid." });
    return false;
  }
  if (body.event_start_at && Number.isNaN(new Date(body.event_start_at).getTime())) {
    res.status(422).json({ error: "Event start date must be valid." });
    return false;
  }
  if (body.event_end_at && Number.isNaN(new Date(body.event_end_at).getTime())) {
    res.status(422).json({ error: "Event end date must be valid." });
    return false;
  }
  if (body.show_in_upcoming === true && (!['event', 'meeting'].includes(body.content_type) || !body.event_start_at)) {
    res.status(422).json({ error: "Upcoming content must be an Event or Meeting with a start date." });
    return false;
  }
  return true;
}

const markAiContentPublished = async (body, article, actorId) => {
  const generationId = String(body?.ai_generation_id || '').trim();
  if (body.status !== 'published' || !article?.id) return;
  const pool = await getCmsPool();
  let linked = [];
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(generationId)) {
    [linked] = await pool.execute(`UPDATE ai_content_generations SET publication_status='published',published_article_id=?,reviewed_at=COALESCE(reviewed_at,CURRENT_TIMESTAMP),published_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? RETURNING id`, [String(article.id), generationId, actorId]);
  } else {
    [linked] = await pool.execute(`UPDATE ai_content_generations SET publication_status='published',reviewed_at=COALESCE(reviewed_at,CURRENT_TIMESTAMP),published_at=CURRENT_TIMESTAMP WHERE published_article_id=? AND publication_status<>'published' RETURNING id`, [String(article.id)]);
  }
  if (!linked.length) return;
  await pool.execute(
    `INSERT INTO ai_audit_logs (id, user_id, action, module_key, details, ip_address) VALUES (?, ?, 'ai.content.published', NULL, ?::jsonb, '')`,
    [crypto.randomUUID(), actorId, JSON.stringify({ articleId: String(article.id), generationId: generationId || linked[0].id })],
  );
};

function kickNewsletterForPublishedArticle(article) {
  if (article?.status !== 'published' || article?.send_to_newsletter !== true || article?.content_type === 'resolution') return;
  Promise.resolve(kickNewsletterJobs()).catch(error => console.warn('Newsletter delivery remains queued for the scheduled worker:', error.message));
}

const linkAiContentDraft = async (body, article, actorId) => {
  const generationId = String(body?.ai_generation_id || '').trim();
  if (!article?.id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(generationId)) return;
  const pool = await getCmsPool();
  await pool.execute(`UPDATE ai_content_generations SET published_article_id=? WHERE id=? AND user_id=? AND publication_status='pending_review'`, [String(article.id), generationId, actorId]);
};

function validateDraft(body, res) {
  if (!validateNewsPayload(body, res, { allowEmpty: true })) return false;
  if (body.content_origin !== undefined && !['human', 'ai_assisted', 'ai_generated'].includes(body.content_origin)) {
    res.status(422).json({ error: "Choose a valid content origin." });
    return false;
  }
  if (body.content_type !== undefined && !['news', 'event', 'meeting', 'resolution'].includes(body.content_type)) {
    res.status(422).json({ error: "Content type must be News, Event, Meeting, or SB Resolution." });
    return false;
  }
  for (const field of ['show_in_news', 'show_in_upcoming', 'show_in_events', 'show_on_homepage']) {
    if (body[field] !== undefined && typeof body[field] !== 'boolean') {
      res.status(422).json({ error: `${field} must be true or false.` });
      return false;
    }
  }
  if (body.send_to_newsletter !== undefined && typeof body.send_to_newsletter !== 'boolean') {
    res.status(422).json({ error: 'Newsletter distribution must be true or false.' });
    return false;
  }
  if (body.is_important !== undefined && typeof body.is_important !== 'boolean') {
    res.status(422).json({ error: "Important announcement must be true or false." });
    return false;
  }
  return true;
}

const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const xmlEscape = (value = '') => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&apos;');

const siteUrl = (req) => {
  const configured = config.get('general.url') || `${req.protocol}://${req.get('host')}`;
  return configured.replace(/\/$/, '');
};

const articleImageUrl = async (fallback, relationship) => {
  if (relationship && relationship.media_status !== 'active') return null;
  return relationship
    ? createDownloadUrl(relationship.storage_path, relationship.storage_bucket, relationship.storage_provider)
    : createDownloadUrl(fallback);
};

const decorate = async (article, lookups = null, publicRequest = false) => {
  const { categories, users } = lookups || await (async () => ({
    categories: await getCategories(),
    users: await getCmsUsers(),
  }))();
  const relationships = lookups?.media ? lookups.media.get(article.id) || [] : article.id ? await getContentMedia('news', article.id) : [];
  const featuredRelationship = relationships.find((item) => item.role === 'featured');
  const featuredVideoRelationship = relationships.find((item) => item.role === 'featured_video');
  const galleryRelationships = new Map(relationships.filter((item) => item.role === 'gallery').map((item) => [item.storage_path, item]));
  const publicImageUrl = (url, selector, mediaType) => publicRequest && activeAzureImageKey(url)
    ? selector === 'featured-video' || mediaType?.startsWith('video/') ? url : `/api/news/${encodeURIComponent(article.slug || article.id)}?image=${selector}`
    : url;
  const publicAttachmentUrl = (url, mediaId) => publicRequest && activeAzureImageKey(url)
    ? `/api/news/${encodeURIComponent(article.slug || article.id)}?attachment=${encodeURIComponent(mediaId)}`
    : url;
  const content = sanitizeRichText(String(article.content || '').replace(/^\s*```(?:html)?\s*/i, '').replace(/\s*```\s*$/, ''));
  const inlineUrls = content.includes('data-news-media')
    ? new Map(await Promise.all(relationships.filter(item => item.role === 'inline' && item.media_status === 'active').map(async item => [
      item.media_id, publicRequest
        ? publicAttachmentUrl(await articleImageUrl(null, item).catch(() => ''), item.media_id)
        : await articleImageUrl(null, item).catch(() => ''),
    ])))
    : null;
  return {
    ...article,
    is_important: article.is_important === true || article.is_important === 1,
    show_in_news: article.show_in_news === true || article.show_in_news === 1,
    show_in_upcoming: article.show_in_upcoming === true || article.show_in_upcoming === 1,
    show_in_events: article.show_in_events === true || article.show_in_events === 1,
    show_on_homepage: article.show_on_homepage === true || article.show_on_homepage === 1,
    content: inlineUrls ? (publicRequest ? renderNewsMedia(content, inlineUrls) : hydrateNewsMediaForEditor(content, inlineUrls)) : content,
    featured_image: publicImageUrl(await articleImageUrl(article.featured_image, featuredRelationship), 'featured', featuredRelationship?.content_type),
    featured_image_path: article.featured_image,
    featured_media_id: featuredRelationship?.media_id || null,
    featured_media_type: featuredRelationship?.content_type?.startsWith('image/') ? featuredRelationship.content_type : null,
    featured_video: publicImageUrl(await articleImageUrl(article.featured_video || '', featuredVideoRelationship), 'featured-video', featuredVideoRelationship?.content_type),
    featured_video_path: article.featured_video || '',
    featured_video_media_id: featuredVideoRelationship?.media_id || null,
    featured_video_type: featuredVideoRelationship?.content_type?.startsWith('video/') ? featuredVideoRelationship.content_type : null,
    gallery_images: await Promise.all((Array.isArray(article.gallery_images) ? article.gallery_images : []).map(async (image, index) => {
      const relationship = galleryRelationships.get(image.storage_path) || relationships.find(item => item.role === 'gallery' && item.media_id === image.media_id);
      const download = await articleImageUrl(image.storage_path || image.url || '', relationship);
      const url = publicImageUrl(download, `gallery-${index}`);
      return {
        ...image,
        media_id: image.media_id || relationship?.media_id || null,
        position: Number.isInteger(image.position) ? image.position : index,
        url,
        thumbnail_url: !url || url !== download ? url : image.thumbnail_url,
      };
    })),
    category: categories.find((c) => c.id === article.category_id) || null,
    author: (() => {
      const u = users.find((u) => u.id === article.author_id);
      return u ? { id: u.id, name: u.name } : null;
    })(),
  };
};

const NEWS_PUBLIC_LIMIT_DEFAULT = 20;
const NEWS_PUBLIC_LIMIT_MAX = 100;
const NEWS_PAGE_MAX = 10_000;
const NEWS_DISPLAYS = new Set(['news', 'upcoming', 'events', 'homepage', 'resolutions']);
const NEWS_TYPES = new Set(['news', 'event', 'meeting', 'resolution']);
const NEWS_TEMPORAL = new Set(['upcoming', 'past']);

async function getNewsViewCounts(articles) {
  const ids = [...new Set(articles.map(article => String(article?.id || '')).filter(id => /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/.test(id)))];
  if (!ids.length) return new Map();
  try {
    const pool = await getCmsPool();
    const placeholders = ids.map(() => '?').join(',');
    const [rows] = await pool.execute(
      `SELECT content_id AS "contentId", SUM(views)::text AS views
         FROM website_content_view_daily
        WHERE content_type IN ('news','announcement','event','meeting')
          AND content_id IN (${placeholders})
          AND report_date >= ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date - 29)
        GROUP BY content_id`, ids,
    );
    return new Map(rows.map(row => [String(row.contentId), Number(row.views) || 0]));
  } catch {
    // Keep public content available if analytics storage is not installed or reachable.
    return new Map();
  }
}

const queryValue = (value, fallback = '') => Array.isArray(value) ? String(value[0] ?? fallback) : String(value ?? fallback);
const strictPositiveInteger = (value, fallback, max) => {
  if (value === undefined || value === '') return fallback;
  const raw = queryValue(value);
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= max ? parsed : null;
};

function parseNewsQuery(query, { admin: isAdmin = false } = {}) {
  const limit = strictPositiveInteger(query.limit, isAdmin ? NEWS_PUBLIC_LIMIT_MAX : NEWS_PUBLIC_LIMIT_DEFAULT, NEWS_PUBLIC_LIMIT_MAX);
  const page = strictPositiveInteger(query.page, 1, NEWS_PAGE_MAX);
  if (limit === null) return { error: `limit must be an integer between 1 and ${NEWS_PUBLIC_LIMIT_MAX}.` };
  if (page === null) return { error: `page must be an integer between 1 and ${NEWS_PAGE_MAX}.` };

  const normalized = { limit, page };
  if (query.published_month !== undefined) {
    const month = queryValue(query.published_month);
    if (!/^[1-9]\d{3}-(?:0[1-9]|1[0-2])$/.test(month)) return { error: 'published_month must use YYYY-MM.' };
    normalized.published_month = month;
  }
  if (query.month !== undefined) {
    const month = queryValue(query.month);
    if (!/^[1-9]\d{3}-(?:0[1-9]|1[0-2])$/.test(month)) return { error: 'month must use YYYY-MM.' };
    normalized.month = month;
  }
  if (query.day !== undefined) {
    const day = queryValue(query.day);
    const parsedDay = new Date(`${day}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(parsedDay.getTime()) || parsedDay.toISOString().slice(0, 10) !== day) return { error: 'day must use YYYY-MM-DD.' };
    normalized.day = day;
  }
  const booleanKeys = ['public', 'important', 'homepage'];
  for (const key of booleanKeys) {
    if (query[key] === undefined || query[key] === '') continue;
    const value = queryValue(query[key]).toLowerCase();
    if (!['true', 'false'].includes(value)) return { error: `${key} must be true or false.` };
    normalized[key] = value === 'true';
  }
  for (const key of ['display', 'type', 'temporal', 'sort']) {
    if (query[key] === undefined || query[key] === '') continue;
    const value = queryValue(query[key]).toLowerCase();
    const valid = key === 'display' ? NEWS_DISPLAYS.has(value)
      : key === 'type' ? NEWS_TYPES.has(value)
        : key === 'temporal' ? NEWS_TEMPORAL.has(value)
          : ['newest', 'oldest', 'event_soonest', 'title'].includes(value);
    if (!valid) return { error: `${key} is not valid.` };
    normalized[key] = value;
  }
  for (const key of ['category', 'search', 'status']) {
    if (query[key] === undefined || query[key] === '') continue;
    const value = queryValue(query[key]).trim();
    const max = key === 'search' ? 120 : key === 'status' ? 32 : 160;
    if (!value || value.length > max) return { error: `${key} is invalid or too long.` };
    normalized[key] = value;
  }
  if (normalized.status && !isAdmin) delete normalized.status;
  if (normalized.status && !['published', 'draft'].includes(normalized.status)) return { error: 'status is not valid.' };
  return { value: normalized };
}

app.get('/rss.xml', async (req, res) => {
  try {
    const baseUrl = siteUrl(req);
    const recent = await getNewsPage({ display: 'news', limit: 50, page: 1 });
    const published = (recent?.items ?? await getNewsArticles())
      .filter((article) => article.content_type !== 'resolution' && article.status === 'published' && (article.show_in_news === true || article.show_in_news === 1) && article.published_at && new Date(article.published_at) <= new Date())
      .sort((a, b) => new Date(b.published_at) - new Date(a.published_at))
      .slice(0, 50);
    const items = published.map((article) => {
      const articleUrl = `${baseUrl}/news/${encodeURIComponent(article.slug)}`;
      return `
      <item>
        <title>${xmlEscape(article.title)}</title>
        <link>${xmlEscape(articleUrl)}</link>
        <guid isPermaLink="true">${xmlEscape(articleUrl)}</guid>
        <description>${xmlEscape(article.excerpt)}</description>
        <pubDate>${new Date(article.published_at).toUTCString()}</pubDate>
      </item>`;
    }).join('');
    const updated = published[0]?.published_at ? new Date(published[0].published_at).toUTCString() : new Date().toUTCString();
    const feed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${xmlEscape(config.get('general.name'))} News &amp; Updates</title>
    <link>${xmlEscape(baseUrl)}</link>
    <description>Official announcements, community information, events, services, and tourism updates from the Municipality of Getafe, Bohol.</description>
    <language>${xmlEscape(config.get('general.locale'))}</language>
    <lastBuildDate>${updated}</lastBuildDate>
    <atom:link xmlns:atom="http://www.w3.org/2005/Atom" href="${xmlEscape(`${baseUrl}/rss.xml`)}" rel="self" type="application/rss+xml" />${items}
  </channel>
</rss>`;
    publicCacheHeaders(res, 'news-public', 300);
    res.type('application/rss+xml').send(feed);
  } catch (error) {
    console.error('RSS feed generation failed:', error);
    res.status(503).type('text/plain').send('RSS feed unavailable.');
  }
});

app.post('/api/feedback/article', async (req, res) => {
  try {
    const throttle = await actionThrottle('article-feedback', visitorIdentity(req), 3, 60 * 60 * 1000);
    if (!throttle.allowed) { res.set('Retry-After', String(throttle.retryAfter)); return res.status(429).json({ error: 'Please wait before sending another report.', retryAfter: throttle.retryAfter }); }
    const title = String(req.body.articleTitle || '').slice(0, 300);
    const url = String(req.body.articleUrl || '').slice(0, 1000);
    const feedback = String(req.body.feedback || '').slice(0, 4000);
    const reporterName = String(req.body.reporterName || '').trim().slice(0, 100);
    const reporterEmail = String(req.body.reporterEmail || '').trim().slice(0, 254);
    if ((reporterName || reporterEmail) && (!reporterName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reporterEmail))) {
      return res.status(422).json({ error: 'Enter a valid reporter name and email address.' });
    }
    const includeScreenshot = req.body.includeScreenshot === true;
    const screenshotData = String(req.body.screenshotData || '');
    const reasons = Array.isArray(req.body.reasons) ? req.body.reasons.map(String).slice(0, 10) : [];
    const recipient = config.get('general.supportEmail') || config.get('email.senderEmail');
    if (!recipient) return res.status(503).json({ error: 'Feedback email is not configured.' });
    const configuredUrl = config.get('general.url');
    if (configuredUrl) {
      try { if (new URL(url).origin !== new URL(configuredUrl).origin) return res.status(422).json({ error: 'The article URL is not valid.' }); }
      catch { return res.status(422).json({ error: 'The article URL is not valid.' }); }
    }
    const attachments = [];
    if (includeScreenshot) {
      if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(screenshotData)) return res.status(422).json({ error: 'The screenshot could not be attached. Please select Include screenshot and try again.' });
      attachments.push({ filename: 'article-feedback-screenshot.jpg', content: screenshotData.split(',')[1], encoding: 'base64', contentType: 'image/jpeg' });
    }
    if (req.body.attachment !== undefined) {
      const file = req.body.attachment;
      if (!file || typeof file !== 'object' || Array.isArray(file) || Object.keys(file).some(key => !['name', 'type', 'data'].includes(key))) return res.status(422).json({ error: 'The attachment is invalid.' });
      const type = String(file.type || '').toLowerCase();
      const data = String(file.data || '');
      if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(type) || data.length > 7 * 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length % 4 === 1) return res.status(422).json({ error: 'Attach a JPG, PNG, WEBP, or PDF file smaller than 5 MB.' });
      const bytes = Buffer.from(data, 'base64');
      const signatureValid = type === 'image/jpeg' ? bytes.length >= 3 && bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
        : type === 'image/png' ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
          : type === 'image/webp' ? bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
            : bytes.subarray(0, 5).toString('ascii') === '%PDF-';
      if (!signatureValid || !bytes.length || bytes.length > 5 * 1024 * 1024) return res.status(422).json({ error: 'Attach a valid JPG, PNG, WEBP, or PDF file smaller than 5 MB.' });
      const filename = String(file.name || 'supporting-file').replace(/[\\/\0\r\n"]/g, '_').slice(0, 160);
      attachments.push({ filename, content: bytes, contentType: type });
    }
    await sendEmail(recipient, `Article feedback: ${title || 'Untitled article'}`, `Article: ${title}\nURL: ${url}\nReporter: ${reporterName || 'Not provided'}\nReporter email: ${reporterEmail || 'Not provided'}\nReasons: ${reasons.join(', ') || 'None selected'}\nFeedback: ${feedback || 'No written feedback'}\nAttachments: ${attachments.map(item => item.filename).join(', ') || 'None'}\nUser agent: ${String(req.body.userAgent || '').slice(0, 500)}`, undefined, undefined, attachments, undefined, { submitter: reporterEmail });
    if (reporterEmail) {
      const portalName = config.get('general.name') || 'Municipality of Getafe';
      const acknowledgement = `Hello ${reporterName},\n\nWe received your report about “${title || 'a municipal portal page'}”. Thank you for helping us keep the portal accurate. The Municipality of Getafe support team will review the information you submitted.\n\nThis message confirms receipt of your report; it does not mean the information has already been changed.\n\n${portalName}`;
      try {
        await sendEmail(reporterEmail, `We received your report · ${portalName}`, acknowledgement);
      } catch (error) {
        console.error('Article feedback acknowledgement email failed:', error.message);
      }
    }
    res.json({ message: '' });
  } catch (error) { console.error('Article feedback email failed:', error.message); res.status(503).json({ error: 'The report could not be sent right now. Please try again later.' }); }
});
const visitorIdentity = req => resolveClient(req).value;
const logAuthentication = (action, result, details = {}) => console.info(JSON.stringify({ event: 'authentication', action, result, ...details }));
const trustedMfaBrowser = createTrustedMfaBrowser(secret);
const browserTrustToken = req => readCookies(req.headers.cookie)[trustedBrowserCookieName()] || '';
const rotateTrustedMfaBrowser = async (req, user, kind, sessionId) => {
  try {
    return await trustedMfaBrowser.rotate({ user, kind, userAgent: req.get('User-Agent'), token: browserTrustToken(req), sessionId });
  } catch {
    return null;
  }
};
const authenticatorEnrolled = user => Boolean(user?.mfa_secret_encrypted && user?.mfa_verified_at);
const createMfaEnrollmentChallenge = async (user, kind, remember, proofKey) => {
  const challengeId = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + 10 * 60 * 1000;
  await putState(stateKey('mfa-enrollment-login', challengeId), {
    id: user.id, kind, updatedAt: sessionUpdatedAt(user), remember, proofKey,
    expiresAt,
  }, 10 * 60 * 1000);
  return challengeId;
};

// -- Auth Routes --
const loginUser = async (req, res) => {
  const loginDecision = (action, result, details = {}) => {
    if (req.authDiagnostic) { req.authDiagnostic.authentication = result; if (details.reason) req.authDiagnostic.rejection_reason = details.reason; }
    logAuthentication(action, result, details);
  };
  try {
    const proofKey = normalizeProofPublicKey(req.body?.proofKey);
    if (!proofKey) return res.status(422).json({ error: 'This browser could not establish a secure sign-in. Enable site storage and try again.' });
    if (!verifyBrowserProof(req, proofKey)) return res.status(401).json({ error: 'This browser proof could not be verified. Refresh the page and try again.', code: 'browser_proof_invalid' });
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const validation = validatePasswordLogin(email, password);
    if (validation) {
      loginDecision('login', 'invalid_input', { reason: validation.code });
      return res.status(422).json({ error: validation.message, code: validation.code });
    }
    const remember = req.body.remember === true;
    const requestIdentity = resolveClient(req).value;
    const accountIdentity = crypto.createHmac('sha256', secret).update(email).digest('hex');
    const combinationIdentity = crypto.createHmac('sha256', secret).update(`${requestIdentity}:${email}`).digest('hex');
    const domainIdentities = Object.fromEntries(['cms', 'portal'].map(kind => [kind, {
      account: crypto.createHmac('sha256', secret).update(`${kind}:${email}`).digest('hex'),
      combination: crypto.createHmac('sha256', secret).update(`${kind}:${requestIdentity}:${email}`).digest('hex'),
    }]));
    const throttle = await loginThrottle({ ip: requestIdentity, account: accountIdentity, combination: combinationIdentity });
    if (!throttle.allowed) {
      loginDecision('login', 'rate_limited', { client_id: requestIdentity.slice(0, 12), account_id: accountIdentity.slice(0, 12) });
      const retryAfter = throttle.retryAfter;
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({ error: 'Too many attempts. Please try again later.', retryAfter });
    }
    const [cmsUser, portalUser] = await Promise.all([getCmsUserByEmail(email), getPortalUserByEmail(email)]);
    const dummyPasswordHash = await DUMMY_LOGIN_PASSWORD_HASH;
    const selected = await selectLoginAccount(password, cmsUser, portalUser, dummyPasswordHash);
    if (!selected) {
      loginDecision('login', 'failed', { reason: 'invalid_credentials', client_id: requestIdentity.slice(0, 12), account_id: accountIdentity.slice(0, 12) });
      if (cmsUser?.role === 'qa_tester') await recordQaTesterAudit({ targetId: cmsUser.id, action: 'QA_TESTER_LOGIN_FAILED', details: { reason: 'invalid_credentials' } });
      await loginThrottle({ ip: requestIdentity, account: accountIdentity, combination: combinationIdentity }, true);
      // Failed proof counts against both possible domains. A successful
      // resident login must never clear a CMS account's brute-force budget.
      for (const identity of Object.values(domainIdentities)) await loginThrottle(identity, true);
      return res.status(401).json({ error: "Invalid email or password." });
    }
    const domainThrottle = await loginThrottle(domainIdentities[selected.kind]);
    if (!domainThrottle.allowed) {
      loginDecision('login', 'rate_limited', { kind: selected.kind, reason: 'account_domain_lockout', account_id: accountIdentity.slice(0, 12) });
      res.set('Retry-After', String(domainThrottle.retryAfter));
      return res.status(429).json({ error: 'Too many attempts. Please try again later.', retryAfter: domainThrottle.retryAfter });
    }
    await loginThrottle({ ip: requestIdentity, account: accountIdentity, combination: combinationIdentity }, false);
    await loginThrottle(domainIdentities[selected.kind], false);
    const { user, kind, passwordCheck } = selected;
    if (user.role === 'qa_tester' && (user.qa_active === false || user.qa_active === 0 || (user.qa_expires_at && Date.parse(user.qa_expires_at) <= Date.now()))) {
      await recordQaTesterAudit({ targetId: user.id, action: 'QA_TESTER_LOGIN_FAILED', details: { reason: user.qa_active === false || user.qa_active === 0 ? 'account_disabled' : 'account_expired' } });
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    const age = config.get('authentication.passwordExpiryDays');
    const passwordChanged = await stateTransaction(stateKey('passwordAge', user.id), async value => ({ value, expires: 32503680000000, result: value }));
    const administratorRequestedReset = await readState(stateKey('admin-password-reset', `${kind}:${user.id}`));
    if (user.role !== 'qa_tester' && (administratorRequestedReset || (age && Date.now() - (passwordChanged || Date.parse(user.created_at || '1970-01-01')) > age * 86400000))) {
      loginDecision('login', 'password_reset_required', { kind, account_id: accountIdentity.slice(0, 12) });
      const token = crypto.randomBytes(32).toString('hex');
      await putState(stateKey('passwordReset', token), { id: user.id, kind, proof: passwordResetProof(user, kind, secret), proofKey }, 600000);
      setPasswordResetCookie(res, token);
      return res.json({ passwordExpired: true });
    }
    if (passwordCheck.needsRehash) {
      try { await replacePassword(user.id, kind, password, { touchUpdatedAt: false, expectedAccount: user, enforcePolicy: false }); }
      catch (error) { console.warn(JSON.stringify({ event: 'password_hash_upgrade_failed', account_kind: kind, error: error?.name || 'Error' })); }
    }
    if (config.get('authentication.authenticatorMfaEnabled') !== false && (user.mfa_enabled === true || user.mfa_enabled === 1)) {
      if (!authenticatorEnrolled(user)) {
        const mfaEnrollmentChallengeId = await createMfaEnrollmentChallenge(user, kind, remember, proofKey);
        loginDecision('login', 'mfa_enrollment_required', { kind, account_id: accountIdentity.slice(0, 12) });
        return res.json({ mfaEnrollmentRequired: true, mfaEnrollmentChallengeId });
      }
      const sessionId = crypto.randomUUID();
      const trustedBrowser = await rotateTrustedMfaBrowser(req, user, kind, sessionId);
      if (trustedBrowser) {
        await setSessionCookie(res, makeToken(user, kind, remember, sessionId, true, proofKey), remember, true);
        res.append('Set-Cookie', trustedBrowserCookie(trustedBrowser.token, undefined, trustedBrowser.expiresAt));
        loginDecision('login', 'trusted_browser', { kind, account_id: accountIdentity.slice(0, 12) });
        if (user.role === 'qa_tester') await recordQaTesterAudit({ targetId: user.id, action: 'QA_TESTER_LOGIN_SUCCEEDED', details: { method: 'trusted_authenticator' } });
        return res.json({ user: safeUser(user), admin: kind === 'cms' });
      }
      loginDecision('login', 'mfa_challenge', { kind, account_id: accountIdentity.slice(0, 12) });
      const challengeId = crypto.randomBytes(32).toString('hex');
      await putState(stateKey('mfa-login', challengeId), { id: user.id, kind, updatedAt: sessionUpdatedAt(user), remember, proofKey, attempts: 0, expiresAt: Date.now() + 5 * 60 * 1000 }, 5 * 60 * 1000);
      return res.json({ mfaRequired: true, mfaChallengeId: challengeId });
    }
    const verified = await stateTransaction(stateKey('verified', user.id), async value => ({ value, expires: 3250368000000000, result: value }));
    const emailCodeRequired = user.role !== 'qa_tester' && (config.get('authentication.mfaEnabled') || (config.get('authentication.requireEmailVerification') && !verified));
    if (emailCodeRequired) {
      try {
        const challengeId = await issueCode(user.email, 'login', { id: user.id, kind, updatedAt: sessionUpdatedAt(user), remember, proofKey });
        const challenge = await readState(stateKey('challenge', challengeId));
        loginDecision('login', 'email_challenge', { kind, account_id: accountIdentity.slice(0, 12) });
        return res.json({ challengeId, verificationRequired: true, nextResendAt: challenge?.nextResendAt, retryAfter: Math.max(1, Math.ceil(((challenge?.nextResendAt || Date.now() + 30000) - Date.now()) / 1000)) });
      } catch (error) {
        console.error('Sign-in verification email failed:', error.message);
        return res.status(503).json({ error: 'We could not send the sign-in code. Please check the email service configuration and try again.' });
      }
    }
    await setSessionCookie(res, makeToken(user, kind, remember, undefined, false, proofKey), remember, true);
    loginDecision('login', 'success', { kind, account_id: accountIdentity.slice(0, 12) });
    if (user.role === 'qa_tester') await recordQaTesterAudit({ targetId: user.id, action: 'QA_TESTER_LOGIN_SUCCEEDED', details: { method: 'password' } });
    res.json({ user: safeUser(user), admin: kind === 'cms' });
  } catch (error) {
    if (req.authDiagnostic) req.authDiagnostic.authentication = 'service_unavailable';
    logApiFailure(req, 'authentication_lookup', error, 503);
    res.status(503).json({ error: "The sign-in service is temporarily unavailable." });
  }
};

app.post("/api/auth/login", loginUser);

app.post('/api/auth/mfa/enroll/setup', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, private');
  try {
    const challengeId = String(req.body?.challengeId || '');
    if (!/^[a-f0-9]{64}$/i.test(challengeId)) return res.status(401).json({ error: 'This enrollment request expired. Sign in again.' });
    const challenge = await readState(stateKey('mfa-enrollment-login', challengeId));
    if (!challenge || challenge.expiresAt <= Date.now() || !verifyBrowserProof(req, challenge.proofKey)) return res.status(401).json({ error: 'This enrollment request expired. Sign in again.' });
    const kind = challenge.kind === 'cms' ? 'cms' : 'portal';
    const user = kind === 'cms' ? await getCmsUserById(challenge.id) : await getPortalUserById(challenge.id);
    const eligible = kind === 'cms'
      ? ['staff', 'it_support', 'content_manager', 'admin', 'super_admin', 'qa_tester'].includes(user?.role)
      : user?.role === 'resident';
    if (!user || !eligible || user.role === 'qa_tester' && (user.qa_active === false || user.qa_active === 0 || user.qa_expires_at && Date.parse(user.qa_expires_at) <= Date.now()) || ![true, 1].includes(user.mfa_enabled)
      || authenticatorEnrolled(user) || sessionUpdatedAt(user) !== challenge.updatedAt
      || config.get('authentication.authenticatorMfaEnabled') === false) {
      return res.status(401).json({ error: 'Authenticator enrollment is no longer required for this account.' });
    }
    const throttle = await actionThrottle('mfa-login-enrollment', `${kind}:${user.id}`, 5, 15 * 60 * 1000);
    if (!throttle.allowed) { res.set('Retry-After', String(throttle.retryAfter)); return res.status(429).json({ error: 'Too many setup attempts. Try again later.', retryAfter: throttle.retryAfter }); }
    const secretValue = generateTotpSecret();
    const enrollmentId = crypto.randomBytes(32).toString('hex');
    await putState(stateKey('mfa-login-enrollment', enrollmentId), {
      userId: user.id, kind, challengeId, updatedAt: challenge.updatedAt,
      secret: encryptMfaSecret(secretValue), attempts: 0, expiresAt: Date.now() + 10 * 60 * 1000,
    }, 10 * 60 * 1000);
    const issuer = config.get('general.name') || 'Municipality of Getafe';
    const uri = `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(user.email)}?secret=${secretValue}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
    return res.json({ enrollmentId, secret: secretValue, qrCode: await QRCode.toDataURL(uri, { errorCorrectionLevel: 'M', margin: 1, width: 240 }), expiresIn: 600 });
  } catch { return res.status(503).json({ error: 'Authenticator setup is temporarily unavailable.' }); }
});

app.post('/api/auth/mfa/enroll/activate', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, private');
  try {
    const challengeId = String(req.body?.challengeId || '');
    const enrollmentId = String(req.body?.enrollmentId || '');
    const code = String(req.body?.code || '');
    if (!/^[a-f0-9]{64}$/i.test(challengeId) || !/^[a-f0-9]{64}$/i.test(enrollmentId) || !/^\d{6}$/.test(code)) {
      return res.status(422).json({ error: 'Enter the six-digit code from your authenticator app.' });
    }
    const challengeKey = stateKey('mfa-enrollment-login', challengeId);
    const challenge = await readState(challengeKey);
    if (!challenge || challenge.expiresAt <= Date.now() || !verifyBrowserProof(req, challenge.proofKey)) return res.status(401).json({ error: 'This enrollment request expired. Sign in again.' });
    const kind = challenge.kind === 'cms' ? 'cms' : 'portal';
    const user = kind === 'cms' ? await getCmsUserById(challenge.id) : await getPortalUserById(challenge.id);
    const eligible = kind === 'cms'
      ? ['staff', 'it_support', 'content_manager', 'admin', 'super_admin', 'qa_tester'].includes(user?.role)
      : user?.role === 'resident';
    if (!user || !eligible || ![true, 1].includes(user.mfa_enabled) || sessionUpdatedAt(user) !== challenge.updatedAt
      || config.get('authentication.authenticatorMfaEnabled') === false) return res.status(401).json({ error: 'This enrollment request expired. Sign in again.' });
    const enrollmentKey = stateKey('mfa-login-enrollment', enrollmentId);
    const enrollmentResult = await stateTransaction(enrollmentKey, async current => {
      if (!current || current.userId !== user.id || current.kind !== kind || current.challengeId !== challengeId || current.updatedAt !== challenge.updatedAt) {
        return { value: null, result: { enrollment: null, attempts: 5 } };
      }
      if (verifyTotp(decryptMfaSecret(current.secret), code)) return { value: null, result: { enrollment: current, attempts: 0 } };
      current.attempts = (current.attempts || 0) + 1;
      return { value: current.attempts >= 5 ? null : current, expires: current.expiresAt, result: { enrollment: null, attempts: current.attempts } };
    });
    const enrollment = enrollmentResult.enrollment;
    if (!enrollment) return res.status(401).json({ error: enrollmentResult.attempts >= 5 ? 'This setup expired. Sign in again to restart.' : 'The authenticator code is invalid. Check your device clock and try again.' });
    const recoveryCodes = generateRecoveryCodes();
    const verifiedAt = new Date().toISOString();
    if (kind === 'cms') {
      await saveCmsMfa(user.id, {
        enabled: true, secret: enrollment.secret, recoveryCodes: recoveryCodes.map(hashRecoveryCode), verifiedAt,
        expectedUpdatedAt: user.updated_at, expectedEnabled: Boolean(user.mfa_enabled),
      });
    } else {
      await savePortalUserMfa(user.id, { enabled: true, secret: enrollment.secret, recoveryCodes: recoveryCodes.map(hashRecoveryCode), verifiedAt });
    }
    await consumeState(challengeKey);
    const updated = kind === 'cms' ? await getCmsUserById(user.id) : await getPortalUserById(user.id);
    if (!updated) return res.status(503).json({ error: 'Sign-in could not be completed. Try again.' });
    const sessionId = crypto.randomUUID();
    await setSessionCookie(res, makeToken(updated, kind, challenge.remember, sessionId, true, challenge.proofKey), challenge.remember, true);
    if (updated.role === 'qa_tester') await recordQaTesterAudit({ targetId: updated.id, action: 'QA_TESTER_LOGIN_SUCCEEDED', details: { method: 'authenticator_enrollment' } });
    return res.json({ user: safeUser(updated), admin: kind === 'cms', recoveryCodes });
  } catch { return res.status(503).json({ error: 'Authenticator enrollment could not be completed.' }); }
});

app.post('/api/auth/mfa/verify', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, private');
  const restart = error => res.status(401).json({ error, code: 'mfa_restart_required' });
  try {
    const challengeId = String(req.body.challengeId || '');
    const code = String(req.body.code || '');
    if (!/^[a-f0-9]{64}$/i.test(challengeId)) return restart('This MFA challenge has expired. Sign in again.');
    const key = stateKey('mfa-login', challengeId);
    const challenge = await readState(key);
    if (!challenge) return restart('This MFA challenge has expired. Sign in again.');
    if (!verifyBrowserProof(req, challenge.proofKey)) return restart('This MFA challenge must continue in the browser where sign-in started.');
    const kind = challenge.kind === 'cms' ? 'cms' : 'portal';
    const user = kind === 'cms' ? await getCmsUserById(challenge.id) : await getPortalUserById(challenge.id);
    if (config.get('authentication.authenticatorMfaEnabled') === false || !user || kind === 'cms' && user.role === 'qa_tester' && (user.qa_active === false || user.qa_active === 0 || user.qa_expires_at && Date.parse(user.qa_expires_at) <= Date.now()) || (kind === 'portal' ? user.role !== 'resident' : !['staff','it_support','content_manager','admin','super_admin','qa_tester'].includes(user.role)) || (challenge.updatedAt && challenge.updatedAt !== sessionUpdatedAt(user)) || !(user.mfa_enabled === true || user.mfa_enabled === 1) || !user.mfa_secret_encrypted) return restart('MFA is unavailable for this account.');
    const secretValue = decryptMfaSecret(user.mfa_secret_encrypted);
    let completedChallenge = null;
    let recoveryValid = false;
    if (verifyTotp(secretValue, code)) {
      // Verify and consume TOTP challenge state in one serialized transition.
      // Two concurrent submissions can no longer both mint a session.
      const result = await stateTransaction(key, async current => {
        if (!current || current.id !== user.id) return { value: null, result: { challenge: null, attempts: 5 } };
        if (verifyTotp(secretValue, code)) return { value: null, result: { challenge: current, attempts: 0 } };
        current.attempts = (current.attempts || 0) + 1;
        return { value: current.attempts >= 5 ? null : current, expires: current.expiresAt || Date.now() + 5 * 60 * 1000, result: { challenge: null, attempts: current.attempts } };
      });
      completedChallenge = result.challenge;
      if (!completedChallenge) {
        if (result.attempts >= 5) return restart('This MFA challenge has expired. Sign in again.');
        if (user.role === 'qa_tester') await recordQaTesterAudit({ targetId: user.id, action: 'QA_TESTER_LOGIN_FAILED', details: { reason: 'invalid_authenticator_code' } });
        return res.status(401).json({ error: 'Invalid authenticator or recovery code.' });
      }
    } else {
      recoveryValid = await (kind === 'cms' ? consumeCmsRecoveryCode : consumePortalRecoveryCode)(user.id, code, recoveryCodeMatches);
      if (recoveryValid) {
        const consumed = await consumeState(key);
        completedChallenge = consumed?.id === user.id ? consumed : null;
      }
    }
    if (!completedChallenge && !recoveryValid) {
      const attempts = await stateTransaction(key, async current => {
        if (!current) return { value: null, result: 5 };
        current.attempts = (current.attempts || 0) + 1;
        return { value: current.attempts >= 5 ? null : current, expires: current.expiresAt || Date.now() + 5 * 60 * 1000, result: current.attempts };
      });
      if (attempts >= 5) return restart('Too many attempts. Sign in again.');
      if (user.role === 'qa_tester') await recordQaTesterAudit({ targetId: user.id, action: 'QA_TESTER_LOGIN_FAILED', details: { reason: 'invalid_authenticator_code' } });
      return res.status(401).json({ error: 'Invalid authenticator or recovery code.' });
    }
    if (!completedChallenge) return restart('This MFA challenge has expired. Sign in again.');
    const sessionUser = recoveryValid ? await (kind === 'cms' ? getCmsUserById : getPortalUserById)(user.id) : user;
    if (!sessionUser) return res.status(503).json({ error: 'MFA verification is temporarily unavailable.' });
    const sessionId = crypto.randomUUID();
    let browserOffer = null;
    if (!recoveryValid && req.body.offerTrustedBrowser === true) {
      try {
        const browser = { user: sessionUser, kind, userAgent: req.get('User-Agent') };
        if (!await trustedMfaBrowser.isPromptSuppressed({ ...browser, token: browserTrustToken(req) })) {
          browserOffer = await trustedMfaBrowser.offer({ ...browser, sessionId });
        }
      } catch (error) {
        console.warn('Trusted browser offer unavailable:', error.code || error.name || 'Error');
      }
    }
    await setSessionCookie(res, makeToken(sessionUser, kind, completedChallenge.remember, sessionId, true, completedChallenge.proofKey), completedChallenge.remember, true);
    if (sessionUser.role === 'qa_tester') await recordQaTesterAudit({ targetId: sessionUser.id, action: 'QA_TESTER_LOGIN_SUCCEEDED', details: { method: recoveryValid ? 'mfa_recovery_code' : 'authenticator' } });
    res.json({ user: safeUser(sessionUser), admin: kind === 'cms', recoveryCodeUsed: recoveryValid, browserOffer });
  } catch (error) {
    console.error('MFA verification failed:', error.code || error.name || 'Error');
    res.status(503).json({ error: 'MFA verification is temporarily unavailable.' });
  }
});

app.post('/api/auth/mfa/browser', async (req, res) => {
  const { offerId, remember, suppressPrompt = false } = req.body;
  if (typeof remember !== 'boolean' || typeof suppressPrompt !== 'boolean' || typeof offerId !== 'string') {
    return res.status(422).json({ error: 'Choose whether to remember this browser.' });
  }
  try {
    const result = await trustedMfaBrowser.choose({
      user: req.apiAccount, session: req.apiSession, userAgent: req.get('User-Agent'),
      offerId, remember, suppressPrompt, previousToken: browserTrustToken(req),
    });
    if (!result) return res.status(409).json({ error: 'This browser trust prompt has expired.' });
    if (remember) {
      const persistent = persistentMfaSession(req.apiSession);
      if (!await persistSession(req.apiSession, persistent.exp)) {
        return res.status(409).json({ error: 'This session could not be extended.' });
      }
      await putState(stateKey('revoked-token', req.apiSession.signature), true, Math.max(1, req.apiSession.exp - Date.now()));
      writeSessionCookie(res, signSessionToken(persistent, secret), Math.max(1, Math.ceil((persistent.exp - Date.now()) / 1000)));
    }
    if (result.token) res.append('Set-Cookie', trustedBrowserCookie(result.token));
    return res.json({ remembered: remember, promptSuppressed: suppressPrompt });
  } catch (error) {
    console.warn('Trusted browser choice unavailable:', error.code || error.name || 'Error');
    return res.status(503).json({ error: 'This browser could not be remembered.' });
  }
});

// OAuth initiation, token exchange, and Admin → Settings all use the same
// resolved configuration snapshot. Bootstrap environment values are fallback
// inputs only; they must not silently replace a saved admin credential here.
const googleCredentialsFor = () => ({
  clientId: config.get('google.clientId'),
  clientSecret: config.get('google.clientSecret'),
  redirectUri: config.get('google.redirectUri'),
});

// Every refused Google sign-in records its reason. Without this a refusal looks
// the same in the logs as a successful redirect.
const logGoogleRefusal = (req, reason, details = {}) => console.warn(JSON.stringify({ event: 'google_sign_in_refused', request_id: req.requestId || null, reason, ...details }));

app.get('/api/auth/google', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const intended = safeReturnPath(req.query.returnUrl);
  const unavailable = reason => { logGoogleRefusal(req, reason); res.redirect(loginDestination(intended, { google: 'unavailable' })); };
  const { clientId, clientSecret, redirectUri } = googleCredentialsFor();
  if (!clientId || !clientSecret) return unavailable('not_configured');
  const intent = req.query.intent === 'signup' ? 'signup' : 'signin';
  let proofKey = null;
  try { proofKey = normalizeProofPublicKey(JSON.parse(String(req.query.proofKey || ''))); } catch { /* invalid key is rejected below */ }
  if (!proofKey) return unavailable('invalid_browser_key');
  const proofTargetUrl = new URL(req.originalUrl || req.url, 'https://localhost');
  proofTargetUrl.searchParams.delete('proof');
  proofTargetUrl.searchParams.sort();
  // OAuth starts with a top-level browser navigation, so the proof must travel
  // in the query string. The proof itself is excluded from the signed target.
  if (!verifyBrowserProof(req, proofKey, `${proofTargetUrl.pathname}${proofTargetUrl.search}`, req.query.proof)) return unavailable('invalid_browser_proof');
  const state = crypto.randomBytes(24).toString('hex');
  const pkce = createPkcePair();
  const remember = intent === 'signup' ? true : req.query.remember === 'true';
  try {
    const redirect = getGoogleRedirectUri({
      configured: redirectUri,
      publicSiteUrl: config.get('general.url'),
      protocol: req.protocol,
      host: req.get('host'),
      production: process.env.NODE_ENV === 'production',
    });
    await putState(stateKey('google-oauth-state', state), { intent, codeVerifier: pkce.verifier, redirectUri: redirect, clientId, returnUrl: intended, remember, proofKey }, 10 * 60 * 1000);
    setGoogleOAuthStateCookie(res, `${state}.${intent}`, req.secure);
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirect, response_type: 'code', scope: 'openid email profile', state, prompt: 'select_account', code_challenge: pkce.challenge, code_challenge_method: 'S256' });
    res.redirect(url.toString());
  } catch (error) {
    clearGoogleOAuthStateCookie(res, req.secure);
    console.error('Google OAuth configuration invalid:', error.message);
    unavailable('start_failed');
  }
});
app.get('/api/auth/google/callback', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  let intended = null;
  let stage = 'state';
  try {
    const cookies = readCookies(req.headers.cookie);
    const [savedState, cookieIntent = 'signin'] = String(cookies.google_oauth_state || '').split('.');
    const expired = () => res.redirect(loginDestination(intended, { google: 'expired' }));
    if (typeof req.query.state !== 'string' || !/^[a-f0-9]{48}$/.test(req.query.state) || savedState !== req.query.state) return expired();
    clearGoogleOAuthStateCookie(res, req.secure);
    const oauthState = await consumeState(stateKey('google-oauth-state', String(req.query.state)));
    if (!oauthState || oauthState.intent !== cookieIntent) return expired();
    intended = safeReturnPath(oauthState.returnUrl);
    if (req.query.error) {
      const cancelled = req.query.error === 'access_denied';
      if (!cancelled) logGoogleRefusal(req, 'google_error', { google_error: String(req.query.error).replace(/[^a-z_]/gi, '').slice(0, 60) });
      return res.redirect(loginDestination(intended, { google: cancelled ? 'cancelled' : 'unavailable' }));
    }
    if (typeof req.query.code !== 'string' || !req.query.code) return expired();
    const intent = oauthState.intent;
    const { clientId, clientSecret, redirectUri } = googleCredentialsFor();
    if (!clientId || !clientSecret || (oauthState.clientId && oauthState.clientId !== clientId)) {
      logGoogleRefusal(req, 'configuration_changed');
      return res.redirect(loginDestination(intended, { google: 'unavailable' }));
    }
    const redirect = googleRedirectFromState({
      redirectUri: oauthState.redirectUri,
      configured: redirectUri,
      publicSiteUrl: config.get('general.url'),
      protocol: req.protocol,
      host: req.get('host'),
      production: process.env.NODE_ENV === 'production',
    });
    if (typeof oauthState.codeVerifier !== 'string' || oauthState.codeVerifier.length < 43) return expired();
    stage = 'token_exchange';
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code: req.query.code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirect, grant_type: 'authorization_code', code_verifier: oauthState.codeVerifier }), signal: AbortSignal.timeout(10_000) });
    const token = await tokenResponse.json();
    if (!tokenResponse.ok || !token.access_token) {
      if (token.error === 'invalid_grant') return res.redirect(loginDestination(intended, { google: 'expired' }));
      throw new Error('Token exchange failed');
    }
    stage = 'profile';
    const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${token.access_token}` }, signal: AbortSignal.timeout(10_000) });
    const profile = await profileResponse.json(); if (!profileResponse.ok) throw new Error('Profile lookup failed');
    if (profile.email_verified !== true || typeof profile.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)) return res.redirect(loginDestination(intended, { google: 'verification' }));
    stage = 'account';
    const cmsUser = await getCmsUserByEmail(profile.email);
    const existing = cmsUser || await getPortalUserByEmail(profile.email);
    const kind = cmsUser ? 'cms' : 'portal';
    const action = googleAccountAction({
      profile,
      existingAccount: Boolean(existing),
      registrationAllowed: publicRegistrationAllowed(config),
      captchaRequired: config.get('security.registrationCaptcha'),
    });
    const remember = oauthState.remember === true;
    if (action === 'verify_mailbox') {
      if (!mailboxSignInAllowed(kind, existing)) {
        // Trying again will not help a disabled account or an inactive tester,
        // so the sign-in page says so.
        if (existing.role === 'qa_tester') await recordQaTesterAudit({ targetId: existing.id, action: 'QA_TESTER_LOGIN_FAILED', details: { reason: existing.qa_active === false || existing.qa_active === 0 ? 'account_disabled' : 'account_expired' } });
        logGoogleRefusal(req, 'account_not_eligible', { account_kind: kind, role: existing.role });
        return res.redirect(loginDestination(intended, { google: 'account' }));
      }
      if (cmsUser && intent === 'signup') return res.redirect(loginDestination(intended, { google: 'existing' }));
      const throttle = await actionThrottle('google-login-email', `${kind}:${existing.id}`, 3, 15 * 60 * 1000);
      if (!throttle.allowed) return res.redirect(loginDestination(intended, { google: 'verification_limited' }));
      const challengeId = await issueCode(existing.email, 'login', { id: existing.id, kind, updatedAt: sessionUpdatedAt(existing), remember, googleMailbox: existing.email, proofKey: oauthState.proofKey });
      return res.redirect(`${loginDestination(intended)}#email-verification=${encodeURIComponent(challengeId)}`);
    }
    if (action !== 'create') return res.redirect(loginDestination(intended, { google: action }));
    const user = await createPortalUser(profile.name || profile.email, profile.email, crypto.randomBytes(32).toString('hex'), { generatedPassword: true });
    await rememberGoogleProfile(user, profile);
    if (config.get('authentication.mfaEnabled')) {
      const challengeId = await issueCode(user.email, 'login', { id: user.id, kind, updatedAt: sessionUpdatedAt(user), remember, googleMailbox: user.email, proofKey: oauthState.proofKey });
      return res.redirect(`${loginDestination(intended)}#email-verification=${encodeURIComponent(challengeId)}`);
    }
    const onboarding = await googleOnboarding(user);
    await setSessionCookie(res, makeToken(user, kind, remember, undefined, false, oauthState.proofKey), remember);
    res.redirect(resolvePostAuthDestination({ ...user, ...onboarding }, intended));
  } catch (error) { console.error('Google OAuth callback failed:', stage, error.code || error.name); res.redirect(loginDestination(intended, { google: stage === 'token_exchange' || stage === 'profile' ? 'provider' : 'unavailable' })); }
});

// Google returns to this browser-facing callback. The exchange remains
// centralized in the API handler above so state, PKCE, cookies, and errors
// are handled in one place.
app.get(['/auth/callback', '/auth/callback/'], (req, res) => {
  const query = String(req.originalUrl || req.url || '').split('?')[1];
  res.redirect(302, `/api/auth/google/callback${query ? `?${query}` : ''}`);
});

app.get("/api/auth/me", createSessionEndpoint({ authenticated, readCookies, SESSION_COOKIE, config, clearSessionCookie, tokenIsRevoked, getCmsUserById, getPortalUserById, sessionUpdatedAt, effectiveAccessFor, googleOnboarding, logApiFailure }));

app.post('/api/auth/renew', (req, res) => {
  const session = req.apiSession;
  if (!session || session.exp <= Date.now() || (session.idleExpiresAt != null && session.idleExpiresAt <= Date.now())) return res.status(401).json({ error: 'Your session has expired. Sign in again.' });
  if (session.idleExpiresAt) res.setHeader('X-Session-Expires-At', String(session.idleExpiresAt));
  res.setHeader('X-Session-Absolute-Expires-At', String(session.exp));
  res.setHeader('Cache-Control', 'no-store, private');
  res.json({ expiresAt: session.idleExpiresAt ?? null, absoluteExpiresAt: session.exp, idleTimeoutEnabled: config.get('authentication.sessionIdleEnabled') !== false, idleMinutes: config.get('authentication.sessionIdleMinutes'), warningMinutes: config.get('authentication.sessionWarningMinutes') });
});

app.patch('/api/account/password', admin, async (req, res) => {
  try {
    const currentPassword = typeof req.body.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body.newPassword === 'string' ? req.body.newPassword : '';
    if (!currentPassword || !newPassword) return res.status(422).json({ error: 'Enter your current password and a new password.' });
    if (currentPassword.length > 1024) return res.status(422).json({ error: 'Current password is invalid.' });
    const throttle = await actionThrottle('cms-password-change', `${req.admin.id}:${resolveClient(req).value}`, 5, 15 * 60 * 1000);
    if (!throttle.allowed) {
      res.setHeader('Retry-After', String(throttle.retryAfter));
      return res.status(429).json({ error: 'Too many attempts. Please try again later.', retryAfter: throttle.retryAfter });
    }

    const account = await getCmsUserById(req.admin.id);
    const passwordCheck = await verifyPassword(currentPassword, account?.password, await DUMMY_LOGIN_PASSWORD_HASH);
    if (!account || !passwordCheck.valid) return res.status(401).json({ error: 'Current password is incorrect.' });
    if (newPassword === currentPassword) return res.status(422).json({ error: 'Your new password must be different from your current password.' });

    const session = authenticated(req);
    if (!session) return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
    if (!await replacePassword(account.id, 'cms', newPassword, { expectedAccount: account })) {
      return res.status(409).json({ error: 'Your credentials changed. Sign in again before changing your password.' });
    }
    const updatedAccount = await getCmsUserById(account.id);
    if (!updatedAccount) return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
    // replacePassword updates updated_at, so rotate the current cookie after a
    // successful change. Other sessions carrying the previous timestamp stop
    // authenticating while this session stays active.
    const remember = session.remember === true && session.persistence !== 'mfa-24h';
    await setSessionCookie(res, makeToken(updatedAccount, 'cms', remember, undefined, false, session.proofKey), remember);
    res.append('Set-Cookie', trustedBrowserCookie(''));
    res.json({ ok: true });
  } catch (error) {
    console.error(JSON.stringify({ event: 'cms_password_change_failed', error: error?.name || 'Error' }));
    res.status(error.status || 503).json({ error: error.status ? error.message : 'Unable to change your password. Please try again.' });
  }
});

app.post('/api/account/avatar', admin, express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '5mb' }), async (req, res) => {
  const contentType = String(req.headers['content-type'] || '').split(';')[0].trim();
  const bytes = req.body;
  const extensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  if (!extensions[contentType] || !Buffer.isBuffer(bytes) || !bytes.length || !imageSignatureMatches(bytes, contentType)) {
    return res.status(422).json({ error: 'Choose a valid JPG, PNG, or WebP image.' });
  }
  try {
    const account = await getCmsUserById(req.admin.id);
    if (!account) return res.status(401).json({ error: 'Administrator account unavailable.' });
    const previousPath = account.avatar_storage_path || null;
    const storagePath = `admin-avatars/${account.id}/${crypto.randomUUID()}.${extensions[contentType]}`;
    await writePrivateFile(storagePath, bytes, contentType);
    try {
      await saveCmsAvatar(account.id, storagePath);
    } catch (error) {
      await deletePrivateFile(storagePath).catch(() => {});
      throw error;
    }
    if (previousPath && previousPath !== storagePath) await deletePrivateFile(previousPath).catch(error => console.warn('Previous admin avatar cleanup failed:', error.message));
    adminAvatarFailures.delete(account.id);
    res.status(201).json({ ok: true, avatar_url: `/api/account/avatar?v=${crypto.randomUUID()}` });
  } catch (error) {
    console.error('Admin avatar upload failed:', error?.message || error);
    res.status(503).json({ error: 'The profile image could not be uploaded right now.' });
  }
});

app.get('/api/account/avatar', admin, async (req, res) => {
  try {
    const account = await getCmsUserById(req.admin.id);
    if (!account?.avatar_storage_path) {
      res.set('Cache-Control', 'no-store, private');
      return res.sendStatus(404);
    }
    const blockedUntil = adminAvatarFailures.get(account.id) || 0;
    if (blockedUntil > Date.now()) {
      const retryAfter = Math.max(1, Math.ceil((blockedUntil - Date.now()) / 1000));
      res.set({ 'Retry-After': String(retryAfter), 'Cache-Control': 'no-store, private' });
      return res.status(503).json({ error: 'Profile image storage is temporarily unavailable.', retryAfter });
    }
    const bytes = await readPrivateFile(account.avatar_storage_path);
    const contentType = account.avatar_storage_path.endsWith('.png') ? 'image/png' : account.avatar_storage_path.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
    adminAvatarFailures.delete(account.id);
    // This URL carries the account's updated_at version, so private browser
    // caching avoids re-downloading a large avatar on every admin route while
    // an avatar change naturally produces a new URL.
    res.set({ 'Cache-Control': 'private, max-age=300', 'Content-Type': contentType }).send(bytes);
  } catch (error) {
    if (isStorageNotFoundError(error)) {
      await saveCmsAvatar(req.admin.id, null).catch(() => {});
      res.set('Cache-Control', 'no-store, private');
      return res.sendStatus(404);
    }
    adminAvatarFailures.set(req.admin.id, Date.now() + 30_000);
    res.set({ 'Retry-After': '30', 'Cache-Control': 'no-store, private' });
    console.error('Administrator avatar retrieval failed:', error?.name || 'StorageError');
    res.status(503).json({ error: 'Profile image storage is temporarily unavailable.', retryAfter: 30 });
  }
});

const cmsMfaAccount = async (req,res) => {
  const account=await getCmsUserById(req.admin.id);
  if (!account || !['staff','it_support','content_manager','admin','super_admin'].includes(account.role)) {res.status(401).json({error:'Authentication required.'});return null;}
  const throttle=await actionThrottle('cms-mfa',account.id,10,15*60*1000);
  if(!throttle.allowed){res.set('Retry-After',String(throttle.retryAfter));res.status(429).json({error:'Too many attempts. Try again later.'});return null;}
  return account;
};
app.get('/api/account/mfa',admin,async(req,res)=>{
  res.set('Cache-Control','no-store, private');
  try {const account=await getCmsUserById(req.admin.id);res.json({enabled:Boolean(account.mfa_enabled),verifiedAt:account.mfa_verified_at||null});}
  catch {res.status(503).json({error:'Security settings are unavailable.'});}
});
app.post('/api/account/mfa/setup',admin,async(req,res)=>{
  res.set('Cache-Control','no-store, private');
  try {
    const account=await cmsMfaAccount(req,res);if(!account)return;
    if(account.mfa_enabled)return res.status(409).json({error:'Authenticator verification is already enabled.'});
    if(!(await verifyPassword(String(req.body.password||''),account.password,await DUMMY_LOGIN_PASSWORD_HASH)).valid)return res.status(401).json({error:'Current password is incorrect.'});
    const secret=generateTotpSecret(),enrollmentId=crypto.randomBytes(32).toString('hex');
    await putState(stateKey('cms-mfa-enrollment',enrollmentId),{userId:account.id,updatedAt:sessionUpdatedAt(account),secret:encryptMfaSecret(secret),attempts:0,expiresAt:Date.now()+600000},600000);
    const issuer=config.get('general.name')||'Municipality of Getafe';
    const uri=`otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account.email)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
    res.json({enrollmentId,qrCode:await QRCode.toDataURL(uri,{width:240,margin:1}),expiresIn:600});
  } catch {res.status(503).json({error:'Authenticator setup is unavailable.'});}
});
app.post('/api/account/mfa/activate',admin,async(req,res)=>{
  res.set('Cache-Control','no-store, private');
  try {
    const account=await cmsMfaAccount(req,res);if(!account)return;
    if(account.mfa_enabled)return res.status(409).json({error:'Authenticator verification is already enabled.'});
    const key=stateKey('cms-mfa-enrollment',String(req.body.enrollmentId||''));
    const result=await stateTransaction(key,async current=>{
      if(!current||current.userId!==account.id||current.updatedAt!==sessionUpdatedAt(account))return{value:null,result:null};
      if(verifyTotp(decryptMfaSecret(current.secret),req.body.code))return{value:null,result:current};
      current.attempts++;return{value:current.attempts>=5?null:current,expires:current.expiresAt,result:null};
    });
    if(!result)return res.status(401).json({error:'Invalid or expired code. Start setup again after five attempts.'});
    const recoveryCodes=generateRecoveryCodes();
    await saveCmsMfa(account.id,{enabled:true,secret:result.secret,recoveryCodes:recoveryCodes.map(code=>hashRecoveryCode(code)),verifiedAt:new Date().toISOString(),expectedUpdatedAt:account.updated_at});
    const updated=await getCmsUserById(account.id),session=authenticated(req);
    await setSessionCookie(res,makeToken(updated,'cms',session?.remember===true,undefined,false,session?.proofKey),session?.remember===true);
    res.json({enabled:true,recoveryCodes});
  }catch{res.status(503).json({error:'Authenticator verification could not be enabled.'});}
});
app.post('/api/account/mfa/disable',admin,async(req,res)=>{
  res.set('Cache-Control','no-store, private');
  try {
    const account=await cmsMfaAccount(req,res);if(!account)return;
    if(!account.mfa_enabled)return res.status(409).json({error:'Authenticator verification is already disabled.'});
    if(!(await verifyPassword(String(req.body.password||''),account.password,await DUMMY_LOGIN_PASSWORD_HASH)).valid)return res.status(401).json({error:'Current password is incorrect.'});
    const code=String(req.body.code||'');
    if(!verifyTotp(decryptMfaSecret(account.mfa_secret_encrypted),code)&&!await consumeCmsRecoveryCode(account.id,code,recoveryCodeMatches))return res.status(401).json({error:'Invalid authenticator or recovery code.'});
    await saveCmsMfa(account.id,{enabled:false,secret:null,recoveryCodes:[],verifiedAt:null,expectedUpdatedAt:account.updated_at});
    const updated=await getCmsUserById(account.id),session=authenticated(req);
    await setSessionCookie(res,makeToken(updated,'cms',session?.remember===true,undefined,false,session?.proofKey),session?.remember===true);
    res.json({enabled:false});
  }catch{res.status(503).json({error:'Authenticator verification could not be disabled.'});}
});

app.get('/api/auth/mfa/status', resident, (req, res) => {
  res.setHeader('Cache-Control', 'no-store, private');
  res.json({ enabled: req.resident.mfa_enabled === true || req.resident.mfa_enabled === 1, verifiedAt: req.resident.mfa_verified_at || null });
});

app.post('/api/auth/change-password', resident, async (req, res) => {
  try {
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!currentPassword || !password) return res.status(422).json({ error: 'Enter your current password and a new password.' });
    if (currentPassword.length > 1024) return res.status(422).json({ error: 'Current password is invalid.' });
    const throttle = await actionThrottle('portal-password-change', `${req.resident.id}:${resolveClient(req).value}`, 5, 15 * 60 * 1000);
    if (!throttle.allowed) { res.set('Retry-After', String(throttle.retryAfter)); return res.status(429).json({ error: 'Too many attempts. Please try again later.', retryAfter: throttle.retryAfter }); }
    if (!(await verifyPassword(currentPassword, req.resident.password, await DUMMY_LOGIN_PASSWORD_HASH)).valid) return res.status(401).json({ error: 'Current password is incorrect.' });
    if (password === currentPassword) return res.status(422).json({ error: 'Choose a different password.' });
    const session = authenticated(req);
    if (!session) return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
    if (!await replacePassword(req.resident.id, 'portal', password, { expectedAccount: req.resident })) {
      return res.status(409).json({ error: 'Your credentials changed. Sign in again before changing your password.' });
    }
    const updated = await getPortalUserById(req.resident.id);
    if (!updated) return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
    const remember = session.remember === true && session.persistence !== 'mfa-24h';
    await setSessionCookie(res, makeToken(updated, 'portal', remember, undefined, false, session.proofKey), remember);
    res.append('Set-Cookie', trustedBrowserCookie(''));
    res.json({ ok: true });
  } catch (error) { console.error(JSON.stringify({ event: 'password_change_failed', error: error?.name || 'Error' })); res.status(error.status || 503).json({ error: error.status ? error.message : 'Password could not be changed.' }); }
});

app.post('/api/auth/mfa/setup', resident, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, private');
  try {
    if (req.resident.mfa_enabled === true || req.resident.mfa_enabled === 1) return res.status(409).json({ error: 'MFA is already enabled.' });
    const throttle = await actionThrottle('mfa-setup', req.resident.id, 5, 15 * 60 * 1000);
    if (!throttle.allowed) { res.set('Retry-After', String(throttle.retryAfter)); return res.status(429).json({ error: 'Too many setup attempts. Please try again later.', retryAfter: throttle.retryAfter }); }
    const secretValue = generateTotpSecret();
    const enrollmentId = crypto.randomBytes(32).toString('hex');
    await putState(stateKey('mfa-enrollment', enrollmentId), { userId: req.resident.id, secret: encryptMfaSecret(secretValue), attempts: 0, expiresAt: Date.now() + 10 * 60 * 1000 }, 10 * 60 * 1000);
    const issuer = config.get('general.name') || 'Municipality of Getafe';
    const uri = `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(req.resident.email)}?secret=${secretValue}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
    const qrCode = await QRCode.toDataURL(uri, { errorCorrectionLevel: 'M', margin: 1, width: 240 });
    res.json({ enrollmentId, qrCode, expiresIn: 600 });
  } catch (error) { console.error('MFA setup failed:', error.message); res.status(503).json({ error: 'MFA setup is temporarily unavailable.' }); }
});

app.post('/api/auth/mfa/activate', resident, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, private');
  try {
    const key = stateKey('mfa-enrollment', String(req.body.enrollmentId || ''));
    const result = await stateTransaction(key, async current => {
      if (!current || current.userId !== req.resident.id) return { value: null, result: { enrollment: null, attempts: 5 } };
      if (verifyTotp(decryptMfaSecret(current.secret), req.body.code)) return { value: null, result: { enrollment: current, attempts: 0 } };
      current.attempts = (current.attempts || 0) + 1;
      return { value: current.attempts >= 5 ? null : current, expires: current.expiresAt || Date.now() + 10 * 60 * 1000, result: { enrollment: null, attempts: current.attempts } };
    });
    const enrollment = result.enrollment;
    if (!enrollment) return res.status(401).json({ error: result.attempts >= 5 ? 'This setup has expired or has too many invalid codes. Start again.' : 'The authenticator code is invalid. Check your device clock and try again.' });
    const recoveryCodes = generateRecoveryCodes();
    const verifiedAt = new Date().toISOString().replace('T', ' ').slice(0, 23);
    await savePortalUserMfa(req.resident.id, { enabled: true, secret: enrollment.secret, recoveryCodes: recoveryCodes.map(code => hashRecoveryCode(code)), verifiedAt });
    await consumeState(key);
    const updated = await getPortalUserById(req.resident.id);
    const currentSession = authenticated(req);
    await setSessionCookie(res, makeToken(updated, 'portal', currentSession?.remember === true, undefined, false, currentSession?.proofKey), currentSession?.remember === true);
    res.json({ enabled: true, recoveryCodes });
  } catch (error) { console.error('MFA activation failed:', error.message); res.status(503).json({ error: 'MFA could not be activated.' }); }
});

app.post('/api/auth/mfa/disable/request', resident, async (req, res) => {
  try {
    if (!(req.resident.mfa_enabled === true || req.resident.mfa_enabled === 1)) return res.status(409).json({ error: 'MFA is not enabled.' });
    const throttle = await actionThrottle('mfa-disable-email', req.resident.id, 3, 15 * 60 * 1000);
    if (!throttle.allowed) { res.set('Retry-After', String(throttle.retryAfter)); return res.status(429).json({ error: 'Too many requests. Please try again later.', retryAfter: throttle.retryAfter }); }
    const challengeId = await issueCode(req.resident.email, 'mfa-disable', { userId: req.resident.id });
    res.json({ challengeId, message: 'A confirmation code has been sent to your email address.' });
  } catch (error) { console.error('MFA disable code failed:', error.message); res.status(503).json({ error: 'We could not send the confirmation code.' }); }
});

app.post('/api/auth/mfa/disable/confirm', resident, async (req, res) => {
  try {
    const payload = await verifyCode(String(req.body.challengeId || ''), String(req.body.code || ''), 'mfa-disable');
    if (!payload || payload.userId !== req.resident.id) return res.status(401).json({ error: 'Invalid or expired confirmation code.' });
    await savePortalUserMfa(req.resident.id, { enabled: false, secret: null, recoveryCodes: [], verifiedAt: null });
    const updated = await getPortalUserById(req.resident.id);
    const currentSession = authenticated(req);
    await setSessionCookie(res, makeToken(updated, 'portal', currentSession?.remember === true, undefined, false, currentSession?.proofKey), currentSession?.remember === true);
    res.json({ enabled: false });
  } catch (error) { console.error('MFA disable failed:', error.message); res.status(503).json({ error: 'MFA could not be disabled.' }); }
});

app.post("/api/auth/logout", async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const cookieSession = authenticated(req);
  for (const session of [cookieSession].filter(Boolean)) {
    const remaining = Math.max(1, session.exp - Date.now());
    try {
      if (await tokenIsRevoked(session, { proofJti: req.sessionProof?.jti, requestId: req.requestId })) return res.status(401).json({ error: 'Authentication required.' });
      await trustedMfaBrowser.forget({ user: { id: session.id }, kind: session.kind, token: browserTrustToken(req), sessionId: session.sid });
      await putState(stateKey('revoked-token', session.signature), true, remaining);
      if (session.sid) {
        await putState(stateKey('revoked-session', session.sid), true, remaining);
        if (isRedisReady()) {
          await redis.del(redisKeys.session(session.sid));
          await redis.sRem(redisKeys.userSessions(session.kind, session.id), session.sid);
          await redis.hDel(redisKeys.userSessionKeys(session.kind, session.id), session.sid);
        }
      }
      console.info(JSON.stringify({ event: 'session_revoked', request_id: res.getHeader('X-Request-Id') || null, session_kind: session.kind, reason: 'explicit_logout' }));
    }
    catch (error) {
      console.error('Session revocation failed:', error.message);
      return res.status(503).json({ error: 'Sign out could not be completed.' });
    }
  }
  clearSessionCookie(res);
  res.append('Set-Cookie', trustedBrowserCookie(''));
  res.append('Set-Cookie', `google_oauth_state=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${req.secure ? '; Secure' : ''}`);
  console.info(JSON.stringify({ event: 'explicit_logout', request_id: res.getHeader('X-Request-Id') || null, session_kind: cookieSession?.kind || null }));
  res.status(200).json({ ok: true });
});

async function ownedSessionContext(req) {
  const session = req.apiSession || authenticated(req);
  if (!session || (!req.apiSession && await tokenIsRevoked(session, { proofJti: req.sessionProof?.jti, requestId: req.requestId }))) return null;
  if (!['cms', 'portal'].includes(session.kind)) return null;
  const user = session.kind === 'cms' ? await getCmsUserById(session.id) : await getPortalUserById(session.id);
  if (!user || session.role !== user.role || (session.kind === 'portal' && user.role !== 'resident') || (session.kind === 'cms' && !['admin', 'super_admin', 'staff', 'it_support', 'content_manager', 'qa_tester'].includes(user.role)) || (user.role === 'qa_tester' && (user.qa_active === false || user.qa_active === 0 || (user.qa_expires_at && Date.parse(user.qa_expires_at) <= Date.now()))) || (session.updatedAt && session.updatedAt !== sessionUpdatedAt(user))) return null;
  return { session, user };
}

app.get('/api/auth/sessions', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, private');
  try {
    const context = await ownedSessionContext(req);
    if (!context) return res.status(401).json({ error: 'Authentication required.' });
    const rememberedBrowsers = await trustedMfaBrowser.list({ user: context.user, kind: context.session.kind, token: browserTrustToken(req) });
    if (!isRedisReady()) return res.json({ sessions: context.session.sid ? [{ id: context.session.sid, current: true, createdAt: context.session.iat, lastActivityAt: null, expiresAt: context.session.exp }] : [] });
    const index = redisKeys.userSessions(context.session.kind, context.session.id);
    const ids = await redis.sMembers(index);
    const sessions = [];
    for (const id of ids) {
      const raw = await redis.get(redisKeys.session(id));
      if (!raw) {
        await redis.sRem(index, id);
        await redis.hDel(redisKeys.userSessionKeys(context.session.kind, context.session.id), id);
        continue;
      }
      const metadata = JSON.parse(raw);
      if (metadata.userId !== context.session.id || metadata.kind !== context.session.kind) continue;
      if (Number(metadata.expiresAt) <= Date.now()) {
        await redis.del(redisKeys.session(id));
        await redis.sRem(index, id);
        await redis.hDel(redisKeys.userSessionKeys(context.session.kind, context.session.id), id);
        continue;
      }
      if (metadata.updatedAt !== sessionUpdatedAt(context.user)) {
        await putState(stateKey('revoked-session', id), true, Math.max(1, metadata.expiresAt - Date.now()));
        await redis.del(redisKeys.session(id));
        await redis.sRem(index, id);
        await redis.hDel(redisKeys.userSessionKeys(context.session.kind, context.session.id), id);
        continue;
      }
      sessions.push({ id, current: id === context.session.sid, createdAt: metadata.createdAt, lastActivityAt: metadata.lastActivityAt, expiresAt: metadata.expiresAt });
    }
    res.json({ sessions, rememberedBrowsers });
  } catch { res.status(503).json({ error: 'Session management is temporarily unavailable.' }); }
});

app.delete('/api/auth/remembered-browsers/:id', async (req, res) => {
  try {
    const result = await trustedMfaBrowser.forget({
      user: req.apiAccount, kind: req.apiSession.kind, id: req.params.id, token: browserTrustToken(req),
    });
    if (!result) return res.status(404).json({ error: 'Remembered browser not found.' });
    if (result.current) res.append('Set-Cookie', trustedBrowserCookie(''));
    return res.json({ ok: true });
  } catch {
    return res.status(503).json({ error: 'The remembered browser could not be revoked.' });
  }
});

app.delete('/api/auth/sessions/:sessionId', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, private');
  try {
    const context = await ownedSessionContext(req);
    if (!context) return res.status(401).json({ error: 'Authentication required.' });
    if (!isRedisReady()) return res.status(503).json({ error: 'Session management is temporarily unavailable.' });
    const index = redisKeys.userSessions(context.session.kind, context.session.id);
    if (!(await redis.sIsMember(index, req.params.sessionId))) return res.status(404).json({ error: 'Session not found.' });
    const key = redisKeys.session(req.params.sessionId);
    const raw = await redis.get(key);
    if (!raw) return res.status(404).json({ error: 'Session not found.' });
    const metadata = JSON.parse(raw);
    if (metadata.userId !== context.session.id || metadata.kind !== context.session.kind) return res.status(404).json({ error: 'Session not found.' });
    const forgotten = await trustedMfaBrowser.forget({ user: context.user, kind: context.session.kind, sessionId: req.params.sessionId });
    await putState(stateKey('revoked-session', req.params.sessionId), true, Math.max(1, metadata.expiresAt - Date.now()));
    await redis.del(key);
    await redis.sRem(index, req.params.sessionId);
    await redis.hDel(redisKeys.userSessionKeys(context.session.kind, context.session.id), req.params.sessionId);
    console.info(JSON.stringify({ event: 'session_revoked', request_id: req.requestId || null, session_kind: context.session.kind, reason: 'user_revoked_session' }));
    if (req.params.sessionId === context.session.sid) {
      clearSessionCookie(res);
      if (forgotten) res.append('Set-Cookie', trustedBrowserCookie(''));
    }
    res.json({ ok: true });
  } catch { res.status(503).json({ error: 'Session could not be revoked.' }); }
});

app.delete('/api/auth/sessions', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, private');
  try {
    const context = await ownedSessionContext(req);
    if (!context) return res.status(401).json({ error: 'Authentication required.' });
    if (!isRedisReady()) return res.status(503).json({ error: 'Session management is temporarily unavailable.' });
    const index = redisKeys.userSessions(context.session.kind, context.session.id);
    const ids = await redis.sMembers(index);
    const keepCurrent = req.body?.keepCurrent === true;
    await trustedMfaBrowser.revoke({
      user: context.user, kind: context.session.kind, keepToken: keepCurrent ? browserTrustToken(req) : '',
      keepSessionId: keepCurrent ? context.session.sid : null,
    });
    for (const id of ids) {
      if (keepCurrent && id === context.session.sid) continue;
      const key = redisKeys.session(id);
      const raw = await redis.get(key);
      const metadata = raw ? JSON.parse(raw) : null;
      await putState(stateKey('revoked-session', id), true, Math.max(1, (metadata?.expiresAt || context.session.exp) - Date.now()));
      await redis.del(key);
      await redis.sRem(index, id);
      await redis.hDel(redisKeys.userSessionKeys(context.session.kind, context.session.id), id);
      console.info(JSON.stringify({ event: 'session_revoked', request_id: req.requestId || null, session_kind: context.session.kind, reason: 'user_revoked_sessions' }));
    }
    if (!keepCurrent) {
      clearSessionCookie(res);
      res.append('Set-Cookie', trustedBrowserCookie(''));
    }
    res.json({ ok: true, revoked: ids.length - (keepCurrent && ids.includes(context.session.sid) ? 1 : 0) });
  } catch { res.status(503).json({ error: 'Sessions could not be revoked.' }); }
});

app.post('/api/portal-auth/login', loginUser);
app.post('/api/auth/verify-code', async (req, res) => {
  try {
    const { challengeId, code } = req.body || {};
    const ended = () => res.status(401).json({ error: 'This verification request has expired. Sign in again.', code: 'email_challenge_ended' });
    if (typeof challengeId !== 'string' || !/^[a-f0-9]{48}$/.test(challengeId)) return ended();
    const challenge = await readState(stateKey('challenge', challengeId));
    if (challenge?.purpose !== 'login') return ended();
    if (challenge.expiresAt && challenge.expiresAt <= Date.now()) return res.status(401).json({ error: 'This code has expired. Request a new code.', code: 'email_code_expired' });
    const payload = await verifyCode(challengeId, typeof code === 'string' ? code : '', 'login');
    if (!payload) return res.status(401).json({ error: 'The verification code is incorrect.' });
    const requestProofKey = normalizeProofPublicKey(req.body?.proofKey);
    if (!requestProofKey || proofKeyThumbprint(requestProofKey) !== proofKeyThumbprint(payload.proofKey)
      || !verifyBrowserProof(req, payload.proofKey)) return res.status(401).json({ error: 'This verification must continue in the browser where sign-in started.' });
    if (!['cms', 'portal'].includes(payload.kind)) return ended();
    const user = payload.kind === 'cms' ? await getCmsUserById(payload.id) : await getPortalUserById(payload.id);
    if (!mailboxSignInAllowed(payload.kind, user) || (payload.updatedAt && payload.updatedAt !== sessionUpdatedAt(user))) return ended();
    if (payload.googleMailbox && user.email !== payload.googleMailbox) return ended();
    if (payload.googleMailbox && config.get('authentication.authenticatorMfaEnabled') !== false && (user.mfa_enabled === true || user.mfa_enabled === 1)) {
      if (!authenticatorEnrolled(user)) {
        const mfaEnrollmentChallengeId = await createMfaEnrollmentChallenge(user, payload.kind, payload.remember, payload.proofKey);
        return res.json({ mfaEnrollmentRequired: true, mfaEnrollmentChallengeId });
      }
      const sessionId = crypto.randomUUID();
      const trustedBrowser = await rotateTrustedMfaBrowser(req, user, payload.kind, sessionId);
      if (trustedBrowser) {
        await setSessionCookie(res, makeToken(user, payload.kind, payload.remember, sessionId, true, payload.proofKey), payload.remember, true);
        res.append('Set-Cookie', trustedBrowserCookie(trustedBrowser.token, undefined, trustedBrowser.expiresAt));
        if (user.role === 'qa_tester') await recordQaTesterAudit({ targetId: user.id, action: 'QA_TESTER_LOGIN_SUCCEEDED', details: { method: 'trusted_authenticator' } });
        return res.json({ user: safeUser(user), admin: payload.kind === 'cms' });
      }
      const mfaChallengeId = crypto.randomBytes(32).toString('hex');
      const expiresAt = Date.now() + 5 * 60 * 1000;
      await putState(stateKey('mfa-login', mfaChallengeId), { id: user.id, kind: payload.kind, updatedAt: sessionUpdatedAt(user), remember: payload.remember, proofKey: payload.proofKey, attempts: 0, expiresAt }, 5 * 60 * 1000);
      return res.json({ mfaRequired: true, mfaChallengeId });
    }
    if (payload.googleMailbox && await readState(stateKey('admin-password-reset', `${payload.kind}:${user.id}`))) {
      const resetToken = crypto.randomBytes(32).toString('hex');
      await putState(stateKey('passwordReset', resetToken), { id: user.id, kind: payload.kind, proof: passwordResetProof(user, payload.kind, secret), proofKey: payload.proofKey }, 600000);
      setPasswordResetCookie(res, resetToken);
      return res.json({ passwordExpired: true });
    }
    await putState(stateKey('verified', user.id), true, 3153600000000);
    if (payload.kind === 'portal') await (await getPortalPool()).execute('UPDATE portal_users SET email_verified_at = COALESCE(email_verified_at, CURRENT_TIMESTAMP) WHERE id = ?', [user.id]);
    await setSessionCookie(res, makeToken(user, payload.kind, payload.remember, undefined, false, payload.proofKey), payload.remember, true);
    if (user.role === 'qa_tester') await recordQaTesterAudit({ targetId: user.id, action: 'QA_TESTER_LOGIN_SUCCEEDED', details: { method: 'google' } });
    res.json({ user: safeUser(user), admin: payload.kind === 'cms' });
  } catch { res.status(503).json({ error: 'Verification is temporarily unavailable.' }); }
});
app.post('/api/auth/resend-code', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, private');
  try {
    const { challengeId } = req.body || {};
    const sameChallengeError = { error: 'This verification request has expired. Sign in again.' };
    if (typeof challengeId !== 'string' || !/^[a-f0-9]{48}$/.test(challengeId)) return res.status(401).json(sameChallengeError);
    const challenge = await readState(stateKey('challenge', challengeId));
    const payload = challenge?.purpose === 'login' ? challenge.payload : null;
    if (!challenge || !payload || !['cms', 'portal'].includes(payload.kind) || !payload.id) return res.status(401).json(sameChallengeError);
    if (!verifyBrowserProof(req, payload.proofKey)) return res.status(401).json(sameChallengeError);
    const user = payload.kind === 'cms' ? await getCmsUserById(payload.id) : await getPortalUserById(payload.id);
    if (!mailboxSignInAllowed(payload.kind, user) || (payload.updatedAt && payload.updatedAt !== sessionUpdatedAt(user))) return res.status(401).json(sameChallengeError);
    const accountIdentity = crypto.createHmac('sha256', secret).update(`${payload.kind}:${payload.id}`).digest('hex');
    const result = await resendCode(challengeId, 'login', user.email, { accountIdentity });
    if (!result?.ok) {
      if (result?.reason === 'cooldown' || result?.reason === 'limit') {
        const retryAfter = Math.max(1, Number(result.retryAfter) || 30);
        res.set('Retry-After', String(retryAfter));
        return res.status(429).json({ error: result.reason === 'limit' ? 'Too many codes have been requested. Please wait before trying again.' : `Please wait ${retryAfter} seconds before requesting another code.`, retryAfter });
      }
      if (result?.reason === 'delivery_failed') return res.status(503).json({ error: "We couldn't send a new code. Please try again." });
      if (result?.reason === 'expired') return res.status(401).json(sameChallengeError);
      return res.status(503).json({ error: "We couldn't send a new code. Please try again." });
    }
    res.json({ ok: true, message: 'A new code has been sent to your email.', nextResendAt: result.nextResendAt, retryAfter: result.retryAfter });
  } catch (error) {
    console.error('Verification code resend failed:', error.message);
    res.status(503).json({ error: "We couldn't send a new code. Please try again." });
  }
});
app.post('/api/auth/forgot-password', async (req, res) => {
  try {
    const proofKey = normalizeProofPublicKey(req.body?.proofKey);
    if (!proofKey || !verifyBrowserProof(req, proofKey)) return res.status(422).json({ error: 'This browser could not establish a secure password reset. Enable site storage and try again.' });
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) return res.status(422).json({ error: 'Enter a valid email address.' });
    // Apply the same pseudonymized address cooldown whether or not an account
    // exists, so repeat requests do not reveal which addresses are registered.
    const throttle = await passwordResetEmailThrottle(email);
    if (!throttle.allowed) {
      res.set('Retry-After', String(throttle.retryAfter));
      return res.status(429).json({ error: `Please wait ${throttle.retryAfter} seconds before requesting another code.`, retryAfter: throttle.retryAfter });
    }
    const cmsUser = await getCmsUserByEmail(email);
    const user = cmsUser?.role === 'qa_tester' ? null : cmsUser || await getPortalUserByEmail(email);
    const kind = cmsUser ? 'cms' : 'portal';
    if (user && user.role !== 'disabled') {
      try {
      const challengeId = await issueCode(user.email, 'password-reset', { id: user.id, kind, proof: passwordResetProof(user, kind, secret), proofKey });
        return res.json({ challengeId, retryAfter: throttle.retryAfter });
      } catch (error) {
        // Keep the public response indistinguishable if delivery fails for an
        // address that maps to an account.
        console.warn(JSON.stringify({ event: 'password_reset_delivery_failed' }));
      }
    }
    // An unusable challenge keeps the response shape and subsequent UI state
    // the same for an unknown address. Its random digest cannot be verified.
    const challengeId = crypto.randomBytes(24).toString('hex');
    const decoyCode = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
    const digest = verificationCodeDigest(challengeId, decoyCode);
    await putState(stateKey('challenge', challengeId), { digest, purpose: 'password-reset', payload: null, attempts: 0, expiresAt: Date.now() + 600000 }, 600000);
    res.json({ challengeId, retryAfter: throttle.retryAfter });
  } catch (error) {
    console.error('Password reset request failed:', error.message);
    res.status(503).json({ error: 'Password reset email could not be sent. Please try again later.' });
  }
});
app.post('/api/auth/forgot-password/verify', async (req, res) => {
  try {
    const payload = await verifyCode(String(req.body.challengeId || ''), String(req.body.code || ''), 'password-reset');
    if (!payload) return res.status(401).json({ error: 'Invalid or expired verification code.' });
    const proofKey = normalizeProofPublicKey(req.body?.proofKey);
    if (!proofKey || proofKeyThumbprint(proofKey) !== proofKeyThumbprint(payload.proofKey) || !verifyBrowserProof(req, payload.proofKey)) return res.status(401).json({ error: 'This verification must continue in the browser where it started.' });
    const token = crypto.randomBytes(32).toString('hex');
    await putState(stateKey('passwordReset', token), payload, 600000);
    setPasswordResetCookie(res, token);
    res.json({ verified: true });
  } catch { res.status(503).json({ error: 'Verification is temporarily unavailable.' }); }
});
app.post('/api/auth/renew-password', async (req, res) => {
  try {
    const password = typeof req.body?.password === 'string' ? req.body.password : null;
    if (!passwordMeetsPolicy(password, config.get('authentication.passwordMinLength'))) return res.status(422).json({ error: 'Choose a password that meets the current security requirements.' });
    const resetKey = stateKey('passwordReset', readCookies(req.headers.cookie).getafe_password_reset || '');
    const payload = await readState(resetKey);
    const expired = () => { setPasswordResetCookie(res, '', 0); return res.status(401).json({ error: 'Password renewal expired. Sign in again.' }); };
    const proofKey = normalizeProofPublicKey(req.body?.proofKey);
    if (!payload?.proof || !['cms', 'portal'].includes(payload.kind) || !proofKey
      || proofKeyThumbprint(proofKey) !== proofKeyThumbprint(payload.proofKey) || !verifyBrowserProof(req, payload.proofKey)) return expired();
    const account = await (payload.kind === 'cms' ? getCmsUserById : getPortalUserById)(payload.id);
    if (!account || account.role === 'disabled' || passwordResetProof(account, payload.kind, secret) !== payload.proof) return expired();
    const passwordValidation = await validatePasswordForStorage(password, config.get('authentication.passwordMinLength'));
    if (!passwordValidation.ok) return res.status(passwordValidation.status).json({ error: passwordValidation.error });
    if (!await consumeState(resetKey)) return expired();
    setPasswordResetCookie(res, '', 0);
    if (!await replacePassword(payload.id, payload.kind, password, { expectedAccount: account, passwordValidated: true })) return expired();
    await consumeState(stateKey('admin-password-reset', `${payload.kind}:${payload.id}`));
    await putState(stateKey('passwordAge', payload.id), Date.now(), 3153600000000);
    res.json({ ok: true });
  } catch (error) { res.status(error.status || 503).json({ error: error.status ? error.message : 'Password renewal failed. Sign in and try again.' }); }
});
app.post("/api/portal-auth/register", async (req, res) => {
  try {
    if (!publicRegistrationAllowed(config)) return res.status(403).json({ error: 'Public registration is disabled.' });
    const proofKey = normalizeProofPublicKey(req.body?.proofKey);
    if (!proofKey || !verifyBrowserProof(req, proofKey)) return res.status(422).json({ error: 'This browser could not establish a secure sign-in. Enable site storage and try again.' });
    const ipKey = stateKey('registration-attempts', resolveClient(req).value);
    const allowed = await stateTransaction(ipKey, async current => {
      const value = current || { count: 0, expiresAt: Date.now() + 3600000 };
      const expiresAt = value.expiresAt || Date.now() + 3600000;
      if (value.count >= config.get('security.registrationRateLimit')) return { value, expires: expiresAt, result: { allowed: false, retryAfter: Math.max(1, Math.ceil((expiresAt - Date.now()) / 1000)) } };
      value.count++;
      return { value, expires: expiresAt, result: { allowed: true, retryAfter: 0 } };
    });
    if (!allowed.allowed) {
      const retryAfter = allowed.retryAfter;
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({ error: 'Too many attempts. Please try again later.', retryAfter });
    }
    if (config.get('security.registrationCaptcha')) {
      const token = String(req.body.captchaToken || '');
      if (!token) return res.status(422).json({ error: 'Please complete the reCAPTCHA verification.' });
      if (!(await verifyRecaptchaToken(token, 'register'))) return res.status(422).json({ error: 'reCAPTCHA verification failed. Please try again.' });
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '',
      email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '',
      password = typeof req.body?.password === 'string' ? req.body.password : null;
    if (!name || name.length > 160 || email.length > 255 || !isValidEmail(email))
      return res.status(422).json({ error: 'Enter a valid name and email address.' });
    const passwordValidation = await validatePasswordForStorage(password, config.get('authentication.passwordMinLength'));
    if (!passwordValidation.ok) return res.status(passwordValidation.status).json({ error: passwordValidation.error });

    if (await getCmsUserByEmail(email) || await getPortalUserByEmail(email)) {
      return res.status(409).json({ error: "An account with that email already exists." });
    }

    const user = await createPortalUser(name, email, password, { passwordValidated: true });
    await putState(stateKey('passwordAge', user.id), Date.now(), 3153600000000);
    if (config.get('authentication.requireEmailVerification') || config.get('authentication.mfaEnabled')) {
      const challengeId = await issueCode(user.email, 'login', { id: user.id, kind: 'portal', remember: true, proofKey });
      const challenge = await readState(stateKey('challenge', challengeId));
      return res.status(201).json({ challengeId, verificationRequired: true, nextResendAt: challenge?.nextResendAt, retryAfter: Math.max(1, Math.ceil(((challenge?.nextResendAt || Date.now() + 30000) - Date.now()) / 1000)) });
    }
    await setSessionCookie(res, makeToken(user, 'portal', true, undefined, false, proofKey), true);
    res.status(201).json({ user: safeUser(user), admin: false });
  } catch (error) {
    const duplicate = error?.code === "ER_DUP_ENTRY" || error?.code === "23505";
    res.status(duplicate ? 409 : 503).json({
      error: duplicate ? "An account with that email already exists." : "Portal account service is unavailable.",
    });
  }
});

installSettingsRoutes(app, admin, { isTrustedProxy: isTrustedProxyAddress });
app.get('/api/internal/jobs/:name', async (req, res) => {
  const { authorizedCron, runScheduledJob } = await import('./src/services/scheduledJobs.js');
  if (!authorizedCron(req.get('authorization'))) return res.status(401).json({ error: 'Scheduler authentication required.' });
  try { return res.json(await runScheduledJob(req.params.name)); }
  catch (error) {
    const code = /^[A-Z][A-Z0-9_]{1,47}$/.test(String(error?.code || '')) ? error.code : 'DEPENDENCY_UNAVAILABLE';
    console.warn(JSON.stringify({ event: 'scheduled_job_failed', job: req.params.name, code }));
    return res.status(error.status || 503).json({ error: 'Scheduled execution is unavailable.', code });
  }
});
installAiRoutes(app, admin);
installAdminUsersRoutes(app, admin);
installQaTesterRoutes(app, admin);
installStaffRoutes(app, admin);
installAccessManagementRoutes(app, admin, { presenceForAccounts });
installStreamingRoutes(app, { admin });
installDeveloperFeedbackRoutes(app, admin);
installSchoolRoutes(app, getCmsPool);
installErrorCenterRoutes(app, admin);
installCitizenRoutes(app, resident, safeUser, { rotateSession: async (req, res) => {
  const updated = await getPortalUserById(req.resident.id), session = authenticated(req);
  await setSessionCookie(res, makeToken(updated, 'portal', session?.remember === true, undefined, false, session?.proofKey), session?.remember === true);
} });
installEserviceRoutes(app, { resident, admin, permission });
let eserviceWorkerBusy = false;
const localBackgroundJobs = !deployment.serverless && process.env.GETAFE_DISABLE_BACKGROUND_JOBS !== '1';
const eserviceWorker = !localBackgroundJobs ? null : setInterval(async () => {
  if (eserviceWorkerBusy) return;
  eserviceWorkerBusy = true;
  try { await drainEserviceOutbox(); await drainStaffNotifications(); }
  catch { /* Durable events remain pending; health monitoring reports database/Redis outages. */ }
  finally { eserviceWorkerBusy = false; }
}, 30000);
eserviceWorker?.unref();
installPublicDataRoutes(app);
installPublicMapTileRoutes(app);
installMunicipalDataRoutes(app, { admin, permission });
installContactRoutes(app);

const newsletterHandlers = createNewsletterHandlers({
  getPortalPool,
  verifyCaptcha: verifyRecaptchaToken,
  captchaRequired: () => config.get('security.contactCaptcha') === true,
  afterQueue: kickNewsletterJobs,
  getPublicOrigin: () => newsletterPublicOrigin({
    publicSiteUrl: process.env.PUBLIC_SITE_URL,
    configuredUrl: config.get('general.url'),
    production: process.env.NODE_ENV === 'production',
  }),
  getPortalName: () => config.get('general.name') || 'Municipality of Getafe',
  getLogoUrl: () => config.get('general.logo'),
  getContactEmail: () => config.get('contact.email') || config.get('general.supportEmail'),
  getPrivacyUrl: () => {
    const origin = newsletterPublicOrigin({ publicSiteUrl: process.env.PUBLIC_SITE_URL, configuredUrl: config.get('general.url'), production: process.env.NODE_ENV === 'production' });
    return origin ? `${origin}/legal/privacy` : '';
  },
});
app.post('/api/newsletter/subscriptions', newsletterHandlers.subscribe);
app.post('/api/newsletter/confirm/:token', newsletterHandlers.confirm);
app.get('/api/newsletter/unsubscribe/:token', newsletterHandlers.unsubscribe);

const newsletterDelivery = createNewsletterDelivery({
  getPortalPool,
  getCmsPool,
  sendEmail: (...args) => sendEmail(...args),
  emailHealth,
  getPublicOrigin: () => newsletterPublicOrigin({ publicSiteUrl: process.env.PUBLIC_SITE_URL, configuredUrl: config.get('general.url'), production: process.env.NODE_ENV === 'production' }),
  getPortalName: () => config.get('general.name') || 'Municipality of Getafe',
  getLogoUrl: () => config.get('general.logo'),
  getContactEmail: () => config.get('contact.email') || config.get('general.supportEmail'),
});
registerNewsletterAdminRoutes(app, { admin, permission, getPortalPool, delivery: newsletterDelivery, afterQueue: kickNewsletterJobs, deliveryHealth: emailHealth });

app.get('/api/public/config', async (req, res) => {
  // This response contains only intentionally public bootstrap settings. Do
  // not treat browser navigation, Referer, Origin, or Fetch Metadata headers
  // as an authorization mechanism; CORS is applied centrally for callers
  // that need cross-origin access.
  res.setHeader('Cache-Control', 'no-store');
  try {
    // Settings can be saved by a different application instance. Refresh the
    // shared settings snapshot before returning it to public pages.
    const body = await cacheService.getOrSet('public-config', 'bootstrap', async () => {
      await config.load(true);
      const publicKeys = publicConfigKeys.filter(key => Object.hasOwn(config.values, key));
      return {
        ...Object.fromEntries(publicKeys.map(key => [key, config.get(key)])),
        'analytics.collectionEnabled': isAnalyticsCollectionEnabled() && !config.get('maintenance.enabled'),
      };
    }, 5);
    publicCacheHeaders(res, 'public-config', 5);
    res.json(body);
  } catch (error) {
    console.error('Public configuration unavailable:', error.message);
    // Keep the public site usable while the settings store is recovering.
    res.json({
      'general.name': 'Municipality of Getafe',
      'general.company': 'Municipality of Getafe',
      'general.url': '',
      'general.timezone': 'Asia/Manila',
      'general.locale': 'en-PH',
      'authentication.registrationEnabled': false,
      'authentication.passwordMinLength': 12,
      'notifications.enabled': false,
      'features.uploads': false,
      'features.publicRegistration': false,
      'analytics.collectionEnabled': false,
      // A fallback may restrict access, never disable authoritative maintenance.
      'maintenance.enabled': config.values?.['maintenance.enabled'] === true,
    });
  }
});

app.get('/api/admin/reports', admin, permission('reports.view'), async (req, res) => {
  if (!config.get('features.reports')) return res.status(403).json({ error: 'Reports are disabled.' });
  try { const articles = await getNewsArticles(); res.json({ generatedAt: new Date().toISOString(), total: articles.length, published: articles.filter(article => article.status === 'published').length }); }
  catch { res.status(503).json({ error: 'Reports unavailable.' }); }
});
// Privacy request administration is part of the CMS Administrator role. Keep
// this check aligned with the navigation and the general admin middleware;
// restricting it to super_admin makes regular Administrators see an option
// they can never use.
const privacyAdmin = permission('privacy.manage');
app.get('/api/admin/privacy-requests', admin, privacyAdmin, async (req, res) => {
  const pool = await getPortalPool(), [requests] = await pool.execute('SELECT * FROM privacy_requests ORDER BY created_at DESC');
  const result = await Promise.all(requests.map(async request => { const [events] = await pool.execute('SELECT * FROM privacy_request_events WHERE request_id = ? ORDER BY created_at DESC', [request.id]); return { ...request, events }; }));
  res.json(result);
});
app.patch('/api/admin/privacy-requests/:id', admin, privacyAdmin, async (req, res) => {
  const allowed = new Set(['submitted', 'identity_verified', 'under_review', 'processing', 'completed', 'additional_information_required', 'partially_completed', 'rejected_unable_to_delete', 'cancelled']);
  const status = String(req.body?.status || ''), note = String(req.body?.note || '').trim().slice(0, 2000);
  if (!allowed.has(status)) return res.status(422).json({ error: 'Choose a valid privacy request status.' });
  if (!note) return res.status(422).json({ error: 'Add an internal or citizen-facing explanation for this update.' });
  const pool = await getPortalPool(), [requests] = await pool.execute('SELECT id FROM privacy_requests WHERE id = ?', [req.params.id]), request = requests[0];
  if (!request) return res.status(404).json({ error: 'Privacy request not found.' });
  const updated = dbNow();
  await pool.execute('UPDATE privacy_requests SET status = ?, updated_at = ?, review_note = ? WHERE id = ?', [status, updated, note, request.id]);
  await pool.execute('INSERT INTO privacy_request_events (id,request_id,actor_id,actor_type,event,note,created_at) VALUES (?,?,?,?,?,?,?)', [createId(), request.id, req.admin.id, 'admin', `status:${status}`, note, updated]);
  res.json({ ok: true, status, updated_at: updated });
});
app.post('/api/admin/integrations/test', admin, permission('system.settings.manage'), async (req, res) => {
  try { await integrationRequest('health'); res.json({ ok: true }); }
  catch { res.status(422).json({ error: 'Integration health check failed. Check configuration and credentials.' }); }
});
app.post('/api/admin/notifications/test', admin, permission('system.settings.manage'), async (req, res) => {
  if (!config.get('notifications.enabled') || !config.get('notifications.emailEnabled')) return res.status(403).json({ error: 'Email notifications are disabled.' });
  try { await enqueueEmail({ to: req.admin.email, subject: 'Notification test', text: 'Email notifications are enabled.' }); res.status(202).json({ ok: true, queued: true }); }
  catch { res.status(503).json({ error: 'Notification delivery failed.' }); }
});
app.get('/api/notifications', async (req, res) => {
  if (!config.get('notifications.enabled')) return res.status(403).json({ error: 'Notifications are disabled.' });
  try {
    const notifications = await cacheService.getOrSetStale('notifications', 'latest', async () => (await getNewsArticles())
      .filter(article => article.content_type !== 'resolution' && article.status === 'published' && (article.show_in_news === true || article.show_in_news === 1) && article.published_at && new Date(article.published_at) <= new Date())
      .sort((a, b) => new Date(b.published_at) - new Date(a.published_at))
      .slice(0, 10)
      .map(article => ({ id: article.id, title: article.title, slug: article.slug })), { ttlSeconds: 300, staleSeconds: 900 });
    res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=86400').json(notifications);
  }
  catch { res.status(503).json({ error: 'Notifications unavailable.' }); }
});

// -- CMS News --
app.use('/api/admin/news', admin, permission('content.news.manage'));
app.get(['/api/news', '/api/admin/news'], async (req, res) => {
  const debugPublicNews = String(process.env.PUBLIC_CONTENT_DEBUG || '').toLowerCase() === 'true';
  const logPublicNews = (event, details = {}) => {
    if (!debugPublicNews) return;
    console.info(JSON.stringify({ event: 'public_news', request_id: req.requestId || null, route: '/api/news', ...details }));
  };
  let failureStage = 'request';
  try {
    const session = authenticated(req);
    const requestedPublic = (req.query.public !== undefined && queryValue(req.query.public).toLowerCase() === 'true')
      || queryValue(req.query.media).toLowerCase() === 'portal';
    const cmsUser = !requestedPublic && session?.kind === 'cms' && !(await tokenIsRevoked(session, { proofJti: req.sessionProof?.jti, requestId: req.requestId })) ? await getCmsUserById(session.id) : null;
    const isAdmin = Boolean(cmsUser && await hasAccess(cmsUser, 'content.news.manage'));
    const parsed = parseNewsQuery(req.query, { admin: isAdmin });
    if (parsed.error) return res.status(400).json({ error: parsed.error, request_id: req.requestId });
    const query = parsed.value;
    const publicRequest = !isAdmin;
    const cacheMode = publicRequest ? (isRedisReady() ? 'stale_read_through' : 'database_fallback') : 'database';
    const { search: _searchText, ...safeQuery } = query;
    logPublicNews('request_received', { cache_mode: cacheMode, query: { ...safeQuery, has_search: Boolean(_searchText) } });

    const buildResponse = async () => {
      failureStage = publicRequest ? 'public_database' : 'database';
      const paged = await getNewsPage(query, { admin: isAdmin });
      if (paged) {
        const [categories, media] = await Promise.all([getCategories(), getContentMediaBatch('news', paged.items.map(item => item.id))]);
        const authorIds = [...new Set(paged.items.map(item => item.author_id).filter(Boolean))];
        const [users] = authorIds.length ? await (await getCmsPool()).execute('SELECT id,name FROM users WHERE id=ANY(?::text[])', [authorIds]) : [[]];
        const decorated = await Promise.all(paged.items.map(article => decorate(article, { categories, users, media }, publicRequest)));
        return { ...paged, items: publicRequest ? decorated.map(toPublicNews).filter(Boolean) : decorated };
      }
      const allNews = await getNewsArticles();
      const archives = publicRequest && query.type === 'resolution' ? resolutionArchives(allNews) : undefined;
      const now = new Date();
      let items = allNews.filter((n) => publicRequest
        ? n.status === 'published' && n.published_at && new Date(n.published_at) <= now && (query.type === 'resolution' || query.display === 'resolutions' || n.content_type !== 'resolution')
        : true);

      if (query.important === true) {
        items = items.filter((n) => (n.is_important === true || n.is_important === 1) && (n.show_on_homepage === true || n.show_on_homepage === 1) && n.status === 'published' && n.published_at && new Date(n.published_at) <= now);
      }

      if (query.status && isAdmin) items = items.filter((n) => n.status === query.status);
      if (query.type) items = items.filter((n) => n.content_type === query.type);
      if (query.display === 'resolutions') items = items.filter(n => n.content_type === 'resolution');

      const displayField = { news: 'show_in_news', upcoming: 'show_in_upcoming', events: 'show_in_events', homepage: 'show_on_homepage' }[query.display];
      if (displayField) items = items.filter((n) => n[displayField] === true || n[displayField] === 1);
      if (query.homepage === true) items = items.filter((n) => n.show_on_homepage === true || n.show_on_homepage === 1);
      if (query.month) {
        const [year, month] = query.month.split('-').map(Number);
        const from = new Date(`${query.month}-01T00:00:00+08:00`);
        const until = new Date(Date.UTC(year, month, 1) - 8 * 60 * 60 * 1000);
        items = items.filter(n => ['event', 'meeting'].includes(n.content_type) && n.event_start_at && new Date(n.event_start_at) < until && new Date(n.event_end_at || n.event_start_at) >= from);
      }
      if (query.day) {
        const from = new Date(`${query.day}T00:00:00+08:00`).getTime();
        items = items.filter(n => { const time = new Date(n.published_at || NaN).getTime(); return time >= from && time < from + 24 * 60 * 60 * 1000; });
      }
      if (query.published_month) items = items.filter(n => publicationMonth(n.published_at) === query.published_month);
      if (query.temporal === 'upcoming') {
        items = items.filter((n) => ['event', 'meeting'].includes(n.content_type) && n.event_start_at && new Date(n.event_end_at || n.event_start_at) >= now);
      } else if (query.temporal === 'past') {
        items = items.filter((n) => ['event', 'meeting'].includes(n.content_type) && n.event_start_at && new Date(n.event_end_at || n.event_start_at) < now);
      }

      const [categories, users] = await Promise.all([getCategories(), getCmsUsers()]);
      if (query.category) items = items.filter((n) => n.category_id === query.category || categories.find((c) => c.id === n.category_id)?.slug === query.category);

      if (query.search) {
        const q = query.search.toLowerCase();
        items = items.filter((n) => `${n.title} ${n.excerpt} ${n.content}`.toLowerCase().includes(q));
      }
      if (query.sort === 'title') items.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
      else if (query.sort === 'oldest') items.sort((a, b) => new Date(a.published_at || 0) - new Date(b.published_at || 0));
      else if (query.sort === 'event_soonest' || query.temporal === 'upcoming' || query.display === 'upcoming') items.sort((a, b) => new Date(a.event_start_at || 0) - new Date(b.event_start_at || 0));
      else if (query.display === 'events') items.sort((a, b) => new Date(b.event_start_at || 0) - new Date(a.event_start_at || 0));
      else items.sort((a, b) => new Date(b.published_at || 0) - new Date(a.published_at || 0));

      const pages = Math.ceil(items.length / query.limit) || 1;
      const statusCounts = isAdmin ? items.reduce((counts, item) => { counts[item.status] = (counts[item.status] || 0) + 1; return counts; }, { published: 0, draft: 0 }) : undefined;
      const page = Math.min(query.page, pages);
      const paginated = items.slice((page - 1) * query.limit, page * query.limit);
      failureStage = 'content_decoration';
      const decorated = await Promise.all(paginated.map(n => decorate(n, { categories, users }, publicRequest)));
      if (publicRequest) {
        const viewCounts = await getNewsViewCounts(decorated);
        for (const item of decorated) item.views_last_30_days = viewCounts.get(String(item.id)) ?? null;
      }
      const responseItems = publicRequest ? decorated.map(toPublicNews).filter(Boolean) : decorated;
      return {
        items: responseItems,
        total: items.length,
        page,
        pages,
        limit: query.limit,
        hasNext: page < pages,
        hasPrevious: page > 1,
        ...(statusCounts ? { statusCounts } : {}),
        ...(archives ? { archives } : {}),
      };
    };

    const cachePublicNews = publicRequest;
    const result = cachePublicNews
      ? await cacheService.getOrSet('news-public', JSON.stringify(query), buildResponse, 30)
      : await buildResponse();
    if (cachePublicNews && requestedPublic) publicCacheHeaders(res, 'news-public', query.important ? 5 : 30);
    else res.set('Cache-Control', 'no-store, max-age=0');
    logPublicNews('response_ready', { cache_mode: cacheMode, total: result.total, returned: result.items.length });
    res.json(result);
  } catch (error) {
    console.error(JSON.stringify({ event: 'public_news', request_id: req.requestId || null, route: '/api/news', action: 'error', stage: failureStage, message: error?.message || 'unknown error' }));
    res.status(503).json({ error: 'News is temporarily unavailable.' });
  }
});

// Redirect a published article image or attachment to a read-only Azure link
// so the bytes never pass through this function (Fast Origin Transfer) and
// video seeking uses Azure byte ranges. Returns true when a response was sent;
// false falls back to streaming. The redirect is cached for well under the
// link lifetime (at least PUBLIC_MEDIA_WINDOW_MS), and purged with the
// news-public tag when articles change.
async function redirectToPublishedMedia(req, res, key, { allowedTypes, contentType, contentDisposition }) {
  let media;
  try { media = await createPublicMediaUrl(key, { contentType, contentDisposition }); }
  catch (error) {
    if (isStorageNotFoundError(error)) { res.sendStatus(404); return true; }
    logApiFailure(req, 'published_media_redirect', error, 503);
    return false;
  }
  if (!media || !allowedTypes.includes(media.contentType)) { res.sendStatus(404); return true; }
  const browserSeconds = Math.floor(PUBLIC_MEDIA_WINDOW_MS / 4000), cdnSeconds = Math.floor(PUBLIC_MEDIA_WINDOW_MS / 2000);
  res.set({ 'Cache-Control': `public, max-age=${browserSeconds}`, 'Vercel-CDN-Cache-Control': `public, s-maxage=${cdnSeconds}`, 'Vercel-Cache-Tag': 'news-public', 'Referrer-Policy': 'no-referrer' });
  res.redirect(302, media.url);
  return true;
}

async function sendPublishedArticleImage(req, res, article, selector) {
  if (storageLocation().provider !== 'azure' || article.status !== 'published' || !article.published_at || new Date(article.published_at) > new Date()) return res.sendStatus(404);
  const relationships = await getContentMedia('news', article.id);
  let url;
  if (selector === 'featured') {
    url = await articleImageUrl(article.featured_image, relationships.find(item => item.role === 'featured'));
  } else if (/^gallery-\d{1,4}$/.test(selector)) {
    const item = article.gallery_images?.[Number(selector.slice(8))];
    if (!item) return res.sendStatus(404);
    url = await articleImageUrl(item.storage_path || item.url, relationships.find(media =>
      media.role === 'gallery' && (media.storage_path === item.storage_path || (item.media_id && media.media_id === item.media_id))));
  } else if (/^inline-[\w-]{1,120}$/.test(selector)) {
    const item = relationships.find(media => media.role === 'inline' && media.media_id === selector.slice(7));
    if (!item) return res.sendStatus(404);
    url = await articleImageUrl(null, item);
  }
  const key = activeAzureImageKey(url);
  if (!key) return res.sendStatus(404);
  if (await redirectToPublishedMedia(req, res, key, { allowedTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] })) return;
  const controller = new AbortController();
  // The stream pipeline adds its own listeners on top of the platform's; the
  // number is fixed per response, so allow it instead of warning about a leak.
  res.setMaxListeners(20);
  res.once('close', () => controller.abort());
  const deadline = setTimeout(() => controller.abort(), 15000);
  let source;
  try {
    const blob = await openAzureArticleImage(key, controller.signal);
    source = blob.readableStreamBody;
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(blob.contentType) || !source) {
      source?.destroy();
      return res.sendStatus(404);
    }
    publicCacheHeaders(res, 'news-public', 60);
    res.set({ 'Content-Type': blob.contentType, 'X-Content-Type-Options': 'nosniff' });
    if (Number.isSafeInteger(blob.contentLength)) res.set('Content-Length', String(blob.contentLength));
    if (req.method === 'HEAD') { source.destroy(); return res.end(); }
    await pipeline(source, res);
  } catch (error) {
    if (res.headersSent || res.destroyed) return;
    if (isStorageNotFoundError(error)) return res.sendStatus(404);
    logApiFailure(req, 'published_article_image', error, 503);
    res.removeHeader('Content-Length');
    res.set('Cache-Control', 'no-store').status(503).json({ error: 'The article image is temporarily unavailable.' });
  } finally { clearTimeout(deadline); }
}

async function sendPublishedArticleAttachment(req, res, article, mediaId) {
  if (storageLocation().provider !== 'azure' || article.status !== 'published' || !article.published_at || new Date(article.published_at) > new Date()) return res.sendStatus(404);
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(mediaId)) return res.sendStatus(404);
  const item = (await getContentMedia('news', article.id)).find(media => media.role === 'inline' && media.media_id === mediaId && media.media_status === 'active');
  if (!item || !MEDIA_TYPES.includes(item.content_type)) return res.sendStatus(404);
  const isDocumentNavigation = isHtmlDocumentNavigation(req.method, req.get('accept'), req.get('sec-fetch-dest'));
  if (isDocumentNavigation && item.content_type.startsWith('audio/')) {
    res.set('Cache-Control', 'no-store').type('html')
    return res.send(renderAudioAttachmentPage(article.title, `${req.path}?attachment=${encodeURIComponent(mediaId)}`))
  }
  const downloadUrl = await articleImageUrl(null, item).catch(() => null);
  const key = activeAzureImageKey(downloadUrl);
  if (!key) return res.sendStatus(404);
  {
    const filename = String(item.original_filename || `attachment.${item.content_type.split('/')[1] || 'bin'}`).replace(/[\r\n"\\]/g, '_').slice(0, 180);
    const disposition = `${INLINE_MEDIA_TYPES.has(item.content_type) ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(filename)}`;
    if (await redirectToPublishedMedia(req, res, key, { allowedTypes: [item.content_type], contentType: item.content_type, contentDisposition: disposition })) return;
  }
  const controller = new AbortController();
  // The stream pipeline adds its own listeners on top of the platform's; the
  // number is fixed per response, so allow it instead of warning about a leak.
  res.setMaxListeners(20);
  res.once('close', () => controller.abort());
  const deadline = setTimeout(() => controller.abort(), 30000);
  let source;
  try {
    const blob = await openAzureArticleImage(key, controller.signal);
    source = blob.readableStreamBody;
    if (!MEDIA_TYPES.includes(blob.contentType) || blob.contentType !== item.content_type || !source) {
      source?.destroy();
      return res.sendStatus(404);
    }
    const filename = String(item.original_filename || `attachment.${item.content_type.split('/')[1] || 'bin'}`).replace(/[\r\n"\\]/g, '_').slice(0, 180);
    const disposition = INLINE_MEDIA_TYPES.has(item.content_type) ? 'inline' : 'attachment';
    publicCacheHeaders(res, 'news-public', 60);
    res.set({
      'Content-Type': item.content_type,
      'Content-Disposition': `${disposition}; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'X-Content-Type-Options': 'nosniff',
    });
    if (Number.isSafeInteger(blob.contentLength)) res.set('Content-Length', String(blob.contentLength));
    if (req.method === 'HEAD') { source.destroy(); return res.end(); }
    await pipeline(source, res);
  } catch (error) {
    if (res.headersSent || res.destroyed) return;
    if (isStorageNotFoundError(error)) return res.sendStatus(404);
    logApiFailure(req, 'published_article_attachment', error, 503);
    res.removeHeader('Content-Length');
    res.set('Cache-Control', 'no-store').status(503).json({ error: 'The article attachment is temporarily unavailable.' });
  } finally { clearTimeout(deadline); }
}

app.get(['/api/news/:slug', '/api/admin/news/:slug'], async (req, res) => {
  const identifier = queryValue(req.params.slug).trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(identifier)) return res.status(404).json({ error: 'Article not found.' });
  try {
    // Public links normally use slugs, but older feeds stored the article UUID
    // in their URL. Accept both forms without changing the public contract.
    const session = authenticated(req);
    const imageRequested = !req.path.startsWith('/api/admin/') && Object.hasOwn(req.query, 'image');
    const attachmentRequested = !req.path.startsWith('/api/admin/') && Object.hasOwn(req.query, 'attachment');
    const requestedPublic = imageRequested || attachmentRequested || queryValue(req.query.public).toLowerCase() === 'true'
      || queryValue(req.query.media).toLowerCase() === 'portal';
    const cmsUser = !requestedPublic && session?.kind === 'cms' && !(await tokenIsRevoked(session, { proofJti: req.sessionProof?.jti, requestId: req.requestId })) ? await getCmsUserById(session.id) : null;
    const isAdmin = Boolean(cmsUser && await hasAccess(cmsUser, 'content.news.manage'));
    const publicRequest = !isAdmin;
    const loadArticle = async () => {
      const item = await getNewsArticleBySlug(identifier);
      const found = item || (await getNewsArticles()).find(entry => entry.id === identifier);
      if (!found) return null;
      const isVisible = found.status === 'published' && found.published_at && new Date(found.published_at) <= new Date();
      return publicRequest && !isVisible ? null : found;
    };
    const loadPublicArticle = async () => {
      const found = await loadArticle();
      if (!found) return null;
      const [categories, author] = await Promise.all([getCategories(), found.author_id ? getCmsUserById(found.author_id) : null]);
      const decorated = await decorate(found, { categories, users: author ? [author] : [] }, true);
      const viewCounts = await getNewsViewCounts([found]);
      decorated.views_last_30_days = viewCounts.get(String(found.id)) ?? null;
      return toPublicNews(decorated);
    };
    if (imageRequested) {
      const found = await loadArticle();
      if (!found) return res.sendStatus(404);
      return await sendPublishedArticleImage(req, res, found, queryValue(req.query.image));
    }
    if (attachmentRequested) {
      const found = await loadArticle();
      if (!found) return res.sendStatus(404);
      return await sendPublishedArticleAttachment(req, res, found, queryValue(req.query.attachment));
    }
    const article = publicRequest
      ? await cacheService.getOrSetNegative('news-article-public', `portal-media:${identifier}`, loadPublicArticle, 600, 45)
      : await loadArticle();
    if (!article) return res.status(404).json({ error: 'Article not found.' });
    if (publicRequest && requestedPublic) publicCacheHeaders(res, 'news-article-public', 30);
    else res.set('Cache-Control', 'no-store, max-age=0');
    res.json(publicRequest ? article : await decorate(article));
  } catch (error) {
    console.error(JSON.stringify({ event: 'public_news_article', request_id: req.requestId || null, message: error?.message || 'unknown error' }));
    res.status(503).json({ error: 'News is temporarily unavailable.' });
  }
});

app.post("/api/news", admin, permission('content.news.manage'), async (req, res) => {
  if (!validateArticle(req.body, res)) return;
  const categories = await getCategories();
  if (req.body.category_id && !categories.some((category) => category.id === req.body.category_id)) {
    return res.status(422).json({ error: "The selected category does not exist." });
  }
  const article = await createNewsArticle(req.body, req.admin.id);
  await markAiContentPublished(req.body, article, req.admin.id);
  await invalidatePublicNewsCaches();
  kickNewsletterForPublishedArticle(article);
  res.status(201).json(await decorate(article));
});

app.post("/api/news/drafts", admin, permission('content.news.manage'), async (req, res) => {
  const body = { ...req.body, status: 'draft' };
  if (!validateDraft(body, res)) return;
  try {
    const categories = await getCategories();
    if (body.category_id && !categories.some((category) => category.id === body.category_id)) {
      return res.status(422).json({ error: "The selected category does not exist." });
    }
    const article = await createNewsArticle(body, req.admin.id);
    await linkAiContentDraft(req.body, article, req.admin.id);
    await invalidatePublicNewsCaches();
    res.status(201).json(await decorate(article));
  } catch (error) {
    const status = dependencyUnavailable(error) ? 503 : 500;
    logApiFailure(req, 'news_draft_create', error, status);
    res.status(status).json({
      error: status === 503 ? 'SERVICE_UNAVAILABLE' : 'INTERNAL_SERVER_ERROR',
      message: status === 503 ? 'The news service is temporarily unavailable.' : 'Unable to create news draft.',
      request_id: req.requestId || null,
    });
  }
});

app.put("/api/news/:id", admin, permission('content.news.manage'), async (req, res) => {
  if (!validateArticle(req.body, res)) return;
  const categories = await getCategories();
  if (req.body.category_id && !categories.some((category) => category.id === req.body.category_id)) {
    return res.status(422).json({ error: "The selected category does not exist." });
  }
  const article = await updateNewsArticle(req.params.id, req.body);
  if (!article) return res.status(404).json({ error: "Article not found." });
  await markAiContentPublished(req.body, article, req.admin.id);
  await invalidatePublicNewsCaches();
  kickNewsletterForPublishedArticle(article);
  res.json(await decorate(article));
});

app.patch("/api/news/:id/draft", admin, permission('content.news.manage'), async (req, res) => {
  const body = { ...req.body, status: 'draft', published_at: null };
  if (!validateDraft(body, res)) return;
  const categories = await getCategories();
  if (body.category_id && !categories.some((category) => category.id === body.category_id)) {
    return res.status(422).json({ error: "The selected category does not exist." });
  }
  const expectedVersion = body.autosave_version === undefined || body.autosave_version === null || body.autosave_version === ''
    ? null
    : Number(body.autosave_version);
  if (expectedVersion !== null && (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0)) {
    return res.status(422).json({ error: 'The draft revision is invalid.' });
  }
  try {
    const article = await updateNewsArticle(req.params.id, body, { expectedVersion, draftOnly: true });
    if (!article) return res.status(404).json({ error: "Article not found." });
    await linkAiContentDraft(req.body, article, req.admin.id);
    await invalidatePublicNewsCaches();
    res.json(await decorate(article));
  } catch (error) {
    if (['DRAFT_CONFLICT', 'ARTICLE_PUBLISHED'].includes(error.code)) return res.status(409).json({ error: error.message, code: error.code });
    console.error('Draft autosave failed:', error.message);
    res.status(500).json({ error: 'The draft could not be saved.' });
  }
});

app.delete("/api/news/:id", admin, permission('content.news.manage'), async (req, res) => {
  await deleteNewsArticle(req.params.id);
  await invalidatePublicNewsCaches();
  res.status(204).end();
});

app.post("/api/news/bulk", admin, permission('content.news.manage'), async (req, res) => {
  try {
    const { ids, action } = req.body || {};
    if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: "Select at least one article" });
    if (!['delete', 'published', 'draft'].includes(action)) return res.status(400).json({ error: "Unsupported bulk action" });
    if (action === 'published') {
      // The editor refuses to publish without these; bulk publishing must too.
      const incomplete = (await getNewsArticles()).filter(item => ids.includes(item.id) && item.status !== 'published'
        && ['title', 'excerpt', 'content'].some(field => !String(item[field] || '').trim()));
      if (incomplete.length) return res.status(422).json({ error: `Add a title, excerpt and content before publishing: ${incomplete.slice(0, 3).map(item => item.title?.trim() || 'Untitled draft').join(', ')}${incomplete.length > 3 ? ` and ${incomplete.length - 3} more` : ''}.` });
    }
    const count = await bulkUpdateNewsArticles(ids, action);
    await invalidatePublicNewsCaches();
    res.json({ count });
  } catch (e) {
    console.error('Bulk news update failed:', e.message);
    res.status(500).json({ error: 'The news update could not be completed.' });
  }
});

// -- CMS Categories --
app.get("/api/categories", async (req, res) => {
  try {
    const categories = await cacheService.getOrSetStale('categories-public', 'public', async () => {
      const connectionString = getActiveDatabaseConnectionOptions('database')?.connectionString;
      const dataApiRows = await getDataApiCategories(connectionString).catch(() => {
        console.warn(JSON.stringify({ event: 'supabase_category_read_failed', request_id: req.requestId }));
        return null;
      });
      return (dataApiRows ?? await getCategories()).map(toPublicCategory).filter(Boolean);
    }, { ttlSeconds: 300, staleSeconds: 900 });
    publicCacheHeaders(res, 'categories-public', 300);
    res.json(categories);
  } catch (error) {
    logApiFailure(req, 'categories_lookup', error, 503);
    res.set({ 'Cache-Control': 'no-store', 'Retry-After': '2' }).status(503)
      .json({ error: 'Categories are temporarily unavailable.', request_id: req.requestId });
  }
});

app.get("/api/popular-services", async (req, res) => {
  const requestedLimit = Number(queryValue(req.query.limit, '3'));
  if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 6) {
    return res.status(400).json({ error: 'The limit must be an integer between 1 and 6.' });
  }
  try {
    const services = await cacheService.getOrSetStale(
      'popular-services-public',
      String(requestedLimit),
      async () => (await getPopularServices(requestedLimit)).map(toPublicPopularService).filter(Boolean),
      { ttlSeconds: 300, staleSeconds: 900 },
    );
    publicCacheHeaders(res, 'popular-services-public', 300);
    res.json(services);
  } catch (error) {
    console.error('Popular services lookup failed:', error.message);
    res.status(503).json({ error: 'Popular services are temporarily unavailable.' });
  }
});

const auditDirectoryAction = async (req, action, targetId, previousValue, nextValue) => {
  const db = await getPostgresRuntime('database');
  await audit(db, req.admin.id, action, 'government_official_assignment', targetId, previousValue, nextValue);
};

// Structured assignments use UUID-like IDs. Older CMS payloads can still
// contain a stable legacy key such as `legacy:mayor:0`; those keys are
// resolved to the structured assignment by the repository before use.
const safeOfficialId = value => typeof value === 'string' && /^(?:[a-zA-Z0-9-]{1,128}|legacy:[a-zA-Z][a-zA-Z0-9]*:[0-9]{1,6})$/.test(value) ? value : null;

app.get('/api/officials/directory', async (req, res) => {
  try {
    const status = ['all', 'current', 'previous', 'future', 'unknown'].includes(req.query.status) ? req.query.status : 'all';
    const barangayId = typeof req.query.barangay === 'string' && /^[a-z0-9-]{1,120}$/i.test(req.query.barangay) ? req.query.barangay : null;
    const cacheKey = JSON.stringify({ status, barangayId });
    const directory = await cacheService.getOrSetStale('officials-directory-public', cacheKey, async () => toPublicOfficialsDirectory(await getOfficialDirectory(sanitizeOfficials(await getOfficials()) || {}, { status, barangayId })), { ttlSeconds: 300, staleSeconds: 900 });
    publicCacheHeaders(res, 'officials-directory-public', 300);
    res.json(directory);
  } catch (error) { console.error('Official directory lookup failed:', error.message); res.status(503).json({ error: 'Officials are temporarily unavailable.' }); }
});

app.get('/api/officials', async (req, res) => {
  try {
    const content = await cacheService.getOrSetStale('officials-public', 'public', async () => {
    const content = await decorateLegacyOfficials(sanitizeOfficials(await getOfficials()) || {});
    const groups = ['mayor', 'viceMayor', 'abcPresident', 'sbMembers', 'punongBarangays', 'deptHeads'];
    const refreshPhoto = async (person) => {
      if (!person?.photo || !/^https?:\/\//i.test(person.photo)) return person;
      try {
        const url = new URL(person.photo);
        const marker = '/media/';
        const index = url.pathname.indexOf(marker);
        if (index < 0) return person;
        return { ...person, photo: await createDownloadUrl(url.pathname.slice(index + 1)) };
      } catch { return person; }
    };
    const refreshStoredPhoto = async (person) => {
      if (!person?.photo || !/^media\/[a-zA-Z0-9_\/-]+\.(?:jpg|png|webp)$/i.test(person.photo)) return refreshPhoto(person);
      try { return { ...person, photo: await createDownloadUrl(person.photo) }; }
      catch { return { ...person, photo: '' }; }
    };
    for (const group of groups) {
      if (Array.isArray(content[group])) content[group] = await Promise.all(content[group].map(refreshStoredPhoto));
      else if (content[group]) content[group] = await refreshStoredPhoto(content[group]);
    }
    if (Array.isArray(content.directory?.items)) content.directory.items = await Promise.all(content.directory.items.map(refreshStoredPhoto));
    return toPublicOfficials(content);
    }, { ttlSeconds: 300, staleSeconds: 900 });
    publicCacheHeaders(res, 'officials-public', 300);
    res.json(content);
  } catch (error) { console.error('Officials lookup failed:', error.message); res.status(503).json({ error: 'Officials are temporarily unavailable.' }); }
});
app.put('/api/officials', admin, permission('directory.manage'), async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object') return res.status(422).json({ error: 'Invalid officials content.' });
    // `directory` is a read model added to GET responses.  It is never stored
    // back into the legacy CMS document or treated as editor input.
    const { directory: _directory, ...submitted } = req.body;
    const previous = sanitizeOfficials(await getOfficials()) || {};
    const saved = await saveOfficials(sanitizeOfficials(submitted));
    await syncLegacyOfficials(saved, req.admin.id);
    await auditDirectoryAction(req, 'OFFICIAL_DIRECTORY_UPDATED', 'officials', previous, saved);
    await cacheService.invalidate('officials-public');
    await cacheService.invalidate('officials-directory-public');
    res.json(await decorateLegacyOfficials(saved));
  }
  catch (error) { console.error('Officials update failed:', error.message); res.status(500).json({ error: 'Officials could not be updated.' }); }
});

app.get('/api/admin/officials/data-quality', admin, permission('directory.manage'), async (req, res) => {
  try { res.json(await officialsDataQuality()); }
  catch (error) { console.error('Officials data-quality lookup failed:', error.message); res.status(503).json({ error: 'Officials data quality is temporarily unavailable.' }); }
});
app.post('/api/admin/official-assignments', admin, permission('directory.manage'), async (req, res) => {
  try {
    const official = await createHistoricalOfficeAssignment(req.body || {}, req.admin.id);
    await auditDirectoryAction(req, 'HISTORICAL_OFFICIAL_ASSIGNMENT_CREATED', official.id, null, official);
    res.status(201).json(official);
  } catch (error) { console.error('Historical official assignment creation failed:', error.message); res.status(422).json({ error: safeClientError(error, 'The historical assignment could not be created.') }); }
});
app.get('/api/admin/official-assignments/:id/matches', admin, permission('directory.manage'), async (req, res) => {
  try {
    const assignmentId = safeOfficialId(req.params.id); if (!assignmentId) return res.status(422).json({ error: 'Invalid official assignment.' });
    const year = Number(req.query.year); if (!Number.isInteger(year)) return res.status(422).json({ error: 'Enter a valid election year before searching.' });
    res.json(await findElectionMatches(assignmentId, { year }));
  } catch (error) { console.error('BetterGov match search failed:', error.message); const status = [400, 404, 409, 422].includes(Number(error?.status)) ? error.status : 502; res.status(status).json({ error: safeClientError(error, 'Election records are temporarily unavailable.') }); }
});
app.post('/api/admin/official-assignments/:id/connect', admin, permission('directory.manage'), async (req, res) => {
  try {
    const assignmentId = safeOfficialId(req.params.id);
    const { person_id: personId, contest_id: contestId, year } = req.body || {};
    if (!assignmentId || typeof personId !== 'string' || personId.length > 128 || typeof contestId !== 'string' || contestId.length > 255 || !Number.isInteger(Number(year))) return res.status(422).json({ error: 'Choose a valid BetterGov election record.' });
    const previous = await getOfficeholder(assignmentId);
    const official = await connectElectionRecord(assignmentId, { personId, contestId, year: Number(year) }, req.admin.id);
    await auditDirectoryAction(req, 'BETTERGOV_RECORD_CONNECTED', assignmentId, previous, official);
    res.json(official);
  } catch (error) { console.error('BetterGov record connect failed:', error.message); const status = [400, 404, 409, 422].includes(Number(error?.status)) ? error.status : 422; res.status(status).json({ error: safeClientError(error, 'The election record could not be connected.') }); }
});
app.post('/api/admin/official-assignments/:id/refresh', admin, permission('directory.manage'), async (req, res) => {
  try {
    const assignmentId = safeOfficialId(req.params.id); if (!assignmentId) return res.status(422).json({ error: 'Invalid official assignment.' });
    const previous = await getOfficeholder(assignmentId);
    const refreshed = await refreshElectionRecord(assignmentId);
    await auditDirectoryAction(req, refreshed.review_required ? 'BETTERGOV_UPDATE_REVIEW_REQUIRED' : 'BETTERGOV_RECORD_REFRESHED', assignmentId, previous, refreshed.official);
    res.json(refreshed);
  } catch (error) { console.error('BetterGov refresh failed:', error.message); const status = [400, 404, 409, 422].includes(Number(error?.status)) ? error.status : 502; res.status(status).json({ error: safeClientError(error, 'Election data could not be refreshed.') }); }
});
app.post('/api/admin/official-assignments/:id/disconnect', admin, permission('directory.manage'), async (req, res) => {
  try {
    const assignmentId = safeOfficialId(req.params.id); if (!assignmentId) return res.status(422).json({ error: 'Invalid official assignment.' });
    const previous = await getOfficeholder(assignmentId);
    const official = await disconnectElectionRecord(assignmentId);
    await auditDirectoryAction(req, 'BETTERGOV_RECORD_DISCONNECTED', assignmentId, previous, official);
    res.json(official);
  } catch (error) { console.error('BetterGov disconnect failed:', error.message); const status = [400, 404, 409, 422].includes(Number(error?.status)) ? error.status : 422; res.status(status).json({ error: safeClientError(error, 'The election record could not be disconnected.') }); }
});
app.post('/api/admin/official-assignments/:id/reject', admin, permission('directory.manage'), async (req, res) => {
  try {
    const assignmentId = safeOfficialId(req.params.id);
    const { person_id: personId, contest_id: contestId, year } = req.body || {};
    if (!assignmentId || typeof personId !== 'string' || personId.length > 128 || typeof contestId !== 'string' || contestId.length > 255 || !Number.isInteger(Number(year))) return res.status(422).json({ error: 'Choose a valid BetterGov election record.' });
    const previous = await getOfficeholder(assignmentId);
    const official = await rejectElectionRecord(assignmentId, { personId, contestId, year: Number(year) }, req.admin.id);
    await auditDirectoryAction(req, 'BETTERGOV_MATCH_REJECTED', assignmentId, previous, official);
    res.json(official);
  } catch (error) { console.error('BetterGov match rejection failed:', error.message); const status = [400, 404, 409, 422].includes(Number(error?.status)) ? error.status : 422; res.status(status).json({ error: safeClientError(error, 'The match could not be rejected.') }); }
});
app.get('/api/barangays', async (req, res) => {
  try {
    const decorated = await cacheService.getOrSetStale('barangays-public-v3', 'public', async () => {
    const records = sanitizeBarangays(await getBarangays());
    const psgcReferences = await getLocalGetafePsgc();
    const psgcByName = new Map(psgcReferences.map(item => [normalizePsgcName(item.name), item]));
    const psgcByCode = new Map(psgcReferences.filter(item => item.psgcCode).map(item => [String(item.psgcCode), item]));
    const publicRecords = await Promise.all(records.map(async (rawItem) => {
      const psgcReference = (rawItem.psgcCode && psgcByCode.get(String(rawItem.psgcCode))) || psgcByName.get(normalizePsgcName(rawItem.name));
      const item = enrichWithPsgc(rawItem, psgcReference);
      return ({
      ...item,
      slug: item.slug || item.id,
      more_information: item.more_information || '',
      latitude: item.coords?.lat ?? null,
      longitude: item.coords?.lng ?? null,
      punong_barangay: item.captain || '',
      cover_image: /^media\/[a-zA-Z0-9_\/-]+\.(?:jpg|png|webp)$/i.test(item.cover_image || '')
        ? await createDownloadUrl(item.cover_image)
        : item.cover_image || '',
      captainPhoto: /^media\/[a-zA-Z0-9_\/-]+\.(?:jpg|png|webp)$/i.test(item.captainPhoto || '')
        ? await createDownloadUrl(item.captainPhoto)
        : item.captainPhoto || '',
    })}));
    return toPublicBarangays(publicRecords);
    }, { ttlSeconds: 300, staleSeconds: 900 });
    publicCacheHeaders(res, 'barangays-public-v3', 60);
    res.json(decorated);
  } catch (error) { console.error('Barangays lookup failed:', error.message); res.status(503).json({ error: 'Barangays are temporarily unavailable.' }); }
});
app.post('/api/admin/psgc/sync', admin, permission('directory.manage'), async (req, res) => {
  const result = await syncGetafePsgc({ force: true });
  if (!result.synced) return res.status(502).json({ error: result.error, requestedVersion: result.requestedVersion, activeVersion: result.activeVersion });
  return res.json({ synced: true, source: 'PSA official release workbook', version: result.version, requestedVersion: result.requestedVersion, activeVersion: result.activeVersion, recordCount: result.recordCount });
});
app.put('/api/barangays', admin, permission('directory.manage'), async (req, res) => {
  try {
    if (!Array.isArray(req.body)) return res.status(422).json({ error: 'Invalid barangays content.' });
    const aiGenerations = new Map(req.body.filter(item => item && item.ai_generation_id).map(item => [String(item.id), String(item.ai_generation_id)]));
    const saved = sanitizeBarangays(req.body);
    await saveBarangays(saved);
    const aiPool = await getCmsPool();
    for (const item of saved) {
      const generationId = aiGenerations.get(String(item.id));
      let linked = [];
      if (generationId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(generationId)) {
        [linked] = await aiPool.execute(`UPDATE ai_content_generations SET published_article_id=?,publication_status='published',reviewed_at=COALESCE(reviewed_at,CURRENT_TIMESTAMP),published_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? RETURNING id`, [`barangay:${item.id}`, generationId, req.admin.id]);
      } else {
        [linked] = await aiPool.execute(`UPDATE ai_content_generations SET publication_status='published',reviewed_at=COALESCE(reviewed_at,CURRENT_TIMESTAMP),published_at=CURRENT_TIMESTAMP WHERE published_article_id=? AND publication_status<>'published' RETURNING id`, [`barangay:${item.id}`]);
      }
      if (linked.length) await aiPool.execute(`INSERT INTO ai_audit_logs (id,user_id,action,module_key,details,ip_address) VALUES (?,?,'ai.content.published',NULL,?::jsonb,?)`, [crypto.randomUUID(), req.admin.id, JSON.stringify({ source: 'barangay_profile', barangayId: String(item.id), generationId: generationId || linked[0].id }), req.ip || '']);
    }
    await syncBarangayTerms(saved, req.admin.id);
    await auditDirectoryAction(req, 'BARANGAY_OFFICIAL_TERMS_UPDATED', 'barangays', null, saved.map(item => ({ id: item.id, captain: item.captain, termStart: item.termStart || null, termEnd: item.termEnd || null })));
    await cacheService.invalidate('barangays-public-v3');
    await cacheService.invalidate('officials-public');
    await cacheService.invalidate('officials-directory-public');
    res.set('Cache-Control', 'no-store, max-age=0');
    const decorated = await Promise.all(saved.map(async (item) => ({
      ...item,
      slug: item.slug || item.id,
      more_information: item.more_information || '',
      latitude: item.coords?.lat ?? null,
      longitude: item.coords?.lng ?? null,
      punong_barangay: item.captain || '',
      cover_image_path: item.cover_image || '',
      cover_image: /^media\/[a-zA-Z0-9_\/-]+\.(?:jpg|png|webp)$/i.test(item.cover_image || '')
        ? await createDownloadUrl(item.cover_image)
        : item.cover_image || '',
    })));
    res.json(decorated);
  }
  catch (error) { console.error('Barangays update failed:', error.message); res.status(500).json({ error: 'Barangays could not be updated.' }); }
});

app.get('/api/admin/barangays', admin, permission('directory.manage'), async (_req, res) => {
  try {
    const records = await getAdminBarangays();
    const decorated = await Promise.all(records.map(decorateAdminBarangay));
    res.set('Cache-Control', 'no-store, max-age=0').json(decorated);
  }
  catch (error) { console.error('Admin barangays lookup failed:', error.message); res.status(503).json({ error: 'Barangay records are temporarily unavailable.' }); }
});

async function decorateAdminBarangay(item) {
  const coverPath = item.cover_image || '';
  let coverImage = coverPath;
  if (/^media\/[a-zA-Z0-9_\/-]+\.(?:jpg|png|webp)$/i.test(coverPath)) {
    try { coverImage = await createDownloadUrl(coverPath); }
    catch (error) { console.error('Barangay image preview URL could not be created:', error.message); }
  }
  const captainPhotoPath = item.captainPhoto || '';
  let captainPhotoPreview = captainPhotoPath;
  if (/^media\/[a-zA-Z0-9_\/-]+\.(?:jpg|png|webp)$/i.test(captainPhotoPath)) {
    try { captainPhotoPreview = await createDownloadUrl(captainPhotoPath); }
    catch (error) { console.error('Barangay official photo preview URL could not be created:', error.message); }
  }
  return { ...item, cover_image_path: coverPath, cover_image: coverImage, captainPhoto_path: captainPhotoPath, captainPhoto_preview: captainPhotoPreview };
}

app.patch('/api/barangays/:id', admin, permission('directory.manage'), async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const { patch, version } = req.body || {};
    if (!id || id.length > 128 || !patch || typeof patch !== 'object' || Array.isArray(patch) || typeof version !== 'string' || !/^[a-f0-9]{64}$/i.test(version)) return res.status(422).json({ error: 'A barangay update and current record version are required.' });
    const allowed = new Set(['name','captain','captainPhoto','captainDetails','termStart','termEnd','population','description','more_information','coords','cover_image','cover_image_alt','researchData','ai_generation_id']);
    const keys = Object.keys(patch);
    if (!keys.length || keys.some(key => !allowed.has(key))) return res.status(422).json({ error: 'The barangay update contains unsupported fields.' });
    if (Object.hasOwn(patch, 'name') && (typeof patch.name !== 'string' || !patch.name.trim() || patch.name.trim().length > 120)) return res.status(422).json({ error: 'Enter a barangay name of 1 to 120 characters.' });
    if (Object.hasOwn(patch, 'captain') && (typeof patch.captain !== 'string' || patch.captain.trim().length > 160)) return res.status(422).json({ error: 'Enter a Punong Barangay name of up to 160 characters.' });
    if (Object.hasOwn(patch, 'captainPhoto') && (typeof patch.captainPhoto !== 'string' || patch.captainPhoto.length > 2048 || (patch.captainPhoto && !/^(?:https?:\/\/[^"'<>\s]+|\/(?!\/)[^"'<>\s]*|media\/[a-zA-Z0-9_\/-]+\.(?:jpg|png|webp))$/i.test(patch.captainPhoto)))) return res.status(422).json({ error: 'Choose a valid official photo.' });
    if (Object.hasOwn(patch, 'population') && patch.population !== '' && (!Number.isSafeInteger(Number(patch.population)) || Number(patch.population) < 0)) return res.status(422).json({ error: 'Population must be a non-negative whole number.' });
    const validDateOnly = value => { if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const date = new Date(`${value}T00:00:00Z`); return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value; };
    for (const field of ['termStart','termEnd']) if (Object.hasOwn(patch, field) && patch[field] && !validDateOnly(patch[field])) return res.status(422).json({ error: 'Barangay term dates must use valid calendar dates.' });
    if (Object.hasOwn(patch, 'coords') && patch.coords !== null && (!patch.coords || typeof patch.coords !== 'object' || Array.isArray(patch.coords) || !Number.isFinite(Number(patch.coords.lat)) || Number(patch.coords.lat) < -90 || Number(patch.coords.lat) > 90 || !Number.isFinite(Number(patch.coords.lng)) || Number(patch.coords.lng) < -180 || Number(patch.coords.lng) > 180)) return res.status(422).json({ error: 'Barangay coordinates must use valid WGS84 latitude and longitude.' });
    const safePatch = sanitizeBarangays([{ ...patch }])[0];
    if (Object.hasOwn(patch, 'name')) safePatch.name = patch.name.trim();
    if (Object.hasOwn(patch, 'captain')) safePatch.captain = patch.captain.trim();
    for (const key of ['more_information','captainDetails','cover_image','cover_image_alt','captainPhoto']) if (!Object.hasOwn(patch, key)) delete safePatch[key];
    delete safePatch.captainPhoto_path;
    delete safePatch.captainPhoto_preview;
    for (const [key, limit] of [['description', 5000],['more_information', 50000],['captainDetails', 10000],['cover_image_alt', 255]]) if (Object.hasOwn(patch, key) && (typeof patch[key] !== 'string' || patch[key].length > limit)) return res.status(422).json({ error: `The ${key.replaceAll('_',' ')} field is invalid or too long.` });
    if (Object.hasOwn(patch, 'researchData') && (!patch.researchData || typeof patch.researchData !== 'object' || Array.isArray(patch.researchData) || JSON.stringify(patch.researchData).length > 1_000_000)) return res.status(422).json({ error: 'Sourced profile data must be an object smaller than 1 MB.' });
    const geographic = patch.researchData?.geographic;
    if (geographic?.status === 'verified' && geographic.boundaryGeoJson && !validBarangayBoundary(geographic.boundaryGeoJson)) return res.status(422).json({ error: 'Publish a valid Polygon or MultiPolygon boundary in WGS84 coordinates.' });
    if (geographic?.coordinates && (!Number.isFinite(Number(geographic.coordinates.lat)) || Number(geographic.coordinates.lat) < -90 || Number(geographic.coordinates.lat) > 90 || !Number.isFinite(Number(geographic.coordinates.lng)) || Number(geographic.coordinates.lng) < -180 || Number(geographic.coordinates.lng) > 180)) return res.status(422).json({ error: 'Boundary coordinates must be valid WGS84 latitude and longitude.' });
    const updated = await patchBarangay(id, safePatch, version);
    if (typeof patch.ai_generation_id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(patch.ai_generation_id)) try {
      const aiPool = await getCmsPool();
      const [linked] = await aiPool.execute(`UPDATE ai_content_generations SET published_article_id=?,publication_status='published',reviewed_at=COALESCE(reviewed_at,CURRENT_TIMESTAMP),published_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? RETURNING id`, [`barangay:${updated.id}`, patch.ai_generation_id, req.admin.id]);
      if (linked.length) await aiPool.execute(`INSERT INTO ai_audit_logs (id,user_id,action,module_key,details,ip_address) VALUES (?,?,'ai.content.published',NULL,?::jsonb,?)`, [crypto.randomUUID(), req.admin.id, JSON.stringify({ source: 'barangay_profile', barangayId: String(updated.id), generationId: patch.ai_generation_id }), req.ip || '']);
    } catch (error) { console.error('Barangay AI publication link failed:', error.message); }
    try { await syncBarangayTerms([updated], req.admin.id); } catch (error) { console.error('Barangay official term sync failed:', error.message); }
    try { await auditDirectoryAction(req, 'BARANGAY_UPDATED', id, null, { fields: keys }); } catch (error) { console.error('Barangay update audit failed:', error.message); }
    await cacheService.invalidate('barangays-public-v3');
    await cacheService.invalidate('officials-public');
    await cacheService.invalidate('officials-directory-public');
    const decorated = { ...(await decorateAdminBarangay(updated)), slug: updated.slug || updated.id, more_information: updated.more_information || '', latitude: updated.coords?.lat ?? null, longitude: updated.coords?.lng ?? null, punong_barangay: updated.captain || '' };
    res.set('Cache-Control', 'no-store, max-age=0').json(decorated);
  } catch (error) { console.error('Barangay update failed:', error.message); res.status(error.status || 500).json({ error: error.status ? error.message : 'Barangay changes could not be saved.' }); }
});

function validBarangayBoundary(value) {
  if (!value || typeof value !== 'object') return false;
  if (value.type === 'Feature') return validBarangayBoundary(value.geometry);
  if (value.type === 'FeatureCollection') return Array.isArray(value.features) && value.features.length > 0 && value.features.length <= 100 && value.features.every(feature => feature?.type === 'Feature' && validBarangayBoundary(feature.geometry));
  if (!['Polygon','MultiPolygon'].includes(value.type) || !Array.isArray(value.coordinates)) return false;
  const polygons = value.type === 'Polygon' ? [value.coordinates] : value.coordinates;
  let positions = 0;
  for (const polygon of polygons) {
    if (!Array.isArray(polygon) || !polygon.length) return false;
    for (const ring of polygon) {
      if (!Array.isArray(ring) || ring.length < 4) return false;
      for (const position of ring) {
        if (!Array.isArray(position) || position.length < 2 || position.length > 3 || !position.every(Number.isFinite) || position[0] < -180 || position[0] > 180 || position[1] < -90 || position[1] > 90) return false;
        positions += 1;
      }
      const first = ring[0], last = ring.at(-1);
      if (first[0] !== last[0] || first[1] !== last[1]) return false;
    }
  }
  return positions <= 250_000;
}

app.post('/api/admin/barangays/boundary-drafts', admin, permission('directory.manage'), async (req, res) => {
  try {
    const { boundaries, versions } = req.body || {};
    if (!Array.isArray(boundaries) || !boundaries.length || boundaries.length > 200 || !versions || typeof versions !== 'object' || Array.isArray(versions)) return res.status(422).json({ error: 'Choose matched barangay boundaries to save as drafts.' });
    if (new Set(boundaries.map(item => String(item?.id || ''))).size !== boundaries.length) return res.status(422).json({ error: 'A barangay appears more than once in this boundary import.' });
    for (const boundary of boundaries) {
      if (!boundary || typeof boundary.id !== 'string' || boundary.id.length > 128 || typeof boundary.source !== 'string' || boundary.source.length > 255 || !Number.isFinite(Date.parse(boundary.importedAt)) || !validBarangayBoundary(boundary.geometry) || JSON.stringify(boundary.geometry).length > 20_000_000 || !/^[a-f0-9]{64}$/i.test(String(versions[boundary.id] || ''))) return res.status(422).json({ error: 'A boundary, geometry, or version is invalid.' });
    }
    const records = await saveBarangayBoundaryDrafts(boundaries, versions);
    await cacheService.invalidate('barangays-public-v3');
    try { await auditDirectoryAction(req, 'BARANGAY_BOUNDARIES_SAVED_AS_DRAFT', 'barangays', null, { count: boundaries.length, ids: boundaries.map(item => item.id) }); } catch (error) { console.error('Barangay boundary draft audit failed:', error.message); }
    res.set('Cache-Control', 'no-store, max-age=0').json(records);
  } catch (error) { console.error('Barangay boundary drafts save failed:', error.message); res.status(error.status || 500).json({ error: error.status ? error.message : 'Boundary drafts could not be saved.' }); }
});

app.post('/api/admin/barangays/boundaries/publish', admin, permission('directory.manage'), async (req, res) => {
  try {
    const { items } = req.body || {};
    if (!Array.isArray(items) || !items.length || items.length > 200) return res.status(422).json({ error: 'Select between 1 and 200 barangay boundary drafts to publish.' });
    if (new Set(items.map(item => String(item?.id || ''))).size !== items.length) return res.status(422).json({ error: 'A barangay appears more than once in this review.' });
    if (items.some(item => !item || typeof item.id !== 'string' || item.id.length > 128 || !/^[a-f0-9]{64}$/i.test(String(item.version || '')))) return res.status(422).json({ error: 'A selected barangay or review version is invalid. Reload the draft list and try again.' });

    const currentRecords = await getAdminBarangays();
    for (const item of items) {
      const current = currentRecords.find(record => String(record.id) === item.id);
      const geographic = current?.researchData?.geographic;
      if (!current || current._version !== item.version) return res.status(409).json({ error: `${current?.name || 'A selected barangay'} changed since this review was opened. Reload and review the latest draft.` });
      if (!geographic?.draftBoundaryGeoJson || !validBarangayBoundary(geographic.draftBoundaryGeoJson) || !String(geographic.draftBoundarySource || '').trim()) return res.status(422).json({ error: `${current.name} does not have a valid boundary draft and source ready to publish.` });
    }

    const updated = await publishBarangayBoundaryDrafts(items);
    await cacheService.invalidate('barangays-public-v3');
    for (const item of items) {
      try { await auditDirectoryAction(req, 'BARANGAY_BOUNDARY_PUBLISHED', item.id, null, { status: 'verified', bulk: true }); }
      catch (error) { console.error('Bulk barangay boundary publish audit failed:', error.message); }
    }
    const decorated = await Promise.all(updated.map(async record => ({ ...(await decorateAdminBarangay(record)), slug: record.slug || record.id })));
    res.set('Cache-Control', 'no-store, max-age=0').json(decorated);
  } catch (error) { console.error('Bulk barangay boundary publish failed:', error.message); res.status(error.status || 500).json({ error: error.status ? error.message : 'The selected boundaries could not be published.' }); }
});

app.post('/api/admin/barangays/:id/boundary/publish', admin, permission('directory.manage'), async (req, res) => {
  try {
    const records = await getAdminBarangays();
    const current = records.find(item => String(item.id) === String(req.params.id));
    const geographic = current?.researchData?.geographic;
    if (!current) return res.status(404).json({ error: 'Barangay not found.' });
    if (req.body?.version !== current._version) return res.status(409).json({ error: 'This boundary changed since you reviewed it. Reload the barangay and review the latest draft.' });
    if (!geographic?.draftBoundaryGeoJson || !validBarangayBoundary(geographic.draftBoundaryGeoJson)) return res.status(422).json({ error: 'Review and save a valid boundary draft before publishing.' });
    if (!String(geographic.draftBoundarySource || '').trim()) return res.status(422).json({ error: 'Add the boundary source before publishing this draft.' });
    const publishedAt = new Date().toISOString();
    const nextGeographic = { ...geographic, boundaryGeoJson: geographic.draftBoundaryGeoJson, source: geographic.draftBoundarySource || geographic.source || '', sourceAttributes: geographic.draftBoundarySourceAttributes || geographic.sourceAttributes || {}, status: 'verified', mapVisible: true, lastVerifiedAt: publishedAt.slice(0, 10), publishedAt };
    delete nextGeographic.draftBoundaryGeoJson; delete nextGeographic.draftBoundarySource; delete nextGeographic.draftBoundarySourceAttributes; delete nextGeographic.draftBoundaryImportedAt;
    const updated = await patchBarangay(current.id, { researchData: { ...current.researchData, geographic: nextGeographic } }, current._version);
    try { await auditDirectoryAction(req, 'BARANGAY_BOUNDARY_PUBLISHED', current.id, { status: geographic.status, source: geographic.source || '' }, { status: 'verified', source: nextGeographic.source }); } catch (error) { console.error('Barangay boundary publish audit failed:', error.message); }
    await cacheService.invalidate('barangays-public-v3');
    res.set('Cache-Control', 'no-store, max-age=0').json({ ...(await decorateAdminBarangay(updated)), slug: updated.slug || updated.id });
  } catch (error) { console.error('Barangay boundary publish failed:', error.message); res.status(error.status || 500).json({ error: error.status ? error.message : 'Boundary could not be published.' }); }
});

app.post('/api/admin/barangays/:id/boundary-draft/discard', admin, permission('directory.manage'), async (req, res) => {
  try {
    const records = await getAdminBarangays();
    const current = records.find(item => String(item.id) === String(req.params.id));
    const geographic = current?.researchData?.geographic;
    if (!current) return res.status(404).json({ error: 'Barangay not found.' });
    if (req.body?.version !== current._version) return res.status(409).json({ error: 'This boundary changed since you reviewed it. Reload the barangay and review the latest draft.' });
    if (!geographic?.draftBoundaryGeoJson) return res.status(409).json({ error: 'This barangay has no boundary draft to discard.' });
    const nextGeographic = { ...geographic };
    delete nextGeographic.draftBoundaryGeoJson; delete nextGeographic.draftBoundarySource; delete nextGeographic.draftBoundarySourceAttributes; delete nextGeographic.draftBoundaryImportedAt;
    nextGeographic.status = geographic.boundaryGeoJson ? 'verified' : 'draft';
    const updated = await patchBarangay(current.id, { researchData: { ...current.researchData, geographic: nextGeographic } }, current._version);
    try { await auditDirectoryAction(req, 'BARANGAY_BOUNDARY_DRAFT_DISCARDED', current.id, { status: geographic.status }, { status: nextGeographic.status }); } catch (error) { console.error('Barangay boundary discard audit failed:', error.message); }
    await cacheService.invalidate('barangays-public-v3');
    res.set('Cache-Control', 'no-store, max-age=0').json({ ...(await decorateAdminBarangay(updated)), slug: updated.slug || updated.id });
  } catch (error) { console.error('Barangay boundary draft discard failed:', error.message); res.status(error.status || 500).json({ error: error.status ? error.message : 'Boundary draft could not be discarded.' }); }
});

app.post("/api/categories", admin, permission('content.categories.manage'), async (req, res) => {
  const name = req.body.name?.trim();
  if (!name) return res.status(422).json({ error: "A category name is required." });
  const all = await getCategories();
  if (all.some((c) => c.name.toLowerCase() === name.toLowerCase()))
    return res.status(409).json({ error: "That category already exists." });

  const item = await createCategory(name, req.body.slug);
  await cacheService.invalidate('categories-public');
  await cacheService.invalidate('news-public');
  res.status(201).json(item);
});

app.put("/api/categories/:id", admin, permission('content.categories.manage'), async (req, res) => {
  const name = req.body.name?.trim();
  if (!name) return res.status(422).json({ error: "A category name is required." });

  const item = await updateCategory(req.params.id, name, req.body.slug);
  if (!item) return res.status(404).json({ error: "Category not found." });
  await cacheService.invalidate('categories-public');
  await cacheService.invalidate('news-public');
  res.json(item);
});

app.delete("/api/categories/:id", admin, permission('content.categories.manage'), async (req, res) => {
  const articles = await getNewsArticles();
  if (articles.some((n) => n.category_id === req.params.id))
    return res.status(409).json({ error: "This category is used by an article." });

  await deleteCategory(req.params.id);
  await cacheService.invalidate('categories-public');
  await cacheService.invalidate('news-public');
  res.status(204).end();
});

registerDestinationRoutes(app, { admin, permission });
registerDepartmentRoutes(app, { admin, permission });
registerManagedContentRoutes(app, { admin, permission });
registerEmergencyRoutes(app, { admin, permission });
registerSearchRoutes(app, { admin, permission, permissionAny });
registerWebsiteAnalyticsRoutes(app, { admin, permission });
registerCivicTechRoutes(app);
registerCalendarRoutes(app, { admin });
registerIntegrationHubRoutes(app, { admin, permission });
installExternalApiRoutes(app, { admin, permission, permissionAny });

// -- CMS Media --
const mediaImageTypes = IMAGE_MEDIA_TYPES;
app.post('/api/media/folders', admin, permission('content.media.manage'), mediaWriteRoute(async (req, res) => {
  const key = newMediaFolderKey(req.body?.parent, req.body?.name, config.get('storage.prefix'));
  if (!key) return res.status(422).json({ error: 'Enter a folder name of 1–100 characters without slashes, control characters, or a final dot. The name .folder is reserved.' });
  if (storageLocation().provider !== 'azure') return res.status(409).json({ error: 'Folder creation requires Azure storage.' });
  res.set('Cache-Control', 'private, no-store');
  try {
    await createAzureMediaFolder(key);
    res.status(201).json({ folder: key });
  } catch {
    res.status(503).json({ error: 'Could not create this folder. Try again.' });
  }
}));
app.get('/api/media/folders', admin, permission('content.media.manage'), async (req, res) => {
  const root = config.get('storage.prefix');
  const folder = req.query.folder ?? root;
  const cursor = req.query.cursor;
  const opened = req.query.folder !== undefined;
  const kind = req.query.kind || 'images';
  const location = storageLocation();
  if (!isMediaFolderKey(folder, root) || !['images', 'videos', 'documents', 'all', 'featured'].includes(kind)) return res.status(422).json({ error: 'Invalid media folder.' });
  res.set('Cache-Control', 'private, no-store');
  try {
    const prefix = folder + '/';
    const validFile = key => validateObjectKey(key) && key.startsWith(prefix) && !key.slice(prefix.length).includes('/');
    const accepts = type => kind === 'all' || (kind === 'videos' ? type.startsWith('video/') : kind === 'featured'
      ? mediaImageTypes.has(type) || type.startsWith('video/')
      : kind === 'images' ? mediaImageTypes.has(type) : DOCUMENT_MEDIA_TYPES.has(type));
    let folders, items, next, rootFiles;
    if (location.provider === 'azure') {
      const page = await listAzureMediaFolder(prefix, cursor || undefined);
      folders = page.folders.filter(key => isMediaFolderKey(key, root));
      const files = page.files.filter(blob => validFile(blob.name) && accepts(blob.properties.contentType));
      rootFiles = !opened && files.length > 0;
      next = page.next;
      items = opened ? await Promise.all(files.map(async blob => {
        const record = await getMediaByStorageIdentity('azure', location.bucket, blob.name);
        if (record ? record.status !== 'active' : !Object.hasOwn(MEDIA_EXTENSIONS, blob.properties.contentType)) return null;
        return {
          ...record, storage_path: blob.name, content_type: blob.properties.contentType,
          original_filename: record?.original_filename || blob.name.split('/').at(-1),
          preview_url: await createDownloadUrl(blob.name, location.bucket),
        };
      })) : [];
    } else {
      if (location.provider !== 'local') throw new Error('Media provider unavailable.');
      const offset = cursor === undefined ? 0 : Number(cursor);
      if (!Number.isSafeInteger(offset) || offset < 0) return res.status(422).json({ error: 'Invalid media page.' });
      const paths = new Map();
      for (const record of await getMedia()) {
        const key = record.storage_path;
        if (record.status !== 'active' || !validateObjectKey(key) || !key.startsWith(prefix)
            || record.storage_provider !== location.provider || record.storage_bucket !== (location.bucket || 'local')) continue;
        const rest = key.slice(prefix.length);
        const slash = rest.indexOf('/');
        if (slash >= 0) paths.set(prefix + rest.slice(0, slash), null);
        else if (accepts(record.content_type)) paths.set(key, record);
      }
      rootFiles = !opened && [...paths.values()].some(Boolean);
      const entries = [...paths].filter(([, record]) => opened || !record).sort(([a], [b]) => a.localeCompare(b));
      const page = entries.slice(offset, offset + 40);
      folders = page.filter(([, record]) => !record).map(([key]) => key);
      items = await Promise.all(page.filter(([, record]) => record).map(async ([key, record]) =>
        ({ ...record, preview_url: await createDownloadUrl(key) })));
      next = offset + 40 < entries.length ? String(offset + 40) : null;
    }
    res.json({ root, folder, provider: location.provider, folders, rootFiles, items: items.filter(Boolean), next });
  } catch {
    res.status(503).json({ error: 'Could not load this media folder. Try again.' });
  }
});

app.post('/api/media/register', admin, permission('content.media.manage'), async (req, res) => {
  const key = req.body?.key;
  const root = config.get('storage.prefix');
  const location = storageLocation();
  if (location.provider !== 'azure') return res.status(409).json({ error: 'Azure is not the active media provider.' });
  if (!validateObjectKey(key) || !key.startsWith(root + '/')) return res.status(422).json({ error: 'Invalid media key.' });
  res.set('Cache-Control', 'private, no-store');
  try {
    const metadata = await getObjectMetadata(key, location.bucket);
    if (!metadata) return res.status(404).json({ error: 'This image is no longer in the folder.' });
    const existing = await getMediaByStorageIdentity('azure', location.bucket, key);
    if (existing?.status === 'active') return res.json({ ...existing, preview_url: await createDownloadUrl(key, location.bucket) });
    const size = Number(metadata.ContentLength);
    const type = metadata.ContentType;
    const limit = mediaUploadLimit(type, config.get('storage.maxUploadMb') * 1024 * 1024, config.get('storage.maxVideoUploadMb') * 1024 * 1024);
    const signature = Object.hasOwn(MEDIA_EXTENSIONS, type) && Number.isSafeInteger(size) && size > 0
      && size <= limit ? await readAzureMediaVersion(key, size, metadata.ETag) : null;
    if (!signature || !mediaSignatureMatches(signature, type)) {
      return res.status(422).json({ error: 'This blob is not a supported media file within the size limit.' });
    }
    const item = await registerAzureMedia({ key, bucket: location.bucket, contentType: type, size, uploadedBy: req.admin.id });
    if (!item || item.status !== 'active') return res.status(409).json({ error: 'This key conflicts with another media record. Verify its migration before registering it.' });
    res.json({ ...item, preview_url: await createDownloadUrl(key, location.bucket) });
  } catch {
    res.status(503).json({ error: 'Could not register this media file. Try again.' });
  }
});

app.get("/api/media", admin, permission('content.media.manage'), async (req, res) => {
  try {
    const page = await getMediaPage({
      page: req.query.page,
      limit: req.query.limit,
      search: req.query.search,
      usage: req.query.usage,
      sort: req.query.sort,
    });
    const activeLocation = storageLocation();
    const activeBucket = activeLocation.bucket || 'local';
    const decoratedMedia = await Promise.all(page.items.map(async (m) => {
      const result = {
        ...m,
        storage_provider: m.storage_provider || (m.storage_bucket === activeBucket ? activeLocation.provider : 'legacy'),
        preview_url: null,
        preview_status: 'unknown',
        storage_status: 'unknown',
      };
      if (result.storage_provider !== activeLocation.provider || m.storage_bucket !== activeBucket) {
        result.preview_status = 'provider_mismatch';
        result.storage_status = 'provider_mismatch';
        return result;
      }
      try {
        const metadata = await getObjectMetadata(m.storage_path, m.storage_bucket);
        if (!metadata) {
          result.preview_status = 'missing';
          result.storage_status = 'missing';
          return result;
        }
        result.preview_url = await createDownloadUrl(m.storage_path, m.storage_bucket);
        result.preview_status = result.preview_url ? 'available' : 'missing';
        result.storage_status = result.preview_url ? 'available' : 'missing';
        result.storage_size = metadata.ContentLength ?? metadata.contentLength ?? null;
        result.storage_last_modified = metadata.LastModified ?? metadata.lastModified ?? null;
      } catch (error) {
        const message = String(error.message || '');
        const quotaExceeded = /cap exceeded|download bandwidth|class\s+b/i.test(message);
        result.preview_status = error.code === 'STORAGE_UNAVAILABLE' ? 'storage_unavailable' : error.message === 'Invalid storage object key.' ? 'invalid' : quotaExceeded ? 'quota_exceeded' : 'unknown';
        result.storage_status = result.preview_status;
        console.warn(`Media preview check failed for ${m.id}:`, message);
      }
      return result;
    }));
    res.json({ items: decoratedMedia, pagination: page.pagination });
  } catch (error) {
    console.error('Media lookup failed:', error.message);
    res.status(503).json({ error: 'Media library is temporarily unavailable.' });
  }
});

app.post("/api/storage/upload-url", admin, permission('content.media.manage'), mediaWriteRoute(async (req, res) => {
  if (process.env.MEDIA_MIGRATION_FREEZE === 'true') return res.status(503).json({ error: 'Media writes are paused for Azure migration.' });
  if (!config.get('features.uploads')) return res.status(403).json({ error: 'File uploads are disabled.' });
  const filename = String(req.body.filename || '').trim();
  const contentType = String(req.body.contentType || '').trim().toLowerCase();
  const fileSize = Number(req.body.fileSize);
  const context = String(req.body.context || '');
  const checksumSha256 = String(req.body.checksumSha256 || '').trim().toLowerCase();

  if (!filename || !Number.isSafeInteger(fileSize) || fileSize <= 0) {
    return res.status(422).json({ error: "Filename, contentType, and fileSize are required." });
  }
  if (checksumSha256 && !/^[a-f0-9]{64}$/.test(checksumSha256)) {
    return res.status(422).json({ error: 'The file checksum is invalid.' });
  }
  const requestedStorage = storageLocation();
  const requestedStorageProvider = requestedStorage.provider;
  const requestedStorageBucket = requestedStorage.bucket || 'local';

  if (filename.length > 255 || /[\\/\0\r\n]/.test(filename)) {
    return res.status(422).json({ error: "Invalid filename." });
  }

  // Validate context and file
  if (context !== 'media' && context !== 'news' && context !== 'news-inline') {
    return res.status(422).json({ error: "Invalid upload context." });
  }

  const configuredAllowedTypes = config.get('storage.allowedTypes').split(',').map(type => type.trim()).filter(Boolean);
  const allowedTypes = context === 'news-inline'
    ? new Set(configuredAllowedTypes.filter(type => newsInlineMediaLimit(type) > 0))
    : new Set(configuredAllowedTypes.length === 3 && ['image/jpeg', 'image/png', 'image/webp'].every(type => configuredAllowedTypes.includes(type))
    ? MEDIA_TYPES : configuredAllowedTypes);
  if (!allowedTypes.has(contentType)) {
    return res.status(422).json({ error: 'This file type is not enabled for Media Library uploads.' });
  }
  const extension = filename.toLowerCase().split('.').pop();
  if (extension !== MEDIA_EXTENSIONS[contentType] && !(contentType === 'image/jpeg' && extension === 'jpeg')) {
    return res.status(422).json({ error: "The filename extension must match the content type." });
  }

  const defaultLimit = config.get('storage.maxUploadMb') * 1024 * 1024;
  const configuredLimit = requestedStorageProvider === 'azure'
    ? mediaUploadLimit(contentType, defaultLimit, config.get('storage.maxVideoUploadMb') * 1024 * 1024)
    : defaultLimit;
  const contextLimit = context === 'news-inline' ? newsInlineMediaLimit(contentType) : configuredLimit;
  if (context === 'news-inline' && !contextLimit) return res.status(415).json({ error: 'Choose JPEG, PNG, WebP, MP3, WAV, OGG, MP4, or WebM media.' });
  if (fileSize > Math.min(configuredLimit, contextLimit)) {
    return res.status(413).json({ error: 'File size exceeds the limit for this media type.' });
  }

  const folder = req.body.folder;
  if (folder !== undefined && (requestedStorageProvider !== 'azure' || !isMediaFolderKey(folder, config.get('storage.prefix')))) {
    return res.status(422).json({ error: 'Invalid Azure upload folder.' });
  }
  if (checksumSha256 && requestedStorageProvider !== 'azure') {
    const existing = await getMediaByChecksum(checksumSha256, requestedStorageProvider, requestedStorageBucket);
    if (existing) {
      return res.json({
        reused: true,
        media: {
          ...existing,
          preview_url: await createDownloadUrl(existing.storage_path, existing.storage_bucket),
        },
      });
    }
  }

  const ext = MEDIA_EXTENSIONS[contentType];
  const uuid = crypto.randomUUID();
  const date = new Date();
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');

  const storagePath = `${folder ?? `${config.get('storage.prefix')}/${yyyy}/${mm}`}/${uuid}.${ext}`;
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + config.get('storage.signedUrlMinutes') * 60000);
  try {
    await createPendingUpload({
      id: uuid, storagePath, storageProvider: requestedStorageProvider, storageBucket: requestedStorageBucket, originalFilename: filename, contentType, fileSize,
      uploadedBy: req.admin.id, context, expiresAt, createdAt, checksumSha256,
    });
    const uploadUrl = await createUploadUrl(storagePath, contentType, fileSize);
    res.json({
      uploadUrl,
      storagePath,
      checksumSha256,
      expiresIn: config.get('storage.signedUrlMinutes') * 60
    });
  } catch (error) {
    await deletePendingUpload(storagePath).catch(() => {});
    console.error('Error generating upload URL:', error);
    res.status(500).json({ error: "Failed to generate upload URL." });
  }
}));

app.put('/api/media/upload-proxy', admin, permission('content.media.manage'), express.raw({ type: MEDIA_TYPES, limit: `${config.get('storage.maxUploadMb')}mb` }), mediaWriteRoute(async (req, res) => {
  const storagePath = String(req.query.storagePath || '');
  const contentType = String(req.query.contentType || '');
  const validPath = storageLocation().provider === 'azure' ? isAzureMediaUploadPath : isMediaUploadPath;
  if (!validateObjectKey(storagePath) || !validPath(storagePath, config.get('storage.prefix')) || !Object.hasOwn(MEDIA_EXTENSIONS, contentType) || !Buffer.isBuffer(req.body)) return res.status(400).json({ error: 'Invalid upload request.' });
  if (!validateMediaUpload(req.body, contentType, config.get('storage.maxUploadMb') * 1024 * 1024)) return res.status(422).json({ error: 'The uploaded file is not a valid supported media file.' });
  // Authorization is outside the storage retry: a failed lookup must never
  // enter a retry that writes bytes without a validated upload grant.
  const location = storageLocation();
  const pending = await getPendingUpload(storagePath, req.admin.id, location.provider, location.bucket || 'local');
  if (!pending || pending.content_type !== contentType || Number(pending.file_size) !== req.body.length) return res.status(403).json({ error: 'Upload was not issued to this administrator or has expired.' });
  if (pending.context === 'news-inline' && (!newsInlineMediaLimit(contentType) || req.body.length > newsInlineMediaLimit(contentType))) {
    return res.status(422).json({ error: 'The inline news media type or size is not allowed.' });
  }
  try {
    await uploadObject(storagePath, req.body, contentType);
    res.sendStatus(200);
  } catch (error) {
    // Refresh the remote client once so a rotated B2 key or a transient
    // connection failure does not turn the browser upload into a dead end.
    try {
      await initializeStorage();
      await uploadObject(storagePath, req.body, contentType);
      res.sendStatus(200);
    } catch (retryError) {
      console.error('Proxy upload failed:', retryError.message);
      res.status(502).json({ error: 'Remote storage upload failed.' });
    }
  }
}));

app.post("/api/media/complete", admin, permission('content.media.manage'), mediaWriteRoute(async (req, res) => {
  if (process.env.MEDIA_MIGRATION_FREEZE === 'true') return res.status(503).json({ error: 'Media writes are paused for Azure migration.' });
  const storagePath = String(req.body.storagePath || '');
  const relatedRecordId = req.body.relatedRecordId || null;
  const requestedChecksum = String(req.body.checksumSha256 || '').trim().toLowerCase();

  const azureUpload = storageLocation().provider === 'azure';
  if (!storagePath || !validateObjectKey(storagePath) || (azureUpload
    ? !isAzureMediaUploadPath(storagePath, config.get('storage.prefix'))
    : !isMediaUploadPath(storagePath, config.get('storage.prefix')))) {
    return res.status(422).json({ error: "Invalid storage path." });
  }
  if (relatedRecordId && !/^[0-9a-f-]{36}$/i.test(String(relatedRecordId))) {
    return res.status(422).json({ error: "Invalid related record ID." });
  }
  if (requestedChecksum && !/^[a-f0-9]{64}$/.test(requestedChecksum)) {
    return res.status(422).json({ error: 'The file checksum is invalid.' });
  }

  const storageLocationInfo = storageLocation();
  const storageProviderName = storageLocationInfo.provider;
  const bucketName = storageLocationInfo.bucket || 'local';
  const isLocalStorage = storageIsLocal();

  // Guard against duplicate completion
  const existing = await getMediaByStorageIdentity(storageProviderName, bucketName, storagePath);
  if (existing) {
    if (existing.uploaded_by !== req.admin.id) return res.status(403).json({ error: "You do not own this upload." });
    await deletePendingUpload(storagePath).catch(() => {});
    return res.status(200).json({ ...existing, preview_url: await createDownloadUrl(storagePath) });
  }

  const pending = await getPendingUpload(storagePath, req.admin.id, storageProviderName, bucketName);
  if (!pending) return res.status(403).json({ error: "Upload was not issued to this administrator or has expired." });

  // Verify authoritative Azure metadata and only read a small signature prefix.
  // Large direct-to-Azure uploads must not be buffered in the function memory.
  const storageMetadata = isLocalStorage ? null : await getObjectMetadata(storagePath);
  let uploadedBytes;
  if (isLocalStorage) {
    try {
      uploadedBytes = await readObject(storagePath);
      if (uploadedBytes.length !== Number(pending.file_size) || uploadedBytes.length > config.get('storage.maxUploadMb') * 1024 * 1024) throw new Error('invalid size');
    } catch { return res.status(404).json({ error: "Uploaded file not found. Upload may have failed." }); }
  }
  if (!isLocalStorage && !storageMetadata) {
    return res.status(404).json({ error: "Uploaded object not found. Upload may have failed." });
  }

  const verifiedContentType = isLocalStorage ? pending.content_type : (storageMetadata.ContentType || 'application/octet-stream');
  const verifiedFileSize = isLocalStorage ? pending.file_size : (Number(storageMetadata.ContentLength) || 0);
  if (pending.context === 'news-inline' && (!newsInlineMediaLimit(verifiedContentType) || verifiedFileSize > newsInlineMediaLimit(verifiedContentType))) {
    await deleteObject(storagePath, bucketName).catch(() => {});
    await deletePendingUpload(storagePath).catch(() => {});
    return res.status(422).json({ error: 'The uploaded inline media type or size is not allowed.' });
  }
  if (!isLocalStorage && (verifiedContentType !== pending.content_type || verifiedFileSize !== Number(pending.file_size))) {
    return res.status(422).json({ error: "Uploaded object metadata does not match the issued upload." });
  }

  try {
    uploadedBytes ||= azureUpload
      ? await readAzureMediaVersion(storagePath, verifiedFileSize, storageMetadata.ETag)
      : await readObject(storagePath, bucketName);
  } catch {
    return res.status(404).json({ error: "Uploaded file could not be read. Upload may have failed." });
  }
  const isAzureMedia = storageProviderName === 'azure';
  const uploadLimit = isAzureMedia
    ? mediaUploadLimit(pending.content_type, config.get('storage.maxUploadMb') * 1024 * 1024, config.get('storage.maxVideoUploadMb') * 1024 * 1024)
    : config.get('storage.maxUploadMb') * 1024 * 1024;
  const validUploadedMedia = verifiedFileSize <= uploadLimit && (isAzureMedia
    ? mediaSignatureMatches(uploadedBytes, pending.content_type)
    : validateMediaUpload(uploadedBytes, pending.content_type, uploadLimit));
  if (!validUploadedMedia) {
    await deleteObject(storagePath, bucketName).catch(() => {});
    await deletePendingUpload(storagePath).catch(() => {});
    return res.status(422).json({ error: 'The uploaded file is not a valid supported media file.' });
  }
  const actualChecksum = crypto.createHash('sha256').update(uploadedBytes).digest('hex');
  if (requestedChecksum && !azureUpload && requestedChecksum !== actualChecksum) {
    await deleteObject(storagePath, bucketName).catch(() => {});
    await deletePendingUpload(storagePath).catch(() => {});
    return res.status(422).json({ error: 'The uploaded file checksum does not match the selected file.' });
  }

  const item = await finalizePendingUpload(pending, {
    id: crypto.randomUUID(),
    originalFilename: pending.original_filename,
    storageBucket: bucketName,
    storageProvider: storageProviderName,
    storagePath,
    contentType: verifiedContentType,
    fileSize: verifiedFileSize,
    uploadedBy: req.admin.id,
    relatedRecordId,
    checksumSha256: azureUpload ? null : actualChecksum,
    createdAt: new Date().toISOString().slice(0, 23).replace('T', ' '),
  });

  const canonicalStoragePath = item.storage_path || item.storagePath || storagePath;
  if (item.reused && canonicalStoragePath !== storagePath) {
    await deleteObject(storagePath, bucketName).catch((error) => {
      console.error('Duplicate media cleanup failed:', error.message);
    });
  }

  // Keep the completion response aligned with the database/media-list shape;
  // the repository insert object uses camelCase internally.
  res.status(201).json({
    ...item,
    storage_path: item.storage_path || item.storagePath,
    storage_bucket: item.storage_bucket || item.storageBucket,
    storage_provider: item.storage_provider || storageProviderName,
    original_filename: item.original_filename || item.originalFilename,
    content_type: item.content_type || item.contentType,
    file_size: item.file_size ?? item.fileSize,
    preview_url: await createDownloadUrl(canonicalStoragePath, item.storage_bucket || bucketName),
    reused: Boolean(item.reused),
  });
}));

app.delete('/api/media', admin, permission('content.media.manage'), async (req, res) => {
  const ids = req.body?.ids;
  const force = req.body?.force === undefined ? false : req.body.force;
  if (!Array.isArray(ids) || !ids.length || ids.length > 100 || ids.some((id) => typeof id !== 'string')) {
    return res.status(422).json({ error: 'Select between one and 100 media items.' });
  }
  if (typeof force !== 'boolean') return res.status(422).json({ error: 'The media deletion request is invalid.' });
  const uniqueIds = [...new Set(ids)];
  const results = [];
  for (const id of uniqueIds) {
    try {
      const deleted = await deleteMediaAsset({ mediaId: id, force, actorId: req.admin.id });
      results.push({ id, success: true, ...deleted });
    } catch (error) {
      if (!error.code) console.error('Bulk media deletion failed:', { mediaId: id, error: error.message });
      results.push(mediaErrorPayload(error, id));
    }
  }
  res.json({ results });
});

app.delete('/api/media/:id', admin, permission('content.media.manage'), async (req, res) => {
  try {
    const force = req.body?.force === undefined ? false : req.body.force;
    const deleted = await deleteMediaAsset({ mediaId: req.params.id, force, actorId: req.admin.id });
    res.json({ ok: true, ...deleted });
  } catch (error) {
    if (!error.code) console.error('Media deletion failed:', { mediaId: req.params.id, error: error.message });
    const payload = mediaErrorPayload(error, req.params.id);
    res.status(error.status || 500).json(payload);
  }
});

// -- Dashboard --
app.get("/api/admin/dashboard", admin, permission('admin.dashboard.view'), async (req, res) => {
  const allNews = await getNewsArticles();
  const decoratedNews = await Promise.all(allNews.map(n => decorate(n)));
  res.json({
    published: decoratedNews.filter((n) => n.status === "published").length,
    drafts: decoratedNews.filter((n) => n.status === "draft").length,
    recent: decoratedNews.sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at)).slice(0, 5),
  });
});

// -- Administrative Health Endpoints --

app.get('/api/admin/infrastructure/redis', admin, permission('system.infrastructure.view'), async (req, res) => {
  let queues = { email: 0, notifications: 0 };
  if (isRedisReady()) {
    try {
      const [email, notifications] = await Promise.all([
        redis.lLen(redisKeys.queue('email')),
        redis.lLen(redisKeys.queue('notifications')),
      ]);
      queues = { email, notifications };
    } catch { /* Report operational degradation without exposing Redis details. */ }
  }
  res.json({ redis: trafficProtector.health(), cache: isRedisReady() ? 'operational' : 'degraded', queues, workers: 'not_configured' });
});

app.get("/api/health/storage", admin, permission('system.infrastructure.view'), (req, res) => {
  const health = storageHealth();
  const healthy = health.status === 'healthy' && serviceStatus.storage === 'connected';
  res.status(healthy ? 200 : 503).json({ status: healthy ? 'healthy' : 'degraded', provider: health.provider });
});

app.get("/api/health", admin, permission('system.infrastructure.view'), async (_req, res) => {
  const ready = available();
  const healthy = ready && lifecycle !== 'DEGRADED';
  res.status(ready ? 200 : 503).json({
    status: !ready ? 'unhealthy' : healthy ? 'ok' : 'degraded',
    ready,
    cmsDatabase: serviceStatus.cmsDatabase,
    portalDatabase: serviceStatus.portalDatabase,
    redis: trafficProtector.health(),
    // The detailed dependency names are protected by the same infrastructure
    // permission as this endpoint; public readiness continues exposing status only.
    dependencies: dependencySnapshot.map(({ name, required, status }) => ({ name, required, status })),
  });
});

app.get('/api/health/database', admin, permission('system.infrastructure.view'), async (req, res) => {
  const health = await databaseHealth('database');
  res.status(health.status === 'healthy' || health.status === 'local' ? 200 : 503).json({ status: health.status === 'healthy' ? 'healthy' : health.status });
});

app.put(/^\/api\/storage\/local-upload\/(.+)$/, admin, permission('content.media.manage'), express.raw({ type: '*/*', limit: `${config.get('storage.maxUploadMb')}mb` }), async (req, res) => {
  const relative = req.params[0];
  if (!relative || relative.includes('..') || relative.includes('\\') || !/^[a-zA-Z0-9_\/-]+\.[a-z0-9]+$/i.test(relative) || !Object.values(MEDIA_EXTENSIONS).includes(relative.split('.').at(-1).toLowerCase())) return res.status(400).json({ error: 'Invalid upload path.' });
  if (!isMediaUploadPath(relative, config.get('storage.prefix'))) return res.status(403).json({ error: 'Upload path was not issued by the server.' });
  const pending = await getPendingUpload(relative, req.admin.id);
  const extension = relative.split('.').at(-1).toLowerCase();
  const contentType = Object.entries(MEDIA_EXTENSIONS).find(([, value]) => value === extension)?.[0];
  if (!pending || pending.content_type !== contentType || Number(pending.file_size) !== req.body?.length) return res.status(403).json({ error: 'Upload was not issued to this administrator or has expired.' });
  if (!validateMediaUpload(req.body, contentType, config.get('storage.maxUploadMb') * 1024 * 1024)) return res.status(422).json({ error: 'The uploaded file is not a valid supported media file.' });
  try {
    if (!storageIsLocal()) {
      await uploadObject(relative, req.body, contentType);
      return res.status(200).json({ ok: true });
    }
    const root = path.resolve(config.get('storage.localPath') || 'data/uploads');
    const target = path.resolve(root, relative);
    if (!target.startsWith(`${root}${path.sep}`)) return res.status(400).json({ error: 'Invalid upload path.' });
    await (await import('node:fs/promises')).mkdir(path.dirname(target), { recursive: true });
    await (await import('node:fs/promises')).writeFile(target, req.body);
    res.status(200).json({ ok: true });
  } catch { res.status(503).json({ error: 'Local upload storage is unavailable.' }); }
});
app.use('/uploads', (req, res, next) => {
  const referer = req.get('referer') || req.get('origin');
  if (referer) {
    try {
      const source = new URL(referer);
      // Vite proxies local media requests during development. Compare the
      // browser origin with the forwarded host when one is available so the
      // same-origin guard does not reject valid proxied previews.
      const host = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
      if (host && source.host !== host) return res.status(403).json({ error: 'External media embedding is not allowed.' });
    } catch { return res.status(400).json({ error: 'Invalid referrer.' }); }
  }
  res.set('Vary', 'Referer, Origin');
  try {
    const pathSegments = decodeURIComponent(req.path).replaceAll('\\', '/').split('/').filter(Boolean);
    if (pathSegments[0] === 'citizen-private' || pathSegments[0] === 'profiles') return res.sendStatus(404);
  }
  catch { return res.sendStatus(400); }
  next();
});
app.use('/uploads', publicMediaAccess({ getMediaByStoragePath, validateObjectKey }));
app.use('/uploads', express.static(path.resolve(config.values['storage.localPath'] || 'data/uploads')));
const crawlableRoutes = ['/', '/info/about', '/accessibility', '/info/history', '/officials', '/departments', '/info/sitemap', '/contact', '/help', '/legal', '/legal/privacy', '/legal/terms', '/legal/cookies', '/services', '/services/directory', '/barangays', '/emergency-hotlines', '/services/business-trade', '/services/certificates', '/services/education', '/services/health', '/services/tertiary-education-subsidy', '/weather', '/news', '/resolutions', '/data', '/data/barangays', '/data/datasets', '/data/municipal-data', '/live', '/live/schedule', '/live/archives', '/community/civictech', '/discover', '/events'];
app.get('/sitemap.xml', async (req, res) => {
  // The canonical origin prevents a preview deployment from publishing a
  // sitemap of URLs on a hostname that must not be indexed.
  const origin = siteUrl(req);
  const entries = crawlableRoutes.map((route) => ({ loc: route, priority: route === '/' ? '1.0' : '0.8', changefreq: route === '/' ? 'daily' : 'weekly' }));
  try {
    const records = await getBarangays();
    entries.push(...records.map((item) => ({ loc: `/barangays/${item.id}`, priority: '0.6', changefreq: 'monthly' })));
  } catch { /* Keep the core sitemap available if CMS data is unavailable. */ }
  try {
    // Both lists return published records only.
    entries.push(...(await listDepartments()).filter((item) => item.slug).map((item) => ({ loc: `/departments/${encodeURIComponent(item.slug)}`, priority: '0.6', changefreq: 'monthly' })));
  } catch { /* Core routes stay available when the CMS cannot be read. */ }
  try {
    const { items } = await listDestinations({ limit: 1000 });
    entries.push(...items.filter((item) => item.slug).map((item) => ({ loc: `/discover/${encodeURIComponent(item.slug)}`, lastmod: item.updatedAt, priority: '0.6', changefreq: 'monthly' })));
  } catch { /* Core routes stay available when the CMS cannot be read. */ }
  try {
    // Only published, non-future articles belong in the sitemap; this mirrors
    // the RSS filter so drafts and scheduled posts are never advertised.
    const published = (await getNewsArticles())
      .filter((article) => article.status === 'published' && article.published_at && new Date(article.published_at) <= new Date() && article.slug);
    for (const article of published) {
      entries.push({ loc: articlePath(article), lastmod: article.updated_at || article.published_at, priority: '0.7', changefreq: 'monthly' });
    }
  } catch { /* Core routes stay available when the CMS cannot be read. */ }
  const seen = new Set();
  const urls = entries.filter((entry) => !seen.has(entry.loc) && seen.add(entry.loc)).map((entry) => {
    const lastmod = entry.lastmod && !Number.isNaN(new Date(entry.lastmod).getTime()) ? `<lastmod>${new Date(entry.lastmod).toISOString().slice(0, 10)}</lastmod>` : '';
    return `<url><loc>${xmlEscape(origin + entry.loc)}</loc>${lastmod}<changefreq>${entry.changefreq}</changefreq><priority>${entry.priority}</priority></url>`;
  }).join('');
  res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`);
});
app.get('/robots.txt', (req, res) => {
  // The canonical origin keeps the advertised sitemap on the indexed hostname
  // even when a preview or apex host serves the request.
  const origin = siteUrl(req);
  // Public API data and uploads must stay reachable: Google renders pages with
  // the same requests a browser makes, and blocking them leaves pages empty.
  const rules = ['Allow: /', 'Disallow: /auth', 'Disallow: /app', 'Disallow: /admin', 'Disallow: /api/admin/', 'Disallow: /api/auth/', 'Disallow: /search?', ''];
  res.type('text/plain').set('Cache-Control', 'public, max-age=3600').send([
    'User-agent: *',
    ...rules,
    '# Search and AI search assistants are welcome on every public page.',
    ...['Googlebot', 'Google-Extended', 'Bingbot', 'DuckDuckBot', 'DuckAssistBot', 'Applebot', 'Applebot-Extended', 'OAI-SearchBot', 'ChatGPT-User', 'GPTBot', 'Claude-SearchBot', 'Claude-User', 'ClaudeBot', 'PerplexityBot', 'Perplexity-User', 'meta-externalagent', 'Amazonbot'].map(agent => `User-agent: ${agent}`),
    ...rules,
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n'));
});
// server/index.js lives one directory below the Vite output directory in
// both the repository and the production image.
const distDirectory = path.resolve(__dirname, '..', 'dist');

// API endpoints should never fall through to the SPA renderer. In particular,
// /api/media/complete is a POST-only finalization endpoint; opening it in a
// browser sends GET and must return a useful API response instead.
app.use('/api', (req, res) => {
  const isMediaCompletion = req.path === '/media/complete';
  res.status(isMediaCompletion ? 405 : 404).json({
    error: isMediaCompletion ? 'Use POST to finalize an uploaded media file.' : 'API endpoint not found.',
  });
});

// Respect a visitor's public-cache preference while keeping private responses
// protected by their existing no-store rules.
app.use((req, res, next) => {
  if (readCookies(req.headers.cookie).getafe_cache === 'off') res.set('Cache-Control', 'no-store, max-age=0');
  next();
});

app.use((req, res, next) => {
  if (/^\/(auth|app|admin)(\/|$)/.test(req.path)) res.set('X-Robots-Tag', 'noindex, nofollow');
  next();
});
app.use((req, res, next) => {
  if (viteDevServer) return viteDevServer.middlewares(req, res, next);
  next();
});
// Keep the SPA fallback from turning missing JavaScript, CSS, and image files
// into HTML responses. Browsers report that as a misleading MIME-type error
// and dynamic imports fail much later than the actual missing asset request.
app.use('/assets', express.static(path.join(distDirectory, 'assets'), {
  fallthrough: false,
  maxAge: process.env.NODE_ENV === 'production' ? '1y' : 0,
  immutable: process.env.NODE_ENV === 'production',
  setHeaders: (res, filePath, stat) => {
    if (readCookies(res.req.headers.cookie).getafe_cache === 'off') res.set('Cache-Control', 'no-store, max-age=0');
  },
}));
// Crawlers index the HTML they are served without executing the SPA, so every
// document response carries the metadata and structured data for its own route.
const pageContent = createPageContent({ getNewsArticles, getBarangays: async () => sanitizeBarangays(await getBarangays()), listDepartments, listDestinations, findLegacyDestination });
const renderDocument = async (req, res, next, pathname, status = 200) => {
  try {
    const html = await (await import('node:fs/promises')).readFile(path.join(distDirectory, 'index.html'), 'utf8');
    const settings = Object.fromEntries(publicConfigKeys.map(key => [key, config.get(key)]));
    const rendered = homepageMetadata(html, siteUrl(req), settings, pathname, res.locals.cspNonce);
    const page = status === 200 ? await pageContent(pathname, siteUrl(req)) : null;
    if (page?.missing) status = 404;
    res.status(status).set('Cache-Control', 'no-store').type('html').send(applyPageContent(rendered, { pathname, origin: siteUrl(req), settings, page }));
  } catch (error) { next(error); }
};
app.get('/', (req, res, next) => renderDocument(req, res, next, '/'));
// Every HTML document must go through the renderer so it receives the
// per-request CSP nonce and its own route metadata. Serving the raw shell
// would ship an inline script the policy then blocks, so requests for it are
// sent to the homepage instead.
app.use((req, res, next) => {
  if (/^\/index\.html$/i.test(req.path)) return res.redirect(308, '/');
  return next();
});
app.use(express.static(distDirectory, {
  maxAge: process.env.NODE_ENV === 'production' ? '1y' : 0,
  immutable: process.env.NODE_ENV === 'production',
  index: false,
  setHeaders: (res, filePath) => {
    if (path.basename(filePath) === 'index.html') res.set('Cache-Control', 'no-store');
    else if (readCookies(res.req.headers.cookie).getafe_cache === 'off') res.set('Cache-Control', 'no-store, max-age=0');
  },
}));
app.use((req, res, next) => {
  // A request with a file extension is an asset/API typo, not an SPA route.
  // Return a real 404 instead of serving index.html with text/html.
  if (path.extname(req.path)) return res.status(404).type('text/plain').send('Not found');
  if (!['GET', 'HEAD'].includes(req.method) || !req.accepts('html')) {
    return res.status(404).type('text/plain').send('Not found');
  }
  // An unknown path is a real 404: returning 200 would let search engines
  // index unlimited soft-404 duplicates of the portal. The SPA still receives
  // the document and renders its "page not found" view.
  // Search and newsletter pages are real but stay out of the index.
  const known = isKnownRoute(req.path) || /^\/(auth|app|admin)(\/|$)/.test(req.path)
    || /^\/(?:search|newsletter\/(?:un)?subscribe\/[^/]+)$/.test(req.path);
  return renderDocument(req, res, next, req.path, known ? 200 : 404);
});

// Keep parser and route failures in the JSON API contract. This must follow
// route registration so errors from every endpoint reach the same handler.
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const apiRequest = /^\/api\//i.test(String(req.originalUrl || req.url || ''));
  if (error instanceof SyntaxError && error.status === 400 && Object.hasOwn(error, 'body')) {
    return res.status(400).json({ error: 'Request body must be valid JSON.' });
  }
  if (error?.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.' });
  if (apiRequest) {
    return sendPublicError(res, req, error).catch(failure => {
      console.error(JSON.stringify({ event: 'public_error_handler_failed', request_id: req.requestId || null, status: 503, message: redactDiagnostic(failure?.message || 'unknown').replace(/\s+/g, ' ').slice(0, 500) }));
      return res.status(503).json({ error: { type: 'SERVICE_UNAVAILABLE', message: 'The service is temporarily unavailable.', referenceId: `ERR-${crypto.randomBytes(4).toString('hex').toUpperCase()}` } });
    });
  }
  return sendPublicError(res, req, error, { status: 500 }).catch(() => res.status(500).type('text/plain').send('The service is temporarily unavailable.'));
});

export async function startServer() {
  try {
    console.log('[STARTUP 1/8] Process started');
    const isProd = process.env.NODE_ENV === 'production';
    console.log(`[STARTUP 2/8] Environment: ${process.env.NODE_ENV || 'development'}`);

    console.log(`[STARTUP 3/8] Validating ${isProd ? 'production' : 'development'} configuration`);
    for (const key of ['CMS_SUPABASE_DATABASE_URL', 'MY_REDIS_REDIS_URL', 'REDIS_URL', 'CMS_MEDIA_PROVIDER', 'STORAGE_PROVIDER', 'AZURE_STORAGE_CONNECTION_STRING']) console.info(`[STARTUP][ENV] ${key}: ${process.env[key] ? 'configured' : 'unset'}`);
    if (isProd && !authSecretConfigured) throw new Error('A random AUTH_SESSION_SECRET of at least 32 characters is required in production.');
    const unifiedDevelopment = !isProd && process.env.PORTAL_UNIFIED_DEV_SERVER === 'true';
    const PORT = Number(isProd ? process.env.PORT || 8080 : unifiedDevelopment ? process.env.VITE_PORT || 5173 : process.env.PORT || process.env.VITE_PORT || 5173);
    if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error('Backend port must be an integer between 1 and 65535.');
    const HOST = isProd ? '0.0.0.0' : process.env.HOST || '127.0.0.1';
    const server = createServer(app);
    if (unifiedDevelopment) {
      const { createServer: createViteServer } = await import('vite');
      viteDevServer = await createViteServer({
        configFile: path.resolve(__dirname, '..', 'vite.config.js'),
        appType: 'spa',
        server: { middlewareMode: true, ws: { server } },
      });
    }
    server.listen(PORT, HOST);
    await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
    console.log(`[SERVER] Listening on ${HOST}:${PORT}`);
    if (viteDevServer) console.info(`[STARTUP] Vite middleware attached to the application server on ${HOST}:${PORT}`);
    console.log('[STARTUP] Application initializing');
    server.requestTimeout = 30_000;
    server.headersTimeout = 15_000;
    server.keepAliveTimeout = 5_000;
    server.maxRequestsPerSocket = 100;
    let stopping = false, maintenanceStarted = false, emailStarted = false, knowledgeWorkerStarted = false;
    let orphanCleanupTimer, cleanupTask, refreshTask, initialization, lastReportedState;
    function shutdown() {
      if (stopping) return;
      stopping = true;
      lifecycle = 'SHUTTING_DOWN';
      coreReady = false;
      clearInterval(lifecycleTimer);
      clearInterval(orphanCleanupTimer);
      const deadline = setTimeout(() => process.exit(1), 25000);
      const drained = new Promise(resolve => server.close(resolve));
      (async () => {
        await Promise.allSettled([initialization, refreshTask, cleanupTask, stopEmailWorker(), stopAiKnowledgeWorker(), viteDevServer?.close(), drained]);
        activateEmail(null);
        activateStorage(null);
        const closed = await Promise.allSettled([trafficProtector.stop(), closeDatabaseConnection(), closeConfigStore()]);
        if (closed.some(item => item.status === 'rejected')) process.exitCode = 1;
      })().catch(error => {
        console.error('[Shutdown]', dependencyReason(error));
        process.exitCode = 1;
      }).finally(() => {
        clearTimeout(deadline);
        if (process.connected) process.disconnect();
      });
    }
    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);

    function refresh() {
      if (stopping || refreshTask) return refreshTask;
      refreshTask = (async () => {
        if (!isRedisReady()) await trafficProtector.start();
        await checkLifecycle();
        if (stopping) return;
        const ready = available();
        const reportState = JSON.stringify([lifecycle, dependencySnapshot.map(({ name, provider, status }) => ({ name, provider, status }))]);
        if (reportState !== lastReportedState) {
          lastReportedState = reportState;
          reportStartup(dependencySnapshot);
          if (process.connected) process.send({ type: 'portal-readiness', ready, status: evaluateDependencies(dependencySnapshot).status }, () => {});
        }
        if (emailHealth().status === 'degraded') retryEmailVerification();
        if (!ready) return;
        if (localBackgroundJobs && !knowledgeWorkerStarted && serviceStatus.cmsDatabase === 'connected') {
          knowledgeWorkerStarted = true;
          startAiKnowledgeWorker({ isReady: () => serviceStatus.cmsDatabase === 'connected' && !stopping });
        }
        if (localBackgroundJobs && !maintenanceStarted) {
          maintenanceStarted = true;
          orphanCleanupTimer = setInterval(() => {
            if (available() && !cleanupTask && storageHealth().status === 'healthy') {
              cleanupTask = cleanupExpiredPendingUploads({ limit: 100 }).catch(error =>
                console.error('[Storage] Pending-upload cleanup failed:', dependencyReason(error))).finally(() => { cleanupTask = null; });
            }
          }, 3600000);
          orphanCleanupTimer.unref();
        }
        if (localBackgroundJobs && !emailStarted && isRedisReady() && emailHealth().status === 'healthy') {
          await recoverEmailJobs();
          if (stopping || !available()) return;
          emailStarted = true;
          startEmailWorker(async ({ to, subject, text, html, attachments, deliveryId, staffNotificationId, purpose, submitter }) => {
            if (deliveryId && !await validateQueuedNotification(deliveryId)) return;
            if (staffNotificationId && !await validateStaffEmailDelivery(staffNotificationId,to)) return;
            await sendEmail(to, subject, text, undefined, undefined, attachments || [], html, { purpose, submitter });
            await markStaffEmailDelivery(staffNotificationId,true).catch(error=>console.error('[EMAIL] Staff delivery log update failed:',error.message));
            await markNotificationDeliverySent(deliveryId).catch(error => console.error('[EMAIL] Delivery log update failed:', error.message));
          }, async ({ deliveryId,staffNotificationId }, _job, error) => {
            await markStaffEmailDelivery(staffNotificationId,false).catch(()=>{});
            await markNotificationDeliveryFailed(deliveryId, error).catch(() => {});
          }, () => available() && emailHealth().status === 'healthy');
        }
      })().catch(error => console.warn('[Background services]', dependencyReason(error))).finally(() => { refreshTask = null; });
      return refreshTask;
    }

    console.log('[STARTUP 4/8] Initializing runtime settings and CMS database');
    initialization = Promise.all([initializeServices(), trafficProtector.start()]);
    await initialization;
    if (stopping) return;
    initialized = true;
    console.log('[STARTUP 7/8] Checking dependency readiness');
    lifecycleTimer = setInterval(refresh, 5000);
    lifecycleTimer.unref();
    await refresh();
  } catch (error) {
    console.error('\n[STARTUP FAILED]');
    console.error('Stage: Service initialization');
    console.error(`Subsystem: ${error.subsystem || 'BOOTSTRAP'}; Required: true; Reason: ${dependencyReason(error)}`);
    console.error(`Message: ${redactDiagnostic(error.message || 'Unknown error')}`);
    reportStartup([{ name: error.subsystem || 'BOOTSTRAP', required: true, status: 'unhealthy', reason: dependencyReason(error) }]);
    console.error('Local fallback: DISABLED\n');
    process.exit(1);
  }
}

let applicationInitialization;
let initializationRetryAt = 0;
export async function ensureApplicationReady() {
  if (!initialized) {
    if (Date.now() < initializationRetryAt) throw new Error('Application initialization is cooling down.');
    applicationInitialization ||= Promise.all([initializeServices(), trafficProtector.start()])
      .then(() => { initialized = true; })
      .catch(error => { initializationRetryAt = Date.now() + 15000; throw error; })
      .finally(() => { applicationInitialization = null; });
    await applicationInitialization;
  }
  if (Date.now() - lastCheckedAt >= 15000) {
    if (!isRedisReady()) await trafficProtector.start();
    await checkLifecycle();
  }
}

export default app;
// Retain the direct local entry point used by startup checks.
if (!deployment.serverless && process.argv[1] && path.resolve(process.argv[1]) === __filename) await startServer();
