// Finds the citations in an answer and the words each one should link.
//
// The assistant is asked to write "[business permit][2]": the words to link and
// the number of the source. Answers from government websites, and any reply that
// forgets, carry only "[2]" after a fact, so the last few words before the
// number are linked instead. Links are only ever built from the source list the
// server sent, never from an address in the answer.

const WORD = String.raw`[₱$]?[\p{L}\p{N}]+(?:[.,:'’&/@-]+[\p{L}\p{N}]+)*`
const TOKENS = new RegExp([
  String.raw`\[(?<phrase>(?=[^\]]*\p{L})[^\[\]\n]+)\]\s?\[(?<phraseSource>\d+)\]`,
  String.raw`\*\*(?<boldTail>[^*\n]+)\*\*(?<boldEnd>[.,;:!?]?)\s*\[(?<boldSource>\d+)\]`,
  String.raw`\*\*(?<bold>[^*\n]+)\*\*`,
  String.raw`(?<tail>${WORD}(?: ${WORD}){0,3})(?<tailEnd>[.,;:!?)]*)\s*\[(?<tailSource>\d+)\]`,
  String.raw`\[(?<marker>\d+)\]`,
  // A citation still arriving: show its words, not the bracket.
  String.raw`\[(?<partial>[^\[\]\n]*)\]?(?:\[\d*)?$`,
].join('|'), 'gu')

// A link starts after the last of these, so "through the SSS website" links
// "SSS website". English, Filipino and Cebuano.
const LEAD_WORDS = new Set(['a', 'an', 'the', 'to', 'at', 'in', 'on', 'for', 'from', 'with', 'by', 'through', 'is', 'are', 'your', 'you', 'can', 'it',
  'ang', 'sa', 'ay', 'mga', 'para', 'mula', 'iyong', 'inyong', 'gikan', 'imong', 'kay'])

function splitLead(phrase) {
  const words = phrase.split(' ')
  const start = words.slice(0, -1).findLastIndex(word => LEAD_WORDS.has(word.toLocaleLowerCase())) + 1
  return [words.slice(0, start).join(' '), words.slice(start).join(' ')]
}

// Splits a line into { type: 'text' | 'link' | 'marker', text, number } and
// { type: 'bold', parts }.
export function answerParts(value) {
  const line = String(value).replace(/(\[\d+\])\s*,\s*(?=\[\d+\])/g, '$1')
  const parts = []
  const text = words => { if (words) parts.push({ type: 'text', text: words }) }
  let position = 0
  for (const match of line.matchAll(TOKENS)) {
    const found = match.groups
    text(line.slice(position, match.index))
    position = match.index + match[0].length
    if (found.phrase) parts.push({ type: 'link', text: found.phrase.replaceAll('**', ''), number: Number(found.phraseSource) })
    else if (found.boldTail) {
      parts.push({ type: 'bold', parts: [{ type: 'link', text: found.boldTail, number: Number(found.boldSource) }] })
      text(found.boldEnd)
    } else if (found.bold) parts.push({ type: 'bold', parts: answerParts(found.bold) })
    else if (found.tail) {
      const [lead, words] = splitLead(found.tail)
      text(lead && `${lead} `)
      parts.push({ type: 'link', text: words, number: Number(found.tailSource) })
      text(found.tailEnd)
    } else if (found.marker) parts.push({ type: 'marker', number: Number(found.marker) })
    else text(found.partial)
  }
  text(line.slice(position))
  return parts
}

// A written referral has no marker. When it names its source by title, that
// title becomes the link.
export function linkNamedSource(text, sources) {
  if (/\[\d+\]/.test(text)) return text
  for (const [index, source] of (sources || []).entries()) {
    if (source.title && text.includes(source.title)) return text.replace(source.title, () => `[${source.title}][${index + 1}]`)
  }
  return text
}

// The answer as someone would say or paste it: no brackets, numbers or stars.
export function plainAnswer(text) {
  return String(text).replace(/\[((?=[^\]]*\p{L})[^[\]\n]+)\]\s?\[\d+\]/gu, '$1').replace(/\s*\[\d+\]/g, '').replaceAll('**', '')
}
