import { useEffect } from 'react'
import './NewYearAnimation.css'

// Under five seconds, so it needs no pause button.
const DURATION_MS = 4900
const COLORS = ['#ffd678', '#ff8f70', '#8fd3ff', '#ffffff']
const SPARKS = 14

// Fireworks that open one after another, away from the words on the left.
const BURSTS = [
  { x: 82, y: 26, size: 120, delay: 0 },
  { x: 62, y: 20, size: 90, delay: 0.8 },
  { x: 93, y: 40, size: 100, delay: 1.6 },
  { x: 70, y: 34, size: 130, delay: 2.4 },
  { x: 86, y: 18, size: 105, delay: 3.2 },
]
const CONFETTI = Array.from({ length: 18 }, (_, index) => ({
  left: 46 + (index * 37) % 53, delay: (index * 0.23) % 1.6, drift: (index % 2 ? 1 : -1) * (12 + (index * 7) % 26), color: COLORS[index % COLORS.length],
}))

// Decoration only: hidden from screen readers and never in the way of a click.
// It moves with CSS on the graphics card and needs no pictures or libraries.
export default function NewYearAnimation({ onFinish }) {
  useEffect(() => {
    const timer = window.setTimeout(() => onFinish?.(), DURATION_MS)
    return () => window.clearTimeout(timer)
  }, [onFinish])
  return <div className="new-year-animation" aria-hidden="true">
    {BURSTS.map((burst, index) => <div className="new-year-burst" key={index} style={{ '--x': `${burst.x}%`, '--y': `${burst.y}%`, '--size': `${burst.size}px`, '--delay': `${burst.delay}s`, '--color': COLORS[index % COLORS.length] }}>
      {Array.from({ length: SPARKS }, (_, spark) => <i key={spark} style={{ '--angle': `${spark * 360 / SPARKS}deg` }} />)}
    </div>)}
    {CONFETTI.map((piece, index) => <b key={index} style={{ left: `${piece.left}%`, '--delay': `${piece.delay}s`, '--drift': `${piece.drift}px`, '--color': piece.color }} />)}
  </div>
}
