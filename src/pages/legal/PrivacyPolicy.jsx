import LegalDocumentPage from '../../components/LegalDocumentPage'
import { privacyPolicySections } from './legalPolicyContent'

const analyticsSection = {
  id: 'website-analytics-and-reliability',
  title: 'Website Usage and Analytics',
  text: 'Optional visitor analytics is on by default unless you turn it off using the preference controls on the Cookies & Cache Notice page. It helps the Municipality understand how public pages, services, search, and Open Data features are used. Collection also depends on the server-side setting. Visitors who opt out are not sent interaction events. Analytics uses allowlisted events and does not create a visitor ID. Operational reliability and security logs are separate. Temporary event receipts are configured to expire after 1 to 30 days (7 days by default); daily rollups are configurable from 1 to 36 months (13 months by default). The active production settings and backups should be confirmed by the Municipality.',
  content: <>
    <p>Optional visitor analytics is on by default unless you turn it off using the preference controls on the <a href="/legal/cookies">Cookies &amp; Cache page</a>. Collection also depends on the server-side setting. Visitors who opt out are not sent eligible interaction events.</p>
    <p>First-party reports use an allowlisted event format for public content views, announcement and navigation interactions, service journey steps, search result engagement, and Open Data actions. The browser event schema excludes raw search terms, full URLs, query strings, raw referrers, IP addresses, user IDs, form contents, and dataset contents. Search queries sent to optional AI Smart Search and operational/security logs are separate processing.</p>
    <p>Server reliability records are separate from optional visitor analytics. They support service monitoring and may include operational request metadata. They are not controlled by the browser analytics preference.</p>
    <p>Temporary event receipts expire according to the <code>WEBSITE_ANALYTICS_RECEIPT_DAYS</code> setting, configurable from 1 to 30 days (7 days by default). Daily rollups are removed according to <code>WEBSITE_ANALYTICS_ROLLUP_MONTHS</code>, configurable from 1 to 36 months (13 months by default). The live production values, cleanup execution, and provider backups are not displayed here and must be confirmed by the Municipality.</p>
    <p>Your analytics preference is saved in this browser's local storage with other preferences. The separate <code>getafe_cache</code> cookie records the public-cache setting. To manage preferences, visit <a href="/legal/cookies">Cookies &amp; Cache</a>.</p>
  </>,
}

const fullPrivacySections = privacyPolicySections.map(section => section.title === analyticsSection.title ? { ...section, ...analyticsSection } : section)

export default function Page() {
  return <LegalDocumentPage
    contentKey="page-privacy"
    title="Privacy Policy"
    summary="How the Municipality handles information when you browse Better Getafe or use its digital services."
    legalKey="legal.privacy"
    defaultSections={fullPrivacySections}
    staticUntilAdminChange
    documentStatus="Draft for municipal legal and Data Protection Officer review. Operational contact, retention schedule, provider safeguards, and approval details must be confirmed before adoption."
    showBreadcrumb={false}
    showCopyLinks={false}
    showSummary={false}
    showBackToTop={false}
  />
}
