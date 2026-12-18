# Zero-texture 2D particles

This component (`community/particle-fx`) mounts a transparent 2D overlay canvas on top of any DOM, Canvas 2D, Phaser, or Three.js game to render sparks, explosions, confetti, coin showers, hit rings, slashes, heal glows, and ambient weather without image files. A preallocated `TypedArray` object pool (fixed memory slots recycled across bursts to avoid garbage-collection stutters) keeps mobile screens smooth at 60 fps, and built-in burst presets pair with `community/sfx-synth` cues for same-frame audio-visual feedback.

All particles run strictly in the presentation layer with their own isolated visual RNG, never reading `official/game-core`'s `ctx.rng` or mutating `game.state`. When reduced motion is enabled, burst counts automatically drop by 80% and flash rings are suppressed.

**When to use it**: Choose this when a DOM, Canvas 2D, Phaser, or Three.js game needs bursts or ambient weather without managing sprite sheets or image textures. For 3D world-space particles occluded by 3D meshes, use `official/engine-three`. For screen shake, hitstop, or floating numbers, pair this component with `community/game-juice`.

![Zero-texture particle bursts and ambient effects rendered with community/particle-fx.](media/preview.webp)

*Zero-texture particle bursts and ambient effects rendered with `community/particle-fx`.*

## Install

```sh
hearthroom component add community/particle-fx --dir my-game
hearthroom media manifest my-game
```

This component has no dependency on `official/game-core`. After running the second command, give `dist/index.mjs` a short key (such as `particle-fx`) in your asset manifest.

## Minimal example

```js
const { createParticleFx } = await import(url('particle-fx'));

// Standalone (autoLoop: true by default; sleeps automatically when idle):
const fx = createParticleFx({ container: playArea, maxParticles: 360, dprCap: 2, sfx });
fx.burst('coinShower', 195, 320);
fx.burst('hitRing', 195, 320, { colors: ['#ff4d6d', '#ffffff'] });
const weather = fx.ambient('embers', { rate: 12 });

// Stop ambient weather or clean up on exit:
weather.stop();
fx.destroy();
```

### Sharing hitstop `dt` with `community/game-juice`

```js
const fx = createParticleFx({ container: playArea, autoLoop: false });
const juice = createJuice({ container: playArea, particles: fx, sfx });

// Inside requestAnimationFrame, Phaser update(time, delta), or Three tick(rawDtMs):
const dt = juice.step(rawDtMs);
fx.step(dt); // pauses particles cleanly during hitstop
```

## API

### `createParticleFx(options)`

Creates the particle overlay canvas inside `container` and returns the controller.

| Parameter | Required | Default | Description |
|---|---|---|---|
| `container` | Yes | — | Host element; the overlay `<canvas>` sizes itself to this element |
| `maxParticles` | No | `360` | Fixed particle pool capacity (keep at `<= 360` for smooth mobile playback) |
| `dprCap` | No | `2` | Maximum device pixel ratio for the overlay canvas |
| `reducedMotion` | No | `'auto'` | `'auto'` follows `prefers-reduced-motion: reduce`, or pass a boolean |
| `autoLoop` | No | `true` | Runs an internal loop that sleeps at zero CPU when no particles are active; pass `false` when driving `fx.step(dt)` yourself |
| `sfx` | No | `null` | Optional `community/sfx-synth` instance triggered automatically on mapped bursts |

### Returned object

| Method | Description |
|---|---|
| `burst(preset, x, y, overrides?)` | Spawns a burst at CSS pixel coordinates `(x, y)` relative to `container` and returns `{ spawned, sfx }`; pass `{ sfx: false }` to mute a single call |
| `ambient(preset, { rate?, colors?, scale?, speed? })` | Starts a continuous ambient emitter and returns `{ stop() }` |
| `step(dtMs)` | Advances physics and redraws the canvas manually (returns active particle count) |
| `pause()`, `resume()` | Pauses or resumes the internal loop |
| `resize()` | Fits the overlay canvas to `container`'s current size |
| `setSfx(sfx)`, `setReducedMotion(on)`, `clear()`, `destroy()` | Updates linked audio, toggles reduced motion, clears active particles, or removes the canvas |

`overrides` in `burst()` accepts `count`, `colors`, `scale`, `speed`, `gravity`, `spreadDeg`, `angleDeg`, `shape`, `glyph`, `lifeMs`, `drag`, `sfx`, and `sfxOpts`.

### Built-in presets and shapes

| Burst preset | Visual effect | Paired `sfx-synth` |
|---|---|---|
| `spark` | High-speed directional lines and stars | `hit` |
| `explosion` | Expanding shockwave ring, flame squares, and rising smoke | `explosion` |
| `confetti` | Tumbling multi-color paper strips with air sway | `victory` |
| `coinShower` | Upward golden fountain with sparkle stars | `coin` |
| `comboBurst` | Dual neon rings, star glints, and celebratory confetti | `levelUp` |
| `smoke` | Expanding soft puffs drifting upward | `explosion` |
| `hitRing` | Fast impact ring with radial spark streaks | `hit` |
| `dust` | Soft dispersing puffs for steps and landings | `step` |
| `heal` | Rising green glow dots and `+` glyphs | `heal` |
| `slash` | Tight directional streak burst with star glints | `slash` |
| `hearts` | Drifting pink `♥` glyphs | `powerup` |
| `snow` | Soft falling winter flakes | — |
| `embers` | Rising warm sparks | — |
| `trail` | Subtle fading motion trail dots | — |

Ambient presets (`AMBIENT_PRESETS` for `fx.ambient`): `'snow'`, `'embers'`, `'dust'`, and `'bubbles'`. Zero-texture shapes (`PARTICLE_SHAPES`): `'circle'`, `'square'`, `'star'`, `'line'`, `'ring'`, and `'glyph'`. Also exported: `PARTICLE_PRESETS` and `PARTICLE_SFX_MAP`.

## FAQ

**Will the overlay canvas block clicks or touch input on buttons underneath?**
No. The overlay `<canvas>` sets `pointer-events: none` and `aria-hidden="true"`, so all pointer events and screen readers pass straight through to your game UI.

**What coordinate system do `x` and `y` in `fx.burst(preset, x, y)` use?**
CSS pixels measured from the top-left corner of `container` (not backing-store device pixels).

**Does spawning particles affect `official/game-core` action replays?**
No. Particle randomness comes from an isolated internal visual RNG and never touches `ctx.rng` or `game.state`.

**What happens when a player turns on reduced motion?**
With `reducedMotion: 'auto'`, burst particle counts automatically drop by about 80% and expanding flash rings are skipped so feedback stays gentle.
