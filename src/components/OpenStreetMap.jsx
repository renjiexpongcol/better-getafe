import { useEffect, useRef } from 'react'
import L from 'leaflet'
import markerIcon from 'leaflet/dist/images/marker-icon.png'
import markerIconRetina from 'leaflet/dist/images/marker-icon-2x.png'
import markerShadow from 'leaflet/dist/images/marker-shadow.png'
import 'leaflet/dist/leaflet.css'

const placeMarkerIcon = L.icon({
  iconUrl: markerIcon,
  iconRetinaUrl: markerIconRetina,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
})

export default function OpenStreetMap({ lat, lng, title = 'Location map', className = '' }) {
  const nodeRef = useRef(null)

  useEffect(() => {
    if (!nodeRef.current) return undefined
    const map = L.map(nodeRef.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: false }).setView([lat, lng], 15)
    L.tileLayer('/api/map/tiles/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map)
    L.marker([lat, lng], { icon: placeMarkerIcon }).addTo(map).bindPopup(title)
    const handleWheel = (event) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      event.stopPropagation()
      if (event.deltaY < 0) map.zoomIn()
      else if (event.deltaY > 0) map.zoomOut()
    }
    nodeRef.current.addEventListener('wheel', handleWheel, { passive: false })
    return () => {
      nodeRef.current?.removeEventListener('wheel', handleWheel)
      map.remove()
    }
  }, [lat, lng, title])

  return <div ref={nodeRef} className={`openstreetmap ${className}`} role="img" aria-label={title} />
}
