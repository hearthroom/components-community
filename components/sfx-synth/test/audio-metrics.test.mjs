// 48 kHz offline Web Audio DSP renderer + BS.1770 / True Peak regression tests for official/sfx-synth.
// Enforces peak <= -1 dBTP (zero clipping), within-group loudness spread <= 3 LU,
// UI louder-hierarchy below Combat, UI onset < 10 ms, clean zero tails, and 8-voice concurrency ceiling.

import assert from 'node:assert/strict';
import test from 'node:test';

import { biquad, truePeakDb } from '../../adaptive-music/src/meter.mjs';
import { PRESET_NAMES, createSfxSynth } from '../dist/index.mjs';

const SR = 48000;

class OfflineParam {
  constructor(initial = 0) {
    this.initial = initial;
    this.value = initial;
    this.events = [];
  }
  setValueAtTime(v, t) { this.value = v; this.events.push({ kind: 'set', v, t }); }
  linearRampToValueAtTime(v, t) { this.value = v; this.events.push({ kind: 'lin', v, t }); }
  exponentialRampToValueAtTime(v, t) { this.value = v; this.events.push({ kind: 'exp', v, t }); }
  setTargetAtTime(v, t, tc) { this.value = v; this.events.push({ kind: 'target', v, t, tc }); }
  setValueCurveAtTime(curve, t, dur) { this.events.push({ kind: 'curve', curve: Float32Array.from(curve), t, dur }); }
  cancelScheduledValues(t) { this.events = this.events.filter((e) => e.t < t); }

  evalArray(nSamples) {
    const out = new Float32Array(nSamples);
    if (!this.events.length) { out.fill(this.value); return out; }
    const evs = [...this.events].sort((a, b) => a.t - b.t);
    let curVal = this.initial, curT = 0, idx = 0;
    for (let i = 0; i < nSamples; i++) {
      const t = i / SR;
      while (idx < evs.length && evs[idx].t <= t && evs[idx].kind === 'set') {
        curVal = evs[idx].v; curT = evs[idx].t; idx++;
      }
      if (idx < evs.length) {
        const next = evs[idx];
        if (next.kind === 'curve') {
          if (t >= next.t && t <= next.t + next.dur) {
            const u = Math.max(0, Math.min(1, (t - next.t) / Math.max(1e-6, next.dur)));
            const pos = u * (next.curve.length - 1);
            const lo = Math.floor(pos), hi = Math.min(next.curve.length - 1, lo + 1);
            curVal = next.curve[lo] + (next.curve[hi] - next.curve[lo]) * (pos - lo);
            out[i] = curVal; continue;
          } else if (t > next.t + next.dur) {
            curVal = next.curve[next.curve.length - 1]; curT = next.t + next.dur; idx++;
          }
        } else if (next.kind === 'lin') {
          if (t >= next.t) { curVal = next.v; curT = next.t; idx++; }
          else {
            out[i] = curVal + (next.v - curVal) * Math.max(0, Math.min(1, (t - curT) / Math.max(1e-6, next.t - curT)));
            continue;
          }
        } else if (next.kind === 'exp') {
          if (t >= next.t) { curVal = next.v; curT = next.t; idx++; }
          else {
            const u = Math.max(0, Math.min(1, (t - curT) / Math.max(1e-6, next.t - curT)));
            const v0 = Math.max(1e-5, curVal), v1 = Math.max(1e-5, next.v);
            out[i] = v0 * Math.pow(v1 / v0, u);
            continue;
          }
        } else if (next.kind === 'target' && t >= next.t) {
          curVal = next.v + (curVal - next.v) * Math.exp(-(1 / SR) / Math.max(1e-5, next.tc));
        }
      }
      out[i] = curVal;
    }
    return out;
  }
}

class OfflineNode {
  constructor(kind) { this.kind = kind; this.inputs = []; this.outputs = []; this.rendered = null; }
  connect(dest) {
    if (dest instanceof OfflineParam) { (dest.modInputs ??= []).push(this); return dest; }
    this.outputs.push(dest); dest.inputs.push(this); return dest;
  }
  disconnect() {}
}

function createOfflineContext() {
  const destination = new OfflineNode('destination');
  const ctx = {
    sampleRate: SR, state: 'running', currentTime: 0, destination,
    async resume() { ctx.state = 'running'; },
    async close() { ctx.state = 'closed'; },
    createGain: () => Object.assign(new OfflineNode('gain'), { gain: new OfflineParam(1) }),
    createDynamicsCompressor: () => Object.assign(new OfflineNode('compressor'), {
      threshold: new OfflineParam(-24), knee: new OfflineParam(30), ratio: new OfflineParam(12),
      attack: new OfflineParam(0.003), release: new OfflineParam(0.25),
    }),
    createOscillator() {
      const n = Object.assign(new OfflineNode('osc'), {
        type: 'sine', frequency: new OfflineParam(440), detune: new OfflineParam(0),
        periodicWave: null, startTime: 0, stopTime: 0,
      });
      n.setPeriodicWave = (w) => { n.periodicWave = w; };
      n.start = (t = 0) => { n.startTime = t; };
      n.stop = (t = 0) => { n.stopTime = t; };
      return n;
    },
    createBuffer(ch, len, rate) {
      const data = new Float32Array(len);
      return { numberOfChannels: ch, length: len, sampleRate: rate, getChannelData: () => data };
    },
    createBufferSource() {
      const n = Object.assign(new OfflineNode('bufferSource'), {
        buffer: null, loop: false, playbackRate: new OfflineParam(1), startTime: 0, offset: 0, stopTime: 0,
      });
      n.start = (t = 0, offset = 0) => { n.startTime = t; n.offset = offset; };
      n.stop = (t = 0) => { n.stopTime = t; };
      return n;
    },
    createBiquadFilter: () => Object.assign(new OfflineNode('filter'), {
      type: 'lowpass', frequency: new OfflineParam(350), Q: new OfflineParam(1),
    }),
    createWaveShaper: () => Object.assign(new OfflineNode('shaper'), { curve: null, oversample: 'none' }),
    createStereoPanner: () => Object.assign(new OfflineNode('panner'), { pan: new OfflineParam(0) }),
    createPeriodicWave(real, imag) {
      const N = 2048, tbl = new Float32Array(N);
      let maxAbs = 0;
      for (let i = 0; i < N; i++) {
        const ph = (2 * Math.PI * i) / N;
        let v = 0;
        for (let h = 1; h < real.length; h++) v += real[h] * Math.cos(h * ph) + imag[h] * Math.sin(h * ph);
        tbl[i] = v;
        if (Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
      }
      if (maxAbs > 0) for (let i = 0; i < N; i++) tbl[i] /= maxAbs;
      return { table: tbl };
    },
    render(durationSec) {
      const N = Math.ceil(durationSec * SR);
      const evalNode = (node) => {
        if (node.rendered) return node.rendered;
        const out = new Float32Array(N);
        node.rendered = out;

        if (node.kind === 'osc') {
          const freqs = node.frequency.evalArray(N), detunes = node.detune.evalArray(N);
          for (const mod of node.detune.modInputs || []) {
            const mBuf = evalNode(mod);
            for (let i = 0; i < N; i++) detunes[i] += mBuf[i];
          }
          const i0 = Math.max(0, Math.floor(node.startTime * SR)), i1 = Math.min(N, Math.ceil(node.stopTime * SR));
          let phase = 0;
          const tbl = node.periodicWave?.table;
          for (let i = i0; i < i1; i++) {
            phase = (phase + (freqs[i] * Math.pow(2, detunes[i] / 1200)) / SR) % 1;
            if (phase < 0) phase += 1;
            if (tbl) {
              const pos = phase * tbl.length, lo = Math.floor(pos) % tbl.length, hi = (lo + 1) % tbl.length;
              out[i] = tbl[lo] + (tbl[hi] - tbl[lo]) * (pos - Math.floor(pos));
            } else if (node.type === 'sine') out[i] = Math.sin(2 * Math.PI * phase);
            else if (node.type === 'triangle') out[i] = phase < 0.25 ? 4 * phase : phase < 0.75 ? 2 - 4 * phase : 4 * phase - 4;
            else if (node.type === 'sawtooth') out[i] = 2 * phase - 1;
            else if (node.type === 'square') out[i] = phase < 0.5 ? 1 : -1;
          }
          return out;
        }
        if (node.kind === 'bufferSource') {
          if (!node.buffer) return out;
          const data = node.buffer.getChannelData(0), rates = node.playbackRate.evalArray(N);
          const i0 = Math.max(0, Math.floor(node.startTime * SR)), i1 = Math.min(N, Math.ceil(node.stopTime * SR));
          let pos = (node.offset * node.buffer.sampleRate) % data.length;
          for (let i = i0; i < i1; i++) {
            const lo = Math.floor(pos) % data.length, hi = (lo + 1) % data.length;
            out[i] = data[lo] + (data[hi] - data[lo]) * (pos - Math.floor(pos));
            pos += rates[i];
            if (pos >= data.length) { if (node.loop) pos %= data.length; else break; }
          }
          return out;
        }
        for (const inp of node.inputs) {
          const buf = evalNode(inp);
          for (let i = 0; i < N; i++) out[i] += buf[i];
        }
        if (node.kind === 'gain') {
          const g = node.gain.evalArray(N);
          for (let i = 0; i < N; i++) out[i] *= g[i];
        } else if (node.kind === 'shaper' && node.curve) {
          const c = node.curve, m = c.length - 1;
          for (let i = 0; i < N; i++) {
            const x = Math.max(-1, Math.min(1, out[i])), pos = ((x + 1) * 0.5) * m;
            const lo = Math.floor(pos), hi = Math.min(m, lo + 1);
            out[i] = c[lo] + (c[hi] - c[lo]) * (pos - lo);
          }
        } else if (node.kind === 'filter') {
          const freqs = node.frequency.evalArray(N), qs = node.Q.evalArray(N);
          let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
          for (let i = 0; i < N; i++) {
            const f0 = Math.max(20, Math.min(SR * 0.45, freqs[i])), q = Math.max(0.1, qs[i]);
            const w = (2 * Math.PI * f0) / SR, cs = Math.cos(w), sn = Math.sin(w), al = sn / (2 * q);
            const b0 = node.type === 'highpass' ? (1 + cs) / 2 : (1 - cs) / 2;
            const b1 = node.type === 'highpass' ? -(1 + cs) : 1 - cs;
            const b2 = b0, a0 = 1 + al, a1 = -2 * cs, a2 = 1 - al;
            const x = out[i], y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
            x2 = x1; x1 = x; y2 = y1; y1 = y; out[i] = y;
          }
        } else if (node.kind === 'compressor') {
          const thresh = node.threshold.value, knee = node.knee.value, ratio = node.ratio.value;
          const attC = Math.exp(-1 / (Math.max(0.0005, node.attack.value) * SR));
          const relC = Math.exp(-1 / (Math.max(0.01, node.release.value) * SR));
          let envDb = -100;
          for (let i = 0; i < N; i++) {
            const x = out[i], xDb = 20 * Math.log10(Math.max(1e-6, Math.abs(x)));
            envDb = xDb > envDb ? attC * envDb + (1 - attC) * xDb : relC * envDb + (1 - relC) * xDb;
            const over = envDb - thresh;
            let gainDb = 0;
            if (knee > 0 && over > -knee / 2 && over < knee / 2) {
              const t = over + knee / 2;
              gainDb = ((1 / ratio - 1) * t * t) / (2 * knee);
            } else if (over >= knee / 2) {
              gainDb = (1 / ratio - 1) * over;
            }
            out[i] = x * Math.pow(10, gainDb / 20);
          }
        }
        return out;
      };
      return evalNode(destination);
    },
  };
  return ctx;
}

const kWeight = (x) => biquad(biquad(x, 'shelf', 1681.97, 0.7071, 4), 'hp', 38.14, 0.5003);

function analyze(buf) {
  let maxSample = 0, clipped = 0, first = -1, last = -1;
  for (let i = 0; i < buf.length; i++) {
    const a = Math.abs(buf[i]);
    if (a > maxSample) maxSample = a;
    if (a >= 1.0) clipped++;
    if (first === -1 && a > 0.001) first = i;
    if (a > 0.001) last = i;
  }
  const winEnd = Math.min(buf.length, Math.round(0.05 * SR));
  let earlyPeak = 0;
  for (let i = 0; i < winEnd; i++) if (Math.abs(buf[i]) > earlyPeak) earlyPeak = Math.abs(buf[i]);
  let onsetIdx = 0;
  const target = (earlyPeak || maxSample) * 0.5;
  for (let i = 0; i < buf.length; i++) if (Math.abs(buf[i]) >= target) { onsetIdx = i; break; }

  const tailStart = Math.max(0, buf.length - Math.round(0.02 * SR));
  let tailMax = 0;
  for (let i = tailStart; i < buf.length; i++) if (Math.abs(buf[i]) > tailMax) tailMax = Math.abs(buf[i]);

  const kw = kWeight(buf);
  const a0 = Math.max(0, first), a1 = Math.max(a0 + 1, last + 1);
  let sumSq = 0;
  for (let i = a0; i < a1; i++) sumSq += 2 * kw[i] * kw[i];
  const activeLufs = +(-0.691 + 10 * Math.log10(Math.max(1e-12, sumSq / (a1 - a0)))).toFixed(1);

  return {
    durationMs: last > first ? Math.round(((last - first) / SR) * 1000) : 0,
    peakDb: +(20 * Math.log10(Math.max(1e-7, maxSample))).toFixed(2),
    tpDb: truePeakDb(buf),
    clipped,
    activeLufs,
    onsetMs: +((onsetIdx / SR) * 1000).toFixed(2),
    tailClean: tailMax < 1e-3,
  };
}

const GROUPS = {
  UI: ['click', 'hover', 'confirm', 'cancel', 'error', 'alert', 'typewriter'],
  Combat: ['hit', 'crit', 'hurt', 'slash', 'laser', 'explosion', 'shield', 'whoosh'],
  Reward: ['coin', 'pickup', 'powerup', 'heal', 'unlock', 'levelUp', 'victory', 'gameover'],
  World: ['jump', 'step', 'splash', 'magic', 'door'],
  Tabletop: ['cardFlip', 'diceRoll', 'stamp', 'gavel'],
};

test('all 32 presets pass offline metering: <= -1 dBTP, zero clipping, <= 3 LU within group, UI < Combat, UI onset < 10ms, clean tails', () => {
  const listed = Object.values(GROUPS).flat();
  assert.deepEqual([...listed].sort(), [...PRESET_NAMES].sort(), 'GROUPS covers all 32 presets');

  const groupAvg = {};
  const groupMax = {};
  const groupMin = {};

  for (const [group, names] of Object.entries(GROUPS)) {
    const lufs = [];
    for (const name of names) {
      const ctx = createOfflineContext();
      const sfx = createSfxSynth({ audioContext: ctx, volume: 0.8 });
      sfx.play(name, { cooldownMs: 0 });
      const m = analyze(ctx.render(1.3));
      sfx.destroy();

      assert.equal(m.clipped, 0, `${name} clipped ${m.clipped} samples`);
      assert.ok(m.peakDb <= -1.0, `${name} peak ${m.peakDb} dBFS > -1 dBFS`);
      assert.ok(m.tpDb <= -1.0, `${name} true peak ${m.tpDb} dBTP > -1 dBTP`);
      assert.ok(m.tailClean, `${name} tail did not return cleanly to zero`);
      if (group === 'UI') {
        assert.ok(m.onsetMs < 10, `UI preset ${name} onset ${m.onsetMs}ms >= 10ms`);
      }
      lufs.push(m.activeLufs);
    }
    const spread = +(Math.max(...lufs) - Math.min(...lufs)).toFixed(1);
    assert.ok(spread <= 3.0, `Group ${group} loudness spread ${spread} LU > 3.0 LU (${Math.min(...lufs)}..${Math.max(...lufs)})`);
    groupAvg[group] = lufs.reduce((a, b) => a + b, 0) / lufs.length;
    groupMax[group] = Math.max(...lufs);
    groupMin[group] = Math.min(...lufs);
  }

  assert.ok(groupAvg.UI < groupAvg.Combat - 2.0, `UI avg (${groupAvg.UI}) should sit well below Combat avg (${groupAvg.Combat})`);
  assert.ok(groupMax.UI < groupMin.Combat, `loudest UI (${groupMax.UI}) should stay below quietest Combat (${groupMin.Combat})`);
});

test('8 concurrent voices playing simultaneously stay <= -1 dBTP with zero clipping at default and max volume', () => {
  for (const volume of [0.8, 1.0]) {
    for (const list of [
      Array(8).fill('explosion'),
      Array(8).fill('crit'),
      ['explosion', 'crit', 'hit', 'laser', 'victory', 'gavel', 'stamp', 'coin'],
    ]) {
      const ctx = createOfflineContext();
      const sfx = createSfxSynth({ audioContext: ctx, volume, maxVoices: 8 });
      for (const name of list) sfx.play(name, { cooldownMs: 0 });
      const m = analyze(ctx.render(1.3));
      sfx.destroy();

      assert.equal(m.clipped, 0, `8-voice vol=${volume} clipped ${m.clipped} samples`);
      assert.ok(m.peakDb <= -1.0, `8-voice vol=${volume} peak ${m.peakDb} dBFS > -1 dBFS`);
      assert.ok(m.tpDb <= -1.0, `8-voice vol=${volume} true peak ${m.tpDb} dBTP > -1 dBTP`);
      assert.ok(m.tailClean, `8-voice vol=${volume} tail not clean`);
    }
  }
});
