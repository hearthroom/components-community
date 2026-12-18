import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createJuice,
  JUICE_PRESETS,
  JUICE_PRESET_NAMES,
  FLOATING_TEXT_PRESETS,
  EASINGS,
  JUICE_CSS_VARS,
} from '../src/index.mjs';
import { createGame, hashState } from '../../game-core/dist/index.mjs';
import { starport } from '../../../cards/starport/rules.mjs';

// Minimal DOM stub for Node tests (supports style dedup, floating text pool, flash/punch, matchMedia).
function makeFakeDom({ reducedMotion = false } = {}) {
  const listeners = new Map();
  let mediaReduced = reducedMotion;

  class FakeClassList {
    constructor(el) { this.el = el; this.set = new Set(); }
    add(...cls) { for (const c of cls) if (c) this.set.add(c); }
    remove(...cls) { for (const c of cls) this.set.delete(c); }
    toggle(c, force) {
      if (force === undefined) { if (this.set.has(c)) this.set.delete(c); else this.set.add(c); }
      else if (force) this.set.add(c); else this.set.delete(c);
    }
    contains(c) { return this.set.has(c); }
  }

  class FakeStyle {
    constructor() { this._props = new Map(); }
    setProperty(k, v) { this._props.set(k, String(v)); }
    getPropertyValue(k) { return this._props.get(k) ?? ''; }
    removeProperty(k) { this._props.delete(k); }
  }

  class FakeElement {
    constructor(tag, doc) {
      this.tagName = tag.toUpperCase();
      this.ownerDocument = doc;
      this.children = [];
      this.parentNode = null;
      this.id = '';
      this.className = '';
      this.classList = new FakeClassList(this);
      this.style = new FakeStyle();
      this.attributes = new Map();
      this.dataset = {};
      this._textContent = '';
      this.innerHTMLUsed = false;
    }
    get textContent() { return this._textContent; }
    set textContent(v) { this._textContent = String(v); }
    set innerHTML(_v) { this.innerHTMLUsed = true; throw new Error('innerHTML must not be used'); }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.get(k) ?? null; }
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) { for (const n of nodes) this.appendChild(n); }
    removeChild(child) {
      const i = this.children.indexOf(child);
      if (i >= 0) this.children.splice(i, 1);
      child.parentNode = null;
      return child;
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    get isConnected() { return this.parentNode !== null; }
  }

  let rafId = 0;
  const rafQueue = new Map();
  const win = {
    matchMedia(query) {
      const mql = {
        media: query,
        get matches() { return query.includes('reduce') ? mediaReduced : false; },
        addEventListener(type, fn) {
          if (!listeners.has(type)) listeners.set(type, new Set());
          listeners.get(type).add(fn);
        },
        removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      };
      return mql;
    },
    requestAnimationFrame(fn) {
      const id = ++rafId;
      rafQueue.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    getComputedStyle(el) {
      return {
        position: el.style.position || 'static',
        transform: el.style.transform || 'none',
        getPropertyValue: (k) => el.style.getPropertyValue(k),
      };
    },
  };

  const doc = {
    defaultView: win,
    head: null,
    body: null,
    createElement(tag) { return new FakeElement(tag, doc); },
    getElementById(id) {
      const find = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const c of node.children) { const hit = find(c); if (hit) return hit; }
        return null;
      };
      return find(doc.head) || find(doc.body);
    },
  };
  doc.head = new FakeElement('head', doc);
  doc.body = new FakeElement('body', doc);
  const container = new FakeElement('div', doc);
  doc.body.appendChild(container);

  return {
    doc,
    win,
    container,
    setMediaReduced(next) {
      mediaReduced = next;
      for (const fn of listeners.get('change') || []) fn({ matches: next });
    },
    listenerCount(type = 'change') { return listeners.get(type)?.size ?? 0; },
    flushRaf(now) {
      const batch = [...rafQueue.entries()];
      rafQueue.clear();
      for (const [, fn] of batch) fn(now);
    },
    pendingRafCount() { return rafQueue.size; },
  };
}

const VALID_SFX_PRESETS = new Set([
  'coin', 'pickup', 'jump', 'laser', 'explosion', 'hit', 'crit', 'hurt', 'powerup', 'heal',
  'click', 'hover', 'confirm', 'cancel', 'error', 'cardFlip', 'diceRoll',
  'unlock', 'levelUp', 'gameover', 'victory', 'step', 'splash',
  'slash', 'shield', 'whoosh', 'magic', 'door', 'alert', 'typewriter', 'stamp', 'gavel',
]);

test('exports presets, easings, floating text presets, css vars, and omits transition (per task scope)', () => {
  assert.ok(JUICE_PRESET_NAMES.length >= 10);
  for (const name of JUICE_PRESET_NAMES) {
    const p = JUICE_PRESETS[name];
    assert.ok(p, `preset ${name} exists`);
    assert.ok(VALID_SFX_PRESETS.has(p.sfx), `preset ${name} maps to valid sfx-synth preset (${p.sfx})`);
  }
  assert.deepEqual(Object.keys(EASINGS).sort(), ['inOutQuad', 'linear', 'outBack', 'outBounce', 'outCubic', 'outElastic']);
  for (const [name, fn] of Object.entries(EASINGS)) {
    assert.ok(Math.abs(fn(0)) < 1e-6, `${name}(0) == 0`);
    assert.ok(Math.abs(fn(1) - 1) < 1e-6, `${name}(1) == 1`);
  }
  assert.deepEqual(Object.keys(FLOATING_TEXT_PRESETS).sort(), ['coin', 'combo', 'crit', 'damage', 'heal', 'info']);
  assert.ok(JUICE_CSS_VARS.length > 0);
  const juice = createJuice({});
  assert.equal('transition' in juice, false, 'transition is intentionally excluded because adv-kit owns transitions');
  juice.destroy();
});

test('injects a single deduplicated <style id="hr-comp-game-juice-css"> and cleans up on destroy', () => {
  const { doc, container } = makeFakeDom();
  const a = createJuice({ container });
  const b = createJuice({ container });
  const styles = doc.head.children.filter((n) => n.id === 'hr-comp-game-juice-css');
  assert.equal(styles.length, 1);
  assert.ok(styles[0].textContent.includes('@layer hr-comp'));
  a.destroy();
  b.destroy();
  b.destroy(); // idempotent
  assert.equal(container.children.filter((n) => n.className === 'hr-juice-layer').length, 0);
});

test('trauma screen shake uses squared falloff, directional bias, and decays to zero', () => {
  const juice = createJuice({ maxShakePx: 20, maxShakeDeg: 4 });
  juice.shake(0.5);
  const half = juice.shakeOffset();
  assert.ok(half.trauma <= 0.5 && half.trauma > 0);
  assert.ok(Math.abs(half.x) <= 20 * 0.25 + 1e-6);
  assert.ok(Math.abs(half.angleDeg) <= 4 * 0.25 + 1e-6);

  juice.shake(2.0, { dirX: 1, dirY: 0 });
  const full = juice.shakeOffset();
  assert.equal(full.trauma, 1);
  assert.ok(Math.abs(full.x) <= 20 + 1e-6);

  // Step forward until fully decayed
  for (let i = 0; i < 120; i++) juice.step(16.67);
  const done = juice.shakeOffset();
  assert.deepEqual(done, { x: 0, y: 0, angleDeg: 0, trauma: 0 });
  juice.destroy();
});

test('hitstop clamps duration to 250ms and prevents deadlock under rapid repeated calls', () => {
  const juice = createJuice({});
  juice.hitstop(5000);
  // First 15 frames of 16ms = 240ms should freeze visual dt
  let frozenFrames = 0;
  let advancingFrames = 0;
  for (let i = 0; i < 30; i++) {
    const dt = juice.step(16);
    if (dt === 0) frozenFrames++;
    else advancingFrames++;
  }
  assert.ok(frozenFrames >= 14 && frozenFrames <= 16, `expected ~15 frozen frames (250ms), got ${frozenFrames}`);
  assert.ok(advancingFrames >= 14, 'must resume advancing after <=250ms');

  // Spam hitstop every single frame for 120 frames (~2 seconds):
  // must never deadlock AND no single continuous freeze streak may exceed 250ms.
  let totalFrozenMs = 0;
  let totalAdvancedMs = 0;
  let streakMs = 0;
  let maxStreakMs = 0;
  for (let i = 0; i < 120; i++) {
    juice.hitstop(200);
    const dt = juice.step(16);
    if (dt === 0) {
      totalFrozenMs += 16;
      streakMs += 16;
      if (streakMs > maxStreakMs) maxStreakMs = streakMs;
    } else {
      totalAdvancedMs += dt;
      streakMs = 0;
    }
  }
  assert.ok(maxStreakMs <= 256, `single continuous freeze streak must stay <=250ms, got ${maxStreakMs}ms`);
  assert.ok(totalAdvancedMs >= 900, `anti-deadlock must guarantee visual progress under hitstop spam, got ${totalAdvancedMs}ms`);
  assert.ok(totalFrozenMs <= 1000, `frozen budget must stay bounded, got ${totalFrozenMs}ms`);
  juice.destroy();
});

test('setTimeScale clamps bounds and restores to 1 after real-time durationMs', () => {
  const juice = createJuice({});
  juice.setTimeScale(0, 100); // clamped to minimum 0.05 (never 0)
  const slowDt = juice.step(20);
  assert.ok(slowDt > 0 && slowDt < 5, `clamped slow dt expected near 1ms, got ${slowDt}`);
  // Advance past 100ms real time
  for (let i = 0; i < 5; i++) juice.step(20);
  const restored = juice.step(16);
  assert.ok(Math.abs(restored - 16) < 1e-6, `timeScale should restore to 1, got dt=${restored}`);
  juice.destroy();
});

test('flash drives callback from 1 to 0 and cleans up DOM flash overlay', () => {
  const { doc, container } = makeFakeDom();
  const targetEl = doc.createElement('div');
  container.appendChild(targetEl);
  const juice = createJuice({ container });

  const ratios = [];
  juice.flash((r) => ratios.push(r), { durationMs: 100 });
  assert.equal(ratios[0], 1);
  for (let i = 0; i < 8; i++) juice.step(16);
  assert.equal(ratios[ratios.length - 1], 0);
  for (let i = 1; i < ratios.length; i++) assert.ok(ratios[i] <= ratios[i - 1] + 1e-6, 'flash ratio decays monotonically');

  juice.flash(targetEl, { color: '#ff0000', durationMs: 80 });
  assert.ok(targetEl.children.some((c) => c.className === 'hr-juice-flash'));
  for (let i = 0; i < 8; i++) juice.step(16);
  assert.equal(targetEl.children.filter((c) => c.className === 'hr-juice-flash').length, 0);
  juice.destroy();
});

test('floatingText enforces pool cap, uses textContent only (no innerHTML), and recycles oldest', () => {
  const { container } = makeFakeDom();
  const juice = createJuice({ container, maxFloatingTexts: 5 });

  for (let i = 0; i < 12; i++) {
    juice.floatingText({ text: `<b>+${i}</b>`, x: 100, y: 80, preset: i % 2 ? 'crit' : 'coin' });
  }
  const layer = container.children.find((c) => c.className === 'hr-juice-layer');
  assert.ok(layer);
  assert.ok(layer.children.length <= 5, `pool size capped at 5, got ${layer.children.length}`);
  const activeTexts = layer.children.filter((n) => n.dataset.active === '1').map((n) => n.textContent);
  assert.deepEqual(activeTexts.sort(), ['<b>+10</b>', '<b>+11</b>', '<b>+7</b>', '<b>+8</b>', '<b>+9</b>']);
  for (const n of layer.children) assert.equal(n.innerHTMLUsed, false);

  // Expire all floating texts
  for (let i = 0; i < 80; i++) juice.step(20);
  const stillActive = layer.children.filter((n) => n.dataset.active === '1');
  assert.equal(stillActive.length, 0);
  juice.destroy();
});

test('tween and punch support cancel, completion, and callback targets', () => {
  const { doc, container } = makeFakeDom();
  const btn = doc.createElement('button');
  container.appendChild(btn);
  const juice = createJuice({ container });

  let latest = 0;
  let doneCount = 0;
  const tw = juice.tween({
    from: 10, to: 110, durationMs: 100, ease: 'outBack',
    onUpdate: (v) => { latest = v; },
    onDone: () => { doneCount++; },
  });
  juice.step(50);
  assert.ok(latest > 10);
  juice.step(60);
  assert.equal(latest, 110);
  assert.equal(doneCount, 1);

  let cancelledDone = false;
  const tw2 = juice.tween({
    from: 0, to: 1, durationMs: 100,
    onUpdate: () => {},
    onDone: () => { cancelledDone = true; },
  });
  juice.step(30);
  tw2.cancel();
  juice.step(200);
  assert.equal(cancelledDone, false);

  const scales = [];
  juice.punch((s) => scales.push(s), { scale: 1.3, durationMs: 100 });
  juice.punch(btn, { scale: 1.2, durationMs: 100 });
  for (let i = 0; i < 10; i++) juice.step(16);
  assert.ok(scales.some((s) => s > 1.05));
  assert.equal(scales[scales.length - 1], 1);
  assert.equal(btn.style.transform || '', '');
  juice.destroy();
});

test('audio-visual sync (same-frame cue): fires visual, particle (without double sfx), and sfx in one tick', () => {
  const { container } = makeFakeDom();
  const log = [];
  const sfx = { play: (name, opts) => log.push(['sfx', name, opts]) };
  const particles = { burst: (preset, x, y, opts) => log.push(['particle', preset, x, y, opts]) };

  const juice = createJuice({ container, sfx, particles });
  const result = juice.cue('explode', { x: 120, y: 200, text: 'BOOM' });
  assert.equal(result.preset, 'explode');
  assert.equal(result.sfx, 'explosion');
  assert.equal(result.particle, 'explosion');
  assert.equal(log.length, 2);
  assert.equal(log[0][0], 'particle');
  assert.equal(log[0][1], 'explosion');
  assert.equal(log[0][4]?.sfx, false, 'particles.burst receives sfx:false so sound fires exactly once');
  assert.equal(log[1][0], 'sfx');
  assert.equal(log[1][1], 'explosion');
  assert.ok(juice.shakeOffset().trauma > 0);
  assert.equal(juice.step(16), 0, 'explode preset triggers hitstop on same frame');

  // Works without sfx wired (W1-A interface ready) and accepts late binding via setSfx
  const standalone = createJuice({ container });
  const r2 = standalone.cue('pickup', { x: 50, y: 60, text: '+10' });
  assert.equal(r2.sfx, 'pickup');
  assert.equal(r2.particle, 'coinShower');
  const lateLog = [];
  standalone.setSfx({ play: (n, o) => lateLog.push([n, o]) });
  const r3 = standalone.cue('comboUp', { x: 80, y: 90, text: 'COMBO ×2!' });
  assert.equal(r3.sfx, 'levelUp');
  assert.equal(r3.particle, 'comboBurst');
  assert.equal(lateLog[0][0], 'levelUp');
  assert.ok(lateLog[0][1].pitch > 1, 'comboUp plays a crisp pitched-up celebratory sfx');
  standalone.cue('hit', { x: 10, y: 10 });
  assert.equal(lateLog[1][0], 'hit');

  juice.destroy();
  standalone.destroy();
});

test('prefers-reduced-motion degrades shake/hitstop/flash while keeping sfx and readable text', () => {
  const { container, setMediaReduced, listenerCount } = makeFakeDom({ reducedMotion: true });
  const played = [];
  const juice = createJuice({ container, sfx: { play: (n) => played.push(n) } });
  assert.equal(juice.reducedMotion, true);
  assert.equal(listenerCount('change'), 1);

  const flashRatios = [];
  juice.cue('crit', { x: 80, y: 90, text: '999!', flashTarget: (r) => flashRatios.push(r) });
  assert.deepEqual(juice.shakeOffset(), { x: 0, y: 0, angleDeg: 0, trauma: 0 });
  assert.equal(juice.step(16), 16, 'hitstop disabled in reduced motion');
  assert.ok(flashRatios[0] <= 0.3, 'flash callback attenuated in reduced motion');
  assert.deepEqual(played, ['crit'], 'audio cue still fires in reduced motion');

  // Dynamic media change turns reduced motion off
  setMediaReduced(false);
  assert.equal(juice.reducedMotion, false);
  juice.shake(0.6);
  assert.ok(juice.shakeOffset().trauma > 0);

  // Explicit override takes precedence over media
  juice.setReducedMotion(true);
  assert.equal(juice.reducedMotion, true);
  assert.deepEqual(juice.shakeOffset(), { x: 0, y: 0, angleDeg: 0, trauma: 0 });

  juice.destroy();
  assert.equal(listenerCount('change'), 0, 'matchMedia listener removed on destroy');
});

test('autoLoop runs on-demand rAF and stops when idle', () => {
  const { container, flushRaf, pendingRafCount } = makeFakeDom();
  const juice = createJuice({ container, autoLoop: true });
  assert.equal(pendingRafCount(), 0, 'idle on creation — zero rAF loops');
  juice.shake(0.3, { decay: 4 });
  assert.equal(pendingRafCount(), 1, 'starts rAF on first effect');
  for (let i = 1; i <= 40; i++) flushRaf(i * 16.67);
  assert.equal(pendingRafCount(), 0, 'stops rAF once all effects finish');
  juice.destroy();
});

test('pure presentation layer: never touches game-core ctx.rng or game.state, replay hash is bit-identical', async () => {
  const runSession = async (withJuice) => {
    let rngCalls = 0;
    const wrappedStarport = {
      ...starport,
      commands: {
        ...starport.commands,
        step: {
          ...starport.commands.step,
          apply(s, args, ctx) {
            const trackedRng = new Proxy(ctx.rng, {
              get(target, prop, recv) {
                const v = Reflect.get(target, prop, recv);
                if (typeof v !== 'function') return v;
                return (...a) => { rngCalls++; return v.apply(target, a); };
              },
            });
            return starport.commands.step.apply(s, args, { ...ctx, rng: trackedRng });
          },
        },
      },
    };

    const game = createGame(wrappedStarport, {}, { seed: 'juice-determinism-42' });
    const { container } = makeFakeDom();
    const juice = withJuice ? createJuice({ container }) : null;

    game.on('state:change', ({ events }) => {
      if (!juice) return;
      for (const e of events || []) {
        if (e.type === 'core') juice.cue('pickup', { x: e.x, y: e.y, text: '+' + e.gain });
        if (e.type === 'pulse') juice.cue('powerup', { x: e.x, y: e.y, text: '+' + e.gain });
        if (e.type === 'bump') juice.cue('hurt', { x: 195, y: 320, text: 'BUMP' });
        if (e.type === 'dash') juice.cue('powerup', { x: 195, y: 320 });
      }
      juice.step(16.67);
    });

    // Drive deterministic starport inputs (eat first core, dash, zigzag into buoys/cores)
    const inputs = [
      ...Array.from({ length: 18 }, () => [0, -100, 0]),
      ...Array.from({ length: 12 }, () => [80, -40, 1]),
      ...Array.from({ length: 24 }, () => [-90, 60, 0]),
      ...Array.from({ length: 16 }, () => [40, 90, 0]),
    ];
    for (let i = 0; i < inputs.length; i += 4) {
      game.dispatch('step', { inputs: inputs.slice(i, i + 4) }, { source: 'player' });
    }
    const snapshot = structuredClone(game.state);
    const hash = await hashState(game.state);
    juice?.destroy();
    return { snapshot, hash, rngCalls };
  };

  const baseline = await runSession(false);
  const juiced = await runSession(true);
  assert.ok(baseline.snapshot.eaten >= 1, 'session actually ate at least one core');
  assert.equal(juiced.rngCalls, baseline.rngCalls, 'ctx.rng call count must be identical with or without game-juice');
  assert.equal(juiced.hash, baseline.hash, 'state hash must be bit-identical with or without game-juice');
  assert.deepEqual(juiced.snapshot, baseline.snapshot, 'game.state must be untouched by game-juice');
});

test('supports all four renderer wiring patterns (DOM, Canvas 2D, Phaser, Three)', () => {
  // 1. DOM
  const { doc, container } = makeFakeDom();
  const stageEl = doc.createElement('div');
  container.appendChild(stageEl);
  const domJuice = createJuice({ container, shakeTarget: stageEl });
  domJuice.cue('stamp', { x: 100, y: 100, text: 'OK', punchTarget: stageEl });
  domJuice.step(16);
  domJuice.applyShake();
  assert.ok(stageEl.style.transform.includes('translate3d'));
  domJuice.destroy();

  // 2. Canvas 2D
  const canvasJuice = createJuice({});
  let saved = 0, translated = 0, restored = 0;
  const ctx2d = { save() { saved++; }, translate() { translated++; }, rotate() {}, restore() { restored++; } };
  canvasJuice.cue('hit');
  canvasJuice.step(16);
  const s2d = canvasJuice.shakeOffset();
  ctx2d.save(); ctx2d.translate(s2d.x, s2d.y); ctx2d.rotate(s2d.angleDeg * Math.PI / 180); ctx2d.restore();
  assert.equal(saved, 1); assert.equal(translated, 1); assert.equal(restored, 1);
  canvasJuice.destroy();

  // 3. Phaser camera
  const phaserJuice = createJuice({});
  const camera = { scrollX: 0, scrollY: 0, rotation: 0, setScroll(x, y) { this.scrollX = x; this.scrollY = y; }, setRotation(r) { this.rotation = r; } };
  phaserJuice.cue('crit');
  phaserJuice.step(16);
  const sp = phaserJuice.shakeOffset();
  camera.setScroll(sp.x, sp.y);
  camera.setRotation(sp.angleDeg * Math.PI / 180);
  assert.ok(Math.abs(camera.scrollX) + Math.abs(camera.scrollY) + Math.abs(camera.rotation) > 0);
  phaserJuice.destroy();

  // 4. Three.js camera
  const threeJuice = createJuice({});
  const cam3 = { position: { x: 0, y: 5, z: 10 }, rotation: { z: 0 } };
  threeJuice.cue('explode');
  threeJuice.step(16);
  const s3 = threeJuice.shakeOffset();
  cam3.position.x = 0 + s3.x * 0.02;
  cam3.position.y = 5 + s3.y * 0.02;
  cam3.rotation.z = s3.angleDeg * Math.PI / 180;
  assert.ok(Math.abs(cam3.position.x) + Math.abs(cam3.position.y - 5) + Math.abs(cam3.rotation.z) > 0);
  threeJuice.destroy();
});

test('overlapping DOM flashes keep hr-juice-flash-host until all finish (real HTMLCollection safe)', () => {
  const { doc, container } = makeFakeDom();
  const el = doc.createElement('div');
  // Simulate real browser HTMLCollection (no .some method)
  const rawChildren = el.children;
  Object.defineProperty(el, 'children', {
    get() { return { length: rawChildren.length, [Symbol.iterator]: () => rawChildren[Symbol.iterator]() }; },
  });
  el.appendChild = (c) => { c.parentNode = el; rawChildren.push(c); return c; };
  el.removeChild = (c) => { const i = rawChildren.indexOf(c); if (i >= 0) rawChildren.splice(i, 1); c.parentNode = null; return c; };
  container.appendChild(el);

  const juice = createJuice({ container });
  juice.flash(el, { durationMs: 40, color: '#fff' });
  juice.flash(el, { durationMs: 120, color: '#f00' });
  assert.equal(el.classList.contains('hr-juice-flash-host'), true);
  // After 50ms: flash 1 done, flash 2 still active -> host class MUST remain
  juice.step(50);
  assert.equal(el.classList.contains('hr-juice-flash-host'), true);
  // After another 100ms: both done -> host class cleanly removed
  juice.step(100);
  assert.equal(el.classList.contains('hr-juice-flash-host'), false);
  juice.destroy();
});

test('applyShake and punch compose transforms cleanly without leaving stale transform on shared element', () => {
  const { doc, container } = makeFakeDom();
  const el = doc.createElement('div');
  el.style.transform = 'translateX(4px)';
  container.appendChild(el);

  const juice = createJuice({ container, shakeTarget: el });
  juice.cue('explode', { punchTarget: el, punchDurationMs: 120 });
  juice.step(16);
  juice.applyShake();
  assert.ok(el.style.transform.includes('translateX(4px)'));
  assert.ok(el.style.transform.includes('translate3d('));
  assert.ok(el.style.transform.includes('scale('));

  // Step until both shake and punch completely finish
  for (let i = 0; i < 90; i++) {
    juice.step(16);
    juice.applyShake();
  }
  assert.equal(el.style.transform, 'translateX(4px)', 'base transform restored with zero leftover shake/punch');
  juice.destroy();
});

test('tween self-cancel on final step suppresses onDone; impact merges preset sfxOpts; clear resets active effects', () => {
  const { container } = makeFakeDom();
  const sfxLog = [];
  const juice = createJuice({ container, sfx: { play: (n, o) => sfxLog.push([n, o]) } });

  let doneFired = false;
  let handle;
  handle = juice.tween({
    from: 0, to: 10, durationMs: 50,
    onUpdate(v) { if (v >= 10) handle.cancel(); },
    onDone() { doneFired = true; },
  });
  juice.step(60);
  assert.equal(doneFired, false, 'cancelling inside final onUpdate suppresses onDone');

  juice.impact({ preset: 'hit', sfxOpts: { pan: -0.5 } });
  assert.deepEqual(sfxLog[0], ['hit', { vary: 0.1, pan: -0.5 }]);

  juice.cue('explode', { x: 50, y: 50, text: 'HI' });
  assert.ok(juice.activeCount > 0);
  juice.clear();
  assert.equal(juice.activeCount, 0);
  assert.deepEqual(juice.shakeOffset(), { x: 0, y: 0, angleDeg: 0, trauma: 0 });
  juice.destroy();
});

test('floatingText auto-clamps inside 390px container safe bounds on right/left/top edges (including pop overshoot)', () => {
  const { container } = makeFakeDom();
  container.clientWidth = 390;
  container.clientHeight = 520;
  const juice = createJuice({ container });

  // Trigger large "COMBO ×2!" right against the right edge (x = 385) and top edge (y = 8)
  juice.cue('comboUp', { x: 385, y: 8, text: 'COMBO ×2!' });
  // Step to pop-in overshoot peak (~14% of 900ms = 126ms)
  juice.step(126);
  const layer = container.children.find((c) => c.className === 'hr-juice-layer');
  const node = layer.children[0];
  const m = /translate3d\(([-\d.]+)px,\s*([-\d.]+)px,\s*0\).*scale\(([-\d.]+)\)/.exec(node.style.transform);
  assert.ok(m, `transform parsed: ${node.style.transform}`);
  const px = Number(m[1]);
  const py = Number(m[2]);
  const sc = Number(m[3]);
  // Estimated base width of "COMBO ×2!" at 24px font is ~147px -> half peak width ~107px * scale
  assert.ok(px < 300, `right-edge COMBO ×2! must be pushed inward from 385, got x=${px}`);
  assert.ok(px > 80, `must remain well inside left edge too, got x=${px}`);
  assert.ok(py >= 20, `top-edge text must not clip above container top, got y=${py}`);
  assert.ok(sc > 0.5, `scale stays readable (${sc})`);

  // Trigger near left edge (x = 4)
  juice.clear();
  juice.cue('comboUp', { x: 4, y: 260, text: 'COMBO ×3!' });
  juice.step(126);
  const mLeft = /translate3d\(([-\d.]+)px,\s*([-\d.]+)px,\s*0\)/.exec(layer.children[0].style.transform);
  assert.ok(Number(mLeft[1]) >= 90, `left-edge COMBO ×3! must be pushed inward from 4, got x=${mLeft[1]}`);

  // Confirm reducedMotion keeps sfx playing for pickup & comboUp (never mutes audio)
  const audioLog = [];
  juice.setSfx({ play: (n) => audioLog.push(n) });
  juice.setReducedMotion(true);
  juice.cue('pickup', { x: 380, y: 200, text: '+10' });
  juice.cue('comboUp', { x: 380, y: 200, text: 'COMBO ×2!' });
  assert.deepEqual(audioLog, ['pickup', 'levelUp'], 'reducedMotion must never mute audio cues');

  juice.destroy();
});
