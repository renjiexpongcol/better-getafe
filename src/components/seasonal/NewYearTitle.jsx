import { useLayoutEffect, useRef, useState } from 'react'
import NewYearAnimation from './NewYearAnimation'
import './NewYearTitle.css'

const COLORS = ['#ffd166', '#ff9478', '#8fd3ff', '#ffffff', '#86e3b8', '#ffa9d0']

// Artwork that stands in for a letter: a clock and a round fruit for luck for the
// first two "o"s, and a rocket for the first "l".
function Clock() {
  return <svg className="new-year-o new-year-clock" viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="#fff8e6" stroke="#ffd166" strokeWidth="5" /><path d="M20 7v3M20 30v3M7 20h3M30 20h3" stroke="#0b2447" strokeWidth="2" /><path className="new-year-hour" d="M20 20v-7" stroke="#0b2447" strokeWidth="3.4" strokeLinecap="round" /><path className="new-year-minute" d="M20 20V10" stroke="#e4572e" strokeWidth="2.4" strokeLinecap="round" /><circle cx="20" cy="20" r="2.4" fill="#0b2447" /></svg>
}
function Fruit() {
  return <svg className="new-year-o new-year-fruit" viewBox="0 0 40 40"><circle cx="20" cy="21" r="18" fill="#ff9f2e" /><path d="M8 17a13 13 0 0 1 8-8" fill="none" stroke="#ffd9a0" strokeWidth="3" strokeLinecap="round" /><path className="new-year-leaf" d="M20 7c1-6 7-8 12-6-1 6-7 8-12 6Z" fill="#58b368" /><circle cx="14" cy="27" r="1.2" fill="#d97b12" /><circle cx="24" cy="31" r="1.2" fill="#d97b12" /><circle cx="29" cy="22" r="1.2" fill="#d97b12" /></svg>
}
function Rocket() {
  return <svg className="new-year-rocket" viewBox="0 0 20 60"><path className="new-year-flame" d="M6 52h8l-4 15Z" fill="#ffd166" /><path d="M5 42 0 58h20l-5-16Z" fill="#e4572e" /><path d="M10 0q7 8 7 16v38H3V16q0-8 7-16Z" fill="#8fd3ff" /><path d="M10 0q7 8 7 16H3q0-8 7-16Z" fill="#e4572e" /><path d="M3 30h14v6H3Z" fill="#fff" /></svg>
}

// Artwork added to a letter: a tarsier from Bohol behind the first "m", a hat on the
// last word, and a party horn that the last letter blows.
function Tarsier() {
  return <span className="new-year-peek"><svg viewBox="0 0 60 50"><path d="M12 20Q-3 15 3 4q11-2 16 9ZM48 20q15-5 9-16-11-2-16 9Z" fill="#8a5a3c" /><path d="M12 15Q7 12 7 7q6 0 9 5ZM48 15q5-3 5-8-6 0-9 5Z" fill="#f0b79a" /><ellipse cx="30" cy="28" rx="23" ry="21" fill="#a9744f" /><g className="new-year-eyes"><circle cx="20" cy="25" r="10" fill="#ffc94d" /><circle cx="40" cy="25" r="10" fill="#ffc94d" /><circle cx="21" cy="25" r="5.5" fill="#1c1109" /><circle cx="39" cy="25" r="5.5" fill="#1c1109" /><circle cx="23" cy="23" r="1.8" fill="#fff" /><circle cx="41" cy="23" r="1.8" fill="#fff" /></g><path d="m27.5 35 2.5 2.5 2.5-2.5Z" fill="#5b3522" /><path d="M25 40q5 4 10 0" fill="none" stroke="#5b3522" strokeWidth="1.8" strokeLinecap="round" /></svg></span>
}
function Horn() {
  return <svg className="new-year-horn" viewBox="0 0 60 24"><g className="new-year-horn-paper"><path d="M10 7h36a7 7 0 1 1-6 10H10Z" fill="#ffa9d0" /><path d="M16 7h6v10h-6ZM28 7h6v10h-6Z" fill="#e4572e" /><circle cx="46" cy="14" r="2.5" fill="#e4572e" /></g><path d="M0 9h12v6H0Z" fill="#ffd166" /></svg>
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
export default function NewYearTitle({ source, text, moving, paused }) {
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
  const l = letters.find(({ letter }) => letter === 'l')
  const m = letters.find(({ letter }) => letter === 'm')
  const lastWord = text.trimEnd().lastIndexOf(' ') + 2
  return <span ref={box} className={`new-year-title${letters.length ? ' is-drawn' : ''}${moving ? ' is-moving' : ''}${paused ? ' is-paused' : ''}`} aria-hidden="true">
    {moving && letters.length > 0 && <NewYearAnimation width={Math.max(...letters.map(item => item.left + item.width))} height={Math.max(...letters.map(item => item.top + item.height))} />}
    {letters.map((item, index) => <span key={item.offset} className="new-year-letter" style={{ left: item.left, top: item.top, width: item.width, height: item.height, lineHeight: `${item.height}px`, color: COLORS[index % COLORS.length] }}>
      {item === os[0] ? <Clock /> : item === os[1] ? <Fruit /> : item === l ? <Rocket /> : item.letter}
      {item === m && <Tarsier />}
      {item.offset === lastWord && <Hat />}
      {index === letters.length - 1 && <><Star /><Horn /></>}
    </span>)}
  </span>
}
