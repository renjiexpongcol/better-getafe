import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import './MunicipalDataMap.css'

export default function MunicipalDataMap({ data }) {
  const container = useRef(null)
  const map = useRef(null)
  useEffect(() => {
    if (!container.current || map.current) return undefined
    const points = (data?.items || []).filter(item => Number.isFinite(Number(item.latitude)) && Number.isFinite(Number(item.longitude)))
    const shapes = data?.geometries || []
    if (!points.length && !shapes.length) return undefined
    const instance = L.map(container.current, { scrollWheelZoom: false, attributionControl: true })
    map.current = instance
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>' }).addTo(instance)
    const bounds = []
    points.forEach(item => {
      const point = [Number(item.latitude), Number(item.longitude)]
      bounds.push(point)
      L.circleMarker(point, { radius: 7, color: '#0b4b83', weight: 2, fillColor: '#53a3dd', fillOpacity: .9 }).bindPopup(`<strong>${L.Util.escapeHTML(item.name)}</strong><br>${L.Util.escapeHTML(item.entity_type)}`).addTo(instance)
    })
    shapes.forEach(item => {
      const feature = { type: 'Feature', properties: { name: item.entityName }, geometry: item.geometry }
      const layer = L.geoJSON(feature, { style: { color: '#1368a6', weight: 2, fillColor: '#4f9ed2', fillOpacity: .2 }, pointToLayer: (_feature, latlng) => L.circleMarker(latlng, { radius: 7, color: '#0b4b83', fillColor: '#53a3dd', fillOpacity: .9 }) })
      layer.bindPopup(`<strong>${L.Util.escapeHTML(item.entityName)}</strong><br>${L.Util.escapeHTML(item.source?.name || 'Published municipal map data')}`).addTo(instance)
      const layerBounds = layer.getBounds?.()
      if (layerBounds?.isValid()) bounds.push([layerBounds.getSouth(), layerBounds.getWest()], [layerBounds.getNorth(), layerBounds.getEast()])
    })
    if (bounds.length) instance.fitBounds(bounds, { padding: [24, 24], maxZoom: 14 })
    const resize = () => instance.invalidateSize()
    window.addEventListener('resize', resize)
    return () => { window.removeEventListener('resize', resize); instance.remove(); map.current = null }
  }, [data])

  const hasItems = data?.items?.length || data?.geometries?.length
  return <section className="municipal-map-section" aria-labelledby="municipal-map-title"><div><p className="data-eyebrow">PUBLISHED LOCATIONS</p><h2 id="municipal-map-title">Geographic explorer</h2></div>{hasItems ? <div ref={container} className="municipal-data-map" role="application" aria-label="Map of published municipal locations"/> : <p className="municipal-map-empty">Map locations and boundaries will appear after they are verified and published by an authorized source.</p>}<p className="municipal-map-attribution">Map tiles © OpenStreetMap contributors · ODbL 1.0. Map geometry is published with its cited source and license.</p></section>
}
