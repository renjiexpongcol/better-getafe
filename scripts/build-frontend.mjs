// Set production mode before Vite loads the config and chooses React's build.
process.env.NODE_ENV = 'production';

const { build } = await import('vite');
const bundle = await build();

// Vercel serves dist/index.html directly for the homepage, without the server
// that renders metadata, so the canonical address, structured data and readable
// text have to be in the built file. Every other page is rendered per request.
const { readFile, writeFile } = await import('node:fs/promises');
const { homepageMetadata } = await import('../server/src/services/homepageMetadata.js');
const { addFirstPaint, deferStyles } = await import('./first-paint.mjs');
const { homepageStyles } = await import('./homepage-styles.mjs');
const { createHash } = await import('node:crypto');
const { applyPageContent, createPageContent } = await import('../server/src/services/pageContent.js');
const origin = 'https://www.bettergetafe.app';
const document = new URL('../dist/index.html', import.meta.url);
const page = await createPageContent({ getNewsArticles: async () => [] })('/', origin);
const html = applyPageContent(homepageMetadata(await readFile(document, 'utf8'), origin, {}, '/'), { pathname: '/', origin, page });

// The code for the homepage and the site header is in separate files that the
// browser would otherwise find only after running the main script. data-seo
// keeps these links off every other page, because the server removes those tags
// before rendering its own.
const chunks = new Map(bundle.output.filter(item => item.type === 'chunk').map(chunk => [chunk.fileName, chunk]));
const chunkFor = source => {
  const chunk = [...chunks.values()].find(item => item.facadeModuleId?.replaceAll('\\', '/').endsWith(source));
  if (!chunk) throw new Error(`${source} was not found in the build output.`);
  return chunk;
};
const scripts = new Set();
const styles = new Set();
const collect = chunk => {
  if (!chunk || scripts.has(chunk.fileName)) return;
  scripts.add(chunk.fileName);
  chunk.viteMetadata?.importedCss.forEach(file => styles.add(file));
  chunk.imports.forEach(file => collect(chunks.get(file)));
};
collect(chunkFor('/src/pages/home/Home.jsx'));
collect(chunkFor('/src/components/Header.jsx'));
// Every public page adds this stylesheet after it opens (see src/App.jsx).
const publicStyles = bundle.output.find(item => /^assets\/public-pages-[^/]+\.css$/.test(item.fileName));
if (!publicStyles) throw new Error('The public page styles were not found in the build output.');
styles.add(publicStyles.fileName);
const links = [
  ...[...styles].map(file => [file, 'rel="preload" as="style"']),
  ...[...scripts].map(file => [file, 'rel="modulepreload"']),
].filter(([file]) => !html.includes(`/${file}"`)).map(([file, kind]) => `<link ${kind} crossorigin href="/${file}" data-seo>`);

// The code that can run on the homepage: everything the site loads there, now or
// later, without the other pages.
const homepageCode = new Set();
const include = chunk => {
  if (!chunk || homepageCode.has(chunk)) return;
  if (/\/src\/pages\/(?!home\/Home\.jsx$)/.test(chunk.facadeModuleId?.replaceAll('\\', '/') || '')) return;
  homepageCode.add(chunk);
  [...chunk.imports, ...chunk.dynamicImports].forEach(file => include(chunks.get(file)));
};
include(chunkFor('/index.html'));
if (!homepageCode.has(chunkFor('/src/pages/home/Home.jsx'))) throw new Error('The homepage code was not found from the main script.');
const [mainStyles, ...others] = [...html.matchAll(/<link rel="stylesheet"[^>]*href="\/(assets\/index-[^"]+\.css)"/g)].map(match => match[1]);
if (!mainStyles || others.length) throw new Error('Expected one main stylesheet in the built page.');
const shortStyles = homepageStyles(
  await readFile(new URL(`../dist/${mainStyles}`, import.meta.url), 'utf8'),
  [html, ...[...homepageCode].map(chunk => chunk.code)].join('\n'),
);
const shortName = `assets/homepage-${createHash('sha256').update(shortStyles).digest('base64url').slice(0, 8)}.css`;
await writeFile(new URL(`../dist/${shortName}`, import.meta.url), shortStyles);

const prepared = deferStyles(html)
  .replaceAll(` href="/${mainStyles}"`, ` href="/${shortName}" data-full-style="/${mainStyles}"`)
  .replace('</head>', () => `${links.join('\n')}\n</head>`);
await writeFile(document, addFirstPaint(prepared));
