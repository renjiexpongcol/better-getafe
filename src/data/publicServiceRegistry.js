// Permanent public discovery catalog. This is intentionally independent of
// online transaction records and admin enablement flags. Descriptions are
// discovery guidance only; do not infer fees, eligibility, or requirements.
const informationOnly = 'Information guide; confirm current details with the responsible office.'
const service = (id, name, description, icon) => ({
  id, name, description, icon, availability: 'information-only', availabilityLabel: informationOnly,
  href: id === 'emergency-hotlines' ? '/emergency-hotlines' : `/services/directory?service=${encodeURIComponent(id)}`,
})

export const PUBLIC_SERVICE_CATEGORIES = Object.freeze([
  {
    id: 'residents', label: 'Resident services', items: [
      service('certificates-ids', 'Certificates & IDs', 'Civil registry and identification service information.', 'FileCheck2'),
      service('social-welfare', 'Social welfare', 'Assistance and community program information.', 'HeartHandshake'),
      service('health-services', 'Health services', 'Healthcare and medical assistance information.', 'HeartHandshake'),
      service('education-scholarships', 'Education & scholarships', 'Educational assistance and program information.', 'BookOpen'),
      service('barangay-services', 'Barangay services', 'Community-level services and barangay directory.', 'Map'),
    ],
  },
  {
    id: 'business', label: 'Business & payments', items: [
      service('business-trade', 'Business & trade', 'Business registration and permit information.', 'WalletCards'),
      service('taxes-payments', 'Taxes & payments', 'Municipal tax, fee, and payment information.', 'WalletCards'),
      service('real-property', 'Real property services', 'Property assessment and taxation information.', 'Building2'),
      service('permits-licensing', 'Permits & licensing', 'Application and regulatory service information.', 'ClipboardCheck'),
      service('building-construction', 'Building & construction', 'Building and occupancy permit information.', 'Building2'),
    ],
  },
  {
    id: 'community', label: 'Community & public safety', items: [
      service('emergency-hotlines', 'Emergency hotlines', 'Published emergency contact information.', 'Siren'),
      service('disaster-preparedness', 'Disaster preparedness', 'Safety information and public advisories.', 'CloudSun'),
      service('environment-sanitation', 'Environment & sanitation', 'Environmental and sanitation service information.', 'Map'),
      service('agriculture-fisheries', 'Agriculture & fisheries', 'Support information for farmers and fisherfolk.', 'Landmark'),
      service('barangay-assistance', 'Barangay assistance', 'Barangay directory and community assistance information.', 'Map'),
    ],
  },
  {
    id: 'online', label: 'Online services & assistance', items: [
      service('forms-downloads', 'Forms & downloads', 'Published municipal forms and application documents.', 'FileCheck2'),
      service('appointments', 'Appointments', 'Appointment service information and access guidance.', 'CalendarDays'),
      service('application-tracking', 'Application tracking', 'Information about checking submitted application status.', 'ClipboardCheck'),
      service('feedback-complaints', 'Feedback & complaints', 'Ways to contact the municipality and submit feedback.', 'Mail'),
      service('citizens-charter', "Citizen's Charter", 'Published service procedures and standards.', 'BookOpen'),
    ],
  },
])

export const PUBLIC_SERVICE_REGISTRY = Object.freeze(PUBLIC_SERVICE_CATEGORIES.flatMap(category => category.items.map(item => Object.freeze({ ...item, categoryId: category.id, categoryLabel: category.label }))))
export const PUBLIC_SERVICE_DIRECTORY_HREF = '/services/directory'
export const getPublicService = id => PUBLIC_SERVICE_REGISTRY.find(item => item.id === id) || null
