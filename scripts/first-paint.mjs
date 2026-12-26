// Prepares the built document so something useful shows before any script or
// stylesheet has arrived.

// Stylesheets download early but do not block painting. src/lateStyles.js
// applies them before the page is drawn.
export function deferStyles(html) {
  return html.replace(/<link\b[^>]*\brel="stylesheet"[^>]*>/g, tag => {
    const href = tag.match(/\bhref="([^"]+)"/)[1]
    const crossorigin = /\bcrossorigin\b/.test(tag) ? ' crossorigin' : ''
    return `<link rel="preload" as="style"${crossorigin} href="${href}"><link rel="stylesheet"${crossorigin} href="${href}" media="print" data-late-style>`
  })
}

// The homepage's header, banner and welcome picture without any words, drawn
// until React replaces it. Sizes and colours follow .topbar,
// .civic-community-banner, .hero.has-shoreline and .hero-motion in
// src/index.css, so nothing appears to move when the real page takes over.
// homepageMetadata.js removes the block from every other page.
const css = `
body{margin:0}
.fp-head{height:63px;box-sizing:border-box;border-bottom:1px solid #d9e2ec;background:#fff}
.fp-band{height:56px;background:linear-gradient(100deg,#123b68 0%,#165f9e 55%,#1669ad 100%)}
.fp-hero{position:relative;height:460px;overflow:hidden;background:#102d50}
.fp-hero img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center 55%}
.fp-hero::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgb(7 26 51/95%) 0%,rgb(7 26 51/84%) 34%,rgb(7 26 51/52%) 54%,rgb(7 26 51/12%) 76%,rgb(7 26 51/0%) 100%)}
@media(max-width:1120px){.fp-head{height:61px}}
@media(max-width:1023px){.fp-hero img{object-position:74% 55%}.fp-hero::after{background:linear-gradient(90deg,rgb(7 26 51/95%) 0%,rgb(7 26 51/86%) 40%,rgb(7 26 51/74%) 66%,rgb(7 26 51/14%) 100%)}}
@media(max-width:767px){.fp-band{height:60px}}
@media(max-width:760px){.fp-hero{height:540px;background:#0b2849}.fp-hero img{top:auto;bottom:0;height:236px;object-position:center 56%}.fp-hero::after{background:linear-gradient(180deg,#0b2849 0%,#0b2849 calc(100% - 236px),rgb(11 40 73/78%) calc(100% - 170px),rgb(11 40 73/0%) calc(100% - 118px))}}
@media(max-width:720px){.fp-hero{height:589px}}
@media(max-width:700px){.fp-head{height:122px}}
@media(max-width:526px){.fp-hero{height:580px}}
@media(max-width:481px){.fp-hero{height:605px}}
@media(max-width:460px){.fp-band{height:75px}}
@media(max-width:439px){.fp-band{height:96px}}
@media(max-width:371px){.fp-hero{height:625px}}
@media(max-width:323px){.fp-hero{height:660px}}
html[data-high-contrast=true] :is(.fp-head,.fp-band,.fp-hero){background:#000}
html.accessibility-light-background :is(.fp-band,.fp-hero){background:#fff}
html.accessibility-light-background .fp-hero img,html.accessibility-light-background .fp-hero::after{display:none}
html.accessibility-grayscale{filter:grayscale(1)}
html.accessibility-negative-contrast{background:#fff;filter:invert(1) hue-rotate(180deg)}
html.accessibility-negative-contrast .fp-hero img{filter:invert(1) hue-rotate(180deg)}
html[data-high-contrast=true] .fp-hero img,html[data-high-contrast=true] .fp-hero::after{display:none}
`.replaceAll('\n', '')

export const FIRST_PAINT = `<!--first-paint--><style>${css}</style><div aria-hidden="true"><div class="fp-head"></div><div class="fp-band"></div><div class="fp-hero"><picture><source media="(max-width: 760px)" srcset="/assets/hero/getafe-shoreline-tall-v1.webp"><img src="/assets/hero/getafe-shoreline-wide-v1.webp" alt="" fetchpriority="high" decoding="sync"></picture></div></div><!--/first-paint-->`

export function addFirstPaint(html) {
  const empty = '<div id="root"></div>'
  if (html.split(empty).length !== 2) throw new Error('The page root was not found in the built document.')
  return html.replace(empty, () => `<div id="root">${FIRST_PAINT}</div>`)
}
