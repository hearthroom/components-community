// From the repository root, after npm ci and npm i --no-save esbuild@0.28.2:
// node components/three-assets/build.mjs
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { includeNotices } from './attribution.mjs';
import * as THREE from 'three';

const dir = fileURLToPath(new URL('.', import.meta.url));

export async function build(esbuild) {
  const { buildDecoders } = await import('./src/model/build.mjs');
  const out = join(dir, 'dist/decoders');
  await mkdir(out, { recursive: true });
  await buildDecoders(esbuild, out);
  // GLTFLoader extends THREE.Loader at module evaluation time. Evaluate the
  // loader in a factory per host namespace instead of embedding another Three.
  const model = await esbuild.build({
    entryPoints: [join(dir, 'src/model/index.mjs')],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'modelAPI',
    platform: 'browser',
    target: 'es2022',
    plugins: [
      {
        name: 'share-engine',
        setup(b) {
          b.onResolve({ filter: /^three$/ }, () => ({ path: 'three', namespace: 'host' }));
          b.onLoad({ filter: /.*/, namespace: 'host' }, () => ({
            contents: Object.keys(THREE)
              .map((key) => 'export const ' + key + '=hostTHREE.' + key)
              .join('\n'),
          }));
        },
      },
    ],
  });
  const factory = `
    const modules=new WeakMap();
    function init(hostTHREE) {
      ${model.outputFiles[0].text}
      modules.set(hostTHREE,modelAPI);
      return modelAPI;
    }
    export function loadModel(ctx,key,signal){
      return (modules.get(ctx.THREE)??init(ctx.THREE)).loadModel(ctx,key,signal);
    }
    export function loadKTX2(ctx,key,signal){
      return (modules.get(ctx.THREE)??init(ctx.THREE)).loadKTX2(ctx,key,signal);
    }`;
  await esbuild.build({
    stdin: { contents: factory, resolveDir: dir },
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    outfile: join(dir, 'dist/index.mjs'),
    legalComments: 'inline',
  });
  await includeNotices(join(dir, 'dist'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await build(await import('esbuild'));
