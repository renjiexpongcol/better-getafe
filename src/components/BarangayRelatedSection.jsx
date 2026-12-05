import { ArrowRight, Compass, Newspaper } from 'lucide-react'
import { Link } from 'react-router-dom'
import { usePublicResource } from '../hooks/usePublicResource'
import { useDestinations } from '../services/destinations'
import { EmptyState, ErrorState, LoadingState } from './ui/Primitives'

function normalize(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

function mentionsArea(content, area) {
  const needle = normalize(area).trim()
  if (!needle) return false
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, 'i').test(normalize(content).replace(/<[^>]*>/g, ' '))
}

export default function BarangayRelatedSection({ barangay }) {
  const resource = usePublicResource('/news?limit=24')
  const tourismResource = useDestinations('/api/discover?offset=0')
  const name = barangay.name
  const updates = (resource.data?.items || []).filter(item => mentionsArea(`${item.title} ${item.excerpt || ''} ${item.content || ''}`, name)).slice(0, 3)
  const destinations = (tourismResource.data?.items || []).filter(item => mentionsArea(`${item.title} ${item.location || ''} ${item.shortDescription || ''} ${item.fullDescription || ''}`, name)).slice(0, 3)
  const loading = resource.loading || tourismResource.loading
  const hasError = Boolean(resource.error || tourismResource.error)
  const reload = () => { resource.reload(); tourismResource.retry() }
  const hasResults = updates.length > 0 || destinations.length > 0
  return <section className="barangay-related section"><div className="container"><div className="barangay-related-head"><div><p className="eyebrow">More from {barangay.name}</p><h2>Explore {barangay.name}</h2><p>Tourism guides and community announcements for this area.</p></div><Link to="/news" className="barangay-related-all">View all updates <ArrowRight size={16} /></Link></div>
    {loading ? <LoadingState /> : hasError && !hasResults ? <ErrorState message="Related tourism guides and updates are temporarily unavailable." onRetry={reload} /> : !hasResults ? <div className="barangay-related-empty"><EmptyState icon={Newspaper} title={`No tourism guides or updates mention ${name} yet`} description="Check Discover Getafe and municipal updates for more information." /></div> : <div className="barangay-related-grid">
      {destinations.map(item => <Link className="barangay-related-tourism-card" to={`/discover/${encodeURIComponent(item.slug)}`} key={`destination-${item.id || item.slug}`}>
        {item.imageUrl ? <img src={item.imageUrl} alt="" loading="lazy" decoding="async" /> : <div className="barangay-related-tourism-placeholder"><Compass size={24} aria-hidden="true" /></div>}
        <div className="barangay-related-tourism-content"><span>{item.category || 'Tourism guide'}</span><h3>{item.title}</h3>{item.shortDescription && <p>{item.shortDescription}</p>}<strong>Explore guide <ArrowRight size={14} /></strong></div>
      </Link>)}
      {updates.map(item => <Link className="barangay-related-card" to={`/news/${item.slug}`} key={`update-${item.id || item.slug}`}><div className="barangay-related-icon"><Newspaper size={18} /></div><div><span>COMMUNITY UPDATE</span><h3>{item.title}</h3>{item.excerpt && <p>{item.excerpt}</p>}<strong>View details <ArrowRight size={14} /></strong></div></Link>)}
    </div>}
  </div></section>
}
