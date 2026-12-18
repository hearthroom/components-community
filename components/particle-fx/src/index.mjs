// official/particle-fx: zero-texture 2D overlay particle engine for DOM, Canvas, Phaser,
// and Three.js games. Uses a fixed TypedArray SoA pool, respects prefers-reduced-motion,
// supports shared step(dt) with official/game-juice, and pairs with official/sfx-synth.

import {
  PARTICLE_PRESETS,
  PARTICLE_PRESET_NAMES,
  AMBIENT_PRESETS,
  AMBIENT_PRESET_NAMES,
  PARTICLE_SHAPES,
  PARTICLE_SFX_MAP,
} from './presets.mjs';
import { createParticlePool, createVisualRng, DEG2RAD, TAU } from './pool.mjs';

export {
  PARTICLE_PRESETS,
  PARTICLE_PRESET_NAMES,
  AMBIENT_PRESETS,
  AMBIENT_PRESET_NAMES,
  PARTICLE_SHAPES,
  PARTICLE_SFX_MAP,
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const finite = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const MAX_STEP_DT_MS = 100;
const PFX_CSS_ID = 'hr-comp-particle-fx-css';
const PFX_CSS = '@layer hr-comp{.hr-pfx-host{position:relative}}';

function injectPfxCss(doc) {
  if (!doc || typeof doc.getElementById !== 'function' || !doc.head) return;
  if (doc.getElementById(PFX_CSS_ID)) return;
  const style = doc.createElement('style');
  style.id = PFX_CSS_ID;
  style.textContent = PFX_CSS;
  doc.head.appendChild(style);
}

/**
 * @param {{
 *   container: HTMLElement,
 *   maxParticles?: number,
 *   dprCap?: number,
 *   reducedMotion?: 'auto' | boolean,
 *   autoLoop?: boolean,
 *   sfx?: { play(name: string, opts?: object): void } | null,
 * }} options
 */
export function createParticleFx(options) {
  if (!options || !options.container) {
    throw new TypeError('createParticleFx requires a container element');
  }
  const container = options.container;
  const doc = container.ownerDocument;
  const win = doc?.defaultView || globalThis;
  const maxParticles = clamp(Math.floor(finite(options.maxParticles, 360)), 16, 1200);
  const dprCap = clamp(finite(options.dprCap, 2), 1, 3);
  const autoLoop = options.autoLoop !== false;

  let sfxPlayer = options.sfx || null;
  let paused = false;
  let destroyed = false;
  let width = 390;
  let height = 640;
  let dpr = 1;

  // Presentation-only PRNG (never reads or mutates game-core ctx.rng).
  const rand = createVisualRng();
  const range = (lo, hi) => lo + (hi - lo) * rand();

  // Reduced motion handling ('auto' follows prefers-reduced-motion).
  let reducedMode = options.reducedMotion === undefined ? 'auto' : options.reducedMotion;
  let mediaReduced = false;
  let mql = null;
  const onMediaChange = (ev) => { mediaReduced = Boolean(ev?.matches); };
  if (typeof win?.matchMedia === 'function') {
    try {
      mql = win.matchMedia('(prefers-reduced-motion: reduce)');
      mediaReduced = Boolean(mql?.matches);
      mql?.addEventListener?.('change', onMediaChange);
    } catch { mql = null; }
  }
  const isReduced = () => (reducedMode === 'auto' ? mediaReduced : Boolean(reducedMode));

  // Mount transparent non-interactive overlay canvas using layered CSS so author
  // position:absolute/fixed containers are never overridden by inline style.
  injectPfxCss(doc);
  const addedHostClass = !container.classList?.contains?.('hr-pfx-host');
  container.classList?.add?.('hr-pfx-host');

  const canvas = doc.createElement('canvas');
  canvas.className = 'hr-pfx-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.position = 'absolute';
  canvas.style.inset = '0';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.pointerEvents = 'none';
  canvas.style.zIndex = '16';
  container.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  const pool = createParticlePool(maxParticles);
  const ambients = new Set();

  function resize() {
    if (destroyed) return;
    width = Math.max(1, Math.round(finite(container.clientWidth, width) || 390));
    height = Math.max(1, Math.round(finite(container.clientHeight, height) || 640));
    dpr = Math.min(dprCap, Math.max(1, finite(win?.devicePixelRatio, 1)));
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx?.setTransform?.(dpr, 0, 0, dpr, 0, 0);
  }
  resize();

  let ro = null;
  if (typeof win?.ResizeObserver === 'function') {
    try {
      ro = new win.ResizeObserver(() => resize());
      ro.observe(container);
    } catch { ro = null; }
  }

  // On-demand rAF loop: sleeps at 0% CPU when no particles or ambient emitters are active.
  let rafHandle = 0;
  let lastRafTime = 0;
  const hasRaf = typeof win?.requestAnimationFrame === 'function';

  function hasWork() {
    return pool.count > 0 || ambients.size > 0;
  }

  function stopLoop() {
    if (rafHandle && typeof win?.cancelAnimationFrame === 'function') {
      win.cancelAnimationFrame(rafHandle);
    }
    rafHandle = 0;
    lastRafTime = 0;
  }

  function ensureLoop() {
    if (!autoLoop || paused || destroyed || rafHandle || !hasRaf || !hasWork()) return;
    lastRafTime = 0;
    const tick = (now) => {
      rafHandle = 0;
      if (destroyed || paused) return;
      const dt = lastRafTime ? Math.max(0, now - lastRafTime) : 16.67;
      lastRafTime = now;
      step(dt);
      if (!destroyed && !paused && hasWork()) rafHandle = win.requestAnimationFrame(tick);
      else lastRafTime = 0;
    };
    rafHandle = win.requestAnimationFrame(tick);
  }

  function emitParticle(spec, ox, oy, overrides = {}, reduced = false, suppressRing = true) {
    const shapeName = overrides.shape || spec.shape || 'circle';
    // In reduced motion, suppress burst flash rings completely (gentle ambient bubbles remain).
    if (reduced && suppressRing && shapeName === 'ring') return false;

    const palette = Array.isArray(overrides.colors) && overrides.colors.length ? overrides.colors : spec.colors;
    const color = palette[Math.floor(rand() * palette.length)] || '#ffffff';
    const scale = clamp(finite(overrides.scale, 1), 0.25, 4);
    const speedMul = (reduced ? 0.55 : 1) * (overrides.speed != null ? Math.max(0, finite(overrides.speed, 1)) : 1);
    const baseSpeed = range(spec.speedMin, spec.speedMax);
    const speed = overrides.speed != null && spec.speedMax > 0
      ? (baseSpeed / spec.speedMax) * finite(overrides.speed, baseSpeed) * (reduced ? 0.55 : 1)
      : baseSpeed * speedMul;

    const baseAngle = finite(overrides.angleDeg, spec.angleDeg ?? 0);
    const spread = finite(overrides.spreadDeg, spec.spreadDeg ?? 360);
    const theta = (baseAngle + (rand() - 0.5) * spread) * DEG2RAD;

    const startSize = range(spec.sizeMin, spec.sizeMax) * scale;
    const endSize = startSize * (spec.endSizeRatio ?? 0.2);
    const lifeMs = overrides.lifeMs != null
      ? Math.max(80, finite(overrides.lifeMs, 400))
      : range(spec.lifeMin, spec.lifeMax) * (reduced ? 0.8 : 1);

    pool.spawn({
      x: ox,
      y: oy,
      vx: Math.cos(theta) * speed,
      vy: Math.sin(theta) * speed,
      gravity: overrides.gravity != null ? finite(overrides.gravity, spec.gravity ?? 0) : (spec.gravity ?? 0) * (reduced ? 0.5 : 1),
      drag: overrides.drag != null ? clamp(finite(overrides.drag, 0.95), 0.7, 1) : (spec.drag ?? 0.95),
      lifeMs,
      size: startSize,
      endSize,
      angle: rand() * TAU,
      spin: (spec.spin ?? 0) * (rand() - 0.5) * 2 * (reduced ? 0.25 : 1),
      sway: (spec.sway ?? 0) * (reduced ? 0.2 : 1),
      phase: rand() * TAU,
      shape: shapeName,
      color,
      glyph: overrides.glyph || spec.glyph || '',
    });
    return true;
  }

  function burst(presetName, x, y, overrides = {}) {
    if (destroyed) return { spawned: 0, sfx: null };
    const preset = PARTICLE_PRESETS[presetName];
    if (!preset) throw new RangeError(`Unknown particle-fx preset: ${String(presetName)}`);

    const reduced = isReduced();
    const ox = finite(x, width * 0.5);
    const oy = finite(y, height * 0.5);
    const ov = overrides && typeof overrides === 'object' ? overrides : {};

    let spawned = 0;
    const totalBase = preset.layers.reduce((acc, l) => acc + l.count, 0);

    for (let li = 0; li < preset.layers.length; li++) {
      const layer = preset.layers[li];
      const layerShape = ov.shape || layer.shape;
      if (reduced && layerShape === 'ring') continue;

      let count = layer.count;
      if (ov.count != null) {
        const req = Math.max(0, Math.floor(finite(ov.count, count)));
        if (req === 0) continue;
        count = preset.layers.length === 1 ? req : Math.max(1, Math.round((req * layer.count) / Math.max(1, totalBase)));
      }
      if (reduced && count > 0) {
        // Reduce particle volume by ~80% while preserving subtle readability.
        count = Math.max(layerShape === 'ring' ? 0 : 1, Math.round(count * 0.2));
      }
      for (let i = 0; i < count; i++) {
        if (emitParticle(layer, ox, oy, ov, reduced, true)) spawned++;
      }
    }

    // Same-frame audio cue if sfx player is connected and not explicitly muted for this burst.
    const defaultSfx = PARTICLE_SFX_MAP[presetName] ?? null;
    const sfxName = ov.sfx === false ? null : (typeof ov.sfx === 'string' ? ov.sfx : defaultSfx);
    if (sfxName && sfxPlayer && typeof sfxPlayer.play === 'function') {
      sfxPlayer.play(sfxName, ov.sfxOpts || { vary: 0.1 });
    }

    ensureLoop();
    return { spawned, sfx: sfxName };
  }

  function ambient(presetName, aOpts = {}) {
    if (destroyed) return { stop() {} };
    const spec = AMBIENT_PRESETS[presetName];
    if (!spec) throw new RangeError(`Unknown ambient preset: ${String(presetName)}`);
    const ao = aOpts && typeof aOpts === 'object' ? aOpts : {};
    const emitter = {
      spec,
      rate: Math.max(0.5, finite(ao.rate, spec.rate)),
      colors: Array.isArray(ao.colors) && ao.colors.length ? ao.colors : null,
      scale: ao.scale,
      speed: ao.speed,
      acc: 0,
      stopped: false,
    };
    ambients.add(emitter);
    ensureLoop();
    return {
      stop() {
        if (emitter.stopped) return;
        emitter.stopped = true;
        ambients.delete(emitter);
      },
    };
  }

  function stepAmbients(dtMs) {
    if (ambients.size === 0 || dtMs <= 0) return;
    const reduced = isReduced();
    const dtSec = dtMs / 1000;
    for (const em of ambients) {
      const rate = reduced ? em.rate * 0.2 : em.rate;
      em.acc += rate * dtSec;
      const toSpawn = Math.min(8, Math.floor(em.acc));
      if (toSpawn <= 0) continue;
      em.acc -= toSpawn;
      for (let i = 0; i < toSpawn; i++) {
        let sx = rand() * width;
        let sy = rand() * height;
        if (em.spec.edge === 'top') sy = -6;
        else if (em.spec.edge === 'bottom') sy = height + 6;
        emitParticle(
          em.spec,
          sx,
          sy,
          { colors: em.colors || undefined, scale: em.scale, speed: em.speed },
          reduced,
          false,
        );
      }
    }
  }

  function step(dtMs) {
    if (destroyed || paused) return pool.count;
    const dt = clamp(finite(dtMs, 0), 0, MAX_STEP_DT_MS);
    if (dt > 0) {
      stepAmbients(dt);
      pool.update(dt);
    }
    if (ctx) pool.render(ctx, width, height);
    return pool.count;
  }

  function clear() {
    if (destroyed) return;
    pool.clear();
    ctx?.clearRect?.(0, 0, width, height);
  }

  function pause() {
    if (destroyed || paused) return;
    paused = true;
    stopLoop();
  }

  function resume() {
    if (destroyed || !paused) return;
    paused = false;
    ensureLoop();
  }

  function setReducedMotion(enabled) {
    if (destroyed) return;
    reducedMode = enabled === 'auto' ? 'auto' : Boolean(enabled);
  }

  function setSfx(next) {
    if (!destroyed) sfxPlayer = next || null;
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    stopLoop();
    ambients.clear();
    pool.clear();
    ro?.disconnect?.();
    ro = null;
    mql?.removeEventListener?.('change', onMediaChange);
    mql = null;
    canvas.remove?.();
    if (addedHostClass) container.classList?.remove?.('hr-pfx-host');
    sfxPlayer = null;
  }

  return Object.freeze({
    burst,
    ambient,
    step,
    clear,
    pause,
    resume,
    resize,
    setReducedMotion,
    setSfx,
    get activeCount() { return pool.count; },
    get reducedMotion() { return isReduced(); },
    get maxParticles() { return maxParticles; },
    destroy,
  });
}
