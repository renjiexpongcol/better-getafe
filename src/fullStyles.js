// The homepage opens with only the styles it uses (scripts/homepage-styles.mjs).
// This puts the whole stylesheet in the same place, so the order of the rules
// stays as it was. Every page other than the homepage waits for it.
let pending = null

export function fullStyles(waitMs = 8000) {
  if (pending) return pending
  const short = document.querySelector('link[rel="stylesheet"][data-full-style]')
  if (!short) return Promise.resolve()
  const full = document.createElement('link')
  full.rel = 'stylesheet'
  full.crossOrigin = ''
  full.href = short.dataset.fullStyle
  const loaded = new Promise(resolve => {
    full.addEventListener('load', () => { short.remove(); resolve() }, { once: true })
    // Open the page with the styles it has. The next page tries again.
    full.addEventListener('error', () => { full.remove(); pending = null; resolve() }, { once: true })
  })
  short.after(full)
  pending = Promise.race([loaded, new Promise(resolve => { setTimeout(resolve, waitMs) })])
  return pending
}

// A visitor who starts using the homepage may open another page next.
export function fetchFullStylesOnUse() {
  const uses = ['pointerover', 'pointerdown', 'touchstart', 'keydown']
  const start = event => {
    if (event.type === 'pointerover' && !event.target.closest?.('a, button')) return
    uses.forEach(use => window.removeEventListener(use, start))
    void fullStyles()
  }
  uses.forEach(use => window.addEventListener(use, start, { passive: true }))
}
