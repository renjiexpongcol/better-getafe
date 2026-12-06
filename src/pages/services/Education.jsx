import { BookOpen, Check, FileText, GraduationCap } from 'lucide-react'
import { Link } from 'react-router-dom'
import PublishedPage from '../../components/PublishedPage'
import { usePublishedContent } from '../../hooks/usePublicResource'
import './Education.css'

const courses = [
  'Bachelor of Science in Criminology',
  'Bachelor of Science in Information Systems',
  'Bachelor of Arts in English Language',
  'Bachelor of Science in Tourism Management',
]

const handbookTopics = [
  'Student policies and regulations',
  'Rights and responsibilities',
  'Academic guidelines',
  'Student services',
  'Code of conduct',
  'Other essential institutional policies',
]

function StudentHandbook() {
  const { content, loading, error, reload } = usePublishedContent('page-student-handbook', { refreshOnFocus: true })
  return (
    <section className="education-section education-handbook" aria-labelledby="education-handbook">
      <div className="education-handbook-heading">
        <span className="education-handbook-icon"><BookOpen size={24} aria-hidden="true" /></span>
        <div>
          <p>Colegio de Getafe</p>
          <h2 id="education-handbook">Official Student Handbook</h2>
        </div>
      </div>
      <p><strong>Attention, CDGians!</strong> Use the handbook as your reference for school policies, academic guidelines, and student services.</p>
      <ul className="education-handbook-topics" role="list">
        {handbookTopics.map(topic => <li key={topic}><Check size={18} aria-hidden="true" />{topic}</li>)}
      </ul>
      <p>All students are encouraged to read the handbook and become familiar with its contents to help make Colegio de Getafe a productive and respectful place to learn.</p>
      {content?.available ? <div className="published-page-actions">
        <a className="ui-button ui-button--primary" href="/api/public/content/page-student-handbook?download=1">
          <FileText size={18} aria-hidden="true" />Read the handbook (PDF)
        </a>
      </div> : error ? <div className="education-handbook-status">
        <p role="status">The handbook link is temporarily unavailable.</p>
        <button type="button" className="ui-button ui-button--outline" onClick={reload}>Try again</button>
      </div> : <p className="education-handbook-status" role="status">{loading ? 'Checking PDF availability…' : 'The PDF will be available here once published.'}</p>}
    </section>
  )
}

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
      <StudentHandbook />
    </PublishedPage>
  )
}
