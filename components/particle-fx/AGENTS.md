# Particle FX (`community/particle-fx`)

## 1. When to use / Do NOT use
- Use when: a DOM, Canvas, Phaser, or Three.js game needs textureless sparks, explosions, confetti, coin showers, hit rings, slashes, heal glows, or ambient weather at 60 fps on mobile.
- Do NOT use when: you need sprite-textured physics particles attached to 3D world space (use `official/engine-three`), or screen shake / hitstop / floating numbers (pair with `community/game-juice`).

## 2. Minimal wiring (copy-paste ready)
```js
const { createParticleFx } = await import(game.assets.url('particle-fx'));
const fx = createParticleFx({ container: playArea, maxParticles: 360, dprCap: 2, sfx });
// Standalone (autoLoop: true by default — sleeps when idle):
fx.burst('coinShower', x, y);
const snow = fx.ambient('snow', { rate: 14 });
// Or share hitstop-adjusted dt with community/game-juice:
const fxSync = createParticleFx({ container: playArea, autoLoop: false });
// In your frame loop: fxSync.step(juice.step(rawDtMs));
```

## 3. Core API & named presets
- `createParticleFx({ container, maxParticles?: 360, dprCap?: 2, reducedMotion?: 'auto'|boolean, autoLoop?: true, sfx? })`
- Methods: `burst(preset, x, y, overrides?) -> { spawned, sfx }`, `ambient(preset, { rate?, colors?, scale?, speed? }) -> { stop() }`, `step(dtMs) -> activeCount`, `clear()`, `pause()`, `resume()`, `resize()`, `setReducedMotion(on)`, `setSfx(sfx)`, `destroy()`.
- `BurstOverrides`: `{ count?, colors?, scale?, speed?, gravity?, spreadDeg?, angleDeg?, shape?, glyph?, lifeMs?, drag?, sfx?, sfxOpts? }`.
- Burst presets (`PARTICLE_PRESETS`, with `PARTICLE_SFX_MAP` for `community/sfx-synth`):
  - `spark` (`hit`), `explosion` (`explosion`), `confetti` (`victory`), `coinShower` (`coin`), `comboBurst` (`levelUp`), `smoke` (`explosion`), `hitRing` (`hit`), `dust` (`step`), `heal` (`heal`), `slash` (`slash`), `hearts` (`powerup`), `snow` (none), `embers` (none), `trail` (none, optional subtle motion trail).
- Ambient presets (`AMBIENT_PRESETS`): `snow`, `embers`, `dust`, `bubbles`.
- Zero-texture shapes (`PARTICLE_SHAPES`): `circle`, `square`, `star`, `line`, `ring`, `glyph`.

## 4. Non-negotiable rules & gotchas
- Pure presentation only: uses an isolated internal visual PRNG and fixed TypedArray pool. Never read `game-core` `ctx.rng` or mutate `game.state`.
- Coordinates are CSS pixels relative to `container`. The overlay `<canvas>` sets `pointer-events: none` and `aria-hidden="true"` so clicks and host bars pass through.
- Double-audio guard: when wired into `createJuice({ particles: fx, sfx })`, `juice.cue()` passes `{ sfx: false }` to `fx.burst` so each event plays sound once on the same frame.
- Reduced motion: `reducedMotion: 'auto'` follows `prefers-reduced-motion: reduce`, cutting burst volume by ~80% and suppressing flash rings automatically.
- Lifecycle: keep `maxParticles <= 360` and `dprCap <= 2` for smooth mobile 390px performance. Always call `fx.destroy()` on `sdk.on('dispose', ...)`.
