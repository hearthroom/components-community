# Game juice and feel

This component (`community/game-juice`) turns plain score changes and collisions into tactile visual feedback: trauma-based screen shake, hitstop (a brief freeze of a few dozen milliseconds on impact that makes hits feel weighty), hit flashes, pooled floating numbers, elastic button punches, and tweens. It works across DOM, Canvas 2D, Phaser, and Three.js without external image assets, and its 15 named presets pair directly with `community/sfx-synth` and `community/particle-fx` so visuals and sound land on the exact same frame.

All effects run strictly in the presentation layer. They never read `official/game-core`'s `ctx.rng` or mutate `game.state`, and reduced-motion preferences are honored automatically.

**When to use it**: Choose this whenever a DOM, Canvas, Phaser, or Three.js game needs screen shake, hitstop, hit flash, floating damage or score text, or elastic button feedback. For physics simulation and world camera follow, use `official/engine-phaser` or `official/engine-three`. For full-screen story transitions, use `community/adv-kit`; for sound synthesis itself, pair with `community/sfx-synth`.

![Screen shake, hit flash, and floating damage numbers driven by community/game-juice.](media/preview.webp)

*Screen shake, hit flash, and floating damage numbers driven by `community/game-juice`.*

## Install

```sh
hearthroom component add community/game-juice --dir my-game
hearthroom media manifest my-game
```

This component has no dependency on `official/game-core`. After running the second command, give `dist/index.mjs` a short key (such as `game-juice`) in your asset manifest.

## Minimal example

```js
const { createJuice } = await import(url('game-juice'));

const juice = createJuice({
  container: playArea,  // mounts the pooled floating-text layer
  shakeTarget: host,    // optional DOM element for applyShake()
  sfx,                  // optional community/sfx-synth instance
  particles: fx,        // optional community/particle-fx instance
});

// Trigger shake, flash, floating text, particles, and sound on the same frame:
juice.cue('pickup', { x: 180, y: 220, text: '+30', punchTarget: scoreEl });
juice.cue('hurt', { x: 180, y: 220, text: 'BUMP', flashTarget: playArea });
```

### Wiring into each renderer

```js
// 1. DOM game (autoLoop sleeps automatically when idle)
const domJuice = createJuice({ container: root, shakeTarget: boardEl, autoLoop: true, sfx });
domJuice.cue('stamp', { x: 160, y: 120, text: 'APPROVED', punchTarget: stampBtn });

// 2. Canvas 2D loop
const dt = juice.step(rawDtMs);
const off = juice.shakeOffset();
ctx.save();
ctx.translate(off.x, off.y);
ctx.rotate((off.angleDeg * Math.PI) / 180);
drawScene(dt);
ctx.restore();

// 3. Phaser scene update(time, delta)
const dt = juice.step(delta);
const off = juice.shakeOffset();
this.cameras.main.setScroll(off.x, off.y);
this.cameras.main.setRotation((off.angleDeg * Math.PI) / 180);
fx.step(dt);

// 4. Three.js tick(rawDtMs)
const dt = juice.step(rawDtMs);
const off = juice.shakeOffset();
camera.position.set(baseX + off.x * 0.02, baseY + off.y * 0.02, baseZ);
camera.rotation.z = (off.angleDeg * Math.PI) / 180;
fx.step(dt);
```

## API

### `createJuice(options)`

Creates a presentation feedback controller.

| Parameter | Required | Default | Description |
|---|---|---|---|
| `container` | No | `null` | Element where the pooled floating-text overlay mounts |
| `shakeTarget` | No | `null` | Default DOM element transformed by `applyShake()` |
| `reducedMotion` | No | `'auto'` | `'auto'` follows `prefers-reduced-motion: reduce`, or pass a boolean |
| `maxShakePx`, `maxShakeDeg` | No | `14`, `2.5` | Peak translation (px) and rotation (deg) at maximum trauma |
| `maxHitstopMs` | No | `250` | Maximum duration (ms) for a single hitstop freeze |
| `maxFloatingTexts` | No | `40` | Fixed DOM node pool size for floating text |
| `autoLoop` | No | `false` | Runs an internal `requestAnimationFrame` loop that sleeps when no effect is active |
| `sfx`, `particles` | No | `null` | Optional `community/sfx-synth` and `community/particle-fx` instances fired by `cue()` |
| `onCue(preset, payload)` | No | — | Observer callback invoked whenever `cue()` runs |

### Returned object

| Method | Description |
|---|---|
| `step(rawDtMs)` | Advances shake, flashes, floating text, punches, and tweens, returning visual `dt` (`0` during hitstop) |
| `cue(preset, overrides?)` | Triggers a named feel preset along with its paired `sfx-synth` cue and `particle-fx` burst |
| `impact(options)` | Triggers a custom combination of shake, hitstop, flash, floating text, and punch in one call |
| `shake(trauma, { dirX?, dirY?, decay? })`, `shakeOffset()`, `applyShake(el?)` | Adds trauma (`0`–`1`), reads current `{ x, y, angleDeg, trauma }`, or applies CSS transform to `el` |
| `hitstop(durationMs)` | Freezes visual `dt` up to `maxHitstopMs` with rolling-window anti-deadlock protection |
| `setTimeScale(scale, durationMs?)` | Scales visual `dt` within `[0.05, 4]` and restores to `1` on real time |
| `flash(target, { color?, durationMs?, opacity? })` | Flashes a DOM element or drives a `(ratio) => void` callback |
| `floatingText({ text, x, y, preset?, color?, scale?, durationMs? })` | Spawns plain-text (`textContent`) floating numbers (`preset`: `'damage'`, `'crit'`, `'heal'`, `'coin'`, `'combo'`, `'info'`) |
| `punch(target, { scale?, durationMs?, ease? })` | Applies an elastic scale bounce to an element or `(scale) => void` callback |
| `tween({ from, to, durationMs, ease?, onUpdate, onDone?, ignoreHitstop? })` | Runs a value tween (`'linear'`, `'outCubic'`, `'inOutQuad'`, `'outBack'`, `'outElastic'`, `'outBounce'`) |
| `setSfx(sfx)`, `setParticles(fx)`, `setReducedMotion(on)`, `clear()`, `destroy()` | Updates linked engines, clears active effects, or tears down DOM nodes and loops |

### Named presets and CSS variables

| Preset | Default visual feel | Paired `sfx-synth` | Paired `particle-fx` |
|---|---|---|---|
| `hit` | Medium shake, 55 ms hitstop, white flash | `hit` | `spark` |
| `crit` | Heavy shake, 95 ms hitstop, gold flash | `crit` | `hitRing` |
| `hurt` | Strong shake, 75 ms hitstop, red flash | `hurt` | `hitRing` |
| `pickup` | Light shake, gold flash, coin pop | `pickup` | `coinShower` |
| `comboUp` | Celebratory shake, 36 ms hitstop, cyan flash, 1.55x punch | `levelUp` | `comboBurst` |
| `powerup` | Crisp shake, 40 ms hitstop, cyan flash | `powerup` | `spark` |
| `explode` | Peak shake, 85 ms hitstop, amber flash | `explosion` | `explosion` |
| `heal` | Soft green flash, heal pop | `heal` | `heal` |
| `slash` | Snappy shake, 45 ms hitstop, white flash | `slash` | `slash` |
| `stamp` | Firm thud shake, 35 ms hitstop | `stamp` | `dust` |
| `levelUp` | Celebratory shake, gold flash | `levelUp` | `confetti` |
| `victory` | Light shake, gold flash | `victory` | `confetti` |
| `gameover` | Heavy shake, 110 ms hitstop, red flash | `gameover` | `smoke` |
| `click` | Elastic 1.12x punch | `click` | — |
| `reject` | Quick shake, soft red flash | `cancel` | `dust` |

Floating numbers can be restyled via CSS custom properties (`JUICE_CSS_VARS`): `--hr-juice-font`, `--hr-juice-stroke`, `--hr-juice-damage`, `--hr-juice-crit`, `--hr-juice-heal`, `--hr-juice-coin`, `--hr-juice-combo`, and `--hr-juice-info`. Also exported: `JUICE_PRESETS`, `FLOATING_TEXT_PRESETS`, and `EASINGS`.

## FAQ

**Can I pass the `dt` returned by `juice.step(rawDtMs)` into my `official/game-core` rules?**
No. Use `juice.step(rawDtMs)` only for visual animations and particle rendering. Fixed-tick game rules must stay on raw time so action logs replay identically regardless of hitstop or reduced-motion settings.

**If both `game-juice` and `particle-fx` hold my `sfx` instance, will `juice.cue()` play sound twice?**
No. When `juice.cue()` triggers a paired particle burst, it passes `{ sfx: false }` to `particles.burst` so the sound cue fires once on that frame.

**Can rapid multi-hit combos freeze the screen permanently through repeated `hitstop` calls?**
No. Each freeze is clamped to `maxHitstopMs` (`250` ms by default), and a rolling one-second budget limits cumulative freeze time so rapid hits never deadlock the loop.

**What happens when a player enables reduced motion on their device?**
With `reducedMotion: 'auto'`, screen shake and hitstop turn off and flashes soften automatically, while readable floating numbers and audio cues continue to work.
