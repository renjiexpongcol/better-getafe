import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowRight, ChevronDown, Search } from 'lucide-react'
import { HELP_GROUPS } from '../../data/helpQuestions'
import { usePublishedContent } from '../../hooks/usePublicResource'
import './Faq.css'

const plain = value => String(value || '').replace(/<[^>]*>/g, ' ').replace(/[’‘]/g, "'").toLocaleLowerCase()

function matches(item, words) {
  const text = plain([item.question, ...(item.answer || []), ...(item.steps || []), item.note, item.html, ...(item.links || []).map(([label]) => label)].join(' '))
  return words.every(word => text.includes(word))
}

function Question({ item }) {
  return <details className="faq-item" id={item.id}>
    <summary><span>{item.question}</span><ChevronDown size={20} aria-hidden="true" /></summary>
    <div className="faq-answer">
      {item.answer?.map(text => <p key={text}>{text}</p>)}
      {item.steps && <ol>{item.steps.map(step => <li key={step}>{step}</li>)}</ol>}
      {item.note && <p>{item.note}</p>}
      {/* Published answers are sanitized by the server when staff save them. */}
      {item.html && <div className="published-content" dangerouslySetInnerHTML={{ __html: item.html }} />}
      {item.links && <ul className="faq-links">{item.links.map(([label, to]) => <li key={to}><Link to={to}>{label} <ArrowRight size={15} aria-hidden="true" /></Link></li>)}</ul>}
    </div>
  </details>
}

export default function Faq() {
  const { hash, key } = useLocation()
  const published = usePublishedContent('help')
  const [query, setQuery] = useState('')
  const groups = useMemo(() => {
    const items = (published.content?.items || []).map((item, index) => ({ id: `published-${index + 1}`, question: item.title, html: item.body }))
    return items.length ? [...HELP_GROUPS, { id: 'more', title: 'More answers from the Municipality', items }] : HELP_GROUPS
  }, [published.content])
  const words = plain(query).split(/\s+/).filter(Boolean)
  const shown = groups.map(group => ({ ...group, items: group.items.filter(item => matches(item, words)) })).filter(group => group.items.length)
  const count = shown.reduce((total, group) => total + group.items.length, 0)

  // A link such as /help#assistant-chat-limit opens that one answer.
  useEffect(() => {
    const target = hash && document.getElementById(hash.slice(1))
    if (!target) return undefined
    if (target.matches('details')) target.open = true
    // Wait for the app's scroll-to-top on a page change, which would undo this.
    const frame = requestAnimationFrame(() => target.scrollIntoView({ block: 'start', behavior: 'instant' }))
    return () => cancelAnimationFrame(frame)
  }, [hash, key])

  return <main id="faq">
    <div className="page-header">
      <div className="container page-header-inner">
        <div>
          <h1 className="page-title">Frequently Asked Questions</h1>
          <p className="page-subtitle">Quick answers about the assistant, your account, services and this website.</p>
        </div>
      </div>
    </div>
    <div className="content-page container faq-page">
      <label className="faq-search-label" htmlFor="faq-search">Search the questions</label>
      <div className="faq-search">
        <Search size={19} aria-hidden="true" />
        <input id="faq-search" type="search" maxLength={100} autoComplete="off" placeholder="Try “chat limit” or “password”" value={query} onChange={event => setQuery(event.target.value)} />
      </div>
      <p className="faq-count" role="status">{words.length ? `${count} ${count === 1 ? 'question' : 'questions'} found` : ''}</p>

      {!words.length && <nav className="faq-topics" aria-label="Question topics">
        {groups.map(group => <Link key={group.id} to={`#${group.id}`}>{group.title}</Link>)}
      </nav>}

      {shown.map(group => <section key={group.id} id={group.id} className="faq-group" aria-labelledby={`${group.id}-title`}>
        <h2 id={`${group.id}-title`}>{group.title}</h2>
        {group.items.map(item => <Question key={item.id} item={item} />)}
      </section>)}

      <section className="faq-contact" aria-labelledby="faq-contact-title">
        <h2 id="faq-contact-title">{count ? 'Still need help?' : 'No matching question'}</h2>
        <p>{count ? 'Contact the Municipality or send a support ticket.' : 'Try a different word, or ask the Municipality directly.'}</p>
        <Link to="/contact">Contact us <ArrowRight size={16} aria-hidden="true" /></Link>
      </section>
    </div>
  </main>
}
