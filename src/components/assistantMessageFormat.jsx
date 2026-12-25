import { Fragment } from 'react'

// The assistant is prompted for a small Markdown subset: short lists, bold
// lead-ins, and citation markers. Rendering it as React elements keeps the
// formatting without a Markdown dependency and without ever building HTML,
// so model output can never inject markup.

const INLINE = /(\*\*[^*\n]+\*\*|\[\d+\])/g

// Splits one line into text, bold runs, and [1] citation chips.
function inlineParts(line, keyPrefix, onCitation) {
  return line.split(INLINE).filter(Boolean).map((piece, index) => {
    const key = `${keyPrefix}-${index}`
    if (/^\*\*[^*\n]+\*\*$/.test(piece)) return <strong key={key}>{piece.slice(2, -2)}</strong>
    const citation = piece.match(/^\[(\d+)\]$/)
    if (citation) {
      const number = Number(citation[1])
      return onCitation
        ? <button type="button" key={key} className="resident-ai-citation" onClick={() => onCitation(number)} aria-label={`Open source ${number}`}>{number}</button>
        : <sup key={key} className="resident-ai-citation-plain">{number}</sup>
    }
    return <Fragment key={key}>{piece}</Fragment>
  })
}

// Groups consecutive list items so they render as one list.
function blocks(text) {
  const result = []
  for (const rawLine of String(text).split('\n')) {
    const line = rawLine.trimEnd()
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/)
    const numbered = line.match(/^\s*(\d+)[.)]\s+(.*)$/)
    if (bullet || numbered) {
      const kind = bullet ? 'ul' : 'ol'
      const content = bullet ? bullet[1] : numbered[2]
      const last = result.at(-1)
      if (last?.kind === kind) last.items.push(content)
      else result.push({ kind, items: [content] })
      continue
    }
    if (!line.trim()) continue
    const last = result.at(-1)
    // A wrapped sentence belongs to the paragraph above it.
    if (last?.kind === 'p') last.items.push(line)
    else result.push({ kind: 'p', items: [line] })
  }
  return result
}

export default function AssistantMessage({ text, onCitation }) {
  const parsed = blocks(text)
  if (!parsed.length) return null
  return parsed.map((block, index) => {
    if (block.kind === 'p') return <p key={index}>{inlineParts(block.items.join(' '), `p${index}`, onCitation)}</p>
    const List = block.kind === 'ul' ? 'ul' : 'ol'
    return (
      <List key={index} className="resident-ai-list">
        {block.items.map((item, itemIndex) => <li key={itemIndex}>{inlineParts(item, `l${index}-${itemIndex}`, onCitation)}</li>)}
      </List>
    )
  })
}
