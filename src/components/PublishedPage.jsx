import { Link } from 'react-router-dom'
import { usePublicConfig } from '../context/PublicConfig'
import { usePublishedContent } from '../hooks/usePublicResource'
import { EmptyState, ErrorState, LoadingState } from './ui/Primitives'
import ServicePageLayout from './ServicePageLayout'

const SERVICE_PAGE_LINKS = {
  'page-certificates': [
    { label: 'Civil Registry Office', to: '/departments/civil-registry' },
    { label: 'Service directory', to: '/services/directory' },
  ],
  'page-health': [
    { label: 'Municipal Health Office', to: '/departments/health' },
    { label: 'Service directory', to: '/services/directory' },
  ],
  'page-education': [
    { label: 'Social Welfare Office', to: '/departments/social-welfare' },
    { label: 'Service directory', to: '/services/directory' },
  ],
  'page-barangay-clearance': [
    { label: 'Barangay directory', to: '/barangays' },
    { label: 'Municipal services', to: '/services' },
  ],
}

export default function PublishedPage({ contentKey, title, legalKey, children, fallback }) {
  const resource = usePublishedContent(contentKey)
  const settings = usePublicConfig()
  const content = resource.content
  const legal = legalKey && settings[legalKey]
  const serviceLinks = SERVICE_PAGE_LINKS[contentKey] || []
  if (!resource.loading && !resource.error && content?.service) {
    const { services, steps, office, contact } = content.service
    return (
      <ServicePageLayout
        {...content.service}
        services={services || []}
        steps={steps || []}
        office={office || {}}
        contact={contact || {}}
      >
        {children}
      </ServicePageLayout>
    )
  }
  return (
    <main className="published-page">
      <div className="page-header">
        <div className="container page-header-inner">
          <div>
            <h1 className="page-title">{content?.title || title}</h1>
            {content?.subtitle && <p className="page-subtitle">{content.subtitle}</p>}
          </div>
        </div>
      </div>
      <div className={`content-page container${!resource.loading && !resource.error && !content && !legal && !children && !fallback ? ' content-page--empty' : ''}`}>
        {children}
        {resource.loading ? <LoadingState label="Loading published information…" />
          : resource.error ? <ErrorState message={resource.error} onRetry={resource.reload} />
            : content ? <article>
              {content.body && <div className="published-content" dangerouslySetInnerHTML={{ __html: content.body }} />}
              {(content.sections || []).map((section, index) => (
                <section className="legal-section" key={section.id || index}>
                  <h2>{section.title}</h2>
                  <div className="published-content" dangerouslySetInnerHTML={{ __html: section.body || '' }} />
                </section>
              ))}
            </article>
              : legal ? <article>{String(legal).split(/\r?\n/).filter(Boolean).map((paragraph, index) => <p key={index}>{paragraph}</p>)}</article>
                : fallback ?? <EmptyState
                  title={serviceLinks.length ? 'Find current services' : 'Information is not available yet'}
                  description={serviceLinks.length
                    ? 'This page’s detailed guidance has not been published. Use these current municipal directories to find available services and the responsible office.'
                    : 'This information has not been published on the portal yet. Contact the municipality for assistance.'}
                  action={(
                    <div className="published-page-actions">
                      {serviceLinks.map(link => <Link className="ui-button ui-button--outline" to={link.to} key={link.to}>{link.label}</Link>)}
                      <Link className="ui-button ui-button--outline" to="/contact">Contact the municipality</Link>
                    </div>
                  )}
                />}
      </div>
    </main>
  )
}
