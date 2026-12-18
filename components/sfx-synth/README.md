# Procedural SFX Synth

This component (`community/sfx-synth`) gives game cards 32 ready-to-use interactive sound effects and a bilingual text-to-sound synthesizer in a single ~20 KB bundle, with zero audio files, zero WASM, and zero network requests. It layers transients, musical intervals, resonant filters, and pulse or noise textures directly on Web Audio (the browser's built-in real-time sound synthesis API) so clicks, hits, coins, card flips, stamps, and explosions play with zero download wait.

All synthesis runs locally in the presentation layer with its own isolated RNG, never reading `official/game-core`'s `ctx.rng` or mutating `game.state`.

**When to use it**: Choose this for immediate interactive sound effects such as UI clicks, combat hits, pickups, card flips, dice rolls, spells, stamps, gavels, and alerts. For continuous background music that shifts with scene mood or AI waiting states, use `official/adaptive-music` instead (both components can share a single `AudioContext`).

![Built-in sound preset audition board and live waveform in community/sfx-synth.](media/preview.webp)

*Built-in sound preset audition board and live waveform in `community/sfx-synth`.*

## Install

```sh
hearthroom component add community/sfx-synth --dir my-game
hearthroom media manifest my-game
```

This component has no dependency on `official/game-core`. After running the second command, give `dist/index.mjs` a short key (such as `sfx-synth`) in your asset manifest.

## Minimal example

```js
const { createSfxSynth } = await import(url('sfx-synth'));

const sfx = createSfxSynth({ volume: 0.85 });
stage.addEventListener('pointerdown', () => sfx.unlock(), { once: true });

sfx.define('slimeHit', sfx.describe('wet slime hit with wooden stick', 'v1'));

game.on('coin', () => sfx.play('coin', { vary: 0.08 }));
game.on('hit', () => sfx.play('slimeHit', { vary: 0.14 }));
sdk.on('dispose', () => sfx.destroy());
```

### Sharing an `AudioContext` with `official/adaptive-music`

```js
const ctx = new AudioContext();
const music = new SoundEngine(ctx, score, { wasmUrl, workletUrl });
const sfx = createSfxSynth({ audioContext: ctx, destination: music.g.sfx });
// sfx.destroy() disconnects only sfx-synth nodes and leaves the shared AudioContext open.
```

## API

### `createSfxSynth(options)`

Creates a synthesizer instance.

| Parameter | Required | Default | Description |
|---|---|---|---|
| `audioContext` | No | created on demand | Existing Web Audio `AudioContext` to share with another audio engine |
| `destination` | No | `ctx.destination` | Target `AudioNode` where synthesized voices connect |
| `volume` | No | `0.8` | Master output gain (`0`–`1`) |
| `muted` | No | `false` | Initial mute state |
| `maxVoices` | No | `8` | Maximum concurrent playing voices before voice stealing |

### Returned object and standalone exports

| Member / Export | Description |
|---|---|
| `sfx.unlock()` | Resumes a suspended `AudioContext`; call inside a player tap, click, or key event |
| `sfx.play(nameOrPatch, options?)` | Plays a preset name, custom defined name, or `SfxPatch` (`options`: `volume` `0`–`2`, `pitch` `0.25`–`4`, `pan` `-1`–`1`, `vary` `0`–`0.3`, `cooldownMs` default `30`) |
| `sfx.define(name, patch)` | Registers or overrides a named custom patch for zero-latency playback |
| `sfx.setVolume(v)`, `sfx.setMuted(on)` | Updates master volume (`0`–`1`) or mute state; readable via `sfx.volume` and `sfx.muted` |
| `sfx.activeVoices` | Current number of playing voices (capped at `maxVoices`) |
| `sfx.destroy()` | Stops active voices and disconnects nodes (closes `AudioContext` only if created internally) |
| `preset(name, seed?)` | Returns a cloned `SfxPatch` for a built-in preset, with optional seeded variation (also on `sfx.preset`) |
| `describe(prompt, seed?)` | Deterministic local English/Chinese rule mapper turning a short description into an `SfxPatch` at zero AI cost (also on `sfx.describe`) |
| `mutate(patch, amount?, seed?)` | Returns a mutated copy of a patch (`amount` in `0`–`1`, default `0.15`) without altering the input (also on `sfx.mutate`) |
| `PRESET_NAMES` | Frozen array of all 32 built-in preset names |

### Built-in presets (32)

| Group | Preset | Typical use |
|---|---|---|
| UI & feedback | `click`, `hover`, `confirm`, `cancel`, `error`, `alert`, `typewriter` | Button taps, cursor focus, dialog confirm/close, invalid moves, warnings, and dialogue keystrokes |
| Combat & action | `hit`, `crit`, `hurt`, `slash`, `laser`, `explosion`, `shield`, `whoosh` | Melee impacts, critical strikes, player damage, blade swings, beams, blasts, blocks, and dashes |
| Rewards & progression | `coin`, `pickup`, `powerup`, `heal`, `unlock`, `levelUp`, `victory`, `gameover` | Coins, item loot, buffs, recovery, clue unlocks, milestone fanfares, stage clears, and defeats |
| Movement, world & magic | `jump`, `step`, `splash`, `magic`, `door` | Platform jumps, footsteps (pair with `{ vary: 0.15 }`), water/slime splashes, spells, and doors or chests |
| Tabletop, cards & judge | `cardFlip`, `diceRoll`, `stamp`, `gavel` | Drawing or flipping cards, TRPG dice checks, customs seals, and court or auction verdicts |

## FAQ

**Why didn't `sfx.play()` make any sound before the player's first tap?**
Browsers keep Web Audio suspended until a user gesture occurs. Call `sfx.unlock()` inside a `pointerdown` or `keydown` handler; calls before unlock fail quietly without throwing.

**Does `describe()` make an AI request or spend credits?**
No. `describe()` is a deterministic local keyword and acoustic mapper that runs in memory in microseconds with zero network calls and zero credit cost.

**Will `sfx.destroy()` stop background music when sharing an `AudioContext` with `official/adaptive-music`?**
No. When you pass an external `audioContext` into `createSfxSynth`, `sfx.destroy()` disconnects only its own synth nodes and leaves the shared context running.

**How do I keep rapid footsteps, typing, or multi-hits from sounding repetitive or clipping?**
Pass `{ vary: 0.08 }` to `{ vary: 0.15 }` in `sfx.play()` for subtle pitch and timbre variation. Built-in `cooldownMs: 30` and `maxVoices: 8` prevent same-frame stacking from clipping.

**How can I audition all 32 presets locally?**
Serve the components repository root with a local static server and open `components/sfx-synth/demo/audition.html` in your browser to test every preset, `vary`, and `describe()` prompt.
