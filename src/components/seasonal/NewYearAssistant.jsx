import { Hat, Tarsier } from './NewYearArt'
import './NewYearAssistant.css'

const COLORS = ['#ffd166', '#ff9478', '#8fd3ff', '#ffffff', '#86e3b8', '#ffa9d0']
const CONFETTI = Array.from({ length: 16 }, (_, index) => ({ left: (index * 37 + 5) % 100, top: (index * 29 + 12) % 80, delay: (index * 1.7) % 5 }))

const greetings = {
  en: { title: 'Happy New Year!', text: 'Wishing you a safe and happy start to the year.' },
  fil: { title: 'Manigong Bagong Taon!', text: 'Nawa’y maging ligtas at masaya ang simula ng iyong taon.' },
  ceb: { title: 'Malipayong Bag-ong Tuig!', text: 'Hinaot nga luwas ug malipayon ang sugod sa imong tuig.' },
}

function Confetti() {
  return <span className="new-year-ai-confetti" aria-hidden="true">{CONFETTI.map((piece, index) => <i key={index} style={{ left: `${piece.left}%`, top: `${piece.top}%`, '--delay': `-${piece.delay}s`, '--turn': `${index * 47}deg`, background: COLORS[index % COLORS.length] }} />)}</span>
}

function PartyTarsier() {
  return <span className="new-year-ai-tarsier" aria-hidden="true"><Tarsier /><Hat /></span>
}

// The styles in NewYearAssistant.css apply only while these parts are in the page.
export default function NewYearAssistant({ part, language, moving }) {
  const className = `new-year-ai new-year-ai-${part}${moving ? ' is-moving' : ''}`
  if (part === 'greeting') {
    const greeting = greetings[language] || greetings.en
    return <div className={className}><Confetti /><PartyTarsier /><p><strong>{greeting.title}</strong><span>{greeting.text}</span></p></div>
  }
  return <span className={className} aria-hidden="true">{part === 'header' ? <><Confetti /><Hat /></> : <PartyTarsier />}</span>
}
