// official/game-juice: pure presentation-layer game feel library (trauma screen shake,
// anti-deadlock hitstop, timeScale, flash, pooled floating text, tween, punch, and
// same-frame audio-visual cue presets). Never reads or mutates game-core state or ctx.rng.

import { EASINGS, resolveEase } from './easings.mjs';
import { JUICE_PRESETS, JUICE_PRESET_NAMES, FLOATING_TEXT_PRESETS, JUICE_CSS_VARS } from './presets.mjs';
import { createFloatingPool, attachDomFlash, isElementLike, setTransformSlot } from './dom.mjs';

export { EASINGS, JUICE_PRESETS, JUICE_PRESET_NAMES, FLOATING_TEXT_PRESETS, JUICE_CSS_VARS };

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const finite = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

// Presentation-only deterministic drift helper (zero dependency on game-core ctx.rng).
function nextVisualUnit(state) {
  state.s = (Math.imul(state.s, 1664525) + 1013904223) >>> 0;
  return state.s / 4294967296;
}

// Smooth multi-frequency continuous noise for organic camera shake without harsh jitter.
function smoothNoise(t, phase) {
  return (
    Math.sin(t * 17.3 + phase) * 0.55 +
    Math.sin(t * 31.7 + phase * 1.7) * 0.30 +
    Math.sin(t * 53.1 + phase * 2.3) * 0.15
  );
}

const DEFAULT_MAX_HITSTOP_MS = 250;
const HITSTOP_WINDOW_MS = 1000;
const HITSTOP_WINDOW_BUDGET_MS = 360;
const HITSTOP_RECOVERY_COOLDOWN_MS = 48;
const MAX_STEP_DT_MS = 100;

/**
 * @param {{
 *   container?: HTMLElement | null,
 *   shakeTarget?: HTMLElement | null,
 *   reducedMotion?: 'auto' | boolean,
 *   maxShakePx?: number,
 *   maxShakeDeg?: number,
 *   shakeDecay?: number,
 *   maxHitstopMs?: number,
 *   maxFloatingTexts?: number,
 *   autoLoop?: boolean,
 *   sfx?: { play(name: string, opts?: object): void } | null,
 *   particles?: { burst(preset: string, x: number, y: number, overrides?: object): void } | null,
 *   onCue?: (cue: { preset: string | null, sfx: string | null, sfxOpts: object | null, particle: string | null }) => void,
 * }} [options]
 */
export function createJuice(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const container = opts.container || null;
  const defaultShakeTarget = opts.shakeTarget || null;
  const maxShakePx = Math.max(0, finite(opts.maxShakePx, 14));
  const maxShakeDeg = Math.max(0, finite(opts.maxShakeDeg, 2.5));
  const defaultDecay = Math.max(0.2, finite(opts.shakeDecay, 2.6));
  const maxHitstopMs = clamp(finite(opts.maxHitstopMs, DEFAULT_MAX_HITSTOP_MS), 0, DEFAULT_MAX_HITSTOP_MS);
  const maxFloatingTexts = Math.max(1, Math.min(120, Math.floor(finite(opts.maxFloatingTexts, 40))));
  const autoLoop = Boolean(opts.autoLoop);
  const onCue = typeof opts.onCue === 'function' ? opts.onCue : null;

  let sfxPlayer = opts.sfx || null;
  let particlePlayer = opts.particles || null;
  let destroyed = false;

  // Presentation-only visual RNG (completely isolated from game-core ctx.rng).
  const vRng = { s: 0x9e3779b9 };

  // Reduced motion handling ('auto' tracks prefers-reduced-motion media query).
  const win = container?.ownerDocument?.defaultView || globalThis;
  let reducedMode = opts.reducedMotion === undefined ? 'auto' : opts.reducedMotion;
  let mediaReduced = false;
  let mql = null;
  const onMediaChange = (ev) => {
    mediaReduced = Boolean(ev?.matches);
    if (isReduced()) clearMotionState();
  };
  if (typeof win?.matchMedia === 'function') {
    try {
      mql = win.matchMedia('(prefers-reduced-motion: reduce)');
      mediaReduced = Boolean(mql?.matches);
      mql?.addEventListener?.('change', onMediaChange);
    } catch { mql = null; }
  }
  const isReduced = () => (reducedMode === 'auto' ? mediaReduced : Boolean(reducedMode));

  // DOM floating-text pool (optional when container is omitted for headless/canvas-only usage).
  const pool = createFloatingPool(container, maxFloatingTexts);

  // Shake state.
  let trauma = 0;
  let shakeDecay = defaultDecay;
  let shakeDirX = 0;
  let shakeDirY = 0;
  let shakeClock = 0;
  let shakeSeed = 1.17;
  let appliedShakeTarget = null;

  // Hitstop & anti-deadlock budget state.
  let hitstopRemaining = 0;
  let hitstopCooldown = 0;
  let freezeStreakMs = 0;
  let elapsedRealMs = 0;
  const frozenHistory = []; // Array<{ at: number, ms: number }>

  // Time scale state.
  let timeScale = 1;
  let timeScaleRemaining = 0;

  // Active flashes, tweens, and punches.
  const flashes = new Set();
  const tweens = new Set();
  const punches = new Map(); // target -> active punch record

  // On-demand rAF loop when autoLoop is enabled.
  let rafHandle = 0;
  let lastRafTime = 0;
  const hasRaf = typeof win?.requestAnimationFrame === 'function';

  function pruneFrozenHistory() {
    const cutoff = elapsedRealMs - HITSTOP_WINDOW_MS;
    while (frozenHistory.length && frozenHistory[0].at < cutoff) frozenHistory.shift();
  }

  function recentFrozenMs() {
    pruneFrozenHistory();
    let sum = 0;
    for (const item of frozenHistory) sum += item.ms;
    return sum;
  }

  function restoreAppliedShake() {
    if (appliedShakeTarget) {
      setTransformSlot(appliedShakeTarget, 'shake', '');
      appliedShakeTarget = null;
    }
  }

  function clearMotionState() {
    trauma = 0;
    shakeDirX = 0;
    shakeDirY = 0;
    hitstopRemaining = 0;
    freezeStreakMs = 0;
    restoreAppliedShake();
  }

  function countActive() {
    return (
      (trauma > 0 ? 1 : 0) +
      (hitstopRemaining > 0 ? 1 : 0) +
      (timeScaleRemaining > 0 ? 1 : 0) +
      flashes.size +
      tweens.size +
      punches.size +
      (pool ? pool.countActive() : 0)
    );
  }

  function ensureAutoLoop() {
    if (!autoLoop || destroyed || rafHandle || !hasRaf) return;
    if (countActive() === 0) return;
    lastRafTime = 0;
    const tick = (now) => {
      rafHandle = 0;
      if (destroyed) return;
      const dt = lastRafTime ? Math.max(0, now - lastRafTime) : 16.67;
      lastRafTime = now;
      step(dt);
      if (defaultShakeTarget) applyShake(defaultShakeTarget);
      if (!destroyed && countActive() > 0) rafHandle = win.requestAnimationFrame(tick);
      else lastRafTime = 0;
    };
    rafHandle = win.requestAnimationFrame(tick);
  }

  function stopAutoLoop() {
    if (rafHandle && typeof win?.cancelAnimationFrame === 'function') {
      win.cancelAnimationFrame(rafHandle);
    }
    rafHandle = 0;
    lastRafTime = 0;
  }

  function shake(amount, sOpts = {}) {
    if (destroyed || isReduced()) return;
    const add = finite(amount, 0);
    if (add <= 0) return;
    trauma = clamp(trauma + add, 0, 1);
    shakeDecay = Math.max(0.2, finite(sOpts.decay, defaultDecay));
    const dx = finite(sOpts.dirX, 0);
    const dy = finite(sOpts.dirY, 0);
    const mag = Math.hypot(dx, dy);
    if (mag > 1e-6) {
      shakeDirX = dx / mag;
      shakeDirY = dy / mag;
    } else if (trauma <= add + 1e-6) {
      shakeDirX = 0;
      shakeDirY = 0;
    }
    shakeSeed = 0.7 + nextVisualUnit(vRng) * 9.3;
    ensureAutoLoop();
  }

  function shakeOffset() {
    if (destroyed || isReduced() || trauma <= 0) {
      return { x: 0, y: 0, angleDeg: 0, trauma: 0 };
    }
    const power = trauma * trauma;
    const nx = smoothNoise(shakeClock, shakeSeed);
    const ny = smoothNoise(shakeClock, shakeSeed + 3.13);
    const na = smoothNoise(shakeClock, shakeSeed + 6.27);
    let x = nx * maxShakePx * power;
    let y = ny * maxShakePx * power;
    if (shakeDirX || shakeDirY) {
      const kick = Math.sin(shakeClock * 38 + shakeSeed) * 0.5 + 0.5;
      x = clamp(x * 0.55 + shakeDirX * maxShakePx * power * (0.45 + 0.35 * kick), -maxShakePx, maxShakePx);
      y = clamp(y * 0.55 + shakeDirY * maxShakePx * power * (0.45 + 0.35 * kick), -maxShakePx, maxShakePx);
    }
    const angleDeg = na * maxShakeDeg * power;
    return { x, y, angleDeg, trauma };
  }

  function applyShake(target = defaultShakeTarget) {
    if (destroyed || !target || !isElementLike(target)) return shakeOffset();
    const off = shakeOffset();
    if (off.trauma <= 0) {
      if (appliedShakeTarget === target) restoreAppliedShake();
      return off;
    }
    if (appliedShakeTarget && appliedShakeTarget !== target) restoreAppliedShake();
    appliedShakeTarget = target;
    const delta = `translate3d(${off.x.toFixed(2)}px, ${off.y.toFixed(2)}px, 0) rotate(${off.angleDeg.toFixed(2)}deg)`;
    setTransformSlot(target, 'shake', delta);
    return off;
  }

  function hitstop(durationMs) {
    if (destroyed || isReduced() || maxHitstopMs <= 0) return;
    const req = finite(durationMs, 0);
    if (req <= 0) return;
    // Anti-deadlock: enforce recovery cooldown after a freeze ends, cap each continuous
    // freeze streak at maxHitstopMs (<=250ms), and cap cumulative freeze per rolling 1s.
    if (hitstopCooldown > 0 && hitstopRemaining <= 0) return;
    const streakLeft = Math.max(0, maxHitstopMs - freezeStreakMs);
    const budgetLeft = Math.max(0, HITSTOP_WINDOW_BUDGET_MS - recentFrozenMs() - hitstopRemaining);
    const maxAdditional = Math.min(streakLeft, hitstopRemaining + budgetLeft);
    if (maxAdditional <= hitstopRemaining) return;
    const allowed = Math.min(req, maxAdditional);
    if (allowed > hitstopRemaining) hitstopRemaining = allowed;
    ensureAutoLoop();
  }

  function setTimeScale(scale, durationMs) {
    if (destroyed) return;
    const s = clamp(finite(scale, 1), 0.05, 4);
    timeScale = s;
    const dur = finite(durationMs, 0);
    timeScaleRemaining = dur > 0 ? dur : 0;
    ensureAutoLoop();
  }

  function flash(target, fOpts = {}) {
    if (destroyed || !target) return { cancel() {} };
    const durationMs = Math.max(16, finite(fOpts.durationMs, 110));
    const color = typeof fOpts.color === 'string' && fOpts.color ? fOpts.color : '#ffffff';
    const reduced = isReduced();
    const peakOpacity = reduced
      ? Math.min(0.22, finite(fOpts.opacity, 0.22))
      : clamp(finite(fOpts.opacity, 0.72), 0.05, 1);

    let active = true;
    const isFn = typeof target === 'function';
    const domOverlay = !isFn && isElementLike(target) ? attachDomFlash(target, color) : null;
    if (!isFn && !domOverlay) return { cancel() {} };

    const rec = {
      age: 0,
      durationMs,
      update(ratio) {
        if (isFn) target(reduced ? ratio * 0.25 : ratio);
        else domOverlay.setOpacity(ratio * peakOpacity);
      },
      finish() {
        if (!active) return;
        active = false;
        flashes.delete(rec);
        if (isFn) target(0);
        else domOverlay.cleanup();
      },
    };
    flashes.add(rec);
    rec.update(1);
    ensureAutoLoop();
    return { cancel: () => rec.finish() };
  }

  function floatingText(fOpts) {
    if (destroyed || !pool || !fOpts || fOpts.text == null) return;
    const presetName = typeof fOpts.preset === 'string' && FLOATING_TEXT_PRESETS[fOpts.preset] ? fOpts.preset : 'info';
    const base = FLOATING_TEXT_PRESETS[presetName];
    const reduced = isReduced();
    const driftX = fOpts.driftX !== undefined
      ? finite(fOpts.driftX, 0)
      : reduced ? 0 : (nextVisualUnit(vRng) - 0.5) * 22;
    pool.spawn({
      text: fOpts.text,
      x: finite(fOpts.x, 0),
      y: finite(fOpts.y, 0),
      presetName,
      color: typeof fOpts.color === 'string' && fOpts.color ? fOpts.color : base.color,
      scale: clamp(finite(fOpts.scale, base.scale), 0.5, 3),
      durationMs: finite(fOpts.durationMs, base.durationMs),
      risePx: finite(fOpts.risePx, base.risePx),
      driftX,
      reduced,
    });
    ensureAutoLoop();
  }

  function tween(tOpts) {
    if (destroyed || !tOpts || typeof tOpts.onUpdate !== 'function') return { cancel() {} };
    const from = finite(tOpts.from, 0);
    const to = finite(tOpts.to, 1);
    const durationMs = Math.max(0, finite(tOpts.durationMs, 240));
    const respectReduced = tOpts.respectReducedMotion !== false;
    const easeFn = (respectReduced && isReduced()) ? EASINGS.outCubic : resolveEase(tOpts.ease);
    const ignoreHitstop = Boolean(tOpts.ignoreHitstop);

    if (durationMs <= 0) {
      tOpts.onUpdate(to);
      tOpts.onDone?.();
      return { cancel() {} };
    }

    let active = true;
    const rec = {
      age: 0,
      durationMs,
      ignoreHitstop,
      step(dt) {
        if (!active) return;
        rec.age += dt;
        const p = Math.min(1, rec.age / rec.durationMs);
        const eased = p >= 1 ? 1 : easeFn(p);
        tOpts.onUpdate(from + (to - from) * eased);
        if (p >= 1 && active) {
          active = false;
          tweens.delete(rec);
          tOpts.onDone?.();
        }
      },
      cancel() {
        if (!active) return;
        active = false;
        tweens.delete(rec);
      },
    };
    tweens.add(rec);
    tOpts.onUpdate(from);
    ensureAutoLoop();
    return { cancel: () => rec.cancel() };
  }

  function punch(target, pOpts = {}) {
    if (destroyed || !target) return { cancel() {} };
    const isFn = typeof target === 'function';
    const isEl = !isFn && isElementLike(target);
    if (!isFn && !isEl) return { cancel() {} };

    const existing = punches.get(target);
    if (existing) existing.cancel(true);

    const reduced = isReduced();
    const peak = reduced ? 1.03 : clamp(finite(pOpts.scale, 1.18), 0.5, 2.2);
    const durationMs = Math.max(40, finite(pOpts.durationMs, 180));
    const easeFn = reduced ? EASINGS.outCubic : resolveEase(pOpts.ease || 'outElastic');

    let active = true;
    const applyScale = (sc) => {
      if (isFn) target(sc);
      else if (Math.abs(sc - 1) < 1e-4) setTransformSlot(target, 'punch', '');
      else setTransformSlot(target, 'punch', `scale(${sc.toFixed(3)})`);
    };

    const rec = {
      age: 0,
      durationMs,
      step(dt) {
        if (!active) return;
        rec.age += dt;
        const p = Math.min(1, rec.age / rec.durationMs);
        const sc = p >= 1 ? 1 : peak + (1 - peak) * easeFn(p);
        applyScale(sc);
        if (p >= 1) rec.cancel(false);
      },
      cancel(keepSlot = false) {
        if (!active) return;
        active = false;
        punches.delete(target);
        if (!keepSlot) applyScale(1);
      },
    };
    punches.set(target, rec);
    applyScale(peak);
    ensureAutoLoop();
    return { cancel: () => rec.cancel(false) };
  }

  function fireEffects(cfg, presetName = null) {
    if (destroyed) return { preset: presetName, sfx: null, sfxOpts: null, particle: null };

    const traumaVal = finite(cfg.trauma, 0);
    if (traumaVal > 0) shake(traumaVal, { dirX: cfg.dirX, dirY: cfg.dirY, decay: cfg.decay });

    const hitstopVal = finite(cfg.hitstopMs, 0);
    if (hitstopVal > 0) hitstop(hitstopVal);

    if (cfg.flashTarget) {
      flash(cfg.flashTarget, { color: cfg.flashColor, durationMs: cfg.flashMs, opacity: cfg.flashOpacity });
    }

    if (cfg.punchTarget) {
      punch(cfg.punchTarget, { scale: cfg.punchScale, durationMs: cfg.punchMs });
    }

    if (cfg.text != null && cfg.text !== '') {
      floatingText({
        text: cfg.text,
        x: finite(cfg.x, 0),
        y: finite(cfg.y, 0),
        preset: cfg.textPreset || 'info',
        color: cfg.textColor,
        scale: cfg.textScale,
        durationMs: cfg.textDurationMs,
      });
    }

    // Same-frame particle burst (explicitly passes sfx:false so sound plays once).
    const particleName = cfg.particle === false ? null : (cfg.particle || null);
    if (particleName && particlePlayer && typeof particlePlayer.burst === 'function' && cfg.x != null && cfg.y != null) {
      particlePlayer.burst(particleName, finite(cfg.x, 0), finite(cfg.y, 0), { ...(cfg.particleOverrides || {}), sfx: false });
    }

    // Same-frame audio cue (still fires under prefers-reduced-motion).
    const sfxName = cfg.sfx === false ? null : (cfg.sfx || null);
    const sfxOpts = cfg.sfxOpts || null;
    if (sfxName && sfxPlayer && typeof sfxPlayer.play === 'function') {
      sfxPlayer.play(sfxName, sfxOpts || undefined);
    }

    const result = { preset: presetName, sfx: sfxName, sfxOpts, particle: particleName };
    if (onCue) onCue(result);
    return result;
  }

  function impact(iOpts = {}) {
    if (!iOpts || typeof iOpts !== 'object') return { preset: null, sfx: null, sfxOpts: null, particle: null };
    const presetName = typeof iOpts.preset === 'string' && JUICE_PRESETS[iOpts.preset] ? iOpts.preset : null;
    const base = presetName ? JUICE_PRESETS[presetName] : {};
    const mergedSfxOpts = iOpts.sfxOpts ? { ...(base.sfxOpts || {}), ...iOpts.sfxOpts } : base.sfxOpts;
    return fireEffects({ ...base, ...iOpts, sfxOpts: mergedSfxOpts }, presetName);
  }

  function cue(presetName, overrides = {}) {
    const base = JUICE_PRESETS[presetName];
    if (!base) throw new RangeError(`Unknown game-juice preset: ${String(presetName)}`);
    const mergedSfxOpts = overrides.sfxOpts ? { ...(base.sfxOpts || {}), ...overrides.sfxOpts } : base.sfxOpts;
    return fireEffects({ ...base, ...overrides, sfxOpts: mergedSfxOpts }, presetName);
  }

  function step(rawDtMs) {
    if (destroyed) return 0;
    const raw = clamp(finite(rawDtMs, 0), 0, MAX_STEP_DT_MS);
    if (raw <= 0) return 0;

    elapsedRealMs += raw;

    // 1. Real-time timeScale expiry (unaffected by timeScale itself).
    if (timeScaleRemaining > 0) {
      timeScaleRemaining = Math.max(0, timeScaleRemaining - raw);
      if (timeScaleRemaining === 0) timeScale = 1;
    }

    // 2. Shake always advances on real time so hits vibrate during hitstop.
    if (trauma > 0) {
      shakeClock += raw / 1000;
      trauma = Math.max(0, trauma - shakeDecay * (raw / 1000));
      if (trauma === 0 && appliedShakeTarget) restoreAppliedShake();
    }

    // 3. Flashes advance on real time so hit-flash reads crisply during hitstop.
    for (const rec of [...flashes]) {
      rec.age += raw;
      if (rec.age >= rec.durationMs) rec.finish();
      else rec.update(Math.max(0, 1 - rec.age / rec.durationMs));
    }

    // 4. Floating text & punches advance on real time (UI feedback stays crisp).
    if (pool) pool.step(raw);
    for (const rec of [...punches.values()]) rec.step(raw);

    // 5. Hitstop freeze window with strict single-streak and rolling-window anti-deadlock bounds.
    let visualDt = raw * timeScale;
    if (hitstopRemaining > 0 && freezeStreakMs < maxHitstopMs) {
      hitstopRemaining = Math.max(0, hitstopRemaining - raw);
      freezeStreakMs += raw;
      frozenHistory.push({ at: elapsedRealMs, ms: raw });
      pruneFrozenHistory();
      if (hitstopRemaining === 0 || freezeStreakMs >= maxHitstopMs) {
        hitstopRemaining = 0;
        hitstopCooldown = HITSTOP_RECOVERY_COOLDOWN_MS;
      }
      visualDt = 0;
    } else {
      freezeStreakMs = 0;
      if (hitstopCooldown > 0) hitstopCooldown = Math.max(0, hitstopCooldown - raw);
    }

    // 6. Tweens advance on visualDt (or real time when ignoreHitstop is set).
    for (const rec of [...tweens]) {
      const dt = rec.ignoreHitstop ? raw : visualDt;
      if (dt > 0) rec.step(dt);
    }

    return visualDt;
  }

  function clear() {
    if (destroyed) return;
    clearMotionState();
    hitstopCooldown = 0;
    timeScale = 1;
    timeScaleRemaining = 0;
    for (const rec of [...flashes]) rec.finish();
    flashes.clear();
    for (const rec of [...tweens]) rec.cancel();
    tweens.clear();
    for (const rec of [...punches.values()]) rec.cancel(false);
    punches.clear();
    pool?.clear();
  }

  function setReducedMotion(enabled) {
    if (destroyed) return;
    reducedMode = enabled === 'auto' ? 'auto' : Boolean(enabled);
    if (isReduced()) clearMotionState();
  }

  function setSfx(next) {
    if (!destroyed) sfxPlayer = next || null;
  }

  function setParticles(next) {
    if (!destroyed) particlePlayer = next || null;
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    stopAutoLoop();
    mql?.removeEventListener?.('change', onMediaChange);
    mql = null;
    for (const rec of [...flashes]) rec.finish();
    flashes.clear();
    for (const rec of [...tweens]) rec.cancel();
    tweens.clear();
    for (const rec of [...punches.values()]) rec.cancel(false);
    punches.clear();
    restoreAppliedShake();
    pool?.destroy();
    sfxPlayer = null;
    particlePlayer = null;
  }

  return Object.freeze({
    step,
    shake,
    shakeOffset,
    applyShake,
    hitstop,
    setTimeScale,
    flash,
    floatingText,
    tween,
    punch,
    impact,
    cue,
    clear,
    setSfx,
    setParticles,
    setReducedMotion,
    get reducedMotion() { return isReduced(); },
    get activeCount() { return countActive(); },
    destroy,
  });
}
