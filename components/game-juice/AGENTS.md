# Game Juice (`community/game-juice`)

## 1. When to use / Do NOT use
- Use when: a DOM, Canvas, Phaser, or Three.js game needs screen shake, hitstop, hit flash, pooled floating damage/score text, elastic punch/tweens, or same-frame audio-visual feedback presets.
- Do NOT use when: you need physics or camera follow (`official/engine-phaser` / `official/engine-three`), full-screen scene transitions (`community/adv-kit`), or sound synthesis itself (`community/sfx-synth`).

## 2. Minimal wiring (copy-paste ready)
```js
const { createJuice } = await import(game.assets.url('game-juice'));
const juice = createJuice({ container: playArea, shakeTarget: host, sfx, particles: fx });
game.on('state:change', ({ events }) => {
  for (const e of events || []) {
    if (e.type === 'core') juice.cue('pickup', { x: e.x, y: e.y, text: '+' + e.gain, punchTarget: scoreEl });
    if (e.type === 'bump') juice.cue('hurt', { x: shipX, y: shipY, text: 'BUMP', flashTarget: playArea });
  }
});
// Inside your rAF / Phaser update(time, delta) / Three tick(rawDt):
const dt = juice.step(rawDtMs);
const off = juice.shakeOffset(); // apply to DOM, Canvas, Phaser camera, or Three camera
fx.step(dt);                     // particles freeze in sync during hitstop
```

## 3. Core API & named presets
- `createJuice({ container?, shakeTarget?, reducedMotion?: 'auto'|boolean, maxShakePx?: 14, maxShakeDeg?: 2.5, maxHitstopMs?: 250, maxFloatingTexts?: 40, autoLoop?: false, sfx?, particles?, onCue? })`
- Methods: `step(rawDtMs) -> visualDtMs`, `shake(trauma, { dirX?, dirY?, decay? })`, `shakeOffset() -> { x, y, angleDeg, trauma }`, `applyShake(el?)`, `hitstop(ms)`, `setTimeScale(scale, durationMs?)`, `flash(el | (ratio)=>void, { color?, durationMs?, opacity? })`, `floatingText({ text, x, y, preset?, color?, scale?, durationMs? })`, `tween({ from, to, durationMs, ease?, onUpdate, onDone?, ignoreHitstop? })`, `punch(el | (scale)=>void, { scale?, durationMs?, ease? })`, `impact(opts)`, `cue(preset, overrides?)`, `clear()`, `setSfx(sfx)`, `setParticles(fx)`, `setReducedMotion(on)`, `destroy()`.
- Named feel presets (`JUICE_PRESETS`, each paired with an `community/sfx-synth` preset & `community/particle-fx` preset):
  - `hit` (sfx: `hit`, fx: `spark`), `crit` (sfx: `crit`, fx: `hitRing`), `hurt` (sfx: `hurt`, fx: `hitRing`), `pickup` (sfx: `pickup`, fx: `coinShower`), `comboUp` (sfx: `levelUp` pitched up, fx: `comboBurst`), `powerup` (sfx: `powerup`, fx: `spark`), `explode` (sfx: `explosion`, fx: `explosion`), `heal` (sfx: `heal`, fx: `heal`), `slash` (sfx: `slash`, fx: `slash`), `stamp` (sfx: `stamp`, fx: `dust`), `levelUp` (sfx: `levelUp`, fx: `confetti`), `victory` (sfx: `victory`, fx: `confetti`), `gameover` (sfx: `gameover`, fx: `smoke`), `click` (sfx: `click`, fx: none), `reject` (sfx: `cancel`, fx: `dust`).
- Floating text presets (`FLOATING_TEXT_PRESETS`): `damage`, `crit`, `heal`, `coin`, `combo`, `info`.
- Easings (`EASINGS`): `linear`, `outCubic`, `inOutQuad`, `outBack`, `outElastic`, `outBounce`.
- CSS custom properties (`JUICE_CSS_VARS`): `--hr-juice-font`, `--hr-juice-stroke`, `--hr-juice-damage`, `--hr-juice-crit`, `--hr-juice-heal`, `--hr-juice-coin`, `--hr-juice-combo`, `--hr-juice-info`.

## 4. Non-negotiable rules & gotchas
- Pure presentation only: never read or consume `game-core` `ctx.rng` and never mutate `game.state`. Apply `juice.step(rawDt)` to visuals only — keep fixed-tick rules on raw time or replay hashes will diverge.
- Same-frame audio-visual sync: pass `sfx` (duck-typed `community/sfx-synth`) and `particles` (`community/particle-fx`) to `createJuice` (or later via `setSfx`/`setParticles`). `cue()` passes `{ sfx: false }` to `particles.burst` so sound fires once on the exact same frame.
- Hitstop safety: single freeze caps at 250 ms and enforces a rolling-window anti-deadlock budget, so rapid combos never stall the render loop.
- Reduced motion: `reducedMotion: 'auto'` follows `prefers-reduced-motion: reduce` (disables shake/hitstop, softens flash, keeps readable in-place floating text and keeps audio cues playing).
- Lifecycle: DOM games without a custom rAF loop can pass `autoLoop: true` (sleeps when idle). Always call `juice.destroy()` on `sdk.on('dispose', ...)`.
