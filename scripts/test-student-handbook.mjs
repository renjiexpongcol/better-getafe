import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import express from 'express'
import { createApiSecurityMiddleware } from '../server/src/services/apiRoutePolicy.js'
import { registerManagedContentRoutes } from '../server/src/services/managedContentRoutes.js'

test('the public handbook exposes only the active PDF selected by an editor', async t => {
  const pdf = { id: '11111111-1111-4111-8111-111111111111', status: 'active', content_type: 'application/pdf', original_filename: 'handbook.pdf', storage_path: 'media/handbook.pdf' }
  const image = { ...pdf, id: '22222222-2222-4222-8222-222222222222', content_type: 'image/png' }
  const media = new Map([[pdf.id, pdf], [image.id, image]])
  let record = null
  const app = express()
  app.use(express.json())
  app.use('/api', createApiSecurityMiddleware({
    authenticate: req => req.get('X-Test-Editor') === '1' ? { id: 'editor', kind: 'cms', role: 'super_admin' } : null,
    isRevoked: async () => false,
    validateAccount: async () => true,
    authorize: async (_req, permission) => assert.equal(permission, 'content.news.manage'),
  }))
  registerManagedContentRoutes(app, {
    admin: (req,res,next) => {
      if (req.get('X-Test-Editor') !== '1') return res.sendStatus(401)
      req.admin = { id: 'editor' }
      return next()
    },
    permission: () => (_req,_res,next) => next(),
    repository: {
      find: async (_key, includeDraft) => includeDraft || record?.published ? record : null,
      save: async (key, data) => { record = { key, ...data, version: data.version + 1 }; return record },
    },
    findMedia: async id => media.get(id),
    downloadUrl: async key => '/uploads/' + key,
  })
  const server = app.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const base = 'http://127.0.0.1:' + server.address().port
  const publicEndpoint = base + '/api/public/content/page-student-handbook'
  const adminEndpoint = base + '/api/admin/public-content/page-student-handbook'
  const saveContent = (content, published, editor = true) => fetch(adminEndpoint, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Test-Editor': editor ? '1' : '0' },
    body: JSON.stringify({ kind: 'page', title: 'Student Handbook', version: record?.version || 0, published, content }),
  })
  const save = (mediaId, published, editor) => saveContent({ mediaId }, published, editor)
  const openPdf = () => fetch(publicEndpoint + '?download=1', { redirect: 'manual' })
  const readPageState = async () => (await fetch(publicEndpoint)).json()

  assert.equal((await save(pdf.id, true, false)).status, 401)
  assert.equal((await saveContent('not a content document', true)).status, 422)
  const draft = await save(pdf.id, false)
  assert.equal(draft.status, 200, await draft.text())
  assert.equal((await save(image.id, true)).status, 422)
  const editorView = await fetch(adminEndpoint, { headers: { 'X-Test-Editor': '1' } })
  assert.equal(editorView.status, 200)
  assert.equal((await editorView.json()).item.file.id, pdf.id)
  assert.deepEqual(await readPageState(), { item: null })
  assert.equal((await openPdf()).status, 404)

  const published = await save(pdf.id, true)
  assert.equal(published.status, 200)
  assert.deepEqual((await published.json()).item.file, { id: pdf.id, name: 'handbook.pdf' })
  assert.deepEqual(await readPageState(), { item: { content: { available: true } } })
  const download = await openPdf()
  assert.equal(download.status, 302)
  assert.equal(download.headers.get('location'), '/uploads/media/handbook.pdf')
  assert.equal(download.headers.get('cache-control'), 'no-store')

  assert.equal((await save(pdf.id, false)).status, 200)
  assert.equal((await openPdf()).status, 404)
  assert.equal((await save(pdf.id, true)).status, 200)
  media.delete(pdf.id)
  assert.deepEqual(await readPageState(), { item: { content: { available: false } } })
  assert.equal((await openPdf()).status, 404)
})
