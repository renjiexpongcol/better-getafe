export const normalizeSearchTerm = value => String(value || '').trim().replace(/\s*&\s*/g, ' and ').replace(/\s+/g, ' ').toLocaleLowerCase('en-US')

export function resolveSearchTopic(query, suggestions) {
  const normalizedQuery = normalizeSearchTerm(query)
  return (suggestions?.terms || []).find(item => item.normalizedTerm === normalizedQuery) || null
}

export function canonicalSearchQuery(query, suggestions) {
  return resolveSearchTopic(query, suggestions)?.canonicalQuery || String(query || '').trim().replace(/\s+/g, ' ')
}

export function searchResultsPath(query) {
  const params = new URLSearchParams()
  params.set('q', String(query || '').trim().replace(/\s+/g, ' '))
  return `/search?${params.toString()}`
}
