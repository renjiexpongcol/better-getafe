import { useCallback, useEffect, useState } from 'react'
import { hasPermission } from '@getafe/auth-client'
import { Button, Field, LoadingState } from '@getafe/ui'
import { requestJson } from '../services/apiTransport'
import { uploadMediaFile } from '../services/mediaUpload'

const endpoint = '/api/admin/public-content/page-student-handbook'
const title = 'Official Student Handbook | Colegio de Getafe'

export default function AdminStudentHandbook({ user }) {
  const [record,setRecord] = useState()
  const [file,setFile] = useState(null)
  const [uploaded,setUploaded] = useState(null)
  const [loading,setLoading] = useState(true)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [message,setMessage] = useState('')
  const canUpload = hasPermission(user,'content.media.manage')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    setFile(null)
    setUploaded(null)
    try { setRecord((await requestJson(endpoint)).item) }
    catch (failure) { setError(failure.message) }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])

  async function save(published) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      let mediaId = record?.content?.mediaId || ''
      if (published) {
        if (!canUpload || !/\.pdf$/i.test(file?.name || '') || (file.type && file.type !== 'application/pdf')) {
          throw new Error('Choose a PDF file to publish.')
        }
        const media = uploaded || await uploadMediaFile(file)
        setUploaded(media)
        mediaId = media.id
      }
      const { item } = await requestJson(endpoint, {
        method: 'PUT',
        body: JSON.stringify({ title, kind: 'page', version: record?.version || 0, published, content: { mediaId } }),
        errorContext: 'form',
      })
      setRecord(item)
      setFile(null)
      setUploaded(null)
      setMessage(published ? 'The handbook PDF is published.' : 'The handbook PDF is unpublished.')
    } catch (failure) { setError(failure.message) }
    finally { setBusy(false) }
  }

  return <section className="handbook-admin" aria-labelledby="handbook-admin-title">
    <h2 id="handbook-admin-title">Colegio de Getafe Student Handbook</h2>
    <p>Publish the official PDF to the Education &amp; Scholarships page.</p>
    {loading ? <LoadingState label="Loading handbook settings…" /> : record !== undefined && <>
      {record?.published && record.file && <p><strong>Published PDF</strong> · {record.file.name}</p>}
      {record?.published && !record.file && <p>The published PDF is unavailable. Upload a replacement to restore the public link.</p>}
      {canUpload ? <form onSubmit={event => { event.preventDefault(); void save(true) }}>
        <Field label="Student handbook PDF" hint="Publishing a new PDF replaces the current link.">
          <input key={record?.version} type="file" accept=".pdf,application/pdf" disabled={busy} onChange={event => {
            setFile(event.target.files[0] || null)
            setUploaded(null)
            setError('')
            setMessage('')
          }} />
        </Field>
        <div className="handbook-admin-actions">
          <Button type="submit" disabled={!file || busy}>{busy ? 'Saving…' : 'Publish PDF'}</Button>
          {record?.published && <Button variant="outline" disabled={busy} onClick={() => void save(false)}>Unpublish PDF</Button>}
        </div>
      </form> : <>
        <p>Media Library permission is required to upload a PDF.</p>
        {record?.published && <Button variant="outline" busy={busy} onClick={() => void save(false)}>Unpublish PDF</Button>}
      </>}
    </>}
    {error && <div className="handbook-admin-actions">
      <p role="alert">{error}</p>
      <Button variant="outline" disabled={busy} onClick={() => void load()}>Reload handbook status</Button>
    </div>}
    {message && <p role="status">{message}</p>}
  </section>
}
