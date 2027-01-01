import { useLayoutEffect, useRef, useState } from 'react'
import './NewYearTitle.css'

const COLORS = ['#ffd166', '#ff9478', '#8fd3ff', '#ffffff', '#86e3b8', '#ffa9d0']

// A clock striking midnight and a round fruit for luck stand in for the first two "o"s.
function Clock() {
  return <svg className="new-year-o" viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="#fff8e6" stroke="#ffd166" strokeWidth="5" /><path d="M20 7v3M20 30v3M7 20h3M30 20h3" stroke="#0b2447" strokeWidth="2" /><path className="new-year-hour" d="M20 20v-7" stroke="#0b2447" strokeWidth="3.4" strokeLinecap="round" /><path className="new-year-minute" d="M20 20V10" stroke="#e4572e" strokeWidth="2.4" strokeLinecap="round" /><circle cx="20" cy="20" r="2.4" fill="#0b2447" /></svg>
}
function Fruit() {
  return <svg className="new-year-o" viewBox="0 0 40 40"><circle cx="20" cy="21" r="18" fill="#ff9f2e" /><path d="M8 17a13 13 0 0 1 8-8" fill="none" stroke="#ffd9a0" strokeWidth="3" strokeLinecap="round" /><path d="M20 7c1-6 7-8 12-6-1 6-7 8-12 6Z" fill="#58b368" /><circle cx="14" cy="27" r="1.2" fill="#d97b12" /><circle cx="24" cy="31" r="1.2" fill="#d97b12" /><circle cx="29" cy="22" r="1.2" fill="#d97b12" /></svg>
}
function Hat() {
  return <svg className="new-year-hat" viewBox="0 0 40 44"><path d="M20 8 35 40q-15 6-30 0Z" fill="#e4572e" /><path d="m14 21 15 6M9 31l24 7" stroke="#ffd166" strokeWidth="4" /><circle cx="20" cy="7" r="6" fill="#fff" /></svg>
}
function Star() {
  return <svg className="new-year-star" viewBox="0 0 24 24"><path d="M12 0q1.5 10.5 12 12-10.5 1.5-12 12-1.5-10.5-12-12Q10.5 10.5 12 0Z" fill="#ffd166" /></svg>
}

// Where the browser placed each letter, so the artwork covers the real title exactly
// on every screen size and whatever title staff choose.
function measure(source, box) {
  const node = source.firstChild
  if (!node?.data) return []
  const origin = box.getBoundingClientRect()
  const range = document.createRange()
  const letters = []
  let offset = 0
  for (const letter of node.data) {
    range.setStart(node, offset)
    offset += letter.length
    range.setEnd(node, offset)
    const { left, top, width, height } = range.getBoundingClientRect()
    if (letter.trim() && width) letters.push({ letter, offset, left: left - origin.left, top: top - origin.top, width, height })
  }
  return letters
}

// Draws the title as New Year artwork on top of the real one, which stays in the
// page for screen readers and keeps its size.
export default function NewYearTitle({ source, text }) {
  const box = useRef(null)
  const [letters, setLetters] = useState([])
  useLayoutEffect(() => {
    const title = source.current
    if (!title) return undefined
    let active = true
    const update = () => { if (active && box.current) setLetters(measure(title, box.current)) }
    update()
    document.fonts?.ready.then(update)
    const observer = new ResizeObserver(update)
    observer.observe(title.parentElement)
    return () => { active = false; observer.disconnect() }
  }, [source, text])

  const os = letters.filter(({ letter }) => letter === 'o')
  const lastWord = text.trimEnd().lastIndexOf(' ') + 2
  return <span ref={box} className={letters.length ? 'new-year-title is-drawn' : 'new-year-title'} aria-hidden="true">
    {letters.map((item, index) => <span key={item.offset} className="new-year-letter" style={{ left: item.left, top: item.top, width: item.width, height: item.height, lineHeight: `${item.height}px`, color: COLORS[index % COLORS.length], '--delay': `${index * 0.09}s` }}>
      {item === os[0] ? <Clock /> : item === os[1] ? <Fruit /> : item.letter}
      {item.offset === lastWord && <Hat />}
      {index === letters.length - 1 && <Star />}
    </span>)}
  </span>
}
