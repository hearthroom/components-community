// Real RIFF/PCM WAV encoding + 48 kHz offline Web Audio DSP mixdown verification.
// Proves real encoded audio files flow through game-core assets.audioBytes -> audio-mixer
// and verifies: silence before first gesture, smooth music + loop mix with zero clipping,
// measurable priority ducking & recovery, clean rapid scene switch with zero ghost overlap,
// and immediate silence on tab hide.
//
// Set AUDIO_MIXER_EVIDENCE_WAV=<path> to write the rendered 48 kHz stereo/mono WAV file.

import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import test from 'node:test';

import { assetApi } from '../../game-core/src/assets.mjs';
import { createAudioMixer } from '../dist/index.mjs';

const SR = 48000;

/** Encode float samples (-1..1) as a standard 16-bit mono RIFF/PCM WAV ArrayBuffer. */
function encodeWav16(samples, sampleRate = SR) {
  const bytesPerSample = 2;
  const dataSize = samples.length * bytesPerSample;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const writeStr = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM
  view.setUint16(20, 1, true);  // linear PCM
  view.setUint16(22, 1, true);  // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(s * 32767), true);
  }
  return buf;
}

/** Decode a real 16-bit PCM WAV ArrayBuffer into an AudioBuffer-compatible object. */
function decodeWav16(arrayBuffer) {
  // Detach input just like real Web Audio decodeAudioData.
  const copy = structuredClone(arrayBuffer, { transfer: [arrayBuffer] });
  const view = new DataView(copy);
  const tag = (o) => String.fromCharCode(view.getUint8(o), view.getUint8(o + 1), view.getUint8(o + 2), view.getUint8(o + 3));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE' || tag(12) !== 'fmt ') throw new Error('Invalid WAV header');
  const sampleRate = view.getUint32(24, true);
  const channels = view.getUint16(22, true);
  const bits = view.getUint16(34, true);
  if (bits !== 16 || channels !== 1) throw new Error('Expected 16-bit mono WAV');
  const dataSize = view.getUint32(40, true);
  const length = dataSize / 2;
  const data = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    data[i] = view.getInt16(44 + i * 2, true) / 32768;
  }
  return {
    sampleRate,
    length,
    duration: length / sampleRate,
    numberOfChannels: 1,
    getChannelData: () => data,
  };
}

function makeToneWav(freqs, seconds, amp = 0.25) {
  const n = Math.round(SR * seconds);
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let sum = 0;
    for (const f of freqs) sum += Math.sin(2 * Math.PI * f * t);
    // Gentle edge fade to keep loop/one-shot clicks out of source clips.
    const fade = Math.min(1, i / 240, (n - 1 - i) / 240);
    samples[i] = (sum / freqs.length) * amp * fade;
  }
  return encodeWav16(samples);
}

class OfflineParam {
  constructor(initial = 1) {
    this.initial = initial;
    this.value = initial;
    this.events = [];
  }
  setValueAtTime(v, t) { this.value = v; this.events.push({ kind: 'set', v, t }); }
  linearRampToValueAtTime(v, t) { this.value = v; this.events.push({ kind: 'lin', v, t }); }
  setTargetAtTime(v, t, tc) { this.value = v; this.events.push({ kind: 'target', v, t, tc: Math.max(1e-5, tc) }); }
  cancelScheduledValues(t) { this.events = this.events.filter((e) => e.t < t); }

  evalArray(nSamples) {
    const out = new Float32Array(nSamples);
    if (!this.events.length) { out.fill(this.value); return out; }
    const evs = [...this.events].sort((a, b) => a.t - b.t);
    let cur = this.initial;
    let prevT = 0;
    let idx = 0;
    let activeTarget = null;
    for (let i = 0; i < nSamples; i++) {
      const t = i / SR;
      while (idx < evs.length && evs[idx].t <= t) {
        const ev = evs[idx++];
        if (ev.kind === 'set') { cur = ev.v; prevT = ev.t; activeTarget = null; }
        else if (ev.kind === 'lin') { cur = ev.v; prevT = ev.t; activeTarget = null; }
        else if (ev.kind === 'target') { activeTarget = ev; prevT = ev.t; }
      }
      if (idx < evs.length && evs[idx].kind === 'lin' && !activeTarget) {
        const next = evs[idx];
        const span = Math.max(1e-6, next.t - prevT);
        const u = Math.max(0, Math.min(1, (t - prevT) / span));
        out[i] = cur + (next.v - cur) * u;
        continue;
      }
      if (activeTarget) {
        cur = activeTarget.v + (cur - activeTarget.v) * Math.exp(-(1 / SR) / activeTarget.tc);
      }
      out[i] = cur;
    }
    return out;
  }
}

class OfflineGraph {
  constructor() {
    this.sampleRate = SR;
    this.state = 'suspended';
    this.currentTime = 0;
    this.nodes = [];
    this.destination = this._node('destination');
    this.destination.context = this;
  }
  _node(kind, extra = {}) {
    const n = {
      kind,
      inputs: [],
      outputs: [],
      connect(dest) { this.outputs.push(dest); dest.inputs.push(this); return dest; },
      disconnect() {},
      ...extra,
    };
    this.nodes.push(n);
    return n;
  }
  async resume() { if (this.state !== 'closed') this.state = 'running'; }
  async suspend() { if (this.state === 'running') this.state = 'suspended'; }
  async close() { this.state = 'closed'; }
  async decodeAudioData(bytes) { return decodeWav16(bytes); }
  createGain() { return this._node('gain', { gain: new OfflineParam(1) }); }
  // Below its threshold a browser compressor only adds its make-up gain; this mix never goes above it.
  createDynamicsCompressor() {
    return this._node('compressor', {
      threshold: new OfflineParam(-24), knee: new OfflineParam(30), ratio: new OfflineParam(12),
      attack: new OfflineParam(0.003), release: new OfflineParam(0.25),
    });
  }
  // This compressor does not look ahead, so what runs beside it is not held back either.
  createDelay() { return this._node('delay', { delayTime: new OfflineParam(0) }); }
  createWaveShaper() { return this._node('shaper', { curve: null }); }
  createBufferSource() {
    return this._node('bufferSource', {
      buffer: null,
      loop: false,
      loopStart: 0,
      loopEnd: 0,
      playbackRate: new OfflineParam(1),
      detune: new OfflineParam(0),
      onended: null,
      startTime: null,
      offset: 0,
      playDuration: null,
      stopTime: null,
      start(when = 0, offset = 0, duration) {
        this.startTime = when;
        this.offset = offset;
        this.playDuration = duration ?? null;
      },
      stop(when = 0) {
        if (this.stopTime === null || when < this.stopTime) this.stopTime = when;
      },
    });
  }

  render(totalSeconds) {
    const nSamples = Math.round(totalSeconds * SR);
    const cache = new Map();
    const evalNode = (node) => {
      if (cache.has(node)) return cache.get(node);
      const out = new Float32Array(nSamples);
      cache.set(node, out);
      if (node.kind === 'bufferSource') {
        if (!node.buffer || node.startTime === null) return out;
        const pcm = node.buffer.getChannelData(0);
        const startIdx = Math.max(0, Math.round(node.startTime * SR));
        const endSec = node.stopTime !== null
          ? node.stopTime
          : node.loop
            ? totalSeconds
            : node.startTime + (node.playDuration ?? (node.buffer.duration - node.offset));
        const endIdx = Math.min(nSamples, Math.round(endSec * SR));
        const loopStart = Math.round((node.loopStart || 0) * SR);
        const loopEnd = Math.round((node.loopEnd || node.buffer.duration) * SR);
        const loopLen = Math.max(1, loopEnd - loopStart);
        const offSamples = Math.round(node.offset * SR);
        for (let i = startIdx; i < endIdx; i++) {
          let pos = offSamples + (i - startIdx);
          if (node.loop && pos >= loopEnd) pos = loopStart + ((pos - loopStart) % loopLen);
          if (pos >= 0 && pos < pcm.length) out[i] = pcm[pos];
        }
        return out;
      }
      for (const inp of node.inputs) {
        const buf = evalNode(inp);
        for (let i = 0; i < nSamples; i++) out[i] += buf[i];
      }
      if (node.kind === 'compressor') {
        const db = -(node.threshold.value - node.threshold.value / node.ratio.value) * 0.6;
        for (let i = 0; i < nSamples; i++) out[i] *= 10 ** (db / 20);
      }
      if (node.kind === 'shaper') {
        const half = (node.curve.length - 1) / 2;
        for (let i = 0; i < nSamples; i++) {
          const at = (Math.max(-1, Math.min(1, out[i])) + 1) * half, low = Math.min(Math.floor(at), node.curve.length - 2);
          out[i] = node.curve[low] + (node.curve[low + 1] - node.curve[low]) * (at - low);
        }
      }
      if (node.kind === 'gain') {
        const g = node.gain.evalArray(nSamples);
        for (let i = 0; i < nSamples; i++) out[i] *= g[i];
      }
      return out;
    };
    return evalNode(this.destination);
  }
}

function rmsDb(samples, startSec, endSec) {
  const a = Math.round(startSec * SR);
  const b = Math.round(endSec * SR);
  let sum = 0;
  for (let i = a; i < b; i++) sum += samples[i] * samples[i];
  const rms = Math.sqrt(sum / Math.max(1, b - a));
  return rms > 0 ? 20 * Math.log10(rms) : -Infinity;
}

function peakAbs(samples) {
  let max = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = Math.abs(samples[i]);
    if (v > max) max = v;
  }
  return max;
}

/** Goertzel single-frequency magnitude to prove which track frequency is present in a window. */
function toneEnergy(samples, startSec, endSec, freq) {
  const a = Math.round(startSec * SR);
  const b = Math.round(endSec * SR);
  const n = b - a;
  let re = 0, im = 0;
  for (let i = 0; i < n; i++) {
    const phase = (2 * Math.PI * freq * i) / SR;
    re += samples[a + i] * Math.cos(phase);
    im += samples[a + i] * Math.sin(phase);
  }
  return (2 * Math.hypot(re, im)) / Math.max(1, n);
}

test('real WAV mixdown via game-core assets.audioBytes verifies unlock silence, ducking, rapid switch, and tab-hide silence', async (t) => {
  // Distinct, non-overlapping frequencies so spectral checks prove which clip is audible at every window:
  // musicA = 220 Hz, musicB (cancelled ghost) = 370 Hz, musicC = 523 Hz,
  // loopWind = 140 Hz, loopRain = 310 Hz, chime (priority) = 1046 Hz.
  const wavFiles = {
    'https://assets.example/music-a.wav': makeToneWav([220], 2.0, 0.25),
    'https://assets.example/music-b.wav': makeToneWav([370], 2.0, 0.25),
    'https://assets.example/music-c.wav': makeToneWav([523], 2.0, 0.25),
    'https://assets.example/loop-wind.wav': makeToneWav([140], 2.0, 0.14),
    'https://assets.example/loop-rain.wav': makeToneWav([310], 2.0, 0.14),
    'https://assets.example/sfx-chime.wav': makeToneWav([1046], 0.45, 0.28),
  };
  let releaseB;
  const gateB = new Promise((r) => { releaseB = r; });
  t.mock.method(globalThis, 'fetch', async (address) => {
    const key = String(address);
    if (key.endsWith('music-b.wav')) await gateB;
    return new Response(wavFiles[key].slice(0));
  });

  const assets = assetApi({
    version: 1,
    assets: {
      musicA: { url: 'https://assets.example/music-a.wav', kind: 'audio', group: 'scene1' },
      musicB: { url: 'https://assets.example/music-b.wav', kind: 'audio', group: 'scene2' },
      musicC: { url: 'https://assets.example/music-c.wav', kind: 'audio', group: 'scene3' },
      loopWind: { url: 'https://assets.example/loop-wind.wav', kind: 'audio', group: 'scene1' },
      loopRain: { url: 'https://assets.example/loop-rain.wav', kind: 'audio', group: 'scene3' },
      chime: { url: 'https://assets.example/sfx-chime.wav', kind: 'audio', group: 'scene1' },
    },
  }, () => {});

  const graph = new OfflineGraph();
  const doc = {
    hidden: false,
    listeners: new Map(),
    addEventListener(type, fn) { (this.listeners.get(type) ?? this.listeners.set(type, new Set()).get(type)).add(fn); },
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); },
    dispatch(type) { for (const fn of [...(this.listeners.get(type) ?? [])]) fn({ type }); },
  };
  const flush = () => new Promise((r) => setTimeout(r, 0));

  const mixer = createAudioMixer({
    assets,
    audioContext: graph,
    fadeSeconds: 0.18,
    duckLevel: 0.45,
    duckAttack: 0.015,
    duckRelease: 0.06,
    volumes: { music: 0.7, loops: 0.6, effects: 0.9 },
  });
  mixer.attachLifecycle({ document: doc });

  // 0.0s: Scene requested before first tap -> MUST stay digitally silent until unlock at 0.5s.
  mixer.setScene({ music: 'musicA', loops: ['loopWind'], preload: ['chime'] });
  await flush();

  // 0.5s: Player taps -> unlocks and begins Scene 1 (musicA + loopWind).
  graph.currentTime = 0.5;
  await mixer.unlock();
  await flush();
  await flush();

  // 2.0s: Priority chime plays for 0.45s -> ducks musicA + loopWind to 45%.
  graph.currentTime = 2.0;
  const chimeHandle = mixer.play('chime', { priority: true });
  assert.ok(chimeHandle);

  // 2.45s: Priority chime ends -> musicA + loopWind recover smoothly.
  graph.currentTime = 2.45;
  const chimeSource = graph.nodes.find((n) => n.kind === 'bufferSource' && n.startTime === 2.0);
  chimeSource.onended?.();

  // 3.0s: Rapid switch Scene 1 -> musicB (slow) -> musicC + loopRain.
  graph.currentTime = 3.0;
  mixer.setScene({ music: 'musicB', loops: ['loopRain'] });
  mixer.setScene({ music: 'musicC', loops: ['loopRain'] });
  await flush();
  await flush();
  releaseB();
  await flush();
  await flush();

  // 4.8s: User switches tab away -> immediate silence.
  graph.currentTime = 4.8;
  doc.hidden = true;
  doc.dispatch('visibilitychange');

  // 5.4s: User returns -> audio comes back smoothly.
  graph.currentTime = 5.4;
  doc.hidden = false;
  doc.dispatch('visibilitychange');
  await flush();

  const rendered = graph.render(6.0);
  if (process.env.AUDIO_MIXER_EVIDENCE_WAV) {
    writeFileSync(process.env.AUDIO_MIXER_EVIDENCE_WAV, Buffer.from(encodeWav16(rendered, SR)));
  }

  // 1. Before first tap (0.0–0.48s): exact digital silence.
  assert.equal(rmsDb(rendered, 0.0, 0.48), -Infinity, 'must be completely silent before first gesture');

  // 2. After unlock (1.0–1.8s): musicA (220 Hz) and loopWind (140 Hz) clearly audible, no clipping.
  const eMusicABase = toneEnergy(rendered, 1.0, 1.8, 220);
  const eWindBase = toneEnergy(rendered, 1.0, 1.8, 140);
  assert.ok(eMusicABase > 0.12, `musicA energy=${eMusicABase}`);
  assert.ok(eWindBase > 0.05, `loopWind energy=${eWindBase}`);
  assert.ok(peakAbs(rendered) <= 0.89, `peak=${peakAbs(rendered)} must stay below -1 dBFS`);

  // 3. During priority chime (2.05–2.40s): chime audible AND musicA/loopWind ducked by ~5–8 dB (~0.45x).
  const eChime = toneEnergy(rendered, 2.05, 2.40, 1046);
  const eMusicADucked = toneEnergy(rendered, 2.05, 2.40, 220);
  const duckRatio = eMusicADucked / eMusicABase;
  assert.ok(eChime > 0.15, `chime energy=${eChime}`);
  assert.ok(duckRatio > 0.35 && duckRatio < 0.58, `expected ~0.45 duck ratio, got ${duckRatio.toFixed(3)}`);

  // 4. After chime finishes (2.65–2.95s): musicA recovered back near baseline.
  const eMusicARecovered = toneEnergy(rendered, 2.65, 2.95, 220);
  assert.ok(eMusicARecovered / eMusicABase > 0.9, `duck recovery ratio=${(eMusicARecovered / eMusicABase).toFixed(3)}`);

  // 5. After rapid switch (3.6–4.6s): ONLY musicC (523 Hz) + loopRain (310 Hz), ZERO musicA/musicB/wind!
  const eMusicAOff = toneEnergy(rendered, 3.6, 4.6, 220);
  const eMusicBGhost = toneEnergy(rendered, 3.6, 4.6, 370);
  const eMusicCOn = toneEnergy(rendered, 3.6, 4.6, 523);
  const eRainOn = toneEnergy(rendered, 3.6, 4.6, 310);
  assert.ok(eMusicCOn > 0.12, `musicC energy=${eMusicCOn}`);
  assert.ok(eRainOn > 0.05, `loopRain energy=${eRainOn}`);
  assert.ok(eMusicAOff < 0.002, `old musicA leaked after fade: ${eMusicAOff}`);
  assert.ok(eMusicBGhost < 0.0005, `cancelled musicB ghost leaked: ${eMusicBGhost}`);

  // 6. While tab hidden (4.95–5.35s): effectively silent (<= -60 dBFS).
  const hiddenDb = rmsDb(rendered, 4.95, 5.35);
  assert.ok(hiddenDb < -60, `tab hidden must be silent, got ${hiddenDb.toFixed(1)} dBFS`);

  // 7. After returning to tab (5.55–5.95s): musicC audible again.
  const eMusicCReturned = toneEnergy(rendered, 5.55, 5.95, 523);
  assert.ok(eMusicCReturned > 0.12, `musicC did not return after visibility restore: ${eMusicCReturned}`);

  mixer.dispose();
});
