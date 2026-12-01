import { useEffect, useRef } from 'react'

export default function GeoCoordinatePicker({ value, onChange }) {
  const node = useRef(null)
  const mapRef = useRef(null)
  const callback = useRef(onChange)
  callback.current = onChange
  useEffect(() => {
    let disposed = false
    let map
    let marker
    import('leaflet').then(async module => {
      const L = module.default
      await import('leaflet/dist/leaflet.css')
      if (disposed || !node.current) return
      const initial = Number.isFinite(Number(value?.lat)) && Number.isFinite(Number(value?.lng)) ? [Number(value.lat), Number(value.lng)] : [10.15, 124.15]
      map = L.map(node.current, { zoomControl: true, scrollWheelZoom: false }).setView(initial, 13)
      mapRef.current = map
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map)
      marker = L.marker(initial, { draggable: true }).addTo(map)
      const update = latlng => callback.current({ lat: Number(latlng.lat.toFixed(6)), lng: Number(latlng.lng.toFixed(6)) })
      map.on('click', event => { marker.setLatLng(event.latlng); update(event.latlng) })
      marker.on('dragend', event => update(event.target.getLatLng()))
    }).catch(() => {})
    return () => { disposed = true; map?.remove(); mapRef.current = null }
  }, [])
  useEffect(() => {
    const map = mapRef.current
    if (map && value?.lat && value?.lng) map.setView([Number(value.lat), Number(value.lng)], Math.max(map.getZoom(), 13))
  }, [value?.lat, value?.lng])
  return <div className="geo-coordinate-picker">
    <p className="cms-muted">Click the map or drag the marker to set coordinates. Confirm the location against your geographic source before marking it verified.</p>
    <div ref={node} className="geo-coordinate-picker-map" aria-label="Coordinate picker map" />
  </div>
}
