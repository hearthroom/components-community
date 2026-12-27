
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

function startupFailure(cause) {
  const text = String(cause?.message ?? cause);
  return failure(/out of memory|cannot enlarge memory|could not allocate memory|allocation failed|insufficient memory|memory access out of bounds.*oom/i.test(text)
    ? 'out_of_memory' : 'load_failed');
}

function releaseSurface(canvas) {
  const gl = canvas.getContext?.('webgl2');
  if (gl && !gl.isContextLost?.()) gl.getExtension('WEBGL_lose_context')?.loseContext();
  canvas.width = canvas.height = 0;
}

async function quitPlayer(instance, canvas) {
  try { await instance?.Quit?.(); }
  finally { releaseSurface(canvas); }
}

function startPlayer(create, canvas, config, progress, signal) {
  // Some Web loaders only report a failed framework download through showBanner.
  // Keep the failed attempt separate from any player created after a retry.
  return new Promise((resolve, reject) => {
    const cleanups = [];
    let failed = false, started = false;
    function cleanBoot() {
      for (const off of cleanups.splice(0)) {
        try { off(); } catch { /* other hooks must still run */ }
      }
      releaseSurface(canvas);
    }
    Object.defineProperty(cleanups, 'push', {
      value(...callbacks) {
        const length = Array.prototype.push.apply(this, callbacks);
        // An in-flight framework can register more resources after abort.
        // Let the registration finish before running its deinitializer.
        if (failed) queueMicrotask(cleanBoot);
        return length;
      },
    });
    const abort = () => fail(signal.reason || failure('unmounted'));
    signal.addEventListener('abort', abort, { once:true });
    function fail(reason) {
      if (started || failed) return;
      failed = true;
      signal.removeEventListener('abort', abort);
      reject(signal.aborted ? reason : startupFailure(reason));
      // A failed boot has no player to Quit. Release only this loader's hooks.
      cleanBoot();
    }
    try {
      Promise.resolve(create(canvas, {
        ...config,
        deinitializers: cleanups,
        // Replaced by the framework when available. Early cleanup also calls it.
        disableAccessToMediaDevices() {},
        showBanner(text, type) { if (type === 'error') fail(text); },
      }, progress)).then(instance => {
        if (failed) {
          // Unity may need another frame to finish Quit. Startup cleanup may
          // have cancelled that frame already, so release the surface here.
          try { return instance?.Quit?.(); }
          finally { cleanBoot(); }
        }
        signal.removeEventListener('abort', abort);
        started = true;
        resolve(instance);
      }, fail).catch(fail);
    } catch (error) { fail(error); }
  });
}

async function unityPlayer(ctx, options, sdk) {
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
  const bridge = options.bridge !== false;
  function send(packet, epoch = ctx.epoch) {
    if (!bridge || signal.aborted || (leaving.has(canvas) && packet.kind !== 'stage:event')) return;
    if (!player) { queue.push({ packet, epoch }); return; }
    if (epoch !== ctx.epoch) {
      packet = { kind: 'reply', id: packet.id, ok: false, code: 'route_changed' };
    }
    player.SendMessage('Hearthroom', 'Receive', JSON.stringify(packet));
  }
  let stage, rooms, pauseRevision = 0;
  let replay = Promise.resolve();
  function platform() {
    return stage ??= attachUnityStage(sdk,ctx,send,createPlatformBridge,createStageText);
  }
  async function request(id, raw) {
    if (signal.aborted || leaving.has(canvas)) return;
    try {
      const req = JSON.parse(raw);
      if (req.type === 'room') {
        rooms ??= attachRooms(sdk,ctx,send,options.createRoomTurns,platform());
        const epoch = ctx.epoch;
        const response = await rooms(req);
        send({kind:'reply',id,ok:true,...response},epoch);
        return;
      }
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
  if (bridge) {
    canvas.hearthroomRequest = request;
    canvas.hearthroomStage = (...args) => platform().request(...args);
    canvas.hearthroomRoomGame = !!options.roomGame;
  }
  signal.addEventListener('abort', () => {
    delete canvas.hearthroomRequest;
    delete canvas.hearthroomStage;
    delete canvas.hearthroomRoomGame;
    queue.length = 0;
  }, { once: true });
  // Button-only games can use native browser clicks, including taps. Do not
  // preventDefault here: that would suppress the compatibility mouse events.
  if (options.tapOnly === true || options.controls) {
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
      canvas.addEventListener(type, event => event.stopImmediatePropagation(),
        { capture: true, passive: true, signal });
    }
  }
  const input = options.controls && attachControls(canvas, options.controls, signal,
    flag => send({ kind:'mute', flag }));
  player = await startPlayer(create, canvas, {
    dataUrl: urls.data, frameworkUrl: urls.framework, codeUrl: urls.wasm,
    companyName: options.companyName, productName: options.productName, productVersion: options.productVersion,
    matchWebGLToCanvasSize: false,
  }, progress, signal);
  if (!player?.SendMessage || !player?.Quit) {
    await quitPlayer(player, canvas);
    throw failure('invalid_player');
  }
  try { for (const { packet, epoch } of queue.splice(0)) send(packet, epoch); }
  catch (error) { await quitPlayer(player, canvas); throw error; }

  return {
    onEvents(events) { send({ kind: 'events', events: JSON.stringify(events) }); },
    rebuild(state) { send({ kind: 'state', state: JSON.stringify(state) }); },
    pause() {
      pauseRevision++;
      stage?.pause();
      input?.pause(true);
      send({ kind:'pause', flag:true });
    },
    resume() {
      const revision = ++pauseRevision;
      const current = () => revision === pauseRevision && !signal.aborted && !leaving.has(canvas);
      function ready() {
        input?.pause(false);
        send({ kind:'pause', flag:false });
      }
      if (!stage) return ready();
      // A previous room replay can still be pending after another pause.
      replay = replay.then(async () => {
        if (!current()) return;
        await stage.resume();
        if (current()) ready();
      });
    },
    restoreTransient() { stage?.reset(); input?.reset(); },
    setMuted(flag) { if (input) input.mute(flag); else send({ kind: 'mute', flag }); },
    dispose() { return quitPlayer(player, canvas); },
  };
}

export function createUnityAdapter({ sdk, files, options = {}, returnEntry = true }) {
  // The Web loader subscribes on every mount. SDKs without unsubscribe need
  // only one listener per event, pointing to the current mount.
  const handlers = new Map();
  const host = {
    on(name, close) {
      let slot = handlers.get(name);
      if (!slot) {
        slot = {};
        handlers.set(name, slot);
        sdk?.on?.(name, () => {
          if (name === 'stage:close' && sdk.stage?.visible?.()) return;
          const leave = slot.close;
          if (!leave) return;
          if (!liveClients.has(adapter.canvas)) return leave();
          // Let the native bridge finish its exit notification synchronously.
          stopRequests(adapter.canvas);
          queueMicrotask(leave);
        });
      }
      slot.close = close;
      return () => { if (slot.close === close) slot.close = null; };
    },
  };
  const adapter = createWebAdapter({ sdk:host, files, options, loader: ctx => unityPlayer(ctx, options, sdk) });
  const { mount, unmount } = adapter;
  const entry = createReturnEntry({
    sdk, enabled: returnEntry, mount, unmount, mounted: () => !!adapter.canvas,
  });
  adapter.mount = entry.mount;
  adapter.unmount = () => {
    entry.forget();
    unmount();
  };
  return adapter;
}
