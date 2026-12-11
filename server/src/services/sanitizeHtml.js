import sanitizeHtml from 'sanitize-html'

const options = {
  allowedTags: ['p', 'br', 'strong', 'em', 'u', 's', 'blockquote', 'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'a', 'img', 'video', 'audio', 'figure', 'figcaption', 'hr'],
  allowedAttributes: {
    a: ['href', 'title', 'target', 'rel', 'data-news-media', 'data-link-preview'],
    img: ['src', 'alt', 'width', 'height', 'data-news-media'],
    figure: ['data-destination-figure', 'data-news-media', 'data-figure-number'],
    video: ['src', 'controls', 'preload', 'width', 'height', 'data-news-media', 'autoplay', 'muted', 'loop', 'playsinline', 'controlslist', 'disablepictureinpicture', 'disableremoteplayback'],
    audio: ['src', 'controls', 'controlslist', 'preload', 'data-news-media'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { img: ['http', 'https'] },
  allowProtocolRelative: false,
  transformTags: {
    a: (_tagName, attribs) => {
      const href = String(attribs.href || '')
      const internal = href.startsWith('/') && !href.startsWith('//') || href.startsWith('#')
      return { tagName: 'a', attribs: { ...attribs, rel: 'noopener noreferrer', target: internal ? '_self' : '_blank' } }
    },
    audio: (_tagName, attribs) => ({ tagName: 'audio', attribs: { ...attribs, controls: '', controlslist: 'nodownload' } }),
  },
}

export const sanitizeRichText = value => sanitizeHtml(String(value || ''), options)

export function inlineNewsMediaIds(content) {
  const ids = new Set()
  const collect = (tagName, attribs) => {
    const id = attribs['data-news-media']
    if (/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id || '')) ids.add(id)
    return { tagName, attribs }
  }
  sanitizeHtml(String(content || ''), {
    ...options,
    transformTags: { ...options.transformTags, a: collect, img: collect, video: collect, audio: collect },
  })
  return [...ids]
}

export function renderNewsMedia(content, urls) {
  const resolveMedia = attribute => (tagName, attribs) => {
    const id = attribs['data-news-media']
    if (!id) {
      return { tagName, attribs: tagName === 'a' ? { ...attribs, rel: 'noopener noreferrer', target: '_blank' } : attribs }
    }
    const { 'data-news-media': _mediaId, [attribute]: _existing, ...rest } = attribs
    const url = id ? urls.get(id) : null
    if (tagName === 'a') {
      const safeLink = { ...rest, rel: 'noopener noreferrer', target: '_blank' }
      if (url) safeLink.href = url
      return { tagName, attribs: safeLink }
    }
    return { tagName, attribs: url ? { ...rest, [attribute]: url } : rest }
  }
  return sanitizeHtml(content, {
    ...options,
    transformTags: { ...options.transformTags, a: resolveMedia('href'), img: resolveMedia('src'), video: (tag, attribs) => {
      const resolved = resolveMedia('src')(tag, attribs)
      const { controls: _controls, ...safeAttributes } = resolved.attribs
      return { ...resolved, attribs: { ...safeAttributes, autoplay: '', muted: '', loop: '', playsinline: '', preload: 'auto', controlslist: 'nodownload noplaybackrate', disablepictureinpicture: '', disableremoteplayback: '' } }
    }, audio: (tag, attribs) => { const resolved = resolveMedia('src')(tag, attribs); return { ...resolved, attribs: { ...resolved.attribs, controls: '', controlslist: 'nodownload' } } },
    },
    exclusiveFilter: frame => ['img', 'video', 'audio'].includes(frame.tag) && !frame.attribs.src,
  })
}

export function hydrateNewsMediaForEditor(content, urls) {
  const resolve = attribute => (tagName, attribs) => {
    const id = attribs['data-news-media']
    const url = id ? urls.get(id) : null
    return { tagName, attribs: url ? { ...attribs, [attribute]: url } : attribs }
  }
  return sanitizeHtml(content, {
    ...options,
    transformTags: { ...options.transformTags, a: resolve('href'), img: resolve('src'), video: resolve('src'), audio: (tag, attribs) => { const resolved = resolve('src')(tag, attribs); return { ...resolved, attribs: { ...resolved.attribs, controls: '', controlslist: 'nodownload' } } } },
    exclusiveFilter: frame => ['img', 'video', 'audio'].includes(frame.tag) && !frame.attribs.src,
  })
}

export function sanitizeOfficials(value) {
  if (!value || typeof value !== 'object') return value
  return JSON.parse(JSON.stringify(value, (key, item) => {
    if (typeof item !== 'string') return item
    return /(?:bio|details|description|content|message|note)/i.test(key) ? sanitizeRichText(item) : item
  }))
}

export function sanitizeBarangays(value) {
  if (!Array.isArray(value)) return value
  return value.map(item => {
    const { cover_image_preview: _preview, captainPhoto_preview: _captainPhotoPreview, captainPhoto_path: _captainPhotoPath, details: legacyDetails, ...record } = item || {}
    const coverImage = typeof record.cover_image === 'string' ? record.cover_image.trim() : ''
    const safeCoverImage = /^(?:https?:\/\/[^"'<>\s]+|\/(?!\/)[^"'<>\s]*|media\/[a-zA-Z0-9_\/-]+\.(?:jpg|png|webp))$/i.test(coverImage) ? coverImage : ''
    const captainPhoto = typeof record.captainPhoto === 'string' ? record.captainPhoto.trim() : ''
    const safeCaptainPhoto = /^(?:https?:\/\/[^"'<>\s]+|\/(?!\/)[^"'<>\s]*|media\/[a-zA-Z0-9_\/-]+\.(?:jpg|png|webp))$/i.test(captainPhoto) ? captainPhoto : ''
    return {
      ...record,
      more_information: sanitizeRichText(record.more_information ?? legacyDetails),
      cover_image: safeCoverImage,
      cover_image_alt: typeof record.cover_image_alt === 'string' ? record.cover_image_alt.trim().slice(0, 255) : '',
      captainPhoto: safeCaptainPhoto,
      captainDetails: sanitizeRichText(record.captainDetails),
    }
  })
}
