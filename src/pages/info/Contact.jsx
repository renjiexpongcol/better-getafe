import { useEffect, useState } from 'react'
import { ArrowRight, Building2, Check, CircleHelp, Clock, Copy, ExternalLink, FileText, Mail, MapPin, Phone, Siren } from 'lucide-react'
import { Link } from 'react-router-dom'
import { usePublicConfig } from '../../context/PublicConfig'
import ContactForm from '../../components/ContactForm'
import { OFFICE_ADDRESS, SUPPORT_EMAIL, phoneNumbers } from '../../services/contactDetails'
import './Contact.css'

const HELPFUL_PAGES = [
  { to: '/departments', icon: Building2, title: 'Departments and offices', text: 'See which office handles your concern.' },
  { to: '/services', icon: FileText, title: 'Municipal services', text: 'Find permits, certificates and online requests.' },
  { to: '/help', icon: CircleHelp, title: 'Frequently asked questions', text: 'Read quick answers about services and this website.' },
]

function EmailAddress({ email }) {
  const [result, setResult] = useState('')
  useEffect(() => {
    if (!result) return undefined
    const timer = setTimeout(() => setResult(''), 4000)
    return () => clearTimeout(timer)
  }, [result])
  const copy = async () => {
    try { await navigator.clipboard.writeText(email); setResult('copied') }
    catch { setResult('failed') }
  }
  return <div className="contact-page-email">
    <a href={`mailto:${email}`}>{email}</a>
    <button type="button" onClick={copy} aria-label={`Copy ${email}`}>
      {result === 'copied' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />} {result === 'copied' ? 'Copied' : 'Copy'}
    </button>
    <span role="status">{result === 'copied' ? <span className="sr-only">Email address copied.</span> : result === 'failed' ? 'Could not copy. Select the address and copy it.' : ''}</span>
  </div>
}

export default function Contact() {
  const settings = usePublicConfig() || {}
  const address = String(settings['contact.address'] || '').trim() || OFFICE_ADDRESS
  const hours = String(settings['contact.hours'] || '').trim()
  const phones = phoneNumbers(settings['contact.phone'])
  const emails = [...new Map([settings['contact.email'], settings['general.supportEmail'] || SUPPORT_EMAIL].map(value => String(value || '').trim()).filter(Boolean).map(value => [value.toLowerCase(), value])).values()]
  const missingText = !settings.ready ? '' : settings.unavailable ? 'Could not be loaded' : 'Not posted yet'

  return (
    <main id="contact">
      <div className="page-header">
        <div className="container page-header-inner">
          <div>
            <h1 className="page-title">Contact Us</h1>
            <p className="page-subtitle">Ask a question, report a concern or visit the municipal offices.</p>
          </div>
        </div>
      </div>

      <div className="content-page container contact-page">
        <section className="contact-page-emergency" aria-labelledby="contact-emergency-title">
          <Siren size={24} aria-hidden="true" />
          <div>
            <h2 id="contact-emergency-title">Is this an emergency?</h2>
            <p>Call for help now. Do not use this form or email for emergencies.</p>
          </div>
          <div className="contact-page-emergency-actions">
            <a href="tel:911"><Phone size={18} aria-hidden="true" /> Call 911</a>
            <Link to="/emergency-hotlines">All hotlines</Link>
          </div>
        </section>

        <div className="contact-page-main">
          <section className="contact-panel" aria-labelledby="contact-details-title">
            <h2 id="contact-details-title">Get in touch with us</h2>
            <ul className="contact-tiles">
              <li>
                <Phone size={34} aria-hidden="true" />
                <h3>Phone number</h3>
                {phones.length ? phones.map(phone => <p key={phone.label}>{phone.href ? <a href={phone.href}>{phone.label}</a> : phone.label}</p>) : <p className="contact-missing">{missingText}</p>}
              </li>
              <li>
                <Mail size={34} aria-hidden="true" />
                <h3>Email</h3>
                {emails.map(email => <EmailAddress key={email} email={email} />)}
              </li>
              <li>
                <MapPin size={34} aria-hidden="true" />
                <h3>Location</h3>
                <p>{address}</p>
                <p><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`} target="_blank" rel="noopener noreferrer">Open in Google Maps <ExternalLink size={15} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a></p>
              </li>
              <li>
                <Clock size={34} aria-hidden="true" />
                <h3>Office hours</h3>
                <p className={hours ? 'contact-page-hours' : 'contact-missing'}>{hours || missingText}</p>
              </li>
            </ul>
          </section>

          <section className="contact-panel contact-panel-form" id="contact-message" aria-labelledby="contact-form-title">
            <h2 id="contact-form-title">Contact us</h2>
            <ContactForm />
          </section>
        </div>

        <section aria-labelledby="contact-help-title">
          <h2 className="contact-page-help-title" id="contact-help-title">You may find it faster here</h2>
          <ul className="contact-page-links">
            {HELPFUL_PAGES.map(({ to, icon: Icon, title, text }) => <li key={to}>
              <Link to={to}><Icon size={22} aria-hidden="true" /><span><strong>{title}</strong>{text}</span><ArrowRight size={18} aria-hidden="true" /></Link>
            </li>)}
          </ul>
        </section>
      </div>
    </main>
  )
}
