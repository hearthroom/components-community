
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
  if (options.tapOnly === true || options.controls) {
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
      canvas.addEventListener(type, event => event.stopImmediatePropagation(),
        { capture: true, passive: true, signal });
    }
  }
  const input = options.controls && attachControls(canvas, options.controls, signal,
    flag => send({ kind:'mute', flag }));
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
    pause() { input?.pause(true); send({ kind: 'pause', flag: true }); },
    resume() { input?.pause(false); send({ kind: 'pause', flag: false }); },
    restoreTransient() { input?.reset(); },
    setMuted(flag) { if (input) input.mute(flag); else send({ kind: 'mute', flag }); },
    dispose() { return player.Quit(); },
  };
}

export function createUnityAdapter({ sdk, files, options = {} }) {
  return createWebAdapter({ sdk, files, options, loader: ctx => unityPlayer(ctx, options) });
}
