import LegalDocumentPage from '../../components/LegalDocumentPage'

export default function Page() {
  return <LegalDocumentPage
    contentKey="page-terms"
    title="Terms of Use"
    summary="Conditions for browsing municipal information and using Better Getafe's available online services."
    legalKey="legal.terms"
    showBreadcrumb={false}
    showCopyLinks={false}
    showSummary={false}
    showBackToTop={false}
  />
}
