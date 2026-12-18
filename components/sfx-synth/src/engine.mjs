// Web Audio procedural SFX synthesizer engine.
// Supports shared AudioContext & custom destination bus (e.g. official/adaptive-music),
// bandlimited PeriodicWave pulse width, staircase WaveShaper bitcrush, cached white/pink
// noise buffers, voice concurrency cap with smooth fade-stealing, and per-key cooldown.

import { describe, mutate, preset, sanitizePatch } from './describe.mjs';
import { hasPreset } from './presets.mjs';
import { clamp, clonePatch, createRng } from './rng.mjs';

const noiseCache = new WeakMap();
const pulseCache = new WeakMap();
const crushCache = new Map();
let limCurve;
const isFn = (v) => typeof v === 'function';

function getLimiterCurve() {
  if (!limCurve) {
    limCurve = new Float32Array(257);
    for (let i = 0; i < 257; i++) {
      const x = i / 128 - 1, a = Math.abs(x);
      limCurve[i] = a <= 0.65 ? x : (x < 0 ? -1 : 1) * (0.65 + 0.21 * Math.tanh((a - 0.65) / 0.21));
    }
  }
  return limCurve;
}

function getNoiseBuffer(ctx, kind) {
  let entry = noiseCache.get(ctx);
  if (!entry) noiseCache.set(ctx, (entry = {}));
  if (entry[kind]) return entry[kind];
  if (!isFn(ctx.createBuffer)) return null;

  const rate = ctx.sampleRate || 44100;
  const len = Math.max(1024, Math.floor(rate * 1.5));
  const buf = ctx.createBuffer(1, len, rate);
  const data = buf.getChannelData(0);
  const rng = createRng(kind === 'pink' ? 'sfx-pink-v1' : 'sfx-white-v1');

  if (kind === 'pink') {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = rng.range(-1, 1);
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      data[i] = clamp((b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11, -1, 1);
      b6 = w * 0.115926;
    }
  } else {
    for (let i = 0; i < len; i++) data[i] = rng.range(-1, 1);
  }
  return (entry[kind] = buf);
}

function getPulseWave(ctx, duty) {
  if (!isFn(ctx.createPeriodicWave)) return null;
  const q = Math.round(clamp(duty, 0.08, 0.92) * 40);
  let map = pulseCache.get(ctx);
  if (!map) pulseCache.set(ctx, (map = new Map()));
  if (map.has(q)) return map.get(q);
  const d = q / 40, real = new Float32Array(25), imag = new Float32Array(25);
  for (let n = 1; n <= 24; n++) real[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * d);
  const wave = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
  map.set(q, wave);
  return wave;
}

function getBitcrushCurve(amount) {
  const key = Math.round(clamp(amount, 0, 1) * 20);
  if (crushCache.has(key)) return crushCache.get(key);
  const steps = Math.max(4, Math.round(64 * (1 - (key / 20) * 0.92))), curve = new Float32Array(256);
  for (let i = 0; i < 256; i++) curve[i] = Math.round(((i * 2) / 255 - 1) * steps) / steps;
  crushCache.set(key, curve);
  return curve;
}

const op = (p, m, v, t) => p && (isFn(p[m]) ? p[m](v, t) : (p.value = v));
const setAt = (p, v, t) => op(p, 'setValueAtTime', v, t);
const linTo = (p, v, t) => op(p, 'linearRampToValueAtTime', v, t);
const expTo = (p, v, t) => {
  if (!p) return;
  const s = Math.max(0.0001, v);
  isFn(p.exponentialRampToValueAtTime) ? p.exponentialRampToValueAtTime(s, t) : linTo(p, s, t);
};
const canResume = (c) => (c.state === 'suspended' || c.state === 'interrupted') && isFn(c.resume);

export function createSfxSynth(options = {}) {
  const customDest = options.destination || null;
  const maxVoices = Math.max(1, Math.min(32, Math.floor(options.maxVoices ?? 8)));
  let ctx = options.audioContext || null, ownedCtx = false, master = null, comp = null, lim = null;
  let volume = clamp(options.volume ?? 0.8, 0, 1), muted = Boolean(options.muted), destroyed = false;

  const custom = new Map(), voices = [], fading = new Set(), lastMs = new Map(), patchIds = new WeakMap();
  let nextId = 1;
  const playRng = createRng(Date.now() ^ (Math.random() * 1e9));

  function ensureGraph() {
    if (destroyed) return null;
    if (!ctx) {
      const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
      ownedCtx = true;
    }
    if (!master) {
      master = ctx.createGain();
      master.gain.value = muted ? 0 : volume;
      const dest = customDest || ctx.destination;
      if (!customDest && isFn(ctx.createDynamicsCompressor)) {
        comp = ctx.createDynamicsCompressor();
        for (const [k, v] of [['threshold', -12], ['knee', 6], ['ratio', 12], ['attack', 0.001], ['release', 0.1]]) if (comp[k]) comp[k].value = v;
        master.connect(comp);
        if (isFn(ctx.createWaveShaper)) {
          lim = ctx.createWaveShaper(); lim.curve = getLimiterCurve(); lim.oversample = '2x';
          comp.connect(lim); lim.connect(dest);
        } else comp.connect(dest);
      } else master.connect(dest);
    }
    return ctx;
  }

  function applyGain() {
    if (!master || !ctx) return;
    const t = muted ? 0 : volume;
    isFn(master.gain.setTargetAtTime) ? master.gain.setTargetAtTime(t, ctx.currentTime || 0, 0.015) : (master.gain.value = t);
  }

  function cleanup(v) {
    if (v.done) return;
    v.done = true;
    if (v.timer) { clearTimeout(v.timer); v.timer = null; }
    fading.delete(v);
    const i = voices.indexOf(v);
    if (i !== -1) voices.splice(i, 1);
    for (const n of v.nodes) { try { n.disconnect(); } catch {} }
    v.nodes.length = 0;
  }

  function stopVoice(v, fade) {
    if (v.done) return;
    const i = voices.indexOf(v);
    if (i !== -1) voices.splice(i, 1);
    if (fade && v.gain) {
      const now = ctx?.currentTime || 0;
      try {
        if (isFn(v.gain.gain.cancelScheduledValues)) v.gain.gain.cancelScheduledValues(now);
        setAt(v.gain.gain, v.gain.gain.value ?? 1, now);
        linTo(v.gain.gain, 0, now + 0.012);
      } catch {}
      fading.add(v);
      v.timer = setTimeout(() => cleanup(v), 25);
      v.timer.unref?.();
    } else {
      cleanup(v);
    }
  }

  function prune() {
    if (!ctx) return;
    const now = ctx.currentTime || 0;
    for (let i = voices.length - 1; i >= 0; i--) if (voices[i].end <= now) cleanup(voices[i]);
    if (lastMs.size > 64) {
      const cut = now * 1000 - 2000;
      for (const [k, t] of lastMs) if (t < cut) lastMs.delete(k);
    }
  }

  function resolve(input) {
    if (typeof input === 'string') {
      if (custom.has(input)) return { key: `s:${input}`, patch: custom.get(input) };
      if (hasPreset(input)) return { key: `s:${input}`, patch: preset(input) };
      throw new RangeError(`Unknown sound: ${input}`);
    }
    if (input && typeof input === 'object' && Array.isArray(input.layers)) {
      let id = patchIds.get(input);
      if (!id) patchIds.set(input, (id = nextId++));
      return { key: `p:${id}`, patch: sanitizePatch(input) };
    }
    throw new TypeError('Invalid sound target');
  }

  function addFilter(c, type, freq, q, endFreq, t0, dur, tail, v) {
    const f = c.createBiquadFilter();
    f.type = type;
    setAt(f.frequency, freq, t0);
    if (q && f.Q) setAt(f.Q, q, t0);
    if (endFreq) expTo(f.frequency, endFreq, t0 + dur);
    tail.connect(f); v.nodes.push(f);
    return f;
  }

  function scheduleLayer(c, l, v, now, pitchMul, playVol, vary) {
    const vp = vary > 0 ? 2 ** (playRng.range(-1, 1) * vary) : 1;
    const vd = vary > 0 ? 1 + playRng.range(-1, 1) * vary * 0.45 : 1;
    const vl = vary > 0 ? 1 + playRng.range(-1, 1) * vary * 0.3 : 1;
    const t0 = now + (l.delayMs || 0) / 1000;
    const att = Math.max(0.0015, l.attack * vd), sus = Math.max(0, l.sustain * vd), dec = Math.max(0.008, l.decay * vd);
    const dur = att + sus + dec, tStop = t0 + dur + 0.008;
    const isNoise = l.wave === 'noise' || l.wave === 'pink';
    let src;

    if (isNoise) {
      const buf = isFn(c.createBufferSource) ? getNoiseBuffer(c, l.wave) : null;
      if (!buf) return tStop;
      src = c.createBufferSource(); src.buffer = buf; src.loop = true;
      const r0 = clamp((l.freq / 1000) * pitchMul * vp, 0.08, 4);
      setAt(src.playbackRate, r0, t0);
      if (l.slide) expTo(src.playbackRate, clamp(r0 * 2 ** ((l.slide * dur) / 12), 0.08, 4), t0 + dur);
    } else {
      src = c.createOscillator();
      const pw = l.wave === 'square' && l.duty !== undefined && Math.abs(l.duty - 0.5) > 0.01 ? getPulseWave(c, l.duty) : null;
      pw && isFn(src.setPeriodicWave) ? src.setPeriodicWave(pw) : (src.type = l.wave);

      const f0 = clamp(l.freq * pitchMul * vp, 20, 18000);
      if (l.deltaSlide && isFn(src.frequency?.setValueCurveAtTime)) {
        const curve = new Float32Array(20);
        for (let i = 0; i < 20; i++) {
          const dt = (i / 19) * dur;
          curve[i] = clamp(f0 * 2 ** (((l.slide || 0) * dt + 0.5 * l.deltaSlide * dt * dt) / 12), 20, 18000);
        }
        src.frequency.setValueCurveAtTime(curve, t0, dur);
      } else {
        setAt(src.frequency, f0, t0);
        if (l.slide) expTo(src.frequency, clamp(f0 * 2 ** ((l.slide * dur) / 12), 20, 18000), t0 + dur);
      }
      if (l.dutySweep && src.detune) { setAt(src.detune, 0, t0); linTo(src.detune, clamp(l.dutySweep * 28, -80, 80), t0 + dur); }
      if (l.vibratoDepth && l.vibratoSpeed && src.detune) {
        const lfo = c.createOscillator(), lg = c.createGain();
        lfo.type = 'sine'; setAt(lfo.frequency, l.vibratoSpeed, t0); setAt(lg.gain, l.vibratoDepth * 100, t0);
        lfo.connect(lg); lg.connect(src.detune); lfo.start(t0); lfo.stop(tStop);
        v.nodes.push(lfo, lg);
      }
    }

    let tail = src;
    v.nodes.push(src);

    if (l.bitcrush > 0 && isFn(c.createWaveShaper)) {
      const sh = c.createWaveShaper(); sh.curve = getBitcrushCurve(l.bitcrush);
      tail.connect(sh); tail = sh; v.nodes.push(sh);
    }
    if (l.hpCutoff && isFn(c.createBiquadFilter)) {
      tail = addFilter(c, 'highpass', clamp(l.hpCutoff, 20, 10000), l.hpQ && clamp(l.hpQ, 0.2, 10), 0, t0, dur, tail, v);
    }
    if (l.lpCutoff && isFn(c.createBiquadFilter)) {
      tail = addFilter(c, 'lowpass', clamp(l.lpCutoff * vl, 80, 18000), l.lpQ && clamp(l.lpQ, 0.2, 14), l.lpEnd && clamp(l.lpEnd * vl, 80, 18000), t0, dur, tail, v);
    }

    const env = c.createGain(), peak = Math.max(0.0005, (l.gain ?? 1) * playVol * 0.45);
    setAt(env.gain, 0.0001, t0); linTo(env.gain, peak, t0 + att);
    if (sus > 0) linTo(env.gain, peak * 0.92, t0 + att + sus);
    expTo(env.gain, 0.0001, t0 + dur); linTo(env.gain, 0, t0 + dur + 0.004);
    tail.connect(env); env.connect(v.gain); v.nodes.push(env);

    v.pending++;
    src.onended = () => { if (--v.pending <= 0) cleanup(v); };
    isNoise ? src.start(t0, playRng.range(0, 0.55)) : src.start(t0);
    src.stop(tStop);
    return tStop;
  }

  return {
    async unlock() {
      const c = ensureGraph();
      if (c && canResume(c)) await c.resume();
    },
    play(nameOrPatch, opts = {}) {
      if (destroyed || muted || volume <= 0) return;
      const { key, patch } = resolve(nameOrPatch);
      const playVol = clamp(opts.volume ?? 1, 0, 2) * (patch.volume ?? 1);
      if (playVol <= 0) return;
      const c = ensureGraph();
      if (!c) return;
      if (c.state && c.state !== 'running') {
        if (canResume(c)) c.resume().catch(() => {});
        return;
      }

      prune();
      const cd = opts.cooldownMs === undefined ? 30 : Math.max(0, opts.cooldownMs);
      const nowMs = Number.isFinite(c.currentTime) ? c.currentTime * 1000 : Date.now();
      if (cd > 0) {
        if (lastMs.has(key) && nowMs - lastMs.get(key) < cd) return;
        lastMs.set(key, nowMs);
      }
      while (voices.length >= maxVoices) stopVoice(voices[0], true);

      const pitch = clamp(opts.pitch ?? 1, 0.25, 4), pan = clamp(opts.pan ?? 0, -1, 1), vary = clamp(opts.vary ?? 0, 0, 0.3);

      const vg = c.createGain(); vg.gain.value = 1;
      const nodes = [vg];
      if (pan !== 0 && isFn(c.createStereoPanner)) {
        const pn = c.createStereoPanner(); setAt(pn.pan, pan, c.currentTime || 0);
        vg.connect(pn); pn.connect(master); nodes.push(pn);
      } else vg.connect(master);

      const now = c.currentTime || 0;
      const voice = { gain: vg, nodes, pending: 0, end: now, done: false, timer: null };
      voices.push(voice);

      let maxEnd = now;
      for (const l of patch.layers) maxEnd = Math.max(maxEnd, scheduleLayer(c, l, voice, now, pitch, playVol, vary));
      voice.end = maxEnd;
      if (!voice.pending) cleanup(voice);
    },
    define(name, patch) {
      if (typeof name !== 'string' || !name.trim()) throw new TypeError('Bad name');
      custom.set(name, sanitizePatch(clonePatch(patch)));
    },
    preset, describe, mutate,
    setVolume(v) { volume = clamp(v, 0, 1); applyGain(); },
    setMuted(m) { muted = Boolean(m); applyGain(); },
    get muted() { return muted; },
    get volume() { return volume; },
    get activeVoices() { prune(); return voices.length; },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      while (voices.length) stopVoice(voices[0], false);
      for (const v of [...fading]) cleanup(v);
      try { master?.disconnect(); comp?.disconnect(); lim?.disconnect(); } catch {}
      master = comp = lim = null;
      if (ownedCtx && ctx && ctx.state !== 'closed' && isFn(ctx.close)) ctx.close().catch(() => {});
      ctx = null; custom.clear(); lastMs.clear();
    },
  };
}
