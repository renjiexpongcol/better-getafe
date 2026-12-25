// Deciding which sources a resident actually sees.
//
// Retrieval is deliberately broad: a loose token match pulls in anything that
// might help. That is right for finding an answer and wrong for attribution.
// "Are you an AI?" retrieves municipal offices because the words overlap, and
// listing them implies the portal was the authority for a question it never
// touched. Attribution has to come from the answer, not from the search.
//
// The signal used here is the model's own [n] markers in the finished text:
// the prompt requires a marker only where a supplied excerpt directly supports
// the claim, so a marker is the model stating it relied on that excerpt. No
// marker, no citation. Keyword overlap is never used to invent one.

// A citation may only point somewhere the resident can actually open: a portal
// path or an https page. Anything else is dropped rather than shown broken.
const validUrl = url => {
  const value = String(url || '').trim();
  if (!value) return '';
  // A leading // or /\ leaves the site: browsers read both as a host, so a
  // path like /\evil.example would navigate away from the portal.
  if (/^\/[/\\]/.test(value)) return '';
  if (value.startsWith('/')) return value.slice(0, 1000);
  return /^https:\/\/[^\s]+$/i.test(value) ? value.slice(0, 1000) : '';
};

// Source markers survive bold, brackets and list punctuation around them, and
// the model sometimes groups several: [1][2] or [1, 2].
const MARKER = /\[(\d+(?:\s*[,、]\s*\d+)*)\]/g;

// The words a marker links come first: [business permit][2]. A model sometimes
// writes the number as a link address, [business permit](2), which means the same.
const LINKED_MARKER = /(?:\[((?=[^\]]*\p{L})[^[\]\n]+)\]\s?)?\[(\d+(?:\s*[,、]\s*\d+)*)\]/gu;
const NUMBERED_LINK = /\[((?=[^\]]*\p{L})[^[\]\n]+)\]\(\s*(\d+)\s*\)/gu;

export function citedNumbers(answer) {
  const numbers = new Set();
  for (const match of String(answer || '').matchAll(MARKER)) {
    for (const part of match[1].split(/[,、]/)) {
      const value = Number(part.trim());
      if (Number.isInteger(value) && value > 0) numbers.add(value);
    }
  }
  return numbers;
}

// Returns the sources the answer actually relied on, renumbered so the markers
// left in the text keep pointing at the right entry, plus the rewritten text.
//
// `retrieved` is in the order the excerpts were given to the model, so index
// i + 1 is the number the model was told to use for it.
export function citationsForAnswer(answer, retrieved, { required = true } = {}) {
  const text = String(answer || '').replace(NUMBERED_LINK, '[$1][$2]');
  const pool = Array.isArray(retrieved) ? retrieved : [];
  const cited = citedNumbers(text);

  // A conversational answer cites nothing, and that is the correct outcome:
  // the sources section disappears entirely rather than showing a stale list.
  const chosen = [];
  const numbering = new Map();
  const seen = new Set();
  const take = index => {
    const source = pool[index];
    if (!source) return;
    const url = validUrl(source.url);
    // Two excerpts from one page are one citation; the resident gets one link.
    if (!url || !source.title || seen.has(url)) {
      if (url && seen.has(url)) numbering.set(index + 1, chosen.findIndex(item => item.url === url) + 1);
      return;
    }
    seen.add(url);
    chosen.push({ title: String(source.title).slice(0, 300), url, type: source.type || '' });
    numbering.set(index + 1, chosen.length);
  };

  if (required) {
    for (const number of [...cited].sort((a, b) => a - b)) take(number - 1);
  } else {
    pool.forEach((_, index) => take(index));
  }

  // Renumber the markers so [3] still names the source it meant after the
  // uncited ones are gone, and drop any marker pointing at nothing.
  const retext = required
    ? text.replace(LINKED_MARKER, (whole, phrase, group) => {
      const mapped = group.split(/[,、]/)
        .map(part => numbering.get(Number(part.trim())))
        .filter(value => Number.isInteger(value) && value > 0);
      // Words whose source is gone stay in the sentence, without a link.
      if (!mapped.length) return phrase || '';
      return `${phrase ? `[${phrase}]` : ''}[${[...new Set(mapped)].join('][')}]`;
    }).replace(/[ \t]{2,}/g, ' ').replace(/ ([.,;:!?])/g, '$1')
    : text;

  return { text: retext, citations: chosen, hasRelevantSources: chosen.length > 0 };
}
