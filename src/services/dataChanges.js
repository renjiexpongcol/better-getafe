const listeners = new Set()
const contentListeners = new Set()
const legalContentListeners = new Set()
let channel
try {
  if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel('getafe-data-changes-v1')
    channel.onmessage = event => {
      if (event.data?.type === 'legal-content-change') emitLegalContentChange()
      else if (event.data?.type === 'content-change') { emit(); emitContentChange() }
      else emit()
    }
  }
} catch { /* Local invalidation remains available. */ }
function emit() { for (const listener of listeners) listener() }
function emitContentChange() { for (const listener of contentListeners) listener() }
function emitLegalContentChange() { for (const listener of legalContentListeners) listener() }
export function onDataChanged(listener) { listeners.add(listener); return () => listeners.delete(listener) }
export function onContentChanged(listener) { contentListeners.add(listener); return () => contentListeners.delete(listener) }
export function onLegalContentChanged(listener) { legalContentListeners.add(listener); return () => legalContentListeners.delete(listener) }
export function publishDataChanged() { emit(); channel?.postMessage({ changed: true }) }
export function publishContentChanged() { emit(); emitContentChange(); channel?.postMessage({ type: 'content-change' }) }
export function publishLegalContentChanged() { emitLegalContentChange(); channel?.postMessage({ type: 'legal-content-change' }) }
