import { Clock, ExternalLink, Landmark, Mail, MapPin, MessageSquare, Phone } from 'lucide-react'
import { usePublicConfig } from '../../context/PublicConfig'

const SUPPORT_TICKET_URL = 'https://better-getafe.raiseaticket.com/support/#/newticket'
const SUPPORT_EMAIL = 'support@better-getafe.raiseaticket.com'

export default function Contact() {
  const settings = usePublicConfig() || {}
  const contactEmails = [...new Set([SUPPORT_EMAIL, settings['contact.email'], settings['general.supportEmail']].filter(Boolean))]
  const contactPhone = settings['contact.phone'] || ''
  const contactCards = [
    { icon: MapPin, title: 'Visit us', lines: [settings['contact.address']] },
    { icon: Mail, title: 'Support e-mail', lines: contactEmails },
    { icon: Phone, title: 'Call us', lines: [contactPhone] },
    { icon: Clock, title: 'Office hours', lines: [settings['contact.hours']] },
  ].map(card => ({ ...card, lines: card.lines.filter(Boolean) }))

  return (
    <main id="contact">
      <div className="page-header">
        <div className="container page-header-inner">
          <div>
            <h1 className="page-title">Contact Us</h1>
            <p className="page-subtitle">Reach the municipal offices of Getafe, Bohol.</p>
          </div>
        </div>
      </div>

      <div className="content-page container">
        <div className="contact-cards">
          {contactCards.map(({ icon: Icon, title, lines }) => (
            <div className="contact-card" key={title}>
              <span className="contact-card-icon"><Icon size={20} aria-hidden="true" /></span>
              <h3>{title}</h3>
              {!lines.length && <p>Not published</p>}
              {lines.map(line => (
                title === 'Support e-mail'
                  ? <a key={line} href={`mailto:${line}`}>{line}</a>
                  : line === contactPhone
                    ? <a key={line} href={`tel:${line.replace(/[^0-9+]/g, '')}`}>{line}</a>
                    : <p key={line}>{line}</p>
              ))}
            </div>
          ))}
        </div>

        <div className="contact-main">
          <section className="contact-form-card" id="contact-message" aria-labelledby="contact-ticket-title">
            <div className="contact-form-heading">
              <div>
                <p className="contact-section-kicker">Support requests</p>
                <h2 id="contact-ticket-title"><MessageSquare size={18} aria-hidden="true" /> Create a support ticket</h2>
              </div>
              <span className="contact-form-badge">Ticket tracking included</span>
            </div>
            <p className="contact-form-intro">Send your question or concern through the municipal support portal. You can follow up using your ticket reference.</p>
            <a className="contact-submit contact-ticket-link" href={SUPPORT_TICKET_URL} target="_blank" rel="noopener noreferrer">
              Open support ticket form <ExternalLink size={16} aria-hidden="true" />
            </a>
            <p className="contact-ticket-note">The support form opens in a new tab.</p>
          </section>

          <aside className="contact-aside">
            <div className="contact-aside-card">
              <span className="contact-aside-icon"><Landmark size={20} aria-hidden="true" /></span>
              <h3>Municipal Hall</h3>
              <p>{settings['contact.address'] || 'Address not published'}</p>
            </div>
            <div className="contact-aside-card">
              <span className="contact-aside-icon"><Clock size={20} aria-hidden="true" /></span>
              <h3>Office hours</h3>
              <p>{settings['contact.hours'] || 'Office hours not published'}</p>
            </div>
            <p className="contact-aside-note">
              For emergencies, please call <strong>911</strong> or visit the{' '}
              <a href="/services/hotlines">Emergency Hotlines</a> page.
            </p>
          </aside>
        </div>
      </div>
    </main>
  )
}
