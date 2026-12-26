// The build marks the stylesheets media="print", so they download without
// holding back the first paint. This applies each one as it arrives. The page
// waits for the site's own styles, but not for the web font.
export function lateStylesReady(waitMs = 8000) {
  const links = [...document.querySelectorAll('link[data-late-style]')]
  const applied = links.map(link => {
    const loaded = link.sheet ? Promise.resolve() : new Promise(resolve => {
      link.addEventListener('load', resolve, { once: true })
      link.addEventListener('error', resolve, { once: true })
    })
    return loaded.then(() => { link.media = 'all' })
  })
  const own = applied.filter((_, index) => new URL(links[index].href).origin === window.location.origin)
  // A stylesheet that failed before this ran sends no event, so do not wait for ever.
  return Promise.race([Promise.all(own), new Promise(resolve => { setTimeout(resolve, waitMs) })])
}
