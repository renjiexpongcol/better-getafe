import { TextDecoder } from 'node:util'

export const MEDIA_EXTENSIONS = Object.freeze({
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'video/mp4': 'mp4',
  'video/x-m4v': 'm4v',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/flac': 'flac',
  'audio/aac': 'aac',
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'text/plain': 'txt',
  'text/csv': 'csv',
})

export const MEDIA_TYPES = Object.freeze(Object.keys(MEDIA_EXTENSIONS))
export const MAX_VIDEO_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024
export const MEDIA_SIGNATURE_BYTES = 64 * 1024
export const INLINE_MEDIA_TYPES = new Set(MEDIA_TYPES.filter(type =>
  type.startsWith('image/') || type.startsWith('video/') || type.startsWith('audio/') || type === 'application/pdf'))
export const IMAGE_MEDIA_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif'])
export const DOCUMENT_MEDIA_TYPES = new Set(MEDIA_TYPES.filter(type => !type.startsWith('image/')))
export const NEWS_INLINE_MEDIA_LIMITS = Object.freeze({
  'image/jpeg': 5 * 1024 * 1024,
  'image/png': 5 * 1024 * 1024,
  'image/webp': 5 * 1024 * 1024,
  'audio/mpeg': 20 * 1024 * 1024,
  'audio/wav': 20 * 1024 * 1024,
  'audio/ogg': 20 * 1024 * 1024,
  'video/mp4': MAX_VIDEO_UPLOAD_BYTES,
  'video/webm': MAX_VIDEO_UPLOAD_BYTES,
})

export function mediaUploadLimit(contentType, defaultLimitBytes, videoLimitBytes = MAX_VIDEO_UPLOAD_BYTES) {
  if (contentType?.startsWith('video/')) {
    const configuredVideoLimit = Number(videoLimitBytes)
    return Math.min(MAX_VIDEO_UPLOAD_BYTES, Number.isSafeInteger(configuredVideoLimit) && configuredVideoLimit > 0 ? configuredVideoLimit : MAX_VIDEO_UPLOAD_BYTES)
  }
  return defaultLimitBytes
}

export function newsInlineMediaLimit(contentType) {
  return NEWS_INLINE_MEDIA_LIMITS[contentType] || 0
}

const startsWith = (bytes, signature) => bytes.length >= signature.length && bytes.subarray(0, signature.length).equals(Buffer.from(signature))
const hasFtyp = (bytes, brands) => bytes.length >= 12 && bytes.toString('ascii', 4, 8) === 'ftyp'
  && brands.includes(bytes.toString('ascii', 8, 12).toLowerCase())

export function mediaSignatureMatches(bytes, contentType) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 1) return false
  if (contentType === 'text/plain' || contentType === 'text/csv') {
    if (bytes.includes(0)) return false
    try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); return true } catch { return false }
  }
  if (bytes.length < 4) return false
  switch (contentType) {
    case 'image/jpeg': return startsWith(bytes, [0xff, 0xd8, 0xff])
    case 'image/png': return startsWith(bytes, [137, 80, 78, 71, 13, 10, 26, 10])
    case 'image/webp': return bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
    case 'image/gif': return ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))
    case 'image/avif': return hasFtyp(bytes, ['avif', 'avis'])
    case 'video/mp4':
    case 'video/x-m4v': return hasFtyp(bytes, ['isom', 'iso2', 'mp41', 'mp42', 'avc1', 'm4v '])
    case 'video/quicktime': return hasFtyp(bytes, ['qt  '])
    case 'video/webm': return startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])
    case 'audio/mpeg': return startsWith(bytes, 'ID3') || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
    case 'audio/mp4': return hasFtyp(bytes, ['m4a ', 'isom', 'mp42'])
    case 'audio/wav': return bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE'
    case 'audio/ogg': return startsWith(bytes, 'OggS')
    case 'audio/flac': return startsWith(bytes, 'fLaC')
    case 'audio/aac': return bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0
    case 'application/pdf': return startsWith(bytes, '%PDF-')
    case 'application/msword':
    case 'application/vnd.ms-excel':
    case 'application/vnd.ms-powerpoint': return startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': return startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) && bytes.includes(Buffer.from('[Content_Types].xml')) && bytes.includes(Buffer.from('word/'))
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': return startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) && bytes.includes(Buffer.from('[Content_Types].xml')) && bytes.includes(Buffer.from('xl/'))
    case 'application/vnd.openxmlformats-officedocument.presentationml.presentation': return startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) && bytes.includes(Buffer.from('[Content_Types].xml')) && bytes.includes(Buffer.from('ppt/'))
    default: return false
  }
}

export function validateMediaUpload(bytes, contentType, maxBytes) {
  return Object.hasOwn(MEDIA_EXTENSIONS, contentType) && Buffer.isBuffer(bytes) && bytes.length > 0
    && bytes.length <= maxBytes && mediaSignatureMatches(bytes, contentType)
}
