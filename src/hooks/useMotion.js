import { useEffect, useState } from 'react'
import { usePublicConfig } from '../context/PublicConfig'

const query = '(prefers-reduced-motion: reduce)'

export function useMotionAllowed() {
  const settings = usePublicConfig()
  const [reduced, setReduced] = useState(() => window.matchMedia?.(query).matches === true)
  useEffect(() => {
    const media = window.matchMedia?.(query)
    if (!media) return undefined
    const update = () => setReduced(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return !reduced && settings['homepage.animations'] !== false && document.documentElement.dataset.residentReduceMotion !== 'true'
}

// Fades in sections as they are scrolled to. Only sections still below the screen
// are hidden first, so nothing already visible can disappear.
export function useRevealSections(ref) {
  const allowed = useMotionAllowed()
  useEffect(() => {
    const root = ref.current
    if (!root || !allowed || typeof IntersectionObserver === 'undefined') return undefined
    const seen = new WeakSet()
    const show = element => {
      if (element.dataset.reveal !== 'wait') return
      element.dataset.reveal = 'in'
      window.setTimeout(() => { delete element.dataset.reveal }, 700)
    }
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (!entry.isIntersecting && entry.boundingClientRect.top > 0) return
      observer.unobserve(entry.target)
      show(entry.target)
    }), { rootMargin: '0px 0px -8% 0px' })
    const scan = () => {
      for (const element of root.querySelectorAll(':scope > section')) {
        if (seen.has(element)) continue
        seen.add(element)
        if (element.getBoundingClientRect().top < window.innerHeight) continue
        element.dataset.reveal = 'wait'
        observer.observe(element)
      }
    }
    scan()
    const mutations = new MutationObserver(scan)
    mutations.observe(root, { childList: true })
    // Keyboard and in-page search can reach a section before it is scrolled to.
    const focus = event => { const section = event.target.closest?.('[data-reveal="wait"]'); if (section) show(section) }
    root.addEventListener('focusin', focus)
    return () => {
      observer.disconnect(); mutations.disconnect(); root.removeEventListener('focusin', focus)
      root.querySelectorAll('[data-reveal]').forEach(element => { delete element.dataset.reveal })
    }
  }, [ref, allowed])
}
