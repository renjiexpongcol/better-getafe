import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import { Building2, Compass, Map as MapIcon, MapPin, Maximize2, Search, SearchX, X } from 'lucide-react'
import { Button, LoadingState, ErrorState, EmptyState } from '../../components/ui/Primitives'
import { useBarangays } from '../../hooks/usePublicResource'
import { publicApi } from '../../services/apiClient'
import './Barangays.css'

const MunicipalMap = lazy(() => import('../../components/BarangayDirectoryMap.jsx'))
const norm = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase()
const locationOf = item => {
  const geo = item?.researchData?.geographic
  if (geo?.mapVisible === false) return null
  const point = geo?.status === 'verified' ? geo.coordinates : item?.researchData?.philAtlas?.coordinates
  return point && Number.isFinite(Number(point.lat)) && Number.isFinite(Number(point.lng)) ? { lat: Number(point.lat), lng: Number(point.lng) } : null
}

export default function Barangays() {
  const { items = [], loading, error, reload } = useBarangays()
  const [searchParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [selected, setSelected] = useState(null)
  const [activeView, setActiveView] = useState('map')
  const [boundaries, setBoundaries] = useState(true)
  const [municipalBoundaryVisible, setMunicipalBoundaryVisible] = useState(true)
  const [points, setPoints] = useState(true)
  const [officials, setOfficials] = useState([])
  const [municipalBoundary, setMunicipalBoundary] = useState(null)
  const selectedRow = useRef(null)
  const searchInput = useRef(null)
  const records = useMemo(() => [...items].sort((a, b) => a.name.localeCompare(b.name)), [items])
  const matches = useMemo(() => {
    const term = norm(searchTerm.trim())
    return term ? records.filter(item => [item.name, item.captain, item.psgcCode, item.zip_code, item.researchData?.psgcData?.psgcCode, item.researchData?.philAtlas?.postalCode, item.researchData?.geographic?.address].some(value => norm(value).includes(term)) || officials.some(official => official.jurisdiction?.type === 'barangay' && official.jurisdiction?.id === (item.id || item.slug) && norm(`${official.name} ${official.role}`).includes(term))) : records
  }, [records, searchTerm, officials])
  const publishedPoints = records.filter(item => locationOf(item))
  const publishedBoundaries = records.filter(item => item.researchData?.geographic?.status === 'verified' && item.researchData?.geographic?.boundaryGeoJson)
  const selectedRecord = records.find(item => item.id === selected || item.slug === selected)

  useEffect(() => {
    const id = searchParams.get('brgy')
    const record = records.find(item => item.id === id || item.slug === id)
    if (record) setSelected(record.id || record.slug)
  }, [records, searchParams])
  useEffect(() => {
    const timer = window.setTimeout(() => setSearchTerm(query), 180)
    return () => window.clearTimeout(timer)
  }, [query])
  useEffect(() => {
    let active = true
    publicApi('/officials/directory').then(data => { if (active) setOfficials(Array.isArray(data?.items) ? data.items : []) }).catch(() => {})
    return () => { active = false }
  }, [])
  useEffect(() => {
    let active = true
    publicApi('/municipal-data/maps').then(data => {
      if (!active) return
      const municipal = (data?.geometries || []).find(item => item.entityType === 'municipality' && item.entityName === 'Getafe')
      setMunicipalBoundary(municipal?.geometry || null)
    }).catch(() => {})
    return () => { active = false }
  }, [])
  useEffect(() => { selectedRow.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }) }, [selected])

  const clearSearch = () => { setQuery(''); setSearchTerm(''); searchInput.current?.focus() }
  const choose = record => { setSelected(record.id || record.slug); setActiveView('map') }
  const filters = <div className="barangay-map-layers" aria-label="Map layers">
    <span className="barangay-layers-label">Show on map</span>
    {publishedBoundaries.length > 0 && <label><input type="checkbox" checked={boundaries} onChange={event => setBoundaries(event.target.checked)} /><span className="barangay-layer-swatch boundary" aria-hidden="true" /> Barangay boundaries <small>({publishedBoundaries.length})</small></label>}
    {municipalBoundary && <label><input type="checkbox" checked={municipalBoundaryVisible} onChange={event => setMunicipalBoundaryVisible(event.target.checked)} /><span className="barangay-layer-swatch municipal-boundary" aria-hidden="true" /> Getafe municipal boundary</label>}
    {publishedPoints.length > 0 && <label><input type="checkbox" checked={points} onChange={event => setPoints(event.target.checked)} /><span className="barangay-layer-swatch location" aria-hidden="true" /> Barangay locations <small>({publishedPoints.length})</small></label>}
    {!publishedBoundaries.length && !publishedPoints.length && !municipalBoundary && <span className="barangay-layer-empty">Map locations will appear when verified data is published.</span>}
  </div>

  return <main id="barangays-page">
    <div className="page-header barangays-hero" style={{ '--barangays-hero-image': "url('/assets/getafe-default/about-getafe.jpg')" }}>
      <div className="container page-header-inner"><div>
        <h1 className="page-title">Barangays of Getafe</h1>
        <div className="barangays-hero-summary"><div><p>Explore the communities of Getafe through our interactive map and barangay directory. Find barangay halls, local officials, government facilities, and community information.</p></div></div>
      </div></div>
    </div>
    <section className="container barangay-explorer" aria-label="Explore Getafe barangays">
      <div className="barangay-mobile-tabs" role="tablist" aria-label="Choose map or directory">
        <button type="button" role="tab" aria-selected={activeView === 'map'} onClick={() => setActiveView('map')}><MapIcon size={16} /> Map</button>
        <button type="button" role="tab" aria-selected={activeView === 'directory'} onClick={() => setActiveView('directory')}><Building2 size={16} /> Directory <span>{matches.length}</span></button>
      </div>
      <div className="barangay-explorer-grid">
        <section className={`barangay-map-column ${activeView === 'map' ? 'is-active' : ''}`} aria-label="Interactive map">
          <div className="barangay-map-frame">
            <div className="barangay-map-viewport">
              {loading ? <div className="barangay-map-message"><LoadingState label="Loading map locations…" /></div> : error ? <div className="barangay-map-message"><p>Map locations are unavailable right now.</p><button type="button" onClick={reload}>Try again</button></div> : <Suspense fallback={<div className="barangay-map-message">Preparing map…</div>}><MunicipalMap records={matches} selectedId={selected} onSelect={choose} showPoints={points} showBoundaries={boundaries} municipalBoundary={municipalBoundary} showMunicipalBoundary={municipalBoundaryVisible} /></Suspense>}
            </div>
            <p className="barangay-map-note"><Maximize2 size={14} aria-hidden="true" /> Map points use published source coordinates. Barangay hall and facility locations appear when verified records are added.</p>
          </div>
          {filters}
          {selectedRecord && <div className="barangay-map-selection" role="status"><Compass size={16} /><span>Selected: <strong>{selectedRecord.name}</strong></span><Link to={`/barangays/${selectedRecord.slug || selectedRecord.id}`}>View profile</Link><button type="button" aria-label="Clear selected barangay" onClick={() => setSelected(null)}><X size={15} /></button></div>}
        </section>
        <section className={`barangay-directory-panel ${activeView === 'directory' ? 'is-active' : ''}`} aria-labelledby="barangay-directory-title">
          <header className="barangay-directory-header">
            <h2 id="barangay-directory-title">Barangay Directory</h2>
            <label className="barangay-directory-search"><Search size={17} aria-hidden="true" /><span className="sr-only">Search barangays, officials, or locations</span><input ref={searchInput} type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search barangays, officials, or locations" />{query && <button type="button" onClick={clearSearch} aria-label="Clear search"><X size={16} /></button>}</label>
            <p className="barangay-directory-count" aria-live="polite">{matches.length} {matches.length === 1 ? 'barangay' : 'barangays'}</p>
          </header>
          {loading ? <div className="barangay-directory-state"><LoadingState label="Loading barangays…" /></div> : error ? <div className="barangay-directory-state"><ErrorState message={error} onRetry={reload} /></div> : !matches.length ? <div className="barangay-directory-empty">{searchTerm.trim()
            ? <EmptyState icon={SearchX} title={`No results for “${searchTerm.trim()}”`} description="Check the spelling, or try a barangay name, official, PSGC code, or postal code." action={<Button variant="outline" onClick={clearSearch}>Clear search</Button>} />
            : <EmptyState title="No barangays listed yet" description="Barangay profiles will appear here once they are published." />}</div> : <div className="barangay-directory-results" role="list" aria-label="Barangay results">
            {matches.map(item => {
              const active = selected === (item.id || item.slug)
              const geo = item.researchData?.geographic || {}
              const matchedOfficials = searchTerm ? officials.filter(official => official.jurisdiction?.type === 'barangay' && official.jurisdiction?.id === (item.id || item.slug) && norm(`${official.name} ${official.role}`).includes(norm(searchTerm.trim()))) : []
              const postal = item.researchData?.philAtlas?.postalCode || item.zip_code
              return <article className={`barangay-directory-entry ${active ? 'is-selected' : ''}`} key={item.id || item.slug || item.name} role="listitem" ref={active ? selectedRow : null}>
                <div className="barangay-entry-main">
                  <button className="barangay-entry-name" type="button" onClick={() => choose(item)} aria-pressed={active}>{item.name}</button>
                  <span className="barangay-entry-meta">{geo.classification || item.researchData?.classification || 'Barangay'}{postal ? ` · ZIP ${postal}` : ''}</span>
                  {item.captain && <span className="barangay-entry-captain">Punong Barangay: {item.captain}</span>}
                  {matchedOfficials.map(official => <span className="barangay-entry-captain" key={official.publicKey || official.slug}>{official.role}: {official.name}</span>)}
                  {Number.isFinite(item.population) && <span className="barangay-entry-population">Population {item.population.toLocaleString('en-PH')}</span>}
                </div>
                <div className="barangay-entry-actions"><Link to={`/barangays/${item.slug || item.id}`}>View profile</Link><button type="button" onClick={() => choose(item)} aria-label={`Locate ${item.name} on map`}><MapPin size={14} aria-hidden="true" />Locate</button></div>
              </article>
            })}
          </div>}
        </section>
      </div>
    </section>
  </main>
}
