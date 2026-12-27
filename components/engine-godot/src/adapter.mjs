import { createReturnEntry } from '../../game-barrier/src/return-entry.mjs';
// official/engine-godot: EngineAdapter<S> for single-threaded Godot 4.3+ Web exports
// inside Hearthroom's sandbox stage. Godot renders; official/game-core owns state and AI turns.

import { createGodotBridge } from './bridge.mjs';
import { createGodotUrlRouter } from './url-router.mjs';

const MAX_DPR = 2;
const MAX_PIXELS = 2_400_000;
const DEFAULT_LOAD_TIMEOUT_MS = 120_000;
const BRIDGE_GLOBAL = '__hearthroomGodot';
let nextCanvasId = 0;

function nextCanvasDomId() {
  return `hearthroom-godot-canvas-${++nextCanvasId}`;
}

function adapterError(code, message, cause) {
  const err = new Error(message);
  err.code = code;
  if (cause !== undefined) err.cause = cause;
  return err;
}

export function computeCanvasMetrics(width, height, devicePixelRatio = 1) {
  const cssWidth = Math.max(1, Math.floor(width || 1));
  const cssHeight = Math.max(1, Math.floor(height || 1));
  const dpr = Math.min(Math.max(1, Number(devicePixelRatio) || 1), MAX_DPR, Math.sqrt(MAX_PIXELS / (cssWidth * cssHeight)));
  return {
    cssWidth,
    cssHeight,
    dpr,
    bufferWidth: Math.max(1, Math.round(cssWidth * dpr)),
    bufferHeight: Math.max(1, Math.round(cssHeight * dpr)),
  };
}

function looksLikeThreadsFailure(error) {
  const msg = String(error?.message || error || '');
  return /SharedArrayBuffer|crossOriginIsolated|COOP|COEP|thread/i.test(msg);
}

const inflightLoaders = new WeakMap();

async function loadGodotEngineClass(loaderUrl, env, timeoutMs) {
  if (typeof env.Engine === 'function') return env.Engine;
  const doc = env.document;
  if (!doc || typeof doc.createElement !== 'function') {
    throw adapterError('loader_unavailable', 'Document is unavailable for loading Godot loader script');
  }
  let byUrl = inflightLoaders.get(env);
  if (!byUrl) {
    byUrl = new Map();
    inflightLoaders.set(env, byUrl);
  }
  let pending = byUrl.get(loaderUrl);
  if (!pending) {
    pending = new Promise((resolve, reject) => {
      const script = doc.createElement('script');
      const timer = setTimeout(() => {
        cleanup();
        reject(adapterError('loader_timeout', 'Godot loader script timed out'));
      }, timeoutMs);
      function cleanup() {
        clearTimeout(timer);
        script.removeEventListener?.('load', onLoad);
        script.removeEventListener?.('error', onError);
      }
      function onLoad() {
        cleanup();
        resolve();
      }
      function onError() {
        cleanup();
        reject(adapterError('loader_failed', 'Failed to load Godot loader script'));
      }
      script.src = loaderUrl;
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.addEventListener('load', onLoad, { once: true });
      script.addEventListener('error', onError, { once: true });
      (doc.head || doc.documentElement || doc.body).appendChild(script);
    }).finally(() => {
      if (byUrl.get(loaderUrl) === pending) byUrl.delete(loaderUrl);
    });
    byUrl.set(loaderUrl, pending);
  }
  await pending;
  if (typeof env.Engine !== 'function') {
    throw adapterError('loader_invalid', 'Godot loader did not expose global Engine');
  }
  return env.Engine;
}

export function createGodotAdapter({ sdk, files, engineFactory, options = {}, returnEntry = true }) {
  if (!files || !files.loader || !files.wasm || !files.pck) {
    throw new TypeError('createGodotAdapter: files.{loader, wasm, pck} are required');
  }
  const env = options.global || globalThis;
  const loadTimeoutMs = Number.isFinite(options.loadTimeoutMs) ? options.loadTimeoutMs : DEFAULT_LOAD_TIMEOUT_MS;
  const executableName = typeof options.executableName === 'string' && options.executableName
    ? options.executableName
    : 'game';

  let mountedGen = 0;
  let el = null;
  let canvas = null;
  let engineInstance = null;
  let bridge = null;
  let game = null;
  let paused = false;
  let muted = Boolean(options.muted);
  let lost = false;
  let pendingTransient = null;
  const cleanups = [];

  function readContainerSize() {
    const w = el?.clientWidth || env.innerWidth || 320;
    const h = el?.clientHeight || env.innerHeight || 240;
    return { w, h };
  }

  function applyCanvasSize() {
    if (!canvas || !el) return null;
    const { w, h } = readContainerSize();
    const metrics = computeCanvasMetrics(w, h, env.devicePixelRatio || 1);
    canvas.style.width = `${metrics.cssWidth}px`;
    canvas.style.height = `${metrics.cssHeight}px`;
    if (canvas.width !== metrics.bufferWidth) canvas.width = metrics.bufferWidth;
    if (canvas.height !== metrics.bufferHeight) canvas.height = metrics.bufferHeight;
    return metrics;
  }

  function onStateChange(event) {
    if (!bridge || !game) return;
    if (event && event.reason === 'restore') {
      adapter.rebuild(game.state);
    } else if (event && Array.isArray(event.events)) {
      adapter.onEvents(event.events);
    }
  }

  const adapter = {
    get canvas() { return canvas; },
    get engine() { return engineInstance; },
    get paused() { return paused; },
    get muted() { return muted; },

    setMuted(next) {
      muted = Boolean(next);
      bridge?.deliverMuted(muted);
    },

    async mount(target, g, mountOpts = {}) {
      if (!target) throw new TypeError('createGodotAdapter.mount: container element is required');
      if (!g || typeof g.dispatch !== 'function' || !g.assets) {
        throw new TypeError('createGodotAdapter.mount: game instance is required');
      }
      // Resolve the complete export before replacing a working scene or attaching a canvas.
      const router = createGodotUrlRouter({
        assets: g.assets,
        files,
        executableName,
        timeoutMs: loadTimeoutMs,
      });
      if (canvas || engineInstance || bridge) teardown();

      el = target;
      game = g;
      paused = false;
      lost = false;
      const gen = ++mountedGen;
      const active = () => gen === mountedGen;

      const doc = el.ownerDocument || env.document;
      if (!doc || typeof doc.createElement !== 'function') {
        throw adapterError('dom_unavailable', 'DOM document is required to mount Godot canvas');
      }

      canvas = doc.createElement('canvas');
      canvas.id = nextCanvasDomId();
      canvas.style.display = 'block';
      canvas.style.touchAction = 'none';
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      canvas.tabIndex = 0;

      // Probe WebGL 2 on a detached canvas so Godot's real canvas keeps its own WebGL attributes.
      if (options.skipWebGLCheck !== true) {
        const probeCanvas = doc.createElement('canvas');
        const probeGl = probeCanvas.getContext?.('webgl2') ?? null;
        if (!probeGl) {
          canvas = null;
          el = null;
          game = null;
          throw adapterError('webgl2_unsupported', 'WebGL 2 is required to run Godot 4 Web games');
        }
        try {
          probeGl.getExtension?.('WEBGL_lose_context')?.loseContext?.();
        } catch { /* ignore */ }
      }

      // Godot alerts on context loss. Keep genuine losses visible, but never
      // report the old canvas releasing its context after this mount ends.
      canvas.addEventListener?.('webglcontextlost', event => {
        if (!active()) event.stopImmediatePropagation?.();
      });
      el.appendChild(canvas);
      applyCanvasSize();

      const uninstallShims = router.installShims(env);
      cleanups.push(uninstallShims);

      bridge = createGodotBridge({
        sdk,
        root: el,
        onExit() { if (active()) teardown(); },
        game: g,
        mountGen: gen,
        isActive: active,
        onReady: () => {
          bridge?.deliverPaused(paused);
          bridge?.deliverMuted(muted);
          if (pendingTransient !== null) {
            bridge?.setTransient(pendingTransient);
          }
        },
        onTransientUpdate: (data) => {
          pendingTransient = data;
        },
      });
      env[BRIDGE_GLOBAL] = bridge.exposed;
      cleanups.push(() => {
        if (env[BRIDGE_GLOBAL] === bridge?.exposed) {
          delete env[BRIDGE_GLOBAL];
        }
      });

      if (typeof g.on === 'function') {
        cleanups.push(g.on('state:change', onStateChange));
        cleanups.push(g.on('turn:step', (row) => { if (active()) bridge?.deliverTurnStep(row); }));
        cleanups.push(g.on('capability:missing', (info) => { if (active()) bridge?.deliverCapabilityMissing(info); }));
      }

      const onVisibility = () => {
        if (!active()) return;
        if (doc.hidden) adapter.pause();
        else adapter.resume();
      };
      if (typeof doc.addEventListener === 'function') {
        doc.addEventListener('visibilitychange', onVisibility);
        cleanups.push(() => doc.removeEventListener('visibilitychange', onVisibility));
      }

      const onContextLost = (event) => {
        event?.preventDefault?.();
        if (!active()) return;
        lost = true;
        adapter.pause();
        options.onContextLost?.(event);
      };
      const onContextRestored = (event) => {
        if (!active()) return;
        lost = false;
        adapter.resume();
        adapter.rebuild(g.state);
        options.onContextRestored?.(event);
      };
      canvas.addEventListener?.('webglcontextlost', onContextLost);
      canvas.addEventListener?.('webglcontextrestored', onContextRestored);
      cleanups.push(() => {
        canvas?.removeEventListener?.('webglcontextlost', onContextLost);
        canvas?.removeEventListener?.('webglcontextrestored', onContextRestored);
      });

      const unlockAudio = () => {
        if (!active()) return;
        options.onAudioUnlock?.();
      };
      canvas.addEventListener?.('pointerdown', unlockAudio, { once: true });
      canvas.addEventListener?.('keydown', unlockAudio, { once: true });
      cleanups.push(() => {
        canvas?.removeEventListener?.('pointerdown', unlockAudio);
        canvas?.removeEventListener?.('keydown', unlockAudio);
      });

      if (typeof env.ResizeObserver === 'function') {
        const ro = new env.ResizeObserver(() => {
          if (active()) adapter.resize();
        });
        ro.observe(el);
        cleanups.push(() => ro.disconnect());
      }

      let instance = null;
      try {
        const EngineClass = typeof engineFactory === 'function'
          ? await engineFactory({ router, env, loadTimeoutMs })
          : await loadGodotEngineClass(router.loaderUrl, env, loadTimeoutMs);

        if (!active()) return;

        const engineConfig = {
          canvas,
          canvasResizePolicy: 0,
          ensureCrossOriginIsolationHeaders: false,
          executable: executableName,
          mainPack: router.pckUrl,
          fileSizes: router.fileSizes,
          focusCanvas: options.focusCanvas !== false,
          locateFile: (filePath) => router.resolve(filePath) ?? filePath,
          onProgress: (current, total) => {
            if (active()) {
              options.onProgress?.(current, total);
              mountOpts.onProgress?.(current, total);
            }
          },
          onPrint: (...args) => {
            if (active()) options.onPrint?.(...args);
          },
          onPrintError: (...args) => {
            if (active()) options.onPrintError?.(...args);
          },
          ...(options.engineConfig || {}),
        };
        if (engineConfig.canvas && !engineConfig.canvas.id) {
          engineConfig.canvas.id = nextCanvasDomId();
        }

        // requestQuit is asynchronous. Forcing context loss before Godot's
        // final frame can stall the Web runtime. Capture only this mount.
        const { canvas: engineCanvas, onExit } = engineConfig;
        engineConfig.onExit = code => {
          try {
            engineCanvas?.getContext?.('webgl2')?.getExtension?.('WEBGL_lose_context')?.loseContext?.();
          } catch { /* already released by the engine */ }
          onExit?.(code);
        };
        instance = new EngineClass(engineConfig);
        if (typeof instance.startGame === 'function') {
          await instance.startGame({
            executable: executableName,
            mainPack: router.pckUrl,
            canvas: engineConfig.canvas,
          });
        } else if (typeof instance.start === 'function') {
          await instance.start({ canvas: engineConfig.canvas });
        }
      } catch (error) {
        if (instance) {
          try { instance.requestQuit?.(); } catch { /* ignore */ }
        }
        if (active()) teardown();
        if (looksLikeThreadsFailure(error)) {
          throw adapterError(
            'threads_unsupported',
            'Godot multi-threaded exports are not supported in sandbox; re-export with Thread Support disabled (Godot 4.3+ default).',
            error,
          );
        }
        throw error;
      }

      if (!active()) {
        try { instance?.requestQuit?.(); } catch { /* ignore */ }
        return;
      }

      engineInstance = instance;
      adapter.resize();
    },

    onEvents(events) {
      bridge?.deliverEvents(events);
    },

    rebuild(state) {
      bridge?.deliverRebuild(state);
    },

    snapshotTransient() {
      return bridge?.getTransient() ?? pendingTransient;
    },

    restoreTransient(data) {
      pendingTransient = data === undefined ? null : data;
      bridge?.setTransient(pendingTransient);
    },

    resize() {
      return applyCanvasSize();
    },

    pause() {
      if (paused) return;
      paused = true;
      bridge?.deliverPaused(true);
    },

    resume() {
      if (!paused || lost) return;
      paused = false;
      bridge?.deliverPaused(false);
    },

    unmount() {
      mountedGen++;
      try { engineInstance?.requestQuit?.(); } catch { /* ignore */ }
      engineInstance = null;

      while (cleanups.length) {
        const fn = cleanups.pop();
        try { fn(); } catch { /* ignore */ }
      }

      bridge?.clear();
      bridge = null;

      if (canvas) {
        try { canvas.remove?.(); } catch { /* ignore */ }
        canvas = null;
      }
      el = null;
      game = null;
      paused = false;
      lost = false;
    },
  };

  const { mount, unmount: teardown } = adapter;
  const entry = createReturnEntry({
    sdk, enabled: returnEntry, mount, unmount: teardown, mounted: () => !!canvas,
  });
  adapter.mount = entry.mount;
  adapter.unmount = () => {
    entry.forget();
    teardown();
  };
  return adapter;
}
