// Each load owns its decoder pool. Module code may be cached, but no renderer,
// worker or mutable decoder instance crosses a scene boundary.
let nextSession = 0;

export function decoderSession(ctx, stop, ensureActive, fail) {
  const session = ++nextSession;
  const manager = new ctx.THREE.LoadingManager();
  const assets = new Map();
  const workers = new Set(), urls = new Set(), loaders = [];
  let closed = false;
  function check() {
    ensureActive();
    if (closed) throw new Error('Decoder session closed');
  }
  function locate(name) {
    check();
    if (!assets.has(name)) assets.set(name, ctx.decoderURL(name));
    return assets.get(name);
  }
  const paths = new Set(['basis_transcoder.js','basis_transcoder.wasm']);
  manager.setURLModifier(path => {
    const name = path.replace(/^decoders\//, '');
    if (!paths.has(name)) throw new Error('Unmapped decoder');
    // FileLoader coalesces by URL globally, including across LoadingManagers.
    // Fragments isolate abort signals without changing the HTTP request.
    return locate(name).split('#')[0] + '#three-assets-' + session;
  });

  // A worker error otherwise leaves the Three loader waiting indefinitely.
  function OwnedWorker(url) {
    check();
    const worker = new Worker(url);
    workers.add(worker);
    for (const type of ['error','messageerror']) worker.addEventListener(type, () => fail('DECODE_FAILED'));
    return worker;
  }
  class OwnedURL extends URL {
    static createObjectURL(blob) {
      check();
      const url = URL.createObjectURL(blob);
      urls.add(url);
      return url;
    }
    static revokeObjectURL(url) {
      if (urls.delete(url)) URL.revokeObjectURL(url);
    }
  }
  function close() {
    if (closed) return;
    closed = true;
    manager.abort();
    for (const loader of loaders) loader.dispose();
    for (const worker of workers) worker.terminate();
    for (const url of urls) URL.revokeObjectURL(url);
    urls.clear();
    workers.clear();
    loaders.length = 0;
  }
  stop.addEventListener('abort', close, { once: true });

  async function addon(name) {
    const { create } = await import(locate(name));
    check();
    const Loader = create(ctx.THREE, OwnedWorker, OwnedURL);
    const loader = new Loader(manager);
    loaders.push(loader);
    return loader;
  }
  async function configure(loader, model) {
    const { used, images } = model;
    const jobs = [];
    if (used.has('EXT_meshopt_compression') || used.has('KHR_meshopt_compression')) {
      jobs.push(import(locate('meshopt_decoder.module.js')).then(async ({ MeshoptDecoder }) => {
        if (!MeshoptDecoder.supported) throw new Error('Meshopt unavailable');
        await MeshoptDecoder.ready;
        check();
        loader.setMeshoptDecoder(MeshoptDecoder);
      }));
    }
    if (images.some(image => image.format !== null)) jobs.push(ktx().then(k => loader.setKTX2Loader(k)));
    await Promise.all(jobs);
  }
  async function ktx() {
    const loader = await addon('ktx2.mjs');
    check();
    loader.setTranscoderPath('decoders/').detectSupport(ctx.renderer);
    loader.workerConfig.rgtcSupported = ctx.renderer.isWebGPURenderer
      ? loader.workerConfig.bptcSupported : ctx.renderer.extensions.has('EXT_texture_compression_rgtc');
    return loader;
  }
  return { close, configure, ktx };
}

export async function parseKTX(loader, bytes, format) {
  // Native blocks must match the actual GPU. Basis chooses the output in the loader.
  const caps = loader.workerConfig;
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // r187 can transcode 4x4 UASTC HDR on non-HDR hardware. The color model
  // is byte 12 of the first DFD (including its total size), not a GPU flag.
  const basisHDR = format === 1000066000 && bytes[header.getUint32(48, true) + 12] === 0xa7;
  const capability = format >= 131 && format <= 138 ? 'dxtSupported'
    : format >= 139 && format <= 142 ? 'rgtcSupported'
    : format >= 143 && format <= 146 ? 'bptcSupported'
    : format >= 147 && format <= 156 ? 'etc2Supported'
    : format >= 157 && format <= 184 ? 'astcSupported'
    : (format === 1000066000 || format === 1000066004) && !basisHDR ? 'astcHDRSupported'
    : format >= 1000054000 && format <= 1000054007 ? 'pvrtcSupported' : null;
  if (capability && !caps[capability]) throw Object.assign(new Error(capability), {code:'UNSUPPORTED_TEXTURE'});
  // The transcoder takes ownership of the input. Do not detach the whole GLB.
  const texture = await new Promise((resolve, reject) => loader.parse(bytes.slice().buffer, resolve, reject));
  // Zstd may produce fewer bytes than the declared output capacity. Compare
  // native output only: Basis transcodes can change the target block format.
  if (format && !(basisHDR && !caps.astcHDRSupported) && bytes.length >= 104 && header.getUint32(44,true) === 2) {
    const levels = Math.max(1, header.getUint32(40,true));
    for (let i = 0; i < levels; i++) {
      const expected = Number(header.getBigUint64(96 + i * 24,true));
      const actual = texture.isCompressedCubeTexture
        ? texture.image.reduce((sum, face) => sum + face.mipmaps[i].data.byteLength, 0)
        : texture.mipmaps[i].data.byteLength;
      if (actual !== expected) {
        texture.dispose();
        throw Object.assign(new Error('Unexpected Zstd level size'), {code:'INVALID_KTX2'});
      }
    }
  }
  return texture;
}
