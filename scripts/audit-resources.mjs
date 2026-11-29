import fs from 'node:fs/promises';
import path from 'node:path';

const roots = ['api','server','src','apps','packages','services','scripts'];
const patterns = {
  timers: /\bset(?:Interval|Timeout)\s*\(/,
  listeners: /\.listen\s*\(/,
  filesystem: /(?:readFileSync|writeFileSync|mkdirSync|readdirSync)\s*\(/,
  schemaWrites: /(?:CREATE\s+(?:TABLE|INDEX|EXTENSION)|ALTER\s+TABLE)/i,
  cache: /(?:cacheService\.|cachedRequest\(|routeRequest\(|Cache-Control)/,
  outbound: /(?:\bfetch\s*\(|\.responses\.create\(|\.embeddings\.create\()/,
  pagination: /(?:\bLIMIT\b|\boffset\b|\bcursor\b)/i,
};
const inventory = { capturedAt: new Date().toISOString(), files: 0, bytes: 0, findings: Object.fromEntries(Object.keys(patterns).map(key => [key, []])) };
async function walk(directory) {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    if (['node_modules','dist','.git','build','coverage'].includes(entry.name)) continue;
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) await walk(filename);
    else if (/\.(?:[cm]?js|jsx|tsx|ts)$/.test(entry.name)) {
      const source = await fs.readFile(filename, 'utf8');
      inventory.files++; inventory.bytes += Buffer.byteLength(source);
      source.split(/\r?\n/).forEach((line, index) => {
        for (const [kind, pattern] of Object.entries(patterns)) if (pattern.test(line)) inventory.findings[kind].push({ file: filename.replaceAll('\\','/'), line: index + 1 });
      });
    }
  }
}
for (const root of roots) await walk(root);
await fs.mkdir('artifacts/resource-audit', { recursive: true });
await fs.writeFile('artifacts/resource-audit/inventory.json', JSON.stringify(inventory, null, 2));
console.log(JSON.stringify({ files: inventory.files, bytes: inventory.bytes, findings: Object.fromEntries(Object.entries(inventory.findings).map(([kind, rows]) => [kind, rows.length])) }));
