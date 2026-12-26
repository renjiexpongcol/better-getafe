import { LEGACY_REDIRECTS } from '../../../src/legacyRedirects.js';
import { isKnownRoute } from './homepageMetadata.js';

// Search engines treat every address as its own page. These rules send each
// extra spelling of an address to the single one that should be indexed.
const MOVED = new Map(LEGACY_REDIRECTS);
const MOVED_RECORDS = [
  [/^\/info\/officials\/([^/]+)$/, '/officials/$1'],
  [/^\/services\/barangays\/([^/]+(?:\/officials?(?:\/[^/]+)?)?)$/, '/barangays/$1'],
  [/^\/services\/offices\/([^/]+)$/, '/departments/$1'],
];

const moved = pathname => {
  if (MOVED.has(pathname)) return MOVED.get(pathname);
  const rule = MOVED_RECORDS.find(([pattern]) => pattern.test(pathname));
  return rule ? pathname.replace(rule[0], rule[1]) : null;
};

// Returns the preferred address, or null when the page should be served as is.
// Only addresses this site knows are returned, so a crafted path can never
// send a visitor to another website.
export function preferredPath(pathname) {
  const tidy = pathname.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1');
  // Record names keep their letter case; the section in front of them does not.
  const lowered = [tidy.replace(/^\/[^/]+/, section => section.toLowerCase()), tidy.toLowerCase()];
  for (const candidate of [tidy, ...lowered]) {
    const target = moved(candidate);
    if (target) return target;
    if (isKnownRoute(candidate)) return candidate === pathname ? null : candidate;
  }
  return null;
}

// Whether two paths name the same page, however their characters are encoded.
export function samePath(left, right) {
  try { return decodeURIComponent(left) === decodeURIComponent(right); } catch { return left === right; }
}
