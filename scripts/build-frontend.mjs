// Set production mode before Vite loads the config and chooses React's build.
process.env.NODE_ENV = 'production';

const { build } = await import('vite');
await build();

// Vercel serves dist/index.html directly for the homepage, without the server
// that renders metadata, so the canonical address, structured data and readable
// text have to be in the built file. Every other page is rendered per request.
const { readFile, writeFile } = await import('node:fs/promises');
const { homepageMetadata } = await import('../server/src/services/homepageMetadata.js');
const { applyPageContent, createPageContent } = await import('../server/src/services/pageContent.js');
const origin = 'https://www.bettergetafe.app';
const document = new URL('../dist/index.html', import.meta.url);
const page = await createPageContent({ getNewsArticles: async () => [] })('/', origin);
await writeFile(document, applyPageContent(homepageMetadata(await readFile(document, 'utf8'), origin, {}, '/'), { pathname: '/', origin, page }));
