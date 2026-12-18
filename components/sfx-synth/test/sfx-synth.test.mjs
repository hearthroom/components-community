import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import test from 'node:test';

import { SoundEngine } from '../../adaptive-music/src/runtime.mjs';
import { PRESET_NAMES, createSfxSynth, describe, mutate, preset } from '../src/index.mjs';

function makeParam(initial = 0) {
  const events = [];
  return {
    value: initial,
    events,
    setValueAtTime(v, t) { this.value = v; events.push(['set', v, t]); },
    linearRampToValueAtTime(v, t) { this.value = v; events.push(['lin', v, t]); },
    exponentialRampToValueAtTime(v, t) { this.value = v; events.push(['exp', v, t]); },
    setTargetAtTime(v, t, tc) { this.value = v; events.push(['target', v, t, tc]); },
    setValueCurveAtTime(curve, t, dur) { events.push(['curve', curve.length, t, dur, curve[0], curve[curve.length - 1]]); },
    cancelScheduledValues(t) { events.push(['cancel', t]); },
  };
}

function makeFakeAudioContext(state = 'running') {
  const created = [];
  const makeNode = (kind, extra = {}) => {
    const connections = [];
    const n = {
      kind,
      connections,
      disconnected: false,
      connect(dest) { connections.push(dest); return dest; },
      disconnect() { this.disconnected = true; },
      ...extra,
    };
    created.push(n);
    return n;
  };

  let resumeCalls = 0;
  let closeCalls = 0;
  let periodicWaves = 0;
  const buffers = [];

  const ctx = {
    state,
    sampleRate: 44100,
    currentTime: 10,
    created,
    buffers,
    get resumeCalls() { return resumeCalls; },
    get closeCalls() { return closeCalls; },
    get periodicWaves() { return periodicWaves; },
    destination: makeNode('destination'),
    addEventListener() {},
    removeEventListener() {},
    async resume() { resumeCalls++; ctx.state = 'running'; },
    async close() { closeCalls++; ctx.state = 'closed'; },
    createGain: () => makeNode('gain', { gain: makeParam(1) }),
    createDynamicsCompressor: () => makeNode('compressor', {
      threshold: makeParam(-24), knee: makeParam(30), ratio: makeParam(12), attack: makeParam(0.003), release: makeParam(0.25),
    }),
    createOscillator: () => makeNode('osc', {
      type: 'sine',
      frequency: makeParam(440),
      detune: makeParam(0),
      periodicWave: null,
      started: null,
      stopped: null,
      setPeriodicWave(w) { this.periodicWave = w; },
      start(t = 0) { this.started = t; },
      stop(t = 0) { this.stopped = t; },
    }),
    createBuffer: (ch, len, rate) => {
      const data = new Float32Array(len);
      const b = { numberOfChannels: ch, length: len, sampleRate: rate, getChannelData: () => data };
      buffers.push(b);
      return b;
    },
    createBufferSource: () => makeNode('bufferSource', {
      buffer: null,
      loop: false,
      playbackRate: makeParam(1),
      started: null,
      stopped: null,
      start(t = 0, offset = 0) { this.started = [t, offset]; },
      stop(t = 0) { this.stopped = t; },
    }),
    createBiquadFilter: () => makeNode('filter', {
      type: 'lowpass',
      frequency: makeParam(350),
      Q: makeParam(1),
    }),
    createWaveShaper: () => makeNode('shaper', { curve: null, oversample: 'none' }),
    createStereoPanner: () => makeNode('panner', { pan: makeParam(0) }),
    createPeriodicWave: (real, imag) => {
      periodicWaves++;
      return { real, imag };
    },
  };
  return ctx;
}

test('includes 30+ presets covering all plan.md named presets with valid finite layers', () => {
  assert.ok(PRESET_NAMES.length >= 30, `expected >= 30 presets, got ${PRESET_NAMES.length}`);
  const required = [
    'coin', 'jump', 'laser', 'explosion', 'hit', 'hurt', 'powerup',
    'click', 'hover', 'confirm', 'cancel', 'cardFlip', 'diceRoll',
    'unlock', 'levelUp', 'gameover', 'victory', 'step', 'splash',
    'slash', 'magic', 'door', 'alert', 'typewriter', 'stamp', 'gavel',
  ];
  for (const name of required) {
    assert.ok(PRESET_NAMES.includes(name), `missing required preset ${name}`);
  }
  const validWaves = new Set(['square', 'sawtooth', 'sine', 'triangle', 'noise', 'pink']);
  for (const name of PRESET_NAMES) {
    const p = preset(name);
    assert.ok(p.layers.length >= 2, `${name} should use multi-layer synthesis for game-ready polish`);
    assert.ok(Number.isFinite(p.volume) && p.volume > 0 && p.volume <= 1.5);
    for (const l of p.layers) {
      assert.ok(validWaves.has(l.wave), `${name} invalid wave ${l.wave}`);
      assert.ok(Number.isFinite(l.freq) && l.freq >= 20 && l.freq <= 18000, `${name} freq out of range`);
      assert.ok(Number.isFinite(l.attack) && l.attack > 0);
      assert.ok(Number.isFinite(l.sustain) && l.sustain >= 0);
      assert.ok(Number.isFinite(l.decay) && l.decay > 0);
    }
  }
  // Cloning check: mutating returned preset must not pollute subsequent calls.
  const first = preset('coin');
  first.layers[0].freq = 9999;
  assert.notEqual(preset('coin').layers[0].freq, 9999);
  assert.throws(() => preset('nonexistent'), RangeError);
});

test('preset(name, seed) and mutate(patch, amount, seed) are deterministic and immutable', () => {
  assert.deepEqual(preset('gavel', 'court-1'), preset('gavel', 'court-1'));
  assert.notDeepEqual(preset('gavel', 'court-1'), preset('gavel', 'court-2'));

  const base = preset('laser');
  const snapshot = JSON.stringify(base);
  const m1 = mutate(base, 0.25, 'seed-a');
  const m2 = mutate(base, 0.25, 'seed-a');
  const m3 = mutate(base, 0.25, 'seed-b');
  assert.equal(JSON.stringify(base), snapshot, 'mutate must not modify input patch');
  assert.deepEqual(m1, m2);
  assert.notDeepEqual(m1, m3);
  assert.deepEqual(mutate(base, 0, 'seed-a'), base);
});

test('describe(prompt, seed) is deterministic across zh-Hant, zh-Hans, and English prompts', () => {
  // Exact determinism for identical (prompt, seed)
  assert.deepEqual(describe('沉重木槌敲擊聲', 'gavel-v1'), describe('沉重木槌敲擊聲', 'gavel-v1'));
  assert.deepEqual(describe('crisp metallic coin', 'c1'), describe('crisp metallic coin', 'c1'));
  assert.notDeepEqual(describe('沉重木槌敲擊聲', 'gavel-v1'), describe('沉重木槌敲擊聲', 'gavel-v2'));

  // Traditional Chinese and Simplified Chinese fold to identical patches
  for (const [hant, hans] of [
    ['沉重木槌敲擊聲', '沉重木槌敲击声'],
    ['清脆高音金幣聲', '清脆高音金币声'],
    ['濕潤史萊姆被打到', '湿润史莱姆被打到'],
    ['復古像素爆炸', '复古像素爆炸'],
    ['機械鍵盤打字', '机械键盘打字'],
    ['補血藥水', '补血药水'],
    ['關閉視窗', '关闭视窗'],
    ['無效操作', '无效操作'],
    ['場景轉場', '场景转场'],
    ['悠長餘韻鐘聲', '悠长余韵钟声'],
    ['可愛活潑跳躍', '可爱活泼跳跃'],
    ['潑水濺起水花', '泼水溅起水花'],
  ]) {
    assert.deepEqual(describe(hant, 'parity'), describe(hans, 'parity'), `zh-Hant/zh-Hans parity failed for ${hant}`);
  }

  // Stem disambiguation checks (no shadowing or cross-table false triggers)
  const chestDoor = describe('寶箱打開', 'c');
  const doorBase = preset('door');
  assert.equal(chestDoor.layers.length, doorBase.layers.length, '寶箱 should map to door, not be shadowed by pickup');

  const crystalBtn = describe('水晶按鈕', 'cb');
  assert.equal(crystalBtn.layers.length, preset('click').layers.length, '水晶按鈕 should map to click+glass, not splash');

  const bombBlast = describe('炸彈爆炸', 'bb');
  assert.ok(bombBlast.layers[0].slide < 0, '炸彈 should not trigger bouncy positive pitch bend');

  const lightCoin = describe('輕快金幣', 'lc');
  assert.ok(lightCoin.volume >= 0.8, '輕快 should not trigger quiet volume attenuation');

  const echoHit = describe('迴響擊打', 'eh');
  assert.ok(echoHit.volume <= preset('hit').volume + 0.01, '迴響 should not trigger loud boost');

  // Semantic modulation checks
  const highCoin = describe('清脆高音金幣聲', 'x');
  const heavyCoin = describe('沉重低沉金幣聲', 'x');
  assert.ok(highCoin.layers[0].freq > heavyCoin.layers[0].freq * 1.8, 'high should be noticeably higher pitched than heavy');
  assert.ok(heavyCoin.layers.some((l) => l.wave === 'pink'), 'heavy adds pink rumble layer');

  const retroHit = describe('retro 8-bit hit', 'r');
  assert.ok(retroHit.layers.some((l) => (l.bitcrush ?? 0) >= 0.45), 'retro applies bitcrush');

  const slimeHit = describe('濕潤史萊姆被打到', 'sl');
  assert.ok(slimeHit.layers.some((l) => (l.lpQ ?? 0) >= 5 && (l.lpEnd ?? 99999) < (l.lpCutoff ?? 0)), 'slime applies resonant low-pass sweep');

  const shortClick = describe('短促點擊', 'sc');
  const longClick = describe('悠長點擊', 'sc');
  assert.ok(shortClick.layers[0].decay < longClick.layers[0].decay * 0.5, 'short vs long adjusts decay');

  // Unknown/empty prompt falls back safely & deterministically
  const fallbackA = describe('completely-unknown-xyz-123', 'u1');
  const fallbackB = describe('completely-unknown-xyz-123', 'u1');
  assert.deepEqual(fallbackA, fallbackB);
  assert.ok(fallbackA.layers.length >= 1);
  assert.ok(describe('', 'empty').layers.length >= 1);
});

test('Web Audio engine wires pulse wave, bitcrush, noise cache, filters, vibrato, curves, and panner', async () => {
  const ctx = makeFakeAudioContext('suspended');
  const sfx = createSfxSynth({ audioContext: ctx, volume: 0.75 });

  await sfx.unlock();
  assert.equal(ctx.state, 'running');
  assert.equal(ctx.resumeCalls, 1);

  // Play presets exercising pulse PeriodicWave, bitcrush WaveShaper, noise buffers, vibrato, deltaSlide, and panner
  sfx.play('crit', { pan: -0.5, pitch: 1.1, cooldownMs: 0 });
  sfx.play('laser', { pan: 0.4, cooldownMs: 0 });
  sfx.play('explosion', { cooldownMs: 0 });
  sfx.play('alert', { cooldownMs: 0 });

  assert.ok(ctx.periodicWaves >= 1, 'pulse duty should create cached PeriodicWave');
  assert.ok(ctx.created.some((n) => n.kind === 'shaper' && n.curve instanceof Float32Array), 'bitcrush uses WaveShaper');
  assert.ok(ctx.created.some((n) => n.kind === 'panner' && n.pan.value === -0.5), 'pan uses StereoPannerNode');
  assert.ok(ctx.created.some((n) => n.kind === 'osc' && n.frequency.events.some((e) => e[0] === 'curve')), 'deltaSlide uses setValueCurveAtTime');
  assert.ok(ctx.created.some((n) => n.kind === 'filter' && n.type === 'lowpass' && n.frequency.events.some((e) => e[0] === 'exp')), 'lpEnd sweeps filter frequency');
  assert.equal(ctx.buffers.length, 2, 'white and pink noise buffers are each created once and cached per AudioContext');

  // Noise buffer values stay bounded in [-1, 1] and non-silent
  for (const buf of ctx.buffers) {
    const ch = buf.getChannelData(0);
    let maxAbs = 0;
    for (let i = 0; i < ch.length; i++) maxAbs = Math.max(maxAbs, Math.abs(ch[i]));
    assert.ok(maxAbs > 0.1 && maxAbs <= 1, `noise buffer amplitude out of range: ${maxAbs}`);
  }

  sfx.destroy();
});

test('enforces maxVoices concurrency cap with smooth fade-stealing and prunes expired voices', async () => {
  const ctx = makeFakeAudioContext('running');
  const sfx = createSfxSynth({ audioContext: ctx, maxVoices: 4 });

  for (let i = 0; i < 10; i++) {
    sfx.play('explosion', { cooldownMs: 0 });
    assert.ok(sfx.activeVoices <= 4, `activeVoices exceeded maxVoices: ${sfx.activeVoices}`);
  }
  assert.equal(sfx.activeVoices, 4);

  // Stolen voices schedule a 12ms linear fade to 0 and stay connected while fading (no hard click)
  const fadedGains = ctx.created.filter((n) => n.kind === 'gain' && n.gain.events.some((e) => e[0] === 'lin' && e[1] === 0 && Math.abs(e[2] - 10.012) < 1e-6));
  assert.equal(fadedGains.length, 6, '6 stolen voices should schedule a 12ms fade-out ramp');
  assert.ok(fadedGains.every((g) => !g.disconnected), 'stolen voices must remain connected during the 12ms fade');

  // After fade timer elapses (~35ms), stolen voices are cleaned up and disconnected
  await new Promise((r) => setTimeout(r, 40));
  assert.ok(fadedGains.every((g) => g.disconnected), 'stolen voices disconnect after fade completes');

  // Advancing audio clock past layer end automatically prunes remaining voices
  ctx.currentTime += 2.0;
  assert.equal(sfx.activeVoices, 0);
  sfx.destroy();
});

test('suspended AudioContext triggers resume without queueing stale burst or poisoning cooldown', () => {
  const ctx = makeFakeAudioContext('suspended');
  ctx.currentTime = 0;
  const sfx = createSfxSynth({ audioContext: ctx });

  // While suspended, play() kicks resume but skips queueing voices at t=0
  sfx.play('coin');
  assert.equal(ctx.resumeCalls, 1);
  assert.equal(sfx.activeVoices, 0);

  // Once running at t=0, first real play succeeds immediately (not blocked by stale cooldown)
  ctx.state = 'running';
  sfx.play('coin');
  assert.equal(sfx.activeVoices, 1);
  sfx.destroy();
});

test('handles partial custom SfxPatch defaults, rejects invalid layers cleanly, and volume:0 does not steal voices', () => {
  const ctx = makeFakeAudioContext('running');
  const sfx = createSfxSynth({ audioContext: ctx, maxVoices: 1 });

  // Partial custom patch omitting sustain works without NaN
  sfx.play({ layers: [{ wave: 'sine', freq: 440, attack: 0.01, decay: 0.1 }] });
  assert.equal(sfx.activeVoices, 1);

  // volume: 0 must not steal the active voice or arm cooldown
  sfx.play('hit', { volume: 0 });
  assert.equal(sfx.activeVoices, 1);
  const stolen = ctx.created.filter((n) => n.kind === 'gain' && n.gain.events.some((e) => e[0] === 'cancel'));
  assert.equal(stolen.length, 0, 'volume:0 must not fade/steal an active voice');

  // Invalid layers throw TypeError without leaking a voice
  assert.throws(() => sfx.play({ layers: [null] }), TypeError);
  assert.throws(() => sfx.play({ layers: [{ wave: 'badwave', freq: 440, attack: 0.01, decay: 0.1 }] }), TypeError);
  assert.equal(sfx.activeVoices, 1);

  sfx.destroy();
});

test('enforces per-key cooldownMs to prevent same-frame overlap clipping', () => {
  const ctx = makeFakeAudioContext('running');
  const sfx = createSfxSynth({ audioContext: ctx });

  sfx.play('coin');
  assert.equal(sfx.activeVoices, 1);

  // Same frame (0ms elapsed < 30ms default cooldown): suppressed
  sfx.play('coin');
  assert.equal(sfx.activeVoices, 1);

  // Different sound key is not blocked by coin cooldown
  sfx.play('hit');
  assert.equal(sfx.activeVoices, 2);

  // Advancing 35ms unblocks coin
  ctx.currentTime += 0.035;
  sfx.play('coin');
  assert.equal(sfx.activeVoices, 3);

  // cooldownMs: 0 bypasses cooldown
  sfx.play('coin', { cooldownMs: 0 });
  assert.equal(sfx.activeVoices, 4);

  sfx.destroy();
});

test('supports define(), mute/volume state, vary micro-variation, and safe post-destroy no-ops', () => {
  const ctx = makeFakeAudioContext('running');
  const sfx = createSfxSynth({ audioContext: ctx, volume: 0.9, muted: false });

  const customPatch = sfx.describe('沉重木槌敲擊聲', 'court');
  sfx.define('courtGavel', customPatch);
  sfx.play('courtGavel', { vary: 0.15, cooldownMs: 0 });
  assert.equal(sfx.activeVoices, 1);

  // Mute suppresses new voices
  sfx.setMuted(true);
  assert.equal(sfx.muted, true);
  sfx.play('coin', { cooldownMs: 0 });
  assert.equal(sfx.activeVoices, 1);

  sfx.setMuted(false);
  sfx.setVolume(0);
  assert.equal(sfx.volume, 0);
  sfx.play('coin', { cooldownMs: 0 });
  assert.equal(sfx.activeVoices, 1);

  sfx.setVolume(0.6);
  sfx.play('coin', { cooldownMs: 0 });
  assert.equal(sfx.activeVoices, 2);

  sfx.destroy();
  assert.equal(sfx.activeVoices, 0);
  // Post-destroy calls are safe no-ops
  sfx.play('coin', { cooldownMs: 0 });
  assert.equal(sfx.activeVoices, 0);
});

test('shares AudioContext and sfx bus cleanly with official/adaptive-music without closing shared context', async () => {
  const ctx = makeFakeAudioContext('running');
  const score = {
    scene: { layer: 'calm' },
    idioms: { common: { tonic: 0, mode: 'ionian', lead: 'clarinet' } },
    layers: { calm: { bpm: 80, pad: 'strings', voices: 3, drums: false } },
    motifs: { common: [[0, 4]] },
    effects: { tap: { notes: [['pluck', 0, 0, 0.1, 0.5]] } },
  };
  const music = new SoundEngine(ctx, score, { forceFallback: true });
  const sfx = createSfxSynth({ audioContext: ctx, destination: music.g.sfx, volume: 0.85 });

  sfx.play('coin');
  music.effect('tap');

  // Verify sfx master gain connected directly to adaptive-music's sfx bus (no extra compressor)
  const sfxConnectedToBus = ctx.created.some((n) => n.kind === 'gain' && n.connections.includes(music.g.sfx));
  assert.equal(sfxConnectedToBus, true, 'sfx-synth should connect to the supplied destination bus');
  assert.equal(ctx.created.filter((n) => n.kind === 'compressor').length, 1, 'should reuse adaptive-music bus compressor instead of stacking a second one');

  // Destroying sfx must NOT close the shared AudioContext; adaptive-music keeps working
  sfx.destroy();
  assert.equal(ctx.closeCalls, 0, 'destroy() must leave externally provided AudioContext open');
  const oscBefore = ctx.created.filter((n) => n.kind === 'osc').length;
  music.effect('tap');
  assert.ok(ctx.created.filter((n) => n.kind === 'osc').length > oscBefore, 'adaptive-music continues working after sfx.destroy()');

  const savedDoc = globalThis.document;
  globalThis.document = { removeEventListener() {} };
  try { await music.dispose(); } finally { globalThis.document = savedDoc; }
  assert.equal(ctx.closeCalls, 0);
});

test('closes internally created AudioContext on destroy()', async () => {
  const createdContexts = [];
  const savedCtor = globalThis.AudioContext;
  globalThis.AudioContext = class {
    constructor() {
      const fake = makeFakeAudioContext('running');
      createdContexts.push(fake);
      return fake;
    }
  };
  try {
    const sfx = createSfxSynth();
    await sfx.unlock();
    sfx.play('click');
    assert.equal(createdContexts.length, 1);
    sfx.destroy();
    assert.equal(createdContexts[0].closeCalls, 1, 'owned AudioContext should close on destroy()');
  } finally {
    globalThis.AudioContext = savedCtor;
  }
});

test('dist/index.mjs stays within 20 KiB budget and makes zero network requests', () => {
  const distUrl = new URL('../dist/index.mjs', import.meta.url);
  const bytes = statSync(distUrl).size;
  assert.ok(bytes <= 20 * 1024, `dist/index.mjs is ${bytes} bytes (limit 20480)`);
  const code = readFileSync(distUrl, 'utf8');
  assert.doesNotMatch(code, /\b(fetch|XMLHttpRequest|WebSocket)\b|https?:\/\//, 'dist must contain zero network code');
});

test('component manifest, five-language READMEs, AGENTS.md, cover, and audition page are complete', () => {
  const manifest = JSON.parse(readFileSync(new URL('../component.json', import.meta.url), 'utf8'));
  assert.equal(manifest.id, 'community/sfx-synth');
  assert.equal(manifest.kind, 'library');
  assert.equal(manifest.engine, 'none');
  assert.equal(manifest.license, 'MIT');
  assert.deepEqual(manifest.requires, { protocol: 1, capabilities: [], components: {} });
  assert.deepEqual(Object.keys(manifest.title), Object.keys(manifest.title).sort());
  assert.deepEqual(Object.keys(manifest.summary), Object.keys(manifest.summary).sort());
  assert.deepEqual(Object.keys(manifest.title), ['en', 'ja', 'ko', 'zh-Hans', 'zh-Hant']);
  assert.ok(Array.isArray(manifest.keywords) && manifest.keywords.length >= 10 && manifest.keywords.length <= 20, 'keywords within 10..20');
  assert.equal(new Set(manifest.keywords).size, manifest.keywords.length, 'keywords are unique');
  for (const kw of manifest.keywords) {
    assert.ok(typeof kw === 'string' && kw.length >= 1 && kw.length <= 40 && !/[\r\n]/.test(kw), `valid keyword: ${kw}`);
  }

  const coverBytes = statSync(new URL('../' + manifest.cover, import.meta.url)).size;
  assert.ok(coverBytes > 0 && coverBytes <= 512 * 1024, 'cover within 512 KiB');

  const agentGuide = readFileSync(new URL('../AGENTS.md', import.meta.url), 'utf8');
  const guideLines = agentGuide.trimEnd().split('\n').length;
  assert.ok(guideLines <= 80, `AGENTS.md is ${guideLines} lines (limit 80)`);
  for (const name of PRESET_NAMES) {
    assert.ok(agentGuide.includes('`' + name + '`'), `AGENTS.md missing preset ${name}`);
  }

  for (const file of ['README.md', 'README.zh-Hant.md', 'README.zh-Hans.md', 'README.ja.md', 'README.ko.md']) {
    const text = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    assert.ok(Buffer.byteLength(text, 'utf8') <= 64 * 1024, `${file} within 64 KiB`);
    for (const name of PRESET_NAMES) {
      assert.ok(text.includes('`' + name + '`'), `${file} missing preset ${name}`);
    }
  }

  const audition = readFileSync(new URL('../demo/audition.html', import.meta.url), 'utf8');
  for (const name of PRESET_NAMES) {
    assert.ok(audition.includes(`'${name}'`), `audition.html missing preset ${name}`);
  }
});
