import { ArrowRight, Building2, CalendarDays, FileText, HelpCircle, MessageSquare, ShieldCheck } from 'lucide-react'
import { usePublishedContent } from '../hooks/usePublicResource'
import { Link } from 'react-router-dom'
import { navigationDestinationId } from '../services/websiteAnalytics.js'

const icons = { Building2, CalendarDays, FileText, HelpCircle, MessageSquare, ShieldCheck }
const fallbackActions = [
  { title: 'Browse services', description: 'Find municipal services and information.', url: '/services/directory', icon: 'Building2' },
  { title: 'News & updates', description: 'Read the latest municipal announcements.', url: '/news', icon: 'FileText' },
  { title: 'Events & meetings', description: 'See upcoming community events.', url: '/events', icon: 'CalendarDays' },
  { title: 'Barangays', description: 'Find information about Getafe barangays.', url: '/barangays', icon: 'Building2' },
  { title: 'Contact the municipality', description: 'Send a question or report a concern.', url: '/contact', icon: 'MessageSquare' },
  { title: 'Emergency hotlines', description: 'Find important emergency contacts.', url: '/emergency-hotlines', icon: 'ShieldCheck' },
]

export default function CitizenActions({ className = '' }) {
  const { content } = usePublishedContent('actions')
  const configuredItems = Array.isArray(content?.items) ? content.items.filter(item => item?.title && item?.url) : []
  const items = configuredItems.length ? configuredItems : fallbackActions
  const actions = items.map(item => [item.title, item.description, item.url, icons[item.icon] || FileText])
  return <div className={`home-action-grid ${className}`}>{actions.map(([title, description, url, Icon]) => <Link to={url} data-analytics-placement="home.actions" data-analytics-destination={navigationDestinationId(url)} key={title}><span><Icon size={18} aria-hidden="true" /></span><div><strong>{title}</strong><small>{description}</small></div><ArrowRight size={15} aria-hidden="true" /></Link>)}</div>
}
