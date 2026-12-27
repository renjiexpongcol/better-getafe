import { useEffect, useState } from 'react';
import { matchPath, useLocation } from 'react-router-dom';
import { routeTitles } from '../routes';
import { usePublicConfig } from '../context/PublicConfig';
import { ROUTE_SEO, SITE_NAME, breadcrumbList, breadcrumbTrail, isKnownRoute, siteGraph } from '../seo/siteMetadata';

// The server names a detail page after its record (a barangay, destination or
// article). Keep that title and canonical while the visitor is still on it.
const servedPath = typeof window === 'undefined' ? '' : window.location.pathname;
const servedTitle = typeof document === 'undefined' ? '' : document.head.querySelector('title[data-seo-record]')?.textContent || '';
const servedCanonicalPath = (() => {
  try { return servedTitle ? new URL(document.head.querySelector('link[rel="canonical"]').href).pathname : ''; } catch { return ''; }
})();

export default function PageTitleManager() {
  const { pathname } = useLocation();
  const settings = usePublicConfig();
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    const privatePage = /^\/(auth|app|admin)(\/|$)/.test(pathname);
    const setMeta = (attribute, key, value) => {
      let element = document.head.querySelector(`meta[${attribute}="${key}"]`);
      if (!element) { element = document.createElement('meta'); element.setAttribute(attribute, key); document.head.appendChild(element); }
      element.content = value;
      element.dataset.seo = 'true';
    };
    // An unknown path is a 404. Leaving the server's noindex in place keeps
    // search engines from indexing unlimited soft-404 duplicates.
    const unknownPage = !privatePage && !isKnownRoute(pathname);
    const noindex = privatePage || unknownPage;
    setMeta('name', 'robots', noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1');

    let origin = window.location.origin;
    try { const configured = new URL(settings['general.url']); if (['https:', 'http:'].includes(configured.protocol) && !configured.username && !configured.password) origin = configured.origin; } catch { /* Use the current public origin. */ }

    // The server already rendered this route's metadata. Replacing it on a
    // client-side navigation keeps the canonical and sharing tags in step.
    const seo = ROUTE_SEO[pathname];
    const brand = settings['general.name'] || 'Getafe';
    const title = pathname === '/'
      ? `${SITE_NAME} | Municipality of Getafe, Bohol, Philippines`
      : seo ? `${seo.title} | ${brand}, Bohol` : null;
    const description = seo ? seo.description : null;
    const canonicalHref = origin + (pathname === servedPath && servedCanonicalPath || pathname);
    const image = origin + '/assets/Getafe_Bohol_1.jpg';
    const imageAlt = 'Getafe, Bohol - Municipality of Getafe';

    // A page that must not be indexed must not claim a canonical URL either.
    let canonical = document.head.querySelector('link[rel="canonical"]');
    if (noindex) {
      canonical?.remove();
      canonical = null;
    } else {
      if (!canonical) { canonical = document.createElement('link'); canonical.rel = 'canonical'; document.head.appendChild(canonical); }
      canonical.href = canonicalHref;
    }

    if (title && description && !noindex) {
      document.title = title;
      setMeta('name', 'description', description);
      setMeta('name', 'twitter:card', 'summary_large_image');
      setMeta('name', 'twitter:title', title);
      setMeta('name', 'twitter:description', description);
      setMeta('name', 'twitter:image', image);
      setMeta('name', 'twitter:image:alt', imageAlt);
      setMeta('property', 'og:title', title);
      setMeta('property', 'og:description', description);
      setMeta('property', 'og:site_name', SITE_NAME);
      setMeta('property', 'og:type', 'website');
      setMeta('property', 'og:url', canonicalHref);
      setMeta('property', 'og:image', image);
      setMeta('property', 'og:image:alt', imageAlt);
    }

    // One graph on a stable @id, replaced in place, so no page ever carries a
    // second conflicting Organization or WebSite declaration.
    const previous = document.head.querySelector('script[type="application/ld+json"][data-seo]');
    if (previous) previous.remove();
    if (!noindex) {
      const graph = siteGraph(origin, settings);
      if (title && description) {
        graph.push({
          '@type': 'WebPage',
          '@id': `${canonicalHref}#webpage`,
          url: canonicalHref,
          name: title,
          description,
          isPartOf: { '@id': `${origin}/#website` },
          about: { '@id': `${origin}/#organization` },
          inLanguage: settings['general.locale'] || 'en-PH',
        });
        if (pathname !== '/' && ROUTE_SEO[pathname]) graph.push(breadcrumbList(origin, breadcrumbTrail(pathname)));
      }
      const structured = document.createElement('script');
      structured.type = 'application/ld+json';
      structured.dataset.seo = 'true';
      structured.textContent = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph });
      document.head.appendChild(structured);
    }
    return undefined;
  }, [pathname, settings]);

  useEffect(() => {
    // Error views own their title because resource errors can occur on valid
    // routes that otherwise have a different page title.
    if (document.querySelector('.route-status-page h1')) return;
    // A route with curated SEO metadata already set its own document title.
    if (pathname === '/' || ROUTE_SEO[pathname]) {
      setAnnouncement(ROUTE_SEO[pathname]?.title || 'Home');
      return;
    }
    if (servedTitle && pathname === servedPath) {
      document.title = servedTitle;
      setAnnouncement(servedTitle);
      return;
    }
    const dynamicTitle = Object.entries(routeTitles).find(([pattern]) => pattern.includes(':') && matchPath({ path: pattern, end: true }, pathname))?.[1];
    const title = routeTitles[pathname] || dynamicTitle || 'Page not found';
    document.title = `${settings['general.name'] || 'Getafe'} | ${title}`;
    setAnnouncement(title);
  }, [pathname, settings['general.name']]);

  return <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</span>;
}
