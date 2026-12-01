import { useEffect, useRef, useState } from 'react'

export default function GeoCoordinatePicker({ value, boundary, onChange }) {
  const node = useRef(null)
  const mapRef = useRef(null)
  const leafletRef = useRef(null)
  const boundaryLayerRef = useRef(null)
  const callback = useRef(onChange)
  const [ready, setReady] = useState(false)
  callback.current = onChange
  useEffect(() => {
    let disposed = false
    let map
    let marker
    import('leaflet').then(async module => {
      const L = module.default
      await import('leaflet/dist/leaflet.css')
      if (disposed || !node.current) return
      leafletRef.current = L
      const initial = Number.isFinite(Number(value?.lat)) && Number.isFinite(Number(value?.lng)) ? [Number(value.lat), Number(value.lng)] : [10.15, 124.15]
      map = L.map(node.current, { zoomControl: true, scrollWheelZoom: false }).setView(initial, 13)
      mapRef.current = map
      boundaryLayerRef.current = L.featureGroup().addTo(map)
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map)
      marker = L.marker(initial, { draggable: true }).addTo(map)
      const update = latlng => callback.current({ lat: Number(latlng.lat.toFixed(6)), lng: Number(latlng.lng.toFixed(6)) })
      map.on('click', event => { marker.setLatLng(event.latlng); update(event.latlng) })
      marker.on('dragend', event => update(event.target.getLatLng()))
      setReady(true)
    }).catch(() => {})
    return () => { disposed = true; map?.remove(); mapRef.current = null; leafletRef.current = null; boundaryLayerRef.current = null }
  }, [])
  useEffect(() => {
    const map = mapRef.current
    if (map && value?.lat && value?.lng) map.setView([Number(value.lat), Number(value.lng)], Math.max(map.getZoom(), 13))
  }, [value?.lat, value?.lng])
  useEffect(() => {
    const L = leafletRef.current
    const layer = boundaryLayerRef.current
    if (!ready || !L || !layer) return
    layer.clearLayers()
    if (!boundary) return
    try {
      const data = typeof boundary === 'string' ? JSON.parse(boundary) : boundary
      const polygon = L.geoJSON(data, { style: { color: '#142f50', weight: 2, fillColor: '#2482bb', fillOpacity: 0.22 } }).addTo(layer)
      const bounds = polygon.getBounds()
      if (bounds.isValid()) mapRef.current?.fitBounds(bounds.pad(0.12), { maxZoom: 15 })
    } catch { /* The editor reports invalid GeoJSON when it is saved. */ }
  }, [boundary, ready])
  return <div className="geo-coordinate-picker">
    <p className="cms-muted">Click the map or drag the marker to set coordinates. Confirm the location against your geographic source before marking it verified.</p>
    <div ref={node} className="geo-coordinate-picker-map" aria-label="Coordinate picker map" />
  </div>
}
