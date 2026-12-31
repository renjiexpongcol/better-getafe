import { withRepository, withTransaction } from '../database/orm.js'
import { ManagedContent, ManagedContentAudit } from '../entities/index.js'

const summary = { key: true, title: true, kind: true, published: true, version: true, updated_at: true }
const full = { ...summary, content: true }

export function managedContentRepository() {
  return {
    async list() {
      return withRepository(ManagedContent, contents => contents.find({ select: summary, order: { title: 'ASC', key: 'ASC' } }))
    },
    async find(key, admin = false) {
      return withRepository(ManagedContent, contents => contents.findOne({ select: full, where: admin ? { key } : { key, published: true } }))
    },
    async save(key, data, actorId) {
      return withTransaction(async manager => {
        const contents = manager.getRepository(ManagedContent.name)
        // A per-key advisory lock also serializes concurrent first-time creates.
        await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`managed-content:${key}`])
        const old = await contents.findOne({ where: { key }, lock: { mode: 'pessimistic_write' } })
        if (Number(data.version) !== (old?.version || 0)) throw Object.assign(new Error('This content changed. Reload it before saving.'), { status: 409 })
        const version = (old?.version || 0) + 1
        await contents.upsert({ key, title: data.title, kind: data.kind, content: data.content, published: data.published, version, updated_by: actorId, updated_at: () => 'CURRENT_TIMESTAMP' }, ['key'])
        await manager.insert(ManagedContentAudit.name, { content_key: key, actor_id: actorId, action: old ? 'updated' : 'created', version, previous_content: old })
        return contents.findOne({ select: full, where: { key } })
      })
    },
  }
}
