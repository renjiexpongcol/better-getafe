import { useEffect, useMemo, useRef, useState } from 'react'
import { MapPin } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { useDestinations } from '../../services/destinations'
import { useBarangays } from '../../hooks/usePublicResource'
import { ResourceNotFound } from '../../components/RouteStatusPages'
import OpenStreetMap from '../../components/OpenStreetMap'
import ImageLightbox from '../../components/ImageLightbox'
import RichLinkPreview from '../../components/RichLinkPreview'
import DestinationReport from '../../components/DestinationReport'
import './Destination.css'

const normalizeArea = value => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const mentionsExactArea = (value, area) => {
  const text = normalizeArea(value).replace(/[^a-z0-9]+/g, ' ').trim()
  const name = normalizeArea(area).replace(/[^a-z0-9]+/g, ' ').trim()
  return Boolean(name && ` ${text} `.includes(` ${name} `))
}

export default function Destination({ legacyKey } = {}) {
  const { slug } = useParams()
  const { data, loading, error, retry } = useDestinations(legacyKey ? `/api/discover/legacy/${encodeURIComponent(legacyKey)}` : `/api/discover/${encodeURIComponent(slug)}`)
  const barangayDirectory = useBarangays()
  const suggestionsState = useDestinations('/api/discover?offset=0')
  const [selectedPhoto, setSelectedPhoto] = useState(0)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const openImageButton = useRef(null)
  const [loadingExpired, setLoadingExpired] = useState(false)
  const [retrySequence, setRetrySequence] = useState(0)
  useEffect(() => {
    setLoadingExpired(false)
    if (!loading) return undefined
    const timeout = window.setTimeout(() => setLoadingExpired(true), 20000)
    return () => window.clearTimeout(timeout)
  }, [loading, slug, legacyKey, retrySequence])
  const retryDestination = () => {
    setLoadingExpired(false)
    setRetrySequence(value => value + 1)
    retry()
  }
  const photos = useMemo(() => {
    if (!data) return []
    return [
      ...(data.imageUrl ? [{ url: data.imageUrl, alt: data.imageAlt || data.title, caption: '' }] : []),
      ...(data.galleryImages || []).map(image => ({ url: image.url, alt: image.alt || data.title, caption: image.caption || '' })),
    ]
  }, [data])
  const activeIndex = selectedPhoto < photos.length ? selectedPhoto : 0
  const activePhoto = photos[activeIndex]
  const movePhoto = offset => setSelectedPhoto(current => (current + offset + photos.length) % photos.length)
  const associatedBarangay = (barangayDirectory.items || []).find(item => mentionsExactArea(`${data?.title || ''} ${data?.location || ''}`, item.name))
  const suggestions = (suggestionsState.data?.items || [])
    .filter(item => item.slug !== data?.slug)
    .sort((left, right) => Number(Boolean(data?.category) && right.category === data.category) - Number(Boolean(data?.category) && left.category === data.category))
    .slice(0, 3)

  if (loading && loadingExpired) return <main className="destination-wiki destination-wiki-state" role="alert"><h1>Destination is taking longer to load</h1><p>There may be a temporary connection issue. Try loading this guide again.</p><button className="btn btn-primary" onClick={retryDestination}>Try again</button><Link to="/discover">Back to Discover Getafe</Link></main>
  if (loading) return <main className="destination-wiki destination-wiki-loading" role="status" aria-label="Loading destination">
    <div className="destination-wiki-loading-heading"><span /><span /><span /></div>
    <div className="destination-wiki-loading-layout"><div><span /><span /><span /><span /><span /></div><aside><span /><span /><span /><span /></aside></div>
  </main>
  if (error?.status === 404) return <ResourceNotFound title="Destination not found" message="This destination may have been removed or is not currently published." browseLabel="Discover Getafe" browseTo="/discover" />
  if (error) return <main className="destination-wiki destination-wiki-state"><h1>Destination information unavailable</h1><p>Please try again later.</p><button className="btn btn-primary" onClick={retryDestination}>Try again</button><Link to="/discover">Back to Discover Getafe</Link></main>

  return (
    <main className="destination-wiki">
      <header className="destination-wiki-header">
        {data.imageUrl && <div className="destination-wiki-header-backdrop" aria-hidden="true"><img src={data.imageUrl} alt="" /></div>}
        <div className="container destination-wiki-header-inner">
          <h1>{data.title}</h1>
        </div>
      </header>

      <div className="container destination-wiki-layout">
        <article className="destination-wiki-article">
          <section aria-labelledby="destination-overview-title">
            <h2 id="destination-overview-title">Overview</h2>
            {activePhoto && <figure className="destination-wiki-inline-image">
              <button ref={openImageButton} type="button" aria-label={`View larger image of ${data.title}`} aria-haspopup="dialog" onClick={() => setLightboxOpen(true)}>
                <img src={activePhoto.url} alt={activePhoto.alt} width="1200" height="675" loading="eager" />
                <span>View larger</span>
              </button>
              <figcaption>{activePhoto.caption || data.title}{photos.length > 1 ? ` · ${photos.length} photos` : ''}</figcaption>
            </figure>}
            <p>{data.shortDescription}</p>
          </section>
          {data.fullDescription && <section className="destination-wiki-context" aria-labelledby="destination-about-title">
            <h3 id="destination-about-title">About this place</h3>
            <RichLinkPreview html={data.fullDescription} barangays={barangayDirectory.items} destinations={[data, ...(suggestionsState.data?.items || [])]} articleTitle={data.title} />
          </section>}
        </article>

        <aside className="destination-wiki-summary" aria-labelledby="destination-summary-title">
          <h2 id="destination-summary-title">Summary data</h2>
          <dl>
            <div><dt>Place</dt><dd>{data.title}</dd></div>
            {data.category && <div><dt>Category</dt><dd>{data.category}</dd></div>}
            {data.location && <div><dt>Location</dt><dd>{data.location}</dd></div>}
            {associatedBarangay && <div><dt>Barangay</dt><dd><Link to={`/barangays/${encodeURIComponent(associatedBarangay.slug || associatedBarangay.id)}`}>{associatedBarangay.name}</Link></dd></div>}
          </dl>
          <section className="destination-wiki-location" aria-labelledby="destination-location-title">
            <h3 id="destination-location-title"><MapPin size={15} aria-hidden="true" /> Location</h3>
            {data.latitude != null && data.longitude != null ? <>
              <OpenStreetMap lat={Number(data.latitude)} lng={Number(data.longitude)} title={`${data.title} location map`} className="destination-wiki-map" />
              <a className="destination-wiki-open-map" href={`https://www.openstreetmap.org/?mlat=${data.latitude}&mlon=${data.longitude}#map=15/${data.latitude}/${data.longitude}`} target="_blank" rel="noopener noreferrer">Open map ↗</a>
              <p className="destination-wiki-geofact">Coordinates: {Math.abs(Number(data.latitude)).toFixed(4)}° {Number(data.latitude) < 0 ? 'S' : 'N'}, {Math.abs(Number(data.longitude)).toFixed(4)}° {Number(data.longitude) < 0 ? 'W' : 'E'}{data.coordinateSource ? ` · ${data.coordinateSource}` : ''}</p>
            </> : <p className="destination-wiki-geofact">{data.location || 'Location details have not been added.'}</p>}
            {data.elevationMeters != null && <p className="destination-wiki-geofact">Estimated elevation: {data.elevationMeters} m above sea level{data.coordinateSource ? ` · ${data.coordinateSource}` : ''}</p>}
          </section>
          {data.sources?.length > 0 && <section className="destination-wiki-sources" aria-labelledby="destination-sources-title">
            <h3 id="destination-sources-title">Sources and further reading</h3>
            <ul>{data.sources.map((source, index) => <li key={`${source.url}-${index}`}><a href={source.url} target="_blank" rel="noopener noreferrer">{source.label}</a></li>)}</ul>
          </section>}
          <DestinationReport title={data.title} />
        </aside>
      </div>
      {suggestions.length > 0 && <section className="container destination-suggestions" aria-labelledby="destination-suggestions-title">
        <h2 id="destination-suggestions-title">Suggested destinations</h2>
        <div className="destination-suggestions-grid">
          {suggestions.map(item => <article className="destination-suggestion" key={item.id}>
            <div className="destination-suggestion-image" aria-hidden="true">
              {item.imageUrl && <img src={item.imageUrl} alt="" loading="lazy" />}
            </div>
            <div className="destination-suggestion-content">
              {item.category && <span>{item.category}</span>}
              <h3><Link to={`/discover/${encodeURIComponent(item.slug)}`}>{item.title}</Link></h3>
              <p>{item.shortDescription}</p>
            </div>
          </article>)}
        </div>
      </section>}
      {lightboxOpen && <ImageLightbox
        images={photos}
        currentIndex={activeIndex}
        articleTitle={data.title}
        contextLabel="Destination photos"
        onClose={() => setLightboxOpen(false)}
        onPrevious={() => movePhoto(-1)}
        onNext={() => movePhoto(1)}
        returnFocusTo={openImageButton.current}
      />}
    </main>
  )
}
