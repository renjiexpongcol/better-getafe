const monthFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit' });

export function publicationMonth(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '';
  const parts = Object.fromEntries(monthFormatter.formatToParts(date).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}`;
}

export function resolutionArchives(items, now = new Date()) {
  const counts = new Map();
  for (const item of items) {
    if (item.content_type !== 'resolution' || item.status !== 'published' || !item.published_at || new Date(item.published_at) > now) continue;
    const month = publicationMonth(item.published_at);
    if (month) counts.set(month, (counts.get(month) || 0) + 1);
  }
  return [...counts].sort(([a], [b]) => b.localeCompare(a)).map(([month, count]) => ({ month, count }));
}
