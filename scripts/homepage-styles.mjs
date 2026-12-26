// The main stylesheet serves every page, and the homepage needs a small part of
// it. This makes that part: the same rules in the same order, without those that
// name a class or id the homepage's code never mentions. Other pages keep using
// the whole file (see src/fullStyles.js).
import postcss from 'postcss'

// Every name the code could use. `is-${state}` leaves the piece "is-", so a
// piece that ends or starts with a dash stands for any name built from it.
export function namesInCode(code) {
  const names = new Set(code.match(/[A-Za-z_][\w-]*/g))
  const starts = [...names].filter(name => name.endsWith('-') && name.length > 2)
  const ends = [...new Set([...code.matchAll(/[}"'`]([-_]{1,2}[A-Za-z][\w-]*)/g)].map(match => match[1]))]
  const known = new Map()
  return name => {
    if (!known.has(name)) known.set(name, names.has(name) || starts.some(part => name.startsWith(part)) || ends.some(part => name.endsWith(part)))
    return known.get(name)
  }
}

function splitSelectors(text) {
  const parts = ['']
  let depth = 0
  for (const character of text) {
    if ('(['.includes(character)) depth++
    if (')]'.includes(character)) depth--
    if (character === ',' && depth === 0) parts.push('')
    else parts[parts.length - 1] += character
  }
  return parts
}

// False only when the selector certainly matches nothing on the homepage.
export function couldMatch(selector, isUsed) {
  if (selector.includes('\\')) return true
  let plain = ''
  for (let index = 0; index < selector.length; index++) {
    const open = selector[index]
    if (open !== '(' && open !== '[') { plain += open; continue }
    const start = index + 1
    for (let depth = 1; depth && ++index < selector.length;) {
      if (selector[index] === open) depth++
      if (selector[index] === (open === '(' ? ')' : ']')) depth--
    }
    if (open === '(' && /:(?:is|where)$/.test(plain)
      && !splitSelectors(selector.slice(start, index)).some(part => couldMatch(part, isUsed))) return false
    plain += ' '
  }
  return [...plain.matchAll(/[.#]([\w-]+)/g)].every(match => isUsed(match[1]))
}

export function homepageStyles(css, code) {
  const root = postcss.parse(css)
  const isUsed = namesInCode(code)
  root.walkRules(rule => {
    if (/keyframes$/i.test(rule.parent.name || '') || rule.parent.type === 'rule') return
    const selectors = splitSelectors(rule.selector).filter(selector => couldMatch(selector, isUsed))
    if (!selectors.length) rule.remove()
    else rule.selector = selectors.join(',')
  })
  const removeEmpty = parent => parent.each(node => {
    if (node.type !== 'atrule' || !node.nodes) return
    removeEmpty(node)
    // An empty layer still sets the order of the layers.
    if (!node.nodes.length && node.name !== 'layer') node.remove()
  })
  removeEmpty(root)
  const animations = new Set()
  root.walkDecls(/animation|^--/, declaration => { declaration.value.match(/[\w-]+/g)?.forEach(name => animations.add(name)) })
  root.walkAtRules(/keyframes$/i, rule => { if (!animations.has(rule.params) && !code.includes(rule.params)) rule.remove() })
  return root.toString()
}
