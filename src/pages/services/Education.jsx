import { GraduationCap } from 'lucide-react'
import { Link } from 'react-router-dom'
import PublishedPage from '../../components/PublishedPage'
import './Education.css'

const courses = [
  'Bachelor of Science in Criminology',
  'Bachelor of Science in Information Systems',
  'Bachelor of Arts in English Language',
  'Bachelor of Science in Tourism Management',
]

export default function Education() {
  return (
    <PublishedPage
      contentKey="page-education"
      title="Education & Scholarships"
      fallback={(
        <section className="education-section" aria-labelledby="education-scholarships">
          <h2 id="education-scholarships">Scholarships and educational assistance</h2>
          <p>Ask the Municipal Social Welfare and Development Office about available assistance, eligibility, and application deadlines.</p>
          <div className="published-page-actions">
            <Link className="ui-button ui-button--primary" to="/departments/social-welfare">Social Welfare Office</Link>
            <Link className="ui-button ui-button--outline" to="/contact">Contact the municipality</Link>
          </div>
        </section>
      )}
    >
      <section className="education-section" aria-labelledby="education-courses">
        <h2 id="education-courses">Courses Offered</h2>
        <ul className="education-courses" role="list">
          {courses.map(course => (
            <li key={course}>
              <GraduationCap size={22} aria-hidden="true" />
              <span>{course}</span>
            </li>
          ))}
        </ul>
        <div className="published-page-actions">
          <a className="ui-button ui-button--outline" href="/app/school">School Management Portal</a>
        </div>
      </section>
    </PublishedPage>
  )
}
