import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { inspect, inspectKTX, maxFile, textureBudget } from './inspect.mjs';
import { decoderSession, parseKTX } from './decoders.mjs';

function fault(code, key, cause) {
  const detail = code === 'UNSUPPORTED_EXTENSION' ? ': ' + cause.message : '';
  return Object.assign(new Error(code + detail, { cause }), { code, key });
}

async function download(url, signal, key) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw fault('LOAD_FAILED', key);
  if (Number(response.headers.get('content-length')) > maxFile) throw fault('FILE_LIMIT', key);
  const reader = response.body?.getReader();
  if (!reader) throw fault('LOAD_FAILED', key);
  let size = 0;
  const parts = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxFile) {
      reader.cancel().catch(() => {});
      throw fault('FILE_LIMIT', key);
    }
    parts.push(value);
  }
  return new Blob(parts).arrayBuffer();
}

// Remember ownership at load time. A caller may later reparent a mesh, replace
// a material or attach its own children. None of those transfers ownership.
function resources() {
  const owned = new Set();
  let disposed = false;
  function release(item) {
    if (item.dispose) item.dispose();
    else item.close();
  }
  function keep(item) {
    if (item && !owned.has(item)) {
      if (disposed) release(item);
      else owned.add(item);
    }
    return item;
  }
  function collect(root) {
    root.traverse(node => {
      keep(node.geometry);
      keep(node.skeleton);
      if (node.isInstancedMesh) keep(node);
      for (const material of [node.material].flat()) {
        if (!material) continue;
        keep(material);
        for (const value of Object.values(material)) if (value?.isTexture) keep(value);
      }
    });
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const item of owned) release(item);
    owned.clear();
  }
  return { keep, collect, dispose };
}

async function run(ctx, key, signal, textureOnly) {
  const controller = new AbortController();
  const owned = resources();
  let rejectStop, session, root, released = false;
  let phase = 'LOAD_FAILED';
  const stopped = new Promise((_, reject) => { rejectStop = reject; });
  function check() {
    if (controller.signal.aborted || signal?.aborted || !ctx.active()) throw fault('ABORTED', key);
  }
  function dispose() {
    if (released) return;
    released = true;
    signal?.removeEventListener('abort', abort);
    controller.abort();
    root?.removeFromParent();
    owned.dispose();
  }
  function fail(code, cause) {
    rejectStop(fault(code, key, cause));
    dispose();
  }
  const abort = () => fail('ABORTED');
  signal?.addEventListener('abort', abort, {once:true});
  async function load() {
    check();
    const bytes = await download(ctx.url(key), controller.signal, key);
    check();
    session = decoderSession(ctx, controller.signal, check, fail);
    if (textureOnly) {
      phase = 'INVALID_KTX2';
      const source = new Uint8Array(bytes);
      const format = inspectKTX(source, textureBudget(ctx.renderer));
      phase = 'DECODE_FAILED';
      const texture = owned.keep(await parseKTX(await session.ktx(), source, format));
      check();
      return { texture, dispose };
    }
    phase = 'INVALID_GLB';
    const model = inspect(bytes, ctx.renderer);
    phase = 'DECODE_FAILED';
    const manager = new ctx.THREE.LoadingManager();
    manager.setURLModifier(() => { throw fault('EXTERNAL_RESOURCE', key); });
    const loader = new GLTFLoader(manager);
    await session.configure(loader, model);
    check();
    loader.register(parser => {
      // r187 normally fetches data URIs and silently replaces failed maps with
      // null. Consume only inspected slices and propagate every image failure.
      parser.loadBuffer = async i => {
        check();
        if (!model.buffers[i]) throw fault('INVALID_GLB', key);
        return model.buffers[i];
      };
      const cache = new Map();
      async function image(source) {
        check();
        if (source.format !== null) {
          return owned.keep(await parseKTX(loader.ktx2Loader, source.bytes, source.format));
        }
        const bitmap = owned.keep(await createImageBitmap(new Blob([source.bytes], {type:source.type}),
          { colorSpaceConversion:'none', premultiplyAlpha:'none' }));
        check();
        if (source.dimensions) {
          if (source.dimensions[0] !== bitmap.width || source.dimensions[1] !== bitmap.height) {
            throw fault('INVALID_TEXTURE', key);
          }
        } else model.charge(bitmap.width, bitmap.height);
        const map = owned.keep(new ctx.THREE.Texture(bitmap));
        map.needsUpdate = true;
        return map;
      }
      parser.loadImageSource = async index => {
        try {
          const source = model.images[index];
          if (!cache.has(source)) cache.set(source, image(source));
          const texture = await cache.get(source);
          check();
          return owned.keep(texture.clone());
        } catch (error) {
          fail(typeof error?.code === 'string' ? error.code : 'DECODE_FAILED', error);
          throw error;
        }
      };
      return { name:'ThreeAssets_embedded' };
    });
    const result = await loader.parseAsync(model.doc, '');
    for (const scene of result.scenes) owned.collect(scene);
    check();
    root = result.scene;
    let visible = false, transmission = false;
    root.traverse(node => {
      if (node.geometry) {
        const { index, attributes } = node.geometry;
        const position = attributes.position;
        const count = index?.count ?? position?.count;
        if (!position?.count || position.itemSize !== 3 || !count ||
            (node.isMesh && count % 3 !== 0) || (node.isLineSegments && count % 2 !== 0)) {
          throw fault('INVALID_GLB', key);
        }
        for (let i = 0; i < position.count; i++) {
          if (!Number.isFinite(position.getX(i)) || !Number.isFinite(position.getY(i)) ||
              !Number.isFinite(position.getZ(i))) throw fault('INVALID_GLB', key);
        }
        if (index) {
          for (const i of index.array) {
            if (!Number.isInteger(i) || i < 0 || i >= position.count) throw fault('INVALID_GLB', key);
          }
        }
        visible = true;
      }
      for (const material of [node.material].flat()) {
        if (material?.transmission > 0) {
          material.transmission = 0;
          transmission = true;
        }
      }
    });
    if (!visible) throw fault('EMPTY_MODEL', key);
    const warnings = transmission ? [{ code:'TRANSMISSION_DISABLED', key }] : [];
    return { root, animations: result.animations, warnings, dispose };
  }
  try {
    const result = await Promise.race([load(), stopped]);
    check();
    return result;
  } catch (error) {
    dispose();
    if (error?.key === key) throw error;
    const code = typeof error?.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? error.code : phase;
    throw fault(code, key, error);
  } finally {
    session?.close();
  }
}

export async function loadModel(ctx, key, signal) {
  return run(ctx, key, signal, false);
}

export function loadKTX2(ctx, key, signal) {
  return run(ctx, key, signal, true);
}
