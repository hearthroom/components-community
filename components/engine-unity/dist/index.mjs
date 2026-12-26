// A mount owns its DOM, callbacks and outstanding work. Nothing is installed on window.
let nextId = 0;
const failure = code => Object.assign(new Error(code), { code });
const named = value => typeof value === 'string' && value.trim().length > 0;
const copy = data => JSON.parse(JSON.stringify(data));

function bridge(game, session) {
  return async request => {
    if (session.signal.aborted) throw failure('unmounted');
    let epoch = session.epoch;
    let result;
    try {
      const req = copy(request ?? {});
      switch (req?.type) {
        case 'state':
          result = {};
          break;
        case 'dispatch': {
          if (!named(req.command)) throw failure('invalid_message');
          const { ok, error } = game.dispatch(req.command, req.args ?? {});
          result = { ok, error };
          break;
        }
        case 'turn': {
          if (!Array.isArray(req.steps) || !req.steps.length) throw failure('invalid_message');
          const steps = req.steps.map(item => {
            if (!named(item?.step)) throw failure('invalid_message');
            const step = { step: item.step };
            if (item.input !== undefined) step.input = item.input;
            if (typeof item.instance === 'string') step.instance = item.instance;
            return step;
          });
          const { rows } = await game.turn.run(steps);
          result = { rows: rows.map(({ step, status }) => ({ step, status })) };
          break;
        }
        case 'checkpoint': {
          const { ok, reason } = await game.save.checkpoint();
          result = { ok, reason };
          break;
        }
        case 'restore': {
          // The core synchronously invalidates the old route when a restore begins.
          const pending = game.save.restore();
          epoch = session.epoch;
          result = { ok: await pending };
          break;
        }
        default:
          throw failure('invalid_message');
      }
    } catch (error) {
      if (session.signal.aborted) throw failure('unmounted');
      if (session.epoch !== epoch) throw failure('route_changed');
      throw failure(error?.code || 'request_failed');
    }
    if (session.signal.aborted) throw failure('unmounted');
    if (session.epoch !== epoch) throw failure('route_changed');
    return copy({ ...result, state: game.state, turnNo: game.turnNo });
  };
}

function resize({ target, canvas, view, engine }) {
  const cssWidth = Math.max(1, target.clientWidth || 1);
  const cssHeight = Math.max(1, target.clientHeight || 1);
  const dpr = Math.min(view.devicePixelRatio || 1, 2, Math.sqrt(2400000 / cssWidth / cssHeight));
  const width = Math.max(1, Math.floor(cssWidth * dpr));
  const height = Math.max(1, Math.floor(cssHeight * dpr));
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const size = { cssWidth, cssHeight, width, height, dpr };
  engine?.resize?.(size);
  return size;
}

function syncPause(s) {
  const paused = s.manual || s.lost || !!s.doc.hidden;
  if (s.paused === paused) return;
  s.paused = paused;
  if (paused) s.engine?.pause?.();
  else s.engine?.resume?.();
}

function dispose(engine) {
  try { Promise.resolve(engine?.dispose?.()).catch(() => {}); } catch { /* always release the mount */ }
}

async function instantiate(url, imports, signal) {
  if (!url) throw failure('asset_missing');
  const response = await fetch(url, { signal, credentials: 'omit' });
  if (!response.ok) throw failure('wasm_fetch_failed');
  const streaming = WebAssembly.instantiateStreaming &&
    response.headers.get('content-type')?.split(';')[0] === 'application/wasm';
  const { instance } = streaming
    ? await WebAssembly.instantiateStreaming(response, imports)
    : await WebAssembly.instantiate(await response.arrayBuffer(), imports);
  return instance;
}

export function createWebAdapter({ sdk, files = {}, loader, options = {} } = {}) {
  let current, transient = null, muted = false;

  function close(s, reason = failure('unmounted')) {
    if (current !== s) return;
    current = null;
    transient = null;
    s.controller.abort(reason);
    for (const off of s.cleanups.reverse()) {
      try { off?.(); } catch { /* one failing listener must not retain the others */ }
    }
    dispose(s.engine);
    s.root.remove();
  }

  async function mount(target, game) {
    const doc = target?.ownerDocument;
    if (!doc || !game?.assets || !game?.dispatch) throw failure('invalid_mount');
    if (current) close(current);
    const view = doc.defaultView ?? globalThis;
    const root = doc.createElement('div');
    const canvas = doc.createElement('canvas');
    const controller = new AbortController();
    const { signal } = controller;
    const s = current = { doc, target, view, root, canvas, controller, signal, epoch: 0,
      cleanups: [], engine: null, manual: false, lost: false, paused: false };
    const active = () => current === s;
    const listen = (node, event, fn) => {
      if (!node.addEventListener) return;
      node.addEventListener(event, fn);
      s.cleanups.push(() => node.removeEventListener(event, fn));
    };
    let timer;
    try {
      Object.assign(root.style, { width: '100%', height: '100%', position: 'relative' });
      Object.assign(canvas.style, { width: '100%', height: '100%', display: 'block', touchAction: 'none' });
      canvas.id = 'hr-web-' + ++nextId;
      canvas.tabIndex = 0;
      root.append(canvas);
      target.append(root);
      for (const name of ['stage:close', 'dispose']) {
        s.cleanups.push(sdk?.on?.(name, () => close(s)));
      }
      s.cleanups.push(game.on('route:invalidate', () => {
        s.epoch++;
        if (active()) {
          transient = null;
          s.engine?.restoreTransient?.(null);
        }
      }));
      s.cleanups.push(game.on('state:change', event => {
        if (!active()) return;
        if (event.reason === 'restore') s.engine?.rebuild?.(game.state);
        else if (Array.isArray(event.events)) s.engine?.onEvents?.(event.events);
      }));
      listen(doc, 'visibilitychange', () => syncPause(s));
      listen(canvas, 'webglcontextlost', event => {
        event.preventDefault();
        s.lost = true;
        syncPause(s);
      });
      listen(canvas, 'webglcontextrestored', () => {
        s.lost = false;
        s.engine?.rebuild?.(game.state);
        syncPause(s);
      });
      const fit = () => active() && resize(s);
      listen(view, 'resize', fit);
      if (view.ResizeObserver) {
        const observer = new view.ResizeObserver(fit);
        s.cleanups.push(() => observer.disconnect());
        observer.observe(target);
      }
      fit();
      syncPause(s);

      const urls = Object.create(null);
      try {
        for (const [name, key] of Object.entries(files)) {
          if (!named(key) || !named(urls[name] = game.assets.url(key))) throw failure('asset_missing');
        }
      } catch { throw failure('asset_missing'); }
      Object.freeze(urls);
      const cancelled = new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason ?? failure('unmounted')), { once: true });
      });
      timer = setTimeout(() => close(s, failure('load_timeout')), options.timeoutMs ?? 120000);
      let reported = -1;
      function progress(value) {
        if (active() && Number.isFinite(value) && value > reported && value < 1) {
          reported = value;
          options.onProgress?.(value);
        }
      }
      async function start() {
        progress(0);
        const factory = loader ?? (urls.entry && (await import(urls.entry)).default);
        if (!active()) throw failure('unmounted');
        if (typeof factory !== 'function') throw failure('invalid_loader');
        const engine = await factory({ canvas, root, urls, signal, progress, message: bridge(game, s), get epoch() { return s.epoch; },
          instantiate: (imports = {}) => instantiate(urls.wasm, imports, signal) });
        if (!active()) { dispose(engine); return; }
        if (!engine || typeof engine !== 'object') throw failure('invalid_loader');
        s.engine = engine;
        fit();
        engine.rebuild?.(game.state);
        engine.restoreTransient?.(transient);
        engine.setMuted?.(muted);
        if (s.paused) engine.pause?.();
        reported = 1;
        if (active()) options.onProgress?.(1);
      }
      await Promise.race([start(), cancelled]);
    } catch (err) {
      close(s);
      throw failure(err?.code || 'load_failed');
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    mount,
    unmount() { if (current) close(current); },
    get canvas() { return current?.canvas ?? null; },
    get engine() { return current?.engine ?? null; },
    get paused() { return current?.paused ?? false; },
    get muted() { return muted; },
    resize() { return current && resize(current); },
    pause() { if (current) { current.manual = true; syncPause(current); } },
    resume() { if (current) { current.manual = false; syncPause(current); } },
    setMuted(value) { muted = !!value; current?.engine?.setMuted?.(muted); },
    onEvents(events) { current?.engine?.onEvents?.(events); },
    rebuild(state) { current?.engine?.rebuild?.(state); },
    snapshotTransient() { return current?.engine?.snapshotTransient?.() ?? transient; },
    restoreTransient(data) { transient = data ?? null; current?.engine?.restoreTransient?.(transient); },
  };
}

// Capture the factory from this script's load callback. Each build owns its own loader.
function loadFactory(canvas, src, signal) {
  return new Promise((resolve, reject) => {
    const doc = canvas.ownerDocument;
    const tag = doc.createElement('script');
    const abort = () => finish(null, 'unmounted');
    function finish(factory, code) {
      signal.removeEventListener('abort', abort);
      tag.onload = tag.onerror = null;
      tag.remove();
      if (typeof factory === 'function') resolve(factory);
      else reject(failure(code));
    }
    const previous = doc.defaultView.createUnityInstance;
    tag.src = src;
    tag.onload = () => {
      const factory = doc.defaultView.createUnityInstance;
      finish(factory === previous ? null : factory, 'invalid_loader');
    };
    tag.onerror = () => finish(null, 'loader_failed');
    signal.addEventListener('abort', abort, { once: true });
    doc.head.append(tag);
  });
}

async function unityPlayer(ctx, options) {
  const { canvas, urls, signal, message, progress } = ctx;
  if (!urls.loader || !urls.data || !urls.framework || !urls.wasm) throw failure('asset_missing');
  if (options.threads) throw failure('threads_unsupported');
  const probe = canvas.ownerDocument.createElement('canvas');
  if (probe.getContext) {
    const gl = probe.getContext('webgl2');
    if (!gl) throw failure('webgl2_unsupported');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  const create = await loadFactory(canvas, urls.loader, signal);
  if (signal.aborted) throw failure('unmounted');
  let player;
  const queue = [];
  function send(packet, epoch = ctx.epoch) {
    if (signal.aborted) return;
    if (!player) { queue.push({ packet, epoch }); return; }
    if (epoch !== ctx.epoch) {
      packet = { kind: 'reply', id: packet.id, ok: false, code: 'route_changed' };
    }
    player.SendMessage('Hearthroom', 'Receive', JSON.stringify(packet));
  }
  async function request(id, raw) {
    try {
      const req = JSON.parse(raw);
      const pending = message(req);
      const epoch = ctx.epoch;
      const result = await pending;
      const failed = result.rows?.find(row => row.status !== 'applied' && row.status !== 'fallback');
      send({ kind: 'reply', id, ok: result.ok !== false && !failed,
        code: failed?.status ?? result.reason ?? (result.ok === false ? 'declined' : ''),
        state: JSON.stringify(result.state), rows: JSON.stringify(result.rows ?? []) }, epoch);
    } catch (error) {
      send({ kind: 'reply', id, ok: false, code: error?.code || 'invalid_message' });
    }
  }
  canvas.hearthroomRequest = request;
  signal.addEventListener('abort', () => {
    delete canvas.hearthroomRequest;
    queue.length = 0;
  }, { once: true });
  // Button-only games can use native browser clicks, including taps. Do not
  // preventDefault here: that would suppress the compatibility mouse events.
  if (options.tapOnly === true) {
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
      canvas.addEventListener(type, event => event.stopImmediatePropagation(),
        { capture: true, passive: true, signal });
    }
  }
  player = await create(canvas, {
    dataUrl: urls.data, frameworkUrl: urls.framework, codeUrl: urls.wasm,
    companyName: options.companyName, productName: options.productName, productVersion: options.productVersion,
    matchWebGLToCanvasSize: false,
  }, progress);
  if (!player?.SendMessage || !player?.Quit) {
    await player?.Quit?.();
    throw failure('invalid_player');
  }
  try { for (const { packet, epoch } of queue.splice(0)) send(packet, epoch); }
  catch (error) { await player.Quit(); throw error; }

  return {
    onEvents(events) { send({ kind: 'events', events: JSON.stringify(events) }); },
    rebuild(state) { send({ kind: 'state', state: JSON.stringify(state) }); },
    pause() { send({ kind: 'pause', flag: true }); },
    resume() { send({ kind: 'pause', flag: false }); },
    setMuted(flag) { send({ kind: 'mute', flag }); },
    dispose() { return player.Quit(); },
  };
}

export function createUnityAdapter({ sdk, files, options = {} }) {
  return createWebAdapter({ sdk, files, options, loader: ctx => unityPlayer(ctx, options) });
}
