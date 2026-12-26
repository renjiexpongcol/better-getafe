import LegalDocumentPage from '../../components/LegalDocumentPage'
import { POLICY_UPDATED, termsOfUseSections } from './legalPolicyContent'

export default function Page() {
  return <LegalDocumentPage
    contentKey="page-terms"
    title="Terms of Use"
    summary="The rules for using Better Getafe and its online services."
    legalKey="legal.terms"
    defaultSections={termsOfUseSections}
    staticUntilAdminChange
    lastUpdated={POLICY_UPDATED}
    showBreadcrumb={false}
    showCopyLinks={false}
    showSummary={false}
    showBackToTop={false}
  />
}
