import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { publicationMonth, resolutionArchives } from '../server/src/services/resolutionArchives.js'
import { ownedSearch } from '../src/routeRegistry.js'

test('resolution archive, search and pagination parameters survive canonical navigation', () => {
  assert.equal(ownedSearch('/resolutions', '?month=2013-09&search=Council&page=2&unrelated=remove'), '?month=2013-09&search=Council&page=2')
})

const db = { news: [] }
let nextId = 0
mock.module('../server/src/services/database.js', { namedExports: { getCmsPool: async () => { throw new Error('Unexpected database access') } } })
mock.module('../server/src/repositories/postgresCompatibility.js', { namedExports: {
  getLocalDb: async () => db, saveLocalDb: async () => {}, isGcp: () => false,
  id: () => `resolution-${++nextId}`, slugify: text => text.toLowerCase().replace(/[^a-z0-9]+/g, '-'), now: () => '2026-11-30T00:00:00Z',
} })
mock.module('../server/src/repositories/categoryRepository.js', { namedExports: { getCategories: async () => [] } })
mock.module('../server/src/repositories/contentMediaRepository.js', { namedExports: { deleteContentMediaForContent: async () => {}, syncContentMediaWithConnection: async () => {} } })
mock.module('../server/src/services/sanitizeHtml.js', { namedExports: { inlineNewsMediaIds: () => [] } })
const { createNewsArticle, updateNewsArticle, getNewsArticles } = await import('../server/src/repositories/newsRepository.js')
const { newsPageFilter, getNewsPage } = await import('../server/src/repositories/newsPage.js')

test('resolution drafts, edits and publication use the existing content repository', async () => {
  const content = { title: 'Resolution No. 17', excerpt: 'Municipal disaster coordinating council.', content: '<p>Approved resolution.</p>', content_type: 'resolution' }
  const draft = await createNewsArticle(content, 'editor')
  assert.equal(draft.content_type, 'resolution')
  assert.equal(draft.status, 'draft')
  assert.equal(draft.published_at, null)
  assert.equal(draft.show_in_news, false)
  assert.equal(draft.show_on_homepage, false)
  assert.deepEqual(resolutionArchives(await getNewsArticles()), [])
  const published = await updateNewsArticle(draft.id, { ...content, title: 'Resolution No. 17, Series of 2013', status: 'published', published_at: '2013-09-24T08:00:00+08:00' })
  assert.equal(published.content_type, 'resolution')
  assert.equal(published.status, 'published')
  assert.deepEqual(resolutionArchives(await getNewsArticles()), [{ month: '2013-09', count: 1 }])
  await updateNewsArticle(draft.id, { ...content, status: 'draft' })
  assert.deepEqual(resolutionArchives(await getNewsArticles()), [])
})

test('resolution draft autosaves keep resolution type and update without a revision guard', async () => {
  const draft = await createNewsArticle({
    content_type: 'resolution',
    title: 'SB Resolution 149',
    excerpt: 'Council resolution',
    content: '<p>Draft resolution.</p>',
  }, 'editor')

  const autosaved = await updateNewsArticle(draft.id, {
    title: 'SB Resolution 149, Series of 2013',
    excerpt: 'Updated council resolution',
    content: '<p>Updated draft.</p>',
    status: 'draft',
  })

  assert.equal(autosaved.content_type, 'resolution')
  assert.equal(autosaved.status, 'draft')
  assert.match(autosaved.slug, /^sb-resolution-149/)
  assert.equal((await getNewsArticles()).find(item => item.id === draft.id).content_type, 'resolution')
})

test('archives exclude drafts, future records and other content, with Manila month boundaries', () => {
  assert.equal(publicationMonth('2013-08-31T16:00:00Z'), '2013-09')
  assert.equal(publicationMonth('not a date'), '')
  const base = { content_type: 'resolution', status: 'published', published_at: '2013-08-31T16:00:00Z' }
  assert.deepEqual(resolutionArchives([
    base, { ...base, published_at: '2013-09-03T00:00:00Z' },
    { ...base, published_at: '2013-08-30T00:00:00Z' },
    { ...base, status: 'draft' }, { ...base, content_type: 'news' },
    { ...base, published_at: '2030-01-01T00:00:00Z' }, { ...base, published_at: null },
  ], new Date('2026-11-30T00:00:00Z')), [{ month: '2013-09', count: 2 }, { month: '2013-08', count: 1 }])
})

test('long resolution titles retain distinct, usable public URLs', async () => {
  const body = { content_type: 'resolution', title: 'A resolution concerning municipal development '.repeat(5), excerpt: 'Summary', content: '<p>Resolution text</p>' }
  const first = await createNewsArticle(body, 'editor')
  const second = await createNewsArticle(body, 'editor')
  assert.ok(first.slug.length <= 200)
  assert.ok(second.slug.length <= 200)
  assert.notEqual(first.slug, second.slug)
  const edited = await updateNewsArticle(first.id, { ...body, title: body.title + ' amended' })
  assert.ok(edited.slug.length <= 200)
  assert.notEqual(edited.slug, second.slug)
})

test('SQL archive filtering is parameterized and preserves publication visibility', async () => {
  const query = { type: 'resolution', published_month: '2013-09', page: 1, limit: 20 }
  const filter = newsPageFilter(query)
  assert.match(filter.clause, /n.status='published'/)
  assert.match(filter.clause, /n.published_at<=CURRENT_TIMESTAMP/)
  assert.match(filter.clause, /Asia\/Manila/)
  assert.deepEqual(filter.values, ['resolution', '2013-09'])
  const calls = []
  const pool = { execute: async (sql, values) => {
    calls.push({ sql, values })
    if (calls.length === 1) return [[{ total: 1, published: 1, draft: 0 }]]
    if (calls.length === 2) return [[{ id: 'resolution', content_type: 'resolution' }]]
    return [[{ month: '2013-09', count: 1 }, { month: '2013-08', count: 2 }]]
  } }
  const page = await getNewsPage(query, { pool })
  assert.equal(page.items[0].content_type, 'resolution')
  assert.equal(page.archives.length, 2, 'archives include months outside the current filter')
  assert.match(calls[2].sql, /"status" = \? AND published_at<=CURRENT_TIMESTAMP/)
  assert.deepEqual(calls[2].values, ['resolution', 'published'])
  assert.match(newsPageFilter({ display: 'resolutions' }, { admin: true }).clause, /content_type='resolution'/)
})
