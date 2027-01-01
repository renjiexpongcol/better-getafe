// Draws fireworks on a canvas. Every spark's place is worked out from its age, so
// nothing is stored between frames, and no frame is drawn while the sky is empty.
const PALETTES = [
  ['#5ee6a8', '#35c98b'], ['#b9a7ff', '#e6deff'], ['#ffb02e', '#ffd778'], ['#ff6b6b', '#ffb3a7'],
  ['#4cc9f0', '#a5ecff'], ['#ff7ac6', '#ffd1ec'], ['#ffd166', '#5ee6a8', '#4cc9f0', '#ff7ac6'],
]
const GOLD = ['#ffb300', '#ffc933', '#ffe08a', '#f59e0b']
const FLIGHT_MS = 850
const BURST_MS = 2300
const WORD_MS = 5600

const pick = list => list[Math.floor(Math.random() * list.length)]
const between = (low, high) => low + Math.random() * (high - low)
const easeOut = value => 1 - (1 - value) ** 3

// Points that spell a word, tilted upwards, around 0,0.
function wordPoints(word, width, most) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width)
  canvas.height = Math.ceil(width * 0.75)
  const pen = canvas.getContext('2d', { willReadFrequently: true })
  if (!pen) return []
  pen.translate(canvas.width / 2, canvas.height / 2)
  pen.rotate(-0.24)
  pen.font = `italic 900 100px system-ui, sans-serif`
  const size = 100 * (width * 0.86) / pen.measureText(word).width
  pen.font = `italic 900 ${size}px system-ui, sans-serif`
  pen.textAlign = 'center'
  pen.textBaseline = 'middle'
  pen.fillText(word, 0, 0)
  const { data } = pen.getImageData(0, 0, canvas.width, canvas.height)
  const inside = []
  for (let y = 0; y < canvas.height; y += 3) for (let x = 0; x < canvas.width; x += 3) if (data[(y * canvas.width + x) * 4 + 3] > 128) inside.push([x - canvas.width / 2, y - canvas.height / 2])
  const wanted = Math.min(most, inside.length)
  return Array.from({ length: wanted }, (_, index) => inside[Math.floor((index + Math.random()) * inside.length / wanted)])
}

// Small screens get fewer sparks and fewer pixels, to stay smooth on older phones.
// `onEmpty` is called each time the last spark has faded.
export function createFireworks(canvas, onEmpty) {
  const pen = canvas.getContext('2d')
  const small = Math.min(window.innerWidth, window.innerHeight) < 600
  let items = []
  let frame = 0
  let width = 0
  let height = 0

  const resize = () => {
    // Changing the size of a canvas is slow and wipes it, so only when it is needed.
    if (canvas.clientWidth === width && canvas.clientHeight === height) return
    const scale = Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2)
    width = canvas.clientWidth
    height = canvas.clientHeight
    canvas.width = Math.round(width * scale)
    canvas.height = Math.round(height * scale)
    pen?.setTransform(scale, 0, 0, scale, 0, 0)
  }

  const line = (x1, y1, x2, y2, color, alpha, thickness) => {
    pen.globalAlpha = Math.max(0, Math.min(1, alpha))
    pen.strokeStyle = color
    pen.lineWidth = thickness
    pen.beginPath()
    pen.moveTo(x1, y1)
    pen.lineTo(x2, y2)
    pen.stroke()
  }

  const drawRocket = (item, age) => {
    const at = time => { const way = easeOut(Math.max(0, time) / FLIGHT_MS); return [item.fromX + (item.x - item.fromX) * way, item.fromY + (item.y - item.fromY) * way] }
    line(...at(age - 110), ...at(age), '#ffe3b0', 0.9, 2.2)
  }

  const drawBurst = (item, age) => {
    const life = age / BURST_MS
    const spread = item.radius * (1 - Math.exp(-3.2 * age / 1000))
    const fall = 16 * (age / 1000) ** 2
    const fade = 1 - life ** 2
    // Each streak reaches back towards the middle and shortens as it burns out.
    const back = item.trail + (0.9 - item.trail) * life
    pen.globalAlpha = Math.max(0, fade)
    pen.lineWidth = item.thickness
    // One stroke for each color is much faster than one for each spark.
    for (const color of item.colors) {
      pen.strokeStyle = color
      pen.beginPath()
      for (const spark of item.sparks) {
        if (spark.color !== color) continue
        const head = spread * spark.speed
        const tail = head * back
        pen.moveTo(item.x + spark.x * tail, item.y + spark.y * tail + fall * back)
        pen.lineTo(item.x + spark.x * head, item.y + spark.y * head + fall)
      }
      pen.stroke()
    }
  }

  // The sparks fly out from one point, settle into the word, glow, then drift down.
  const drawWord = (item, age) => {
    const arrive = easeOut(Math.min(1, age / 1100))
    const leaving = Math.max(0, age - 3900) / (WORD_MS - 3900)
    for (const spark of item.sparks) {
      const x = item.x + spark.x * arrive + spark.drift * leaving * 40
      const y = item.y + spark.y * arrive + leaving ** 2 * spark.drop
      pen.globalAlpha = Math.max(0, (0.78 + 0.22 * Math.sin(age / 420 + spark.phase)) * (1 - leaving))
      pen.fillStyle = spark.color
      pen.fillRect(x, y, spark.size, spark.size)
    }
  }

  const burst = (item, now) => {
    if (item.word) {
      const wide = Math.min(width * (width < 760 ? 0.82 : 0.4), 560)
      const sparks = wordPoints(item.word, wide, small ? 600 : 760).map(([x, y]) => ({ x, y, color: pick(GOLD), size: between(1.6, 3.2), phase: between(0, 6.3), drift: between(-1, 1), drop: between(60, 190) }))
      return { type: 'word', start: now, x: item.x, y: item.y, sparks }
    }
    const palette = pick(PALETTES)
    const fine = Math.random() < 0.6
    const count = Math.round((fine ? 64 : 46) * (small ? 0.65 : 1))
    const sparks = Array.from({ length: count }, (_, index) => {
      const angle = (index + Math.random() * 0.7) / count * Math.PI * 2
      return { x: Math.cos(angle), y: Math.sin(angle), speed: fine ? between(0.5, 1) : pick([0.55, 0.8, 1]), color: palette[index % palette.length] }
    })
    return { type: 'burst', start: now, x: item.x, y: item.y, radius: Math.min(width, height) * between(0.15, 0.27), trail: fine ? 0.3 : 0.12, thickness: fine ? 1.5 : 2.4, colors: palette, sparks }
  }

  const draw = now => {
    pen.clearRect(0, 0, width, height)
    pen.lineCap = 'round'
    const next = []
    for (let item of items) {
      if (item.type === 'rocket' && now - item.start >= FLIGHT_MS) item = burst(item, now)
      const age = Math.max(0, now - item.start)
      if (item.type === 'rocket') { if (now >= item.start) drawRocket(item, age) } else if (age < (item.type === 'word' ? WORD_MS : BURST_MS)) (item.type === 'word' ? drawWord : drawBurst)(item, age)
      else continue
      next.push(item)
    }
    pen.globalAlpha = 1
    items = next
    frame = items.length ? window.requestAnimationFrame(draw) : 0
    if (!frame) onEmpty?.()
  }

  const add = item => {
    // A hidden canvas has no size.
    if (!pen || !canvas.clientWidth) return
    items.push({ type: 'rocket', ...item })
    if (!frame) frame = window.requestAnimationFrame(draw)
  }

  resize()
  window.addEventListener('resize', resize)
  return {
    small,
    isEmpty: () => items.length === 0,
    launch() {
      add({ start: window.performance.now(), fromX: width * between(0.25, 0.75), fromY: height, x: width * between(0.1, 0.9), y: height * between(0.14, 0.5) })
    },
    // On wide screens the word opens beside the page title. On phones it opens
    // below the main buttons, where the screen is tall enough.
    spell(word, delay = 0) {
      const wide = width >= 760
      add({ word, start: window.performance.now() + delay, fromX: width * 0.5, fromY: height, x: width * (wide ? 0.7 : 0.5), y: wide ? height * 0.36 : Math.max(height * 0.5, Math.min(620, height - 110)) })
    },
    stop() {
      window.removeEventListener('resize', resize)
      window.cancelAnimationFrame(frame)
      items = []
    },
  }
}
