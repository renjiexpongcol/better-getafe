import { LoadingState, ErrorState } from '../../components/ui/Primitives'
import { Link, useParams } from 'react-router-dom'
import { usePublicResource } from '../../hooks/usePublicResource'
import './publicData.css'

export default function BarangayStatistics() {
  const { slug } = useParams()
  const catalogue = usePublicResource('/public/geography/barangays?limit=100')
  const barangays = catalogue.data?.items || []
  const barangay = barangays.find(item => (item.slug || String(item.name).toLowerCase().replace(/\s+/g, '-')) === slug)
  const statistics = usePublicResource(`/public/municipal-data/demographics${barangay?.official_code ? `?barangay=${encodeURIComponent(barangay.official_code)}` : ''}`, { enabled: Boolean(barangay?.official_code) })
  if (catalogue.loading) return <main className="public-data-page"><section className="container data-section"><LoadingState /></section></main>
  if (catalogue.error) return <main className="public-data-page"><section className="container data-section"><ErrorState message={catalogue.error} onRetry={catalogue.reload} /></section></main>
  if (!barangay) return <main className="public-data-page"><section className="container data-section"><div className="data-empty"><h1>Barangay not found</h1><p>This record is not in the current Getafe PSGC directory.</p><Link to="/data/barangays">Back to Getafe barangays</Link></div></section></main>
  const rows = statistics.data?.items || (Array.isArray(statistics.data) ? statistics.data : [])
  const observations = rows.flatMap(row => Array.isArray(row.population) ? row.population.map(value => ({ value: value.population, period: value.year, source: row.source })) : row.population && typeof row.population === 'object' ? [{ value: row.population.population, period: row.population.year || row.reference_period, source: { name: row.source_name || 'Philippine Statistics Authority PSGC', url: row.source_url, version: row.source_version, retrievedAt: row.published_at } }] : [])
  return <main className="public-data-page"><section className="data-page-title"><div className="container"><Link className="breadcrumb" to="/data/barangays">Getafe barangays</Link><p className="data-eyebrow">OFFICIAL GEOGRAPHIC RECORD</p><h1>{barangay.name}</h1><p>Getafe, Bohol · PSGC code {barangay.official_code}</p><p>Barangay statistics are displayed only when a published observation and its source are available.</p></div></section>
    <section className="container data-section"><h2>Population observations</h2>{statistics.loading ? <LoadingState /> : statistics.error ? <ErrorState message={statistics.error} onRetry={statistics.reload} /> : observations.length ? <div className="municipal-data-observations">{observations.map((item,index)=><article key={`${item.period}-${index}`}><strong>Population</strong><span>{item.value == null ? 'Data not available' : Number(item.value).toLocaleString('en-PH')}</span><small>{item.source?.name || 'Source not available'} · {item.period || 'Reference period not specified'} · {item.source?.version || 'Release not specified'}</small>{item.source?.url && <a href={item.source.url} target="_blank" rel="noreferrer">View original source</a>}</article>)}</div> : <div className="data-empty"><h2>Data not available</h2><p>No published population observation is currently available for this barangay.</p></div>}
      <section className="data-about"><h2>Official record</h2><p>Geographic names and PSGC codes are sourced from the Philippine Statistics Authority. No population, area, coordinate, or demographic figure is inferred from the barangay name.</p><a href="https://psa.gov.ph/classification/psgc" target="_blank" rel="noreferrer">Philippine Statistics Authority PSGC</a></section><p><Link to="/data/municipal-data#contribute">Suggest a correction</Link> · <Link to="/data/municipal-data">Municipal Data Hub</Link></p>
    </section></main>
}
