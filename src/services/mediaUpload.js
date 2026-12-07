import { apiFetch, requestJson } from './apiTransport.js'

const post = (path, body) => requestJson(path, {
  method: 'POST', body: JSON.stringify(body), errorContext: 'form',
})
const uploadErrors = {
  400: 'The upload link is invalid. Select the file again to start a new upload.',
  401: 'Your session expired. Sign in again and retry the upload.',
  403: 'The upload was denied or expired. Select the file again to retry.',
  413: 'The file exceeds the upload size limit.',
  415: 'Choose a supported image, video, audio, PDF, Office, or text file.',
  422: 'The file could not be validated as a supported media format.',
  502: 'Media storage could not receive the file. Try again shortly.',
}

const documentTypes = {
  pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain', csv: 'text/csv',
}

export const documentFileAccept = Object.keys(documentTypes).map(extension => `.${extension}`).join(',')
const fileExtension = file => file.name.toLowerCase().split('.').pop()
export const isDocumentFile = file => Object.hasOwn(documentTypes, fileExtension(file))

const extensionTypes = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif',
  mp4: 'video/mp4', m4v: 'video/x-m4v', webm: 'video/webm', mov: 'video/quicktime',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac', aac: 'audio/aac',
  ...documentTypes,
}

export async function uploadMediaFile(file, { context = 'media', folder } = {}) {
  const extension = fileExtension(file)
  const reportedType = Object.values(extensionTypes).includes(file.type) ? file.type : ''
  const contentType = reportedType || extensionTypes[extension]
  if (!contentType || (reportedType && extensionTypes[extension] !== reportedType)) {
    throw new Error('Choose a supported file type and make sure its filename extension matches.')
  }
  try {
    const grant = await post('/api/storage/upload-url', {
      filename: file.name, contentType, fileSize: file.size, context,
      ...(folder ? { folder } : {}),
    })
    if (grant.reused) return grant.media
    const url = new URL(grant.uploadUrl, window.location.origin)
    const options = { method: 'PUT', headers: { 'Content-Type': contentType }, body: file }
    if (url.hostname.endsWith('.blob.core.windows.net')) options.headers['x-ms-blob-type'] = 'BlockBlob'
    const result = url.origin === window.location.origin
      ? await apiFetch(url.pathname + url.search, options)
      : await fetch(url, { ...options, credentials: 'omit' })
    if (!result.ok) {
      const error = await result.json().catch(() => null)
      const referenceId = error?.error?.referenceId || error?.referenceId
      const reference = typeof referenceId === 'string' && /^ERR-[A-Z0-9-]{1,32}$/i.test(referenceId)
        ? ` Reference ${referenceId}.`
        : ''
      const message = uploadErrors[result.status] || 'The server could not finish uploading the file. Try again.'
      const retryAfter = Number(result.headers.get('Retry-After')) || Number(error?.retryAfter) || Number(error?.error?.retryAfter) || 0
      const code = error?.error || error?.code
      throw Object.assign(new Error(message + reference), { code, retryAfter })
    }
    return await post('/api/media/complete', { storagePath: grant.storagePath })
  } catch (error) {
    if (error.code === 'MEDIA_WRITES_PAUSED') throw new Error('Media uploads are paused during storage migration. Check the cutover status in Settings → Storage.')
    if (error.code === 'rate_limited' || error.code === 'temporarily_blocked') {
      const seconds = Math.min(300, Math.max(1, Number(error.retryAfter) || 1))
      throw Object.assign(new Error(error.code === 'temporarily_blocked'
        ? `The server temporarily paused uploads. Wait ${seconds} seconds before uploading the remaining files.`
        : `The upload limit was reached. Wait ${seconds} seconds before uploading the remaining files.`), { code: error.code, retryAfter: seconds })
    }
    throw error
  }
}

export const uploadMediaImage = uploadMediaFile
