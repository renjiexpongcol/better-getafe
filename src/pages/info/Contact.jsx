import { useEffect, useState } from 'react'
import { ArrowRight, Building2, Check, CircleHelp, Clock, Copy, ExternalLink, FileText, Mail, MapPin, MessageSquare, Phone, Siren } from 'lucide-react'
import { Link } from 'react-router-dom'
import { usePublicConfig } from '../../context/PublicConfig'
import { OFFICE_ADDRESS, SUPPORT_EMAIL, SUPPORT_TICKET_URL, phoneNumbers } from '../../services/contactDetails'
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
  const missing = [!phones.length && 'phone number', !hours && 'office hours'].filter(Boolean)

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
            <p>Call for help now. Do not use a ticket or email for emergencies.</p>
          </div>
          <div className="contact-page-emergency-actions">
            <a href="tel:911"><Phone size={18} aria-hidden="true" /> Call 911</a>
            <Link to="/emergency-hotlines">All hotlines</Link>
          </div>
        </section>

        <div className="contact-page-main">
          <section className="contact-page-card" id="contact-message" aria-labelledby="contact-ticket-title">
            <h2 id="contact-ticket-title"><MessageSquare size={22} aria-hidden="true" /> Send a question or concern</h2>
            <p>Use the support ticket form. Your ticket gets a reference that you can use to follow up.</p>
            <h3>What to include</h3>
            <ul>
              <li>What you need or what happened</li>
              <li>The office, service or barangay involved</li>
              <li>Your reference number, if you already have a request</li>
            </ul>
            <p className="contact-page-caution">Do not send passwords, verification codes or bank details.</p>
            <a className="contact-page-ticket" href={SUPPORT_TICKET_URL} target="_blank" rel="noopener noreferrer">
              Open the ticket form <ExternalLink size={18} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span>
            </a>
            <p className="contact-page-note">The form opens in a new tab. If it does not load, email us instead.</p>
          </section>

          <section className="contact-page-card" aria-labelledby="contact-details-title">
            <h2 id="contact-details-title">Contact details</h2>
            <dl>
              <div>
                <dt><Mail size={20} aria-hidden="true" /> Email</dt>
                {emails.map(email => <dd key={email}><EmailAddress email={email} /></dd>)}
              </div>
              {phones.length > 0 && <div>
                <dt><Phone size={20} aria-hidden="true" /> Phone</dt>
                {phones.map(phone => <dd key={phone.label}>{phone.href ? <a href={phone.href}>{phone.label}</a> : phone.label}</dd>)}
              </div>}
              <div>
                <dt><MapPin size={20} aria-hidden="true" /> Address</dt>
                <dd>{address}</dd>
                <dd><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`} target="_blank" rel="noopener noreferrer">Open in Google Maps <ExternalLink size={15} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a></dd>
              </div>
              {hours && <div>
                <dt><Clock size={20} aria-hidden="true" /> Office hours</dt>
                <dd className="contact-page-hours">{hours}</dd>
              </div>}
            </dl>
            {settings.ready && missing.length > 0 && <p className="contact-page-note">{settings.unavailable
              ? 'Some contact details could not be loaded. Reload the page to try again.'
              : `The ${missing.join(' and ')} ${missing.length > 1 || !hours ? 'have' : 'has'} not been posted yet. Please ask before you visit.`}</p>}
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
