import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { assetApi } from '../../game-core/src/assets.mjs';
import { createAudioMixer } from '../src/index.mjs';

function makeParam(initial = 1) {
  const events = [];
  return {
    value: initial,
    events,
    setValueAtTime(v, t) { this.value = v; events.push(['set', v, t]); },
    linearRampToValueAtTime(v, t) { this.value = v; events.push(['lin', v, t]); },
    exponentialRampToValueAtTime(v, t) { this.value = v; events.push(['exp', v, t]); },
    setTargetAtTime(v, t, tc) { this.value = v; events.push(['target', v, t, tc]); },
    cancelScheduledValues(t) { events.push(['cancel', t]); },
  };
}

function makeFakeContext(initialState = 'suspended') {
  const nodes = [];
  const sources = [];
  const gains = [];
  let resumeCalls = 0;
  let suspendCalls = 0;
  let closeCalls = 0;
  let decodeCalls = 0;

  const makeNode = (kind, extra = {}) => {
    const n = {
      kind,
      connections: [],
      disconnected: false,
      connect(dest) {
        this.connections.push(dest);
        return dest;
      },
      disconnect() {
        this.disconnected = true;
      },
      ...extra,
    };
    nodes.push(n);
    return n;
  };

  const destination = makeNode('destination');
  const ctx = {
    state: initialState,
    sampleRate: 48000,
    currentTime: 10,
    destination,
    nodes,
    sources,
    gains,
    get resumeCalls() { return resumeCalls; },
    get suspendCalls() { return suspendCalls; },
    get closeCalls() { return closeCalls; },
    get decodeCalls() { return decodeCalls; },
    onResume: null,
    onDecode: null,
    async resume() {
      resumeCalls++;
      if (this.onResume) {
        await this.onResume(this);
        return;
      }
      if (this.state !== 'closed') this.state = 'running';
    },
    async suspend() {
      suspendCalls++;
      if (this.state === 'running') this.state = 'suspended';
    },
    async close() {
      closeCalls++;
      this.state = 'closed';
    },
    async decodeAudioData(bytes) {
      decodeCalls++;
      if (this.onDecode) return this.onDecode(bytes);
      // Mimic Web Audio detaching the transferred ArrayBuffer.
      const copy = structuredClone(bytes, { transfer: [bytes] });
      const view = new Uint8Array(copy);
      return {
        sampleRate: 48000,
        length: Math.max(4800, view.length * 100),
        duration: Math.max(0.1, (view.length * 100) / 48000),
        numberOfChannels: 1,
        tag: view[0] ?? 0,
      };
    },
    createGain() {
      const g = makeNode('gain', { gain: makeParam(1) });
      gains.push(g);
      return g;
    },
    createDynamicsCompressor() {
      return makeNode('compressor', {
        threshold: makeParam(-24), knee: makeParam(30), ratio: makeParam(12), attack: makeParam(0.003), release: makeParam(0.25),
      });
    },
    createDelay() {
      return makeNode('delay', { delayTime: makeParam(0) });
    },
    createWaveShaper() {
      return makeNode('shaper', { curve: null });
    },
    createBufferSource() {
      const s = makeNode('bufferSource', {
        buffer: null,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        playbackRate: makeParam(1),
        detune: makeParam(0),
        onended: null,
        started: null,
        stopped: null,
        ended: false,
        start(when = 0, offset = 0, duration) {
          this.started = duration === undefined ? [when, offset] : [when, offset, duration];
        },
        stop(when = 0) {
          if (this.stopped !== null) return;
          this.stopped = when;
        },
        fireEnded() {
          if (this.ended) return;
          this.ended = true;
          this.onended?.();
        },
      });
      sources.push(s);
      return s;
    },
  };
  destination.context = ctx;
  return ctx;
}

function makeTarget() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, extra = {}) {
      const set = listeners.get(type);
      if (!set) return;
      for (const fn of [...set]) fn({ type, isPrimary: true, button: 0, ...extra });
    },
    count() {
      let total = 0;
      for (const set of listeners.values()) total += set.size;
      return total;
    },
  };
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function flush() {
  return new Promise((r) => setTimeout(r, 0));
}

test('mobile first-gesture unlock: silent before tap, retries on pointerup/interrupted, then starts pending scene and detaches', async () => {
  const ctx = makeFakeContext('suspended');
  let attempt = 0;
  // Simulate iOS Safari where pointerdown fails to transition out of suspended,
  // and pointerup succeeds on the very same first tap.
  ctx.onResume = async (c) => {
    attempt++;
    if (attempt === 1) c.state = 'interrupted';
    else c.state = 'running';
  };

  const target = makeTarget();
  const mixer = createAudioMixer({
    createContext: () => ctx,
    fetchBuffer: async (key) => new Uint8Array([key.charCodeAt(0), 2, 3]).buffer,
  });

  mixer.attachUnlock(target);
  assert.ok(target.count() >= 3);

  // Set scene and trigger an effect BEFORE the user ever taps.
  mixer.setScene({ music: 'theme', loops: ['wind'], preload: ['chime'] });
  assert.equal(mixer.play('chime'), null);
  await flush();
  assert.equal(ctx.sources.length, 0, 'nothing may start before first gesture');
  assert.equal(mixer.unlocked, false);

  // First touch down leaves context interrupted: still silent and listeners remain attached.
  target.dispatch('pointerdown');
  await flush();
  assert.equal(mixer.unlocked, false);
  assert.equal(ctx.sources.length, 0);
  assert.ok(target.count() > 0, 'listeners must stay attached until context is running');

  // Touch release of that same first tap succeeds -> starts desired scene;
  // unlock listeners stay attached to rescue later OS interruptions (e.g. phone call).
  target.dispatch('pointerup');
  await flush();
  await flush();
  assert.equal(mixer.unlocked, true);
  assert.ok(target.count() > 0, 'unlock listeners must remain attached for later interruptions');
  assert.equal(mixer.activeVoices.music, 1);
  assert.equal(mixer.activeVoices.loops, 1);

  // Simulate iPhone phone call putting AudioContext into 'interrupted': next tap rescues it!
  ctx.state = 'interrupted';
  assert.equal(mixer.unlocked, false);
  target.dispatch('pointerdown');
  await flush();
  assert.equal(ctx.state, 'running');
  assert.equal(mixer.unlocked, true);

  mixer.dispose();
  assert.equal(target.count(), 0, 'dispose must detach all unlock listeners');
});

test('game-core assets.audioBytes integration shares one fetch, releases compressed bytes, and late decode after dispose never starts', async (t) => {
  const url = 'https://assets.example/harbor-theme.mp3';
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (address) => {
    requests.push(String(address));
    return new Response(new Uint8Array([42, 43, 44]));
  });
  const assets = assetApi(
    { version: 1, assets: { theme: { url, kind: 'audio', group: 'audio' } } },
    () => {},
  );
  const released = [];
  const origRelease = assets.releaseAudio;
  assets.releaseAudio = (k) => { released.push(k); origRelease(k); };

  await assets.preload('audio');
  const ctx = makeFakeContext('running');
  const mixer = createAudioMixer({ assets, audioContext: ctx });
  await mixer.unlock();
  await mixer.preload(['theme', 'theme']);
  assert.deepEqual(requests, [url], 'must reuse game-core preload without second fetch');
  assert.equal(ctx.decodeCalls, 1);
  assert.deepEqual(released, ['theme'], 'must release compressed bytes after decode');

  // Calling play works from decoded cache with no extra fetch or decode.
  const voice = mixer.play('theme');
  assert.ok(voice);
  assert.equal(requests.length, 1);
  assert.equal(ctx.decodeCalls, 1);
  mixer.dispose();

  // Late download after dispose must neither decode nor evict a reopened mixer's download.
  const slow = deferred();
  const lateReleased = [];
  const customAssets = {
    audioBytes: () => slow.promise,
    releaseAudio: (k) => lateReleased.push(k),
  };
  const ctx2 = makeFakeContext('running');
  const mixer2 = createAudioMixer({ assets: customAssets, audioContext: ctx2 });
  await mixer2.unlock();
  mixer2.setScene({ music: 'slow-theme' });
  mixer2.dispose();
  assert.deepEqual(lateReleased, ['slow-theme'], 'dispose releases pending audio key once');

  slow.resolve(new Uint8Array([9, 9]).buffer);
  await flush();
  await flush();
  assert.equal(ctx2.decodeCalls, 0, 'late download after dispose must never start decode');
  assert.equal(ctx2.sources.length, 0);
  assert.deepEqual(lateReleased, ['slow-theme'], 'late completion must not double-release');
});

test('standalone without game-core and external AudioContext + destination: never closes external context', async () => {
  const externalCtx = makeFakeContext('running');
  const engineBus = externalCtx.createGain();
  engineBus.context = externalCtx;

  const otherCtx = makeFakeContext('running');
  assert.throws(
    () => createAudioMixer({ audioContext: otherCtx, destination: engineBus }),
    TypeError,
    'mismatched destination context must throw TypeError',
  );

  // Passing destination alone derives audioContext from destination.context.
  const mixer = createAudioMixer({
    destination: engineBus,
    fetchBuffer: async (key) => ({
      sampleRate: 48000,
      length: 48000,
      duration: 1,
      numberOfChannels: 2,
      key,
    }),
  });
  await mixer.unlock();
  await mixer.preload(['coin']);
  const handle = mixer.play('coin');
  assert.ok(handle);

  // Confirm mixer output connects into engineBus, NOT directly into externalCtx.destination.
  const connectedToBus = externalCtx.gains.some((g) => g.connections.includes(engineBus));
  assert.equal(connectedToBus, true, 'mixer master output must connect to caller destination');
  assert.equal(
    externalCtx.gains.some((g) => g.connections.includes(externalCtx.destination)),
    false,
    'mixer must not bypass caller destination',
  );

  mixer.dispose();
  assert.equal(externalCtx.closeCalls, 0, 'dispose must NEVER close a caller-owned AudioContext');
  assert.equal(mixer.activeVoices.total, 0);
});

test('rapid scene switching: no overlapping music, late-decode ghost tracks rejected, surviving loops stay uninterrupted', async () => {
  const gates = {
    musicA: deferred(),
    musicB: deferred(),
    musicC: deferred(),
    wind: deferred(),
    rain: deferred(),
    hearth: deferred(),
  };
  const ctx = makeFakeContext('running');
  const mixer = createAudioMixer({
    audioContext: ctx,
    fadeSeconds: 0.2,
    fetchBuffer: (key) => gates[key].promise,
  });
  await mixer.unlock();

  // Start Scene 1 (musicA + wind).
  mixer.setScene({ music: 'musicA', loops: ['wind'] });
  gates.musicA.resolve(new Uint8Array([1]).buffer);
  gates.wind.resolve(new Uint8Array([10]).buffer);
  await flush();
  await flush();
  assert.equal(mixer.activeVoices.music, 1);
  assert.equal(mixer.activeVoices.loops, 1);
  const windSource = ctx.sources.find((s) => s.buffer?.tag === 10);
  assert.ok(windSource);

  // Rapidly switch Scene 1 -> Scene 2 (musicB + rain) -> Scene 3 (musicC + wind + hearth)
  // while musicB and rain are still downloading!
  mixer.setScene({ music: 'musicB', loops: ['wind', 'rain'] });
  mixer.setScene({ music: 'musicC', loops: ['wind', 'hearth'] });

  // Resolve musicC & hearth first, then resolve stale musicB & rain late!
  gates.musicC.resolve(new Uint8Array([3]).buffer);
  gates.hearth.resolve(new Uint8Array([30]).buffer);
  await flush();
  await flush();

  gates.musicB.resolve(new Uint8Array([2]).buffer);
  gates.rain.resolve(new Uint8Array([20]).buffer);
  await flush();
  await flush();

  // Stale musicB (tag 2) and rain (tag 20) must NEVER have started any AudioBufferSourceNode.
  assert.equal(ctx.sources.some((s) => s.buffer?.tag === 2), false, 'stale musicB must never play');
  assert.equal(ctx.sources.some((s) => s.buffer?.tag === 20), false, 'stale rain loop must never play');
  assert.equal(mixer.activeVoices.music, 1, 'at most one non-fading music track');
  assert.equal(mixer.activeVoices.loops, 2, 'wind + hearth active');

  // Surviving loop `wind` must NOT have been stopped or re-triggered.
  assert.equal(windSource.stopped, null, 'unchanged loop must keep playing uninterrupted');
  assert.equal(ctx.sources.filter((s) => s.buffer?.tag === 10).length, 1);

  // Quick back-and-forth musicC -> musicA -> musicC while musicA is still fading out: never double-plays.
  mixer.setScene({ music: 'musicA' });
  mixer.setScene({ music: 'musicC' });
  await flush();
  assert.equal(mixer.activeVoices.music, 1);
  assert.equal(mixer.scene.music, 'musicC');

  mixer.dispose();
});

test('priority effects duck music and loops together and recover only after all overlapping priority voices end', async () => {
  const ctx = makeFakeContext('running');
  const mixer = createAudioMixer({
    audioContext: ctx,
    duckLevel: 0.4,
    duckAttack: 0.01,
    duckRelease: 0.05,
    buffers: {
      bgm: { sampleRate: 48000, length: 48000, duration: 1, numberOfChannels: 1 },
      amb: { sampleRate: 48000, length: 48000, duration: 1, numberOfChannels: 1 },
      chime: { sampleRate: 48000, length: 24000, duration: 0.5, numberOfChannels: 1 },
      alert: { sampleRate: 48000, length: 24000, duration: 0.5, numberOfChannels: 1 },
    },
  });
  await mixer.unlock();
  mixer.setScene({ music: 'bgm', loops: ['amb'] });
  await flush();

  // Identify duckGain: the internal gain whose setTargetAtTime hits duckLevel (0.4).
  const v1 = mixer.play('chime', { priority: true });
  const v2 = mixer.play('alert', { priority: true });
  assert.ok(v1 && v2);

  const duckGain = ctx.gains.find((g) => g.gain.events.some((e) => e[0] === 'target' && e[1] === 0.4));
  assert.ok(duckGain, 'duckGain must duck to duckLevel (0.4)');

  // Ending the first priority voice while the second is still active must NOT recover ducking yet.
  v1.stop();
  const lastAfterFirst = duckGain.gain.events.at(-1);
  assert.equal(lastAfterFirst[1], 0.4, 'must stay ducked while second priority voice is active');

  // Ending the second priority voice recovers duckGain smoothly back to 1.
  v2.stop();
  const lastAfterSecond = duckGain.gain.events.at(-1);
  assert.equal(lastAfterSecond[0], 'target');
  assert.equal(lastAfterSecond[1], 1);

  mixer.dispose();
});

test('tab hide / pagehide / stage close and reopen silence and auto-resume while preserving user mute', async (t) => {
  const ctx = makeFakeContext('running');
  const doc = Object.assign(makeTarget(), { hidden: false });
  const win = makeTarget();
  const sdkListeners = new Map();
  let stageVisible = true;
  let stageAttr = 'full';
  const observers = [];
  const fakeStageEl = {
    getAttribute(name) { return name === 'data-stage' ? stageAttr : null; },
    setStage(state) {
      stageAttr = state;
      stageVisible = state !== 'closed';
      for (const cb of [...observers]) cb();
    },
  };
  const origMO = globalThis.MutationObserver;
  globalThis.MutationObserver = class {
    constructor(cb) { this.cb = cb; }
    observe() { observers.push(this.cb); }
    disconnect() {
      const i = observers.indexOf(this.cb);
      if (i >= 0) observers.splice(i, 1);
    }
  };
  t.after(() => { globalThis.MutationObserver = origMO; });

  const sdk = {
    stage: { visible: () => stageVisible, el: () => fakeStageEl },
    on(event, fn) {
      if (!sdkListeners.has(event)) sdkListeners.set(event, new Set());
      sdkListeners.get(event).add(fn);
    },
  };

  const mixer = createAudioMixer({
    createContext: () => ctx,
    buffers: { bgm: { sampleRate: 48000, length: 48000, duration: 1, numberOfChannels: 1 } },
  });
  await mixer.unlock();
  mixer.attachLifecycle({ document: doc, window: win, sdk });
  // Must NOT subscribe to stage:close so the sandbox shell keeps its "Back to game" return bar.
  assert.equal(sdkListeners.has('stage:close'), false, 'must not subscribe to stage:close');
  mixer.setScene({ music: 'bgm' });
  await flush();
  assert.equal(mixer.paused, false);

  // Switch tab away -> immediately silenced and owned context suspended.
  doc.hidden = true;
  doc.dispatch('visibilitychange');
  assert.equal(mixer.paused, true);
  assert.equal(ctx.suspendCalls, 1);

  // Return to tab -> unpaused and context resumed.
  doc.hidden = false;
  doc.dispatch('visibilitychange');
  await flush();
  assert.equal(mixer.paused, false);
  assert.ok(ctx.resumeCalls >= 1);

  // Mute while visible, then hide and return -> user muted state MUST stay true.
  mixer.setMuted(true);
  win.dispatch('pagehide');
  assert.equal(mixer.paused, true);
  win.dispatch('pageshow');
  await flush();
  assert.equal(mixer.paused, false);
  assert.equal(mixer.muted, true);
  mixer.setMuted(false);

  // Stage closes (data-stage="closed") -> silences immediately.
  fakeStageEl.setStage('closed');
  assert.equal(mixer.paused, true);
  // Stage reopens (data-stage="full") -> auto-resumes WITHOUT author calling resume()!
  fakeStageEl.setStage('full');
  await flush();
  assert.equal(mixer.paused, false);
  assert.equal(ctx.state, 'running');

  // Repeat close/reopen works repeatedly, then dispose tears everything down cleanly.
  fakeStageEl.setStage('closed');
  assert.equal(mixer.paused, true);
  fakeStageEl.setStage('full');
  await flush();
  assert.equal(mixer.paused, false);

  for (const fn of sdkListeners.get('dispose')) fn();
  assert.equal(mixer.disposed, true);
  assert.equal(doc.count(), 0);
  assert.equal(win.count(), 0);
  assert.equal(observers.length, 0, 'stage MutationObserver must disconnect on dispose');
  assert.equal(ctx.closeCalls, 1);
});

test('repeated enter/exit cycles leak zero voices, listeners, nodes, or pending audio releases', async () => {
  const externalCtx = makeFakeContext('running');
  const doc = Object.assign(makeTarget(), { hidden: false });
  const win = makeTarget();
  const stage = makeTarget();
  const pendingAssets = new Set();
  const assets = {
    async audioBytes(key) {
      pendingAssets.add(key);
      return new Uint8Array([key.length, 1, 2]).buffer;
    },
    releaseAudio(key) {
      pendingAssets.delete(key);
    },
  };

  for (let i = 0; i < 30; i++) {
    const ac = new AbortController();
    const mixer = createAudioMixer({
      assets,
      audioContext: externalCtx,
      fadeSeconds: 0.05,
    });
    mixer.attachUnlock(stage, ac.signal);
    mixer.attachLifecycle({ document: doc, window: win, signal: ac.signal });
    await mixer.unlock();
    mixer.setScene({
      music: `track-${i % 3}`,
      loops: [`loop-${i % 2}`, 'shared-loop'],
      preload: ['fx-hit'],
    });
    await flush();
    await flush();
    mixer.play('fx-hit', { priority: true });
    mixer.setScene({ music: `track-${(i + 1) % 3}`, loops: ['shared-loop'] });
    doc.hidden = true;
    doc.dispatch('visibilitychange');
    doc.hidden = false;
    doc.dispatch('visibilitychange');
    mixer.dispose();
    mixer.dispose(); // idempotent
    ac.abort();

    assert.equal(mixer.activeVoices.total, 0);
    assert.equal(mixer.cachedKeys.length, 0);
    assert.equal(pendingAssets.size, 0);
  }

  assert.equal(stage.count(), 0, 'zero unlock listeners leaked');
  assert.equal(doc.count(), 0, 'zero document listeners leaked');
  assert.equal(win.count(), 0, 'zero window listeners leaked');
  assert.equal(externalCtx.closeCalls, 0, 'external AudioContext never closed');
  // Every BufferSourceNode created across all 30 cycles was stopped and disconnected.
  assert.ok(externalCtx.sources.length > 0);
  for (const s of externalCtx.sources) {
    assert.equal(s.disconnected, true, 'every BufferSourceNode must be disconnected on dispose');
    assert.notEqual(s.stopped, null, 'every BufferSourceNode must be stopped on dispose');
  }
  for (const g of externalCtx.gains) {
    assert.equal(g.disconnected, true, 'every GainNode must be disconnected on dispose');
  }
});

test('older core url-only fallback, decode failure recovery via onError, voice/cache caps, track loop points, and dist parity', async (t) => {
  // 1. src/index.mjs and dist/index.mjs stay byte-for-byte identical.
  const src = readFileSync(new URL('../src/index.mjs', import.meta.url), 'utf8');
  const dist = readFileSync(new URL('../dist/index.mjs', import.meta.url), 'utf8');
  assert.equal(dist, src, 'dist/index.mjs must match src/index.mjs');

  // 2. Legacy assets API (url only, no audioBytes) loads once and retries after failure.
  let failOnce = true;
  t.mock.method(globalThis, 'fetch', async () => {
    if (failOnce) {
      failOnce = false;
      return new Response(null, { status: 500 });
    }
    return new Response(new Uint8Array([7, 8, 9]));
  });
  const errors = [];
  const ctx = makeFakeContext('running');
  const legacyAssets = { url: (k) => `https://assets.example/${k}.mp3` };
  const mixer = createAudioMixer({
    assets: legacyAssets,
    audioContext: ctx,
    maxEffects: 2,
    maxCachedBuffers: 2,
    tracks: {
      loopA: { gain: 0.75, loopStart: 0.05, loopEnd: 1.95 },
      hit: { gain: 0.9, offset: 0.02, duration: 0.25 },
    },
    onError: (err, info) => errors.push({ msg: err.message, ...info }),
  });
  await mixer.unlock();

  await mixer.preload(['loopA']);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].stage, 'load');
  assert.equal(mixer.cachedKeys.length, 0);

  // Retry succeeds cleanly.
  await mixer.preload(['loopA']);
  assert.deepEqual(mixer.cachedKeys, ['loopA']);

  // Track loopStart / loopEnd applied on looped voice.
  mixer.setScene({ loops: ['loopA'] });
  await flush();
  const loopSrc = ctx.sources.at(-1);
  assert.equal(loopSrc.loop, true);
  assert.equal(loopSrc.loopStart, 0.05);
  assert.equal(loopSrc.loopEnd, 1.95);

  // maxCachedBuffers=2 evicts idle keys without evicting active scene loopA.
  mixer.setBuffer('hit', { sampleRate: 48000, length: 24000, duration: 0.5, numberOfChannels: 1 });
  mixer.setBuffer('idle2', { sampleRate: 48000, length: 24000, duration: 0.5, numberOfChannels: 1 });
  assert.equal(mixer.cachedKeys.includes('loopA'), true, 'active scene loop must be protected from LRU eviction');
  assert.equal(mixer.cachedKeys.length, 2);

  // maxEffects=2 evicts oldest non-priority voice while keeping priority voice alive.
  mixer.setBuffer('hit', { sampleRate: 48000, length: 24000, duration: 0.5, numberOfChannels: 1 });
  const prio = mixer.play('hit', { priority: true });
  const fx1 = mixer.play('hit');
  const fx2 = mixer.play('hit');
  assert.ok(prio && fx1 && fx2);
  assert.equal(mixer.activeVoices.effects, 2, 'effects count capped at maxEffects=2');
  const hitSrc = ctx.sources.at(-1);
  assert.deepEqual(hitSrc.started, [10, 0.02, 0.25]);

  // stop({ fadeSeconds: 0.1 }) clears desired scene and resets ducking.
  mixer.stop({ fadeSeconds: 0.1 });
  assert.deepEqual(mixer.scene, { music: null, loops: [] });
  assert.equal(mixer.activeVoices.effects, 0);
  assert.equal(mixer.activeVoices.fading, 1);

  mixer.dispose();
  assert.equal(mixer.activeVoices.total, 0);
});

test('async suspend/resume race reconciles cleanly, sdk.on unsubscribers run on detach, and source.start throw releases ducking', async () => {
  // 1. Deferred suspend/resume race on owned AudioContext.
  let suspendGate = null;
  let resumeGate = null;
  const ctx = makeFakeContext('running');
  ctx.suspend = async () => {
    const g = suspendGate;
    if (g) await g.promise;
    if (ctx.state === 'running') ctx.state = 'suspended';
  };
  ctx.resume = async () => {
    const g = resumeGate;
    if (g) await g.promise;
    if (ctx.state !== 'closed') ctx.state = 'running';
  };

  const doc = Object.assign(makeTarget(), { hidden: false });
  let sdkUnsubCalls = 0;
  const sdk = {
    stage: { visible: () => true },
    on() { return () => { sdkUnsubCalls++; }; },
  };
  const mixer = createAudioMixer({
    createContext: () => ctx,
    maxCachedBuffers: 2,
    buffers: {
      hot: { sampleRate: 48000, length: 24000, duration: 0.5, numberOfChannels: 1 },
      cold: { sampleRate: 48000, length: 24000, duration: 0.5, numberOfChannels: 1 },
    },
  });
  await mixer.unlock();
  const detachLifecycle = mixer.attachLifecycle({ document: doc, sdk });

  // Hide while suspend() is in flight, then show before suspend() resolves -> must reconcile back to running.
  suspendGate = deferred();
  doc.hidden = true;
  doc.dispatch('visibilitychange');
  doc.hidden = false;
  doc.dispatch('visibilitychange');
  suspendGate.resolve();
  suspendGate = null;
  await flush();
  await flush();
  assert.equal(mixer.paused, false);
  assert.equal(ctx.state, 'running', 'must reconcile back to running after delayed suspend');

  // Symmetrically: suspend, then start slow resume(), hide before resume() resolves -> must re-suspend!
  doc.hidden = true;
  doc.dispatch('visibilitychange');
  await flush();
  assert.equal(ctx.state, 'suspended');

  resumeGate = deferred();
  doc.hidden = false;
  doc.dispatch('visibilitychange');
  doc.hidden = true;
  doc.dispatch('visibilitychange');
  resumeGate.resolve();
  resumeGate = null;
  await flush();
  await flush();
  assert.equal(mixer.paused, true);
  assert.equal(ctx.state, 'suspended', 'must re-suspend when hidden before slow resume finishes');

  // Return cleanly so we can test LRU refresh and source.start failure.
  doc.hidden = false;
  doc.dispatch('visibilitychange');
  await flush();
  assert.equal(ctx.state, 'running');

  // 2. play() refreshes LRU recency so `hot` survives eviction when a third buffer is inserted.
  assert.ok(mixer.play('hot'));
  mixer.setBuffer('newer', { sampleRate: 48000, length: 24000, duration: 0.5, numberOfChannels: 1 });
  assert.equal(mixer.cachedKeys.includes('hot'), true, 'hot SFX refreshed by play() must survive LRU eviction');
  assert.equal(mixer.cachedKeys.includes('cold'), false, 'cold buffer should be evicted first');

  // 3. If source.start throws on a priority sound, voice is cleaned up and ducking does not stick.
  const origCreateSrc = ctx.createBufferSource.bind(ctx);
  ctx.createBufferSource = () => {
    const s = origCreateSrc();
    s.start = () => { throw new Error('context closed externally'); };
    return s;
  };
  assert.equal(mixer.play('hot', { priority: true }), null);
  assert.equal(mixer.activeVoices.effects, 1, 'failed priority voice must not leak into activeEffects');

  // 4. detachLifecycle invokes sdk.on() unsubscribe callback (dispose).
  detachLifecycle();
  assert.equal(sdkUnsubCalls, 1);
  mixer.dispose();
});

test('download failure recovers automatically via backoff, gesture, or online event without offline hammering', async () => {
  let fail = true;
  let loads = 0;
  const ctx = makeFakeContext('suspended');
  const stage = makeTarget();
  const win = makeTarget();
  const mixer = createAudioMixer({
    createContext: () => ctx,
    retryBaseMs: 40,
    retryMaxMs: 200,
    fetchBuffer: async () => {
      loads++;
      if (fail) throw new Error('network down');
      return new Uint8Array([11, 12, 13]).buffer;
    },
  });
  mixer.attachUnlock(stage);
  mixer.attachLifecycle({ document: null, window: win });

  // 1. Initial load fails on first tap.
  mixer.setScene({ music: 'theme' });
  stage.dispatch('pointerdown');
  await flush();
  await flush();
  assert.equal(loads, 1);
  assert.equal(mixer.activeVoices.music, 0);

  // 2. Repeated setScene({ music: 'theme' }) calls inside backoff window must NOT hammer fetch.
  for (let i = 0; i < 20; i++) mixer.setScene({ music: 'theme' });
  await flush();
  assert.equal(loads, 1, 'same-scene spam during backoff must not hammer loader');

  // 3. Even 10 rapid taps while network is STILL down only attempt one gesture rescue then back off!
  for (let i = 0; i < 10; i++) stage.dispatch('pointerdown');
  await flush();
  await flush();
  assert.equal(loads, 2, 'repeated taps while still offline must respect backoff after 1st gesture rescue');

  // 4. Network recovers -> window 'online' event recovers music immediately without tapping!
  fail = false;
  win.dispatch('online');
  await flush();
  await flush();
  assert.equal(loads, 3);
  assert.equal(mixer.activeVoices.music, 1);

  // 5. Verify automatic timer recovery with zero extra taps or setScene calls (for a new track).
  fail = true;
  mixer.setScene({ music: 'track2' });
  await flush();
  await flush();
  const loadsBeforeTimer = loads;
  fail = false;
  await new Promise((r) => setTimeout(r, 70));
  await flush();
  assert.ok(loads > loadsBeforeTimer, 'automatic backoff timer must retry once backoff elapses');
  assert.equal(mixer.activeVoices.music, 1);
  assert.equal(mixer.scene.music, 'track2');

  mixer.dispose();
});

test('slow-network music switch holds old track until new track decodes (gapless crossfade), while music: null fades out immediately', async () => {
  const gateB = deferred();
  const ctx = makeFakeContext('running');
  const mixer = createAudioMixer({
    audioContext: ctx,
    fadeSeconds: 0.2,
    buffers: { musicA: { sampleRate: 48000, length: 48000, duration: 1, numberOfChannels: 1, tag: 1 } },
    fetchBuffer: async (key) => {
      if (key === 'musicB') return gateB.promise;
      return new Uint8Array([99]).buffer;
    },
  });
  await mixer.unlock();

  // Start musicA.
  mixer.setScene({ music: 'musicA' });
  await flush();
  const srcA = ctx.sources.at(-1);
  assert.equal(mixer.activeVoices.music, 1);
  assert.equal(srcA.stopped, null);

  // Request musicB (slow download): musicA MUST stay playing (no dead-air gap while B downloads).
  mixer.setScene({ music: 'musicB' });
  await flush();
  assert.equal(srcA.stopped, null, 'old music must hold until new music finishes decoding');
  assert.equal(mixer.activeVoices.fading, 0);

  // Switching back to musicA before B finishes keeps musicA completely uninterrupted!
  mixer.setScene({ music: 'musicA' });
  await flush();
  assert.equal(srcA.stopped, null);
  assert.equal(ctx.sources.length, 1);

  // Request musicB again and resolve it -> NOW musicA fades out simultaneously as musicB fades in!
  mixer.setScene({ music: 'musicB' });
  gateB.resolve(new Uint8Array([2]).buffer);
  await flush();
  await flush();
  assert.notEqual(srcA.stopped, null, 'old music must fade out once new music is ready');
  assert.equal(mixer.activeVoices.music, 1);
  assert.equal(mixer.scene.music, 'musicB');

  // Explicit music: null still fades out immediately without waiting for any download.
  const srcB = ctx.sources.at(-1);
  mixer.setScene({ music: null });
  assert.notEqual(srcB.stopped, null, 'music: null must fade out immediately');
  assert.equal(mixer.activeVoices.music, 0);

  mixer.dispose();
});

// ---- Mute rests the audio engine the mixer made.
const settle = (ms = 150) => new Promise((r) => { setTimeout(r, ms); });
async function playing(options = {}) {
  const ctx = makeFakeContext('suspended');
  const loaded = [];
  const mixer = createAudioMixer({
    createContext: () => ctx,
    fetchBuffer: async (key) => { loaded.push(key); return new Uint8Array([key.charCodeAt(0), 2, 3]).buffer; },
    ...options,
  });
  mixer.setScene({ music: 'theme', loops: ['wind'], preload: ['chime'] });
  await mixer.unlock();
  await flush();
  await flush();
  return { ctx, mixer, loaded };
}

test('mute rests the engine the mixer made; unmute goes on with the same music from where it was', async () => {
  const { ctx, mixer } = await playing();
  const [music, wind] = ctx.sources;
  assert.equal(ctx.state, 'running');

  mixer.setMuted(true);
  assert.equal(ctx.state, 'running', 'the short fade is heard out first');
  await settle();
  assert.equal(ctx.state, 'suspended');
  assert.equal(mixer.unlocked, true, 'a muted game still counts as unlocked');
  assert.equal(mixer.activeVoices.music, 1);

  mixer.setMuted(false);
  await flush();
  await flush();
  assert.equal(ctx.state, 'running');
  assert.equal(ctx.sources.length, 2, 'nothing is started over');
  assert.equal(music.stopped, null);
  assert.equal(wind.stopped, null);
  mixer.dispose();
});

test('a quick mute and unmute never rests the engine', async () => {
  const { ctx, mixer } = await playing();
  mixer.setMuted(true);
  mixer.setMuted(false);
  await settle();
  assert.equal(ctx.suspendCalls, 0);
  assert.equal(ctx.state, 'running');
  mixer.dispose();
});

test('effects asked for or still sounding when muted are not played after unmute', async () => {
  const { ctx, mixer } = await playing();
  assert.ok(mixer.play('chime', { delay: 5, priority: true }));
  const early = ctx.sources.at(-1);
  const before = ctx.sources.length;
  mixer.setMuted(true);
  for (let i = 0; i < 10; i++) assert.equal(mixer.play('chime'), null);
  await settle();
  assert.notEqual(early.stopped, null, 'an effect waiting for its delay is dropped');
  for (let i = 0; i < 10; i++) assert.equal(mixer.play('chime'), null);
  mixer.setMuted(false);
  await flush();
  await flush();
  assert.equal(mixer.activeVoices.effects, 0);
  assert.equal(ctx.sources.length, before, 'no late effects');
  assert.ok(mixer.play('chime'), 'effects work again');
  mixer.dispose();
});

test('a scene set while muted downloads nothing, and the old one is not heard on unmute', async () => {
  const { ctx, mixer, loaded } = await playing();
  mixer.setMuted(true);
  await settle();
  const before = [...loaded];
  mixer.setScene({ music: 'night', loops: ['rain'] });
  await flush();
  assert.deepEqual(loaded, before);
  assert.equal(mixer.activeVoices.total, 0, 'the old scene has ended');
  mixer.setMuted(false);
  await flush();
  await flush();
  await flush();
  assert.deepEqual(loaded.slice(before.length).sort(), ['night', 'rain']);
  assert.equal(mixer.activeVoices.music, 1);
  assert.equal(mixer.activeVoices.loops, 1);
  mixer.dispose();
});

test('taps and returning to the page do not wake a muted engine', async () => {
  const { ctx, mixer } = await playing();
  const target = makeTarget();
  const doc = Object.assign(makeTarget(), { hidden: false });
  mixer.attachUnlock(target);
  mixer.attachLifecycle({ document: doc, window: makeTarget() });
  mixer.setMuted(true);
  await settle();
  const resumes = ctx.resumeCalls;
  target.dispatch('pointerdown');
  target.dispatch('pointerup');
  doc.hidden = true;
  doc.dispatch('visibilitychange');
  doc.hidden = false;
  doc.dispatch('visibilitychange');
  await flush();
  assert.equal(ctx.resumeCalls, resumes);
  assert.equal(ctx.state, 'suspended');
  mixer.setMuted(false);
  await flush();
  assert.equal(ctx.state, 'running');
  mixer.dispose();
});

test('a game that starts muted is unlocked by the first tap, then rests without downloading', async () => {
  const ctx = makeFakeContext('suspended');
  const loaded = [];
  const target = makeTarget();
  const mixer = createAudioMixer({
    createContext: () => ctx, volumes: { muted: true },
    fetchBuffer: async (key) => { loaded.push(key); return new Uint8Array([1, 2, 3]).buffer; },
  });
  mixer.setScene({ music: 'theme' });
  mixer.attachUnlock(target);
  target.dispatch('pointerdown');
  await settle();
  assert.equal(mixer.unlocked, true);
  assert.equal(ctx.state, 'suspended');
  assert.deepEqual(loaded, []);
  mixer.setMuted(false);
  await flush();
  await flush();
  await flush();
  assert.deepEqual(loaded, ['theme']);
  assert.equal(mixer.activeVoices.music, 1);
  mixer.dispose();
});

test('mute never rests an engine that belongs to the game', async () => {
  const ctx = makeFakeContext('running');
  const mixer = createAudioMixer({ audioContext: ctx, fetchBuffer: async () => new Uint8Array([1, 2, 3]).buffer });
  mixer.setScene({ music: 'theme' });
  await flush();
  await flush();
  mixer.setMuted(true);
  await settle();
  assert.equal(ctx.suspendCalls, 0);
  assert.equal(ctx.state, 'running');
  mixer.dispose();
});

test('the mixer can be disposed while the mute fade is still running', async () => {
  const { ctx, mixer } = await playing();
  mixer.setMuted(true);
  mixer.dispose();
  await settle();
  assert.equal(ctx.suspendCalls, 0);
  assert.equal(ctx.state, 'closed');
});
