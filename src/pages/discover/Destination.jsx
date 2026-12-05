import { useMemo, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { useDestinations } from '../../services/destinations'
import { ResourceNotFound } from '../../components/RouteStatusPages'
import './Destination.css'

export default function Destination({ legacyKey } = {}) {
  const { slug } = useParams()
  const { data, loading, error, retry } = useDestinations(legacyKey ? `/api/discover/legacy/${encodeURIComponent(legacyKey)}` : `/api/discover/${encodeURIComponent(slug)}`)
  const [selectedPhoto, setSelectedPhoto] = useState(0)
  const photos = useMemo(() => {
    if (!data) return []
    return [
      ...(data.imageUrl ? [{ url: data.imageUrl, alt: data.imageAlt || data.title, caption: '' }] : []),
      ...(data.galleryImages || []).map(image => ({ url: image.url, alt: image.alt || data.title, caption: image.caption || '' })),
    ]
  }, [data])
  const activeIndex = selectedPhoto < photos.length ? selectedPhoto : 0
  const activePhoto = photos[activeIndex]

  if (loading) return <main className="destination-wiki" role="status">Loading destination…</main>
  if (error?.status === 404) return <ResourceNotFound title="Destination not found" message="This destination may have been removed or is not currently published." browseLabel="Discover Getafe" browseTo="/discover" />
  if (error) return <main className="destination-wiki destination-wiki-state"><h1>Destination information unavailable</h1><p>Please try again later.</p><button className="btn btn-primary" onClick={retry}>Try again</button><Link to="/discover">Back to Discover Getafe</Link></main>

  return (
    <main className="destination-wiki">
      <header className="destination-wiki-header">
        <div className="container destination-wiki-header-inner">
          <p className="destination-wiki-eyebrow">Municipality of Getafe · Bohol</p>
          <h1>{data.title}</h1>
          <p className="destination-wiki-subtitle">{data.category ? `${data.category} · Getafe, Bohol` : 'Tourist destination in Getafe, Bohol.'}</p>
        </div>
      </header>

      <div className="container destination-wiki-layout">
        <article className="destination-wiki-article">
          <section aria-labelledby="destination-overview-title">
            <h2 id="destination-overview-title">Overview</h2>
            <p>{data.shortDescription}</p>
          </section>
          {data.fullDescription && <section className="destination-wiki-context" aria-labelledby="destination-about-title">
            <h3 id="destination-about-title">About this place</h3>
            <p>{data.fullDescription}</p>
          </section>}
          <Link className="destination-wiki-back" to="/discover"><ArrowLeft size={16} aria-hidden="true" /> All destinations</Link>
        </article>

        <aside className="destination-wiki-summary" aria-labelledby="destination-summary-title">
          <h2 id="destination-summary-title">Summary data</h2>
          {activePhoto && <figure className="destination-wiki-image">
            <img src={activePhoto.url} alt={activePhoto.alt} width="800" height="600" />
            {activePhoto.caption && <figcaption>{activePhoto.caption}</figcaption>}
          </figure>}
          <dl>
            {data.category && <div><dt>Category</dt><dd>{data.category}</dd></div>}
            {data.location && <div><dt>Location</dt><dd>{data.location}</dd></div>}
            {photos.length > 0 && <div><dt>Photos</dt><dd>{photos.length}</dd></div>}
          </dl>
          {photos.length > 1 && <div className="destination-wiki-thumbnails" role="group" aria-label="Choose destination photo">
            {photos.map((photo, index) => <button type="button" key={`${photo.url}-${index}`} aria-label={`Show photo ${index + 1} of ${photos.length}${photo.caption ? `: ${photo.caption}` : ''}`} aria-pressed={activeIndex === index} onClick={() => setSelectedPhoto(index)}>
              <img src={photo.url} alt="" loading="lazy" />
            </button>)}
          </div>}
        </aside>
      </div>
    </main>
  )
}
