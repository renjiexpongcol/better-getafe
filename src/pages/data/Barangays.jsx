import { LoadingState, ErrorState, EmptyState } from '../../components/ui/Primitives'
import { Link } from 'react-router-dom'
import { usePublicResource } from '../../hooks/usePublicResource'
import './publicData.css'

export default function Barangays() {
  const resource = usePublicResource('/public/geography/barangays?limit=100')
  const barangays = resource.data?.items || []
  return <main className="public-data-page">
    <section className="data-page-title"><div className="container"><p className="data-eyebrow">MUNICIPALITY-LEVEL EXPLORER</p><h1>Barangays of Getafe</h1><p>Browse official Getafe barangay records. Population and other statistics appear only when a published, sourced observation is available.</p></div></section>
    <section className="container data-section">
      {resource.loading ? <LoadingState /> : resource.error ? <ErrorState message={resource.error} onRetry={resource.reload} /> : !barangays.length ? <EmptyState title="Barangay records are temporarily unavailable" /> : null}
      <div className="barangay-link-grid">{barangays.map(barangay => <Link key={barangay.id || barangay.official_code || barangay.name} to={`/data/barangays/${encodeURIComponent(barangay.slug || String(barangay.name).toLowerCase().replace(/\s+/g, '-'))}`}><strong>{barangay.name}</strong><span>PSGC {barangay.official_code || 'Code not available'} · View profile</span></Link>)}</div>
      <p className="municipal-data-attribution">Source: <a href="https://psa.gov.ph/classification/psgc" target="_blank" rel="noreferrer">Philippine Statistics Authority PSGC</a>. The publication version is included when available.</p>
      <p><Link to="/data/municipal-data#contribute">Suggest a correction</Link></p>
    </section>
  </main>
}
