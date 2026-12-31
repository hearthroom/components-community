// community/audio-mixer: recorded audio file mixer for Web Audio.
// Handles mobile first-gesture unlock, scene crossfading, multiple ambient loops,
// priority SFX ducking, tab-hide silence, and leak-free teardown.
// Works with game-core's assets.audioBytes or standalone, and accepts an existing
// engine AudioContext and destination node without taking ownership of them.

const DEFAULT_FADE = 0.25;
const DEFAULT_DUCK_LEVEL = 0.45;
const DEFAULT_DUCK_ATTACK = 0.015;
const DEFAULT_DUCK_RELEASE = 0.08;
const DEFAULT_MAX_EFFECTS = 16;
const DEFAULT_MAX_CACHED = 64;
const DEFAULT_RETRY_BASE_MS = 1500;
const DEFAULT_RETRY_MAX_MS = 30000;
const VOLUME_RAMP = 0.015;
const VISIBILITY_HIDE_TC = 0.008;
const VISIBILITY_SHOW_TC = 0.015;
// The mute fade is over by then.
const REST_AFTER_MS = 100;

// The way out. Music and loops have a limiter to themselves and effects have another, so a loud
// effect does not press the music down. What both together still put over the top is bent under it.
const STEADY_LIMIT_DB = -1;
const EFFECTS_LIMIT_DB = -3;
const LIMIT_RATIO = 20;
const BEND_FROM = 0.85;
const CEILING = 0.98;
const BEND_REACH = 4;

function bend(x) {
  const size = Math.abs(x);
  if (size <= BEND_FROM) return x;
  return Math.sign(x) * (BEND_FROM + (CEILING - BEND_FROM) * Math.tanh((size - BEND_FROM) / (CEILING - BEND_FROM)));
}

function makeLimiter(ctx, threshold, nodes) {
  const input = ctx.createGain();
  const press = ctx.createDynamicsCompressor();
  const pressed = ctx.createGain();
  const wait = ctx.createDelay(0.01);
  const straight = ctx.createGain();
  const output = ctx.createGain();
  press.threshold.value = threshold;
  press.knee.value = 0;
  press.ratio.value = LIMIT_RATIO;
  press.attack.value = 0.002;
  press.release.value = 0.12;
  // By the Web Audio standard a compressor adds make-up gain and looks 6 ms ahead. The gain is taken off again.
  const even = 10 ** (((threshold - threshold / LIMIT_RATIO) * 0.6) / 20);
  // A new compressor is nearly silent for its first tenth of a second, which would swallow the sound
  // of the first tap. Until it has settled the sound goes past it, just as late and otherwise untouched.
  const settled = (ctx.currentTime ?? 0) + 0.25;
  wait.delayTime.value = Math.floor(0.006 * ctx.sampleRate) / ctx.sampleRate;
  pressed.gain.value = 0;
  pressed.gain.setValueAtTime(even, settled);
  straight.gain.value = 1;
  straight.gain.setValueAtTime(0, settled);
  input.connect(press);
  press.connect(pressed);
  pressed.connect(output);
  input.connect(wait);
  wait.connect(straight);
  straight.connect(output);
  nodes.push(input, press, pressed, wait, straight, output);
  return { input, output };
}

function clamp(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function isAudioBufferLike(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof value.sampleRate === 'number' &&
    typeof value.length === 'number' &&
    typeof value.duration === 'number'
  );
}

function toArrayBuffer(raw) {
  if (raw instanceof ArrayBuffer) return raw;
  if (ArrayBuffer.isView(raw)) {
    return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  }
  throw new TypeError('audio-mixer: loader must return an ArrayBuffer, TypedArray, or AudioBuffer');
}

function setParamSmooth(param, target, now, tc) {
  if (!param) return;
  if (typeof param.setTargetAtTime === 'function') {
    param.cancelScheduledValues?.(now);
    param.setTargetAtTime(target, now, Math.max(0.001, tc));
  } else {
    param.value = target;
  }
}

export function createAudioMixer(options = {}) {
  const {
    assets = null,
    fetchBuffer = null,
    load = null,
    buffers = null,
    tracks = null,
    audioContext = null,
    destination = null,
    createContext = null,
    volumes: initialVolumes = {},
    fadeSeconds = DEFAULT_FADE,
    duckLevel = DEFAULT_DUCK_LEVEL,
    duckAttack = DEFAULT_DUCK_ATTACK,
    duckRelease = DEFAULT_DUCK_RELEASE,
    maxEffects = DEFAULT_MAX_EFFECTS,
    boost = 1,
    maxCachedBuffers = DEFAULT_MAX_CACHED,
    retryBaseMs = DEFAULT_RETRY_BASE_MS,
    retryMaxMs = DEFAULT_RETRY_MAX_MS,
    onError = null,
  } = options ?? {};

  let ctx = null;
  let outputNode = null;
  let ownsContext = true;

  if (destination) {
    if (audioContext) {
      if (destination.context && destination.context !== audioContext) {
        throw new TypeError('audio-mixer: destination must belong to audioContext');
      }
      ctx = audioContext;
    } else if (destination.context) {
      ctx = destination.context;
    } else {
      throw new TypeError('audio-mixer: destination requires audioContext');
    }
    outputNode = destination;
    ownsContext = false;
  } else if (audioContext) {
    ctx = audioContext;
    outputNode = audioContext.destination;
    ownsContext = false;
  }

  const customLoader = typeof fetchBuffer === 'function'
    ? fetchBuffer
    : typeof load === 'function'
      ? load
      : null;

  const defaultFade = clamp(fadeSeconds, 0, 10, DEFAULT_FADE);
  const duckTarget = clamp(duckLevel, 0, 1, DEFAULT_DUCK_LEVEL);
  const duckIn = clamp(duckAttack, 0.001, 2, DEFAULT_DUCK_ATTACK);
  const duckOut = clamp(duckRelease, 0.001, 5, DEFAULT_DUCK_RELEASE);
  const lift = clamp(boost, 1, 16, 1);
  const effectsCap = Math.round(clamp(maxEffects, 1, 64, DEFAULT_MAX_EFFECTS));
  const cacheCap = Math.round(clamp(maxCachedBuffers, 1, 512, DEFAULT_MAX_CACHED));
  const retryBase = clamp(retryBaseMs, 0, 60000, DEFAULT_RETRY_BASE_MS);
  const retryMax = Math.max(retryBase, clamp(retryMaxMs, 0, 300000, DEFAULT_RETRY_MAX_MS));

  const vol = {
    master: clamp(initialVolumes.master, 0, 1, 1),
    music: clamp(initialVolumes.music, 0, 1, 0.8),
    loops: initialVolumes.loops === undefined ? null : clamp(initialVolumes.loops, 0, 1, 0.8),
    effects: clamp(initialVolumes.effects, 0, 1, 1),
    muted: Boolean(initialVolumes.muted),
  };

  const trackMeta = new Map();
  if (tracks && typeof tracks === 'object') {
    for (const [k, v] of Object.entries(tracks)) {
      if (v && typeof v === 'object') trackMeta.set(k, v);
    }
  }

  const ready = new Map();
  if (buffers instanceof Map) {
    for (const [k, b] of buffers.entries()) {
      if (isAudioBufferLike(b)) ready.set(String(k), b);
    }
  } else if (buffers && typeof buffers === 'object') {
    for (const [k, b] of Object.entries(buffers)) {
      if (isAudioBufferLike(b)) ready.set(String(k), b);
    }
  }

  const inFlight = new Map();
  const pendingAssets = new Set();
  const pendingPreload = new Set();
  const retryState = new Map();
  let retryTimer = null;

  let disposed = false;
  let hidden = false;
  let manuallyPaused = false;
  let stageClosed = false;
  // Muted, and the engine this mixer made is put to sleep: silence would still keep the sound hardware awake.
  let resting = false;
  let restTimer = null;
  let boundSdk = null;
  let stopStageObserver = null;
  let sceneGen = 0;
  let desiredMusic = null;
  let desiredLoops = [];

  // Internal Web Audio bus graph (lazily wired once ctx exists).
  let visibilityGain = null;
  let masterGains = [];
  let graphNodes = [];
  let duckGain = null;
  let musicBus = null;
  let loopsBus = null;
  let effectsBus = null;

  // Voice tracking.
  let activeMusic = null;
  const activeLoops = new Map();
  const activeEffects = new Set();
  const fadingVoices = new Set();
  const cleanups = new Set();

  function effectiveLoopsVolume() {
    return vol.loops === null ? vol.effects : vol.loops;
  }

  function isPaused() {
    return hidden || manuallyPaused || stageClosed;
  }

  function isRunning() {
    return Boolean(ctx && ctx.state === 'running' && !resting);
  }

  function isOnline() {
    return globalThis.navigator?.onLine !== false;
  }

  function clearRetryTimer() {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function isDesiredKey(key) {
    return desiredMusic === key || desiredLoops.includes(key);
  }

  function hasMissingDesiredTrack() {
    if (desiredMusic && (!activeMusic || activeMusic.key !== desiredMusic)) return true;
    for (const k of desiredLoops) {
      if (!activeLoops.has(k)) return true;
    }
    return false;
  }

  function canAttemptLoad(key, fromGesture = false) {
    if (ready.has(key) || inFlight.has(key)) return true;
    if (!isOnline()) return false;
    const st = retryState.get(key);
    if (!st) return true;
    if (Date.now() >= st.nextAt) return true;
    // Allow a single explicit player gesture to rescue a one-off transient blip
    // immediately; subsequent consecutive failures enforce exponential backoff.
    if (fromGesture && st.count === 1) return true;
    return false;
  }

  function scheduleRetry() {
    clearRetryTimer();
    if (disposed || isPaused() || !isRunning() || !isOnline()) return;
    let soonest = Infinity;
    const missing = [];
    if (desiredMusic && (!activeMusic || activeMusic.key !== desiredMusic)) missing.push(desiredMusic);
    for (const k of desiredLoops) {
      if (!activeLoops.has(k)) missing.push(k);
    }
    for (const k of missing) {
      if (ready.has(k) || inFlight.has(k)) continue;
      const st = retryState.get(k);
      if (st && st.nextAt < soonest) soonest = st.nextAt;
    }
    if (!Number.isFinite(soonest)) return;
    const wait = Math.max(0, soonest - Date.now());
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (!disposed && !isPaused() && isRunning()) {
        syncScene(defaultFade);
      }
    }, wait);
    retryTimer.unref?.();
  }

  function clearStageObserver() {
    if (stopStageObserver) {
      const fn = stopStageObserver;
      stopStageObserver = null;
      try { fn(); } catch { /* ignore */ }
    }
  }

  function syncStageVisibility() {
    if (disposed || !boundSdk?.stage) return false;
    let closed;
    if (typeof boundSdk.stage.visible === 'function') {
      closed = !boundSdk.stage.visible();
    } else {
      const el = boundSdk.stage.el?.();
      closed = Boolean(el && typeof el.getAttribute === 'function' && el.getAttribute('data-stage') === 'closed');
    }
    if (stageClosed === closed) return false;
    stageClosed = closed;
    applyVisibility();
    if (!isPaused() && isRunning()) {
      flushPendingPreload();
      syncScene(defaultFade);
    }
    return true;
  }

  function reconcileStageVisible() {
    if (!stageClosed || disposed) return false;
    return syncStageVisibility();
  }

  function watchStageElement(sdk) {
    clearStageObserver();
    if (disposed) return;
    const el = sdk?.stage?.el?.();
    if (!el) return;
    const offs = [];
    if (typeof globalThis.MutationObserver === 'function') {
      try {
        const mo = new globalThis.MutationObserver(() => {
          syncStageVisibility();
        });
        mo.observe(el, { attributes: true, attributeFilter: ['data-stage', 'hidden', 'style', 'class'] });
        offs.push(() => mo.disconnect());
      } catch { /* ignore non-DOM test elements */ }
    }
    if (typeof globalThis.ResizeObserver === 'function') {
      try {
        const ro = new globalThis.ResizeObserver(() => {
          reconcileStageVisible();
        });
        ro.observe(el);
        offs.push(() => ro.disconnect());
      } catch { /* ignore non-DOM test elements */ }
    }
    if (offs.length) {
      stopStageObserver = () => {
        for (const fn of offs) {
          try { fn(); } catch { /* ignore */ }
        }
      };
    }
  }

  function reportError(error, info) {
    if (typeof onError === 'function') {
      try { onError(error, info); } catch { /* never break mixer from error hook */ }
    }
  }

  function releasePendingAsset(key) {
    if (pendingAssets.delete(key)) {
      try { assets?.releaseAudio?.(key); } catch { /* ignore release errors */ }
    }
  }

  function ensureContext() {
    if (disposed) return null;
    if (!ctx) {
      try {
        if (typeof createContext === 'function') {
          ctx = createContext();
        } else {
          const Ctor = globalThis.AudioContext ?? globalThis.webkitAudioContext;
          if (typeof Ctor !== 'function') return null;
          ctx = new Ctor();
        }
        outputNode = ctx?.destination ?? null;
        ownsContext = true;
      } catch (error) {
        reportError(error, { key: null, stage: 'unlock' });
        return null;
      }
    }
    if (!ctx) return null;
    if (!visibilityGain) {
      const dest = outputNode ?? ctx.destination;
      visibilityGain = ctx.createGain();
      const steadyMaster = ctx.createGain();
      const effectsMaster = ctx.createGain();
      duckGain = ctx.createGain();
      musicBus = ctx.createGain();
      loopsBus = ctx.createGain();
      effectsBus = ctx.createGain();

      visibilityGain.gain.value = isPaused() ? 0 : 1;
      masterGains = [steadyMaster, effectsMaster];
      for (const g of masterGains) g.gain.value = masterLevel();
      duckGain.gain.value = 1;
      musicBus.gain.value = vol.music;
      loopsBus.gain.value = effectiveLoopsVolume();
      effectsBus.gain.value = vol.effects;

      musicBus.connect(duckGain);
      loopsBus.connect(duckGain);
      duckGain.connect(steadyMaster);
      effectsBus.connect(effectsMaster);

      const steady = makeLimiter(ctx, STEADY_LIMIT_DB, graphNodes);
      const struck = makeLimiter(ctx, EFFECTS_LIMIT_DB, graphNodes);
      const fit = ctx.createGain();
      const shape = ctx.createWaveShaper();
      fit.gain.value = 1 / BEND_REACH;
      shape.curve = Float32Array.from({ length: 8193 }, (_, i) => bend((i / 4096 - 1) * BEND_REACH));
      steadyMaster.connect(steady.input);
      effectsMaster.connect(struck.input);
      steady.output.connect(fit);
      struck.output.connect(fit);
      fit.connect(shape);
      shape.connect(visibilityGain);
      visibilityGain.connect(dest);
      graphNodes.push(steadyMaster, effectsMaster, duckGain, musicBus, loopsBus, effectsBus, fit, shape, visibilityGain);
    }
    return ctx;
  }

  function masterLevel() {
    return vol.muted ? 0 : vol.master * lift;
  }

  function applyVolumes(immediate = isPaused() || !isRunning()) {
    if (!ctx || !visibilityGain) return;
    const now = ctx.currentTime ?? 0;
    const levels = [
      ...masterGains.map((g) => [g.gain, masterLevel()]),
      [musicBus.gain, vol.music],
      [loopsBus.gain, effectiveLoopsVolume()],
      [effectsBus.gain, vol.effects],
    ];
    for (const [param, level] of levels) {
      if (immediate) {
        param.cancelScheduledValues?.(now);
        param.value = level;
      } else {
        setParamSmooth(param, level, now, VOLUME_RAMP);
      }
    }
  }

  function cancelRest() {
    if (restTimer !== null) {
      clearTimeout(restTimer);
      restTimer = null;
    }
  }

  // Voices kept through the rest go on from the same place when the player unmutes; everything
  // else must end now, or it would be heard then.
  function endStaleVoices() {
    for (const v of [...activeEffects]) killVoice(v);
    for (const v of [...fadingVoices]) killVoice(v);
    if (activeMusic && activeMusic.key !== desiredMusic) killVoice(activeMusic);
    for (const [key, v] of [...activeLoops]) {
      if (!desiredLoops.includes(key)) killVoice(v);
    }
  }

  function rest() {
    cancelRest();
    if (disposed || resting || !vol.muted || !ownsContext || !ctx) return;
    resting = true;
    clearRetryTimer();
    endStaleVoices();
    applyVisibility();
  }

  function restSoon() {
    if (!ownsContext || !ctx || resting || restTimer !== null) return;
    restTimer = setTimeout(rest, REST_AFTER_MS);
    restTimer.unref?.();
  }

  function wake() {
    cancelRest();
    if (!resting) return;
    resting = false;
    applyVolumes(false);
    applyVisibility();
    if (!isPaused() && isRunning()) {
      flushPendingPreload();
      syncScene(defaultFade);
    }
  }

  function applyVisibility() {
    if (!ctx || !visibilityGain) return;
    const now = ctx.currentTime ?? 0;
    const silenced = isPaused();
    setParamSmooth(
      visibilityGain.gain,
      silenced ? 0 : 1,
      now,
      silenced ? VISIBILITY_HIDE_TC : VISIBILITY_SHOW_TC,
    );
    if (silenced) clearRetryTimer();
    if (ownsContext && ctx.state !== 'closed') {
      const asleep = silenced || resting;
      if (asleep && ctx.state === 'running' && typeof ctx.suspend === 'function') {
        Promise.resolve(ctx.suspend()).then(() => {
          if (!disposed && !isPaused() && !resting && ctx?.state === 'suspended') {
            applyVisibility();
          }
        }).catch(() => {});
      } else if (!asleep && (ctx.state === 'suspended' || ctx.state === 'interrupted') && typeof ctx.resume === 'function') {
        Promise.resolve(ctx.resume()).then(() => {
          if (disposed) return;
          if (isPaused() || resting) {
            applyVisibility();
          } else if (isRunning()) {
            flushPendingPreload();
            syncScene(defaultFade);
          }
        }).catch(() => {});
      }
    } else if (!silenced && isRunning()) {
      scheduleRetry();
    }
  }

  function updateDucking() {
    if (!ctx || !duckGain) return;
    let ducked = false;
    for (const v of activeEffects) {
      if (v.priority) { ducked = true; break; }
    }
    const now = ctx.currentTime ?? 0;
    setParamSmooth(duckGain.gain, ducked ? duckTarget : 1, now, ducked ? duckIn : duckOut);
  }

  function killVoice(voice) {
    if (!voice || voice.dead) return;
    voice.dead = true;
    fadingVoices.delete(voice);
    if (activeMusic === voice) activeMusic = null;
    if (activeLoops.get(voice.key) === voice) activeLoops.delete(voice.key);
    const wasEffect = activeEffects.delete(voice);
    voice.source.onended = null;
    try { voice.source.stop(ctx?.currentTime ?? 0); } catch { /* already stopped */ }
    try { voice.source.disconnect(); } catch { /* ignore */ }
    try { voice.gain.disconnect(); } catch { /* ignore */ }
    if (wasEffect && voice.priority) updateDucking();
  }

  function fadeOutVoice(voice, fade) {
    if (!voice || voice.dead) return;
    if (activeMusic === voice) activeMusic = null;
    if (activeLoops.get(voice.key) === voice) activeLoops.delete(voice.key);
    if (voice.fading) return;
    const dur = clamp(fade, 0, 10, defaultFade);
    if (!ctx || dur <= 0 || typeof voice.gain.gain.linearRampToValueAtTime !== 'function') {
      killVoice(voice);
      return;
    }
    voice.fading = true;
    fadingVoices.add(voice);
    const now = ctx.currentTime ?? 0;
    const param = voice.gain.gain;
    if (typeof param.cancelAndHoldAtTime === 'function') {
      param.cancelAndHoldAtTime(now);
    } else {
      const current = Number.isFinite(param.value) ? param.value : voice.level;
      param.cancelScheduledValues?.(now);
      param.setValueAtTime?.(current, now);
    }
    param.linearRampToValueAtTime(0, now + dur);
    voice.source.onended = () => killVoice(voice);
    try { voice.source.stop(now + dur + 0.01); } catch { killVoice(voice); }
  }

  function killFadingByKey(kind, key) {
    for (const v of [...fadingVoices]) {
      if (v.kind === kind && v.key === key) killVoice(v);
    }
  }

  function storeBuffer(key, buffer) {
    if (ready.has(key)) ready.delete(key);
    ready.set(key, buffer);
    if (ready.size > cacheCap) {
      const protectedKeys = new Set(desiredLoops);
      if (desiredMusic) protectedKeys.add(desiredMusic);
      for (const k of ready.keys()) {
        if (ready.size <= cacheCap) break;
        if (!protectedKeys.has(k)) ready.delete(k);
      }
    }
  }

  function ensureBuffer(key) {
    if (disposed || !key) return Promise.resolve(null);
    if (ready.has(key)) {
      const buf = ready.get(key);
      // Touch LRU order.
      ready.delete(key);
      ready.set(key, buf);
      return Promise.resolve(buf);
    }
    if (inFlight.has(key)) return inFlight.get(key);
    const ac = ensureContext();
    if (!ac) return Promise.resolve(null);

    let failed = false;
    const recordFailure = () => {
      if (disposed) return;
      failed = true;
      const prev = retryState.get(key);
      const count = (prev?.count ?? 0) + 1;
      const delay = retryBase > 0 ? Math.min(retryMax, retryBase * (2 ** Math.min(count - 1, 10))) : 0;
      retryState.set(key, { count, nextAt: Date.now() + delay });
    };

    const task = (async () => {
      let raw;
      let ownsAsset = false;
      try {
        if (customLoader) {
          raw = await customLoader(key);
        } else if (assets && typeof assets.audioBytes === 'function') {
          pendingAssets.add(key);
          ownsAsset = true;
          raw = await assets.audioBytes(key);
        } else if (assets && typeof assets.url === 'function' && typeof globalThis.fetch === 'function') {
          const response = await globalThis.fetch(assets.url(key), { credentials: 'omit' });
          if (!response.ok) throw new Error('audio_load_failed');
          raw = await response.arrayBuffer();
        } else {
          return null;
        }
      } catch (error) {
        if (ownsAsset) releasePendingAsset(key);
        if (!disposed) {
          reportError(error, { key, stage: 'load' });
          recordFailure();
        }
        return null;
      }

      if (disposed || !raw) {
        if (ownsAsset) releasePendingAsset(key);
        return null;
      }

      if (isAudioBufferLike(raw)) {
        if (ownsAsset) releasePendingAsset(key);
        retryState.delete(key);
        storeBuffer(key, raw);
        return raw;
      }

      let decoded;
      try {
        const bytes = toArrayBuffer(raw);
        if (disposed) return null;
        decoded = await ac.decodeAudioData(bytes);
      } catch (error) {
        if (!disposed) {
          reportError(error, { key, stage: 'decode' });
          recordFailure();
        }
        return null;
      } finally {
        if (ownsAsset) releasePendingAsset(key);
      }

      if (disposed || !decoded) return null;
      retryState.delete(key);
      storeBuffer(key, decoded);
      return decoded;
    })();

    inFlight.set(key, task);
    task.finally(() => {
      if (inFlight.get(key) === task) inFlight.delete(key);
      if (failed && !disposed && isDesiredKey(key)) scheduleRetry();
    });
    return task;
  }

  function startLoopedVoice(kind, key, buffer, fade) {
    if (disposed || !isRunning() || !buffer) return null;
    ensureContext();
    const meta = trackMeta.get(key) ?? {};
    const level = clamp(meta.gain, 0, 2, 1);
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    source.loop = true;
    if (typeof meta.loopStart === 'number' && meta.loopStart >= 0) source.loopStart = meta.loopStart;
    if (typeof meta.loopEnd === 'number' && meta.loopEnd > 0) source.loopEnd = meta.loopEnd;

    const now = ctx.currentTime ?? 0;
    const dur = clamp(fade, 0, 10, defaultFade);
    if (dur > 0 && typeof gain.gain.linearRampToValueAtTime === 'function') {
      gain.gain.setValueAtTime?.(0, now);
      gain.gain.linearRampToValueAtTime(level, now + dur);
    } else {
      gain.gain.value = level;
    }

    const bus = kind === 'music' ? musicBus : loopsBus;
    source.connect(gain);
    gain.connect(bus);

    const voice = { kind, key, source, gain, level, priority: false, fading: false, dead: false };
    source.onended = () => killVoice(voice);
    source.start(now, meta.offset ?? 0);
    return voice;
  }

  function syncScene(fade = defaultFade, opts = {}) {
    if (resting) endStaleVoices();
    if (disposed || !isRunning()) return;
    const fromGesture = Boolean(opts.fromGesture);
    const gen = sceneGen;

    // 1. Music track:
    //    - Explicit music: null fades out the current track immediately.
    //    - Switching A -> B holds A playing until B finishes decoding, then
    //      crossfades A out and B in together (avoids dead air on slow networks).
    if (!desiredMusic) {
      if (activeMusic) fadeOutVoice(activeMusic, fade);
    } else if (!activeMusic || activeMusic.key !== desiredMusic) {
      const targetKey = desiredMusic;
      const cached = ready.get(targetKey);
      if (cached) {
        if (activeMusic) fadeOutVoice(activeMusic, fade);
        killFadingByKey('music', targetKey);
        activeMusic = startLoopedVoice('music', targetKey, cached, fade);
      } else if (canAttemptLoad(targetKey, fromGesture)) {
        void ensureBuffer(targetKey).then((buf) => {
          if (disposed || !buf || !isRunning()) return;
          if (gen !== sceneGen || desiredMusic !== targetKey) return;
          if (activeMusic && activeMusic.key === targetKey) return;
          if (activeMusic) fadeOutVoice(activeMusic, fade);
          killFadingByKey('music', targetKey);
          activeMusic = startLoopedVoice('music', targetKey, buf, fade);
        });
      }
    }

    // 2. Ambient loops: fade out removed loops immediately (spatial cues must
    //    leave with the scene), keep unchanged loops uninterrupted, fade in added.
    const wantSet = new Set(desiredLoops);
    for (const [key, voice] of [...activeLoops.entries()]) {
      if (!wantSet.has(key)) fadeOutVoice(voice, fade);
    }
    for (const key of desiredLoops) {
      if (activeLoops.has(key)) continue;
      killFadingByKey('loop', key);
      const cached = ready.get(key);
      if (cached) {
        const v = startLoopedVoice('loop', key, cached, fade);
        if (v) activeLoops.set(key, v);
      } else if (canAttemptLoad(key, fromGesture)) {
        void ensureBuffer(key).then((buf) => {
          if (disposed || !buf || !isRunning()) return;
          if (!desiredLoops.includes(key) || activeLoops.has(key)) return;
          killFadingByKey('loop', key);
          const v = startLoopedVoice('loop', key, buf, fade);
          if (v) activeLoops.set(key, v);
        });
      }
    }
    scheduleRetry();
  }

  function flushPendingPreload() {
    if (disposed || !ctx || pendingPreload.size === 0) return;
    const keys = [...pendingPreload];
    pendingPreload.clear();
    for (const k of keys) void ensureBuffer(k);
  }

  async function unlock(opts = {}) {
    if (disposed) return false;
    reconcileStageVisible();
    const ac = ensureContext();
    if (!ac) return false;
    if (resting) return true;
    try {
      if ((ac.state === 'suspended' || ac.state === 'interrupted') && typeof ac.resume === 'function') {
        await ac.resume();
      }
    } catch (error) {
      reportError(error, { key: null, stage: 'unlock' });
      return false;
    }
    if (disposed || !isRunning()) return false;
    if (vol.muted && ownsContext) {
      // The tap has unlocked the engine; there is nothing to load or play until the player unmutes.
      rest();
      return true;
    }
    applyVolumes(true);
    applyVisibility();
    flushPendingPreload();
    syncScene(defaultFade, { fromGesture: Boolean(opts.fromGesture) });
    return true;
  }

  function attachUnlock(target = globalThis.document ?? globalThis.window, signal = null) {
    if (disposed || !target || typeof target.addEventListener !== 'function') return () => {};
    if (signal?.aborted) return () => {};
    const events = ['pointerdown', 'pointerup', 'touchend', 'keydown'];
    let detached = false;

    const detach = () => {
      if (detached) return;
      detached = true;
      cleanups.delete(detach);
      for (const type of events) {
        try { target.removeEventListener(type, onGesture); } catch { /* ignore */ }
      }
      if (signal && typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', detach);
      }
    };

    // Stay attached until detach/abort/dispose so that if mobile OS interrupts
    // the AudioContext later (e.g. phone call -> state 'interrupted'), or a
    // stage reopens, or a transient download failed, the very next tap rescues audio.
    const onGesture = (event) => {
      if (detached || disposed) { detach(); return; }
      if (event && event.isPrimary === false) return;
      if (event && typeof event.button === 'number' && event.button > 0) return;
      reconcileStageVisible();
      if (isPaused() || resting) return;
      if (!isRunning()) {
        void unlock({ fromGesture: true });
      } else if (hasMissingDesiredTrack()) {
        syncScene(defaultFade, { fromGesture: true });
      }
    };

    for (const type of events) target.addEventListener(type, onGesture);
    if (signal && typeof signal.addEventListener === 'function') {
      signal.addEventListener('abort', detach, { once: true });
    }
    cleanups.add(detach);
    return detach;
  }

  function attachLifecycle(opts = {}) {
    if (disposed) return () => {};
    const doc = opts.document === undefined ? globalThis.document : opts.document;
    const win = opts.window === undefined ? globalThis.window : opts.window;
    const sdk = opts.sdk ?? null;
    const signal = opts.signal ?? null;
    if (signal?.aborted) return () => {};

    let detached = false;
    if (sdk) boundSdk = sdk;
    const setHidden = (next) => {
      if (disposed || detached) return;
      const value = Boolean(next);
      if (hidden === value) {
        if (!value) reconcileStageVisible();
        return;
      }
      hidden = value;
      if (!value) reconcileStageVisible();
      applyVisibility();
    };

    const onVisibility = () => setHidden(Boolean(doc?.hidden));
    const onPageHide = () => setHidden(true);
    const onPageShow = () => setHidden(Boolean(doc?.hidden));
    const onFocus = () => { if (!disposed && !detached) reconcileStageVisible(); };
    const onOnline = () => {
      if (disposed || detached) return;
      retryState.clear();
      clearRetryTimer();
      if (!isPaused() && isRunning()) syncScene(defaultFade);
    };

    if (doc && typeof doc.addEventListener === 'function') {
      doc.addEventListener('visibilitychange', onVisibility);
      if (doc.hidden) setHidden(true);
    }
    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('pagehide', onPageHide);
      win.addEventListener('pageshow', onPageShow);
      win.addEventListener('focus', onFocus);
      win.addEventListener('online', onOnline);
    }
    // Observe sdk.stage.el() (data-stage attribute) for BOTH close and reopen instead
    // of subscribing to sdk.on('stage:close'): subscribing to 'stage:close' signals to
    // the sandbox shell that the card replaces the platform's own "Back to game" bar,
    // and the platform has no 'stage:open' event. Observing data-stage silences on close,
    // preserves the platform return bar, and resumes automatically on reopen.
    if (sdk) watchStageElement(sdk);
    const sdkOffs = [];
    if (sdk && typeof sdk.on === 'function') {
      const offDispose = sdk.on('dispose', () => {
        if (!disposed && !detached) dispose();
      });
      if (typeof offDispose === 'function') sdkOffs.push(offDispose);
    }

    const detach = () => {
      if (detached) return;
      detached = true;
      cleanups.delete(detach);
      if (boundSdk === sdk) {
        boundSdk = null;
        clearStageObserver();
      }
      for (const off of sdkOffs) {
        try { off(); } catch { /* ignore */ }
      }
      sdkOffs.length = 0;
      if (doc && typeof doc.removeEventListener === 'function') {
        doc.removeEventListener('visibilitychange', onVisibility);
      }
      if (win && typeof win.removeEventListener === 'function') {
        win.removeEventListener('pagehide', onPageHide);
        win.removeEventListener('pageshow', onPageShow);
        win.removeEventListener('focus', onFocus);
        win.removeEventListener('online', onOnline);
      }
      if (signal && typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', detach);
      }
    };

    if (signal && typeof signal.addEventListener === 'function') {
      signal.addEventListener('abort', detach, { once: true });
    }
    cleanups.add(detach);
    return detach;
  }

  function setScene(next = {}) {
    if (disposed || !next || typeof next !== 'object') return;
    reconcileStageVisible();
    const fade = next.fadeSeconds === undefined ? defaultFade : clamp(next.fadeSeconds, 0, 10, defaultFade);
    let changed = false;

    if ('music' in next) {
      const m = next.music ? String(next.music) : null;
      if (m !== desiredMusic) {
        if (m) retryState.delete(m);
        desiredMusic = m;
        changed = true;
      }
    }
    if ('loops' in next && Array.isArray(next.loops)) {
      const deduped = [];
      const seen = new Set();
      for (const item of next.loops) {
        const k = item ? String(item) : '';
        if (k && !seen.has(k)) {
          seen.add(k);
          deduped.push(k);
        }
      }
      if (deduped.length !== desiredLoops.length || deduped.some((k, i) => k !== desiredLoops[i])) {
        const prev = new Set(desiredLoops);
        for (const k of deduped) {
          if (!prev.has(k)) retryState.delete(k);
        }
        desiredLoops = deduped;
        changed = true;
      }
    }
    if (Array.isArray(next.preload)) {
      for (const item of next.preload) {
        const k = item ? String(item) : '';
        if (!k || ready.has(k)) continue;
        if (isRunning()) {
          if (canAttemptLoad(k)) void ensureBuffer(k);
        } else {
          pendingPreload.add(k);
        }
      }
    }
    if (changed) {
      sceneGen++;
      syncScene(fade);
    } else if (hasMissingDesiredTrack()) {
      syncScene(fade);
    }
  }

  async function preload(keys) {
    if (disposed) return;
    const list = Array.isArray(keys) ? keys : [keys];
    const unique = [];
    const seen = new Set();
    for (const item of list) {
      const k = item ? String(item) : '';
      if (k && !seen.has(k)) {
        seen.add(k);
        unique.push(k);
      }
    }
    if (!ctx || resting) {
      for (const k of unique) pendingPreload.add(k);
      return;
    }
    await Promise.all(unique.map((k) => ensureBuffer(k)));
  }

  function play(key, opts = {}) {
    if (disposed || !key) return null;
    reconcileStageVisible();
    const name = String(key);
    if (!isRunning() || vol.muted || vol.master <= 0 || vol.effects <= 0 || isPaused()) {
      return null;
    }
    const buffer = ready.get(name);
    if (!buffer) {
      // Never queue a stale impact for later; warm the buffer in background if a loader exists.
      if (opts.preload !== false) void ensureBuffer(name);
      return null;
    }
    // Refresh LRU recency for hot one-shot effects.
    ready.delete(name);
    ready.set(name, buffer);
    ensureContext();
    const meta = trackMeta.get(name) ?? {};
    const level = clamp(opts.volume, 0, 2, 1) * clamp(meta.gain, 0, 2, 1);
    if (level <= 0) return null;

    if (activeEffects.size >= effectsCap) {
      let victim = null;
      for (const v of activeEffects) {
        if (!v.priority) { victim = v; break; }
      }
      if (!victim) victim = activeEffects.values().next().value;
      if (victim) killVoice(victim);
    }

    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    source.loop = false;
    const rate = clamp(opts.rate, 0.25, 4, 1);
    if (source.playbackRate && rate !== 1) source.playbackRate.value = rate;
    const detune = clamp(opts.detune, -2400, 2400, 0);
    if (source.detune && detune !== 0) source.detune.value = detune;
    gain.gain.value = level;

    source.connect(gain);
    gain.connect(effectsBus);

    const priority = Boolean(opts.priority);
    const voice = { kind: 'effect', key: name, source, gain, level, priority, fading: false, dead: false };
    activeEffects.add(voice);
    source.onended = () => killVoice(voice);
    if (priority) updateDucking();

    const now = ctx.currentTime ?? 0;
    const delay = clamp(opts.delay, 0, 60, 0);
    const offset = clamp(opts.offset ?? meta.offset, 0, buffer.duration ?? 600, 0);
    const duration = opts.duration ?? meta.duration;
    try {
      if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) {
        source.start(now + delay, offset, duration);
      } else {
        source.start(now + delay, offset);
      }
    } catch {
      killVoice(voice);
      return null;
    }

    return {
      stop() { killVoice(voice); },
    };
  }

  function setVolumes(next = {}) {
    if (disposed || !next || typeof next !== 'object') return;
    if ('master' in next) vol.master = clamp(next.master, 0, 1, vol.master);
    if ('music' in next) vol.music = clamp(next.music, 0, 1, vol.music);
    if ('loops' in next) vol.loops = next.loops === null ? null : clamp(next.loops, 0, 1, effectiveLoopsVolume());
    if ('effects' in next) vol.effects = clamp(next.effects, 0, 1, vol.effects);
    if ('muted' in next) vol.muted = Boolean(next.muted);
    applyVolumes();
    if (vol.muted) restSoon();
    else wake();
  }

  function setMuted(muted) {
    setVolumes({ muted: Boolean(muted) });
  }

  function pause() {
    if (disposed || manuallyPaused) return;
    manuallyPaused = true;
    applyVisibility();
  }

  function resume() {
    if (disposed || (!manuallyPaused && !stageClosed)) return;
    manuallyPaused = false;
    stageClosed = false;
    applyVisibility();
    if (!isPaused() && isRunning()) {
      flushPendingPreload();
      syncScene(defaultFade);
    }
  }

  function setBuffer(key, audioBuffer) {
    if (disposed || !key) return;
    if (!isAudioBufferLike(audioBuffer)) {
      throw new TypeError('audio-mixer: setBuffer expects an AudioBuffer');
    }
    storeBuffer(String(key), audioBuffer);
  }

  function evict(key) {
    ready.delete(String(key));
  }

  function stop(opts = {}) {
    if (disposed) return;
    const fade = resting || opts.fadeSeconds === undefined ? 0 : clamp(opts.fadeSeconds, 0, 10, 0);
    sceneGen++;
    clearRetryTimer();
    retryState.clear();
    desiredMusic = null;
    desiredLoops = [];
    if (fade > 0) {
      if (activeMusic) fadeOutVoice(activeMusic, fade);
      for (const v of [...activeLoops.values()]) fadeOutVoice(v, fade);
      for (const v of [...activeEffects]) killVoice(v);
    } else {
      if (activeMusic) killVoice(activeMusic);
      for (const v of [...activeLoops.values()]) killVoice(v);
      for (const v of [...activeEffects]) killVoice(v);
      for (const v of [...fadingVoices]) killVoice(v);
    }
    updateDucking();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    resting = false;
    sceneGen++;
    cancelRest();
    clearRetryTimer();
    clearStageObserver();
    retryState.clear();
    boundSdk = null;
    stageClosed = false;
    desiredMusic = null;
    desiredLoops = [];
    pendingPreload.clear();

    if (activeMusic) killVoice(activeMusic);
    for (const v of [...activeLoops.values()]) killVoice(v);
    for (const v of [...activeEffects]) killVoice(v);
    for (const v of [...fadingVoices]) killVoice(v);

    for (const fn of [...cleanups]) {
      try { fn(); } catch { /* keep tearing down */ }
    }
    cleanups.clear();

    for (const key of [...pendingAssets]) releasePendingAsset(key);
    inFlight.clear();
    ready.clear();

    for (const node of graphNodes) {
      try { node.disconnect(); } catch { /* ignore */ }
    }
    graphNodes = [];
    masterGains = [];
    musicBus = loopsBus = effectsBus = duckGain = visibilityGain = null;

    if (ownsContext && ctx && ctx.state !== 'closed' && typeof ctx.close === 'function') {
      Promise.resolve(ctx.close()).catch(() => {});
    }
    ctx = null;
    outputNode = null;
  }

  return {
    unlock,
    attachUnlock,
    attachLifecycle,
    setScene,
    preload,
    play,
    setVolumes,
    setMuted,
    pause,
    resume,
    setBuffer,
    evict,
    stop,
    dispose,
    get unlocked() { return resting || isRunning(); },
    get muted() { return vol.muted; },
    get paused() { return isPaused(); },
    get disposed() { return disposed; },
    get context() { return ctx; },
    get volumes() {
      return {
        master: vol.master,
        music: vol.music,
        loops: effectiveLoopsVolume(),
        effects: vol.effects,
        muted: vol.muted,
      };
    },
    get scene() {
      return { music: desiredMusic, loops: [...desiredLoops] };
    },
    get activeVoices() {
      const music = activeMusic ? 1 : 0;
      const loops = activeLoops.size;
      const effects = activeEffects.size;
      const fading = fadingVoices.size;
      return { music, loops, effects, fading, total: music + loops + effects + fading };
    },
    get cachedKeys() { return [...ready.keys()]; },
  };
}
