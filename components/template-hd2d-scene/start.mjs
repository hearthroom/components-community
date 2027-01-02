// node start.mjs my-scene   Makes a folder an AI can build an HD-2D scene in. Then: cd my-scene && npm install
import { cpSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const kit = fileURLToPath(new URL('./.author/kit/', import.meta.url)), name = process.argv[2];
if (!name) { console.error('Give the new folder a name: node start.mjs my-scene'); process.exit(1); }
const out = resolve(name);
if (existsSync(out)) { console.error(`${name} already exists. Choose another name.`); process.exit(1); }

cpSync(kit, out, { recursive: true, filter: (from) => basename(from) !== 'pages' });
// The pages go into one packed file, so the assistant meets each page at the step that needs it
// through step.mjs, instead of reading everything before it starts.
const pages = { walk: {} };
for (const file of readdirSync(join(kit, 'pages')).sort()) {
  const id = file.replace(/\.md$/, ''), text = readFileSync(join(kit, 'pages', file), 'utf8').replaceAll('\r\n', '\n');
  if (id === 'end' || id === 'first') pages.walk[id] = text; else pages[id] = text;
}
writeFileSync(join(out, 'step.pack'), gzipSync(JSON.stringify(pages)));
writeFileSync(join(out, 'package.json'), JSON.stringify({ private: true, type: 'module', dependencies: { three: '0.187.0' } }, null, 2) + '\n');
console.log(`Made ${name}. Next:\n  cd ${name}\n  npm install\n  node shot.mjs wide`);
