const serviceGroups = [
  {
    title: 'Child Welfare',
    services: ['Day care service', 'Supplemental feeding for day care children', 'Referral services', 'Counseling'],
  },
  {
    title: 'Youth Welfare',
    services: ['Livelihood skills training and capital assistance', 'Counseling', 'Referral'],
  },
  {
    title: 'Family Welfare',
    services: ['Family counseling', 'PES Responsible Parenthood Session', 'Referral', 'Livelihood skills training and capital assistance'],
  },
  {
    title: 'Women’s Welfare',
    services: ['Counseling', 'Social enhancement session', 'Livelihood skills training and capital assistance', 'Referral'],
  },
  {
    title: 'Persons with Disabilities and Older Adults',
    services: ['Counseling', 'Identification card privileges', 'Socialization', 'Referral'],
  },
  {
    title: 'Community',
    services: ['Social preparation awareness session', 'Group interaction and mobilization', 'Referral'],
  },
  {
    title: 'Assistance in Crisis Situation (AICS)',
    description: 'For children, youth, women, adults in need, spouses, persons with disabilities, older adults, and family members.',
    services: ['Cash or in-kind assistance', 'Stress debriefing', 'Referral'],
  },
  {
    title: 'Emergency Assistance',
    services: ['Relief goods during disasters', 'Rehabilitation support such as food for work and capital assistance', 'Preparedness', 'Stress debriefing'],
  },
  {
    title: 'Court-Related Intervening Services',
    description: 'For minor children, women, and families.',
    services: ['Counseling', 'Referral'],
  },
]

export default function SocialWelfareServices() {
  return <>
    <section className="department-section" aria-labelledby="social-welfare-services-title">
      <h2 id="social-welfare-services-title">Social Welfare Services</h2>
      <div className="social-welfare-groups">
        {serviceGroups.map(({ title, description, services }) => (
          <div key={title}>
            <h3>{title}</h3>
            {description && <p className="department-prose">{description}</p>}
            <ul className="department-instructions">
              {services.map(service => <li key={service}>{service}</li>)}
            </ul>
          </div>
        ))}
      </div>
    </section>

    <section className="department-section" aria-labelledby="social-welfare-procedures-title">
      <h2 id="social-welfare-procedures-title">Steps and Procedures</h2>
      <ol className="department-instructions">
        <li>Staff interview the client.</li>
        <li>Staff gather supporting information from other sources.</li>
        <li>Staff collect the basic legal information and documents needed for the case.</li>
        <li>Staff prepare the necessary paperwork, such as social case studies, financial records, medical documents, or court orders, as applicable.</li>
        <li>Staff refer the client to the appropriate officials, offices, or individuals to obtain any required documents.</li>
        <li>The client receives the applicable services.</li>
      </ol>
    </section>
  </>
}
