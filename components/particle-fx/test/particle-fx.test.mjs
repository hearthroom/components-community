import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createParticleFx,
  PARTICLE_PRESETS,
  PARTICLE_PRESET_NAMES,
  AMBIENT_PRESETS,
  AMBIENT_PRESET_NAMES,
  PARTICLE_SHAPES,
  PARTICLE_SFX_MAP,
} from '../src/index.mjs';
import { createJuice } from '../../game-juice/src/index.mjs';
import { createGame, hashState } from '../../game-core/dist/index.mjs';
import { starport } from '../../../cards/starport/rules.mjs';

function makeFakeCanvasDom({ width = 390, height = 844, dpr = 3, reducedMotion = false } = {}) {
  let mediaReduced = reducedMotion;
  const mediaListeners = new Set();
  const drawOps = [];
  let rafId = 0;
  const rafQueue = new Map();
  let roDisconnected = false;
  let roCallback = null;

  let _globalAlpha = 1;
  const ctx2d = {
    get globalAlpha() { return _globalAlpha; },
    set globalAlpha(v) {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) {
        throw new RangeError(`Canvas2D globalAlpha out of [0, 1] spec range: ${v}`);
      }
      _globalAlpha = v;
    },
    fillStyle: '#fff',
    strokeStyle: '#fff',
    lineWidth: 1,
    lineCap: 'round',
    font: '',
    textAlign: 'center',
    textBaseline: 'middle',
    setTransform() {},
    clearRect(x, y, w, h) { drawOps.push(['clearRect', x, y, w, h]); },
    save() { drawOps.push(['save']); },
    restore() { drawOps.push(['restore']); },
    translate(x, y) { drawOps.push(['translate', x, y]); },
    rotate(a) { drawOps.push(['rotate', a]); },
    beginPath() { drawOps.push(['beginPath']); },
    closePath() { drawOps.push(['closePath']); },
    moveTo(x, y) { drawOps.push(['moveTo', x, y]); },
    lineTo(x, y) { drawOps.push(['lineTo', x, y]); },
    arc(x, y, r) { drawOps.push(['arc', x, y, r]); },
    fillRect(x, y, w, h) { drawOps.push(['fillRect', x, y, w, h]); },
    fill() { drawOps.push(['fill']); },
    stroke() { drawOps.push(['stroke']); },
    fillText(t, x, y) { drawOps.push(['fillText', t, x, y]); },
  };

  class FakeClassList {
    constructor() { this.set = new Set(); }
    add(...c) { for (const x of c) this.set.add(x); }
    remove(...c) { for (const x of c) this.set.delete(x); }
    contains(c) { return this.set.has(c); }
  }

  class FakeEl {
    constructor(tag, doc) {
      this.tagName = tag.toUpperCase();
      this.ownerDocument = doc;
      this.children = [];
      this.parentNode = null;
      this.className = '';
      this.classList = new FakeClassList();
      this.style = {};
      this.attributes = new Map();
      this.width = 0;
      this.height = 0;
      this.clientWidth = width;
      this.clientHeight = height;
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.get(k) ?? null; }
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    getContext(kind) { return kind === '2d' ? ctx2d : null; }
  }

  class FakeResizeObserver {
    constructor(cb) { roCallback = cb; }
    observe() {}
    disconnect() { roDisconnected = true; }
  }

  const win = {
    devicePixelRatio: dpr,
    ResizeObserver: FakeResizeObserver,
    matchMedia(q) {
      return {
        media: q,
        get matches() { return q.includes('reduce') ? mediaReduced : false; },
        addEventListener(_t, fn) { mediaListeners.add(fn); },
        removeEventListener(_t, fn) { mediaListeners.delete(fn); },
      };
    },
    requestAnimationFrame(fn) { const id = ++rafId; rafQueue.set(id, fn); return id; },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
  };

  const doc = {
    defaultView: win,
    head: null,
    createElement(tag) { return new FakeEl(tag, doc); },
    getElementById(id) { return doc.head?.children.find((n) => n.id === id) || null; },
  };
  doc.head = new FakeEl('head', doc);
  const container = new FakeEl('div', doc);

  return {
    container,
    ctx2d,
    drawOps,
    clearOps() { drawOps.length = 0; },
    setMediaReduced(v) {
      mediaReduced = v;
      for (const fn of mediaListeners) fn({ matches: v });
    },
    listenerCount() { return mediaListeners.size; },
    isRoDisconnected() { return roDisconnected; },
    triggerResize(w, h) { container.clientWidth = w; container.clientHeight = h; roCallback?.(); },
    flushRaf(now) {
      const batch = [...rafQueue.entries()];
      rafQueue.clear();
      for (const [, fn] of batch) fn(now);
    },
    pendingRafCount() { return rafQueue.size; },
  };
}

const VALID_SFX = new Set([
  'coin', 'pickup', 'jump', 'laser', 'explosion', 'hit', 'crit', 'hurt', 'powerup', 'heal',
  'click', 'hover', 'confirm', 'cancel', 'error', 'cardFlip', 'diceRoll',
  'unlock', 'levelUp', 'gameover', 'victory', 'step', 'splash',
  'slash', 'shield', 'whoosh', 'magic', 'door', 'alert', 'typewriter', 'stamp', 'gavel',
]);

test('exports all 14 burst presets (incl. comboBurst & optional trail), 4 ambient presets, 6 shapes, and valid sfx-synth mapping', () => {
  assert.deepEqual([...PARTICLE_PRESET_NAMES].sort(), [
    'coinShower', 'comboBurst', 'confetti', 'dust', 'embers', 'explosion',
    'heal', 'hearts', 'hitRing', 'slash', 'smoke', 'snow', 'spark', 'trail',
  ]);
  assert.deepEqual([...AMBIENT_PRESET_NAMES].sort(), ['bubbles', 'dust', 'embers', 'snow']);
  assert.deepEqual([...PARTICLE_SHAPES].sort(), ['circle', 'glyph', 'line', 'ring', 'square', 'star']);
  for (const name of PARTICLE_PRESET_NAMES) {
    assert.ok(PARTICLE_PRESETS[name], `preset ${name} defined`);
    const sfx = PARTICLE_SFX_MAP[name];
    assert.ok(sfx === null || VALID_SFX.has(sfx), `sfx mapping for ${name} is valid (${sfx})`);
  }
  assert.equal(PARTICLE_SFX_MAP.trail, null, 'optional motion trail is silent by default');
  assert.equal(PARTICLE_SFX_MAP.comboBurst, 'levelUp');
});

test('mounts a pointer-events:none overlay canvas via @layer CSS (preserving CSS positioning) with dprCap', () => {
  const env = makeFakeCanvasDom({ width: 390, height: 844, dpr: 3 });
  const fx = createParticleFx({ container: env.container, dprCap: 2, autoLoop: false });
  const canvas = env.container.children.find((c) => c.tagName === 'CANVAS');
  assert.ok(canvas, 'canvas mounted inside container');
  assert.equal(canvas.style.pointerEvents, 'none');
  assert.equal(canvas.getAttribute('aria-hidden'), 'true');
  assert.equal(env.container.style.position, undefined, 'must not clobber author CSS positioning via inline style');
  assert.equal(env.container.classList.contains('hr-pfx-host'), true);
  assert.equal(env.container.ownerDocument.head.children.filter((n) => n.id === 'hr-comp-particle-fx-css').length, 1);
  assert.equal(canvas.width, 390 * 2, 'dpr capped at 2');
  assert.equal(canvas.height, 844 * 2);

  env.triggerResize(500, 700);
  assert.equal(canvas.width, 1000);
  assert.equal(canvas.height, 1400);

  fx.destroy();
  assert.equal(env.container.children.length, 0);
  assert.equal(env.container.classList.contains('hr-pfx-host'), false);
  assert.equal(env.isRoDisconnected(), true);
  assert.equal(env.listenerCount(), 0);
});

test('enforces maxParticles pool cap (360) and renders all 6 textureless shapes', () => {
  const env = makeFakeCanvasDom();
  const fx = createParticleFx({ container: env.container, maxParticles: 360, autoLoop: false });

  for (let i = 0; i < 20; i++) fx.burst('explosion', 195, 420);
  assert.ok(fx.activeCount <= 360 && fx.activeCount > 200, `activeCount capped at 360, got ${fx.activeCount}`);

  fx.clear();
  assert.equal(fx.activeCount, 0);

  // Verify every shape draws cleanly without external images
  for (const shape of PARTICLE_SHAPES) {
    env.clearOps();
    fx.burst('spark', 100, 100, { count: 4, shape, glyph: '★' });
    fx.step(16);
    assert.ok(env.drawOps.length > 2, `shape ${shape} issued canvas draw calls`);
    if (shape === 'glyph') assert.ok(env.drawOps.some((op) => op[0] === 'fillText' && op[1] === '★'));
    fx.clear();
  }

  // Advance until all particles expire
  fx.burst('coinShower', 100, 100);
  for (let i = 0; i < 150; i++) fx.step(20);
  assert.equal(fx.activeCount, 0, 'all particles expire cleanly');
  fx.destroy();
});

test('prefers-reduced-motion cuts burst count by ~80% and disables flash rings', () => {
  const normalEnv = makeFakeCanvasDom({ reducedMotion: false });
  const reducedEnv = makeFakeCanvasDom({ reducedMotion: true });
  const normalFx = createParticleFx({ container: normalEnv.container, autoLoop: false });
  const reducedFx = createParticleFx({ container: reducedEnv.container, autoLoop: false });

  const n1 = normalFx.burst('confetti', 150, 200);
  const n2 = reducedFx.burst('confetti', 150, 200);
  assert.ok(n1.spawned >= 30, `normal confetti spawned >=30, got ${n1.spawned}`);
  assert.ok(n2.spawned <= Math.ceil(n1.spawned * 0.25) && n2.spawned >= 2, `reduced confetti ~20%, got ${n2.spawned} vs ${n1.spawned}`);

  // hitRing flash ring must be suppressed in reducedMotion
  reducedFx.clear();
  reducedEnv.clearOps();
  reducedFx.burst('hitRing', 150, 200);
  reducedFx.step(16);
  // Ring shape uses arc + stroke; spark fallback uses line/circle without ring stroke
  const ringStrokes = reducedEnv.drawOps.filter((op, idx, arr) => op[0] === 'stroke' && idx > 0 && arr[idx - 1][0] === 'arc');
  assert.equal(ringStrokes.length, 0, 'ring flash strokes suppressed in reduced motion');

  normalFx.destroy();
  reducedFx.destroy();
});

test('ambient emitters spawn over time, honor stop/pause/resume, and autoLoop sleeps when idle', () => {
  const env = makeFakeCanvasDom();
  const fx = createParticleFx({ container: env.container, autoLoop: true });
  assert.equal(env.pendingRafCount(), 0, 'starts idle with no rAF');

  const amb = fx.ambient('snow', { rate: 30 });
  assert.equal(env.pendingRafCount(), 1, 'wakes rAF when ambient starts');
  for (let i = 1; i <= 10; i++) env.flushRaf(i * 50);
  assert.ok(fx.activeCount > 0, 'ambient spawned snow particles');

  fx.pause();
  const frozenCount = fx.activeCount;
  assert.equal(env.pendingRafCount(), 0, 'pause stops rAF');
  fx.step(500);
  assert.equal(fx.activeCount, frozenCount, 'paused step is a no-op');

  fx.resume();
  amb.stop();
  // Drain remaining particles
  for (let i = 11; i <= 260; i++) {
    if (env.pendingRafCount() === 0) break;
    env.flushRaf(i * 40);
  }
  assert.equal(fx.activeCount, 0);
  assert.equal(env.pendingRafCount(), 0, 'returns to idle sleep after particles clear');
  fx.destroy();
});

test('shares dt cleanly with official/game-juice (freezes during hitstop) and syncs same-frame sfx without doubling', () => {
  const env = makeFakeCanvasDom();
  const sfxLog = [];
  const sfx = { play: (name, opts) => sfxLog.push([name, opts]) };
  const fx = createParticleFx({ container: env.container, autoLoop: false, sfx });
  const juice = createJuice({ container: env.container, sfx, particles: fx });

  // Direct fx.burst fires sfx once
  const r = fx.burst('coinShower', 100, 100);
  assert.equal(r.sfx, 'coin');
  assert.equal(sfxLog.length, 1);
  assert.equal(sfxLog[0][0], 'coin');

  // Through juice.cue: fires particle AND sfx exactly once (no duplicate from fx.burst)
  sfxLog.length = 0;
  juice.cue('explode', { x: 180, y: 240, text: 'BOOM' });
  assert.equal(sfxLog.length, 1, 'same-frame cue plays sfx exactly once');
  assert.equal(sfxLog[0][0], 'explosion');
  assert.ok(fx.activeCount > 0, 'juice.cue spawned explosion particles');

  // During hitstop, juice.step returns 0 so fx.step(0) draws freshly burst particles on frame 0
  // while keeping them frozen in place (same-frame audio-visual sync).
  const dt0 = juice.step(16);
  assert.equal(dt0, 0);
  env.clearOps();
  fx.step(dt0);
  const paintOps = env.drawOps.filter((op) => op[0] === 'arc' || op[0] === 'fillRect' || op[0] === 'stroke' || op[0] === 'fill');
  assert.ok(paintOps.length > 0, 'freshly burst particles must render visibly on frame 0 during hitstop');

  // Verify count: 0 spawns zero particles and ambient bubbles still emit gently in reducedMotion
  fx.clear();
  assert.equal(fx.burst('explosion', 100, 100, { count: 0 }).spawned, 0);
  assert.equal(fx.activeCount, 0);
  fx.setReducedMotion(true);
  const bub = fx.ambient('bubbles', { rate: 60 });
  fx.step(100);
  assert.ok(fx.activeCount > 0, 'ambient bubbles still emit gently in reduced motion (no empty rAF spin)');
  bub.stop();

  juice.destroy();
  fx.destroy();
});

test('mobile 390px performance benchmark: 360 active particles stay far under 16.6ms/frame', () => {
  const env = makeFakeCanvasDom({ width: 390, height: 844, dpr: 2 });
  // Use a lightweight no-allocation ctx2d for true pool+render CPU benchmark
  const noop = () => {};
  const fastCtx = {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: 'round',
    font: '', textAlign: 'center', textBaseline: 'middle',
    setTransform: noop, clearRect: noop, save: noop, restore: noop, translate: noop,
    rotate: noop, beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop,
    arc: noop, fillRect: noop, fill: noop, stroke: noop, fillText: noop,
  };
  const origGetContext = env.container.ownerDocument.createElement;
  env.container.ownerDocument.createElement = (tag) => {
    const el = origGetContext.call(env.container.ownerDocument, tag);
    if (tag === 'canvas') el.getContext = () => fastCtx;
    return el;
  };

  const fx = createParticleFx({ container: env.container, maxParticles: 360, autoLoop: false });
  const t0 = performance.now();
  for (let frame = 0; frame < 180; frame++) {
    if (frame % 15 === 0) {
      fx.burst('explosion', 195, 420);
      fx.burst('confetti', 195, 300);
    }
    fx.step(16.67);
  }
  const elapsed = performance.now() - t0;
  const avgFrameMs = elapsed / 180;
  assert.ok(avgFrameMs < 4, `expected <4ms/frame for 360 particles, got ${avgFrameMs.toFixed(3)}ms`);
  fx.destroy();
});

test('pure presentation layer: never touches game-core ctx.rng or game.state, state hash is bit-identical', async () => {
  const run = async (withFx) => {
    let rngCalls = 0;
    const wrapped = {
      ...starport,
      commands: {
        ...starport.commands,
        step: {
          ...starport.commands.step,
          apply(s, args, ctx) {
            const proxy = new Proxy(ctx.rng, {
              get(target, prop, recv) {
                const v = Reflect.get(target, prop, recv);
                if (typeof v !== 'function') return v;
                return (...a) => { rngCalls++; return v.apply(target, a); };
              },
            });
            return starport.commands.step.apply(s, args, { ...ctx, rng: proxy });
          },
        },
      },
    };
    const game = createGame(wrapped, {}, { seed: 'particle-determinism-99' });
    const env = makeFakeCanvasDom();
    const fx = withFx ? createParticleFx({ container: env.container, autoLoop: false }) : null;
    game.on('state:change', ({ events }) => {
      if (!fx) return;
      for (const e of events || []) {
        if (e.type === 'core') fx.burst('coinShower', e.x, e.y);
        if (e.type === 'pulse') fx.burst('explosion', e.x, e.y);
        if (e.type === 'bump') fx.burst('hitRing', 195, 320);
      }
      fx.step(16.67);
    });
    for (let i = 0; i < 16; i++) {
      game.dispatch('step', { inputs: [[0, -100, i === 12 ? 1 : 0], [0, -100, 0]] }, { source: 'player' });
    }
    const hash = await hashState(game.state);
    const snapshot = structuredClone(game.state);
    fx?.destroy();
    return { hash, snapshot, rngCalls };
  };

  const a = await run(false);
  const b = await run(true);
  assert.equal(b.rngCalls, a.rngCalls);
  assert.equal(b.hash, a.hash);
  assert.deepEqual(b.snapshot, a.snapshot);
});
