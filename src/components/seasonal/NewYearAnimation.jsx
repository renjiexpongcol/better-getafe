import './NewYearAnimation.css'

const COLORS = ['#ffd678', '#ff8f70', '#8fd3ff', '#ffffff', '#86e3b8', '#ffa9d0']
const SPARKS = 12

// Small fireworks around the title, just after the clock strikes midnight. `x` and
// `y` are percentages of the title and `delay` is seconds into the 8 second loop.
const BURSTS = [
  { x: 24, y: 12, size: 0.75, delay: 3.3 },
  { x: 60, y: 22, size: 0.9, delay: 3.9 },
  { x: 92, y: 12, size: 0.7, delay: 4.5 },
  { x: 44, y: 78, size: 0.65, delay: 5.1 },
  { x: 76, y: 82, size: 0.75, delay: 5.7 },
]
const CONFETTI = Array.from({ length: 26 }, (_, index) => ({
  left: (index * 37) % 100, delay: (index * 1.7) % 4, drift: (index % 2 ? 1 : -1) * (0.15 + (index * 7) % 5 / 10),
}))

// Confetti and fireworks behind the title. They move with CSS on the graphics card
// and need no pictures or libraries.
export default function NewYearAnimation({ width, height }) {
  return <span className="new-year-animation" style={{ width, height }}>
    {BURSTS.map((burst, index) => <span className="new-year-burst" key={index} style={{ '--x': `${burst.x}%`, '--y': `${burst.y}%`, '--size': `${burst.size}em`, '--delay': `${burst.delay}s`, '--color': COLORS[index % COLORS.length] }}>
      {Array.from({ length: SPARKS }, (_, spark) => <i key={spark} style={{ '--angle': `${spark * 360 / SPARKS}deg` }} />)}
    </span>)}
    {CONFETTI.map((piece, index) => <b key={index} style={{ left: `${piece.left}%`, '--delay': `${piece.delay}s`, '--drift': `${piece.drift}em`, '--color': COLORS[index % COLORS.length] }} />)}
  </span>
}
