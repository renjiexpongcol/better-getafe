import LegalDocumentPage from '../../components/LegalDocumentPage'
import { POLICY_UPDATED, privacyPolicySections } from './legalPolicyContent'

export default function Page() {
  return <LegalDocumentPage
    contentKey="page-privacy"
    title="Privacy Policy"
    summary="What personal information we collect, why we need it, and the rights you have."
    legalKey="legal.privacy"
    defaultSections={privacyPolicySections}
    staticUntilAdminChange
    lastUpdated={POLICY_UPDATED}
    showBreadcrumb={false}
    showCopyLinks={false}
    showSummary={false}
    showBackToTop={false}
  />
}
