// The websites the assistant may search, and when. A question that names one of
// these agencies is searched on that agency's site only. Administrators choose
// among them in AI Management. Other public questions may use the wider web.

// `tested: false` marks sites that refused automated access when this list was
// written. They can be selected in AI Management but are not on by default.
//
// A "www." address covers only that site, and any other covers its subdomains
// too. DFA is limited because search also returns embassies whose requirements
// apply abroad. `blocked` addresses are left out of the search.
//
// Agency names are matched in the resident's question, so patterns avoid words
// with an everyday meaning ("pag-ibig" alone is simply "love").
const SITES = [
  { key: 'dilg', name: 'DILG', domains: ['dilg.gov.ph'], tested: true, topics: /\bdilg\b|interior and local government/i },
  { key: 'dti', name: 'DTI', domains: ['dti.gov.ph'], blocked: ['staging-bnrs.dti.gov.ph'], tested: true, topics: /\bdti\b|department of trade|\bbusiness name\b/i },
  { key: 'bir', name: 'BIR', domains: ['bir.gov.ph'], tested: true, topics: /\bbir\b|internal revenue|\btin (?:number|id|card)\b|tax identification|income tax/i },
  { key: 'sss', name: 'SSS', domains: ['sss.gov.ph'], tested: true, topics: /\bsss\b|social security/i },
  { key: 'philhealth', name: 'PhilHealth', domains: ['philhealth.gov.ph'], tested: true, topics: /\bphil ?health\b/i },
  { key: 'dswd', name: 'DSWD', domains: ['dswd.gov.ph'], tested: true, topics: /\bdswd\b|\b4ps\b|pantawid|department of social welfare/i },
  { key: 'nbi', name: 'NBI', domains: ['nbi.gov.ph'], tested: true, topics: /\bnbi\b|national bureau of investigation/i },
  { key: 'pagasa', name: 'PAGASA', domains: ['pagasa.dost.gov.ph'], tested: true, topics: /\bpagasa\b|weather bureau/i },
  { key: 'psa', name: 'PSA', domains: ['psa.gov.ph'], tested: false, topics: /\bpsa\b|philippine statistics|\bcenomar\b|\b(?:birth|marriage|death) certificate\b/i },
  { key: 'doh', name: 'DOH', domains: ['doh.gov.ph'], tested: false, topics: /\bdoh\b|department of health/i },
  { key: 'dfa', name: 'DFA', domains: ['www.dfa.gov.ph', 'consular.dfa.gov.ph', 'passport.gov.ph'], tested: false, topics: /\bdfa\b|\bpassports?\b|\bpasaporte\b|\bapostille\b/i },
  { key: 'lto', name: 'LTO', domains: ['lto.gov.ph'], tested: false, topics: /\blto\b|driver'?s? licen[cs]e|driving licen[cs]e|student permit|vehicle registration/i },
  { key: 'pagibig', name: 'Pag-IBIG', domains: ['pagibigfund.gov.ph'], tested: false, topics: /\bpag-?ibig (?:fund|loan|housing|mp2|number|id|member\w*|contribution\w*)\b|\bhdmf\b/i },
].map(site => Object.freeze(site));

export const GOVERNMENT_SITES = Object.freeze(SITES);
export const DEFAULT_SITE_KEYS = Object.freeze(SITES.filter(site => site.tested).map(site => site.key));
export const DEFAULT_DAILY_LIMIT = 50;

// Matters the Municipality itself decides. The portal is the only authority on
// these, whichever agency the question also mentions.
const LOCAL_MATTER = /\b(?:business|mayor'?s|building|occupancy|zoning|sanitary|tricycle) permit\b|\bcedula\b|community tax|real property tax|\bamilyar\b|\bbarangay\b|\bmunicipal(?:ity)?\b|\bmunisipyo\b|\bmunisipalidad\b/i;

// Local procedures and charges, where a wrong answer from another website could
// cost a resident money or a trip. Only the portal answers these.
const LOCAL_SERVICE = new RegExp([
  "\\b(?:business|mayor'?s|building|occupancy|zoning|sanitary|tricycle|fencing|electrical|demolition) permits?\\b",
  '\\b(?:permit|permiso|lisensya) (?:sa|para sa|ng|og|ug) (?:negosyo|pagnenegosyo|pagtatayo|pagtukod|gusali|tricycle|traysikel)\\b',
  '\\bcedula\\b|\\bsedula\\b|community tax|real property tax|\\bamilyar\\b|\\bbusiness tax',
  "\\b(?:barangay|mayor'?s) (?:clearances?|certificates?|certifications?|permits?|id)\\b",
  '\\b(?:clearance|sertipiko|certificate) (?:sa|ng|from the) barangay\\b',
].join('|'), 'i');
const LOCAL_CHARGE = /\b(?:fees?|charges?|tax(?:es)?|rental|bayad|bayarin|bayranan|singil|buwis|buhis)\b/i;
const LOCAL_PLACE = /\b(?:getafe|jetafe|municipal(?:ity)?|munisipyo|munisipalidad|barangay|local civil registrar)\b/i;

// Subjects a municipal assistant is expected to know about. Without this, any
// trivia question would use up the daily searches.
const PUBLIC_MATTER = /\b(?:getafe|jetafe|bohol(?:ano|anon)?|tagbilaran|philippines?|pilipinas|filipino|government|gobyerno|(?:vice[- ]?)?mayor|alkalde|governor|gobernador|congress(?:man|woman)?|senators?|president|pangulo|council(?:l?ors?)|konsehal|kagawad|kapitan|officials?|opisyal|municipal(?:ity)?|munisipyo|munisipalidad|barangay|province|probinsya|lalawigan|elections?|eleksyon|halalan|comelec|voters?|holidays?|national id|philsys|passports?|senior citizens?|pwd|solo parent|scholarships?|tesda|ched|republic act|ordinance|ordinansa|fiesta|pista|ferry|pier|tourist|island|isla|banacon)\b/i;

export function webSearchSettings(configuration) {
  const selected = Array.isArray(configuration?.webSearchSites) ? configuration.webSearchSites : DEFAULT_SITE_KEYS;
  const limit = Number(configuration?.webSearchDailyLimit);
  return {
    enabled: configuration?.webSearchEnabled === true,
    // On unless an administrator limits searches to the agencies above.
    wider: configuration?.webSearchWider !== false,
    sites: SITES.filter(site => selected.includes(site.key)),
    dailyLimit: Number.isInteger(limit) && limit > 0 ? limit : DEFAULT_DAILY_LIMIT,
  };
}

// The agencies a question is about. A short follow-up ("how much is it?")
// takes its subject from the question before it.
export function sitesForQuestion(question, history = [], sites = SITES) {
  const match = text => LOCAL_MATTER.test(text) ? null : sites.filter(site => site.topics.test(text));
  const current = match(String(question || ''));
  if (current === null || current.length) return current || [];
  if (String(question || '').trim().split(/\s+/).length > 8) return [];
  const previous = [...history].reverse().find(item => item?.role === 'user')?.content;
  return previous ? match(previous) || [] : [];
}

// Whether the wider web may be searched for a question: "no" for local
// procedures and charges, "yes" for a public matter, and "maybe" when the words
// alone do not tell. A short follow-up is read with the question before it.
export function widerWebScope(question, history = []) {
  const current = String(question || '').trim();
  const previous = current.split(/\s+/).length <= 8 ? [...history].reverse().find(item => item?.role === 'user')?.content : '';
  const text = `${previous || ''} ${current}`.replace(/[‘’]/g, "'");
  if (LOCAL_SERVICE.test(text) || (LOCAL_CHARGE.test(text) && LOCAL_PLACE.test(text))) return 'no';
  return PUBLIC_MATTER.test(text) || SITES.some(site => site.topics.test(text)) ? 'yes' : 'maybe';
}

// Removes contact details and long ID numbers before anything is searched.
export const redactPersonalDetails = text => String(text || '')
  .replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu, '[removed]')
  .replace(/\+?\d(?:[ ().-]{0,2}\d){8,}/g, '[removed]');

// Search lists PhilHealth's pages under a second address of the same server that
// browsers warn about. The same pages open normally on the main address.
const OFFICIAL_HOSTS = { 'www.wip.philhealth.gov.ph': 'www.philhealth.gov.ph' };
export const officialHost = host => OFFICIAL_HOSTS[host.toLowerCase()] || host.toLowerCase();

// An agency's test copy of its website can be out of date or simply wrong.
const TEST_HOST = /(?:^|[.-])(?:staging|stage|stg|uat|wip|dev|test|testing|sandbox|demo|beta)\d*(?=[.-])/;

// The approved site a page belongs to, or null.
export function siteForUrl(value, sites = SITES) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return null;
  const host = officialHost(url.hostname);
  if (TEST_HOST.test(host)) return null;
  return sites.find(site => site.domains.some(domain => host === domain || host === domain.replace(/^www\./, '') || host.endsWith(`.${domain}`))) || null;
}

// Pages anyone can post on are not a source for a public answer.
const OPEN_POSTING = ['facebook.com', 'fb.com', 'instagram.com', 'x.com', 'twitter.com', 'tiktok.com', 'youtube.com', 'reddit.com', 'quora.com', 'pinterest.com', 'medium.com', 'blogspot.com', 'wordpress.com', 'scribd.com', 'brainly.ph', 'brainly.com', 'coursehero.com'];
export const OPEN_POSTING_SITES = Object.freeze(OPEN_POSTING);

// How a page found on the wider web may be shown: as a government or a public
// website, or null when it may not be used.
export function publicPageType(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  const host = officialHost(url.hostname);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return null;
  if (!/\.[a-z]{2,}$/.test(host) || TEST_HOST.test(host) || OPEN_POSTING.some(site => host === site || host.endsWith(`.${site}`))) return null;
  return /(?:^|\.)gov\.ph$/.test(host) ? 'Government website' : 'Public website';
}
