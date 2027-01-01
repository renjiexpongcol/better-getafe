import { useEffect, useRef } from 'react'
import { createFireworks } from './fireworks'
import './NewYearShow.css'

// The show opens with a short burst of fireworks, then carries on gently.
const OPENING_MS = 11000
const OPENING_GAP_MS = 1300
const GENTLE_GAP_MS = 3800
const WORD_GAP_MS = 17000

// The fireworks belong to the top of the page. Further down, people are reading.
const atTop = () => window.scrollY < window.innerHeight * 0.5

// Fireworks over the homepage, with the year written in golden sparks. Decoration
// only: hidden from screen readers and never in the way of a click.
export default function NewYearShow({ campaign }) {
  const year = campaign.endsOn.slice(0, 4)
  const canvas = useRef(null)
  useEffect(() => {
    const fireworks = createFireworks(canvas.current)
    const began = Date.now()
    let lastWord = began
    let timer = 0
    const next = () => {
      if (document.visibilityState === 'visible' && atTop()) {
        fireworks.launch()
        if (Date.now() - lastWord >= WORD_GAP_MS) { lastWord = Date.now(); fireworks.spell(year) }
      }
      timer = window.setTimeout(next, Date.now() - began < OPENING_MS ? OPENING_GAP_MS : GENTLE_GAP_MS)
    }
    next()
    if (atTop()) fireworks.spell(year, 900)
    return () => { window.clearTimeout(timer); fireworks.stop() }
  }, [year])
  return <canvas ref={canvas} className="new-year-show" aria-hidden="true" />
}
