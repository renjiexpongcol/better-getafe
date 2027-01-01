import './NewYearAnimation.css'

const COLORS = ['#ffd678', '#ff8f70', '#8fd3ff', '#ffffff']
const SPARKS = 14

// Fireworks that open one after another, away from the words on the left. The
// delays are spread over the 8 second loop in NewYearAnimation.css.
const BURSTS = [
  { x: 82, y: 26, size: 120, delay: 0 },
  { x: 62, y: 20, size: 90, delay: 1.6 },
  { x: 93, y: 40, size: 100, delay: 3.2 },
  { x: 70, y: 34, size: 130, delay: 4.8 },
  { x: 86, y: 18, size: 105, delay: 6.4 },
]
const CONFETTI = Array.from({ length: 18 }, (_, index) => ({
  left: 46 + (index * 37) % 53, delay: (index * 2.3) % 6, drift: (index % 2 ? 1 : -1) * (12 + (index * 7) % 26), color: COLORS[index % COLORS.length],
}))

// Decoration only: hidden from screen readers and never in the way of a click.
// It repeats with CSS on the graphics card and needs no pictures or libraries.
// SeasonalCampaign has the stop button and pauses it while it is off screen.
export default function NewYearAnimation() {
  return <div className="new-year-animation" aria-hidden="true">
    {BURSTS.map((burst, index) => <div className="new-year-burst" key={index} style={{ '--x': `${burst.x}%`, '--y': `${burst.y}%`, '--size': `${burst.size}px`, '--delay': `${burst.delay}s`, '--color': COLORS[index % COLORS.length] }}>
      {Array.from({ length: SPARKS }, (_, spark) => <i key={spark} style={{ '--angle': `${spark * 360 / SPARKS}deg` }} />)}
    </div>)}
    {CONFETTI.map((piece, index) => <b key={index} style={{ left: `${piece.left}%`, '--delay': `${piece.delay}s`, '--drift': `${piece.drift}px`, '--color': piece.color }} />)}
  </div>
}
