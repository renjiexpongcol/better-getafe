import { usePublicConfig } from '../context/PublicConfig'
import { useEffect, useRef } from 'react'
import { MapPin, Users, UserRound, ExternalLink, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import OpenStreetMap from './OpenStreetMap'

export default function BarangayModal({ barangay, onClose }) {
  const settings = usePublicConfig()
  const modalRef = useRef(null)
  const closeButtonRef = useRef(null)

  useEffect(() => {
    if (!barangay) return

    const previousFocus = document.activeElement
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focusable = () => [...(modalRef.current?.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') || [])]

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key !== 'Tab') return
      const items = focusable()
      const first = items[0]
      const last = items.at(-1)
      if (!first || !last) return
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)

    requestAnimationFrame(() => {
      closeButtonRef.current?.focus()
    })

    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
      previousFocus?.focus?.()
    }
  }, [barangay, onClose])

  if (!barangay) return null

  const research = barangay.researchData || {}
  const sourceCoordinates = barangay.coords || research.philAtlas?.coordinates || null
  const hasCoordinates =
    sourceCoordinates &&
    Number.isFinite(Number(sourceCoordinates.lat)) &&
    Number.isFinite(Number(sourceCoordinates.lng))

  const lat = hasCoordinates ? Number(sourceCoordinates.lat) : null
  const lng = hasCoordinates ? Number(sourceCoordinates.lng) : null

  const mapLink = hasCoordinates
    ? `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=15/${lat}/${lng}`
    : null

  const populationYear = research.population2024 != null ? 2024 : research.philAtlas?.population2020 != null ? 2020 : null
  const modalPopulation = research.population2024 ?? barangay.population ?? research.philAtlas?.population2020
  const population = modalPopulation != null && Number.isFinite(Number(modalPopulation))
    ? Number(modalPopulation).toLocaleString('en-PH')
    : null

  const formatTermDate = (date) =>
    date
      ? new Date(`${date}T00:00:00`).toLocaleDateString('en-PH', { month: 'short', year: 'numeric' })
      : null

  const hasCaptain =
    typeof barangay.captain === 'string' &&
    barangay.captain.trim().length > 0

  const descriptionIsPlaceholder = /detailed description for barangay .* is not currently available/i.test(barangay.description || '')
  const sourcedDescription = descriptionIsPlaceholder ? '' : barangay.description?.trim()
  const municipalSummary = typeof research.municipalContext === 'string' ? research.municipalContext.trim() : ''
  const populationValue = research.population2024 ?? barangay.population
  const populationSummary = populationValue != null && Number.isFinite(Number(populationValue))
    ? `The Philippine Statistics Authority recorded ${Number(populationValue).toLocaleString('en-PH')} residents in the 2024 Census of Population.`
    : ''
  const aboutDescription = sourcedDescription || [municipalSummary, populationSummary].filter(Boolean).join(' ')

  const handleBackdropClick = (event) => {
    if (event.target === event.currentTarget) {
      onClose()
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={handleBackdropClick}
      role="dialog"
      aria-modal="true"
      aria-labelledby="barangay-modal-title"
      aria-describedby="barangay-modal-description"
    >
      <div
        className="modal-content"
        ref={modalRef}
        tabIndex={-1}
      >
        <div className="modal-header">
          <div className="modal-header-text">
            <span className="modal-eyebrow">
              Municipality of Getafe
            </span>

            <h2 id="barangay-modal-title">
              Barangay {barangay.name}
            </h2>

            <p id="barangay-modal-description">
              Barangay information and location
            </p>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            className="modal-close"
            onClick={onClose}
            aria-label={`Close Barangay ${barangay.name} information`}
           data-icon-button="ghost">
            <X size={22} strokeWidth={2} />
          </button>
        </div>

        <div className="modal-body">
          <div className="modal-info-grid">
            <div className="info-group">
              <div className="info-icon">
                <Users size={18} />
              </div>

              <div className="info-content">
                <span className="info-label">Population{populationYear ? ` (${populationYear})` : ''}</span>

                {population ? (
                  <strong className="info-value">
                    {population}
                  </strong>
                ) : (
                  <span className="info-value unavailable">
                    Information unavailable
                  </span>
                )}

                <small className="info-meta">
                  {populationYear === 2020 ? 'PhilAtlas · PSA Census' : settings['contact.populationSource'] || 'Published population record'}
                </small>
              </div>
            </div>

            <div className="info-group">
              <div className="info-icon">
                <UserRound size={18} />
              </div>

              <div className="info-content">
                <span className="info-label">
                  Barangay Captain
                </span>

                {hasCaptain ? (
                  <Link className="info-value official-profile-link" to={`/barangays/${barangay.id}/official`} onClick={onClose}>
                    {barangay.captain}
                  </Link>
                ) : (
                  <span className="info-value unavailable">
                    Information unavailable
                  </span>
                )}
                <small className="info-meta">
                  {barangay.termStart || barangay.termEnd
                    ? `Term: ${formatTermDate(barangay.termStart) || '—'} – ${formatTermDate(barangay.termEnd) || 'Present'}`
                    : 'Term dates not available'}
                </small>
              </div>
            </div>
          </div>

          <section className="modal-section">
            <div className="modal-section-heading">
              <div>
                <span className="info-label">Location</span>

                <h3>
                  {hasCoordinates
                    ? 'Barangay location'
                    : 'Location unavailable'}
                </h3>
              </div>
            </div>

            {hasCoordinates ? (
              <>
                <div className="modal-map-frame">
                  <OpenStreetMap lat={lat} lng={lng} title={`Map showing the location of Barangay ${barangay.name}, Getafe, Bohol`} className="modal-openstreetmap" />
                </div>

                <a
                  href={mapLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="modal-map-link"
                >
                  <MapPin size={15} />
                  <span>View on OpenStreetMap</span>
                  <ExternalLink size={14} />
                </a>
              </>
            ) : (
              <div className="modal-unavailable-box">
                <MapPin size={18} />

                <span>
                  Location coordinates are not currently
                  available for this barangay.
                </span>
              </div>
            )}
          </section>

          <section className="modal-section">
            <div className="modal-section-heading">
              <div>
                <span className="info-label">About</span>
                <h3>Barangay information</h3>
              </div>
            </div>

            {aboutDescription ? (
              <p className="modal-description">
                {aboutDescription}
              </p>
            ) : (
              <div className="modal-unavailable-box">
                <span>
                  A detailed description for Barangay{' '}
                  {barangay.name} is not currently available.
                </span>
              </div>
            )}
          </section>
        </div>

        <p className="barangay-data-disclaimer">
          <strong>NOTE:</strong>{' '}
          Data is provided for community information and may be updated as official records become available.
        </p>

        <div className="modal-footer">
          <span>
            {barangay.lastUpdated
              ? `Data reference: ${barangay.lastUpdated}`
              : 'Data reference unavailable'}
          </span>

          <Link className="modal-detail-link" to={`/barangays/${barangay.id}`} onClick={onClose}>
            View profile <ExternalLink size={14} />
          </Link>

          <button
            type="button"
            className="modal-footer-close"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
