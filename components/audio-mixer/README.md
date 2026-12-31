# Audio mixer

Mixes recorded music, multiple ambient loops, and one-shot sound effects over Web Audio. It handles mobile first-tap audio unlock, smooth scene crossfades without overlapping tracks, priority sound effects that temporarily duck background audio, immediate silence when the tab is hidden, and full cleanup on exit.

It owns only playback and decoded audio buffers. Your card or engine keeps game state, asset manifests, and scene rules. It works with `game-core`'s `assets.audioBytes`, or completely standalone without `game-core`, and can route into an existing engine `AudioContext` and output node.

**When to use it**: When your game plays recorded audio files (MP3, OGG, WAV) across changing scenes and needs crossfades, layered ambience, and ducking. For zero-file procedural effects use `community/sfx-synth`.

![Audio mixer bus routing, crossfade, ducking, and lifecycle overview](media/cover.webp)

*`community/audio-mixer` — bus routing, scene crossfading, priority ducking, and lifecycle silence.*

## Install

```sh
hearthroom component add community/audio-mixer --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/audio-mixer@1.0.0/` → `use('audio-mixer')`

Map the component entry to a short asset-manifest key (or look it up with `use('audio-mixer')`) so future updates do not require code changes. Re-run `hearthroom media manifest my-game` whenever you add or change audio files.

## Minimal example

### With `game-core` and an existing engine audio graph

```js
const { createAudioMixer } = await use('audio-mixer');

const mixer = createAudioMixer({
  assets: game.assets,                  // reuses game-core's audioBytes & releaseAudio
  audioContext: threeCtx.listener.context,
  destination: threeCtx.listener.gain,
  volumes: { music: 0.7, loops: 0.6, effects: 0.9 },
});

const ac = new AbortController();
mixer.attachUnlock(stageEl, ac.signal);
mixer.attachLifecycle({ sdk, signal: ac.signal });

mixer.setScene({
  music: 'harbor-theme',
  loops: ['sea-wind', 'rain'],
  preload: ['bell', 'coin'],
});

// Ducks music and ambient loops briefly, then recovers smoothly.
mixer.play('bell', { priority: true });

// On exit: stops mixer voices and disconnects buses without closing threeCtx's AudioContext.
sdk.on('dispose', () => {
  ac.abort();
  mixer.dispose();
});
```

### Standalone (without `game-core`)

```js
const { createAudioMixer } = await use('audio-mixer');

const mixer = createAudioMixer({
  fetchBuffer: (key) => fetch(url(`audio/${key}`)).then((r) => r.arrayBuffer()),
});
const ac = new AbortController();
mixer.attachUnlock(document, ac.signal);
mixer.attachLifecycle({ signal: ac.signal });
mixer.setScene({ music: 'tavern', loops: ['hearth'] });
```

## API

### `createAudioMixer(options)`

| Option | Default | Description |
|---|---|---|
| `assets` | `null` | `game-core` assets object (`audioBytes`, optional `releaseAudio`, optional `url` fallback). |
| `fetchBuffer` / `load` | `null` | Standalone loader `(key) => Promise<ArrayBuffer \| TypedArray \| AudioBuffer>`. |
| `buffers` | `null` | Pre-decoded `Map` or object of `AudioBuffer`s. |
| `tracks` | `null` | Per-key metadata: `{ gain?, loopStart?, loopEnd?, offset?, duration? }`. |
| `audioContext`, `destination` | Created lazily | Existing `AudioContext` and output `AudioNode`. Caller retains ownership; `dispose()` never closes a passed context. |
| `volumes` | `{ master: 1, music: 0.8, effects: 1, muted: false }` | Bus volumes (`0..1`). When `loops` is omitted, ambient loops follow `effects`. |
| `fadeSeconds` | `0.25` | Default fade duration in seconds for scene switches. |
| `duckLevel`, `duckAttack`, `duckRelease` | `0.45`, `0.015`, `0.08` | Background attenuation (`0..1`) and ramp times during `priority: true` effects. |
| `maxEffects`, `maxCachedBuffers` | `16`, `64` | Concurrency cap for one-shots and LRU decoded buffer limit (active scene keys are protected). |
| `boost` | `1` | Raises every sound alike (`1..16`, 1 leaves it as it is). For files recorded quietly that are too faint on a phone. |
| `retryBaseMs`, `retryMaxMs` | `1500`, `30000` | Exponential backoff bounds (ms) for retrying failed scene audio downloads without hammering offline networks. |
| `onError` | `null` | Optional callback `(error, { key, stage })` for load, decode, or unlock failures. |

### Instance methods and getters

| Member | Description |
|---|---|
| `await unlock()` | Creates/resumes the `AudioContext` and starts any pending scene. Returns `true` when running. |
| `attachUnlock(target?, signal?)` | Listens for `pointerdown`, `pointerup`, `touchend`, `keydown` until `detach()`/`abort`/`dispose()` so mobile first taps and post-call `interrupted` states always recover. Returns `detach()`. |
| `attachLifecycle({ document?, window?, sdk?, signal? })` | Silences on `visibilitychange` (hidden), `pagehide`, and stage close (observing `sdk.stage.el()` so reopening resumes automatically without hiding the platform return bar), retries on `online`, and disposes on `sdk` `dispose`. Returns `detach()`. |
| `setScene({ music?, loops?, preload?, fadeSeconds? })` | Holds old music until new music decodes for a gapless crossfade; if the new music cannot be downloaded, the old music goes on while it retries (`music: null` fades out immediately), diffs ambient loops uninterrupted, and warms `preload` keys. |
| `await preload(keys)` | Loads and decodes one or more keys ahead of time. |
| `play(key, { volume?, priority?, delay?, rate?, detune?, offset?, duration? })` | Plays a one-shot effect. Returns `{ stop() }` or `null` if locked, muted, or not decoded yet. |
| `setVolumes({ master?, music?, loops?, effects?, muted? })`, `setMuted(bool)` | Updates bus gains smoothly. Muted, an `AudioContext` the mixer made is also put to sleep to save power; unmuting goes on with the music from the same place. One you passed in keeps running. |
| `pause()`, `resume()`, `stop({ fadeSeconds? })` | Pauses/resumes mixer output or stops all active voices and clears the current scene. |
| `setBuffer(key, audioBuffer)`, `evict(key)` | Registers or removes a decoded buffer directly. |
| `dispose()` | Stops all voices, releases pending `assets.releaseAudio`, detaches listeners, disconnects buses, and closes an owned `AudioContext`. |
| `unlocked`, `muted`, `paused`, `disposed`, `volumes`, `scene`, `activeVoices`, `cachedKeys`, `context` | Read-only state and diagnostics. |

## FAQ

**Why is there no sound before the player taps on mobile, or after a phone call?**
Mobile browsers block Web Audio until a user gesture, and iOS Safari can also put contexts into `interrupted` after a phone call or lock screen. `attachUnlock(root, signal)` stays attached until `dispose()` or `signal` abort so both the first tap and any later interruption recover automatically.

**What happens when the player leaves the game stage and comes back?**
`attachLifecycle({ sdk, signal })` observes `sdk.stage.el()` (`data-stage`) instead of subscribing to `stage:close`. Closing the stage silences audio immediately, keeps the platform's own "Back to game" bar intact, and automatically resumes when the stage reopens (no manual `resume()` needed; `resume()` is still available for custom non-DOM setups).

**Will `dispose()` break Three.js or Phaser audio if I share their `AudioContext`?**
No. When you pass `audioContext` or `destination`, `dispose()` only stops and disconnects the mixer's own nodes and never closes the shared `AudioContext`.

**My MP3 loop has a tiny gap at the seam. How do I fix it?**
MP3 encoders add brief padding frames at the start and end. Pass exact loop points in `tracks: { rain: { loopStart: 0.03, loopEnd: 7.96 } }` (or use OGG/WAV).

**What happens if I switch scenes three times while files are still downloading?**
Each `setScene()` advances an internal generation counter. Superseded downloads never start playing, so music tracks never stack or overlap.

**Will many sounds at once crackle?**
The way out has a limit, so they never go over full scale. Effects have a limiter of their own, so a loud one hardly presses the music down. A mix is left as it is while the music and loops stay under 89% of full scale, the effects under 70%, and all of it together under 85%; an effect louder than that comes out a little softer. The limiter makes everything 6 ms late, and it takes over a quarter of a second after the mixer starts.

**Are effects requested while muted played after unmuting?**
No. `play()` returns `null` while muted, and with a context the mixer made, effects still sounding when the player mutes end there.
