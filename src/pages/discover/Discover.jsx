import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useDestinations } from '../../services/destinations'
import DiscoverSpotlight from './DiscoverSpotlight'
import './Discover.css'

const fallbackImages = [
  '/assets/tourism/pandanon-1.jpg',
  '/assets/tourism/banacon-mangrove.jpg',
  '/assets/Getafe_Bohol_1.jpg',
]

function destinationImage(destination, index) {
  return destination.imageUrl || fallbackImages[index % fallbackImages.length]
}

function DestinationCarousel({ destinations, onActiveChange }) {
  const trackRef = useRef(null)
  const scrollTimerRef = useRef(null)
  const requestedIndexRef = useRef(0)
  const [activeIndex, setActiveIndex] = useState(0)

  useEffect(() => {
    const destination = destinations[activeIndex]
    if (destination) onActiveChange(destinationImage(destination, activeIndex))
  }, [activeIndex, destinations, onActiveChange])

  const handleScroll = useCallback(() => {
    const track = trackRef.current
    if (!track) return
    window.clearTimeout(scrollTimerRef.current)
    scrollTimerRef.current = window.setTimeout(() => {
      const viewportCenter = track.scrollLeft + track.clientWidth / 2
      let nearestIndex = 0
      let nearestDistance = Infinity
      Array.from(track.children).forEach((card, index) => {
        const center = track.scrollLeft + card.getBoundingClientRect().left - track.getBoundingClientRect().left + card.getBoundingClientRect().width / 2
        const distance = Math.abs(center - viewportCenter)
        if (distance < nearestDistance) {
          nearestDistance = distance
          nearestIndex = index
        }
      })
      requestedIndexRef.current = nearestIndex
      setActiveIndex(nearestIndex)
    }, 140)
  }, [])

  const move = (direction) => {
    const track = trackRef.current
    if (!track || !destinations.length) return
    const nextIndex = Math.max(0, Math.min(destinations.length - 1, requestedIndexRef.current + direction))
    const card = track.children[nextIndex]
    if (!card) return
    requestedIndexRef.current = nextIndex
    setActiveIndex(nextIndex)
    const left = track.scrollLeft + card.getBoundingClientRect().left - track.getBoundingClientRect().left
    track.scrollTo({ left, behavior: 'smooth' })
  }

  useEffect(() => () => window.clearTimeout(scrollTimerRef.current), [])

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
              src={destinationImage(destination, index)}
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
  const [heroImage, setHeroImage] = useState('/assets/Getafe_Bohol_1.jpg')
  const { data, loading, error, retry } = useDestinations(`/api/discover?offset=${offset}`)
  const destinations = data?.items || []
  const handleActiveDestinationChange = useCallback((image) => setHeroImage(image), [])

  return (
    <main className="discover-landing">
      <section className="discover-hero" aria-labelledby="discover-title">
        <img
          key={heroImage}
          className="discover-hero-image"
          src={heroImage}
          alt=""
          aria-hidden="true"
          onError={(event) => {
            if (event.currentTarget.src !== new URL('/assets/Getafe_Bohol_1.jpg', window.location.origin).href) {
              event.currentTarget.src = '/assets/Getafe_Bohol_1.jpg'
            }
          }}
        />
        <div className="discover-hero-overlay" aria-hidden="true" />
        <div className="discover-hero-inner">
          <div className="discover-intro">
            <h1 id="discover-title">Discover<br /><span>Getafe</span></h1>
            <p className="discover-subtitle">Find your own piece of island life.</p>
            <p className="discover-description">From quiet mangrove waterways and island shores to the warmth of its communities, Getafe invites you to experience a different side of Bohol.</p>
            <a className="discover-more" href="#discover-destinations">Discover more <ArrowDown size={16} aria-hidden="true" /></a>
          </div>

          <div className="discover-featured" id="discover-destinations">
            <div className="discover-featured-heading">
              <div><h2>Find your Getafe</h2></div>
              <a href="#discover-spotlight" className="discover-all-guides">Island highlights <ArrowRight size={16} aria-hidden="true" /></a>
            </div>
            {loading ? <DestinationCarouselSkeleton /> : error ? (
              <div className="discover-load-error" role="alert"><p>Destinations could not be loaded.</p><button type="button" onClick={retry}>Try again</button></div>
            ) : destinations.length ? <DestinationCarousel destinations={destinations} onActiveChange={handleActiveDestinationChange} /> : (
              <div className="discover-load-error"><p>Destination guides are being prepared.</p><Link to="/events">See upcoming events in Getafe <ArrowRight size={15} aria-hidden="true" /></Link></div>
            )}
          </div>
        </div>
      </section>

      <DiscoverSpotlight destinations={destinations} />

      {!loading && !error && destinations.length > 0 && (offset > 0 || offset + destinations.length < (data?.total || 0)) && <nav className="discover-pagination" aria-label="Destination pages">
        {offset > 0 && <button className="btn btn-primary" onClick={() => { setOffset(offset - 100); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>Previous destinations</button>}
        {offset + destinations.length < (data?.total || 0) && <button className="btn btn-primary" onClick={() => { setOffset(offset + 100); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>More destinations</button>}
      </nav>}
    </main>
  )
}
