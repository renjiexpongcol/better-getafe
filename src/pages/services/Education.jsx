import { ArrowDown, ArrowUpRight, BookOpen, Check, FileText, GraduationCap } from 'lucide-react'
import { Link } from 'react-router-dom'
import { usePublishedContent } from '../../hooks/usePublicResource'
import './Education.css'

const courses = [
  'Bachelor of Science in Criminology',
  'Bachelor of Science in Information Systems',
  'Bachelor of Arts in English Language',
  'Bachelor of Science in Tourism Management',
  'Bachelor of Science in Nursing',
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
  const { content, loading, error, reload } = usePublishedContent('page-student-handbook')

  return (
    <section className="education-section education-handbook" id="student-handbook" aria-labelledby="education-handbook-title">
      <div className="education-handbook-copy">
        <span className="education-section-kicker">For current students</span>
        <h2 id="education-handbook-title">Your guide to campus life</h2>
        <p>Find the policies, academic guidance, and student services you need in the official Colegio de Getafe handbook.</p>
        <ul className="education-handbook-topics" role="list">
          {handbookTopics.map(topic => (
            <li key={topic}><Check size={17} aria-hidden="true" />{topic}</li>
          ))}
        </ul>
        {content?.available ? (
          <a className="education-button education-button--light" href="/api/public/content/page-student-handbook?download=1">
            <FileText size={18} aria-hidden="true" />Read the student handbook
          </a>
        ) : error ? (
          <div className="education-handbook-status">
            <p role="status">The handbook is temporarily unavailable.</p>
            <button type="button" className="education-button education-button--light" onClick={reload}>Try again</button>
          </div>
        ) : (
          <p className="education-handbook-status" role="status">
            {loading ? 'Checking handbook availability…' : 'The handbook will be available here once published.'}
          </p>
        )}
      </div>
      <div className="education-handbook-mark" aria-hidden="true"><BookOpen size={74} strokeWidth={1.2} /></div>
    </section>
  )
}

export default function Education() {
  return (
    <main className="education-landing">
      <section className="education-hero" aria-labelledby="education-title">
        <div className="education-hero-pattern" aria-hidden="true" />
        <div className="education-container education-hero-inner">
          <div className="education-hero-copy">
            <div className="education-school-mark">
              <img src="/assets/cdg-getafe/309577993_205055401874207_4310045809763569344_n.jpg" alt="" />
              <span>Colegio de Getafe<br /><small>Poblacion, Getafe, Bohol</small></span>
            </div>
            <p className="education-eyebrow">Education &amp; Scholarships</p>
            <h1 id="education-title">Your next chapter <em>starts here.</em></h1>
            <p className="education-hero-description">Explore college programs at Colegio de Getafe and find guidance on educational assistance in Getafe.</p>
            <div className="education-hero-actions">
              <a className="education-button education-button--gold" href="#programs">Explore programs <ArrowDown size={18} aria-hidden="true" /></a>
              <Link className="education-button education-button--outline" to="/contact">Contact the municipality <ArrowUpRight size={17} aria-hidden="true" /></Link>
            </div>
          </div>
          <a className="education-scroll-cue" href="#programs"><span>Scroll to explore</span><ArrowDown size={16} aria-hidden="true" /></a>
        </div>
      </section>

      <nav className="education-anchor-nav" aria-label="Education page sections">
        <div className="education-container education-anchor-inner">
          <a href="#programs">Programs</a>
          <a href="#scholarships">Scholarships</a>
          <a href="#student-handbook">Student handbook</a>
        </div>
      </nav>

      <section className="education-section education-programs education-container" id="programs" aria-labelledby="education-programs-title">
        <div className="education-section-heading">
          <div>
            <span className="education-section-kicker">Find your field</span>
            <h2 id="education-programs-title">Courses offered</h2>
          </div>
          <p>Choose a program that fits your interests and the future you want to build.</p>
        </div>
        <ul className="education-courses" role="list">
          {courses.map((course, index) => (
            <li key={course}>
              <span className="education-course-number">0{index + 1}</span>
              <GraduationCap size={23} aria-hidden="true" />
              <span>{course}</span>
              <ArrowUpRight className="education-course-arrow" size={19} aria-hidden="true" />
            </li>
          ))}
        </ul>
        <p className="education-program-note">For enrollment details, contact Colegio de Getafe or visit its Registrar and Guidance Office.</p>
      </section>

      <section className="education-scholarships" id="scholarships" aria-labelledby="education-scholarships-title">
        <div className="education-container education-scholarships-inner">
          <div className="education-scholarships-emblem" aria-hidden="true"><span>Education<br />opens doors</span><GraduationCap size={42} /></div>
          <div className="education-scholarships-copy">
            <span className="education-section-kicker">Support for your studies</span>
            <h2 id="education-scholarships-title">Looking for scholarship assistance?</h2>
            <p>Ask the Municipal Social Welfare and Development Office about available educational assistance, eligibility, requirements, and application timelines.</p>
            <Link className="education-button education-button--green" to="/departments/social-welfare">Contact Social Welfare <ArrowUpRight size={17} aria-hidden="true" /></Link>
          </div>
        </div>
      </section>

      <div className="education-container education-handbook-wrap">
        <StudentHandbook />
      </div>

      <section className="education-bottom-cta" aria-label="Education inquiries">
        <div className="education-container education-bottom-inner">
          <div><span className="education-section-kicker">Ready to take the next step?</span><h2>Get the information you need to move forward.</h2></div>
          <Link className="education-button education-button--gold" to="/contact">Get in touch <ArrowUpRight size={18} aria-hidden="true" /></Link>
        </div>
      </section>
    </main>
  )
}
