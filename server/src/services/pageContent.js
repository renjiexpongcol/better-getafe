import { articlePath, breadcrumbList } from '../../../src/seo/siteMetadata.js';
import { articleNode, eventPlace, eventPriceLabel } from '../../../src/seo/articleStructuredData.js';
import { historyTimeline, overview } from '../../../src/data/getafe.js';
import { HELP_GROUPS } from '../../../src/data/helpQuestions.js';
import { SITE_NAME, metadataForPath } from './homepageMetadata.js';

// The portal is a client-rendered app, and many search and AI crawlers read
// only the delivered HTML. This module gives every public page its own title,
// description and readable text, taken from the same published records the page
// itself displays. Nothing here may contain unpublished or private data.

const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const json = value => JSON.stringify(value).replaceAll('<', '\\u003c');
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', ntilde: 'ñ', Ntilde: 'Ñ' };
const decode = text => text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);/gi, (match, name) => {
  if (name[0] !== '#') return ENTITIES[name] ?? match;
  const code = /^#x/i.test(name) ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
});

export function paragraphs(html) {
  return decode(String(html || '')
    .replace(/```(?:html)?/gi, '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<\/(?:p|div|li|h[1-6]|tr|blockquote|figcaption)\s*>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, ' '))
    .split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

const summary = (...sources) => {
  for (const source of sources) {
    const text = paragraphs(source).join(' ');
    if (text.length > 160) return `${text.slice(0, 157).replace(/\s+\S*$/, '')}…`;
    if (text) return text;
  }
  return '';
};
const iso = value => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : undefined;
};
const day = value => iso(value) && new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'long' }).format(new Date(value));
const count = value => Number(value).toLocaleString('en-PH');

const FACTS = [
  `Getafe, formerly spelled Jetafe, is a coastal municipality on the northern coast of the province of ${overview.province}, Philippines, in ${overview.region}.`,
  `It has ${overview.barangayCount} barangays and a population of ${count(overview.population2020)} in the 2020 census. Its postal code is ${overview.postalCode}.`,
  'The town is about 92 kilometers by road from Tagbilaran City, the capital of Bohol. It borders Buenavista and Talibon, and faces Cebu across the water.',
  'Getafe is known for the man-made mangrove forest on Banacon Island.',
];

const HISTORY = [
  'Getafe began as a small fishing village by the sea called Ambacon. The town was named after the hometown in Spain of its parish priests, Fray Valentin Garcia and Fray Lino Mateo.',
  ...historyTimeline.map(item => `${item.date}: ${item.text}`),
];

const SITE_LINKS = [
  ['/services', 'Municipal services'], ['/departments', 'Departments and offices'], ['/officials', 'Municipal officials'],
  ['/barangays', 'Barangays of Getafe'], ['/news', 'News and announcements'], ['/events', 'Events'],
  ['/discover', 'Discover Getafe: islands and destinations'], ['/emergency-hotlines', 'Emergency hotlines'],
  ['/weather', 'Weather in Getafe, Bohol'], ['/info/about', 'About Getafe, Bohol'],
  ['/help', 'Frequently asked questions'], ['/contact', 'Contact the municipality'],
];

const isPublished = (article, now = Date.now()) => article.status === 'published' && article.published_at && new Date(article.published_at).getTime() <= now && Boolean(article.slug);
const newest = (a, b) => new Date(b.published_at) - new Date(a.published_at);
const flagged = value => value === true || value === 1;

const breadcrumb = (origin, parentPath, parent, path, name) => breadcrumbList(origin, [[SITE_NAME, '/'], [parent, parentPath], [name, path]]);

function articlePage(article, origin, settings = {}) {
  const path = articlePath(article);
  const url = origin + path;
  const isEvent = path.startsWith('/events/');
  const description = summary(article.excerpt, article.content) || 'Published by the Municipality of Getafe, Bohol.';
  const image = article.featured_image ? `${origin}/api/news/${encodeURIComponent(article.slug)}?image=featured` : `${origin}/assets/Getafe_Bohol_1.jpg`;
  const start = isEvent ? iso(article.event_start_at) : undefined;
  const place = start ? eventPlace(article.event_location) : null;
  const price = start ? eventPriceLabel(article.event_price) : '';
  const performer = start ? String(article.event_performer || '').trim() : '';
  const node = articleNode(article, { origin, description, image, organizationName: settings['general.company'] || settings['general.name'] || undefined, language: settings['general.locale'] || undefined });
  const [parentPath, parent] = isEvent ? ['/events', 'Events'] : article.content_type === 'resolution' ? ['/resolutions', 'Resolutions'] : ['/news', 'News'];
  return {
    path, heading: article.title, description, image, type: 'article',
    text: [
      `Published ${day(article.published_at)} by the Municipality of Getafe, Bohol.`,
      ...(start ? [`Starts ${day(start)}.`] : []),
      ...(place ? [`Where: ${place.online ? place.url : place.address}.`] : []),
      ...(performer ? [`Performers or speakers: ${performer}.`] : []),
      ...(price ? [`${price}.`] : []),
      ...paragraphs(article.content),
    ],
    links: [[parentPath, `More ${parent.toLowerCase()} from Getafe, Bohol`]],
    graph: [node, breadcrumb(origin, parentPath, parent, path, article.title)],
  };
}

function barangayPage(item, origin) {
  const name = `Barangay ${item.name}`;
  const path = `/barangays/${encodeURIComponent(item.id)}`;
  const research = item.researchData || {};
  const population = research.psgcData?.populationData?.find(row => Number(row.year) === 2024)?.population;
  const facts = [
    `${name} is one of the ${overview.barangayCount} barangays of the Municipality of Getafe, Bohol, Philippines.`,
    ...(research.classification ? [`Classification: ${research.classification}.`] : []),
    ...(population ? [`Population in 2024: ${count(population)}.`] : []),
    ...(research.philAtlas?.population2020 ? [`Population in the 2020 census: ${count(research.philAtlas.population2020)}.`] : []),
    ...(research.philAtlas?.postalCode ? [`Postal code: ${research.philAtlas.postalCode}.`] : []),
  ];
  return {
    path, heading: `${name}, Getafe, Bohol`, title: name,
    description: summary(item.description) || `${facts[0]}${population ? ` Population in 2024: ${count(population)}.` : ''}`,
    text: [...facts, ...paragraphs(item.description), ...paragraphs(item.more_information)],
    links: [['/barangays', 'All barangays of Getafe']],
    graph: [breadcrumb(origin, '/barangays', 'Barangays of Getafe', path, name)],
  };
}

function departmentPage(item, origin) {
  const path = `/departments/${encodeURIComponent(item.slug)}`;
  return {
    path, heading: item.name, description: `${summary(item.shortDescription, item.description)} ${item.name}, Getafe, Bohol.`.trim(),
    text: [item.shortDescription, item.description, item.responsibilities, item.programs].flatMap(paragraphs),
    links: [['/departments', 'All departments and offices of Getafe']],
    graph: [breadcrumb(origin, '/departments', 'Departments & Offices', path, item.name)],
  };
}

function destinationPage(item, origin) {
  const path = `/discover/${encodeURIComponent(item.slug)}`;
  const description = summary(item.shortDescription, item.fullDescription) || `${item.title} in Getafe, Bohol, Philippines.`;
  return {
    path, heading: item.title, description,
    text: [...paragraphs(item.shortDescription), ...(item.location ? [`Location: ${item.location}`] : []), ...paragraphs(item.fullDescription)],
    links: [['/discover', 'More places to visit in Getafe, Bohol']],
    graph: [{ '@type': 'TouristAttraction', '@id': `${origin}${path}#place`, name: item.title, description, url: origin + path }, breadcrumb(origin, '/discover', 'Discover Getafe', path, item.title)],
  };
}

const slugOf = value => String(value || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

function officialPage(item, origin, path, parentPath, parent, place) {
  const name = item.name;
  const role = item.role || 'Official';
  return {
    path, heading: name, title: `${name}, ${role}`,
    description: `${name} is ${role} of ${place}. View the official profile.`,
    text: [`Office: ${role}, ${place}.`, ...paragraphs(item.biography)],
    links: [[parentPath, parent]],
    graph: [breadcrumb(origin, parentPath, parent, path, name)],
  };
}

// The pages kept under one barangay: its officials, services and statistics.
function barangaySectionPage(item, origin, path, title, description) {
  const parentPath = `/barangays/${encodeURIComponent(item.id)}`;
  return {
    path, heading: title, description, text: [description],
    links: [[parentPath, `Barangay ${item.name}`], ['/barangays', 'All barangays of Getafe']],
    graph: [breadcrumb(origin, parentPath, `Barangay ${item.name}`, path, title)],
  };
}

function broadcastPage(item, origin) {
  const path = `/live/${encodeURIComponent(item.slug)}`;
  const date = day(item.scheduled_at || item.started_at || item.created_at);
  return {
    path, heading: item.title, unlisted: item.visibility !== 'public',
    description: summary(item.description) || `${item.title}, a public broadcast from the Municipality of Getafe, Bohol.`,
    text: [...(date ? [`Broadcast date: ${date}.`] : []), ...paragraphs(item.description)],
    links: [['/live', 'All live broadcasts from Getafe']],
    graph: [breadcrumb(origin, '/live', 'Live Streaming', path, item.title)],
  };
}

const MISSING = Object.freeze({ missing: true });

// Lists are shared for a short time so a crawl does not query the database for
// each page. A record missing from a shared list is looked up again before the
// page is reported as not found, so something just published is never a 404.
export function createPageContent({ getNewsArticles, getBarangays, listDepartments, listDestinations, findLegacyDestination, getOfficials, listBroadcasts, ttlMs = 60_000, timeoutMs = 3_000 }) {
  const loaders = {
    news: async () => (await getNewsArticles()).filter(article => isPublished(article)).sort(newest),
    barangays: getBarangays,
    departments: () => listDepartments(),
    officials: async () => (await getOfficials()).items,
    broadcasts: () => listBroadcasts(),
    destinations: async () => (await listDestinations({ limit: 1000 })).items,
  };
  const saved = new Map();
  const load = (name, fresh = false) => {
    const entry = saved.get(name);
    if (entry && !fresh && entry.expires > Date.now()) return entry.promise;
    const promise = Promise.resolve().then(loaders[name]);
    saved.set(name, { promise, expires: Date.now() + ttlMs });
    promise.catch(() => { if (saved.get(name)?.promise === promise) saved.delete(name); });
    return promise;
  };
  const find = async (name, matches) => (await load(name)).find(matches) || (await load(name, true)).find(matches);

  const findBarangay = key => find('barangays', entry => [entry.id, entry.slug].some(value => value && String(value).toLowerCase() === key.toLowerCase()));

  async function barangaySection(pathname, origin) {
    const [, section, encoded, page, encodedOfficial] = pathname.match(/^\/(barangays|services\/barangay|data\/barangays)\/([^/]+)(?:\/(officials?)(?:\/([^/]+))?)?$/) || [];
    if (!section || (section === 'barangays') !== Boolean(page)) return null;
    let key, officialSlug;
    try { key = decodeURIComponent(encoded); officialSlug = encodedOfficial && decodeURIComponent(encodedOfficial); } catch { return MISSING; }
    const item = await findBarangay(key);
    if (!item) return MISSING;
    const name = `Barangay ${item.name}`;
    const place = `${name}, Getafe, Bohol`;
    const base = `/${section}/${encodeURIComponent(item.id)}`;
    if (section === 'services/barangay') return barangaySectionPage(item, origin, base, `${name} Services`, `Services published for ${place}, and how to reach the barangay office.`);
    if (section === 'data/barangays') return barangaySectionPage(item, origin, base, `${name} Statistics`, `Population and other published statistics for ${place}.`);
    if (!officialSlug) {
      return page === 'official'
        ? barangaySectionPage(item, origin, `${base}/official`, `Punong Barangay of ${item.name}`, `Profile and term of the Punong Barangay of ${place}.`)
        : barangaySectionPage(item, origin, `${base}/officials`, `${name} Officials`, `Directory of the barangay officials of ${place}.`);
    }
    if (page !== 'officials') return MISSING;
    const official = await find('officials', entry => entry.slug === officialSlug && entry.jurisdiction?.type === 'barangay' && [item.id, item.name].map(slugOf).includes(slugOf(entry.jurisdiction.id)))
      || (item.captain && slugOf(item.captain) === officialSlug ? { name: item.captain, role: 'Punong Barangay' } : null);
    return official ? officialPage(official, origin, `${base}/officials/${encodeURIComponent(officialSlug)}`, `${base}/officials`, `${name} Officials`, place) : MISSING;
  }

  async function record(pathname, origin, settings) {
    // Fixed pages such as /live/schedule are not records.
    if (metadataForPath(pathname)) return null;
    const underBarangay = await barangaySection(pathname, origin);
    if (underBarangay) return underBarangay;
    const match = pathname.match(/^\/(news|events|resolutions|barangays|departments|discover|tourism|officials|live)\/([^/]+)$/);
    if (!match) return null;
    const section = match[1];
    let key;
    try { key = decodeURIComponent(match[2]); } catch { return MISSING; }
    if (section === 'barangays') {
      const item = await findBarangay(key);
      return item ? barangayPage(item, origin) : MISSING;
    }
    if (section === 'departments') {
      const item = await find('departments', entry => entry.slug === key || entry.id === key);
      return item ? departmentPage(item, origin) : MISSING;
    }
    if (section === 'officials') {
      const item = await find('officials', entry => entry.slug === key);
      return item ? officialPage(item, origin, `/officials/${encodeURIComponent(item.slug)}`, '/officials', 'Municipal Officials', item.jurisdiction?.type === 'barangay' ? 'a barangay of Getafe, Bohol' : 'the Municipality of Getafe, Bohol') : MISSING;
    }
    if (section === 'live') {
      const item = await find('broadcasts', entry => entry.slug === key);
      return item ? broadcastPage(item, origin) : MISSING;
    }
    if (section === 'tourism') {
      const item = await findLegacyDestination(key);
      return item ? destinationPage(item, origin) : MISSING;
    }
    if (section === 'discover') {
      const item = await find('destinations', entry => entry.slug === key);
      return item ? destinationPage(item, origin) : MISSING;
    }
    const item = await find('news', entry => entry.slug === key || entry.id === key);
    return item && (section !== 'resolutions' || item.content_type === 'resolution') ? articlePage(item, origin, settings) : MISSING;
  }

  const articleLinks = async filter => (await load('news')).filter(filter).slice(0, 20).map(article => [articlePath(article), article.title, summary(article.excerpt)]);
  const lists = {
    '/': async () => ({ text: FACTS, links: await articleLinks(article => flagged(article.show_in_news)).then(items => items.slice(0, 6)).catch(() => []) }),
    '/info/about': async () => ({ text: FACTS, sections: [['History of Getafe', HISTORY]] }),
    '/help': async () => ({ sections: HELP_GROUPS.flatMap(group => group.items).map(item => [item.question, [...(item.answer || []), ...(item.steps || []), item.note].filter(Boolean)]) }),
    '/news': async () => ({ links: await articleLinks(article => flagged(article.show_in_news)) }),
    '/events': async () => ({ links: await articleLinks(article => flagged(article.show_in_events)) }),
    '/resolutions': async () => ({ links: await articleLinks(article => article.content_type === 'resolution') }),
    '/barangays': async () => ({ links: (await load('barangays')).map(item => [`/barangays/${encodeURIComponent(item.id)}`, `Barangay ${item.name}`]) }),
    '/departments': async () => ({ links: (await load('departments')).filter(item => item.slug).map(item => [`/departments/${encodeURIComponent(item.slug)}`, item.name, item.shortDescription]) }),
    '/discover': async () => ({ links: (await load('destinations')).filter(item => item.slug).map(item => [`/discover/${encodeURIComponent(item.slug)}`, item.title, summary(item.shortDescription)]) }),
  };

  return async function pageContent(pathname, origin, settings = {}) {
    const work = Object.hasOwn(lists, pathname) ? lists[pathname]() : record(pathname, origin, settings);
    let timer;
    const timeout = new Promise(resolve => { timer = setTimeout(resolve, timeoutMs, null); });
    // A slow or unavailable database must never stop the page itself.
    try { return await Promise.race([work, timeout]); } catch { return null; } finally { clearTimeout(timer); }
  };
}

const setTag = (html, attribute, key, value) => html.replace(new RegExp(`(<meta ${attribute}="${key}" content=")[^"]*(" data-seo>)`), (_, before, after) => before + escape(value) + after);

// Expects a document already rendered by homepageMetadata.
export function applyPageContent(html, { pathname, origin, settings = {}, page = null }) {
  if (page?.missing) {
    return setTag(html, 'name', 'robots', 'noindex, nofollow')
      .replace(/<link rel="canonical"[^>]*data-seo>\n?/, '').replace(/<meta property="og:url"[^>]*data-seo>\n?/, '')
      .replace(/<noscript>[\s\S]*?<\/noscript>/, '<noscript><h1>Page not found</h1><p><a href="/">Go to the Better Getafe homepage</a></p></noscript>');
  }
  const route = metadataForPath(pathname, settings);
  if (!route && !page) return html;
  // A broadcast shared by link only opens for its visitors but stays out of search.
  let result = page?.unlisted ? setTag(html, 'name', 'robots', 'noindex, nofollow') : html;
  if (page?.heading) {
    const title = `${page.title || page.heading} | ${settings['general.name'] || 'Getafe'}, Bohol`;
    // data-seo-record tells the client this title belongs to the loaded record.
    result = result.replace(/<title data-seo>[^<]*<\/title>/, () => `<title data-seo data-seo-record>${escape(title)}</title>`);
    for (const [attribute, key, value] of [['property', 'og:title', title], ['name', 'twitter:title', title], ['name', 'description', page.description], ['property', 'og:description', page.description], ['name', 'twitter:description', page.description], ['property', 'og:url', origin + page.path], ['property', 'og:type', page.type || 'website'], ...(page.image ? [['property', 'og:image', page.image], ['name', 'twitter:image', page.image]] : [])]) result = setTag(result, attribute, key, value);
    result = result.replace(/<link rel="canonical" href="[^"]*" data-seo>/, () => `<link rel="canonical" href="${escape(origin + page.path)}" data-seo>`)
      .replace(/(<script type="application\/ld\+json"[^>]*>)([\s\S]*?)(<\/script>)/, (_, open, body, close) => {
        const data = JSON.parse(body);
        data['@graph'].push(...page.graph);
        return open + json(data) + close;
      });
  }
  const heading = page?.heading || (pathname === '/' ? 'Getafe, Bohol, Philippines' : route.title.split(' | ')[0]);
  const text = page?.heading ? page.text : [route.description, ...(page?.text || [])];
  const list = links => `<ul>${links.map(([href, label, note]) => `<li><a href="${escape(href)}">${escape(label)}</a>${note ? ` - ${escape(note)}` : ''}</li>`).join('')}</ul>`;
  const body = [
    `<h1>${escape(heading)}</h1>`,
    ...text.filter(Boolean).map(line => `<p>${escape(line)}</p>`),
    ...(page?.sections || []).map(([question, answers]) => `<h2>${escape(question)}</h2>${answers.map(line => `<p>${escape(line)}</p>`).join('')}`),
    page?.links?.length ? list(page.links) : '',
    `<h2>${SITE_NAME}: information about Getafe, Bohol</h2>${list(SITE_LINKS)}`,
  ].join('\n');
  return result.replace(/<noscript>[\s\S]*?<\/noscript>/, () => `<noscript>\n${body}\n</noscript>`);
}
