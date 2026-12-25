// Who holds office, read from the published officials directory when asked. It
// is read live, not indexed, so a change of mayor shows up straight away.
const OFFICIALS_TOPIC = /\b(?:vice[- ]?mayor|mayor(?!'?s permit)|alkalde|bise[- ]?alkalde|council(?:l?or|ors|lors|man|men|women)?|konsehal(?:es)?|kagawad|sangguniang bayan|sb members?|officials?|opisyal(?:es)?|punong barangay|barangay captain|kapitan|abc president)\b/i;
const BARANGAY_TOPIC = /\b(?:barangay|kapitan|kagawad)\b/i;
const MAX_LENGTH = 6000;

const year = value => String(value || '').match(/^\d{4}/)?.[0] || '';
const plain = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function line({ name, role, position, jurisdiction, term }) {
  const place = jurisdiction.type === 'barangay' && jurisdiction.id ? `, Barangay ${jurisdiction.id.replaceAll('-', ' ')}` : '';
  const years = [year(term.start), year(term.end)].filter(Boolean).join(' to ');
  const status = { current: 'current', previous: 'former, no longer in office', future: 'has not taken office yet' }[term.status];
  const details = [status, years && `term ${years}`].filter(Boolean).join('; ');
  return `${role || position.name}${place}: ${name}${details ? ` (${details})` : ''}`;
}

export function officialsExcerpt(question, items) {
  const asked = ` ${plain(question)} `;
  const barangay = BARANGAY_TOPIC.test(question);
  const chosen = items.filter(item => item.name && (barangay
    ? item.jurisdiction.type === 'barangay' && (item.position.slug === 'punong-barangay' || asked.includes(` ${plain(item.jurisdiction.id)} `))
    : item.jurisdiction.type === 'municipal'));
  return chosen.map(line).join('\n').slice(0, MAX_LENGTH);
}

export async function publishedOfficials(question) {
  if (!OFFICIALS_TOPIC.test(question)) return [];
  try {
    // Loaded only for these questions, which most conversations never ask.
    const [{ getOfficials }, { getOfficialDirectory }, { sanitizeOfficials }, { toPublicOfficialsDirectory }] = await Promise.all([
      import('../repositories/officialsRepository.js'), import('../repositories/governmentOfficialsRepository.js'), import('./sanitizeHtml.js'), import('./publicApiDtos.js'),
    ]);
    const { items } = toPublicOfficialsDirectory(await getOfficialDirectory(sanitizeOfficials(await getOfficials()) || {}));
    const text = officialsExcerpt(question, items);
    return text ? [{ title: 'Municipal Officials', url: '/officials', type: 'Published officials directory', text, sourceKey: 'municipal_officials' }] : [];
  } catch (error) {
    console.warn(JSON.stringify({ event: 'ai_assistant_officials_unavailable', code: error?.code || 'DATABASE_ERROR' }));
    return [];
  }
}
