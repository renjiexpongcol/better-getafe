import { tableRepository } from '../database/tableRepository.js'
import crypto from 'node:crypto'
import { writeCitizenFile, deleteCitizenFile } from './storage.js'

export function submissionId(scope, values) {
  // Existing TEXT primary keys enforce uniqueness across replicas and restarts.
  return crypto.createHash('sha256').update(JSON.stringify([scope, ...values])).digest('hex')
}

export async function persistDocument(db, { applicationId, userId, name, bytes, type, status, kind, createdAt }) {
  const documentId = submissionId('document', [applicationId, userId, kind, name, type, crypto.createHash('sha256').update(bytes).digest('hex')])
  const extension = type === 'application/pdf' ? 'pdf' : type === 'image/png' ? 'png' : 'jpg'
  const storagePath = `citizen-private/documents/${userId}/${documentId}.${extension}`
  let uploadAttempted = false, commitAttempted = false
  await db.exec('BEGIN')
  try {
    // Keep the lock through cleanup so a failing request cannot delete the
    // object being uploaded by a concurrent retry of the same document.
    await db.prepare('SELECT pg_advisory_xact_lock(hashtext(?), hashtext(?))').get('document-upload', documentId)
    const existing = await tableRepository(db, 'application_documents').findOne({ select: '*', where: { id: documentId } })
    if (existing) {
      await db.exec('COMMIT')
      return { document: existing, created: false }
    }
    uploadAttempted = true
    await writeCitizenFile(storagePath, bytes, type)
    await tableRepository(db, 'application_documents').insert({ id: documentId, application_id: applicationId, user_id: userId, name, storage_path: storagePath, verification_status: status, document_kind: kind, created_at: createdAt })
    commitAttempted = true
    await db.exec('COMMIT')
    return { document: { id: documentId, name, verification_status: status }, created: true }
  } catch (error) {
    if (uploadAttempted && !commitAttempted) {
      // Nothing has committed, and the advisory lock still protects this key.
      try { await deleteCitizenFile(storagePath) }
      catch {
        console.error(JSON.stringify({ event: 'document_cleanup_required', documentId }))
      }
    } else if (commitAttempted) {
      // A lost COMMIT acknowledgement is ambiguous. Preserve the object and
      // let the deterministic identifier make a retry safe.
      console.error(JSON.stringify({ event: 'document_commit_requires_reconciliation', documentId }))
    }
    await db.exec('ROLLBACK').catch(() => {})
    throw error
  }
}

export async function optionalSubmissionNotification(work, submissionId) {
  try { return await work() }
  catch {
    console.error(JSON.stringify({ event: 'submission_notification_failed', submissionId }))
    return null
  }
}
