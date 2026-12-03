const escapeHtml = value => String(value || '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]))

export function isHtmlDocumentNavigation(method, accept, fetchDestination) {
  if (method !== 'GET') return false
  return fetchDestination === 'document' || String(accept || '').toLowerCase().split(',').some(type => type.trim().startsWith('text/html'))
}

export function renderAudioAttachmentPage(title, source) {
  const safeTitle = escapeHtml(title || 'Audio attachment')
  const safeSource = escapeHtml(source)
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f3f6fa;color:#142b49;font:16px system-ui,sans-serif}main{box-sizing:border-box;width:min(560px,calc(100% - 32px));padding:28px;border:1px solid #d8e1ec;border-radius:12px;background:#fff}h1{margin:0 0 8px;font-size:1.25rem}p{margin:0 0 20px;color:#5a6d84}audio{width:100%}</style></head><body><main><h1>${safeTitle}</h1><p>Use the player to listen to this audio.</p><audio controls controlslist="nodownload" preload="metadata" src="${safeSource}">Audio playback is not supported by this browser.</audio></main></body></html>`
}
