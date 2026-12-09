import { ArrowLeft, ArrowUpRight, CalendarDays, GraduationCap } from 'lucide-react'
import { Link } from 'react-router-dom'
import './TertiaryEducationSubsidy.css'

const posters = [
  {
    title: 'Call for applications',
    image: 'tes-call-for-applications.jpg',
    alt: 'TES call for applications for the first semester of academic year 2026–2027, with the Region VII uploading schedule shown as August 10–13, 2026.',
  },
  {
    title: 'Who can apply?',
    image: 'tes-who-can-apply.jpg',
    alt: 'TES applicant qualifications, including Filipino citizenship, enrollment in a CHED recognized program and other eligibility conditions.',
  },
  {
    title: 'Who is prioritized?',
    image: 'tes-prioritization.jpg',
    alt: 'TES priority groups and ranking based on household per capita income.',
  },
  {
    title: 'How to apply',
    image: 'tes-how-to-apply.jpg',
    alt: 'Four TES application steps: apply through the school focal person, portal submission, documents, and results.',
  },
  {
    title: 'Assistance amounts',
    image: 'tes-assistance-amounts.jpg',
    alt: 'TES assistance amounts by institution type and additional benefits for qualified recipients.',
  },
]

const eligibility = [
  'Be a Filipino citizen.',
  'Be enrolled in a CHED recognized program at a public or private higher education institution with a CHED and UniFAST memorandum of agreement.',
  'Be pursuing a first undergraduate degree and remain within the program’s maximum residency period.',
  'Not receive another national government scholarship or financial assistance program, such as TDP, a DOST scholarship, or CHED Merit Scholarship.',
]

const applicationSteps = [
  ['Talk to your school’s TES Focal Person', 'Applications are accepted and processed through your CHED recognized higher education institution.'],
  ['School submits your application', 'The school’s TES Focal Person submits applicants through the UniFAST Online System.'],
  ['Provide required documents', 'If qualified, submit the requested documents, such as a Certificate of Enrollment and, when applicable, a PWD ID.'],
  ['Check with your school for results', 'CHED Regional Office notifies the institution. Ask your school’s TES Focal Person for updates.'],
]

function PosterGallery() {
  return (
    <section className="tes-posters" aria-labelledby="tes-posters-title">
      <div className="tes-section-heading">
        <p className="tes-kicker">Official announcement</p>
        <h2 id="tes-posters-title">View the original TES posters</h2>
        <p>Open a poster to read the full announcement at its original size.</p>
      </div>
      <div className="tes-poster-grid">
        {posters.map((poster) => (
          <a className="tes-poster" href={`/assets/cdg-getafe/tes/${poster.image}`} target="_blank" rel="noreferrer" key={poster.image}>
            <img src={`/assets/cdg-getafe/tes/${poster.image}`} alt={poster.alt} loading="lazy" />
            <span>{poster.title}<ArrowUpRight size={16} aria-hidden="true" /></span>
          </a>
        ))}
      </div>
    </section>
  )
}

export default function TertiaryEducationSubsidy() {
  return (
    <main className="tes-page">
      <header className="tes-hero">
        <div className="tes-container">
          <Link className="tes-back-link" to="/services/education"><ArrowLeft size={17} aria-hidden="true" /> Education &amp; Scholarships</Link>
          <div className="tes-hero-content">
            <div className="tes-program-mark"><GraduationCap size={27} aria-hidden="true" /><span>CHED · UniFAST</span></div>
            <p className="tes-kicker">First semester · Academic year 2026–2027</p>
            <h1>Tertiary Education Subsidy</h1>
            <p className="tes-intro">A grant-in-aid for eligible students enrolled in state universities and colleges, local universities and colleges, and CHED recognized private higher education institutions and programs.</p>
            <a className="tes-hero-link" href="#eligibility">Check eligibility <span aria-hidden="true">↓</span></a>
          </div>
          <div className="tes-date-note"><CalendarDays size={21} aria-hidden="true" /><p><strong>Schedule in the announcement</strong><br />Region VII school uploads: August 10–13, 2026. Contact your school’s TES Focal Person to ask about current application availability.</p></div>
        </div>
      </header>

      <div className="tes-container tes-main">
        <section className="tes-section tes-eligibility" id="eligibility" aria-labelledby="tes-eligibility-title">
          <div className="tes-section-heading">
            <p className="tes-kicker">Start here</p>
            <h2 id="tes-eligibility-title">Who can apply?</h2>
          </div>
          <ul className="tes-eligibility-list">
            {eligibility.map((item, index) => <li key={item}><span aria-hidden="true">{String(index + 1).padStart(2, '0')}</span><p>{item}</p></li>)}
          </ul>
          <p className="tes-aside-note">Receiving one-time emergency financial assistance, such as DSWD AICS or CHED SMART, does not by itself disqualify you from applying for TES.</p>
        </section>

        <section className="tes-section tes-priority" aria-labelledby="tes-priority-title">
          <div className="tes-section-heading">
            <p className="tes-kicker">When funds are limited</p>
            <h2 id="tes-priority-title">How applicants are prioritized</h2>
            <p>Priority is based on the latest official DSWD Listahanan household list. If unavailable, the 4Ps database is used.</p>
          </div>
          <div className="tes-priority-columns">
            <article><span className="tes-priority-label">First priority</span><h3>Low-income households</h3><p>Students in households listed by DSWD, including eligible children or dependents of solo parents, members of ICCs/IPs, and persons with disabilities. Ranking uses household per capita income.</p></article>
            <article><span className="tes-priority-label">Next in ranking</span><h3>Other qualified applicants</h3><p>Applicants outside the first priority group are ranked from lowest household per capita income. This includes dependents of solo parents, ICCs/IPs, and other students who meet TES requirements.</p></article>
          </div>
          <p className="tes-aside-note">Applying does not guarantee selection. All applications are subject to eligibility verification, ranking, and available funds.</p>
        </section>

        <section className="tes-section tes-amounts" aria-labelledby="tes-amounts-title">
          <div className="tes-section-heading">
            <p className="tes-kicker">For qualified recipients</p>
            <h2 id="tes-amounts-title">How much assistance is available?</h2>
          </div>
          <div className="tes-rate-grid">
            <article><span>Private higher education institutions</span><strong>₱27,000</strong><small>per academic year</small><p>₱13,500 per semester</p></article>
            <article><span>Public HEIs (SUCs / LUCs)</span><strong>₱20,000</strong><small>per academic year</small><p>₱10,000 per semester</p></article>
            <article className="tes-rate-wide"><span>Second priority · dependents of solo parents or ICCs/IPs</span><strong>₱10,000</strong><small>per academic year, regardless of public or private HEI</small><p>₱5,000 per semester</p></article>
          </div>
          <div className="tes-additional-benefits">
            <h3>Additional benefits for qualified recipients</h3>
            <ul>
              <li><strong>Persons with disabilities:</strong> additional ₱10,000 per academic year (₱5,000 per semester).</li>
              <li><strong>Board or licensure examination:</strong> one-time reimbursement of up to ₱8,000.</li>
              <li><strong>Students at risk of dropping out:</strong> one-time additional subsidy of ₱10,000, subject to HEI evaluation.</li>
            </ul>
          </div>
        </section>

        <section className="tes-section tes-application" aria-labelledby="tes-application-title">
          <div className="tes-section-heading">
            <p className="tes-kicker">Application process</p>
            <h2 id="tes-application-title">Apply through your school</h2>
            <p>Applicants do not submit directly through this website. Your school’s TES Focal Person handles the portal submission.</p>
          </div>
          <ol className="tes-steps">
            {applicationSteps.map(([title, description]) => <li key={title}><span aria-hidden="true" /><div><h3>{title}</h3><p>{description}</p></div></li>)}
          </ol>
        </section>

        <PosterGallery />

        <footer className="tes-footer-note"><p>Information on this page is transcribed from the supplied CHED Region VII TES announcement for the first semester of AY 2026–2027. Application schedules and available funding can change; confirm current details with your school’s TES Focal Person.</p><Link className="tes-return-link" to="/services/education">Return to Education <ArrowUpRight size={16} aria-hidden="true" /></Link></footer>
      </div>
    </main>
  )
}
