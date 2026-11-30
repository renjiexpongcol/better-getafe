import LegalDocumentPage from '../../components/LegalDocumentPage'
import { termsOfUseSections } from './legalPolicyContent'

export default function Page() {
  return <LegalDocumentPage
    contentKey="page-terms"
    title="Terms of Use"
    summary="Conditions for browsing municipal information and using Better Getafe's available online services."
    legalKey="legal.terms"
    defaultSections={termsOfUseSections}
    staticUntilAdminChange
    documentStatus="Draft for municipal legal review. Effective date, version number, and formal approval must be supplied by the Municipality before adoption."
    showBreadcrumb={false}
    showCopyLinks={false}
    showSummary={false}
    showBackToTop={false}
  />
}
