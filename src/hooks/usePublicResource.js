import { useCallback, useEffect, useState } from 'react'
import { publicApi } from '../services/apiClient'
import { onDataChanged, onContentChanged, onLegalContentChanged } from '../services/dataChanges'
import { invalidateCachedPrefix } from '../services/requestCache'
import { invalidateRouteRequestCache } from '../services/routeRequests'

// No business records are synthesized here. Callers choose their empty presentation.
export function usePublicResource(path, { enabled = true, refreshOnDataChanged = false, refreshOnLegalContentChanged = false, refreshOnFocus = false, refreshInterval = 0 } = {}) {
  const [state, setState] = useState({ path, data: null, loading: enabled, error: '' })
  const [revision, setRevision] = useState(0)
  const reload = useCallback(() => setRevision(value => value + 1), [])
  useEffect(() => refreshOnDataChanged ? onDataChanged(reload) : undefined, [refreshOnDataChanged, reload])
  useEffect(() => refreshOnLegalContentChanged ? onLegalContentChanged(reload) : undefined, [refreshOnLegalContentChanged, reload])
  useEffect(() => {
    if (!enabled) return undefined
    let active = true
    setState(current => current.path === path
      ? { ...current, loading: current.data == null, error: '' }
      : { path, data: null, loading: true, error: '' })
    publicApi(path, { persist: false, force: true, coalesce: true })
      .then(data => { if (active) setState({ path, data, loading: false, error: '' }) })
      .catch(error => { if (active) setState(current => ({ ...current, path, loading: false, error: error.message || 'Information is temporarily unavailable.' })) })
    return () => { active = false }
  }, [path, revision, enabled])
  useEffect(() => {
    if (!enabled || (!refreshOnFocus && refreshInterval <= 0)) return undefined
    const refresh = () => { if (document.visibilityState === 'visible') reload() }
    const timer = refreshInterval > 0 ? setInterval(refresh, refreshInterval) : null
    if (refreshOnFocus) window.addEventListener('focus', refresh)
    return () => { if (timer) clearInterval(timer); if (refreshOnFocus) window.removeEventListener('focus', refresh) }
  }, [enabled, refreshOnFocus, refreshInterval, reload])
  return { data: state.path === path ? state.data : null, loading: state.path === path ? state.loading : enabled, error: state.path === path ? state.error : '', reload }
}
export function useBarangays() {
  const resource = usePublicResource('/barangays')
  return { ...resource, items: Array.isArray(resource.data) ? resource.data : [] }
}
export function usePublishedContent(key, options) {
  const resource = usePublicResource(`/public/content/${encodeURIComponent(key)}`, options)
  return { ...resource, content: resource.data?.item?.content || null }
}
export function useDataRevision({ refreshOnDataChanged = false, refreshOnFocus = false, refreshInterval = 0, scope = 'all' } = {}) {
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') { invalidateCachedPrefix('http:GET:'); invalidateRouteRequestCache('/api/'); setRevision(value => value + 1) } }
    const unsubscribe = refreshOnDataChanged ? (scope === 'content' ? onContentChanged : onDataChanged)(refresh) : undefined
    const timer = refreshInterval > 0 ? setInterval(refresh, refreshInterval) : null
    if (refreshOnFocus) window.addEventListener('focus', refresh)
    return () => { unsubscribe?.(); if (timer) clearInterval(timer); if (refreshOnFocus) window.removeEventListener('focus', refresh) }
  }, [refreshOnDataChanged, refreshOnFocus, refreshInterval, scope])
  return revision
}
