import { usePublicConfig } from '../context/PublicConfig'
import { MapPin, Users, UserRound, ExternalLink } from 'lucide-react'
import { Link } from 'react-router-dom'
import OpenStreetMap from './OpenStreetMap'
import ModalDialog from './ModalDialog'

export default function BarangayModal({ barangay, onClose }) {
  const settings = usePublicConfig()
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

  const populationYear = research.population2024 != null ? 2024
    : barangay.population == null && research.philAtlas?.population2020 != null ? 2020 : null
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
  const populationSummary = populationYear === 2024 && population
    ? `The Philippine Statistics Authority recorded ${population} residents in the 2024 Census of Population.`
    : ''
  const aboutDescription = sourcedDescription || [municipalSummary, populationSummary].filter(Boolean).join(' ')

  return <ModalDialog themeClass="public-modal" backdropClass="modal-backdrop" labelledBy="barangay-modal-title" describedBy="barangay-modal-description" onClose={onClose}>
      <div
        className="modal-content"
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
  </ModalDialog>
}
