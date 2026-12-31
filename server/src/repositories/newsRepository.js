import { sqlText, tableRepository } from '../database/tableRepository.js';
import { getCmsPool } from '../services/database.js';
import { getLocalDb, saveLocalDb, isGcp, id, slugify, now } from './postgresCompatibility.js';
import { getCategories } from './categoryRepository.js';
import { deleteContentMediaForContent, syncContentMediaWithConnection } from './contentMediaRepository.js';
import { inlineNewsMediaIds } from '../services/sanitizeHtml.js';
import { eventPrice } from '../../../src/seo/articleStructuredData.js';

const truthy = (value) => value === true || value === 1;
const contentOrigin = (value, fallback = 'human') => ['human', 'ai_assisted', 'ai_generated'].includes(value) ? value : fallback;
const IMPORTANT_LOCK_KEY = 'getafe:news:important';
const contentSlug = (value, type) => {
  const slug = slugify(value);
  return (type === 'resolution' ? slug.slice(0, 180).replace(/-+$/, '') : slug) || null;
};
// An editor opened before these fields existed does not send them; keep what is saved.
const eventDetails = (body, existing) => {
  const pick = field => body[field] === undefined ? existing[field] : body[field];
  const price = eventPrice(pick('event_price'));
  return {
    event_location: String(pick('event_location') || '').trim() || null,
    event_performer: String(pick('event_performer') || '').trim() || null,
    event_price: price,
  };
};
const contentFields = (body, existing = {}) => {
  const type = ['news', 'event', 'meeting', 'resolution'].includes(body.content_type) ? body.content_type : (existing.content_type || 'news');
  const resolution = type === 'resolution';
  return {
    content_type: type,
    event_start_at: resolution ? null : body.event_start_at || null,
    event_end_at: resolution ? null : body.event_end_at || null,
    ...(['event', 'meeting'].includes(type) ? eventDetails(body, existing) : { event_location: null, event_performer: null, event_price: null }),
    // Resolutions have their own public archive and must never be placed in
    // the news, events, or homepage feeds, even if a stale form submits flags.
    show_in_news: !resolution && (body.show_in_news === undefined ? truthy(existing.show_in_news) : body.show_in_news === true),
    show_in_upcoming: !resolution && (body.show_in_upcoming === undefined ? truthy(existing.show_in_upcoming) : body.show_in_upcoming === true),
    show_in_events: !resolution && (body.show_in_events === undefined ? truthy(existing.show_in_events) : body.show_in_events === true),
    show_on_homepage: !resolution && (body.show_on_homepage === undefined ? truthy(existing.show_on_homepage) : body.show_on_homepage === true),
    send_to_newsletter: !resolution && (body.send_to_newsletter === undefined ? (existing.id ? truthy(existing.send_to_newsletter) : true) : body.send_to_newsletter === true),
  };
};

async function withNewsTransaction(work) {
  const pool = await getCmsPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    // Advisory locking also covers the zero-announcement case, where there
    // would otherwise be no row to lock while two requests are racing.
    await connection.execute('SELECT pg_advisory_xact_lock(hashtext(?))', [IMPORTANT_LOCK_KEY]);
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}

export async function getNewsArticles() {
  let rows;
  if (isGcp()) {
    const pool = await getCmsPool();
    rows = await tableRepository(pool, 'news').find({ select: '*' });
  } else {
    const db = await getLocalDb();
    rows = db.news;
  }
  const categories = await getCategories();
  return rows.map((article) => {
    const legacyVideoCover = !article.featured_video && /\.(?:mp4|m4v|webm|mov)(?:[?#]|$)/i.test(article.featured_image || '');
    const category = categories.find((item) => item.id === article.category_id);
    const legacyEvent = category && ['event', 'events'].includes(String(category.slug || category.name).toLowerCase());
    return {
      ...article,
      featured_image: legacyVideoCover ? '' : article.featured_image || '',
      featured_video: article.featured_video || (legacyVideoCover ? article.featured_image : ''),
      content_type: article.content_type || (legacyEvent ? 'event' : 'news'),
      event_start_at: article.event_start_at || null,
      event_end_at: article.event_end_at || null,
      show_in_news: article.content_type === 'resolution' ? false : article.show_in_news === undefined ? !legacyEvent : truthy(article.show_in_news),
      show_in_upcoming: article.content_type === 'resolution' ? false : article.show_in_upcoming === undefined ? legacyEvent : truthy(article.show_in_upcoming),
      show_in_events: article.content_type === 'resolution' ? false : article.show_in_events === undefined ? legacyEvent : truthy(article.show_in_events),
      show_on_homepage: article.content_type === 'resolution' ? false : article.show_on_homepage === undefined ? true : truthy(article.show_on_homepage),
    };
  });
}

export async function getNewsArticleBySlug(slug) {
  const articles = await getNewsArticles();
  return articles.find(n => n.slug === slug) || null;
}

export async function createNewsArticle(b, author_id) {
  const created = now();
  const allNews = await getNewsArticles();
  
  let baseSlug = contentSlug(b.slug || b.title, b.content_type);
  let finalSlug = baseSlug;
  let n = 2;
  while (finalSlug && allNews.some((x) => x.slug === finalSlug)) {
    finalSlug = `${baseSlug}-${n++}`;
  }

  const article = {
    id: id(),
    title: b.title.trim(),
    slug: finalSlug,
    excerpt: b.excerpt.trim(),
    content: b.content.trim(),
    featured_image: b.featured_image || "",
    featured_video: b.featured_video || "",
    gallery_images: Array.isArray(b.gallery_images) ? b.gallery_images : [],
    category_id: b.category_id || null,
    content_origin: contentOrigin(b.content_origin),
    author_id,
    status: b.status === "published" ? "published" : "draft",
    is_important: b.content_type !== 'resolution' && b.is_important === true,
    ...contentFields(b),
    published_at: b.status === "published" ? (b.published_at || created) : null,
    autosave_version: 0,
    last_autosaved_at: null,
    created_at: created,
    updated_at: created,
  };

  if (isGcp()) {
    const insert = async (connection) => {
      await tableRepository(connection, 'news').insert({ id: article.id, title: article.title, slug: article.slug, excerpt: article.excerpt, content: article.content, featured_image: article.featured_image, featured_video: article.featured_video, gallery_images: JSON.stringify(article.gallery_images), category_id: article.category_id, content_origin: article.content_origin, author_id: article.author_id, status: article.status, published_at: article.published_at, created_at: article.created_at, updated_at: article.updated_at, is_important: article.is_important, content_type: article.content_type, event_start_at: article.event_start_at, event_end_at: article.event_end_at, event_location: article.event_location, event_performer: article.event_performer, event_price: article.event_price, show_in_news: article.show_in_news, show_in_upcoming: article.show_in_upcoming, show_in_events: article.show_in_events, show_on_homepage: article.show_on_homepage, send_to_newsletter: article.send_to_newsletter, autosave_version: article.autosave_version, last_autosaved_at: article.last_autosaved_at });
      await syncContentMediaWithConnection(connection, 'news', article.id, {
        featuredImage: article.featured_image,
        featuredVideo: article.featured_video,
        galleryImages: article.gallery_images,
        inlineIds: inlineNewsMediaIds(article.content),
      });
    };
    if (article.is_important) {
      await withNewsTransaction(async (connection) => {
        await tableRepository(connection, 'news').update({ is_important: true }, { is_important: false });
        await insert(connection);
      });
    } else await withNewsTransaction(async (connection) => insert(connection));
  } else {
    const db = await getLocalDb();
    db.news.push(article);
    await saveLocalDb(db);
  }

  return article;
}

export async function updateNewsArticle(articleId, b, { expectedVersion = null, draftOnly = false } = {}) {
  const allNews = await getNewsArticles();
  const existing = allNews.find(n => n.id === articleId);
  if (!existing) return null;
  // Autosave must never take a public story offline. Moving one back to draft is
  // a deliberate save through the normal update.
  if (draftOnly && existing.status === 'published') {
    throw Object.assign(new Error('This story is already published. Use Publish changes to update it.'), { status: 409, code: 'ARTICLE_PUBLISHED' });
  }

  // Draft autosaves can omit immutable editor metadata. Resolve the type once
  // and use it for both slug policy and persistence so a resolution stays one.
  const contentType = ['news', 'event', 'meeting', 'resolution'].includes(b.content_type)
    ? b.content_type
    : existing.content_type || 'news';
  const content = { ...b, content_type: contentType };
  let baseSlug = contentSlug(b.slug || b.title, contentType);
  let finalSlug = baseSlug;
  let n = 2;
  while (finalSlug && allNews.some((x) => x.slug === finalSlug && x.id !== articleId)) {
    finalSlug = `${baseSlug}-${n++}`;
  }
  
  const updated = now();
  const newStatus = b.status === "published" ? "published" : "draft";
  const placement = contentFields(content, existing);
  const important = placement.content_type !== 'resolution' && (b.is_important === undefined ? Boolean(existing.is_important) : b.is_important === true);
  const newPublishedAt = newStatus === "published" ? (b.published_at || existing.published_at || updated) : null;

  if (isGcp()) {
    const update = async (connection) => {
      const [rows, result] = await connection.execute(
        `UPDATE news SET title=?, slug=?, excerpt=?, content=?, featured_image=?, featured_video=?, gallery_images=?, category_id=?, content_origin=?, status=?, published_at=?, updated_at=?, is_important=?, content_type=?, event_start_at=?, event_end_at=?, event_location=?, event_performer=?, event_price=?, show_in_news=?, show_in_upcoming=?, show_in_events=?, show_on_homepage=?, send_to_newsletter=?, autosave_version=autosave_version+1, last_autosaved_at=?
         WHERE id=?${expectedVersion === null ? '' : ' AND autosave_version=?'}${draftOnly ? " AND status<>'published'" : ''}`,
        [b.title.trim(), finalSlug, b.excerpt.trim(), b.content.trim(), b.featured_image || "", b.featured_video ?? existing.featured_video ?? "", JSON.stringify(Array.isArray(b.gallery_images) ? b.gallery_images : existing.gallery_images || []), b.category_id || null, contentOrigin(b.content_origin, contentOrigin(existing.content_origin)), newStatus, newPublishedAt, updated, important, placement.content_type, placement.event_start_at, placement.event_end_at, placement.event_location, placement.event_performer, placement.event_price, placement.show_in_news, placement.show_in_upcoming, placement.show_in_events, placement.show_on_homepage, placement.send_to_newsletter, updated, articleId, ...(expectedVersion === null ? [] : [expectedVersion])],
      );
      if (!result.rowCount) throw Object.assign(new Error('This draft was changed in another window. Reload it before saving.'), { status: 409, code: 'DRAFT_CONFLICT' });
      await syncContentMediaWithConnection(connection, 'news', articleId, {
        featuredImage: b.featured_image || '',
        featuredVideo: b.featured_video ?? existing.featured_video ?? '',
        galleryImages: Array.isArray(b.gallery_images) ? b.gallery_images : existing.gallery_images || [],
        inlineIds: inlineNewsMediaIds(b.content),
      });
      return rows;
    };
    if (important) {
      await withNewsTransaction(async (connection) => {
        await tableRepository(connection, 'news').update([{ is_important: true }, sqlText`id<>${articleId}`], { is_important: false });
        await update(connection);
      });
    } else await withNewsTransaction(async (connection) => update(connection));
  } else {
    const db = await getLocalDb();
    const index = db.news.findIndex(n => n.id === articleId);
    db.news[index] = { 
      ...existing, 
      title: b.title.trim(), slug: finalSlug, excerpt: b.excerpt.trim(), content: b.content.trim(),
      featured_image: b.featured_image || "", featured_video: b.featured_video ?? existing.featured_video ?? "", gallery_images: Array.isArray(b.gallery_images) ? b.gallery_images : existing.gallery_images || [], category_id: b.category_id || null, content_origin: contentOrigin(b.content_origin, contentOrigin(existing.content_origin)),
      status: newStatus, published_at: newPublishedAt, updated_at: updated, is_important: important, autosave_version: Number(existing.autosave_version || 0) + 1, last_autosaved_at: updated, ...placement
    };
    await saveLocalDb(db);
  }

  return { ...existing, title: b.title.trim(), slug: finalSlug, excerpt: b.excerpt.trim(), content: b.content.trim(), featured_image: b.featured_image || "", featured_video: b.featured_video ?? existing.featured_video ?? "", gallery_images: Array.isArray(b.gallery_images) ? b.gallery_images : existing.gallery_images || [], category_id: b.category_id || null, content_origin: contentOrigin(b.content_origin, contentOrigin(existing.content_origin)), status: newStatus, published_at: newPublishedAt, updated_at: updated, is_important: important, autosave_version: Number(existing.autosave_version || 0) + 1, last_autosaved_at: updated, ...placement };
}

export async function deleteNewsArticle(articleId) {
  if (isGcp()) {
    const pool = await getCmsPool();
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await deleteContentMediaForContent(connection, 'news', articleId);
      await tableRepository(connection, 'news').delete({ id: articleId });
      await connection.commit();
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    } finally {
      connection.release();
    }
  } else {
    const db = await getLocalDb();
    const index = db.news.findIndex(n => n.id === articleId);
    if (index >= 0) {
      db.news.splice(index, 1);
      await saveLocalDb(db);
    }
  }
}

export async function bulkUpdateNewsArticles(articleIds, action) {
  const ids = [...new Set((articleIds || []).filter(Boolean))];
  if (!ids.length) return 0;

  if (isGcp()) {
    const pool = await getCmsPool();
    const placeholders = ids.map(() => '?').join(',');
    if (action === 'delete') {
      await pool.execute(`DELETE FROM content_media WHERE content_type='news' AND content_id IN (${placeholders})`, ids);
      const [result] = await pool.execute(`DELETE FROM news WHERE id IN (${placeholders})`, ids);
      return result.affectedRows || 0;
    }
    if (!['published', 'draft'].includes(action)) throw new Error('Unsupported bulk action');
    // Stories that are already public keep their original publication date.
    const updated = now();
    const [result] = action === 'published'
      ? await pool.execute(`UPDATE news SET status='published', published_at=COALESCE(published_at,?), updated_at=? WHERE id IN (${placeholders})`, [updated, updated, ...ids])
      : await pool.execute(`UPDATE news SET status='draft', published_at=NULL, updated_at=? WHERE id IN (${placeholders})`, [updated, ...ids]);
    return result.affectedRows || 0;
  }

  const db = await getLocalDb();
  const selected = new Set(ids);
  const before = db.news.length;
  if (action === 'delete') db.news = db.news.filter((article) => !selected.has(article.id));
  else if (['published', 'draft'].includes(action)) {
    const updated = now();
    db.news = db.news.map((article) => selected.has(article.id)
      ? { ...article, status: action, published_at: action === 'published' ? (article.published_at || updated) : null, updated_at: updated }
      : article);
  } else throw new Error('Unsupported bulk action');
  await saveLocalDb(db);
  return action === 'delete' ? before - db.news.length : db.news.filter((article) => selected.has(article.id)).length;
}
