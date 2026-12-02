import { useEffect, useRef, useState } from 'react'
import { Maximize, Minus, Plus, RotateCcw } from 'lucide-react'

const pointFor = item => {
  const geo = item?.researchData?.geographic
  if (geo?.mapVisible === false) return null
  const point = geo?.status === 'verified' ? geo.coordinates : item?.researchData?.philAtlas?.coordinates
  return point && Number.isFinite(Number(point.lat)) && Number.isFinite(Number(point.lng)) ? [Number(point.lat), Number(point.lng)] : null
}
const boundaryFor = item => {
  const geo = item?.researchData?.geographic
  return geo?.status === 'verified' && geo?.boundaryGeoJson ? geo.boundaryGeoJson : null
}
const escapeHtml = value => String(value || '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character])
const popupContent = (L, item, sourceLabel) => {
  const content = L.DomUtil.create('div', 'barangay-map-popup')
  const title = L.DomUtil.create('strong', '', content)
  title.textContent = item.name
  const detail = L.DomUtil.create('div', '', content)
  detail.textContent = sourceLabel
  const link = L.DomUtil.create('a', '', content)
  link.href = `/barangays/${encodeURIComponent(item.slug || item.id)}`
  link.textContent = 'View barangay profile'
  return content
}

export default function BarangayDirectoryMap({ records, selectedId, onSelect, showPoints, showBoundaries, municipalBoundary, showMunicipalBoundary }) {
  const host = useRef(null)
  const mapRef = useRef(null)
  const leafletRef = useRef(null)
  const layers = useRef({ markers: null, polygons: null, municipality: null })
  const initialBounds = useRef(null)
  const [mapState, setMapState] = useState('loading')
  const [tileError, setTileError] = useState(false)

  useEffect(() => {
    let disposed = false
    let map
    let L
    const markers = []
    const polygons = []
    const selected = records.find(item => item.id === selectedId || item.slug === selectedId)
    const setup = async () => {
      try {
        L = (await import('leaflet')).default
        leafletRef.current = L
        await import('leaflet/dist/leaflet.css')
        if (disposed || !host.current) return
        // Leaflet flyTo/getCenter require an initialized view. Selection can
        // arrive before geometry bounds are fitted, so start at Getafe first.
        map = L.map(host.current, { zoomControl: false, attributionControl: true, scrollWheelZoom: false, tap: true })
          .setView([10.1496, 124.1534], 10)
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' })
          .on('tileerror', () => setTileError(true)).addTo(map)
        mapRef.current = map
        layers.current = { markers: L.featureGroup().addTo(map), polygons: L.featureGroup().addTo(map), municipality: L.featureGroup().addTo(map) }
        setMapState('ready')
      } catch {
        if (!disposed) setMapState('unavailable')
      }
    }
    setup()
    return () => { disposed = true; map?.remove(); mapRef.current = null; layers.current = { markers: null, polygons: null, municipality: null } }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    const L = leafletRef.current
    const group = layers.current.markers
    const municipalityGroup = layers.current.municipality
    if (mapState !== 'ready' || !map || !group || !municipalityGroup) return
    group.clearLayers()
    municipalityGroup.clearLayers()
    const bounds = []
    records.forEach(item => {
      const point = pointFor(item)
      if (showPoints && point) {
        const active = item.id === selectedId || item.slug === selectedId
        const icon = L.divIcon({ className: 'barangay-marker-wrap', html: `<span class="barangay-marker ${active ? 'is-selected' : ''}" aria-hidden="true">${escapeHtml(item.name.slice(0, 1).toUpperCase())}</span>`, iconSize: [34, 34], iconAnchor: [17, 17] })
        L.marker(point, { icon, title: `Barangay ${item.name}`, alt: `Barangay ${item.name} location` })
          .bindPopup(popupContent(L, item, `Barangay location · ${item.researchData?.geographic?.source || item.researchData?.coordinateSource || 'PhilAtlas'}`))
          .on('click', () => window.dispatchEvent(new CustomEvent('getafe:barangay-map-select', { detail: item.id || item.slug })))
          .addTo(group)
        bounds.push(point)
      }
      const geoJson = showBoundaries ? boundaryFor(item) : null
      if (geoJson) {
        try {
          const layer = L.geoJSON(geoJson, { style: { color: '#102b50', weight: 2, fillColor: '#3688bd', fillOpacity: item.id === selectedId || item.slug === selectedId ? 0.42 : 0.2 } })
            .on('click', () => window.dispatchEvent(new CustomEvent('getafe:barangay-map-select', { detail: item.id || item.slug })))
            .bindPopup(popupContent(L, item, 'Verified barangay boundary'))
          layer.addTo(layers.current.polygons)
          bounds.push(layer.getBounds())
        } catch { /* Invalid unpublished geometry is ignored. */ }
      }
    })
    if (showMunicipalBoundary && municipalBoundary) {
      try {
        const layer = L.geoJSON(municipalBoundary, { style: { color: '#c46a21', weight: 3, fillColor: '#e9a04b', fillOpacity: 0.08, dashArray: '7 5' } })
        layer.bindTooltip('Getafe municipal boundary', { sticky: true })
        layer.addTo(municipalityGroup)
        bounds.push(layer.getBounds())
      } catch { /* Invalid geometry is ignored. */ }
    }
    if (!initialBounds.current && bounds.length) {
      const all = L.latLngBounds([])
      bounds.forEach(value => value.isValid?.() ? all.extend(value) : all.extend(value))
      if (all.isValid()) { initialBounds.current = all; map.fitBounds(all.pad(0.2), { maxZoom: 12 }) }
    }
    if (selectedId) {
      const record = records.find(item => item.id === selectedId || item.slug === selectedId)
      const point = pointFor(record)
      if (point) { map.flyTo(point, Math.max(map.getZoom(), 13), { duration: 0.55 }); group.eachLayer(layer => { if (layer.getLatLng?.().equals(L.latLng(point))) layer.openPopup() }) }
      else {
        const selectedLayer = layers.current.polygons.getLayers().find(layer => layer.feature?.properties?.name === record?.name)
        if (selectedLayer) { map.fitBounds(selectedLayer.getBounds(), { maxZoom: 13 }); selectedLayer.openPopup() }
      }
    }
  }, [records, selectedId, showPoints, showBoundaries, municipalBoundary, showMunicipalBoundary, mapState])

  useEffect(() => {
    const handle = event => onSelect(event.detail)
    window.addEventListener('getafe:barangay-map-select', handle)
    return () => window.removeEventListener('getafe:barangay-map-select', handle)
  }, [onSelect])

  const reset = () => { if (initialBounds.current && mapRef.current) mapRef.current.fitBounds(initialBounds.current.pad(0.2)) }
  const fullscreen = () => host.current?.requestFullscreen?.()

  return <div className="barangay-map-canvas">
    <div ref={host} className="barangay-leaflet-map" role="application" aria-label="Map of Getafe barangays. Use plus and minus controls to zoom and drag to pan." />
    {mapState === 'unavailable' && <div className="barangay-map-unavailable" role="status"><strong>Map view unavailable</strong><span>The barangay directory remains available. Check your connection and try again.</span><button type="button" onClick={() => window.location.reload()}>Reload map</button></div>}
    {tileError && mapState === 'ready' && <div className="barangay-map-tile-notice" role="status">Map tiles are unavailable. Published location markers remain available.</div>}
    <div className="barangay-map-controls" aria-label="Map controls">
      <button type="button" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()}><Plus size={17} /></button>
      <button type="button" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()}><Minus size={17} /></button>
      <button type="button" aria-label="Reset map view" onClick={reset}><RotateCcw size={16} /></button>
      <button type="button" aria-label="Full screen map" onClick={fullscreen}><Maximize size={16} /></button>
    </div>
  </div>
}
