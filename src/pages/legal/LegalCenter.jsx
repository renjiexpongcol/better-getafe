import { Link } from 'react-router-dom'
import { ArrowRight, BookOpen, Cookie, FileText, ShieldCheck } from 'lucide-react'
import '../../components/LegalDocumentPage.css'
import './LegalCenter.css'

const policies = [
  { to: '/legal/terms', title: 'Terms of Use', detail: 'Rules and guidance for using public information and online services.', icon: BookOpen },
  { to: '/legal/privacy', title: 'Privacy Policy', detail: 'How personal information is handled across portal features.', icon: ShieldCheck },
  { to: '/legal/cookies', title: 'Cookies and cache', detail: 'Browser storage, analytics preferences, and public cache settings.', icon: Cookie },
]

export default function LegalCenter() {
  return <main className="legal-center-page"><div className="legal-center-container">
    <nav className="legal-document-breadcrumb" aria-label="Breadcrumb"><Link to="/">Home</Link><span aria-hidden="true">/</span><span aria-current="page">Legal and policies</span></nav>
    <header className="legal-center-header"><span><FileText size={22} aria-hidden="true" /></span><div><h1>Legal and policies</h1><p>Read the policies and notices that explain how Better Getafe works and how to use its online services.</p></div></header>
    <section aria-labelledby="legal-center-current"><h2 id="legal-center-current">Current portal policies</h2><div className="legal-center-list">{policies.map(({ to, title, detail, icon: Icon }) => <Link className="legal-center-row" key={to} to={to}><span className="legal-center-row-icon"><Icon size={19} aria-hidden="true" /></span><span><strong>{title}</strong><small>{detail}</small></span><ArrowRight size={18} aria-hidden="true" /></Link>)}</div></section>
    <aside className="legal-center-contact"><h2>Questions about these pages?</h2><p>For general assistance, contact the Municipality through the portal's Contact page.</p><Link to="/contact">Contact the Municipality<ArrowRight size={15} aria-hidden="true" /></Link></aside>
  </div></main>
}
