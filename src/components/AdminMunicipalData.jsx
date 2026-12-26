import { useCallback, useEffect, useState } from 'react'
import { Database, RefreshCw, MapPinned, ShieldCheck, AlertTriangle, CheckCircle2 } from 'lucide-react'
import { apiFetch, requestJson } from '../services/apiTransport.js'
import './AdminMunicipalData.css'

const stamp = value => value ? new Date(value).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }) : 'Not recorded'

export default function AdminMunicipalData({ canManageSources = false, canSync = false, canPublish = false }) {
  const [data, setData] = useState(null)
  const [queue, setQueue] = useState([])
  const [conflicts, setConflicts] = useState([])
  const [boundaries, setBoundaries] = useState([])
  const [boundaryFile, setBoundaryFile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      const [overview, boundaryResult, ...reviews] = await Promise.all([
        requestJson('/api/admin/municipal-data/overview'),
        requestJson('/api/admin/municipal-data/municipality-boundary').catch(() => ({ items: [] })),
        ...['submitted','under_review','additional_information_required','verified','approved'].map(status => requestJson(`/api/admin/municipal-data/contributions?status=${status}&limit=50`).catch(() => ({ items: [] }))),
      ])
      setData(overview)
      setBoundaries(boundaryResult.items || [])
      setQueue(reviews.flatMap(review => review.items || []).sort((a,b) => new Date(a.created_at)-new Date(b.created_at)))
      const conflictResult = await requestJson('/api/admin/municipal-data/conflicts?status=open').catch(() => ({ items: [] }))
      setConflicts(conflictResult.items || [])
    } catch (failure) { setError(failure.message || 'Municipal data could not be loaded.') }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { load() }, [load])

  const run = async action => {
    if (busy) return
    setBusy(true); setError(''); setMessage('')
    try {
      const outcome = await action()
      await load()
      if (outcome?.error) setError(outcome.error)
    }
    catch (failure) { setError(failure.message || 'The action could not be completed.') }
    finally { setBusy(false) }
  }

  const sync = () => run(async () => {
    const result = await requestJson('/api/admin/municipal-data/sync', { method: 'POST', body: JSON.stringify({}) })
    if (result.synced) setMessage(`PSGC snapshot updated to ${result.version} (${result.recordCount} Getafe barangays).`)
    else if (result.error) return { error: result.error }
    else setMessage(`PSGC snapshot is current at ${result.activeVersion || result.version || 'the last verified release'}.`)
  })

  const review = (item, status) => {
    const note = status === 'additional_information_required' ? window.prompt('What additional information should the contributor provide?') : ''
    if (status === 'additional_information_required' && !note?.trim()) return
    return run(async () => {
    const result = await requestJson(`/api/admin/municipal-data/contributions/${item.id}`, { method: 'PATCH', body: JSON.stringify({ status, note: note?.trim() || '' }) })
    setMessage(`${item.reference_number} moved to ${result.status.replaceAll('_', ' ')}.`)
    })
  }

  const resolveConflict = (conflict, resolution) => {
    const decision = resolution === 'resolved_incoming' ? 'Accept the reviewed contribution value' : 'Retain the existing published value and reject this proposal'
    const note = window.prompt(`${decision}. Add a review note (at least 5 characters):`)
    if (note === null) return
    if (note.trim().length < 5) { setMessage(''); setError('The review note must have at least 5 characters. Nothing was changed.'); return }
    run(async () => {
      await requestJson(`/api/admin/municipal-data/conflicts/${conflict.id}`, { method: 'PATCH', body: JSON.stringify({ resolution, note: note.trim() }) })
      setMessage(resolution === 'resolved_incoming' ? 'The proposed value was accepted.' : 'The published value was kept.')
    })
  }

  const toggleSource = source => run(async () => {
    await requestJson(`/api/admin/municipal-data/sources/${source.source_key}`, { method: 'PATCH', body: JSON.stringify({ enabled: !source.enabled }) })
    setMessage(`${source.name} ${source.enabled ? 'disabled' : 'enabled'}.`)
  })

  const readBoundaryFile = async file => {
    setError(''); setMessage(''); setBoundaryFile(null)
    if (!file) return
    try {
      if (file.size > 4 * 1024 * 1024) throw new Error('Choose a GeoJSON file up to 4 MB.')
      const raw = await file.text()
      const parsed = JSON.parse(raw)
      const features = parsed.type === 'FeatureCollection' ? parsed.features : parsed.type === 'Feature' ? [parsed] : [{ type: 'Feature', geometry: parsed, properties: {} }]
      if (!Array.isArray(features) || features.length !== 1) throw new Error('The municipal boundary file must contain exactly one Getafe polygon feature.')
      const feature = features[0]
      const properties = feature.properties || {}
      if (!['Getafe'].includes(String(properties.name || properties.NAME_3 || properties.NAME || '').trim()) || !['0701226000', '071226000'].includes(String(properties.psgc || properties.PSGC || properties.psgc_code || properties.code || properties.correspondence || '').replace(/\D/g, ''))) throw new Error('This GeoJSON must identify Getafe by name and municipality PSGC 0701226000 (or correspondence code 071226000).')
      if (!['Polygon','MultiPolygon'].includes(feature.geometry?.type) || !Array.isArray(feature.geometry.coordinates)) throw new Error('The Getafe feature must contain a Polygon or MultiPolygon geometry.')
      setBoundaryFile({ fileName: file.name, raw, geometry: feature.geometry, properties })
    } catch (failure) { setError(failure.message || 'The GeoJSON could not be read.') }
  }

  const importBoundary = () => boundaryFile && run(async () => {
    const query = new URLSearchParams({ sourceVersion: `${boundaryFile.fileName}-${Date.now()}` })
    const response = await apiFetch(`/api/admin/municipal-data/municipality-boundary?${query}`, { method: 'POST', headers: { 'Content-Type': 'application/geo+json' }, body: boundaryFile.raw })
    const result = await response.json().catch(() => null)
    if (!response.ok) throw new Error(result?.error || 'The municipal boundary could not be imported.')
    setBoundaryFile(null)
    setMessage('Getafe municipal boundary saved for review. Verify it before publishing.')
  })

  const reviewBoundary = (item, status) => run(async () => {
    await requestJson(`/api/admin/municipal-data/municipality-boundary/${item.id}`, { method: 'PATCH', body: JSON.stringify({ status }) })
    setMessage(`Municipal boundary ${status}.`)
  })

  return <section className="municipal-admin" aria-busy={loading || busy}>
    <header className="municipal-admin-heading"><div><p className="data-eyebrow">GEOGRAPHY, SOURCES &amp; COMMUNITY DATA</p><h1><MapPinned size={26} aria-hidden="true"/>Municipal Data Hub</h1><p>Manage PSGC synchronization, source provenance, and resident-submitted corrections.</p></div><button type="button" className="citizen-secondary" onClick={load} disabled={loading || busy}><RefreshCw size={16} aria-hidden="true"/>Refresh</button></header>
    {error && <p className="municipal-admin-alert" role="alert"><AlertTriangle size={17}/>{error}</p>}
    {message && <p className="municipal-admin-notice" role="status"><CheckCircle2 size={17}/>{message}</p>}
    {loading && <p role="status">Loading municipal data…</p>}
    {!loading && data && <>
      <div className="municipal-admin-metrics"><article><span>Geographic records</span><strong>{(data.entities || []).reduce((sum, item) => sum + Number(item.count || 0), 0).toLocaleString('en-PH')}</strong></article><article><span>Published observations</span><strong>{Number(data.published_observations || 0).toLocaleString('en-PH')}</strong></article><article><span>Pending contributions</span><strong>{Number(data.pending_contributions || 0).toLocaleString('en-PH')}</strong></article><article><span>Open data conflicts</span><strong>{Number(data.open_conflicts || 0).toLocaleString('en-PH')}</strong></article></div>
      <section className="municipal-admin-panel"><div className="municipal-admin-panel-head"><div><h2><Database size={19}/>PSA PSGC snapshot</h2><p>The last verified snapshot remains available if PSA is unreachable.</p></div>{canSync && <button type="button" className="citizen-primary" onClick={sync} disabled={busy || !data.sources?.find(source=>source.source_key==='psa_psgc')?.enabled}><RefreshCw size={15} className={busy ? 'municipal-spin' : ''}/>{busy ? 'Checking…' : 'Check for updates'}</button>}</div>
        <dl className="municipal-admin-facts"><div><dt>Active release</dt><dd>{data.psgc?.source_version || 'Not synchronized'}</dd></div><div><dt>Last successful sync</dt><dd>{stamp(data.psgc?.last_success_at || data.psgc?.snapshot_at)}</dd></div><div><dt>Records</dt><dd>{data.psgc?.record_count ?? '—'}</dd></div><div><dt>Last sync issue</dt><dd>{data.psgc?.last_error || 'None recorded'}</dd></div></dl>
      </section>
      <section className="municipal-admin-panel"><h2>Configured data sources</h2><div className="municipal-admin-sources">{(data.sources || []).map(source => <article key={source.source_key}><div><strong>{source.name}</strong><small>{source.source_type} · Authority rank {source.authority_rank}</small><p>{source.source_key === 'philatlas_reference' && source.enabled ? 'Enabled · PSGC fallback' : source.enabled ? source.reference_only ? 'Reference links only · enabled' : 'Enabled' : 'Disabled'}</p></div><div className="municipal-admin-source-actions">{source.source_url && <a href={source.source_url} target="_blank" rel="noreferrer">Open source</a>}{canManageSources && <button type="button" disabled={busy} onClick={()=>toggleSource(source)}>{source.enabled ? source.source_key === 'psa_psgc' ? 'Disable sync' : 'Disable source' : source.source_key === 'psa_psgc' ? 'Enable sync' : 'Enable source'}</button>}</div></article>)}</div><p className="municipal-admin-note"><ShieldCheck size={16}/>PSA remains authoritative when available. With the granted permission, enabled PhilAtlas data is used as a separate fallback when PSGC sync is disabled or has failed. OpenStreetMap imports remain subject to visible attribution and ODbL review.</p></section>
      <section className="municipal-admin-panel"><h2>Getafe municipal boundary</h2><p>Import the municipality Polygon or MultiPolygon as a separate Getafe geography record. Imported shapes stay pending until reviewed.</p>{canManageSources && <><label className="municipal-boundary-drop" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); readBoundaryFile(event.dataTransfer.files?.[0]) }}><input type="file" accept=".json,.geojson,application/geo+json,application/json" onChange={event => { readBoundaryFile(event.target.files?.[0]); event.target.value = '' }} /><span>Drop Getafe GeoJSON here or browse</span><small>One feature · Getafe PSGC 0701226000 · up to 4 MB</small></label>{boundaryFile && <div className="municipal-boundary-preview"><strong>{boundaryFile.fileName}</strong><span>{boundaryFile.geometry.type} · {boundaryFile.properties.name} · PSGC {boundaryFile.properties.psgc || boundaryFile.properties.PSGC}</span><button type="button" disabled={busy} onClick={importBoundary}>Import for review</button></div>}</>}{boundaries.length ? <div className="municipal-boundary-list">{boundaries.map(item => <article key={item.id}><div><strong>Getafe boundary</strong><span>{item.geometry_type} · {item.source_version}</span><small className="municipal-status-pill">{item.status}</small></div><div className="municipal-boundary-actions">{canManageSources && item.status === 'pending' && <button type="button" disabled={busy} onClick={() => reviewBoundary(item,'verified')}>Verify</button>}{canPublish && item.status === 'verified' && <button type="button" disabled={busy} onClick={() => reviewBoundary(item,'published')}>Publish</button>}{canManageSources && ['pending','verified'].includes(item.status) && <button type="button" className="municipal-admin-reject" disabled={busy} onClick={() => reviewBoundary(item,'rejected')}>Reject</button>}</div></article>)}</div> : <p className="municipal-admin-empty">No Getafe municipal boundary has been imported yet.</p>}</section>
      <section className="municipal-admin-panel"><div className="municipal-admin-panel-head"><div><h2>Contribution review queue</h2><p>Community submissions remain unpublished until an authorized reviewer verifies and approves them.</p></div></div>{queue.length ? <div className="municipal-admin-queue">{queue.map(item => <article key={item.id}><div className="municipal-admin-queue-copy"><div><strong>{item.category.replaceAll('_', ' ')}</strong><span>{item.reference_number}</span><span className="municipal-status-pill">{item.status.replaceAll('_',' ')}</span><time>{stamp(item.created_at)}</time></div><p>{item.explanation}</p>{item.entity_name && <small>Related record: {item.entity_name}</small>}{item.source_urls?.length > 0 && <small>Sources: {item.source_urls.map((url, index) => <a key={url} href={url} target="_blank" rel="noreferrer">{index ? ', ' : ''}link</a>)}</small>}</div><div className="municipal-admin-queue-actions">{item.status === 'submitted' && <button type="button" disabled={busy} onClick={() => review(item, 'under_review')}>Start review</button>}{item.status === 'under_review' && <button type="button" disabled={busy} onClick={() => review(item, 'additional_information_required')}>Request information</button>}{['under_review','additional_information_required'].includes(item.status) && <button type="button" disabled={busy} onClick={() => review(item, 'verified')}>Verify</button>}{item.status === 'verified' && <button type="button" disabled={busy} onClick={() => review(item, 'approved')}>Approve</button>}{item.status === 'approved' && <button type="button" disabled={busy} onClick={() => review(item, 'published')}>Publish</button>}{!['approved'].includes(item.status) && <button type="button" className="municipal-admin-reject" disabled={busy} onClick={() => review(item, 'rejected')}>Reject</button>}</div></article>)}</div> : <p className="municipal-admin-empty">No contributions need review.</p>}</section>
      <section className="municipal-admin-panel"><h2><AlertTriangle size={18}/>Open data conflicts</h2>{conflicts.length ? <div className="municipal-admin-conflicts">{conflicts.map(item => <article key={item.id}><div><strong>{item.entity_name} · {item.field_key.replaceAll('_',' ')}</strong><p><b>Published value:</b> {JSON.stringify(item.existing_value)}</p><p><b>Proposed value:</b> {JSON.stringify(item.incoming_value)}</p><small>{item.reference_number ? `Contribution ${item.reference_number} · ` : ''}{stamp(item.created_at)}</small></div><div><button type="button" disabled={busy} onClick={() => resolveConflict(item,'resolved_incoming')}>Accept proposed value</button><button type="button" className="municipal-admin-reject" disabled={busy} onClick={() => resolveConflict(item,'resolved_existing')}>Keep published value</button></div></article>)}</div> : <p className="municipal-admin-empty">No open conflicts, or you do not have conflict review access.</p>}</section>
    </>}
  </section>
}
