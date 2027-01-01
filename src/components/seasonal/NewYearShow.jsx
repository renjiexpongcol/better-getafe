import { useEffect, useRef, useState } from 'react'
import { createFireworks } from './fireworks'
import './NewYearShow.css'

// A short show: a few fireworks and the year once, then it is over.
const SHOTS = { small: 5, large: 7 }
const GAP_MS = { small: 1500, large: 1300 }

// Once the show is over it stays over until the page is loaded again.
let played = false

// The fireworks belong to the top of the page. Further down, people are reading.
const atTop = () => window.scrollY < window.innerHeight * 0.5

// Fireworks over the homepage, with the year written in golden sparks. Decoration
// only: hidden from screen readers and never in the way of a click.
export default function NewYearShow({ campaign }) {
  const year = campaign.endsOn.slice(0, 4)
  const canvas = useRef(null)
  const [over, setOver] = useState(played)
  useEffect(() => {
    if (over) return undefined
    let shots = 0
    let timer = 0
    let finished = false
    const end = () => { played = true; setOver(true) }
    const fireworks = createFireworks(canvas.current, () => { if (finished) end() })
    const size = fireworks.small ? 'small' : 'large'
    // Lets the last sparks fade before the canvas is taken away.
    const finish = () => { finished = true; if (fireworks.isEmpty()) end() }
    const next = () => {
      if (document.visibilityState === 'visible') {
        if (!atTop()) return finish()
        fireworks.launch()
        if (shots === 0) fireworks.spell(year, 900)
        shots += 1
        if (shots >= SHOTS[size]) return finish()
      }
      timer = window.setTimeout(next, GAP_MS[size])
    }
    next()
    return () => { window.clearTimeout(timer); fireworks.stop() }
  }, [year, over])
  return over ? null : <canvas ref={canvas} className="new-year-show" aria-hidden="true" />
}
