import { useCallback, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, Compass } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useDestinations } from '../../services/destinations'
import './Discover.css'

const fallbackImages = [
  '/assets/tourism/pandanon-1.jpg',
  '/assets/tourism/banacon-mangrove.jpg',
  '/assets/Getafe_Bohol_1.jpg',
]

function DestinationCarousel({ destinations }) {
  const trackRef = useRef(null)
  const [activeIndex, setActiveIndex] = useState(0)

  const handleScroll = useCallback(() => {
    const track = trackRef.current
    const firstCard = track?.firstElementChild
    if (!track || !firstCard) return
    if (track.scrollLeft + track.clientWidth >= track.scrollWidth - 2) {
      setActiveIndex(destinations.length - 1)
      return
    }
    const gap = Number.parseFloat(getComputedStyle(track).columnGap) || 0
    setActiveIndex(Math.min(destinations.length - 1, Math.round(track.scrollLeft / (firstCard.getBoundingClientRect().width + gap))))
  }, [destinations.length])

  const move = (direction) => {
    const track = trackRef.current
    const firstCard = track?.firstElementChild
    if (!track || !firstCard) return
    const gap = Number.parseFloat(getComputedStyle(track).columnGap) || 0
    track.scrollBy({ left: direction * (firstCard.getBoundingClientRect().width + gap), behavior: 'smooth' })
  }

  return (
    <div className="discover-experience">
      <div className="discover-carousel" ref={trackRef} onScroll={handleScroll} aria-label="Featured Getafe destinations">
        {destinations.map((destination, index) => (
          <Link
            className="discover-destination"
            to={`/discover/${encodeURIComponent(destination.slug)}`}
            key={destination.id || destination.slug}
            aria-label={`Explore ${destination.title}`}
          >
            <img
              src={destination.imageUrl || fallbackImages[index % fallbackImages.length]}
              alt={destination.imageAlt || ''}
              loading={index < 3 ? 'eager' : 'lazy'}
              decoding="async"
              onError={(event) => {
                if (event.currentTarget.src !== new URL(fallbackImages[index % fallbackImages.length], window.location.origin).href) {
                  event.currentTarget.src = fallbackImages[index % fallbackImages.length]
                }
              }}
            />
            <span className="discover-destination-shade" aria-hidden="true" />
            <span className="discover-destination-copy">
              <span className="discover-destination-category">{destination.category || 'Getafe, Bohol'}</span>
              <span className="discover-destination-title">{destination.title}</span>
              <span className="discover-destination-link">Explore <ArrowRight size={16} aria-hidden="true" /></span>
            </span>
          </Link>
        ))}
      </div>
      {destinations.length > 1 && (
        <div className="discover-carousel-controls">
          <div className="discover-progress" role="progressbar" aria-label="Destination carousel" aria-valuemin={1} aria-valuemax={destinations.length} aria-valuenow={activeIndex + 1}>
            <span style={{ transform: `scaleX(${(activeIndex + 1) / destinations.length})` }} />
          </div>
          <span className="discover-slide-count" aria-live="polite">{String(activeIndex + 1).padStart(2, '0')} <span>/ {String(destinations.length).padStart(2, '0')}</span></span>
          <div className="discover-carousel-buttons">
            <button type="button" onClick={() => move(-1)} aria-label="Previous destination" disabled={activeIndex === 0}><ArrowLeft size={19} /></button>
            <button type="button" onClick={() => move(1)} aria-label="Next destination" disabled={activeIndex >= destinations.length - 1}><ArrowRight size={19} /></button>
          </div>
        </div>
      )}
    </div>
  )
}

function DestinationCarouselSkeleton() {
  return (
    <div className="discover-carousel discover-carousel-loading" role="status" aria-label="Loading destinations">
      {[1, 2, 3].map((item) => <div className="discover-destination-placeholder" key={item} />)}
    </div>
  )
}

export default function Discover() {
  const [offset, setOffset] = useState(0)
  const { data, loading, error, retry } = useDestinations(`/api/discover?offset=${offset}`)
  const destinations = data?.items || []

  return (
    <main className="discover-page">
      <section className="discover-hero" aria-labelledby="discover-title">
        <img className="discover-hero-image" src="/assets/Getafe_Bohol_1.jpg" alt="" aria-hidden="true" />
        <div className="discover-hero-overlay" aria-hidden="true" />
        <div className="discover-hero-inner">
          <div className="discover-intro">
            <p className="discover-eyebrow"><Compass size={17} aria-hidden="true" /> Getafe, Bohol <span>·</span> Philippines</p>
            <h1 id="discover-title">Discover<br /><span>Getafe</span></h1>
            <p className="discover-subtitle">Find your own piece of island life.</p>
            <p className="discover-description">From quiet mangrove waterways and island shores to the warmth of its communities, Getafe invites you to experience a different side of Bohol.</p>
            <a className="discover-more" href="#discover-destinations">Discover more <ArrowDown size={16} aria-hidden="true" /></a>
          </div>

          <div className="discover-featured" id="discover-destinations">
            <div className="discover-featured-heading">
              <div><span>Explore the municipality</span><h2>Find your Getafe</h2></div>
              <Link to="/tourism" className="discover-all-guides">Tourism guides <ArrowRight size={16} aria-hidden="true" /></Link>
            </div>
            {loading ? <DestinationCarouselSkeleton /> : error ? (
              <div className="discover-load-error" role="alert"><p>Destinations could not be loaded.</p><button type="button" onClick={retry}>Try again</button></div>
            ) : destinations.length ? <DestinationCarousel destinations={destinations} /> : (
              <div className="discover-load-error"><p>Destination guides are being prepared.</p><Link to="/tourism">Explore tourism in Getafe <ArrowRight size={15} aria-hidden="true" /></Link></div>
            )}
          </div>
        </div>
        <span className="discover-hero-caption">A closer look at Getafe, Bohol</span>
      </section>

      {!loading && !error && destinations.length > 0 && <nav className="discover-pagination" aria-label="Destination pages">
        {offset > 0 && <button className="btn btn-primary" onClick={() => { setOffset(offset - 100); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>Previous destinations</button>}
        {offset + destinations.length < (data?.total || 0) && <button className="btn btn-primary" onClick={() => { setOffset(offset + 100); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>More destinations</button>}
      </nav>}
    </main>
  )
}
