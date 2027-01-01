import { sqlText, tableRepository } from '../database/tableRepository.js';
import { getCmsPool } from '../services/database.js';
import { isGcp } from './postgresCompatibility.js';

export function newsPageFilter(query, { admin = false } = {}) {
  const where = [], values = [];
  const add = (sql, ...params) => { where.push(sql); values.push(...params); };
  if (!admin || query.important) add("n.status='published' AND n.published_at IS NOT NULL AND n.published_at<=CURRENT_TIMESTAMP");
  if (query.important) add('n.is_important=TRUE AND n.show_on_homepage=TRUE');
  if (admin && query.status) add('n.status=?', query.status);
  // Public resolution requests are served only from their dedicated archive.
  // This also protects feeds and homepage queries from legacy visibility flags.
  if (!admin && query.type !== 'resolution' && query.display !== 'resolutions') add("n.content_type IS DISTINCT FROM 'resolution'");
  if (query.type) add('n.content_type=?', query.type);
  if (query.display === 'resolutions') add("n.content_type='resolution'");
  const field = { news: 'show_in_news', upcoming: 'show_in_upcoming', events: 'show_in_events', homepage: 'show_on_homepage' }[query.display];
  if (field) add(`n.${field}=TRUE`);
  if (query.homepage) add('n.show_on_homepage=TRUE');
  if (query.category) add('(n.category_id=? OR c.slug=?)', query.category, query.category);
  if (query.search) add("strpos(lower(concat_ws(' ',n.title,n.excerpt,n.content)),lower(?))>0", query.search);
  if (query.month) {
    const [year, month] = query.month.split('-').map(Number);
    const from = new Date(`${query.month}-01T00:00:00+08:00`);
    const until = new Date(Date.UTC(year, month, 1) - 8 * 3600000);
    add("n.content_type IN ('event','meeting') AND n.event_start_at<? AND COALESCE(n.event_end_at,n.event_start_at)>=?", until, from);
  }
  if (query.day) add("to_char(n.published_at AT TIME ZONE 'Asia/Manila','YYYY-MM-DD')=?", query.day);
  if (query.published_month) add("to_char(n.published_at AT TIME ZONE 'Asia/Manila','YYYY-MM')=?", query.published_month);
  if (['upcoming','past'].includes(query.temporal)) add(`n.content_type IN ('event','meeting') AND n.event_start_at IS NOT NULL AND COALESCE(n.event_end_at,n.event_start_at)${query.temporal === 'upcoming' ? '>=' : '<'}CURRENT_TIMESTAMP`);
  const order = query.sort === 'title' ? 'n.title ASC,n.id ASC' : query.sort === 'oldest' ? "COALESCE(n.published_at,'1970-01-01'::timestamptz) ASC,n.id ASC"
    : query.sort === 'event_soonest' || query.temporal === 'upcoming' || query.display === 'upcoming' ? "COALESCE(n.event_start_at,'1970-01-01'::timestamptz) ASC,n.id ASC"
      : query.display === 'events' ? "COALESCE(n.event_start_at,'1970-01-01'::timestamptz) DESC,n.id ASC" : "COALESCE(n.published_at,'1970-01-01'::timestamptz) DESC,n.id ASC";
  return { clause: where.length ? ' WHERE ' + where.join(' AND ') : '', values, order };
}
export async function getNewsPage(query, options = {}) {
  if (!options.pool && !isGcp()) return null;
  const pool = options.pool || await getCmsPool();
  const { clause, values, order } = newsPageFilter(query, options);
  // The filter writes ? where a value goes, and sqlText takes the text between the values.
  const source = { as: 'n', join: [{ left: 'categories', as: 'c', on: sqlText`c.id=n.category_id` }], where: clause ? sqlText(clause.replace(' WHERE ', '').split('?'), ...values) : {} };
  const counts = await tableRepository(pool, 'news').findOne({ ...source, select: [sqlText`count(*)::int AS total`, sqlText`count(*) FILTER (WHERE n.status='published')::int AS published`, sqlText`count(*) FILTER (WHERE n.status='draft')::int AS draft`] });
  const total = Number(counts.total), pages = Math.max(1, Math.ceil(total / query.limit)), page = Math.min(query.page, pages);
  const items = await tableRepository(pool, 'news').find({ ...source, select: '*', order: sqlText([order]), take: query.limit, skip: (page - 1) * query.limit });
  let archives;
  if (!options.admin && query.type === 'resolution') {
    archives = await tableRepository(pool, 'news').find({ select: [sqlText`to_char(published_at AT TIME ZONE 'Asia/Manila','YYYY-MM') AS month`, sqlText`count(*)::int AS count`], where: [{ content_type: 'resolution', status: 'published' }, sqlText`published_at<=CURRENT_TIMESTAMP`], group: sqlText`month`, order: sqlText`month DESC` });
  }
  return { items, total, pages, page, limit: query.limit, hasNext: page < pages, hasPrevious: page > 1,
    ...(archives ? { archives } : {}),
    ...(options.admin ? { statusCounts: { published: Number(counts.published), draft: Number(counts.draft) } } : {}) };
}
