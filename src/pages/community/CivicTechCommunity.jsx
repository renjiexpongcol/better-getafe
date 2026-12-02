import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, ExternalLink, Send, Users } from 'lucide-react'

const categories = ['Feature Request', 'Improvement', 'Bug Report', 'User Experience', 'Accessibility', 'Data Correction', 'Digital Services', 'Open Data', 'Integration', 'Community Initiative', 'General Suggestion']
const contributionAreas = [
  { title: 'Writers and content creators', description: 'Explain local news, budgets, and services in plain language.' },
  { title: 'Marketing and outreach', description: "Help residents find the portal and share what's on it." },
  { title: 'Translators', description: 'Bring useful pages to readers in Filipino and other languages.' },
  { title: 'Developers', description: 'Build features and fix bugs in the open on GitHub.' },
  { title: 'Designers', description: 'Make pages clearer and easier to use on any device.' },
  { title: 'Researchers', description: 'Check public records, official contacts, and local information.' },
]

export default function CivicTechCommunity() {
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState(null)

  async function submitIdea(event) {
    event.preventDefault()
    setSubmitting(true)
    setResult(null)
    const form = event.currentTarget
    const data = new FormData(form)
    try {
      const response = await fetch('/api/civictech/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: data.get('title'), category: data.get('category'), module: data.get('module'), description: data.get('description') }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'Your idea could not be submitted. Please try again.')
      setResult({ reference: payload.referenceNumber, notificationStatus: payload.notificationStatus })
      form.reset()
    } catch (error) {
      setResult({ error: error.message || 'Your idea could not be submitted. Please try again.' })
    } finally {
      setSubmitting(false)
    }
  }

  return <main className="community-page">
    <section className="community-hero">
      <div className="container community-hero-inner">
        <p className="eyebrow"><Users size={15} aria-hidden="true" /> Getafe CivicTech Community</p>
        <h1>Build a Better Getafe, Together.</h1>
        <p>Help shape the future of Getafe’s digital government services. Share ideas, suggest improvements, report issues, and collaborate with the community.</p>
        <a className="community-join-button" href="#share-an-idea">Share an idea <Send size={16} aria-hidden="true" /></a>
      </div>
    </section>
    <section className="community-content section">
      <div className="container">
        <Link className="community-back" to="/"><ArrowLeft size={15} aria-hidden="true" /> Back to home</Link>
        <section className="civic-help" aria-labelledby="civic-help-heading">
          <div className="civic-help-copy">
            <p className="civic-help-eyebrow">Volunteers welcome</p>
            <h2 id="civic-help-heading">Help build a better Getafe</h2>
            <p>Better Getafe is community-run and part of the BetterGov.ph movement. There’s room for every skill, and you don’t need to have worked in government.</p>
            <div className="civic-help-actions">
              <a className="civic-help-primary" href="https://bettergov.ph" target="_blank" rel="noreferrer">Volunteer with BetterGov.ph <ExternalLink size={15} aria-hidden="true" /></a>
              <a className="civic-help-secondary" href="https://discord.gg/WEXJnWx7s9" target="_blank" rel="noreferrer">Join the BetterGov.ph Discord <ExternalLink size={15} aria-hidden="true" /></a>
            </div>
          </div>
          <ul className="civic-help-areas" aria-label="Ways to contribute">
            {contributionAreas.map(area => <li key={area.title}><h3>{area.title}</h3><p>{area.description}</p></li>)}
          </ul>
        </section>
        <section className="civictech-submit" id="share-an-idea" aria-labelledby="civictech-submit-heading">
          <div className="civictech-submit-heading"><p className="eyebrow">Community feedback</p><h2 id="civictech-submit-heading">Share an idea</h2><p>Submissions are reviewed before they appear publicly. Please don’t include personal information, passwords, or confidential complaints.</p></div>
          <form className="civictech-submit-form" onSubmit={submitIdea}>
            <label htmlFor="civictech-title">Idea title <span aria-hidden="true">*</span></label>
            <input id="civictech-title" name="title" required minLength={8} maxLength={120} autoComplete="off" />
            <label htmlFor="civictech-category">Category <span aria-hidden="true">*</span></label>
            <select id="civictech-category" name="category" required defaultValue="">
              <option value="" disabled>Choose a category</option>
              {categories.map(category => <option key={category} value={category}>{category}</option>)}
            </select>
            <label htmlFor="civictech-module">Portal area <span className="civictech-optional">Optional</span></label>
            <input id="civictech-module" name="module" maxLength={80} placeholder="For example, services or weather" />
            <label htmlFor="civictech-description">Describe the idea <span aria-hidden="true">*</span></label>
            <textarea id="civictech-description" name="description" required minLength={20} maxLength={4000} rows={6} aria-describedby="civictech-description-help" />
            <small id="civictech-description-help">Explain the problem and how your suggestion could help. 20–4,000 characters.</small>
            <p className="civictech-privacy-note">CivicTech is not an emergency reporting service or a formal municipal complaint channel. Submissions are held for moderation.</p>
            {result?.error && <p className="civictech-submit-error" role="alert">{result.error}</p>}
            {result?.reference && <p className="civictech-submit-success" role="status"><CheckCircle2 size={19} aria-hidden="true" /> Idea received. Reference: <strong>{result.reference}</strong>{result.notificationStatus === 'pending' && <> Discord notification is pending and will be retried.</>}</p>}
            <button className="community-join-button civictech-submit-button" type="submit" disabled={submitting}>
              {submitting ? 'Submitting…' : 'Submit idea'} <Send size={16} aria-hidden="true" />
            </button>
          </form>
        </section>
        <div className="community-steps"><h2>Getting started is simple</h2><div><span><b>1</b><strong>Share an idea</strong><small>Tell us what could work better.</small></span><span><b>2</b><strong>Join the group</strong><small>Connect with the community on Discord.</small></span><span><b>3</b><strong>Make an impact</strong><small>Help discuss and test improvements.</small></span></div></div>
        <div className="community-final-cta"><div><CheckCircle2 size={25} aria-hidden="true" /><div><h2>Ready to take part?</h2><p>Every suggestion, test, and conversation helps make Getafe’s digital services better.</p></div></div><a className="community-join-button" href="https://discord.gg/WEXJnWx7s9" target="_blank" rel="noreferrer">Join the community <ExternalLink size={16} aria-hidden="true" /></a></div>
      </div>
    </section>
  </main>
}
