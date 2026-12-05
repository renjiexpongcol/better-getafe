import { useDataRevision } from '../../hooks/usePublicResource'
import { useEffect, useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { ErrorPage, ResourceNotFound } from '../../components/RouteStatusPages'
import { publicApi } from '../../services/apiClient'

const PLACEHOLDER = '/assets/brgy-user-vector/profile-circle.svg'
const slug = value => String(value || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
const matchesBarangay = (item, id) => slug(item?.id) === slug(id) || slug(item?.name) === slug(id)
const formatMonthYear = value => value ? new Date(`${value}T00:00:00`).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' }) : null

export default function BarangayOfficial() {
  const dataRevision = useDataRevision()
  const { id } = useParams()
  const [barangay, setBarangay] = useState(null)
  const [official, setOfficial] = useState(null)
  const [loading, setLoading] = useState(Boolean(id) && !barangay)
  const [loadError, setLoadError] = useState(false)

  useEffect(() => {
    if (!id) return undefined
    setLoading(true)
    let active = true
    Promise.all([publicApi('/barangays'), publicApi('/officials')]).then(([items, officials]) => {
      const nextBarangay = items.find(item => matchesBarangay(item, id)) || null
      const nextOfficial = (officials.punongBarangays || []).find(item => String(item.role || '').toLowerCase().trim() === String(nextBarangay?.name || '').toLowerCase().trim()) || null
      if (!active) return
      setBarangay(nextBarangay)
      setOfficial(nextOfficial)
      setLoadError(false)
    }).catch(() => { if (active) setLoadError(true) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [id, dataRevision])

  if (!id) return <Navigate to="/barangays" replace />
  if (loading) return <main className="section"><div className="container"><p>Loading official detailsâ€¦</p></div></main>
  if (loadError) return <ErrorPage code="503" title="Official details are temporarily unavailable" message="Please try again later." secondaryAction={{ label: 'Browse Barangays', to: '/barangays' }} />
  if (!barangay) return <ResourceNotFound type="barangay" />

  const officialName = official?.name || barangay.captain || 'Barangay Official'
  const position = official?.position || 'Punong Barangay'
  const biography = official?.biography || barangay.captainBio
  const profilePhoto = official?.photo || barangay.captainPhoto || barangay.photo || PLACEHOLDER
  const termStart = formatMonthYear(barangay.termStart)
  const termEnd = formatMonthYear(barangay.termEnd)

  return <main className="barangay-official-page">
    <section className="page-header">
      <div className="container official-profile-header">
        <div className="official-profile-icon"><img src={profilePhoto} alt={`${officialName} profile`} onError={event => { event.currentTarget.onerror = null; event.currentTarget.src = PLACEHOLDER }} /></div>
        <p className="barangay-hero-eyebrow">PUNONG BARANGAY Â· GETAFE, BOHOL</p>
        <h1>{officialName}</h1>
        <p>Barangay {barangay.name}</p>
      </div>
    </section>
    <div className="container official-profile-content official-profile-layout">
      <article className="barangay-detail-card official-profile-bio">
        <p className="history-kicker">OFFICIAL PROFILE</p>
        <h2>About the Punong Barangay</h2>
        {biography ? <p>{biography}</p> : <p>Biography information for {officialName} is not currently available.</p>}
        {barangay.captainDetails && <div className="barangay-rich-content" dangerouslySetInnerHTML={{ __html: barangay.captainDetails }} />}
        {(termStart || termEnd) && <p className="official-term"><strong>Term:</strong> {termStart || 'Date not listed'} â€“ {termEnd || 'Present'}</p>}
      </article>
      <aside className="official-profile-summary-data" aria-labelledby="official-summary-title">
        <h2 id="official-summary-title">{officialName}</h2>
        <figure className="official-profile-summary-photo">
          <img src={profilePhoto} alt={official?.photoAlt || official?.photo_alt || `${officialName}, Punong Barangay of ${barangay.name}`} onError={event => { event.currentTarget.onerror = null; event.currentTarget.src = PLACEHOLDER }} />
          <figcaption>Official portrait Â· Punong Barangay, {barangay.name}</figcaption>
        </figure>
        <dl>
          <div><dt>Position</dt><dd>{position}</dd></div>
          <div><dt>Barangay</dt><dd>{barangay.name}</dd></div>
          {(termStart || termEnd) && <div><dt>In office</dt><dd>{termStart || 'Date not listed'} â€“ {termEnd || 'Date not listed'}</dd></div>}
          <div><dt>Municipality</dt><dd>Getafe, Bohol</dd></div>
        </dl>
      </aside>
    </div>
  </main>
}
