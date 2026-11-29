import LegalDocumentPage from '../../components/LegalDocumentPage'

const preferenceSection = {
  id: 'analytics-preference',
  title: 'Analytics preference',
  text: 'Analytics is on by default and can be turned off using the preference controls below. The preference is stored in local browser storage. The getafe_cache cookie only stores the public-cache preference. Server reliability metrics are separate from optional analytics.',
  content: <>
    <p>Analytics is on by default and can be turned off using the preference controls below. When collection is enabled by the production server, first-party reports count public page and content views, broad viewport sizes, entry-source categories, announcement and navigation interactions, service steps, search result clicks, dataset views, explicit query requests, and CSV/XLSX download clicks. No visitor ID or analytics cookie is created.</p>
    <p>Your Analytics choice is saved with other preferences in local browser storage. The separate <code>getafe_cache</code> cookie records whether public-file caching is enabled; it does not hold analytics events. Browser-generated exports are counted as download clicks, not confirmed file saves. Server operational reliability metrics are described separately in the <a href="/legal/privacy">Privacy Policy</a>.</p>
    <button type="button" className="cookie-policy-settings" onClick={() => window.dispatchEvent(new Event('open-cookie-preferences'))}>Manage cookie preferences</button>
  </>,
}

export default function Page() {
  return <LegalDocumentPage
    contentKey="page-cookies"
    title="Cookies and cache"
    summary="How Better Getafe uses browser storage for sign-in, preferences, caching, and optional analytics."
    legalKey="legal.cookies"
    extraSections={[preferenceSection]}
    showBreadcrumb={false}
    showCopyLinks={false}
    showSummary={false}
    showBackToTop={false}
  />
}
