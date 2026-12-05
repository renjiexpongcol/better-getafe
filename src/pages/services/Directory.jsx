import { useDataRevision } from '../../hooks/usePublicResource'
import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Building2, FileCheck2, Info } from 'lucide-react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { SearchInput } from '../../components/ui/Primitives'
import { publicApi } from '../../services/apiClient'
import { matchesDirectory } from '../../services/directorySearch'
import { PUBLIC_SERVICE_CATEGORIES, PUBLIC_SERVICE_REGISTRY } from '../../data/publicServiceRegistry.js'

const normalizedName = value => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase()
const publicServiceNames = new Set(PUBLIC_SERVICE_REGISTRY.map(item => normalizedName(item.name)))

export default function Directory() {
  const dataRevision = useDataRevision()
  const [params, setParams] = useSearchParams()
  const query = params.get('search') || params.get('department')?.replace(/-/g, ' ') || ''
  const serviceFilter = params.get('service') || ''
  const categoryFilter = params.get('category') || ''
  const [offices, setOffices] = useState([])
  const [catalog, setCatalog] = useState([])
  const [unavailable, setUnavailable] = useState(false)
  const [attempt, setAttempt] = useState(0)

  // Dynamic service and office records enrich the static catalog. A failure
  // never blocks discovery or replaces permanent service entries.
  useEffect(() => {
    let active = true
    Promise.allSettled([
      publicApi('/departments', { force: attempt > 0 || dataRevision > 0, persist: false }),
      publicApi('/services', { force: attempt > 0 || dataRevision > 0, persist: false }),
    ]).then(([officeResult, serviceResult]) => {
      if (!active) return
      setOffices(officeResult.status === 'fulfilled' ? officeResult.value.items || [] : [])
      setCatalog(serviceResult.status === 'fulfilled' ? serviceResult.value.items || [] : [])
      setUnavailable(officeResult.status === 'rejected' || serviceResult.status === 'rejected')
    })
    return () => { active = false }
  }, [attempt, dataRevision])

  const service = PUBLIC_SERVICE_REGISTRY.find(item => item.id === serviceFilter)
  const coreServices = useMemo(() => PUBLIC_SERVICE_REGISTRY.filter(item =>
    (!categoryFilter || item.categoryId === categoryFilter) &&
    (!serviceFilter || item.id === serviceFilter) &&
    matchesDirectory(`${item.name} ${item.description} ${item.categoryLabel}`, query),
  ), [categoryFilter, serviceFilter, query])
  const services = useMemo(() => catalog.map(item => ({
    ...item,
    href: `/services/e-services/${encodeURIComponent(item.slug)}`,
    description: item.short_description || item.department_name || 'Municipal service information.',
  })).filter(item => !publicServiceNames.has(normalizedName(item.name)) && matchesDirectory(`${item.name} ${item.description} ${item.department_name || ''}`, query)), [catalog, query])
  const results = offices.filter(office => matchesDirectory(`${office.name} ${office.shortDescription || ''} ${office.slug}`, query))
  const heading = service?.name || PUBLIC_SERVICE_CATEGORIES.find(item => item.id === categoryFilter)?.label || 'Services & offices'

  if (service?.id === 'education-scholarships') return <Navigate replace to={service.href} />

  return <main className="service-directory-page"><div className="page-header"><div className="container page-header-inner"><div><h1 className="page-title">{heading}</h1><p className="page-subtitle">Find municipal service information and the responsible office.</p></div></div></div>
    <section className="service-directory-content section"><div className="container">
      <div className="service-directory-toolbar"><div className="service-directory-search"><span>Search services and offices</span><SearchInput label="Search services and offices" className="service-directory-search-bar" value={query} onChange={event => setParams(event.target.value ? { search: event.target.value } : {})} placeholder="e.g. business permit or health" /></div></div>
      {unavailable && <p className="service-directory-status" role="status">Some live office or online-service details could not be loaded. The public service directory remains available.</p>}
      {service ? service.id === 'emergency-hotlines'
        ? <article className="service-directory-detail"><FileCheck2 size={26} aria-hidden="true" /><p className="eyebrow">{service.categoryLabel}</p><h2>{service.name}</h2><p>Find published emergency agencies and contact details for public safety and emergency assistance in Getafe.</p><div className="published-page-actions"><Link className="ui-button ui-button--primary" to="/emergency-hotlines">View emergency hotlines <ArrowRight size={16} aria-hidden="true" /></Link><Link className="ui-button ui-button--outline" to="/services/directory">Browse all services</Link></div></article>
        : <article className="service-directory-detail service-directory-detail-card">
          <div className="service-directory-detail-heading">
            <span className="service-directory-detail-icon"><FileCheck2 size={24} aria-hidden="true" /></span>
            <div><p className="eyebrow">{service.categoryLabel}</p><h2>{service.name}</h2></div>
          </div>
          <p className="service-directory-detail-description">{service.description}</p>
          <div className="service-directory-detail-note"><Info size={18} aria-hidden="true" /><p><strong>Information guide</strong><span>Detailed requirements, fees, and processing information are not published here. Contact the responsible municipal office to confirm current details.</span></p></div>
          <div className="published-page-actions">
            <Link className="ui-button ui-button--primary" to="/services/directory">Browse all services <ArrowRight size={16} aria-hidden="true" /></Link>
            <Link className="ui-button ui-button--outline" to="/contact">Contact the municipality</Link>
          </div>
        </article>
        : <>
          {!categoryFilter && <section className="service-directory-core" aria-label="Municipal service categories">{PUBLIC_SERVICE_CATEGORIES.map(category => {
            const categoryServices = coreServices.filter(item => item.categoryId === category.id)
            if (!categoryServices.length) return null
            return <section key={category.id} aria-labelledby={`service-category-${category.id}`}><h2 id={`service-category-${category.id}`}>{category.label}</h2><div className="service-directory-grid">{categoryServices.map(item => <article className="service-directory-card" key={item.id}><FileCheck2 size={22} aria-hidden="true" /><h3>{item.name}</h3><p>{item.description}</p><p className="service-directory-availability">{item.availabilityLabel}</p><Link to={item.href} className="service-directory-link">View service information <ArrowRight size={16} aria-hidden="true" /></Link></article>)}</div></section>
          })}</section>}
          {services.length > 0 && <section aria-labelledby="directory-live-services"><h2 id="directory-live-services">Online service listings</h2><div className="service-directory-grid">{services.map(item => <article className="service-directory-card" key={item.id}><FileCheck2 size={22} aria-hidden="true" /><h3>{item.name}</h3><p>{item.description}</p><p className="service-directory-availability">{item.online_available === true ? 'Online application is configured' : 'Online application is not configured; contact the office.'}</p><Link to={item.href} className="service-directory-link">View service information <ArrowRight size={16} aria-hidden="true" /></Link></article>)}</div></section>}
          {results.length > 0 && <section className="service-directory-offices" aria-labelledby="directory-offices"><h2 id="directory-offices">Offices</h2><div className="service-directory-grid service-directory-office-grid">{results.map(office => <article className="service-directory-card service-directory-office-card" key={office.id}><Building2 size={22} aria-hidden="true" /><h3>{office.name}</h3><p>{office.shortDescription}</p><Link to={`/departments/${encodeURIComponent(office.slug)}`} className="service-directory-link">View office information <ArrowRight size={16} aria-hidden="true" /></Link></article>)}</div></section>}
          {!coreServices.length && !services.length && !results.length && <div className="service-directory-empty" role="status"><h2>No results for “{query}”</h2><p>Try a service name, office name, or abbreviation such as RHU or BPLO.</p><button type="button" onClick={() => setParams({})}>Browse all</button> <Link to="/contact">Contact the municipality</Link></div>}
        </>}
      {!service && <div className="service-directory-footer-link"><Link to="/services">View online service listings <ArrowRight size={16} aria-hidden="true" /></Link></div>}
    </div></section>
  </main>
}
