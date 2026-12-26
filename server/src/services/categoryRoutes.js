import { noteCause } from './diagnostics.js';
import { getActiveDatabaseConnectionOptions } from './database.js';
import { getDataApiCategories } from './supabaseDataApi.js';
import { cacheService } from './cacheService.js';
import { publicCacheHeaders } from './publicCache.js';
import { getCategories, createCategory, updateCategory, deleteCategory } from '../repositories/categoryRepository.js';
import { getPopularServices } from '../repositories/popularServicesRepository.js';
import { getNewsArticles } from '../repositories/newsRepository.js';
import { toPublicCategory, toPublicPopularService } from './publicApiDtos.js';
import { logApiFailure, queryValue } from './routeHelpers.js';

// News categories and the most used services.
export function registerCategoryRoutes(app, { admin, permission }) {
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
      noteCause(error);
      console.error('Popular services lookup failed:', error.message);
      res.status(503).json({ error: 'Popular services are temporarily unavailable.' });
    }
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
}
