import { Fragment } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { answerParts, linkNamedSource } from './assistantLinks.js'

// The assistant is prompted for a small Markdown subset: short lists, bold
// lead-ins, and links to its sources. Rendering it as React elements keeps the
// formatting without a Markdown dependency and without ever building HTML,
// so model output can never inject markup.

// The arrow stays on the line of the last linked word.
function SourceLink({ text, source }) {
  const cut = text.lastIndexOf(' ') + 1
  return <a className="resident-ai-link" href={source.url} target="_blank" rel="noreferrer noopener" title={source.title}>{text.slice(0, cut)}<span className="resident-ai-link-end">{text.slice(cut)}<ArrowUpRight aria-hidden="true" /></span></a>
}

// Until the sources arrive with the finished answer, linked words are plain
// text and markers are not shown.
function inlineParts(parts, keyPrefix, sources, onCitation) {
  return parts.map((part, index) => {
    const key = `${keyPrefix}-${index}`
    if (part.type === 'bold') return <strong key={key}>{inlineParts(part.parts, key, sources, onCitation)}</strong>
    const source = part.number && sources?.[part.number - 1]
    if (part.type === 'link' && source) return <SourceLink key={key} text={part.text} source={source} />
    if (part.type === 'marker') return source ? <button type="button" key={key} className="resident-ai-citation" onClick={() => onCitation(part.number)} aria-label={`Open source ${part.number}`}>{part.number}</button> : null
    return <Fragment key={key}>{part.text}</Fragment>
  })
}

// Groups consecutive list items so they render as one list.
function blocks(text) {
  const result = []
  let gap = false
  for (const rawLine of String(text).split('\n')) {
    const line = rawLine.trimEnd()
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/)
    const numbered = line.match(/^\s*(\d+)[.)]\s+(.*)$/)
    if (bullet || numbered) {
      const kind = bullet ? 'ul' : 'ol'
      const content = bullet ? bullet[1] : numbered[2]
      const last = result.at(-1)
      gap = false
      if (last?.kind === kind) last.items.push(content)
      else result.push({ kind, items: [content] })
      continue
    }
    if (!line.trim()) { gap = true; continue }
    const last = result.at(-1)
    // A wrapped sentence belongs to the paragraph above it; a blank line starts
    // a new one.
    if (last?.kind === 'p' && !gap) last.items.push(line)
    else result.push({ kind: 'p', items: [line] })
    gap = false
  }
  return result
}

export default function AssistantMessage({ text, sources, onCitation }) {
  const parsed = blocks(linkNamedSource(text, sources))
  const inline = (line, key) => inlineParts(answerParts(line), key, sources, onCitation)
  if (!parsed.length) return null
  return parsed.map((block, index) => {
    if (block.kind === 'p') return <p key={index}>{inline(block.items.join(' '), `p${index}`)}</p>
    const List = block.kind === 'ul' ? 'ul' : 'ol'
    return (
      <List key={index} className="resident-ai-list">
        {block.items.map((item, itemIndex) => <li key={itemIndex}>{inline(item, `l${index}-${itemIndex}`)}</li>)}
      </List>
    )
  })
}
