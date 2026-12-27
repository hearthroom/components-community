// Node only. The caller supplies esbuild and the output directory. No build-time download.
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const addons = dirname(fileURLToPath(import.meta.resolve('three/addons/loaders/GLTFLoader.js')));
// r187's Zstd helper fetches its own data URI. Decode those same bundled bytes
// directly, because the card sandbox permits network access only to asset origins.
export function localZstd(source) {
  const request = 'fetch("data:application/wasm;base64,"+C).then(A=>A.arrayBuffer())';
  if (!source.includes(request)) throw new Error('Recheck the pinned Three.js Zstd helper');
  return source.replace(request, 'Promise.resolve(Uint8Array.from(atob(C),c=>c.charCodeAt(0)))');
}
const inlineZstd = {
  name: 'inline-zstd',
  setup(build) {
    build.onLoad({ filter: /zstddec[.]module[.]js$/ }, async ({path}) => ({
      contents: localZstd(await readFile(path, 'utf8')), loader: 'js'
    }));
  }
};

export async function buildDecoders(esbuild, outDir) {
  await mkdir(outDir, { recursive: true });
  // Scope the KTX2 addon to the engine supplied at mount. Never include a second Three.
  // The loader stringifies its worker entry points, so retain their identifiers.
  await esbuild.build({
    entryPoints: [join(addons, 'KTX2Loader.js')],
    outfile: join(outDir, 'ktx2.mjs'),
    platform: 'browser', format: 'iife', bundle: true, globalName: 'addon',
    external: ['three'], minifyWhitespace: true, plugins: [inlineZstd],
    define: { 'import.meta.url': 'baseURL' },
    banner: { js: `export function create(THREE, Worker, URL) {
      const baseURL = import.meta.url;
      const require = id => { if (id !== 'three') throw new Error(id); return THREE; };` },
    footer: { js: `return addon.KTX2Loader; }` }
  });
  for (const path of ['basis/basis_transcoder.js', 'basis/basis_transcoder.wasm', 'meshopt_decoder.module.js']) {
    await copyFile(join(addons,'../libs',path), join(outDir, path.split('/').pop()));
  }
}
