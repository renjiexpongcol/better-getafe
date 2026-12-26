import { noteCause } from './diagnostics.js';
import { requirePermission } from '../config/permissions.js';
import { aiOverview, disconnectProvider, discoverProviderModels, generateCmsContent, isAiOperationEnabled, saveProviderCredential, setDefaultProvider, testOpenAiConnection, testProvider, updateAiModule, updateAiSettings, updateProvider, usageAnalytics } from './aiManagement.js';
import { actionThrottle } from './authSecurity.js';
import { analyzeGeographyMetadata } from './aiServiceClient.js';
import { recordAssistantFeedback, residentAssistantPublicConfig, streamResidentAnswer } from './aiResidentAssistant.js';
import { deleteManualKnowledgeDocument, knowledgeDashboard, queueKnowledgeDocuments, queueKnowledgeSourceRebuild, saveManualKnowledgeDocument, updateKnowledgeSourcePolicy } from './aiKnowledgeBase.js';
import { assistSiteSearch } from './aiSmartSearch.js';
import { withOptionalWork } from './optionalWork.js';
import { cacheService } from './cacheService.js';
import { publicCacheHeaders } from './publicCache.js';
import { articleTranslationConfig, translateArticle } from './articleTranslation.js';
import { resolveClient } from './trafficProtection.js';

export function installAiRoutes(app, admin, { loadPublicArticle } = {}) {
  app.get('/api/ai/assistant/config', async (_req, res) => {
    try {
      const body = await cacheService.getOrSet('ai-public-config', 'assistant', residentAssistantPublicConfig, 30);
      publicCacheHeaders(res, 'ai-public-config', 30);
      res.json(body);
    }
    catch (error) { noteCause(error); res.set('Cache-Control', 'no-store').status(503).json({ error: 'Assistant configuration is unavailable.' }); }
  });
  app.post('/api/ai/assistant/chat', async (req, res) => {
    try { await withOptionalWork(() => streamResidentAnswer(req, res)); }
    catch (error) {
      if (res.headersSent) { if (!res.destroyed) { res.write('event: error' + String.fromCharCode(10) + 'data: ' + JSON.stringify({ error: 'The assistant could not complete this response.' }) + String.fromCharCode(10, 10)); res.end(); } }
      else res.status(error.status || 503).json({ error: error.status ? error.message : 'The assistant could not complete this response.' });
    }
  });
  app.post('/api/ai/assistant/feedback', async (req, res) => {
    try { await recordAssistantFeedback(req.body || {}); res.set('Cache-Control', 'no-store').status(201).json({ accepted: true }); }
    catch (error) { noteCause(error); res.set('Cache-Control', 'no-store').status(error.status || 503).json({ error: error.status ? error.message : 'Feedback could not be saved.' }); }
  });
  app.post('/api/ai/search/assist', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.json(await withOptionalWork(() => assistSiteSearch(req))); }
    catch (error) { noteCause(error); res.status(error.status || 503).json({ enabled: false, mode: 'traditional', expandedQueries: [], suggestions: [], answerSummary: '', citations: [], ...(error.status ? { error: error.message } : {}) }); }
  });
  app.get('/api/ai/translation/config', async (_req, res) => {
    try {
      const body = await cacheService.getOrSet('ai-public-config', 'translation', articleTranslationConfig, 30);
      publicCacheHeaders(res, 'ai-public-config', 30);
      res.json(body);
    }
    catch (error) { noteCause(error); res.set('Cache-Control', 'no-store').status(503).json({ error: 'Translation settings are unavailable.' }); }
  });
  app.post('/api/ai/translation/article', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.json(await translateArticle(req.body || {}, { loadArticle: loadPublicArticle, client: resolveClient(req).value })); }
    catch (error) {
      if (error.retryAfter) res.set('Retry-After', String(error.retryAfter));
      if (!error.public) console.warn(JSON.stringify({ event: 'article_translation_failed', code: error?.code || 'unknown', request_id: req.requestId || null }));
      const busy = error.code === 'OPTIONAL_WORK_BUSY' || error.status === 429;
      res.status(error.public ? error.status : 503).json({ error: error.public ? error.message : busy ? 'Translation is busy right now. Please try again later.' : 'The article could not be translated. Please try again.' });
    }
  });
  app.use('/api/admin/ai', admin, (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const allowed = permission => (req, res, next) => {
    try { requirePermission(req.admin, permission); next(); }
    catch { res.status(403).json({ error: `Permission required: ${permission}` }); }
  };

  app.get('/api/admin/ai/knowledge', admin, allowed('ai.knowledge.manage'), async (_req, res) => {
    try { res.json(await knowledgeDashboard()); }
    catch (error) { noteCause(error); res.status(503).json({ error: 'Knowledge base status is unavailable. Apply database migration 054 and retry.' }); }
  });
  app.put('/api/admin/ai/knowledge/sources/:sourceKey', admin, allowed('ai.knowledge.manage'), async (req, res) => {
    try { await updateKnowledgeSourcePolicy(req.params.sourceKey, req.body || {}, { ...req.admin, ip: req.ip }); res.json(await knowledgeDashboard()); }
    catch (error) { noteCause(error); res.status(error.status || 422).json({ error: error.message }); }
  });
  app.post('/api/admin/ai/knowledge/sync', admin, allowed('ai.knowledge.manage'), async (req, res) => {
    try {
      const body = req.body || {};
      const queued = body.action === 'rebuild' ? await queueKnowledgeSourceRebuild(body.sourceKeys || [], req.admin.id)
        : Array.isArray(body.documentIds) ? await queueKnowledgeDocuments(body.documentIds, req.admin.id)
          : await queueKnowledgeSourceRebuild(body.sourceKeys || [], req.admin.id);
      res.status(202).json({ queued, knowledge: await knowledgeDashboard() });
    } catch (error) { noteCause(error); res.status(error.status || 422).json({ error: error.message }); }
  });
  app.post('/api/admin/ai/knowledge/documents', admin, allowed('ai.knowledge.manage'), async (req, res) => {
    try { await saveManualKnowledgeDocument(null, req.body || {}, { ...req.admin, ip: req.ip }); res.status(201).json(await knowledgeDashboard()); }
    catch (error) { noteCause(error); res.status(error.status || 422).json({ error: error.message }); }
  });
  app.put('/api/admin/ai/knowledge/documents/:id', admin, allowed('ai.knowledge.manage'), async (req, res) => {
    try { await saveManualKnowledgeDocument(req.params.id, req.body || {}, { ...req.admin, ip: req.ip }); res.json(await knowledgeDashboard()); }
    catch (error) { noteCause(error); res.status(error.status || 422).json({ error: error.message }); }
  });
  app.delete('/api/admin/ai/knowledge/documents/:id', admin, allowed('ai.knowledge.manage'), async (req, res) => {
    try { await deleteManualKnowledgeDocument(req.params.id, { ...req.admin, ip: req.ip }); res.json(await knowledgeDashboard()); }
    catch (error) { noteCause(error); res.status(error.status || 422).json({ error: error.message }); }
  });

  app.get('/api/admin/ai/overview', allowed('ai.management.view'), async (_req, res) => {
    try { res.json(await aiOverview()); }
    catch (error) { noteCause(error);
      res.status(503).json({ error: 'AI management data is unavailable. Apply database migration 052 and retry.' });
    }
  });

  app.put('/api/admin/ai/settings', allowed('ai.management.update'), allowed('ai.models.manage'), async (req, res) => {
    const body = req.body || {};
    try {
      await updateAiSettings({
        enabled: body.enabled,
        defaultModel: body.defaultModel,
        defaultProvider: body.defaultProvider,
        monthlyBudgetUsd: Number(body.monthlyBudgetUsd),
      }, { ...req.admin, ip: req.ip });
      res.json(await aiOverview());
    } catch (error) { noteCause(error);
      res.status(error.status || 422).json({ error: error.message });
    }
  });

  app.put('/api/admin/ai/modules/:moduleKey', allowed('ai.management.update'), allowed('ai.assistant.configure'), async (req, res) => {
    try {
      await updateAiModule(req.params.moduleKey, req.body || {}, { ...req.admin, ip: req.ip });
      res.json(await aiOverview());
    } catch (error) { noteCause(error);
      res.status(error.status || 422).json({ error: error.message });
    }
  });

  app.post('/api/admin/ai/content/generate', async (req, res, next) => {
    try {
      const action = String(req.body?.action || '');
      requirePermission(req.admin, action === 'translate' ? 'ai.content.translate' : 'ai.content.generate');
      next();
    } catch {
      res.status(403).json({ error: 'Permission required for AI content assistance.' });
    }
  }, async (req, res) => {
    try {
      res.json(await withOptionalWork(() => generateCmsContent(req.body || {}, { ...req.admin, ip: req.ip })));
    } catch (error) { noteCause(error);
      res.status(error.status || 422).json({ error: error.message });
    }
  });

  // The central API policy already checks ai.content.generate against the
  // effective CMS permissions. Avoid a second legacy permission lookup here;
  // it can disagree with the permissions used to show the analysis action.
  app.post('/api/admin/ai/geography/analyze', async (req, res) => {
    try {
      const body = req.body || {};
      if (!Array.isArray(body.features) || body.features.length > 100) return res.status(400).json({ error: 'Provide up to 100 validated geographic feature summaries.' });
      res.json(await withOptionalWork(() => analyzeGeographyMetadata(body, { ...req.admin, ip: req.ip })));
    } catch (error) {
      // The API route has already authenticated and authorized this admin.
      // A 403 from the analyzer means the optional AI module is disabled, not
      // that the caller is forbidden; keep ordinary GeoJSON review available.
      if (Number(error.status) === 403) return res.json({ enabled: false, summary: 'AI suggestions are disabled for this feature. Continue with manual matching and geometry review.', recommendations: [], warnings: [] });
      res.status(error.status || 503).json({ error: error.status ? error.message : 'Geographic metadata analysis is unavailable.' });
    }
  });

  // Providers. Keys are write-only: the overview returns only a masked hint.
  const actorOf = req => ({ ...req.admin, ip: req.ip });
  const sendError = (res, error) => res.status(error.status || 422).json({ error: error.message || 'The AI provider request failed.' });
  app.put('/api/admin/ai/providers/:providerKey', allowed('ai.provider.configure'), async (req, res) => {
    try { await updateProvider(req.params.providerKey, req.body || {}, actorOf(req)); res.json(await aiOverview()); }
    catch (error) { sendError(res, error); }
  });
  app.put('/api/admin/ai/providers/:providerKey/credential', allowed('ai.provider.configure'), allowed('settings.secrets.edit'), async (req, res) => {
    try { await saveProviderCredential(req.params.providerKey, req.body?.apiKey, actorOf(req)); res.json(await aiOverview()); }
    catch (error) { sendError(res, error); }
  });
  app.delete('/api/admin/ai/providers/:providerKey/credential', allowed('ai.provider.configure'), allowed('settings.secrets.edit'), async (req, res) => {
    try { await disconnectProvider(req.params.providerKey, actorOf(req)); res.json(await aiOverview()); }
    catch (error) { sendError(res, error); }
  });
  app.post('/api/admin/ai/providers/:providerKey/default', allowed('ai.management.update'), allowed('ai.models.manage'), async (req, res) => {
    try { await setDefaultProvider(req.params.providerKey, req.body?.model, actorOf(req)); res.json(await aiOverview()); }
    catch (error) { sendError(res, error); }
  });
  app.get('/api/admin/ai/providers/:providerKey/models', allowed('ai.models.manage'), async (req, res) => {
    try {
      const throttle = await actionThrottle('ai-provider-models', req.admin.id, 20, 60000);
      if (!throttle.allowed) { res.set('Retry-After', String(throttle.retryAfter)); return res.status(429).json({ error: 'Too many model lookups. Try again shortly.' }); }
      res.json(await withOptionalWork(() => discoverProviderModels(req.params.providerKey, actorOf(req))));
    } catch (error) { sendError(res, error); }
  });
  app.post('/api/admin/ai/providers/:providerKey/test', allowed('ai.provider.configure'), async (req, res) => {
    try {
      const throttle = await actionThrottle('ai-provider-test', req.admin.id, 10, 60000);
      if (!throttle.allowed) { res.set('Retry-After', String(throttle.retryAfter)); return res.status(429).json({ error: 'Too many provider tests. Try again shortly.' }); }
      res.json(await withOptionalWork(() => testProvider(req.params.providerKey, { model: req.body?.model, generation: req.body?.generation === true }, actorOf(req))));
    } catch (error) { sendError(res, error); }
  });
  app.get('/api/admin/ai/usage', allowed('ai.usage.view'), async (req, res) => {
    try { res.json(await usageAnalytics(req.query || {})); }
    catch (error) { sendError(res, error); }
  });

  app.post('/api/admin/ai/test-connection', allowed('ai.management.view'), allowed('ai.provider.configure'), async (req, res) => {
    try {
      if (!(await isAiOperationEnabled())) return res.status(403).json({ error: 'AI System is disabled. Provider tests are unavailable until AI is enabled.' });
      res.json(await withOptionalWork(() => testOpenAiConnection(req.body?.model, { ...req.admin, ip: req.ip })));
    }
    catch (error) { noteCause(error); res.status(error.status || 422).json({ error: error.message }); }
  });
}
