// Scoped URL router for Godot 4.x single-threaded Web exports inside Hearthroom's sandbox.
//
// In both library hosting (https://assets.*) and GitHub relay hosting (/gh/...?h=&n=&s=),
// each exported file has its own immutable URL. Godot's default Engine loader concatenates
// relative suffixes such as `<executable>.wasm`, `<executable>.audio.worklet.js`, and
// `<executable>.audio.position.worklet.js`.
// This router rewrites manifest-declared Godot asset filenames to their resolved URLs while
// leaving unrelated card fetches untouched (SANDBOX_CSP enforces the actual network boundary).

const DEFAULT_TIMEOUT_MS = 120_000;

function basenameOf(raw) {
  const clean = String(raw || '').split('?')[0].split('#')[0].replaceAll('\\', '/');
  const trimmed = clean.replace(/^\/+/, '');
  const idx = trimmed.lastIndexOf('/');
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
}

function stripLeadingDots(raw) {
  return String(raw || '').split('?')[0].split('#')[0].replace(/^(?:\.\/|\/)+/, '');
}

function isSpecialScheme(url) {
  return /^(?:blob:|data:)/i.test(url);
}

export function createGodotUrlRouter({ assets, files, executableName = 'game', timeoutMs = DEFAULT_TIMEOUT_MS }) {
  if (!assets || typeof assets.url !== 'function') {
    throw new TypeError('createGodotUrlRouter: game.assets is required');
  }
  if (!files || !files.loader || !files.wasm || !files.pck) {
    throw new TypeError('createGodotUrlRouter: files.loader, files.wasm, and files.pck are required');
  }

  const manifest = typeof assets.manifest === 'function' ? assets.manifest() : { assets: {} };
  const exactMap = new Map();
  const baseMap = new Map();
  const allowedResolved = new Set();
  const sizes = Object.create(null);

  function register(key, aliases = []) {
    let resolved;
    try {
      resolved = assets.url(key);
    } catch (cause) {
      if (manifest?.assets?.[key]?.url) throw cause;
      const error = new Error('Missing Godot export in the asset manifest: ' + key, { cause });
      error.code = 'asset_missing';
      throw error;
    }
    allowedResolved.add(resolved);
    const meta = manifest?.assets?.[key];
    const byteSize = typeof meta?.bytes === 'number' ? meta.bytes : undefined;
    const names = new Set([
      stripLeadingDots(key),
      basenameOf(key),
      ...(meta?.path ? [stripLeadingDots(meta.path), basenameOf(meta.path)] : []),
      ...aliases.map(stripLeadingDots),
      ...aliases.map(basenameOf),
    ]);
    for (const name of names) {
      if (!name) continue;
      exactMap.set(name, resolved);
      baseMap.set(basenameOf(name), resolved);
      if (byteSize !== undefined) sizes[name] = byteSize;
    }
    if (byteSize !== undefined) sizes[resolved] = byteSize;
    return resolved;
  }

  const loaderUrl = register(files.loader, [`${executableName}.js`]);
  const wasmUrl = register(files.wasm, [`${executableName}.wasm`]);
  const pckUrl = register(files.pck, [`${executableName}.pck`]);
  const workletUrl = files.worklet
    ? register(files.worklet, [`${executableName}.audio.worklet.js`, 'godot.audio.worklet.js'])
    : null;
  const positionWorkletUrl = files.positionWorklet
    ? register(files.positionWorklet, [`${executableName}.audio.position.worklet.js`, 'godot.audio.position.worklet.js'])
    : null;

  if (files.extra && typeof files.extra === 'object') {
    for (const [alias, key] of Object.entries(files.extra)) {
      if (typeof key === 'string' && key) register(key, [alias]);
    }
  }

  function resolve(input) {
    if (typeof input !== 'string' || !input) return null;
    if (allowedResolved.has(input)) return input;
    if (isSpecialScheme(input)) return input;
    const stripped = stripLeadingDots(input);
    if (exactMap.has(stripped)) return exactMap.get(stripped);
    const base = basenameOf(input);
    if (baseMap.has(base)) return baseMap.get(base);
    return null;
  }

  function isAllowedUrl(input) {
    return resolve(input) !== null;
  }

  function resolveWorkletModuleUrl(targetUrl) {
    const mapped = resolve(targetUrl);
    if (!mapped) throw new Error(`Godot worklet URL is not declared in assets/manifest.json: ${targetUrl}`);
    // AudioWorklet.addModule() is governed by script-src (which permits 'self' and https:
    // with CORS, but not blob:). Pass the resolved manifest URL directly, matching adaptive-music.
    return mapped;
  }

  function installShims(env = globalThis) {
    const rawFetch = typeof env.fetch === 'function' ? env.fetch : null;
    const origFetch = rawFetch ? rawFetch.bind(env) : null;
    const restoreFns = [];

    if (origFetch) {
      const wrappedFetch = function godotScopedFetch(input, init) {
        const rawUrl = typeof input === 'string'
          ? input
          : (input && typeof input.url === 'string' ? input.url : '');
        const mapped = resolve(rawUrl);
        if (mapped && mapped !== rawUrl) {
          const nextInit = { credentials: 'omit', ...(init || {}) };
          if (!nextInit.signal && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
            nextInit.signal = AbortSignal.timeout(timeoutMs);
          }
          return origFetch(mapped, nextInit);
        }
        return origFetch(input, init);
      };
      env.fetch = wrappedFetch;
      restoreFns.push(() => {
        if (env.fetch === wrappedFetch) env.fetch = rawFetch;
      });
    }

    const workletProto = env.AudioWorklet?.prototype;
    if (workletProto && typeof workletProto.addModule === 'function') {
      const origAddModule = workletProto.addModule;
      const wrappedAddModule = function godotScopedAddModule(moduleURL, options) {
        const mapped = resolve(String(moduleURL ?? ''));
        if (mapped) {
          return origAddModule.call(this, mapped, { credentials: 'omit', ...(options || {}) });
        }
        return origAddModule.call(this, moduleURL, options);
      };
      workletProto.addModule = wrappedAddModule;
      restoreFns.push(() => {
        if (workletProto.addModule === wrappedAddModule) workletProto.addModule = origAddModule;
      });
    }

    return function uninstallShims() {
      for (const fn of restoreFns) fn();
    };
  }

  return {
    loaderUrl,
    wasmUrl,
    pckUrl,
    workletUrl,
    positionWorkletUrl,
    fileSizes: Object.freeze({ ...sizes }),
    resolve,
    isAllowedUrl,
    resolveWorkletModuleUrl,
    installShims,
  };
}
